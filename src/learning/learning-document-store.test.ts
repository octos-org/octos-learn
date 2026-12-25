import { IDBFactory, IDBObjectStore } from 'fake-indexeddb';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { InkDocumentRecord } from 'octos-lesson-language/ink-runtime';

beforeEach(() => { vi.resetModules(); vi.stubGlobal('indexedDB', new IDBFactory()); localStorage.clear(); });
const record = { svg: '<svg/>', document_id: 'test' } as InkDocumentRecord;

describe('IndexedDB learning documents', () => {
  it('clears only legacy learning documents after opening the database', async () => {
    localStorage.setItem('octos-learning-oll:v4:old:none', 'x'.repeat(10000));
    localStorage.setItem('octos-learning-ink:v1:old', 'old');
    localStorage.setItem('octos-learning-ink-run:v1:old', '4');
    localStorage.setItem('selected_profile', 'alice');
    localStorage.setItem('octos-learning-ink-run:v2:new', '2');
    const store = await import('./learning-document-store');
    await store.initializeLearningDocuments();
    expect(localStorage.getItem('octos-learning-oll:v4:old:none')).toBeNull();
    expect(localStorage.getItem('octos-learning-ink:v1:old')).toBeNull();
    expect(localStorage.getItem('selected_profile')).toBe('alice');
    expect(localStorage.getItem('octos-learning-ink-run:v2:new')).toBe('2');
  });

  it('does not clear legacy data when the database cannot open', async () => {
    vi.stubGlobal('indexedDB', undefined);
    localStorage.setItem('octos-learning-ink:v1:old', 'old');
    const store = await import('./learning-document-store');
    await expect(store.initializeLearningDocuments()).rejects.toThrow();
    expect(localStorage.getItem('octos-learning-ink:v1:old')).toBe('old');
  });

  it('round trips large documents without localStorage and restores the ink index', async () => {
    const store = await import('./learning-document-store');
    await store.initializeLearningDocuments();
    const large = { ...record, svg: 'x'.repeat(6 * 1024 * 1024) };
    await store.indexedInkStore.save('octos-learning-ink:v1:session', large);
    expect(await store.indexedInkStore.load('octos-learning-ink:v1:session')).toEqual(large);
    expect(localStorage.length).toBe(0);
    vi.resetModules();
    const reopened = await import('./learning-document-store');
    await reopened.initializeLearningDocuments();
    expect(reopened.hasStoredSessionInk('session')).toBe(true);
    expect(await reopened.indexedInkStore.load('octos-learning-ink:v1:session')).toEqual(large);
  });

  it('hydrates playback, operations and tasks and orders save/remove operations', async () => {
    const store = await import('./learning-document-store');
    const playback = await store.createIndexedPlaybackStore('lesson');
    const checkpoint = { cursor: 3 } as Parameters<typeof playback.save>[1];
    playback.save('lesson', checkpoint);
    playback.saveStudentOperations!('lesson', { operations: [] } as never);
    playback.saveStudentTaskProgress!('lesson', { tasks: [] } as never);
    const reopened = await store.createIndexedPlaybackStore('lesson');
    expect(reopened.load('lesson')).toEqual(checkpoint);
    expect(reopened.loadStudentOperations!('lesson')).toEqual({ operations: [] });
    expect(reopened.loadStudentTaskProgress!('lesson')).toEqual({ tasks: [] });
    playback.remove('lesson');
    expect((await store.createIndexedPlaybackStore('lesson')).load('lesson')).toBeUndefined();
  });

  it('resolves a clean flush immediately but waits for pending documents', async () => {
    const store = await import('./learning-document-store');
    const clean = vi.fn();
    void store.flushLearningDocumentWrites().then(clean);
    await Promise.resolve();
    expect(clean).toHaveBeenCalledOnce();
    const written = vi.fn();
    const save = store.learningDocument.save('flush-test', record).then(written);
    await store.flushLearningDocumentWrites();
    expect(written).toHaveBeenCalledOnce();
    await save;
  });

  it('waits for signed-in playback transactions, including writes staged during exit, without waiting for upload', async () => {
    const store = await import('./learning-document-store');
    const { LearningHistoryRecorder } = await import('./history/recorder');
    const { DeviceHistoryQueue } = await import('./history/device-queue');
    const { PlaybackHistoryCapture } = await import('./history/playback-recorder');
    const queue = new DeviceHistoryQueue();
    const commit = queue.commit.bind(queue);
    let release!: () => void;
    const blocked = new Promise<void>(resolve => { release = resolve; });
    const commits = vi.spyOn(queue, 'commit').mockImplementationOnce(async (...args) => {
      await blocked;
      await commit(...args);
    });
    const upload = vi.fn(() => new Promise<void>(() => {}));
    const recorder = new LearningHistoryRecorder('board', Promise.resolve({ owner: 'learner', token: 'session' }), queue, upload);
    const unregister = store.registerPlaybackRecorder(recorder);
    const capture = new PlaybackHistoryCapture('lesson', { recorder, forStep: () => undefined, forTask: () => undefined });
    const playback = await store.createIndexedPlaybackStore('lesson', { onWrite: capture.write });
    playback.save('lesson', { cursor: 3 } as Parameters<typeof playback.save>[1]);
    const left = vi.fn();
    const exit = store.flushLearningDocumentWrites().then(left);
    await vi.waitFor(() => expect(commits).toHaveBeenCalledOnce());
    expect(left).not.toHaveBeenCalled();
    playback.saveStudentOperations!('lesson', { operations: [] } as never);
    release();
    await exit;
    expect(upload).toHaveBeenCalledTimes(2);
    const reopened = await store.createIndexedPlaybackStore('lesson');
    expect(reopened.load('lesson')).toEqual({ cursor: 3 });
    expect(reopened.loadStudentOperations!('lesson')).toEqual({ operations: [] });
    commits.mockRejectedValueOnce(new Error('disk full'));
    playback.remove('lesson');
    await expect(store.flushLearningDocumentWrites()).rejects.toThrow('尚未保存在本机');
    await store.flushLearningDocumentWrites();
    expect(await store.learningDocument.load('lesson')).toBeUndefined();
    unregister();
  });

  it('keeps an ink save pending on quota failure and completes it once after retry', async () => {
    const store = await import('./learning-document-store');
    await store.initializeLearningDocuments();
    const original = IDBObjectStore.prototype.put;
    const fail = vi.spyOn(IDBObjectStore.prototype, 'put').mockImplementation(function () {
      throw new DOMException('full', 'QuotaExceededError');
    });
    let committed = 0;
    const save = Promise.resolve(store.indexedInkStore.save('octos-learning-ink:v1:test', record)).then(() => { committed++; });
    await vi.waitFor(() => expect(store.learningStorageStatus.getSnapshot()).toContain('保存失败'));
    expect(committed).toBe(0);
    await expect(store.flushLearningDocumentWrites()).rejects.toThrow('保存失败');
    expect(store.hasStoredInk('octos-learning-ink:v1:test')).toBe(false);
    fail.mockImplementation(original);
    await store.retryLearningDocumentWrites();
    await save;
    expect(committed).toBe(1);
    expect(store.learningStorageStatus.getSnapshot()).toBe('');
    expect(await store.indexedInkStore.load('octos-learning-ink:v1:test')).toEqual(record);
    fail.mockRestore();
  });

  it("removes a deleted board's handwriting and waiting submission, and drops saves that come later", async () => {
    const store = await import('./learning-document-store');
    const { deleteLearningSession } = await import('./learning-session-store');
    localStorage.setItem('selected_profile', 'alice');
    await store.initializeLearningDocuments();
    const ink = 'octos-learning-ink:v1:learn-1', sheet = `${ink}:worksheet:alice:w1`, unnamed = `${ink}:worksheet:w0`, prototype = 'octos-learning-worksheet-submission:v1:w0', sent = 'octos-learning-worksheet-submission:v2:alice:learn-1:w1';
    const kept = ['octos-learning-ink:v1:learn-10', 'octos-learning-worksheet-submission:v2:alice:learn-10:w2'];
    for (const key of [ink, sheet, unnamed, prototype, sent, ...kept]) await store.learningDocument.save(key, record);
    const before = store.indexedInkStore.save(sheet, record);
    deleteLearningSession('learn-1', 'alice');
    const after = [store.indexedInkStore.save(sheet, record), store.learningDocument.save(sent, record)];
    await Promise.all([before, ...after]);
    for (const key of [ink, sheet, unnamed, prototype, sent]) expect(await store.learningDocument.load(key)).toBeUndefined();
    for (const key of kept) expect(await store.learningDocument.load(key)).toEqual(record);
    expect(store.hasStoredSessionInk('learn-1')).toBe(false);
    expect(store.hasStoredSessionInk('learn-10')).toBe(true);
  });

  it("leaves another account's records of the same board alone, now and later", async () => {
    const store = await import('./learning-document-store');
    const sessions = await import('./learning-session-store');
    const board = { id: 'learn-1', status: 'active' as const, title: '同一块白板', createdAt: 1, updatedAt: 1 };
    const use = (account: string) => localStorage.setItem('selected_profile', account);
    const shared = 'octos-learning-ink:v1:learn-1';
    const of = (account: string) => [`${shared}:worksheet:${account}:w-${account}`, `octos-learning-worksheet-submission:v2:${account}:learn-1:w-${account}`];
    for (const account of ['bob', 'alice']) {
      use(account);
      sessions.adoptLearningSession(board);
      for (const key of of(account)) await store.learningDocument.save(key, record);
    }
    await store.learningDocument.save(shared, record);
    sessions.deleteLearningSession('learn-1', 'alice');
    for (const key of of('alice')) expect(await store.learningDocument.load(key)).toBeUndefined();
    for (const key of [shared, ...of('bob')]) expect(await store.learningDocument.load(key)).toEqual(record);

    use('bob');
    expect(sessions.getLearningSession('learn-1')).toMatchObject({ title: '同一块白板' });
    const later = { ...record, svg: '<svg id="later"/>' };
    for (const key of [shared, ...of('bob')]) {
      await store.learningDocument.save(key, later);
      expect(await store.learningDocument.load(key)).toEqual(later);
    }
    // The last account to delete it takes the board's own handwriting with it.
    sessions.deleteLearningSession('learn-1', 'bob');
    for (const key of [shared, ...of('bob')]) expect(await store.learningDocument.load(key)).toBeUndefined();
  });

  it("deletes for the account that asked, not for the one signed in by the time it is done", async () => {
    const store = await import('./learning-document-store');
    const sessions = await import('./learning-session-store');
    const { isDeletedBoard } = await import('./deleted-boards');
    const ink = 'octos-learning-ink:v1:learn-1', of = (account: string) => `${ink}:worksheet:${account}:w-${account}`;
    const draft = (account: string) => `octos-learning-worksheet:v2:${account}:learn-1`;
    for (const account of ['alice', 'bob']) {
      localStorage.setItem('selected_profile', account);
      sessions.adoptLearningSession({ id: 'learn-1', status: 'active', title: account, createdAt: 1, updatedAt: 1 });
      localStorage.setItem(draft(account), '{}');
      await store.learningDocument.save(of(account), record);
    }
    await store.learningDocument.save(ink, record);
    sessions.deleteLearningSession('learn-1', 'alice', 'alice'); // Bob is signed in now.
    expect([isDeletedBoard('alice', 'learn-1'), isDeletedBoard('bob', 'learn-1')]).toEqual([true, false]);
    expect(sessions.getLearningSession('learn-1')).toMatchObject({ title: 'bob' });
    expect([localStorage.getItem(draft('alice')), localStorage.getItem(draft('bob'))]).toEqual([null, '{}']);
    expect(await store.learningDocument.load(of('alice'))).toBeUndefined();
    const later = { ...record, svg: '<svg id="later"/>' };
    for (const key of [ink, of('bob')]) {
      expect(await store.learningDocument.load(key)).toEqual(record);
      await store.learningDocument.save(key, later);
      expect(await store.learningDocument.load(key)).toEqual(later);
    }
    localStorage.setItem('selected_profile', 'alice');
    expect(sessions.getLearningSession('learn-1')).toBeNull();
  });

  it('finishes a deletion that could not finish, when the page is opened again', async () => {
    const first = await import('./learning-document-store');
    const key = 'octos-learning-ink:v1:learn-1:worksheet:alice:w1';
    await first.indexedInkStore.save(key, record);
    localStorage.setItem('octos-learning-deleted-boards:v2', '["alice:learn-1"]');
    vi.resetModules();
    const again = await import('./learning-document-store');
    await again.initializeLearningDocuments();
    expect(again.hasStoredInk(key)).toBe(false);
    expect(await again.learningDocument.load(key)).toBeUndefined();
  });
});
