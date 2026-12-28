import { act, renderHook } from '@testing-library/react';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { beforeEach, expect, it, vi } from 'vitest';
import { setLocale, withLocale } from '@/i18n';
import { NEUTRAL_REACTIONS, PLAIN_AWARDS, TEACHERS, getTeacher, teacherProfile, teacherReactions, teacherStoredName, useSelectedTeacher } from './teachers';
import { buildLearnerContext, LearnerBackgroundCache } from './learner-background';
import type { LearningRunSummary } from '../history/history-api';

beforeEach(() => localStorage.clear());

it('offers three distinct preset teachers whose settings bound shared memories', () => {
  expect(TEACHERS.map(teacher => teacher.id)).toEqual(['alan', 'doudou', 'sufei']);
  const profiles = TEACHERS.map(teacher => teacherProfile(teacher));
  expect(profiles[0]).toContain('本次授课老师：阿澜');
  expect(profiles[1]).toContain('本次授课老师：窦鸢');
  // Doudou was renamed; memories that still say 豆豆 are about her.
  expect(profiles[1]).toContain('你以前在应用里叫“豆豆”');
  expect(profiles[0]).not.toContain('以前在应用里叫');
  expect(profiles[2]).toContain('本次授课老师：苏绯');
  expect(new Set(profiles).size).toBe(TEACHERS.length);
  for (const context of profiles) {
    expect(context).toContain('不能说成自己的');
    expect(context).toContain('不要照抄');
  }
});

it('remembers the chosen teacher on this device and defaults to the first', () => {
  const { result } = renderHook(() => useSelectedTeacher());
  expect(result.current.teacher.id).toBe('alan');
  act(() => result.current.setTeacherId('doudou'));
  expect(result.current.teacher.id).toBe('doudou');
  expect(renderHook(() => useSelectedTeacher()).result.current.teacher.id).toBe('doudou');
});

const run = (preview: string | null, at = '2026-10-20T08:00:00.000Z'): LearningRunSummary => ({
  run_id: preview ?? 'none', session_id: 's', updated_seq: 1, question_preview: preview, first_occurred_at: at,
  course: null, question_count: 2, completed_beats: 12, task_attempts: 3, start_recorded: true,
});

it('states only sourced facts in learner context and omits it when there are none', () => {
  const asOf = new Date('2026-10-22T00:00:00.000Z');
  expect(buildLearnerContext({}, asOf)).toBeUndefined();
  expect(buildLearnerContext({ memory: { long_term: '  ' }, runs: [run(null)] }, asOf)).toBeUndefined();
  const context = buildLearnerContext({ memory: { long_term: '学生说过以后讲新内容先看图。' }, runs: [run('什么是斜率')] }, asOf)!;
  expect(context).toContain('截至 2026-10-22T00:00:00.000Z');
  expect(context).toContain('学生说过以后讲新内容先看图。');
  expect(context).toContain('2026-10-20 “什么是斜率”：提问 2 次，播放 12 个片段，练习作答 3 次');
  expect(context).toContain('播放不代表掌握');
  expect(buildLearnerContext({ memory: { long_term: 'x'.repeat(5000) } }, asOf)!.length).toBeLessThan(1800);
});

it('serves cached background per account without waiting, and keeps it when a refresh fails or stalls', async () => {
  let reply: () => Promise<{ memory: { long_term: string } }> = async () => ({ memory: { long_term: '偏好看图' } });
  let account = 'alice';
  const load = vi.fn(() => reply());
  const cache = new LearnerBackgroundCache(load, { currentAccount: () => account, timeoutMs: 20, maxAgeMs: 0 });
  expect(cache.current('alice')).toBeUndefined();
  await cache.refresh('alice');
  expect(cache.current('alice')).toContain('偏好看图');
  expect(cache.current('bob')).toBeUndefined();
  reply = async () => { throw new Error('offline'); };
  await cache.refresh('alice');
  expect(cache.current('alice')).toContain('偏好看图');
  reply = () => new Promise(() => {});
  await cache.refresh('alice');
  expect(cache.current('alice')).toContain('偏好看图');
  // A load that finishes after the account changed is discarded.
  reply = async () => { account = 'bob'; return { memory: { long_term: '另一个账号的记忆' } }; };
  await cache.refresh('alice');
  expect(cache.current('alice')).toContain('偏好看图');
  expect(cache.current('bob')).toBeUndefined();
});

it('refreshes at most once per interval unless forced, and keeps loads for different accounts apart', async () => {
  let time = 0;
  const load = vi.fn(async (account: string) => ({ memory: { long_term: `${account} 的记忆` } }));
  let account = 'alice';
  const cache = new LearnerBackgroundCache(load, { currentAccount: () => account, maxAgeMs: 1000, now: () => new Date(time) });
  await cache.refresh('alice'); await cache.refresh('alice');
  expect(load).toHaveBeenCalledTimes(1);
  await cache.refresh('alice', true);
  expect(load).toHaveBeenCalledTimes(2);
  time = 2000; await cache.refresh('alice');
  expect(load).toHaveBeenCalledTimes(3);
  account = 'bob';
  await Promise.all([cache.refresh('alice'), cache.refresh('bob')]);
  expect(load.mock.calls.map(call => call[0]).slice(-2).sort()).toEqual(['alice', 'bob']);
  expect(cache.current('bob')).toContain('bob 的记忆');
});

it('sends a context field only to lesson actions that declare it', async () => {
  const { lessonContextSupport } = await import('./lesson-context-support');
  const support = lessonContextSupport([
    { id: 'new', input_schema: { properties: { teacher_profile: {}, learner_background: {} } } },
    // Learning Coach 0.15 already declared tutor_context/learner_context with another meaning.
    { id: 'old', input_schema: { properties: { learner_request: {}, tutor_context: {}, learner_context: {} } } },
    { id: 'bare', input_schema: {} },
  ] as never);
  expect([...support.get('new')!]).toEqual(['teacher_profile', 'learner_background']);
  expect(support.get('old')!.size).toBe(0);
  expect(support.get('bare')!.size).toBe(0);
  expect(support.get('missing')).toBeUndefined();
});

it('a forced refresh during a running load reloads afterwards instead of reusing the stale result', async () => {
  let release!: () => void;
  const sources = [
    () => new Promise<{ memory: null }>((done) => { release = () => done({ memory: null }); }),
    async () => ({ memory: { long_term: '连接建立后才读到的记忆' } }),
  ];
  const load = vi.fn(() => sources[load.mock.calls.length - 1]());
  const cache = new LearnerBackgroundCache(load, { currentAccount: () => 'alice' });
  const first = cache.refresh('alice');
  const forced = cache.refresh('alice', true);
  expect(cache.refresh('alice', true)).toBe(forced);
  release();
  await first; await forced;
  expect(load).toHaveBeenCalledTimes(2);
  expect(cache.current('alice')).toContain('连接建立后才读到的记忆');
});

it('gives each teacher a distinct standard catalog voice for every catalog resource', () => {
  const catalog = JSON.parse(readFileSync(resolve(__dirname, '../../../public/voice-catalog/volcano.json'), 'utf8')) as { voices: { id: string; name: string; resourceIds: string[] }[] };
  for (const resource of new Set(catalog.voices.flatMap(voice => voice.resourceIds))) {
    const chosen = TEACHERS.map(teacher => teacher.voices[resource]);
    expect(new Set(chosen.map(voice => voice.id)).size).toBe(TEACHERS.length);
    for (const voice of chosen) expect(catalog.voices.find(entry => entry.id === voice.id && entry.name.startsWith(voice.name))?.resourceIds).toContain(resource);
  }
});

const SITUATIONS = ['学生答错', '学生质疑老师', '学生反复问同一个点', '学生没有回应', '学生要求直接讲', '老师在这节课里讲错'];

it('gives every teacher a distinct example for each S3-02 situation, sent in the profile', () => {
  for (const teacher of TEACHERS) {
    const situations = teacher.examples.map(example => example.situation);
    for (const situation of SITUATIONS) expect(situations).toContain(situation);
    const profile = teacherProfile(teacher);
    expect(profile).toContain('情境范例');
    // A claimed earlier statement cannot be checked, so it is neither admitted nor denied.
    expect(profile).toContain('不要承认也不要否认说过');
    for (const example of teacher.examples) expect(profile).toContain(example.line);
  }
  for (const situation of SITUATIONS) {
    const lines = TEACHERS.map(teacher => teacher.examples.find(example => example.situation === situation)!.line);
    expect(new Set(lines).size).toBe(TEACHERS.length);
  }
});

it('keeps fixed reactions within what each event proves', () => {
  for (const reactions of [...TEACHERS.map(teacher => teacher.reactions), NEUTRAL_REACTIONS]) {
    // A hint was used: never "by yourself"; a finished lesson proves nothing was learned.
    expect(reactions.taskSucceededWithHint).not.toMatch(/自己|独立|靠你/);
    expect(reactions.lessonComplete).not.toMatch(/学会|掌握|懂了/);
    expect(reactions.taskRetry).not.toMatch(/差一点|快了/);
    // A typed answer is computed again, not adjusted.
    expect(reactions.answerRetry).not.toMatch(/差一点|快了|调/);
    for (const line of Object.values(reactions)) expect(line.length).toBeLessThanOrEqual(40);
  }
  for (const key of Object.keys(NEUTRAL_REACTIONS) as (keyof typeof NEUTRAL_REACTIONS)[]) {
    expect(new Set(TEACHERS.map(teacher => teacher.reactions[key])).size).toBe(TEACHERS.length);
  }
  expect(teacherReactions(null)).toBe(NEUTRAL_REACTIONS);
  expect(teacherReactions(getTeacher('doudou'))).toBe(getTeacher('doudou').reactions);
});

it('gives every teacher a line for each achievement that never claims mastery', () => {
  const ids = ['first-footprint', 'did-it-alone', 'regular-guest', 'reunion'] as const;
  for (const awards of [...TEACHERS.map(teacher => teacher.awards), PLAIN_AWARDS]) {
    for (const id of ids) {
      expect(awards[id]).toBeTruthy();
      expect(awards[id]).not.toMatch(/学会|掌握|精通/);
    }
    expect(awards['regular-guest']).toContain('{topic}');
    expect(awards.reunion).toContain('{topic}');
  }
  for (const id of ids) expect(new Set(TEACHERS.map(teacher => teacher.awards[id])).size).toBe(TEACHERS.length);
});

it('gives every teacher a line for each titled award and each rarity, in their own words', async () => {
  const { ACHIEVEMENT_BY_ID, WORKSHEET_ACHIEVEMENT_IDS } = await import('../../../services/learning-history/achievement-catalog.mjs');
  const titled = [...ACHIEVEMENT_BY_ID.values()].filter((entry) => entry.title).map((entry) => entry.id).sort();
  // Every worksheet award has words of its own, with a title or without.
  const named = [...ACHIEVEMENT_BY_ID.values()].filter((entry) => WORKSHEET_ACHIEVEMENT_IDS.has(entry.id) && !entry.title).map((entry) => entry.id).sort();
  expect(named).toHaveLength(9);
  for (const teacher of TEACHERS) {
    expect(Object.keys(teacher.awards.titled ?? {}).sort()).toEqual(titled);
    expect(Object.keys(teacher.awards.named).sort()).toEqual(named);
    for (const line of [...Object.values(teacher.awards.titled!), ...Object.values(teacher.awards.named), ...Object.values(teacher.awards.rarity!)]) expect(line).not.toMatch(/学会|掌握|精通/);
    for (const line of Object.values(teacher.awards.rarity!)) expect(line).toContain('{name}');
  }
  for (const id of titled) expect(new Set(TEACHERS.map((teacher) => teacher.awards.titled![id as keyof NonNullable<typeof teacher.awards.titled>])).size).toBe(TEACHERS.length);
  for (const id of named) expect(new Set(TEACHERS.map((teacher) => teacher.awards.named[id as keyof typeof teacher.awards.named])).size).toBe(TEACHERS.length);
});

it('adds the learning map to learner context with the same states and no mastery claim', () => {
  const asOf = new Date('2026-10-23T00:00:00.000Z');
  const topic = (name: string, state: 'explored' | 'practising' | 'did-it', last: string) => ({ topic_id: name, subject: 'Mathematics', domain: 'EquationsAndFunctions', name, state,
    evidence: { played_beats: 2, runs: 2, task_attempts: state === 'explored' ? 0 : 2, unassisted_successes: state === 'did-it' ? 1 : 0, assisted_successes: 0, days: ['2026-10-20', '2026-10-22'], first_at: null, last_at: last } });
  const map = { rules_version: 'map-states-v1', through: 3, taxonomy: { commit: 'cn-k12-v1' },
    topics: [topic('Old topic', 'explored', '2026-09-01T00:00:00.000Z'), ...Array.from({ length: 6 }, (_, i) => topic(`Topic ${i}`, 'did-it', `2026-10-2${i}T00:00:00.000Z`))] };
  const context = buildLearnerContext({ map }, asOf)!;
  expect(context).toContain('【学习地图】');
  expect(context).toContain('都不等于掌握');
  expect(context).toContain('不要说成总能做到');
  expect(context).toContain('- Topic 5，数学·方程与函数：做出来过；2 天学过，练习作答 2 次，其中不用提示达到要求 1 次');
  // A cached English title is preserved next to the Chinese catalog label.
  expect(buildLearnerContext({ map: { ...map, topics: [{ ...map.topics[1], topic_id: 'cn:math:g8:linear-functions', name: 'Linear Functions, Slope and Intercept' }] } }, asOf)).toContain('- 一次函数的图像与性质（Linear Functions, Slope and Intercept），数学·方程与函数');
  expect(context).not.toContain('Old topic'); // Only the six most recent topics.
  expect(buildLearnerContext({ map: { ...map, topics: [] } }, asOf)).toBeUndefined();
});

it('greets on the academy hall in each teacher\'s own words, never about time away', () => {
  for (const key of ['welcome', 'resume'] as const) {
    const lines = TEACHERS.flatMap(teacher => teacher.hall[key]);
    // Several lines each, and no teacher borrows another's.
    for (const teacher of TEACHERS) expect(teacher.hall[key].length).toBeGreaterThanOrEqual(4);
    expect(new Set(lines).size).toBe(lines.length);
    for (const line of lines) expect(line).not.toMatch(/好久|终于|又不来|忘了|掌握|学会|！{2}|玩/);
  }
  // 苏绯 never exclaims.
  expect(TEACHERS.find(teacher => teacher.id === 'sufei')!.hall.welcome.concat(TEACHERS.find(teacher => teacher.id === 'sufei')!.hall.resume).join('')).not.toMatch(/[！!～]/);
});

it('keeps one stored teacher name across interface languages and links both names in the profile', () => {
  setLocale('en-US', false);
  expect(getTeacher('alan').name).toBe('Alan');
  expect(TEACHERS.map((teacher) => teacherStoredName(teacher.id))).toEqual(['阿澜', '窦鸢', '苏绯']);
  const english = teacherProfile(getTeacher('alan'));
  expect(english).toContain('Teacher for this lesson: Alan');
  expect(english).toContain('“阿澜”');
  const chinese = withLocale('zh-CN', () => teacherProfile(getTeacher('doudou')));
  expect(chinese).toContain('本次授课老师：窦鸢');
  expect(chinese).toContain('你以前在应用里叫“豆豆”');
  expect(chinese).toContain('学生背景里的“Dou Yuan”“Doudou”也是指你。');
  setLocale('zh-CN', false);
  expect(TEACHERS.map((teacher) => teacherStoredName(teacher.id))).toEqual(TEACHERS.map((teacher) => teacher.name));
});

it('formats cached background in the language of the lesson that reads it', async () => {
  const cache = new LearnerBackgroundCache(async () => ({ memory: { long_term: '偏好看图' } }), { currentAccount: () => 'alice' });
  await cache.refresh('alice');
  expect(cache.current('alice')).toContain('【Octos 长期记忆】');
  const english = withLocale('en-US', () => cache.current('alice'));
  expect(english).not.toContain('【Octos 长期记忆】');
  expect(english).toContain('偏好看图');
  expect(cache.current('alice')).toContain('【Octos 长期记忆】');
});

it('celebrates each mistake award in both languages with three distinct teacher lines', () => {
  for (const locale of ['zh-CN', 'en-US'] as const) {
    const lines = withLocale(locale, () => TEACHERS.map(({ awards }) => [
      awards.named['mistake-first-clear'], awards.named['mistake-five-cleared'], awards.titled['mistake-zero'],
    ]).flat());
    expect(new Set(lines).size).toBe(9);
    for (const line of lines) expect(/\p{Script=Han}/u.test(line)).toBe(locale === 'zh-CN');
  }
});
