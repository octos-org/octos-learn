import assert from "node:assert/strict";
import test from "node:test";
import { HistoryStore } from "./store.mjs";
import { LEGACY_MARBLE_CATALOG_SHA256, TOPIC_RULES_VERSION, TOPIC_TAXONOMY } from "./topic-catalog.mjs";
import { TOPIC_MAPPINGS } from "./topic-mappings.mjs";
import { queryLearningMap } from "./map-progress.mjs";
import { queryRunCoverage, queryTopic } from "./topic-query.mjs";
import { dismissSuggestion, querySuggestions } from "./suggestions.mjs";
import { evaluateAchievements } from "./achievements.mjs";
import { worksheetCounts } from "./worksheet-facts.mjs";
import { TopicAnalysisStore } from "./topic-analysis-store.mjs";
import { analysisHash } from "./topic-analysis.mjs";

const owner = "learner";
const slope = "cn:math:g8:linear-functions", old = "mt_WBdHkc2HTf", alias = "mt_-3udyo6VyB";
const disabled = "cn:phys:g9:ohm";
const base = { version: 1, occurred_at: "2026-10-12T00:00:00.000Z", device_id: "tv", session_id: "board", run_id: "run" };
const paper = { ...base, kind: "worksheet_settled", device_id: "worksheets", run_id: "worksheet:w", id: "worksheet:w:50",
  data: { worksheet_id: "w", mode: "regular", questions: 4, correct: 2, percent: 50,
    topic_results: { [old]: { attempted: 2, correct: 1 }, [alias]: { attempted: 1, correct: 1 }, [disabled]: { attempted: 1, correct: 0 } } } };
const taught = (lesson, version, topic_id) => ({ ...base, kind: "lesson_taught", device_id: "learner-lessons", session_id: "learner-lessons",
  id: `taught:${lesson}:${version}`, run_id: `taught:${lesson}`, data: { lesson_id: lesson, cards: 2, practice_tasks: 0, topic_id, content_sha256: version.repeat(64) } });
const pack = TOPIC_MAPPINGS[0];
const beat = (id, occurred_at = base.occurred_at) => ({ ...base, occurred_at, id, kind: "beat_completed", course: pack.course, log_id: "log",
  data: { step_id: pack.required_beats[2].split(":beat:")[0], beat_id: pack.required_beats[2], presentation: "text" } });

test("legacy worksheet aliases add once per paper and taught lessons merge without rewriting SQLite history", t => {
  const store = new HistoryStore(":memory:");
  t.after(() => store.close());
  store.append(owner, [paper, taught("one", "a", old), taught("one", "b", alias), taught("two", "c", slope), taught("three", "d", disabled)]);
  const map = queryLearningMap(store, owner);
  assert.deepEqual(map.taught.map(t => [t.topic_id, t.lessons]), [[slope, 2]]);
  assert.deepEqual(map.topics.map(t => [t.topic_id, t.evidence.worksheets, t.evidence.worksheet_attempts, t.evidence.worksheet_correct]), [[slope, 1, 3, 2]]);
  for (const id of [old, alias, slope]) {
    const result = queryTopic(store, owner, id, { includeWorksheets: true });
    assert.equal(result.topic_id, slope);
    assert.equal(result.events.length, 1);
    assert.deepEqual(result.events[0].event.data.topic_results, { [slope]: { attempted: 3, correct: 2 } });
  }
  const stored = store.db.prepare("SELECT body FROM events WHERE event_id=?").get(paper.id);
  assert.deepEqual(JSON.parse(stored.body).data.topic_results, paper.data.topic_results);
  const keys = [old, alias].map(taxonomy_topic_id => ({ key_json: JSON.stringify({ taxonomy_topic_id }), status: "correct" }));
  assert.deepEqual(worksheetCounts(keys).topic_results, { [slope]: { attempted: 2, correct: 2 } });
});

test("disabled mappings cannot light stars or drive suggestions, and old dismissals still apply", t => {
  const store = new HistoryStore(":memory:", { now: () => base.occurred_at });
  t.after(() => store.close());
  store.append(owner, [beat("b")]);
  const hidden = [{ ...pack, objectives: pack.objectives.map(item => ({ ...item, topic_id: disabled })) }];
  assert.deepEqual(queryLearningMap(store, owner, {}, hidden).topics, []);
  assert.deepEqual(queryRunCoverage(store, owner, base.run_id, {}, hidden).objectives, []);
  assert.deepEqual(queryTopic(store, owner, disabled, {}, hidden).events, []);
  assert.deepEqual(querySuggestions(store, owner, {}, hidden).suggestions, []);
  assert.equal(queryTopic(store, owner, old).events[0].event.id, "b");
  const suggestions = () => querySuggestions(store, owner).suggestions;
  assert.deepEqual(suggestions().map(s => s.id), [`foundation:${slope}:cn:math:g8:proportional-functions`]);
  dismissSuggestion(store, owner, "foundation:mt_WBdHkc2HTf:mt_FspV_imUGK");
  assert.deepEqual(suggestions(), []);
});

test("stored legacy awards expose canonical scopes and retain their Chinese title and original ceremony", t => {
  const store = new HistoryStore(":memory:");
  t.after(() => store.close());
  store.append(owner, ["01-01", "01-03", "10-12"].map((date, i) => beat("b" + i, "2026-" + date + "T00:00:00.000Z")));
  evaluateAchievements(store, owner);
  store.db.prepare("UPDATE achievements SET scope=? WHERE scope=?").run(old, slope);
  const awards = evaluateAchievements(store, owner).achievements.filter(a => ["regular-guest", "reunion"].includes(a.achievement_id));
  assert.equal(awards.length, 2);
  for (const award of awards) assert.deepEqual([award.scope, award.topic_name, award.new], [slope, "一次函数的图像与性质", false]);
});

test("teaching a disabled or unknown topic cannot earn teach-a-star, but either math ID can", t => {
  const store = new HistoryStore(":memory:");
  t.after(() => store.close());
  const star = () => evaluateAchievements(store, owner).achievements.find(a => a.achievement_id === "teach-a-star");
  store.append(owner, [disabled, "cn:sci:g1:animals", "cn:zh:g1:pinyin-dictionary", "mt_unknown"].map((id, i) => taught("lesson" + i, "a", id)));
  assert.equal(star(), undefined);
  // An earlier version could already have awarded the disabled lesson.
  store.db.prepare(`INSERT INTO achievements(owner,achievement_id,scope,rules_version,evidence_event_id,earned_at,awarded_at)
    VALUES(?,'teach-a-star','','legacy',?,?,?)`).run(owner, taught("lesson0", "a", disabled).id, base.occurred_at, base.occurred_at);
  assert.equal(star(), undefined);
  for (const id of [old, slope]) {
    const lesson = taught(id === old ? "legacy" : "native", "b", id);
    store.append(owner, [lesson]);
    assert.equal(star().evidence_event_id, lesson.id);
    store.deleteRun(owner, lesson.run_id);
    assert.equal(star(), undefined);
  }
});

test("collapsed regular-guest aliases retain only surviving evidence and never repeat the ceremony", t => {
  for (const deleted of ["first", "second"]) {
    const store = new HistoryStore(":memory:");
    t.after(() => store.close());
    const visits = (run_id, start) => [0, 1, 2].map(i => ({
      ...beat(run_id + i, "2026-01-0" + (start + i) + "T00:00:00.000Z"), run_id,
    }));
    const first = visits("first", 1), second = visits("second", 4);
    store.append(owner, [...first, ...second]);
    const guests = () => evaluateAchievements(store, owner).achievements
      .filter(a => a.achievement_id === "regular-guest").map(a => [a.scope, a.evidence_event_id, a.new]);
    assert.deepEqual(guests(), [[slope, "first2", true]]);
    store.db.prepare("UPDATE achievements SET scope=? WHERE achievement_id='regular-guest'").run(old);
    store.db.prepare(`INSERT INTO achievements(owner,achievement_id,scope,rules_version,evidence_event_id,earned_at,awarded_at,map_evidence)
      SELECT owner,achievement_id,?,rules_version,?,?,awarded_at,? FROM achievements WHERE achievement_id='regular-guest'`)
      .run(alias, second[2].id, second[2].occurred_at, JSON.stringify({ ids: second.map(e => e.id), analysis_through: 0 }));
    assert.deepEqual(guests(), [[slope, "first2", false]]);
    store.deleteRun(owner, deleted);
    const survivor = deleted === "first" ? "second" : "first";
    assert.deepEqual(guests(), [[slope, survivor + "2", false]]);
    const proofs = store.db.prepare("SELECT scope,evidence_event_id FROM achievements WHERE achievement_id='regular-guest'").all();
    assert.deepEqual(proofs.map(r => [r.scope, r.evidence_event_id]), [[survivor === "first" ? old : alias, survivor + "2"]]);
    store.deleteRun(owner, survivor);
    assert.deepEqual(guests(), []);
  }
});

function deliveryFixture(t) {
  const store = new HistoryStore(":memory:");
  t.after(() => store.close());
  const snapshot = JSON.stringify([{ event: "lesson.step", lesson_id: "lesson", step: { id: "step", beats: [{ id: "beat", narration: { text: "斜率" } }] } }]);
  const course = { kind: "generated", id: "course", version: "one" }, snapshot_sha256 = analysisHash(snapshot);
  const source = { ...base, id: "source", kind: "course_delivered", question_id: "q", course,
    data: { artifact: "lesson.jsonl", status: "partial", snapshot_sha256, event_count: 1 } };
  store.append(owner, [source, { ...source, kind: "beat_completed", id: "played", log_id: "log",
    data: { step_id: "step", beat_id: "beat", presentation: "text", delivery_sha256: snapshot_sha256 } }], [{ event_id: source.id, snapshot_json: snapshot }]);
  const repeat = (id, changes = {}) => {
    const delivery = { ...source, id, ...changes };
    store.append(owner, [delivery], [{ event_id: id, snapshot_json: snapshot }]);
    return delivery;
  };
  const save = (hash, revision, ids, delivery = source) => {
    const { seq: sourceSeq } = store.db.prepare("SELECT seq FROM events WHERE owner=? AND event_id=?").get(owner, delivery.id);
    const id = "job-" + revision;
    store.db.prepare(`INSERT INTO topic_analysis_jobs(owner,id,source_event_id,source_seq,run_id,session_id,rules_version,taxonomy_sha256,revision,state)
      VALUES(?,?,?,?,?,?,?,?,?,'complete')`).run(owner, id, delivery.id, sourceSeq, delivery.run_id, delivery.session_id, TOPIC_RULES_VERSION, hash, revision);
    const seq = store.db.prepare("INSERT INTO topic_analysis_results(owner,job_id,source_event_id,run_id,result_json) VALUES(?,?,?,?,?)")
      .run(owner, id, delivery.id, delivery.run_id, "{}").lastInsertRowid;
    store.db.prepare("INSERT INTO topic_analysis_units VALUES(?,?,?,?,?,?,?,?)").run(owner, seq, "unit", "beat", "step", "beat", ids.length ? "mapped" : "unknown", "test");
    for (const topic of ids) store.db.prepare("INSERT INTO topic_analysis_links VALUES(?,?,?,?,?)").run(owner, seq, "unit", topic, "斜率");
    return seq;
  };
  return { store, repeat, save };
}

const priorPackSplit = "8eb349d45c8ce901f53027cb04a407c09bd0f4dfb718964412477be660f095a6";
const priorCnK12 = "1ff60d445425bf60ab0e5b4cafaef499b596bf1ca010168c25034ff864a4cd5e";

test("pre-decoupling CN-K12 playback still appears in history, run coverage and the Star Atlas", t => {
  const { store, save } = deliveryFixture(t);
  const cursor = save(priorCnK12, 3, [slope, disabled, "cn:math:g8:removed"]);
  assert.deepEqual(queryLearningMap(store, owner).topics.map(topic => topic.topic_id), [slope]);
  assert.deepEqual(queryRunCoverage(store, owner, "run").automatic_topics.map(topic => topic.topic_id), [slope]);
  const playback = queryTopic(store, owner, slope).automatic;
  assert.equal(playback.counts.played_beats, 1);
  assert.deepEqual(playback.events.map(row => row.event.id), ["played"]);
  assert.equal(playback.taxonomy.catalog_sha256, TOPIC_TAXONOMY.catalog_sha256);
  save(TOPIC_TAXONOMY.catalog_sha256, 4, []);
  assert.deepEqual(queryLearningMap(store, owner).topics, []);
  assert.equal(queryTopic(store, owner, slope, { analysis_through: cursor }).automatic.counts.played_beats, 1);
});

test("grade changes preserve prior playback evidence, without awarding mastery or unrelated topics", t => {
  const { store, save } = deliveryFixture(t);
  const seconds = "cn:math:g3:seconds";
  const cursor = save(priorPackSplit, 2, [seconds, disabled, "cn:math:g3:removed"]);
  const map = () => queryLearningMap(store, owner).topics.map(row => [row.topic_id, row.state, row.evidence.played_beats]);
  assert.deepEqual(map(), [[seconds, "explored", 1]]);
  assert.deepEqual(queryRunCoverage(store, owner, "run").automatic_topics.map(row => row.topic_id), [seconds]);
  assert.equal(queryTopic(store, owner, seconds).automatic.counts.played_beats, 1);
  save(TOPIC_TAXONOMY.catalog_sha256, 3, []);
  assert.deepEqual(map(), []);
  assert.equal(queryTopic(store, owner, seconds, { analysis_through: cursor }).automatic.counts.played_beats, 1);
});

test("pending material is refreshed once when its historical catalog no longer matches Coach", t => {
  const { store } = deliveryFixture(t);
  const analysis = new TopicAnalysisStore(store);
  store.db.prepare("UPDATE topic_analysis_jobs SET taxonomy_sha256=?,input_json=?")
    .run(priorPackSplit, JSON.stringify({ taxonomy: { catalog_sha256: priorPackSplit } }));
  analysis.seed(owner);
  const { tasks } = analysis.claim(owner);
  assert.equal(tasks[0].input.taxonomy.catalog_sha256, TOPIC_TAXONOMY.catalog_sha256);
  assert.equal(store.db.prepare("SELECT COUNT(*) AS n FROM topic_analysis_jobs").get().n, 1);
});

test("compatible analysis jobs survive backfill and share the current revision sequence", t => {
  const { store } = deliveryFixture(t);
  const analysis = new TopicAnalysisStore(store);
  store.db.prepare("UPDATE topic_analysis_jobs SET taxonomy_sha256=?,id='prior'").run(priorCnK12);
  analysis.seed(owner);
  assert.deepEqual(analysis.status(owner).states.map(row => [row.state, row.count]), [["pending", 1]]);
  assert.equal(analysis.claim(owner).tasks[0].id, "prior");
  const { id } = analysis.reanalyze(owner, "source");
  const job = store.db.prepare("SELECT revision,taxonomy_sha256 FROM topic_analysis_jobs WHERE id=?").get(id);
  assert.equal(job.revision, 2);
  assert.equal(job.taxonomy_sha256, TOPIC_TAXONOMY.catalog_sha256);
});

test("native unknown suppresses every equivalent Marble delivery only inside both cursors", t => {
  const { store, repeat, save } = deliveryFixture(t);
  save(LEGACY_MARBLE_CATALOG_SHA256, 5, [old]);
  const through = store.upperBound(owner);
  const duplicate = repeat("duplicate");
  const analysis_through = save(LEGACY_MARBLE_CATALOG_SHA256, 6, [alias], duplicate);
  const stars = options => queryLearningMap(store, owner, options).topics.map(topic => topic.topic_id);
  const playback = options => queryTopic(store, owner, slope, options).automatic;
  assert.equal(playback().events[0].associations.length, 2);
  assert.ok(querySuggestions(store, owner).suggestions.length);
  save(TOPIC_TAXONOMY.catalog_sha256, 2, [], duplicate);
  assert.deepEqual(stars(), []);
  assert.deepEqual(playback().events, []);
  assert.equal(playback().counts.played_beats, null);
  assert.deepEqual(queryRunCoverage(store, owner, base.run_id).automatic_topics, []);
  assert.deepEqual(querySuggestions(store, owner).suggestions, []);
  for (const cursor of [{ through }, { analysis_through }]) {
    assert.deepEqual(stars(cursor), [slope]);
    assert.equal(playback(cursor).counts.played_beats, 1);
  }
});

test("an identical digest under a different question does not suppress playback", t => {
  const { store, repeat, save } = deliveryFixture(t);
  save(LEGACY_MARBLE_CATALOG_SHA256, 5, [old]);
  save(TOPIC_TAXONOMY.catalog_sha256, 2, [], repeat("other", { question_id: "other" }));
  assert.equal(queryTopic(store, owner, slope).automatic.counts.played_beats, 1);
});

test("a native result supersedes even a higher legacy revision, with replay at prior analysis cursors", t => {
  const { store, save } = deliveryFixture(t);
  const stars = (analysis_through) => queryLearningMap(store, owner, { analysis_through }).topics.map(topic => topic.topic_id);
  save("other-catalog", 7, [old]);
  assert.deepEqual(stars(), []);
  const cursor = save(LEGACY_MARBLE_CATALOG_SHA256, 5, [old, alias, disabled]);
  assert.deepEqual(stars(), [slope]);
  assert.deepEqual(queryTopic(store, owner, disabled).automatic.events, []);
  assert.deepEqual(queryRunCoverage(store, owner, "run").automatic_topics.map(t => t.topic_id), [slope]);
  for (const id of [slope, old]) {
    const automatic = queryTopic(store, owner, id).automatic;
    assert.deepEqual(automatic.taxonomy.subjects, { Mathematics: TOPIC_TAXONOMY.subjects.Mathematics });
    assert.equal(automatic.taxonomy.topic_count, TOPIC_TAXONOMY.enabled_topic_count);
    assert.equal(automatic.taxonomy.commit, TOPIC_TAXONOMY.commit);
    assert.equal(automatic.taxonomy.catalog_sha256, TOPIC_TAXONOMY.catalog_sha256);
    assert.equal(automatic.counts.played_beats, 1);
    assert.equal(automatic.events.length, 1);
  }
  save(TOPIC_TAXONOMY.catalog_sha256, 2, []);
  assert.deepEqual(stars(), []);
  assert.deepEqual(queryTopic(store, owner, slope).automatic.events, []);
  assert.deepEqual(stars(cursor), [slope]);
  assert.equal(queryTopic(store, owner, old, { analysis_through: cursor }).automatic.counts.played_beats, 1);
  assert.deepEqual(queryRunCoverage(store, owner, "run").automatic_topics, []);
});
