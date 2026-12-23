import assert from "node:assert/strict";
import test from "node:test";
import { parseNumericAnswer } from "./numeric-answer.mjs";
import { topicCatalog } from "./topic-catalog.mjs";
import { BANK_ID, MIXED, QUESTIONS, STYLES, TOPICS, build, instances, pickQuestions } from "./worksheet-bank/index.mjs";
import { CURATED } from "./worksheet-bank/curated.mjs";
import { FAMILIES } from "./worksheet-bank/families.mjs";
import { WARM_UPS, pickWarmUps } from "./worksheet-bank/warm-ups.mjs";
import { WORKSHEET_TOPICS } from "./worksheet-request.mjs";

const range = (from, to) => Array.from({ length: to - from + 1 }, (_, index) => from + index);
const only = (list, what) => { assert.equal(list.length, 1, `${what}: ${JSON.stringify(list)}`); return list[0]; };
const count = (to, keep) => range(1, to).filter(keep).length;

/**
 * Each family worked out again from the numbers printed in its prompt, in the order they are printed, by acting the
 * story out or by trying every possible answer. Nothing here uses the bank's own numbers or its formulas.
 */
const SOLVERS = {
  // Walk from tree to tree.
  "interval-path-length": ([trees, gap]) => { let at = 0; for (let tree = 1; tree < trees; tree += 1) at += gap; return at; },
  // Put a flag down at the start and at every step until the end.
  "interval-flag-count": ([length, gap]) => { let flags = 0; for (let at = 0; at <= length; at += gap) flags += 1; return flags; },
  // Go from every pot to the next one, the last back to the first.
  "interval-circle": ([pots, gap]) => { let walked = 0, pot = 0; do { pot = (pot + 1) % pots; walked += gap; } while (pot !== 0); return walked; },
  // Cut until there are enough pieces.
  "interval-saw-time": ([pieces, minutes]) => { let have = 1, time = 0; while (have < pieces) { have += 1; time += minutes; } return time; },
  // Try every whole number of seconds for one flight.
  "interval-stairs": ([, low, seconds, , high]) => {
    const climb = (to, each) => { let time = 0; for (let floor = 1; floor < to; floor += 1) time += each; return time; };
    return climb(high, only(range(1, 60).filter(each => climb(low, each) === seconds), "seconds a flight"));
  },
  // Try every length of queue: one place is both the front-th and the back-th.
  "queue-total": ([front, back]) => only(range(1, 60).filter(total => range(1, total).some(place => place === front && total - place + 1 === back)), "queue"),
  "queue-between": ([first, last]) => count(100, place => place > first && place < last),
  "queue-from-back": ([total, front]) => range(1, total).reverse().indexOf(front) + 1,
  // Fill a register: the first ones paint, and the singers start within them.
  "overlap-either": ([paint, sing, both]) => new Set([...range(1, paint), ...range(paint - both + 1, paint - both + sing)]).size,
  // Try every overlap until the register has the right length.
  "overlap-both": ([total, apples, bananas]) => only(range(0, apples).filter(both => new Set([...range(1, apples), ...range(apples - both + 1, apples - both + bananas)]).size === total), "overlap"),
  // Hand over one at a time.
  "equal-give": ([more, fewer]) => { let given = 0; while (more > fewer) { more -= 1; fewer += 1; given += 1; } assert.equal(more, fewer); return given; },
  "equal-before": ([first, given]) => only(range(0, 60).filter(before => first - given === before + given), "before"),
  "sum-and-difference": ([total, more]) => only(range(0, total).map(red => [red, total - red]).filter(([red, blue]) => red - blue === more), "teams"),
  "sum-and-times": ([total, times]) => only(range(1, total).map(small => [small, total - small]).filter(([small, big]) => big === small * times), "cats"),
  // Move one from the fullest plate to the emptiest until they are level.
  "equal-three": ([a, b, c]) => {
    const plates = [a, b, c];
    while (Math.max(...plates) > Math.min(...plates)) { plates[plates.indexOf(Math.max(...plates))] -= 1; plates[plates.indexOf(Math.min(...plates))] += 1; }
    return plates[0];
  },
  "pattern-steps": terms => { const step = only([...new Set(terms.slice(1).map((term, index) => term - terms[index]))], "step"); return terms.at(-1) + step; },
  "pattern-growing-steps": terms => {
    const steps = terms.slice(1).map((term, index) => term - terms[index]);
    const more = only([...new Set(steps.slice(1).map((step, index) => step - steps[index]))], "growth");
    return terms.at(-1) + steps.at(-1) + more;
  },
  // String the beads: the shortest beginning that repeats through all that is shown, then on to the place asked for.
  "pattern-cycle-shape": (numbers, prompt) => {
    const shown = /：([▲●■★]+)……/u.exec(prompt)[1], beads = [...shown];
    const size = range(1, beads.length).find(length => beads.every((bead, index) => bead === beads[index % length]));
    while (beads.length < numbers[0]) beads.push(beads[beads.length - size]);
    return beads[numbers[0] - 1];
  },
  "pattern-cycle-count": ([lamps], prompt) => { const order = /“(.+)”/u.exec(prompt)[1].split("、"); return count(lamps, place => order[(place - 1) % order.length] === "红"); },
  // Ask the calendar.
  "pattern-weekday": ([days], prompt) => {
    const names = "日一二三四五六", date = new Date(Date.UTC(2026, 0, 4 + names.indexOf(/今天是星期(.)/u.exec(prompt)[1])));
    date.setUTCDate(date.getUTCDate() + days);
    return `星期${names[date.getUTCDay()]}`;
  },
  "balance-times": ([, each, count]) => { let oranges = 0; for (let fruit = 0; fruit < count; fruit += 1) oranges += each; return oranges; },
  // Give a squirrel a weight and add the weights up.
  "balance-chain": ([, rabbits, , squirrels]) => { const squirrel = 1, rabbit = Array(squirrels).fill(squirrel).reduce((a, b) => a + b), bear = Array(rabbits).fill(rabbit).reduce((a, b) => a + b); return count(200, some => some * squirrel <= bear); },
  "symbol-pair": ([pair, mixed]) => only(range(0, 60).flatMap(triangle => range(0, 60).filter(circle => triangle + triangle === pair && triangle + circle === mixed)), "circle"),
  "backwards-number": ([times, added, result]) => only(range(0, 100).filter(number => number * times + added === result), "number"),
  "backwards-half": ([more, left]) => only(range(1, 100).filter(total => total % 2 === 0 && total - total / 2 - more === left), "strawberries"),
  "make-a-hundred": ([a, b, c]) => a + b + c,
  "almost-round": ([a, b]) => a + b,
  // Seat them one by one.
  "divide-boats": ([people, seats]) => { let boats = 0, free = 0; for (let person = 0; person < people; person += 1) { if (!free) { boats += 1; free = seats; } free -= 1; } return boats; },
  // Deal round by round while there is enough for everyone.
  "divide-share": ([sweets, children]) => { let each = 0; while (sweets >= children) { sweets -= children; each += 1; } return [each, sweets]; },
  "digit-riddle": ([sum, more]) => only(range(10, 99).filter(number => { const [tens, ones] = String(number).split("").map(Number); return tens + ones === sum && tens - ones === more; }), "number"),

  "clock-strikes": ([, , , seconds]) => { const gap = only(range(1, 20).filter(each => (3 - 1) * each === seconds), "gap"); let time = 0; for (let strike = 2; strike <= 6; strike += 1) time += gap; return time; },
  "trees-between-houses": ([length, gap]) => count(length - 1, at => at % gap === 0),
  "circle-of-friends": ([children]) => String(new Set(range(0, children - 1).map(child => [child, (child + 1) % children].sort().join("-"))).size),
  "ahead-and-behind": ([ahead, behind]) => String([...range(1, ahead), "乐乐", ...range(1, behind)].length),
  "square-formation": ([place]) => only(range(1, 20).filter(side => range(1, side).some(at => at === place && side - at + 1 === place)), "side") ** 2,
  "joined-boards": ([board, total]) => only(range(0, board).filter(over => new Set([...range(1, board), ...range(board - over + 1, 2 * board - over)]).size === total), "overlap"),
  "still-two-more": ([given, more]) => only(range(0, 50).filter(apart => (100 + apart - given) - (100 + given) === more), "difference"),
  "ages-later": ([brother, sister, years]) => { for (let year = 0; year < years; year += 1) { brother += 1; sister += 1; } return String(brother - sister); },
  "new-books": ([first, second]) => { let bought = 0; while (second < first) { second += 1; bought += 1; } return String(bought); },
  "sum-of-two-before": terms => { terms.slice(2).forEach((term, index) => assert.equal(term, terms[index] + terms[index + 1])); return terms.at(-1) + terms.at(-2); },
  "two-patterns-at-once": terms => { const [a, , b, , c] = terms; assert.equal(b - a, c - b); assert.deepEqual([terms[1], terms[3], terms[5], terms[6]], [10, 9, 8, 7]); return c + (b - a); },
  // Lay the sticks: a triangle after the first shares one side.
  "stick-triangles": numbers => { const wanted = numbers.at(-1), sticks = triangles => { const laid = new Set(); for (let t = 0; t < triangles; t += 1) for (const side of [[t, t + 1], [t + 1, t + 2], [t, t + 2]]) laid.add(side.join()); return laid.size; };
    assert.deepEqual([1, 2, 3].map(sticks), [3, 5, 7]); return sticks(wanted); },
  doubling: terms => { terms.slice(1).forEach((term, index) => assert.equal(term, terms[index] * 2)); return terms.at(-1) * 2; },
  "half-the-pond": ([full]) => { const leaf = day => 2 ** day; return `第 ${only(range(1, full).filter(day => leaf(day) * 2 === leaf(full)), "day")} 天`; },
  "three-stars": ([three, mixed]) => only(range(0, 20).flatMap(star => range(0, 20).filter(diamond => star * 3 === three && star + diamond === mixed)), "diamond"),
  "bus-stop": ([off, on, now]) => only(range(off, 60).filter(before => before - off + on === now), "passengers"),
  heaviest: () => only(["小猫", "小狗", "小猪"].filter(one => ![["小猫", "小狗"], ["小狗", "小猪"]].some(([lighter]) => lighter === one)), "heaviest"),
  "one-true-label": () => only(["红盒", "蓝盒", "黄盒"].filter(sweets => [sweets === "红盒", sweets !== "蓝盒", sweets !== "红盒"].filter(Boolean).length === 1), "box"),
  "who-likes-what": () => {
    const things = ["画画", "唱歌", "跳舞"];
    return only(things.flatMap(cat => things.flatMap(dog => things.filter(rabbit => new Set([cat, dog, rabbit]).size === 3 && cat !== "唱歌" && cat !== "跳舞" && dog !== "唱歌"))), "rabbit");
  },
  "snail-in-the-well": ([depth, up, down]) => { let at = 0, day = 0; for (;;) { day += 1; at += up; if (at >= depth) return day; at -= down; } },
  // A rope of 100 places, folded in two and cut a quarter of the way along both layers.
  "folded-rope": () => { const cuts = new Set([25, 75]); let pieces = 1; for (let at = 1; at < 100; at += 1) if (cuts.has(at)) pieces += 1; return `${pieces} 段`; },
  "chickens-and-rabbits": ([animals, legs]) => only(range(0, animals).map(chickens => [chickens, animals - chickens]).filter(([chickens, rabbits]) => chickens * 2 + rabbits * 4 === legs), "animals"),
};
/** The only question with several right answers. */
const SEVERAL = { "equal-groups": ([children, above, below]) => range(above + 1, below - 1).filter(size => children % size === 0) };

const printed = prompt => (prompt.match(/\d+/gu) ?? []).map(Number);

/** Every "12 + 5 = 17", "6 ÷ 2 = 3" and "17 ÷ 5 = 3……2" in a text, worked out. Returns how many there were. */
function checkEquations(text) {
  let checked = 0;
  for (const [whole, left, right, rest] of text.matchAll(/(\d+(?: [-+×÷] \d+)+) = (\d+)(?:……(\d+))?/gu)) {
    const tokens = left.split(" ");
    if (rest !== undefined) {
      const [dividend, , divisor] = tokens.map(Number);
      assert.deepEqual([Math.floor(dividend / divisor), dividend % divisor], [Number(right), Number(rest)], whole);
    } else {
      assert.ok(tokens.length === 3 || tokens.every((token, index) => index % 2 === 0 || "+-".includes(token)), whole);
      let value = Number(tokens[0]);
      for (let at = 1; at < tokens.length; at += 2) { const next = Number(tokens[at + 1]); value = { "+": value + next, "-": value - next, "×": value * next, "÷": value / next }[tokens[at]]; }
      assert.equal(value, Number(right), whole);
    }
    checked += 1;
  }
  // Nothing that looks like an equation went unchecked.
  assert.equal(checked, (text.match(/=/gu) ?? []).length, text);
  return checked;
}

test("the bank has the agreed size, and every question names its place", () => {
  assert.ok(FAMILIES.length >= 20 && FAMILIES.length <= 30, `${FAMILIES.length} families`);
  assert.ok(CURATED.length >= 15 && CURATED.length <= 25, `${CURATED.length} curated`);
  assert.equal(new Set(QUESTIONS.map(family => family.family_id)).size, QUESTIONS.length);
  const topics = new Map(topicCatalog().list().map(topic => [topic.id, topic]));
  for (const family of QUESTIONS) {
    assert.ok(Object.hasOwn(TOPICS, family.topic), family.family_id);
    assert.ok([1, 2, 3].includes(family.level), family.family_id);
    assert.match(topics.get(family.taxonomy_topic_id)?.subject ?? "", /^Math/u, family.family_id);
    assert.ok(Object.hasOwn(SOLVERS, family.family_id) !== Object.hasOwn(SEVERAL, family.family_id), `${family.family_id} has one independent solution`);
  }
  assert.deepEqual(Object.keys(TOPICS), WORKSHEET_TOPICS);
  for (const topic of Object.keys(TOPICS)) assert.ok(FAMILIES.filter(family => family.topic === topic).length >= 5, `${topic} fills a sheet with new numbers every day`);
});

let total = 0;
for (const family of QUESTIONS) {
  test(`${family.family_id}: every question is right`, () => {
    const all = instances(family), prompts = new Set();
    assert.equal(new Set(all.map(({ instance_id }) => instance_id)).size, all.length);
    if (FAMILIES.includes(family)) assert.ok(all.length >= 28, `only ${all.length} questions`);
    for (const instance of all) {
      const question = build(family, instance), { prompt, explanation } = question, where = `${instance.instance_id}: ${prompt}`;
      prompts.add(prompt);
      const numbers = printed(prompt);
      if (SEVERAL[family.family_id]) assert.deepEqual(question.accepted, SEVERAL[family.family_id](numbers).map(answer => [String(answer)]), where);
      else {
        const solved = SOLVERS[family.family_id](numbers, prompt);
        if (question.kind === "choice") {
          assert.equal(question.answer, solved, where);
          assert.equal(question.options.filter(option => option === solved).length, 1, where);
          assert.ok(question.options.length >= 3 && question.options.length <= 4 && new Set(question.options).size === question.options.length, where);
        } else assert.deepEqual(question.accepted, [[solved].flat().map(String)], where);
      }
      for (const answers of question.accepted ?? []) {
        assert.equal(answers.length, question.blanks?.length ?? 1, where);
        for (const answer of answers) { const { form, value } = parseNumericAnswer(answer); assert.equal(form, "integer", where); assert.ok(value >= 1 && value <= 200, where); }
      }
      // What the learner is told: short, true, and it does name the answer.
      const equations = checkEquations(explanation);
      if (FAMILIES.includes(family)) assert.ok(equations >= 1, where);
      const sentences = explanation.split("。").filter(Boolean).length;
      assert.ok(sentences >= 2 && sentences <= 4, `${sentences} sentences: ${explanation}`);
      assert.ok(explanation.length <= 130, `${explanation.length}: ${explanation}`);
      for (const answer of question.answer ? [question.answer] : question.accepted.flat()) assert.ok(explanation.includes(answer), `${where} / ${explanation}`);
      assert.ok(prompt.length <= 110 && !/undefined|NaN|\s{2}/u.test(prompt + explanation), where);
    }
    assert.equal(prompts.size, all.length, "different numbers, different prompts");
    total += all.length;
  });
}

/** A repeatable source of chance. */
const chance = seed => () => { seed = (seed + 0x6D2B79F5) | 0; let t = Math.imul(seed ^ (seed >>> 15), 1 | seed); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
const DAY = 24 * 60 * 60 * 1000, NOW = Date.parse("2026-03-10T08:00:00Z");
const remember = (questions, at, status = "correct") => questions.map(({ family_id, instance_id }) => ({ family_id, instance_id, status, created_at: new Date(at).toISOString() }));

test("a sheet of five has no family twice, at most two choices, and goes from plain to hard", () => {
  for (const topic of [MIXED, ...Object.keys(TOPICS)]) for (const style of STYLES) for (const seed of range(1, 40)) {
    const sheet = pickQuestions({ size: 5, style, topic, now: NOW, random: chance(seed) });
    assert.equal(sheet.length, 5);
    assert.equal(new Set(sheet.map(question => question.family_id)).size, 5);
    assert.deepEqual(sheet.map(question => question.level), sheet.map(question => question.level).sort());
    assert.ok(sheet.filter(question => question.kind === "choice").length <= 2);
    if (topic === MIXED) assert.equal(new Set(sheet.map(question => question.topic)).size, 5);
    else assert.ok(sheet.every(question => question.topic === topic));
  }
});

test("thinking asks for more than foundation does", () => {
  const mean = style => range(1, 200).flatMap(seed => pickQuestions({ size: 5, style, topic: MIXED, now: NOW, random: chance(seed) })).reduce((sum, question) => sum + question.level, 0) / 1000;
  assert.ok(mean("foundation") < 1.6, `${mean("foundation")}`);
  assert.ok(mean("thinking") > 2, `${mean("thinking")}`);
});

test("one topic every day, three times a day: no question comes back within seven days", () => {
  for (const topic of [MIXED, ...Object.keys(TOPICS)]) {
    let history = [];
    for (const turn of range(0, 41)) {
      const now = NOW + turn * DAY / 3;
      const sheet = pickQuestions({ size: 5, style: "thinking", topic, history, now, random: chance(turn + 1) });
      const week = new Set(history.filter(entry => Date.parse(entry.created_at) > now - 7 * DAY).map(entry => entry.instance_id));
      for (const question of sheet) assert.ok(!week.has(question.instance_id), `${topic} ${question.instance_id}`);
      history = [...remember(sheet, now), ...history];
    }
  }
});

test("what went wrong comes back first with other numbers, but not more than two at a time", () => {
  const first = pickQuestions({ size: 5, style: "thinking", topic: "intervals", now: NOW, random: chance(3) }).filter(question => question.instance_id !== question.family_id);
  const wrong = first.slice(0, 1), history = remember(first, NOW, "correct").map(entry => entry.family_id === wrong[0].family_id ? { ...entry, status: "incorrect" } : entry);
  for (const topic of ["intervals", MIXED]) for (const seed of range(1, 30)) {
    const back = pickQuestions({ size: 5, style: "thinking", topic, history, now: NOW + DAY, random: chance(seed) }).filter(question => question.family_id === wrong[0].family_id);
    assert.equal(back.length, 1);
    assert.notEqual(back[0].instance_id, wrong[0].instance_id);
  }
  // Another topic was asked for: the old mistake waits.
  assert.ok(pickQuestions({ size: 5, style: "thinking", topic: "queues", history, now: NOW + DAY, random: chance(1) }).every(question => question.topic === "queues"));
  const all = remember(FAMILIES.filter(family => family.topic === "queues").map(family => build(family, instances(family)[0])), NOW, "incorrect");
  const returned = range(1, 40).map(seed => pickQuestions({ size: 5, style: "thinking", topic: MIXED, history: all, now: NOW + DAY, random: chance(seed) }).filter(question => question.topic === "queues").length);
  assert.ok(returned.every(some => some === 2), returned.join());
});

test("a mistake put right since, and a reading that was never settled, bring nothing back", () => {
  const [family] = FAMILIES, question = build(family, instances(family)[0]);
  const often = history => range(1, 60).filter(seed => pickQuestions({ size: 5, style: "foundation", topic: MIXED, history, now: NOW + 9 * DAY, random: chance(seed) }).some(({ family_id }) => family_id === family.family_id)).length;
  const right = remember([question], NOW + DAY, "correct"), wrong = remember([question], NOW, "incorrect");
  assert.equal(often(wrong), 60);
  assert.equal(often([...right, ...wrong]), often([]));
  for (const status of ["unclear", "service_error", "pending", "unanswered"]) assert.equal(often(remember([question], NOW, status)), often([]), status);
  // Unsettled since: the mistake before it still counts.
  assert.equal(often([...remember([question], NOW + DAY, "unclear"), ...wrong]), 60);
});

const everyInstance = families => families.flatMap(family => instances(family).map(instance => build(family, instance)));

test("a question of this week never comes back while there is another one left, in its topic or outside it", () => {
  const patterns = QUESTIONS.filter(family => family.topic === "patterns"), one = family => instances(family).length === 1;
  const week = history => new Set(history.map(entry => entry.instance_id));
  // Every fixed question of the bank was asked yesterday: only families with new numbers are left.
  const fixed = remember(everyInstance(QUESTIONS.filter(one)), NOW - DAY);
  for (const topic of [MIXED, ...Object.keys(TOPICS)]) for (const style of STYLES) for (const size of [5, 10]) for (const seed of range(1, 20)) {
    const sheet = pickQuestions({ size, style, topic, history: fixed, now: NOW, random: chance(seed) });
    assert.ok(sheet.every(question => !week(fixed).has(question.instance_id)), `${topic} ${size}`);
    assert.equal(new Set(sheet.map(question => question.instance_id)).size, size);
    // The five families that have new numbers left come first, then the same ones again: the topic is not left.
    if (size === 5 || topic === MIXED) assert.equal(new Set(sheet.map(question => question.family_id)).size, size);
    if (topic !== MIXED) assert.ok(sheet.every(question => question.topic === topic), topic);
  }
  // Only choices are left of the topic: they are taken, although a sheet is mostly written.
  const isChoice = family => build(family, instances(family)[0]).kind === "choice";
  const noWriting = remember(everyInstance(patterns.filter(family => !isChoice(family))), NOW - DAY);
  const choices = pickQuestions({ size: 5, style: "thinking", topic: "patterns", history: noWriting, now: NOW, random: chance(1) });
  assert.ok(choices.every(question => !week(noWriting).has(question.instance_id)));
  assert.ok(choices.every(question => question.topic === "patterns"));
  assert.equal(new Set(choices.map(question => question.family_id)).size, patterns.filter(isChoice).length);
  // Nothing at all is left of it.
  const all = remember(everyInstance(patterns), NOW - DAY);
  assert.ok(pickQuestions({ size: 5, style: "thinking", topic: "patterns", history: all, now: NOW, random: chance(1) }).every(question => question.topic !== "patterns"));
});

test("a bank used up this week starts over with what was asked longest ago", () => {
  let at = NOW;
  const order = [...QUESTIONS].sort((a, b) => Number(b.topic === "patterns") - Number(a.topic === "patterns"));
  const history = everyInstance(order).flatMap(question => remember([question], at += 1000)).reverse();
  const sheet = pickQuestions({ size: 5, style: "thinking", topic: "patterns", history, now: at + 1000, random: chance(1) });
  assert.equal(new Set(sheet.map(question => question.family_id)).size, 5);
  assert.ok(sheet.every(question => question.topic === "patterns"));
  assert.ok(sheet.some(question => question.instance_id === instances(order[0])[0].instance_id));
});

test("any number of questions can be had of any topic, week after week, with families repeated only when there are no more", () => {
  for (const topic of [MIXED, ...Object.keys(TOPICS)]) for (const style of STYLES) {
    const families = QUESTIONS.filter(family => topic === MIXED || family.topic === topic).length;
    for (const size of range(1, 20)) {
      const sheet = pickQuestions({ size, style, topic, now: NOW, random: chance(size) }), what = `${topic} ${style} ${size}`;
      assert.equal(sheet.length, size, what);
      assert.equal(new Set(sheet.map(question => question.prompt)).size, size, what);
      assert.ok(topic === MIXED || sheet.every(question => question.topic === topic), what);
      const times = Object.values(Object.groupBy(sheet, question => question.family_id)).map(list => list.length);
      assert.equal(times.length, Math.min(size, families), what);
      if (size <= families) assert.ok(sheet.filter(question => question.kind === "choice").length <= Math.max(1, Math.ceil(size * .4)), what);
      assert.deepEqual(sheet.map(question => question.level), sheet.map(question => question.level).sort(), what);
    }
    // The longest sheet every day of a week: nothing comes twice, and the topic is not left.
    let history = [];
    for (const day of range(0, 6)) {
      const now = NOW + day * DAY, sheet = pickQuestions({ size: 20, style, topic, history, now, random: chance(day) }), asked = new Set(history.map(entry => entry.instance_id));
      assert.ok(sheet.length === 20 && sheet.every(question => !asked.has(question.instance_id) && (topic === MIXED || question.topic === topic)), `${topic} day ${day}`);
      history = [...remember(sheet, now), ...history];
    }
  }
  // Also when everything was asked this week, one sheet asks nothing twice.
  const all = remember(everyInstance(QUESTIONS), NOW - DAY);
  assert.equal(new Set(pickQuestions({ size: 20, style: "thinking", topic: "queues", history: all, now: NOW, random: chance(1) }).map(question => question.instance_id)).size, 20);
});

test("any number of warm-ups: the kinds in equal parts, the quickest first, and no line of the table twice", () => {
  for (const count of range(0, 20)) for (const seed of range(1, 15)) {
    const warmUps = pickWarmUps({ count, now: NOW, random: chance(seed * 100 + count) });
    assert.equal(new Set(warmUps.map(question => question.prompt)).size, count);
    const kinds = warmUps.map(({ prompt }) => (prompt.match(/[-+×÷]/gu)).length > 1 ? 2 : /[×÷]/u.test(prompt) ? 1 : 0);
    assert.deepEqual(kinds, [...kinds].sort());
    assert.deepEqual([0, 1, 2].map(kind => kinds.filter(one => one === kind).length), [2, 1, 0].map(more => Math.floor((count + more) / 3)));
    const lines = warmUps.filter((_, index) => kinds[index] === 1).map(({ explanation }) => /口诀：(.+?)。/u.exec(explanation)[1]);
    assert.equal(new Set(lines).size, lines.length, lines.join());
    if (count >= 9) assert.equal(new Set(warmUps.map(question => question.family_id)).size, WARM_UPS.length);
  }
});

test("where a weekday stands among the choices says nothing about whether it is right", () => {
  const family = FAMILIES.find(({ family_id }) => family_id === "pattern-weekday"), names = "一二三四五六日", all = everyInstance([family]);
  const day = option => names.indexOf(option.at(-1));
  const places = [0, 0, 0, 0];
  // What a child could go by without counting: the one in the middle of the others, the only one alone, the first, the last.
  const guesses = { between: 0, alone: 0 };
  for (const { options, answer } of all) {
    places[options.indexOf(answer)] += 1;
    const has = (option, step) => options.some(other => day(other) === (day(option) + step + 7) % 7);
    const right = which => { const found = options.filter(which); return found.includes(answer) ? 1 / found.length : 0; };
    guesses.between += right(option => has(option, 1) && has(option, -1));
    guesses.alone += right(option => !has(option, 1) && !has(option, -1));
  }
  for (const some of places) assert.ok(Math.abs(some / all.length - .25) < .05, places.join());
  for (const [guess, some] of Object.entries(guesses)) assert.ok(some / all.length < .3, `${guess}: ${some / all.length}`);
});

/** Counted out: no operator of the language is used on two of the printed numbers but adding and taking away one. */
const COUNT = {
  "+": (a, b) => { for (let step = 0; step < b; step += 1) a += 1; return a; },
  "-": (a, b) => { for (let step = 0; step < b; step += 1) a -= 1; return a; },
  "×": (rows, columns) => { let dots = 0; for (let row = 0; row < rows; row += 1) for (let column = 0; column < columns; column += 1) dots += 1; return dots; },
  "÷": (dots, rows) => { let times = 0; while (dots > 0) { for (let taken = 0; taken < rows; taken += 1) dots -= 1; times += 1; } assert.equal(dots, 0, "nothing left over"); return times; },
};
/** What a printed sum comes to: multiplying and dividing before adding and taking away, as the term teaches it. */
function solveSum(prompt) {
  const parts = /^(\d+(?: [-+×÷] \d+){1,2}) = \?$/u.exec(prompt)[1].split(" ").map(part => /\d/u.test(part) ? Number(part) : part);
  for (const signs of ["×÷", "+-"]) for (let at = 1; at < parts.length;) {
    if (signs.includes(parts[at])) parts.splice(at - 1, 3, COUNT[parts[at]](parts[at - 1], parts[at + 1])); else at += 2;
  }
  return only(parts, prompt);
}

test("every warm-up is right, within what the term expects at a glance, and explained", () => {
  assert.equal(new Set([...QUESTIONS, ...WARM_UPS].map(family => family.family_id)).size, QUESTIONS.length + WARM_UPS.length);
  const topics = new Map(topicCatalog().list().map(topic => [topic.id, topic])), prompts = new Set(), signs = new Set();
  let asked = 0;
  for (const family of WARM_UPS) {
    assert.match(topics.get(family.taxonomy_topic_id)?.subject ?? "", /^Math/u, family.family_id);
    assert.ok(instances(family).length >= 28, family.family_id);
    for (const question of everyInstance([family])) {
      const { prompt, explanation, accepted } = question, answer = solveSum(prompt);
      assert.deepEqual([question.kind, question.answer_format, accepted], ["calculation", "number", [[String(answer)]]], prompt);
      assert.ok(answer >= 2 && answer <= 100, prompt);
      const [sum] = prompt.split(" ="), numbers = printed(sum);
      for (const sign of sum.match(/[-+×÷]/gu)) signs.add(sign);
      assert.ok(numbers.every(number => number <= 99), prompt);
      for (const [, a, sign, b] of sum.matchAll(/(\d+) ([×÷]) (\d+)/gu)) assert.ok(sign === "×" ? a >= 2 && a <= 9 && b >= 2 && b <= 9 : b >= 2 && b <= 9 && a / b >= 2 && a / b <= 9, prompt);
      assert.ok(checkEquations(explanation) >= 1, explanation);
      assert.ok(explanation.includes(String(answer)) && explanation.length <= 60 && !/undefined|NaN/u.test(prompt + explanation), explanation);
      prompts.add(prompt);
      asked += 1;
    }
  }
  assert.equal(prompts.size, asked, "different numbers, different prompts");
  assert.deepEqual([...signs].sort(), ["+", "-", "×", "÷"].sort());
  // The rhymes, as they are learnt by heart.
  const rhymes = Object.fromEntries(everyInstance(WARM_UPS.filter(({ family_id }) => family_id === "warm-up-times")).map(({ prompt, explanation }) => [prompt.split(" =")[0], /口诀：(.+?)。/u.exec(explanation)[1]]));
  assert.deepEqual(["2 × 3", "5 × 2", "4 × 3", "4 × 5", "7 × 6", "9 × 9"].map(sum => rhymes[sum]), ["二三得六", "二五一十", "三四十二", "四五二十", "六七四十二", "九九八十一"]);
});

test("a sheet warms up with adding or subtracting, the tables, and two steps, and not with the same sum twice a week", () => {
  let history = [];
  for (const turn of range(0, 41)) {
    const now = NOW + turn * DAY / 3, warmUps = pickWarmUps({ count: 3, history, now, random: chance(turn) });
    assert.deepEqual(warmUps.map(({ prompt }) => (prompt.match(/[-+×÷]/gu)).length), [1, 1, 2]);
    assert.match(warmUps[0].prompt, /[-+]/u);
    assert.match(warmUps[1].prompt, /[×÷]/u);
    const week = new Set(history.filter(entry => Date.parse(entry.created_at) > now - 7 * DAY).map(entry => entry.instance_id));
    for (const { instance_id } of warmUps) assert.ok(!week.has(instance_id), instance_id);
    history = [...remember(warmUps, now), ...history];
  }
  assert.deepEqual(pickWarmUps({ count: 3, now: NOW, random: chance(5) }), pickWarmUps({ count: 3, now: NOW, random: chance(5) }));
  // Warm-ups, right or wrong, are no reason to ask one question of the bank rather than another.
  const wrong = history.map(entry => ({ ...entry, status: "incorrect" }));
  for (const seed of range(1, 20)) assert.deepEqual(pickQuestions({ size: 5, style: "thinking", topic: MIXED, history: wrong, now: NOW + 15 * DAY, random: chance(seed) }), pickQuestions({ size: 5, style: "thinking", topic: MIXED, now: NOW + 15 * DAY, random: chance(seed) }));
  // All asked this week: they go round again instead of running out.
  for (const count of [3, 20]) assert.equal(new Set(pickWarmUps({ count, history: remember(everyInstance(WARM_UPS), NOW), now: NOW, random: chance(1) }).map(question => question.instance_id)).size, count);
});

test("the bank is named, and thousands of questions were checked", () => {
  assert.equal(BANK_ID, "cn-g2-spring-math");
  assert.ok(total > 3000, `${total}`);
});
