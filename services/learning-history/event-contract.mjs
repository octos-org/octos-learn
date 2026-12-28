import { isValidTopicId } from "./topic-ids.mjs";
import { WORKSHEET_MODES, WORKSHEET_STYLES, WORKSHEET_TOPICS, isFloor, scoreOf } from "./worksheet-request.mjs";

// Shared by the device queue and product service. These are observations, not
// instructions to Octos and not evidence that a learner has mastered a topic.
export const HISTORY_VERSION = 1;
/** Recorded by this service from what it did itself. A device cannot report them. */
export const SERVICE_KINDS = Object.freeze(["lesson_taught", "worksheet_settled"]);
export const HISTORY_BATCH_LIMIT = 100;
const identifier = /^[A-Za-z0-9][A-Za-z0-9._:-]{0,127}$/;
const object = value => value !== null && typeof value === "object" && !Array.isArray(value);
export class HistoryValidationError extends Error {}
const fail = message => { throw new HistoryValidationError(message); };

function fields(value, allowed, required = []) {
  if (!object(value) || Object.keys(value).some(key => !allowed.includes(key))) fail("Unknown or invalid fields");
  for (const key of required) if (value[key] === undefined) fail(`Missing ${key}`);
}
function text(value, name, max = 128) {
  if (typeof value !== "string" || !value.trim() || new TextEncoder().encode(value).length > max) fail(`Invalid ${name}`);
  return value;
}
function id(value, name) {
  if (typeof value !== "string" || !identifier.test(value)) fail(`Invalid ${name}`);
  return value;
}
function choice(value, name, options) { if (!options.includes(value)) fail(`Invalid ${name}`); }
function integer(value, name) { if (!Number.isSafeInteger(value) || value < 0) fail(`Invalid ${name}`); }
function media(value) {
  if (value === undefined) return;
  if (!Array.isArray(value) || value.length > 16) fail("Invalid media");
  value.forEach(item => text(item, "media reference", 2048));
}
function course(value) {
  fields(value, ["kind", "id", "version", "sha256"], ["kind", "id", "version"]);
  choice(value.kind, "course kind", ["course-pack", "generated"]);
  id(value.id, "course id"); id(value.version, "course version");
  if (value.sha256 !== undefined && !/^[a-f0-9]{64}$/.test(value.sha256)) fail("Invalid course digest");
  if (value.kind === "course-pack" && value.sha256 === undefined) fail("CoursePack digest required");
}

// Stable wire identifiers only. The shared device validator must never import
// the service's question generators or answer keys.
const familyIds = new Set(`
interval-path-length interval-flag-count interval-circle interval-saw-time interval-stairs interval-saw-rest
interval-two-sides interval-fold-and-cut interval-tree-and-lamp interval-stairs-with-rest
interval-square-two-rings queue-total queue-between queue-from-back overlap-either overlap-both
queue-around-shape overlap-three-boards overlap-neither queue-crossing queue-rect-grid queue-between-crossed
overlap-three-unequal equal-give equal-before sum-and-difference sum-and-times equal-three hidden-difference
transfer-sum-times three-in-steps equalizing-buy-and-give equalizing-three-baskets-reverse
equalizing-age-times-later pattern-steps pattern-growing-steps pattern-cycle-shape pattern-cycle-count
pattern-weekday pattern-two-rows pattern-staircase pattern-cycle-sum calendar-first-day pattern-growing-beads
pattern-interleaved-two pattern-snake-grid balance-times balance-chain symbol-pair backwards-number
backwards-half symbol-equal balance-take-away backwards-two-days symbol-ring substitution-three-chain
substitution-excess-deficit backwards-half-two-steps make-a-hundred almost-round divide-boats divide-share
digit-riddle misread-addend wheels-count handshakes-left heads-and-legs magic-cross remainder-both-ways
truth-and-lies reasoning-pigeonhole-socks reasoning-magic-square reasoning-cube-stairs
reasoning-round-robin-matches reasoning-four-rank-clues clock-strikes trees-between-houses circle-of-friends
ahead-and-behind square-formation joined-boards still-two-more ages-later new-books sum-of-two-before
two-patterns-at-once stick-triangles doubling half-the-pond three-stars bus-stop heaviest one-true-label
who-likes-what snail-in-the-well folded-rope equal-groups chickens-and-rabbits rope-folded-twice lamp-to-lamp
rectangle-formation passing-around ages-by-times count-the-twos squares-in-a-square empty-bottles
geo-count-segments geo-count-triangles-fan geo-count-rectangles-grid geo-count-squares-grid
geo-count-cubes-stair geo-count-cubes-corner geo-perimeter-stair geo-perimeter-joined-squares
geo-perimeter-cut-strips geo-clock-elapsed geo-symmetry-grid geo-grid-area-composite
geo-matchstick-triangles geo-matchstick-squares
river-crossing light-coin same-colour-balls warm-up-add warm-up-subtract warm-up-times warm-up-divide
warm-up-times-then-add warm-up-subtract-times warm-up-divide-then-add
warm-up-group-add warm-up-group-subtract warm-up-group-difference
warm-up-sum-divide warm-up-times-difference warm-up-divide-difference
warm-up-missing-factor warm-up-missing-divisor warm-up-missing-product
`.trim().split(/\s+/u));

function validateFamilyOutcomes(data) {
  const outcomes = data.family_outcomes;
  if (!object(outcomes) || ![Object.prototype, null].includes(Object.getPrototypeOf(outcomes))) fail("Invalid family outcomes");
  let right = 0, wrong = 0;
  for (const [family, counts] of Object.entries(outcomes)) {
    if (!familyIds.has(family)) fail("Unknown worksheet family");
    fields(counts, ["correct", "incorrect"], ["correct", "incorrect"]);
    integer(counts.correct, "family correct");
    integer(counts.incorrect, "family incorrect");
    if (!counts.correct && !counts.incorrect) fail("Empty family outcome");
    right += counts.correct;
    wrong += counts.incorrect;
  }
  if (right > data.correct || wrong > (data.attempted ?? data.questions) - data.correct) fail("Invalid family counts");
}

export function validateHistoryEvent(candidate) {
  fields(candidate, ["version", "id", "kind", "occurred_at", "device_id", "session_id", "question_id", "run_id", "log_id", "course", "data"],
    ["version", "id", "kind", "occurred_at", "device_id", "session_id", "run_id", "data"]);
  const e = candidate;
  if (e.version !== HISTORY_VERSION) fail("Unsupported history version");
  for (const key of ["id", "device_id", "session_id", "run_id"]) id(e[key], key);
  for (const key of ["question_id", "run_id", "log_id"]) if (e[key] !== undefined) id(e[key], key);
  if (typeof e.occurred_at !== "string" || !/^\d{4}-\d\d-\d\dT.*Z$/.test(e.occurred_at)
    || !Number.isFinite(Date.parse(e.occurred_at)) || new Date(e.occurred_at).toISOString() !== e.occurred_at) fail("Invalid occurrence time");
  if (e.course !== undefined) course(e.course);
  const question = () => id(e.question_id, "question_id");
  const run = (needsLog = false) => {
    id(e.run_id, "run_id"); course(e.course);
    if (needsLog) id(e.log_id, "log_id");
  };
  const d = e.data;
  const taskSource = () => {
    if (d.delivery_sha256 !== undefined && !/^[a-f0-9]{64}$/.test(d.delivery_sha256)) fail("Invalid task delivery digest");
    if (d.source_task_id !== undefined) text(d.source_task_id, "source task", 256);
  };
  switch (e.kind) {
    case "question_submitted":
      question(); fields(d, ["text", "modality", "media"], ["text", "modality"]);
      text(d.text, "question", 65536); choice(d.modality, "modality", ["text", "voice", "image", "selection"]); media(d.media);
      break;
    case "question_routed":
      question(); fields(d, ["conversation_route", "media", "teacher_id", "teacher_name"], ["conversation_route"]);
      choice(d.conversation_route, "conversation route", ["direct-action", "turn"]); media(d.media);
      if ((d.teacher_id === undefined) !== (d.teacher_name === undefined)) fail("Teacher id and name go together");
      if (d.teacher_id !== undefined) { id(d.teacher_id, "teacher id"); text(d.teacher_name, "teacher name", 64); }
      break;
    case "answer_delivered":
      question(); fields(d, ["text", "part_id", "media"], ["text", "part_id"]);
      text(d.text, "answer", 65536); id(d.part_id, "part_id"); media(d.media);
      break;
    case "request_failed":
      question(); fields(d, ["execution_id", "status", "reason"], ["execution_id", "status", "reason"]);
      id(d.execution_id, "execution id");
      choice(d.status, "request outcome", ["failed", "cancelled"]);
      choice(d.reason, "failure reason", ["request-error", "job-ended", "missing-artifact"]);
      break;
    case "course_delivered":
      question(); course(e.course); fields(d, ["artifact", "status", "snapshot_sha256", "event_count"], ["artifact", "status"]);
      text(d.artifact, "artifact", 2048); choice(d.status, "delivery status", ["partial", "complete"]);
      if (d.snapshot_sha256 !== undefined || d.event_count !== undefined) {
        if (typeof d.snapshot_sha256 !== "string" || !/^[a-f0-9]{64}$/.test(d.snapshot_sha256)) fail("Invalid delivered snapshot digest");
        integer(d.event_count, "event_count");
        if (!d.event_count) fail("Empty delivered snapshot");
      }
      break;
    case "run_started":
      run(); fields(d, ["mode", "previous_run_id"], ["mode"]);
      choice(d.mode, "run mode", ["start", "resume", "restart"]);
      if (d.previous_run_id !== undefined) id(d.previous_run_id, "previous_run_id");
      break;
    case "playback_position":
      run(true); fields(d, ["cursor", "step_id", "beat_id", "reason"], ["cursor", "reason"]);
      integer(d.cursor, "cursor"); choice(d.reason, "position reason", ["play", "view", "seek", "skip", "restore"]);
      for (const key of ["step_id", "beat_id"]) if (d[key] !== undefined) text(d[key], key, 256);
      break;
    case "beat_completed":
      run(true); fields(d, ["step_id", "beat_id", "presentation", "delivery_sha256"], ["step_id", "beat_id", "presentation"]);
      text(d.step_id, "step_id", 256); text(d.beat_id, "beat_id", 256);
      choice(d.presentation, "presentation", ["audio", "text"]);
      if (d.delivery_sha256 !== undefined && !/^[a-f0-9]{64}$/.test(d.delivery_sha256)) fail("Invalid playback delivery digest");
      break;
    case "narration_ended":
      run(true); fields(d, ["beat_id", "reason"], ["beat_id", "reason"]);
      text(d.beat_id, "beat_id", 256);
      choice(d.reason, "narration reason", ["ended", "disabled", "failed", "cancelled"]);
      break;
    case "task_attempt":
      run(true); fields(d, ["task_id", "operation_id", "result", "hints_used", "value", "delivery_sha256", "source_task_id"], ["task_id", "operation_id", "result", "hints_used"]);
      text(d.task_id, "task_id", 256); text(d.operation_id, "operation_id", 256);
      taskSource();
      choice(d.result, "task result", ["succeeded", "failed"]); integer(d.hints_used, "hints_used");
      if (d.value !== undefined && (typeof d.value !== "number" || !Number.isFinite(d.value))) fail("Invalid task value");
      break;
    case "task_hint":
      run(true); fields(d, ["task_id", "hint_index", "delivery_sha256", "source_task_id"], ["task_id", "hint_index"]);
      taskSource();
      text(d.task_id, "task_id", 256); integer(d.hint_index, "hint_index");
      break;
    case "lesson_taught":
      // Recorded by the learner-lessons service when a learner saves a
      // checked lesson they taught; one run per lesson.
      fields(d, ["lesson_id", "topic_id", "cards", "practice_tasks", "content_sha256"], ["lesson_id", "cards", "practice_tasks", "content_sha256"]);
      id(d.lesson_id, "lesson id");
      if (e.run_id !== `taught:${d.lesson_id}`) fail("A taught lesson is its own run");
      if (d.topic_id !== undefined && !isValidTopicId(d.topic_id)) fail("Invalid taught topic");
      integer(d.cards, "cards"); integer(d.practice_tasks, "practice_tasks");
      if (!d.cards) fail("A taught lesson has cards");
      if (typeof d.content_sha256 !== "string" || !/^[a-f0-9]{64}$/.test(d.content_sha256)) fail("Invalid taught lesson digest");
      break;
    case "worksheet_settled":
      // Recorded by the worksheet service when every question of a sheet is settled, and again when a reading put
      // right makes the score better; one run per sheet.
      fields(d, ["worksheet_id", "mode", "percent", "correct", "questions", "tower_floor", "teacher_id",
        "family_outcomes", "cleared_mistakes", "remaining_open_mistakes", "style", "attempted", "topic_results", "topic_correct", "warm_up_perfect", "learner_corrections", "source_explained"], ["worksheet_id", "mode", "percent", "correct", "questions"]);
      id(d.worksheet_id, "worksheet id");
      if (e.run_id !== `worksheet:${d.worksheet_id}`) fail("A worksheet is its own run");
      choice(d.mode, "worksheet mode", ["regular", ...WORKSHEET_MODES]);
      integer(d.correct, "correct"); integer(d.questions, "questions");
      if (!d.questions || d.correct > d.questions || d.percent !== scoreOf(d.correct, d.questions)) fail("Invalid worksheet score");
      if (d.family_outcomes !== undefined) validateFamilyOutcomes(d);
      if (d.mode === "review") {
        if (d.questions > 10 || d.warm_up_perfect || d.style !== undefined) fail("Invalid review");
        // Older reviews recorded a balance and sources. Accept them for history,
        // but replay always uses the individual paper's outcomes.
        if (d.family_outcomes === undefined || d.remaining_open_mistakes !== undefined || d.cleared_mistakes !== undefined) {
          integer(d.remaining_open_mistakes, "remaining mistakes");
          if (d.cleared_mistakes === undefined) fail("Missing review gains");
        }
      } else if (d.remaining_open_mistakes !== undefined) fail("Unexpected review balance");
      if (d.cleared_mistakes !== undefined) {
        if (!Array.isArray(d.cleared_mistakes) || d.cleared_mistakes.length > d.correct) fail("Invalid mistake count");
        const seen = new Set();
        for (const entry of d.cleared_mistakes) {
          fields(entry, ["family_id", "source_worksheet_id"], ["family_id", "source_worksheet_id"]);
          id(entry.family_id, "mistake family");
          if (entry.source_worksheet_id !== null) id(entry.source_worksheet_id, "missed worksheet");
          if (seen.has(entry.family_id)) fail("Duplicate mistake family");
          seen.add(entry.family_id);
        }
      }
      if (d.attempted !== undefined) {
        integer(d.attempted, "attempted");
        if (d.attempted < d.correct || d.attempted > d.questions) fail("Invalid worksheet attempts");
      }
      if (d.topic_results !== undefined) {
        if (!object(d.topic_results) || ![Object.prototype, null].includes(Object.getPrototypeOf(d.topic_results))) fail("Invalid topic results");
        let right = 0, wrong = 0;
        for (const [topic, counts] of Object.entries(d.topic_results)) {
          if (!isValidTopicId(topic)) fail("Invalid worksheet topic");
          fields(counts, ["attempted", "correct"], ["attempted", "correct"]);
          integer(counts.attempted, "topic attempts");
          integer(counts.correct, "topic correct");
          right += counts.correct;
          wrong += counts.attempted - counts.correct;
          if (!counts.attempted || counts.correct > counts.attempted || right > d.correct
            || wrong > (d.attempted ?? d.questions) - d.correct) fail("Invalid topic results");
        }
      }
      if (d.style !== undefined) choice(d.style, "worksheet style", WORKSHEET_STYLES);
      if (d.topic_correct !== undefined) {
        fields(d.topic_correct, WORKSHEET_TOPICS);
        if (![Object.prototype, null].includes(Object.getPrototypeOf(d.topic_correct))) fail("Invalid topic counts");
        let total = 0;
        for (const count of Object.values(d.topic_correct)) {
          integer(count, "topic count");
          total += count;
          if (!count || total > d.correct) fail("Invalid topic counts");
        }
      }
      if (d.learner_corrections !== undefined) {
        integer(d.learner_corrections, "learner corrections");
        if (d.learner_corrections > d.correct) fail("Too many learner corrections");
      }
      if (d.warm_up_perfect !== undefined) choice(d.warm_up_perfect, "warm-up result", d.correct ? [true, false] : [false]);
      if (d.source_explained !== undefined) choice(d.source_explained, "source explanation", d.mode === "drill" ? [true, false] : [false]);
      if (d.mode === "tower" ? !isFloor(d.tower_floor) : d.tower_floor !== undefined) fail("Invalid tower floor");
      if (d.teacher_id !== undefined) id(d.teacher_id, "teacher id");
      break;
    default: fail("Unknown history event kind");
  }
  // Copy only after validation; the caller cannot mutate a queued event later.
  return JSON.parse(JSON.stringify(e));
}

export function canonicalHistoryJson(value) {
  if (Array.isArray(value)) return `[${value.map(canonicalHistoryJson).join(",")}]`;
  if (object(value)) return `{${Object.keys(value).sort().map(key => `${JSON.stringify(key)}:${canonicalHistoryJson(value[key])}`).join(",")}}`;
  const encoded = JSON.stringify(value);
  if (encoded === undefined) fail("Non-JSON value");
  return encoded;
}

export function historyCourseKey(value) {
  course(value);
  return canonicalHistoryJson([value.kind, value.id, value.version]);
}
