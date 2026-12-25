import { getLocale, localizedCatalog, tr } from "@/i18n";
import { cutText } from "../clip-text";
import type { LearningMap, LearningRunSummary } from "../history/history-api";
import { learnerProfileHeader } from "../learner-profile/learner-profile-labels";
import type { LearnerProfileFields } from "../../../services/learning-history/learner-profile-contract.mjs";
import { domainLabel, subjectLabel, topicLabel } from "../map/taxonomy-labels";

export interface LearnerBackgroundSources {
  /** What the account says about its learner; absent until it is filled in. */
  profile?: LearnerProfileFields | null;
  /** Octos long-term memory (`memory/overview`), already processed by Octos. */
  memory?: { long_term: string; long_term_updated_at?: string } | null;
  /** Recent learning runs from the product history service. */
  runs?: LearningRunSummary[] | null;
  /** Learning-map states from the same service, identical to what the learner sees. */
  map?: LearningMap | null;
}

const MAX_MEMORY_CHARS = 1500;
const MAX_RUNS = 5;
const MAX_MAP_TOPICS = 6;
const MAP_STATE: Record<LearningMap["topics"][number]["state"], string> = localizedCatalog({ explored: "已探索", practising: "正在练习", "did-it": "做出来过" });

/** Formats facts for `learner_background`. Only states what the sources say;
 * counts are program-computed and playback is never described as mastery. */
export function buildLearnerContext(sources: LearnerBackgroundSources, asOf: Date): string | undefined {
  const sections: string[] = [];
  if (sources.profile) sections.push(learnerProfileHeader(sources.profile));
  const memory = sources.memory?.long_term?.trim();
  if (memory) {
    const clipped = memory.length > MAX_MEMORY_CHARS ? tr("{{v0}}…（已截断）", { v0: cutText(memory, MAX_MEMORY_CHARS) }) : memory;
    sections.push(tr("【Octos 长期记忆】（由 Octos 整理{{v0}}；未注明老师的内容不能当作你亲历）\n{{v1}}", { v0: sources.memory?.long_term_updated_at ? `，更新于 ${sources.memory.long_term_updated_at}` : "", v1: clipped }));
  }
  const runs = (sources.runs ?? []).filter((run) => run.question_preview?.trim()).slice(0, MAX_RUNS);
  if (runs.length) {
    sections.push(tr("【最近的学习记录】（Octos Learn 程序统计；播放不代表掌握）\n{{v0}}", { v0: runs.map((run) =>
      `- ${run.first_occurred_at.slice(0, 10)} “${cutText(run.question_preview!.trim(), 80)}”：提问 ${run.question_count} 次，播放 ${run.completed_beats} 个片段，练习作答 ${run.task_attempts} 次`).join("\n") }));
  }
  const topics = [...(sources.map?.topics ?? [])].sort((a, b) => (b.evidence.last_at ?? "").localeCompare(a.evidence.last_at ?? "")).slice(0, MAX_MAP_TOPICS);
  if (topics.length) {
    const english = getLocale() === "en-US";
    sections.push(tr("【学习地图】（Octos Learn 程序统计，与学生看到的地图一致；已探索=播放过相关讲解，正在练习=做过相关练习，做出来过=曾完成课堂练习或在练习卷中答对过，不要说成总能做到；都不等于掌握，不要说成已经学会）\n{{v0}}", { v0: topics.map((topic) => {
      const { evidence } = topic;
      const detail = [
        evidence.days.length === 1 ? tr("1 天学过") : tr("{{v0}} 天学过", { v0: evidence.days.length }),
        evidence.task_attempts && tr("练习作答 {{v0}} 次", { v0: evidence.task_attempts }),
        evidence.unassisted_successes && tr("其中不用提示达到要求 {{v0}} 次", { v0: evidence.unassisted_successes }),
        evidence.worksheet_attempts && tr("练习卷作答 {{v0}} 题", { v0: evidence.worksheet_attempts }),
        evidence.worksheet_correct && tr("在练习卷中答对过"),
      ].filter(Boolean).join(english ? ", " : "，");
      const label = topicLabel(topic.topic_id, topic.name);
      const name = label === topic.name ? label : english ? `${label} (${topic.name})` : `${label}（${topic.name}）`;
      const place = `${subjectLabel(topic.subject)}·${domainLabel(topic.domain)}`;
      return english ? `- ${name}, ${place}. ${MAP_STATE[topic.state]}. ${detail}` : `- ${name}，${place}：${MAP_STATE[topic.state]}；${detail}`;
    }).join("\n") }));
  }
  if (!sections.length) return undefined;
  return tr("以下是学习应用提供的学生背景，截至 {{v0}}。只使用与本次问题相关的部分。\n{{v1}}", { v0: asOf.toISOString(), v1: sections.join("\n") });
}

/** Keeps the latest background per account so submitting a question never
 * waits for it. Refreshes happen while the classroom is idle and at most once
 * per `maxAgeMs` unless forced; a failed or slow refresh keeps the previous
 * value and the lesson starts without it. A result is stored only if the
 * signed-in account is still the one it was loaded for. */
export class LearnerBackgroundCache {
  // Sources, not text: the text is formatted in the language of the lesson
  // that reads it, which may differ from the interface language at prefetch.
  private value?: { account: string; sources: LearnerBackgroundSources; asOf: Date; at: number };
  /** Read on its own: however slow or broken that is, it holds up nothing else. */
  private profile?: { account: string; fields: LearnerProfileFields | null };
  private profileRead: { account: string; at: number; done: boolean } | null = null;
  /** By account and language; emptied whenever a source changes. */
  private readonly texts = new Map<string, string | undefined>();
  private readonly loadProfile?: (account: string, show: (profile: LearnerProfileFields | null) => void) => Promise<void>;
  private readonly inflight = new Map<string, Promise<void>>();
  private readonly forcedAfter = new Map<string, Promise<void>>();
  private readonly load: (account: string) => Promise<LearnerBackgroundSources>;
  private readonly currentAccount: () => string | null;
  private readonly timeoutMs: number;
  private readonly maxAgeMs: number;
  private readonly now: () => Date;

  constructor(load: (account: string) => Promise<LearnerBackgroundSources>, options: {
    currentAccount: () => string | null;
    /** Shows what it has as soon as it has it, more than once if need be. */
    loadProfile?: (account: string, show: (profile: LearnerProfileFields | null) => void) => Promise<void>; timeoutMs?: number; maxAgeMs?: number; now?: () => Date;
  }) {
    this.load = load; this.currentAccount = options.currentAccount; this.loadProfile = options.loadProfile;
    this.timeoutMs = options.timeoutMs ?? 8000; this.maxAgeMs = options.maxAgeMs ?? 120000; this.now = options.now ?? (() => new Date());
  }

  current(account: string | null): string | undefined {
    const value = account && this.value?.account === account ? this.value : undefined;
    const profile = account && this.profile?.account === account ? this.profile.fields : null;
    if (!value && !profile) return undefined;
    const key = `${account} ${getLocale()}`;
    if (!this.texts.has(key)) this.texts.set(key, buildLearnerContext({ ...value?.sources, profile }, value?.asOf ?? this.now()));
    return this.texts.get(key);
  }
  /** Pre-formats the current language, so that submitting a question stays a lookup. */
  private changed(account: string) { this.texts.clear(); this.current(account); }

  /** `force` when the profile was changed on this device. Not needed for a new connection, which it does not use. */
  refreshProfile(account: string | null, force = false): Promise<void> {
    if (!account || !this.loadProfile) return Promise.resolve();
    const last = this.profileRead;
    if (!force && last?.account === account && (!last.done || this.now().getTime() - last.at < this.maxAgeMs)) return Promise.resolve();
    const read = { account, at: this.now().getTime(), done: false };
    this.profileRead = read;
    return this.loadProfile(account, (fields) => {
      if (this.profileRead !== read || this.currentAccount() !== account) return;
      this.profile = { account, fields };
      this.changed(account);
    }).then(() => { read.done = true; }, () => { if (this.profileRead === read) this.profileRead = null; });
  }

  refresh(account: string | null, force = false): Promise<void> {
    if (!account) return Promise.resolve();
    void this.refreshProfile(account);
    const running = this.inflight.get(account);
    if (running) {
      if (!force) return running;
      // A forced refresh means sources changed (e.g. a connection appeared), so
      // the running load may be stale: queue one fresh load after it.
      let again = this.forcedAfter.get(account);
      if (!again) {
        again = running.then(() => { this.forcedAfter.delete(account); return this.refresh(account, true); });
        this.forcedAfter.set(account, again);
      }
      return again;
    }
    if (!force && this.value?.account === account && this.now().getTime() - this.value.at < this.maxAgeMs) return Promise.resolve();
    let timer: ReturnType<typeof setTimeout> | undefined;
    const timeout = new Promise<never>((_, reject) => { timer = setTimeout(() => reject(new Error("learner background timed out")), this.timeoutMs); });
    const task = Promise.race([this.load(account), timeout])
      .then((sources) => {
        if (this.currentAccount() !== account) return;
        const now = this.now();
        this.value = { account, sources, asOf: now, at: now.getTime() };
        this.changed(account);
      })
      .catch(() => { /* keep the previous value; lessons start without background */ })
      .finally(() => { clearTimeout(timer); this.inflight.delete(account); });
    this.inflight.set(account, task);
    return task;
  }
}
