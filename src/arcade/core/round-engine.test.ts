import { describe, expect, it } from "vitest";
import { expectedAnswer, makeFact, skillById, type Item } from "./facts";
import type { AnswerRecord } from "./fact-states";
import { createRng } from "./rng";
import { ROUND_TIMING, RoundEngine, streakBonus, type Clock, type RoundEvent, type RoundMode, type RoundOptions, type RoundSummary } from "./round-engine";

class FakeClock implements Clock {
  time = Date.UTC(2026, 10, 26, 17);
  private queue: { at: number; run: () => void; id: number }[] = [];
  private nextId = 1;
  now() { return this.time; }
  setTimeout(run: () => void, ms: number) { const id = this.nextId++; this.queue.push({ at: this.time + ms, run, id }); return id; }
  clearTimeout(handle: unknown) { this.queue = this.queue.filter(entry => entry.id !== handle); }
  advance(ms: number) {
    const end = this.time + ms;
    for (;;) {
      this.queue.sort((a, b) => a.at - b.at || a.id - b.id);
      const next = this.queue[0];
      if (!next || next.at > end) break;
      this.queue.shift();
      this.time = next.at;
      next.run();
    }
    this.time = end;
  }
}

const skill = skillById("add-sub-10")!;
const PLAN: Item[] = [[3, 4], [5, 2], [6, 1], [2, 2], [4, 4]].map(([a, b]) => ({ fact: makeFact("add", a, b), form: "result" as const }));

function setup(mode: RoundMode = "answer", plan = PLAN, extra: Partial<RoundOptions> = {}) {
  const clock = new FakeClock();
  const answers: AnswerRecord[] = [];
  const events: RoundEvent[] = [];
  let summary: RoundSummary | null = null;
  const engine = new RoundEngine({
    roundId: "round-1", skill, gameId: "margin-run", plan, mode, input: mode === "answer" ? "keypad" : "tap", rng: createRng(7), clock,
    onAnswer: answer => answers.push(answer), onEnd: value => { summary = value; }, ...extra,
  });
  engine.subscribe(event => events.push(event));
  engine.start();
  clock.advance(ROUND_TIMING.countdownStepMs * 3);
  return { engine, clock, answers, events, summary: () => summary };
}
const current = (engine: RoundEngine) => expectedAnswer(engine.snapshot().item!);

describe("round engine", () => {
  it("counts down, then shows the first item", () => {
    const { engine, events } = setup();
    expect(events.map(event => event.type)).toEqual(["round_start", "countdown", "countdown", "countdown", "item_shown"]);
    expect(engine.snapshot()).toMatchObject({ phase: "asking", index: 0, tokens: ["3", "+", "4", "=", null] });
  });

  it("accepts a correct number at once and times it to acceptance", () => {
    const { engine, clock, answers, events } = setup();
    clock.advance(1800);
    engine.type("7");
    expect(answers[0]).toMatchObject({ factId: "add:3:4", result: "correct", given: 7, totalMs: 1800, input: "keypad" });
    expect(events.at(-1)).toMatchObject({ type: "answer_correct", streak: 1, gained: 5, quick: true });
    clock.advance(ROUND_TIMING.correctMs);
    expect(engine.snapshot().index).toBe(1);
  });

  it("judges a wrong number the moment no further digit could make it right", () => {
    const plan: Item[] = [{ fact: makeFact("add", 6, 6), form: "result" }, ...PLAN];
    const { engine, clock, answers } = setup("answer", plan);
    // "1" could still become 12: wait for the next digit, however long it takes.
    engine.type("1");
    clock.advance(5000);
    expect(answers).toHaveLength(0);
    engine.type("13");
    expect(answers[0]).toMatchObject({ result: "wrong", given: 13 });
    expect(engine.snapshot()).toMatchObject({ phase: "feedback", typed: "" });
    clock.advance(ROUND_TIMING.wrongMs);
    // A single wrong digit that no second digit could fix is judged at once too.
    engine.type("8");
    expect(answers[1]).toMatchObject({ result: "wrong", given: 8 });
    clock.advance(ROUND_TIMING.wrongMs);
    // ✓ judges whatever has been typed.
    engine.type("1");
    engine.confirm();
    expect(answers[2]).toMatchObject({ result: "wrong", given: 1 });
  });

  it("brings a missed fact back 2–4 items later and resets only the streak", () => {
    const { engine, clock, events } = setup();
    engine.type(String(current(engine)));
    clock.advance(ROUND_TIMING.correctMs);
    engine.type("9");
    expect(engine.snapshot()).toMatchObject({ streak: 0, inkDrops: 5 });
    expect(events.at(-1)).toMatchObject({ type: "answer_wrong", expected: 7, given: 9 });
    const seen: string[] = [];
    for (let i = 0; i < 3; i++) {
      clock.advance(ROUND_TIMING.wrongMs + ROUND_TIMING.correctMs);
      seen.push(engine.snapshot().item!.fact.id);
      engine.type(String(current(engine)));
    }
    expect(seen).toContain("add:5:2");
  });

  it("offers Show me after 8 s and records it as shown", () => {
    const { engine, clock, answers, events } = setup();
    clock.advance(ROUND_TIMING.hintMs);
    expect(engine.snapshot().hint).toBe(true);
    expect(events.at(-1)).toMatchObject({ type: "show_me_hint" });
    engine.showMe();
    expect(answers[0]).toMatchObject({ result: "shown" });
    expect(answers[0].given).toBeUndefined();
    expect(events.at(-1)).toMatchObject({ type: "answer_shown", expected: 7 });
  });

  it("excludes paused time from the answer time", () => {
    const { engine, clock, answers } = setup();
    clock.advance(1000);
    engine.pause();
    clock.advance(60_000);
    engine.type("7");
    expect(answers).toHaveLength(0);
    engine.resume();
    clock.advance(500);
    engine.type("7");
    expect(answers[0].totalMs).toBe(1500);
  });

  it("plays a two-choice round and records both choices and the side", () => {
    const { engine, answers, clock } = setup("choice");
    const [left, right] = engine.snapshot().choices!;
    const side = left === 7 ? "left" : "right";
    expect([left, right]).toContain(7);
    engine.choose(side);
    expect(answers[0]).toMatchObject({ result: "correct", side, choices: [left, right], input: "tap" });
    clock.advance(ROUND_TIMING.correctMs);
    const choices = engine.snapshot().choices!;
    engine.choose(choices[0] === current(engine) ? "right" : "left");
    expect(answers[1].result).toBe("wrong");
  });

  it("moves on at once when the child picks the right answer after a miss, without a new attempt", () => {
    const { engine, clock, answers, events } = setup("choice");
    const [left] = engine.snapshot().choices!;
    const wrongSide = left === 7 ? "right" : "left";
    const rightSide = wrongSide === "left" ? "right" : "left";
    engine.choose(wrongSide);
    expect(engine.snapshot().phase).toBe("feedback");
    clock.advance(300);
    engine.choose(wrongSide);
    expect(engine.snapshot()).toMatchObject({ phase: "feedback", index: 0 });
    engine.choose(rightSide);
    expect(events.at(-2)).toMatchObject({ type: "answer_corrected", index: 0, given: 7, side: rightSide });
    expect(engine.snapshot()).toMatchObject({ phase: "asking", index: 1, streak: 0 });
    expect(answers).toHaveLength(1);
    expect(answers[0].result).toBe("wrong");
    // The cancelled feedback timer must not skip the next item.
    clock.advance(ROUND_TIMING.wrongMs);
    expect(engine.snapshot()).toMatchObject({ phase: "asking", index: 1 });
  });

  it("lets the number pad fix a miss or a Show me by typing the answer, at once", () => {
    const { engine, answers, events } = setup();
    engine.type("9");
    expect(engine.snapshot()).toMatchObject({ phase: "feedback", typed: "" });
    engine.type("7");
    expect(events.at(-2)).toMatchObject({ type: "answer_corrected", index: 0, given: 7 });
    expect(engine.snapshot()).toMatchObject({ phase: "asking", index: 1 });
    engine.showMe();
    engine.type("7");
    expect(engine.snapshot()).toMatchObject({ phase: "asking", index: 2 });
    expect(answers.map(answer => answer.result)).toEqual(["wrong", "shown"]);
  });

  it("fixes a miss even when another slip comes first: only the newest digits count", () => {
    const plan: Item[] = [{ fact: makeFact("add", 6, 6), form: "result" }, ...PLAN];
    const { engine, answers } = setup("answer", plan);
    // The page sends the whole typed value, so "9" then "4" then "1", "2" arrive as growing strings.
    engine.type("9");
    expect(answers[0]).toMatchObject({ result: "wrong", given: 9 });
    engine.type("4");
    expect(engine.snapshot()).toMatchObject({ phase: "feedback", typed: "" });
    engine.type("1");
    expect(engine.snapshot()).toMatchObject({ phase: "feedback", typed: "1" });
    engine.type("12");
    expect(engine.snapshot()).toMatchObject({ phase: "asking", index: 1 });
    expect(answers).toHaveLength(1);
  });

  it("adds streak bonuses and ends with a summary; leaving early keeps answers", () => {
    expect([1, 2, 3, 4, 5, 10, 15].map(streakBonus)).toEqual([0, 0, 5, 0, 10, 15, 15]);
    const full = setup();
    for (let i = 0; i < PLAN.length; i++) {
      full.engine.type(String(current(full.engine)));
      full.clock.advance(ROUND_TIMING.correctMs);
    }
    expect(full.summary()).toMatchObject({ reason: "finished", answered: 5, correct: 5, bestStreak: 5, inkDrops: 5 * 5 + 5 + 10 });
    const early = setup();
    early.engine.type("7");
    early.engine.leave();
    expect(early.summary()).toMatchObject({ reason: "left", answered: 1 });
    expect(early.engine.snapshot().phase).toBe("results");
  });

  it("records each item's outcome, and says when a streak of 3 or more breaks", () => {
    const { engine, clock, events, summary } = setup();
    for (let i = 0; i < 3; i++) { engine.type(String(current(engine))); clock.advance(ROUND_TIMING.correctMs); }
    expect(events.some(event => event.type === "streak_lost")).toBe(false);
    // A miss, then the fix: the streak of 3 is lost, the item counts as fixed.
    const expected = current(engine);
    engine.type(String((expected + 1) % 10));
    expect(events.at(-2)).toMatchObject({ type: "answer_wrong" });
    expect(events.at(-1)).toEqual({ type: "streak_lost", streak: 3 });
    engine.type(String(expected));
    // A Show me left unfixed: no streak to lose, so no second event.
    engine.showMe();
    clock.advance(ROUND_TIMING.shownMs);
    expect(events.filter(event => event.type === "streak_lost")).toHaveLength(1);
    expect(engine.snapshot().outcomes).toEqual(["right", "right", "right", "fixed", "missed"]);
    expect(summary()).toMatchObject({ reason: "finished", outcomes: ["right", "right", "right", "fixed", "missed"] });
  });

  it("body input: times the answer from the child's return to the middle, and gives longer to fix a miss", () => {
    const { engine, clock, answers } = setup("choice", PLAN, { input: "body", timing: { wrongMs: 2600 } });
    const correctSide = () => (engine.snapshot().choices![0] === current(engine) ? "left" : "right");
    // The walk back to the middle takes 1.5 s; the answer comes 2 s after that.
    clock.advance(1500);
    engine.restartAnswerClock();
    clock.advance(2000);
    engine.choose(correctSide());
    expect(answers[0]).toMatchObject({ result: "correct", totalMs: 2000, input: "body" });
    // Too late to restart once the item is answered.
    engine.restartAnswerClock();
    clock.advance(ROUND_TIMING.correctMs);
    // A wrong pick: the fix is still accepted 2.4 s later, past the usual 1.5 s.
    const wrong = correctSide() === "left" ? "right" : "left";
    const right = correctSide();
    engine.choose(wrong);
    clock.advance(2400);
    expect(engine.snapshot().phase).toBe("feedback");
    engine.choose(right);
    expect(engine.snapshot().outcomes).toEqual(["right", "fixed"]);
  });

  it("replays the same round from the same seed", () => {
    const log = () => {
      const { engine, clock, events } = setup("choice");
      for (let i = 0; i < 5; i++) { engine.choose("left"); clock.advance(ROUND_TIMING.wrongMs); }
      return events;
    };
    expect(log()).toEqual(log());
  });
});
