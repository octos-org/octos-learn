import { tr } from "@/i18n";
import { historyRequestTimeout } from './request-timeout';
import { finishSessionDeletions } from "./delete-session-copies";
import { registerPlaybackRecorder } from "../learning-document-store";
import { useEffect, useLayoutEffect, useMemo, useState, useSyncExternalStore } from 'react';
import { getToken } from '../../api/client';
import { API_BASE } from '../../lib/constants';
import { DeviceHistoryQueue } from './device-queue';
import { LearningHistoryRecorder } from './recorder';
import { HistorySynchronizer, resolveHistoryIdentity, type HistoryIdentity } from './synchronize';
import { deliverHistoryMessages } from './deliver-messages';
import { analyzeTopics } from './analyze-topics';
import { commentWeeklyReport } from './comment-report';

export interface LearningHistoryStatus { saving: number; pending: number; syncing: boolean; error: string; conversationPending: number; checked: boolean; cleanupPending: number; analysisPending: number; analysisError: string }
const EMPTY: LearningHistoryStatus = { saving: 0, pending: 0, syncing: false, error: '', conversationPending: 0, checked: false, cleanupPending: 0, analysisPending: 0, analysisError: '' };
const noSubscribe = () => () => undefined;
const emptySnapshot = () => EMPTY;

export class LearningHistoryCoordinator {
  private readonly token: string;
  private readonly queue = new DeviceHistoryQueue();
  private readonly synchronizer = new HistorySynchronizer(this.queue, API_BASE);
  private identity?: Promise<HistoryIdentity>;
  private recorders = new Map<string, LearningHistoryRecorder>();
  private listeners = new Set<() => void>();
  private status = EMPTY;
  private timer?: ReturnType<typeof setTimeout>;
  private timerDue = 0;
  private active?: Promise<void>;
  private retryDelay = 30000;
  private analysisThrough?: number;
  private busy = new Set<string>();
  constructor(token: string) { this.token = token; }
  private current = () => getToken() === this.token;
  private canMaintain = () => this.current() && !this.busy.size;
  private getIdentity = (): Promise<HistoryIdentity> => {
    if (!this.identity) {
      this.identity = resolveHistoryIdentity(API_BASE, this.token, this.queue).catch(error => { this.identity = undefined; throw error; });
    }
    return this.identity;
  };
  subscribe = (listener: () => void) => { this.listeners.add(listener); return () => { this.listeners.delete(listener); }; };
  getSnapshot = () => this.status;
  private update(patch: Partial<LearningHistoryStatus> = {}) {
    const local = [...this.recorders.values()].map(recorder => recorder.getSnapshot());
    this.status = { ...this.status, ...patch, saving: local.reduce((sum, item) => sum + item.pendingWrites, 0) };
    this.listeners.forEach(listener => listener());
  }
  recorder(sessionId: string): LearningHistoryRecorder {
    let recorder = this.recorders.get(sessionId);
    if (!recorder) {
      recorder = new LearningHistoryRecorder(sessionId, this.getIdentity, this.queue, () => { this.update({ pending: Math.max(1, this.status.pending) }); this.schedule(); });
      recorder.subscribe(() => this.update());
      this.recorders.set(sessionId, recorder);
    }
    return recorder;
  }
  setClassroomBusy(sessionId: string, busy: boolean) {
    const wasBusy = this.busy.has(sessionId);
    if (busy) this.busy.add(sessionId); else this.busy.delete(sessionId);
    if (wasBusy && !busy) this.schedule();
  }
  private schedule() {
    // A sync already due within a second stays due: playback can save every
    // 200 ms, and pushing the timer back on each save would starve the upload.
    const due = Date.now() + 1000;
    if (this.timer && this.timerDue <= due) return;
    if (this.timer) clearTimeout(this.timer);
    this.timerDue = due;
    this.timer = setTimeout(() => { this.timer = undefined; void this.synchronize(); }, 1000);
  }
  synchronize = (): Promise<void> => {
    if (!this.current()) return Promise.resolve();
    if (this.active) return this.active;
    this.active = this.run().finally(() => { this.active = undefined; });
    return this.active;
  };
  private async run() {
    try {
      await Promise.all([...this.recorders.values()].map(recorder => recorder.flush()));
      // Keep shared-process database work and message maintenance out of
      // active generation/narration. Local durable capture continues normally,
      // and the status stays "saved locally" instead of flashing a sync per beat.
      if (this.busy.size || !this.current()) return;
      this.update({ syncing: true, error: '' });
      const identity = await this.getIdentity();
      if (!this.current() || this.busy.size) return;
      const before = (await this.queue.list(identity.owner)).length;
      this.update({ pending: before });
      await this.synchronizer.synchronize(identity, this.canMaintain);
      if (!this.canMaintain()) return;
      const remaining = await this.queue.list(identity.owner);
      // New facts reached the account: rules such as achievements can be checked.
      if (remaining.length < before) window.dispatchEvent(new CustomEvent('octos:history-uploaded', { detail: { owner: identity.owner, uploaded: before - remaining.length } }));
      this.update({ pending: remaining.length, error: remaining.some(row => row.state === 'conflict') ? tr("有学习记录内容冲突，原记录已保留，等待核对。") : '' });
      if (!this.canMaintain()) return;
      const headers = { Authorization: `Bearer ${this.token}`, 'X-Learning-Owner': identity.owner };
      const pending = await fetch(`${API_BASE}/api/learn/history/deliveries`, { headers, redirect: 'error', signal: historyRequestTimeout(10000) });
      if (!pending.ok) throw new Error(tr("问答交付状态暂不可用"));
      const payload = await pending.json() as { profile_id: string; states: { state: string; count: number }[]; pending_session_deletions: number; probe_session_id: string | null };
      if (payload.profile_id !== identity.owner || !Array.isArray(payload.states)) throw new Error(tr("无法确认问答交付账号"));
      const cleanup = Number(payload.pending_session_deletions) || 0;
      this.update({ cleanupPending: cleanup });
      if (cleanup && this.current() && !this.busy.size) {
        const accepted = await finishSessionDeletions(identity, API_BASE, { isCurrent: this.current, canContinue: this.canMaintain });
        this.update({ cleanupPending: Math.max(0, cleanup - accepted) });
      }
      let conversations = payload.states.filter(row => ['pending', 'leased'].includes(row.state)).reduce((sum, row) => sum + row.count, 0);
      this.update({ conversationPending: conversations, checked: true });
      if (conversations && this.current() && !this.busy.size) {
        const result = await deliverHistoryMessages(identity, API_BASE, { isCurrent: this.current, canContinue: this.canMaintain, probeSessionId: payload.probe_session_id });
        conversations = Math.max(0, conversations - result.delivered);
        this.update({ conversationPending: conversations, checked: true });
      }
      if (this.canMaintain()) {
        try {
          const analysis = await analyzeTopics(identity, API_BASE, { isCurrent: this.current, canContinue: this.canMaintain });
          this.update({ analysisPending: analysis.pending, analysisError: '' });
          // Analysis runs in the background and reports to the service, so a
          // newer saved result is how this page learns it finished. Played
          // beats and answers count toward topics only then, so achievements
          // usually become due here.
          // On the first look after opening, results may have arrived while the
          // page was closed; checking once announces what was earned then.
          const analyzed = this.analysisThrough === undefined ? Number(analysis.analysisThrough > 0) : analysis.analysisThrough - this.analysisThrough;
          this.analysisThrough = analysis.analysisThrough;
          if (analyzed > 0 && this.current()) window.dispatchEvent(new CustomEvent('octos:history-uploaded', { detail: { owner: identity.owner, uploaded: 0, analyzed } }));
          // A started analysis usually reports within half a minute; look then.
          if (analysis.dispatched) this.retryDelay = 30000;
        } catch {
          this.update({ analysisPending: 1, analysisError: tr("知识点分析尚未完成，原始学习记录已保留。") });
        }
      }
      if (this.canMaintain()) {
        // At most one comment per finished week. A failure keeps the fixed
        // lines and is not retried on a timer; a started turn is reconciled
        // on the next ordinary synchronization.
        await commentWeeklyReport(identity, API_BASE, { isCurrent: this.current, canContinue: this.canMaintain }).catch(() => undefined);
      }
    } catch {
      this.update({ error: tr("学习记录尚未全部同步，已保存的本机副本会保留，请稍后重试。") });
    } finally {
      this.update({ syncing: false });
      // Lost HTTP/RPC replies leave durable tasks behind. Retry while this
      // account remains active, including after a lease expires, and while a
      // background analysis has not reported yet.
      const unfinished = this.status.error || this.status.pending || this.status.conversationPending || this.status.cleanupPending || this.status.analysisPending;
      if (unfinished && this.current() && !this.timer) {
        const delay = this.retryDelay;
        this.retryDelay = Math.min(delay * 2, 300000);
        this.timerDue = Date.now() + delay;
        this.timer = setTimeout(() => { this.timer = undefined; void this.synchronize(); }, delay);
      } else if (!unfinished) this.retryDelay = 30000;
    }
  }
  markDeletionQueued() { this.update({ cleanupPending: Math.max(1, this.status.cleanupPending) }); }
  retry = async () => {
    await Promise.all([...this.recorders.values()].map(recorder => recorder.retry().catch(() => undefined)));
    await this.synchronize();
  };
}

// Keep unsaved transactions reachable across route changes. This cache is in
// memory only; authenticated credentials never enter IndexedDB or SQLite.
const coordinators = new Map<string, LearningHistoryCoordinator>();
export function useLearningHistoryRecorder(sessionId: string, enabled = true) {
  const [token, setToken] = useState(getToken);
  useEffect(() => {
    const changed = () => setToken(getToken());
    for (const name of ['octos:identity-changed', 'crew:token_cleared', 'storage']) window.addEventListener(name, changed);
    return () => { for (const name of ['octos:identity-changed', 'crew:token_cleared', 'storage']) window.removeEventListener(name, changed); };
  }, []);
  const coordinator = useMemo(() => {
    if (!enabled || !token) return undefined;
    let value = coordinators.get(token);
    if (!value) { value = new LearningHistoryCoordinator(token); coordinators.set(token, value); }
    return value;
  }, [enabled, token]);
  const recorder = useMemo(() => coordinator?.recorder(sessionId), [coordinator, sessionId]);
  useLayoutEffect(() => recorder && registerPlaybackRecorder(recorder), [recorder]);
  const status = useSyncExternalStore(coordinator?.subscribe ?? noSubscribe, coordinator?.getSnapshot ?? emptySnapshot);
  const localStatus = useSyncExternalStore(recorder?.subscribe ?? noSubscribe, recorder?.getSnapshot ?? (() => LOCAL_EMPTY));
  useEffect(() => {
    if (!coordinator) return;
    void coordinator.synchronize();
    const online = () => { void coordinator.retry(); };
    const deletion = () => { coordinator.markDeletionQueued(); online(); };
    window.addEventListener('online', online);
    window.addEventListener('octos:history-sync-needed', deletion);
    window.addEventListener('octos:analysis-sync-needed', online);
    return () => { window.removeEventListener('online', online); window.removeEventListener('octos:history-sync-needed', deletion); window.removeEventListener('octos:analysis-sync-needed', online); };
  }, [coordinator]);
  return { recorder, coordinator, status, localStatus };
}
const LOCAL_EMPTY = { pendingWrites: 0, error: '' };
