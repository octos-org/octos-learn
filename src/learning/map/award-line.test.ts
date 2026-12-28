import { expect, it } from 'vitest';
import { tr, withLocale } from '@/i18n';
import { ACHIEVEMENTS, WORKSHEET_ACHIEVEMENT_IDS } from '../../../services/learning-history/achievement-catalog.mjs';
import type { EarnedAchievement } from '../history/history-api';

import { analysisNotice } from './analysis-notice';
import { awardLine } from './award-line';
import { TEACHERS } from '../teachers/teachers';

const award = (extra: Partial<EarnedAchievement>): EarnedAchievement => ({ achievement_id: 'regular-guest', scope: 'cn:math:g8:linear-functions', topic_name: 'Linear Functions, Slope and Intercept',
  teacher_id: 'doudou', earned_at: '2026-10-23T08:00:00.000Z', awarded_at: '2026-10-23T09:00:00.000Z', evidence_event_id: 'b3', new: false, ...extra });

it('fills the presenting teacher\'s line with the topic, and falls back to plain wording', () => {
  expect(awardLine(award({}), 'playful')).toBe('第三次见面！一次函数的图像与性质都想给你留个专座了。');
  expect(awardLine(award({}), 'plain')).toBe('在 3 个不同的日子学习了一次函数的图像与性质。');
  // No recorded teacher: the learner's current teacher presents it (阿澜 by default).
  expect(awardLine(award({ teacher_id: null }), 'playful')).toBe(TEACHERS[0].awards['regular-guest'].replace('{topic}', '一次函数的图像与性质'));
  expect(awardLine(award({ achievement_id: 'did-it-alone', scope: '', topic_name: null, teacher_id: 'alan' }), 'playful')).toBe(TEACHERS[0].awards['did-it-alone']);
});

it('explains lessons not on the star map yet: still analyzing, or today\'s limit used up', () => {
  const status = (quota_used: number, waiting: number) => ({ enabled: true, max_daily_tasks: 20, quota_used, analysis_through: 3, states: [{ state: 'pending', count: waiting }, { state: 'complete', count: 9 }] });
  expect(analysisNotice(status(4, 0))).toBeNull();
  expect(analysisNotice({ ...status(4, 2), enabled: false })).toBeNull();
  expect(analysisNotice(status(4, 2))).toBe('还有 2 项学习内容正在分析，星图稍后更新。');
  expect(analysisNotice(status(20, 2))).toMatch(/^今天的 20 次知识点分析已经用完，还有 2 项学习内容没分析。之后打开应用时会自动补上/);
});

it('presents every worksheet award in each teacher’s own voice in both languages', () => {
  for (const locale of ['zh-CN', 'en-US'] as const) withLocale(locale, () => {
    const lines = new Set<string>();
    for (const teacher of TEACHERS) {
      const specific: Record<string, string> = { ...teacher.awards.titled, ...teacher.awards.named };
      for (const achievement_id of WORKSHEET_ACHIEVEMENT_IDS) {
        const line = awardLine(award({ achievement_id, teacher_id: teacher.id }), 'playful');
        expect(line).toBe(specific[achievement_id]);
        expect(line).toMatch(locale === 'zh-CN' ? /[\p{Script=Han}]/u : /^[^\p{Script=Han}]+$/u);
        lines.add(line);
      }
    }
    expect(lines.size).toBe(TEACHERS.length * WORKSHEET_ACHIEVEMENT_IDS.size);
  });
});

it('uses the English topic picker labels in all seven specialist conditions', () => {
  const topics = ACHIEVEMENTS.filter(item => item.id.startsWith('topic-') && item.id.endsWith('-10'));
  expect(topics).toHaveLength(7);
  for (const { condition } of topics) {
    const label = condition.match(/“(.+?)”/)![1];
    expect(tr(condition, {}, 'en-US')).toBe(`Get 10 questions right in ${tr(label, {}, 'en-US')}`);
  }
});
