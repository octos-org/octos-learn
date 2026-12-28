import assert from "node:assert/strict";
import test from "node:test";
import { parseNumericAnswer } from "./numeric-answer.mjs";
import { topicCatalog } from "./topic-catalog.mjs";
import { BANK_ID, BANK_VERSION, MIXED, QUESTIONS, STYLES, TOPICS, build, instances, pickAlike, pickFloor, pickQuestions } from "./worksheet-bank/index.mjs";
import { ALIKE, CURATED } from "./worksheet-bank/curated.mjs";
import * as olympiad from "./worksheet-bank/olympiad.mjs";
import { FAMILIES } from "./worksheet-bank/families.mjs";
import { WARM_UPS, pickWarmUps, pickWarmUpsAlike } from "./worksheet-bank/warm-ups.mjs";
import { answerKeys, publicWorksheet } from "./worksheet-packs.mjs";
import { worksheetCounts } from "./worksheet-facts.mjs";
import { WORKSHEET_TOPICS, isWorksheetDiagram } from "./worksheet-request.mjs";

const range = (from, to) => Array.from({ length: to - from + 1 }, (_, index) => from + index);
const only = (list, what) => { assert.equal(list.length, 1, `${what}: ${JSON.stringify(list)}`); return list[0]; };
const count = (to, keep) => range(1, to).filter(keep).length;

// Geometry solvers see only what is printed, including the public diagram. Never inspect private params.
function gridBoxes({ rows, cols }, squares) {
  let total = 0;
  for (let y = 0; y < rows; y++) for (let x = 0; x < cols; x++) {
    for (let b = y + 1; b <= rows; b++) for (let r = x + 1; r <= cols; r++) {
      if (!squares || b - y === r - x) total++;
    }
  }
  return total;
}

function cubeCount({ heights }) {
  let cubes = 0;
  for (const row of heights) for (const column of row) cubes += column;
  return cubes;
}

// Build the figures edge by edge. Two neighbouring tiles either share one match or hide both copies of a side.
function edges(n, triangles, outsideOnly = false) {
  const sticks = new Set();
  for (let i = 0; i < n; i++) {
    const vertices = triangles ? [i, i + 1, i + 2] : [2 * i, 2 * i + 1, 2 * i + 3, 2 * i + 2];
    vertices.forEach((a, j) => {
      const b = vertices[(j + 1) % vertices.length], key = [Math.min(a, b), Math.max(a, b)].join(",");
      if (outsideOnly && sticks.has(key)) sticks.delete(key);
      else sticks.add(key);
    });
  }
  return sticks.size;
}

const geometrySolvers = {
  "geo-count-segments": (_, __, { gaps }) => {
    let segments = 0;
    for (let i = 0; i < gaps.length; i++) for (let j = i + 1; j <= gaps.length; j++) segments++;
    return segments;
  },
  "geo-count-triangles-fan": (_, __, { rays, bars }) => {
    // List every triple of intersections, counting only triples joined on three different lines.
    const vertices = [range(0, rays - 1)];
    for (let bar = 0; bar <= bars; bar++) for (let ray = 0; ray < rays; ray++) vertices.push([ray, rays + bar]);
    const common = (a, b) => a.find(line => b.includes(line));
    let triangles = 0;
    vertices.forEach((a, i) => vertices.slice(i + 1).forEach((b, j) => {
      for (const c of vertices.slice(i + j + 2)) {
        const sides = new Set([common(a, b), common(b, c), common(a, c)]);
        if (sides.size === 3 && !sides.has(undefined)) triangles++;
      }
    }));
    return triangles;
  },
  "geo-count-rectangles-grid": (_, __, d) => gridBoxes(d, false),
  "geo-count-squares-grid": (_, __, d) => gridBoxes(d, true),
  "geo-count-cubes-stair": (_, __, d) => cubeCount(d),
  "geo-count-cubes-corner": (_, __, d) => cubeCount(d),
  "geo-perimeter-stair": (_, __, { width, height, steps }) => {
    // Walk each tread and riser in units of 1/steps cm, then the two long sides.
    let walk = 0;
    for (let i = 0; i < steps; i++) { walk += width; walk += height; }
    return walk / steps + width + height;
  },
  "geo-perimeter-joined-squares": (_, __, d) => edges(d.count, false, true) * d.side,
  "geo-perimeter-cut-strips": (_, __, { width, height, cuts }) => {
    // Measure each separate strip in units of 1/(cuts + 1) cm to keep all lengths exact.
    const scale = cuts + 1;
    let total = 0;
    for (let i = 0; i < scale; i++) total += width + height * scale + width + height * scale;
    return total / scale;
  },
  "geo-clock-elapsed": ([minutes], _, { hour, minute }) => {
    for (let i = 0; i < minutes; i++) {
      minute++;
      if (minute === 60) { minute = 0; hour = hour === 12 ? 1 : hour + 1; }
    }
    return [hour, minute];
  },
  "geo-symmetry-grid": (_, __, { cols, shaded, axis }) => {
    assert.equal(axis, "vertical");
    const folded = new Set(shaded);
    for (const i of shaded) folded.add(Math.floor(i / cols) * cols + cols - 1 - i % cols);
    return folded.size - shaded.length;
  },
  "geo-grid-area-composite": (_, __, { shaded }) => new Set(shaded).size,
  "geo-matchstick-triangles": ([n], _, d) => { assert.equal(d.shape, "triangles"); return edges(n, true); },
  "geo-matchstick-squares": ([n], _, d) => { assert.equal(d.shape, "squares"); return edges(n, false); },
};

const printedQuestion = ({ prompt, diagram }) => diagram ? JSON.stringify([prompt, diagram]) : prompt;

/**
 * Each family worked out again from the numbers printed in its prompt, in the order they are printed, by acting the
 * story out or by trying every possible answer. Nothing here uses the bank's own numbers or its formulas.
 */
const SOLVERS = {
  ...geometrySolvers,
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

  // Saw, and rest before the next cut only.
  "interval-saw-rest": ([pieces, minutes, rest]) => { let have = 1, time = 0; for (;;) { time += minutes; have += 1; if (have === pieces) return time; time += rest; } },
  // Try every length of road: a tree at each step on both sides.
  "interval-two-sides": ([trees, gap]) => only(range(1, 200).filter(length => length % gap === 0 && range(0, length).filter(at => at % gap === 0).length * 2 === trees), "road"),
  // Fold the rope back open, layer by layer, then cut until nothing is left to cut.
  "interval-fold-and-cut": ([folds, layer, piece]) => { let rope = layer; for (let fold = 0; fold < folds; fold += 1) rope += rope; let cuts = 0; while (rope > piece) { rope -= piece; cuts += 1; } assert.equal(rope, piece); return cuts; },
  // Give everyone a place: a corner belongs to two sides but is one place.
  "queue-around-shape": ([, each], prompt) => { const sides = { 三角形: 3, 正方形: 4, 五边形: 5, 六边形: 6 }[/一个(...)的圈/u.exec(prompt)[1]], places = new Set();
    for (let side = 0; side < sides; side += 1) for (let at = 0; at < each; at += 1) places.add(at === each - 1 ? `${(side + 1) % sides}:0` : `${side}:${at}`); return places.size; },
  // Lay the boards over a ruler, each beginning before the last one ends, and count the centimetres covered.
  "overlap-three-boards": ([board, over]) => { const covered = new Set(); let from = 0; for (let laid = 0; laid < 3; laid += 1) { for (let at = 0; at < board; at += 1) covered.add(from + at); from += board - over; } return covered.size; },
  "overlap-neither": ([, all, swim, ride, both]) => { const either = new Set([...range(1, swim), ...range(swim - both + 1, swim - both + ride)]); return count(all, child => !either.has(child)); },
  // Try every length of queue and see who stands where.
  "queue-crossing": ([between, front, back]) => only(range(1, 60).filter(total => { const ming = front, hong = total - back + 1; return hong >= 1 && ming <= total && hong < ming && count(total, place => place > hong && place < ming) === between; }), "queue"),
  "hidden-difference": ([given, over]) => only(range(1, 100).filter(apart => (200 - given) - (200 - apart + given) === -over), "difference"),
  "transfer-sum-times": ([total, given, times]) => only(range(1, total - 1).map(sister => [sister, total - sister]).filter(([older, younger]) => older > given && older - given === (younger + given) * times), "sisters"),
  "three-in-steps": ([total, second, third]) => only(range(1, total).filter(cat => cat + (cat + second) + (cat + second + third) === total), "peaches"),
  "pattern-two-rows": terms => { const row = terms.filter((_, index) => index % 2), other = terms.filter((_, index) => index % 2 === 0), step = numbers => only([...new Set(numbers.slice(1).map((number, index) => number - numbers[index]))], "step"); assert.ok(step(other) > 0); return row.at(-1) + step(row); },
  "pattern-staircase": ([top, more, layers]) => { let blocks = 0, layer = top; for (let at = 0; at < layers; at += 1) { for (let block = 0; block < layer; block += 1) blocks += 1; layer += more; } return blocks; },
  // Write the numbers down one by one, going by what is printed after the colon.
  "pattern-cycle-sum": (numbers, prompt) => { const shown = printed(/：([\d，]+)……/u.exec(prompt)[1]), size = range(1, shown.length).find(length => shown.every((number, index) => number === shown[index % length])); let total = 0; for (let at = 0; at < numbers.at(-1); at += 1) total += shown[at % size]; return total; },
  // Ask a calendar for a month in which the day falls on that date.
  "calendar-first-day": ([date], prompt) => {
    const names = "日一二三四五六", today = names.indexOf(/日，星期(.)/u.exec(prompt)[1]);
    const months = range(0, 47).filter(month => { const day = new Date(Date.UTC(2024, month, date)); return day.getUTCDate() === date && day.getUTCDay() === today; });
    return `星期${only([...new Set(months.map(month => names[new Date(Date.UTC(2024, month, 1)).getUTCDay()]))], "first day")}`;
  },
  "symbol-equal": ([total], prompt) => { const circles = (prompt.split("，")[0].match(/○/gu)).length; return only(range(1, 100).filter(circle => circle * circles + circle === total), "circle") * circles; },
  // Try every weight in plums until the scales are level.
  "balance-take-away": ([left, plums, right, others]) => only(range(1, 60).filter(peach => left * peach + plums === right * peach + others), "peach"),
  "backwards-two-days": ([more, left]) => only(range(2, 200).filter(total => { if (total % 2) return false; const evening = total - total / 2 - more; return evening > 0 && evening % 2 === 0 && evening / 2 === left; }), "nuts"),
  "symbol-ring": ([first, second, third]) => only(range(0, 40).filter(triangle => range(0, 40).some(circle => range(0, 40).some(square => triangle + circle === first && circle + square === second && triangle + square === third))), "triangle"),
  // Do the sum with every other number, once as it is and once misread.
  "misread-addend": ([digit, seen, wrong], prompt) => { const place = /加数(.)位/u.exec(prompt)[1] === "十" ? 10 : 1; return only([...new Set(range(0, 99).filter(number => Math.floor(number / place) % 10 === digit).flatMap(number => range(0, 99).filter(other => number + (seen - digit) * place + other === wrong).map(other => number + other)))], "sum"); },
  "wheels-count": ([all, wheels]) => only(range(0, all).map(bikes => [bikes, all - bikes]).filter(([bikes, trikes]) => Array(bikes).fill(2).concat(Array(trikes).fill(3)).reduce((a, b) => a + b, 0) === wheels), "vehicles"),
  "handshakes-left": ([children, done]) => { const pairs = new Set(); for (const one of range(1, children)) for (const other of range(1, children)) if (one !== other) pairs.add([one, other].sort().join()); return pairs.size - done; },
  "heads-and-legs": ([heads, legs]) => only(range(0, heads).map(chickens => [chickens, heads - chickens]).filter(([chickens, rabbits]) => chickens * 2 + rabbits * 4 === legs), "animals"),
  // Put every number in the middle and look for two pairs of the others that go with it.
  "magic-cross": numbers => { const five = numbers.slice(0, 5), line = numbers.at(-1); assert.equal(numbers.at(-2), line);
    return only(five.filter(middle => { const others = five.filter(number => number !== middle), [a] = others; return others.slice(1).some(b => { const rest = others.filter(number => number !== a && number !== b); return a + b + middle === line && rest[0] + rest[1] + middle === line; }); }), "middle"); },
  "remainder-both-ways": ([above, below, a, left, b, again]) => only(range(above + 1, below - 1).filter(pieces => pieces % a === left && pieces % b === again), "pieces"),
  // Suppose each of the three in turn and listen to what was said.
  "truth-and-lies": ([honest], prompt) => { const names = ["小猫", "小狗", "小兔"], said = names.map(name => new RegExp(`${name}说：“(.+?)。”`, "u").exec(prompt)[1]);
    return only(names.filter(who => said.filter((claim, speaker) => claim === "不是我" ? who !== names[speaker] : claim === `是${who}`).length === honest), "who"); },

  "interval-tree-and-lamp": ([length, gap, pots]) => {
    let flowers = 0;
    for (let tree = gap; tree <= length; tree += gap) flowers += pots;
    assert.equal(length % gap, 0);
    return flowers;
  },
  "interval-stairs-with-rest": ([start, top, climb, rest, stop]) => {
    assert.equal(start, 1);
    assert.equal(stop, top);
    let minutes = 0, floor = start, walking = 0, resting = 0, flights = 0;
    while (floor < top) {
      minutes += 1;
      if (resting) { resting -= 1; continue; }
      if (++walking === climb) {
        walking = 0;
        floor += 1;
        if (++flights === 2) { flights = 0; resting = rest; }
      }
    }
    return minutes;
  },
  "interval-square-two-rings": ([outer, inner]) => {
    assert.ok(outer > inner && inner >= 3);
    const ring = size => range(1, size).reduce((total, row) => total + count(size, col =>
      row === 1 || row === size || col === 1 || col === size), 0);
    return ring(outer) + ring(inner);
  },
  "queue-rect-grid": ([front, back, left, right]) => {
    const dimension = (fromStart, fromEnd) => only(range(1, 20).filter(n => range(1, n).reverse()[fromEnd - 1] === fromStart), "dimension");
    const width = dimension(left, right);
    return range(1, dimension(front, back)).flatMap(() => range(1, width)).length;
  },
  "queue-between-crossed": ([total, front, back]) => {
    assert.ok(front <= total && back <= total && front + back > total + 1);
    const line = range(1, total), second = [...line].reverse()[back - 1];
    return line.filter(place => place > second && place < front).length;
  },
  "overlap-three-unequal": ([a, b, c, total, left]) => {
    assert.equal(new Set([a, b, c]).size, 3);
    const first = range(1, a), middle = range(1, b).map(cm => first.at(-1) - left + cm);
    return only(range(1, Math.min(b - left, c - 1)).filter(right => {
      const last = range(1, c).map(cm => middle.at(-1) - right + cm);
      return new Set([...first, ...middle, ...last]).size === total;
    }), "second overlap");
  },
  "equalizing-buy-and-give": ([a, b, c, d]) => {
    assert.ok(a + c > b + d);
    return only(range(1, a + c).filter(give => a + c - give === b + d + give), "books");
  },
  "equalizing-three-baskets-reverse": ([x, y, each]) => only(range(x, 3 * each).flatMap(a =>
    range(1, 3 * each - a).filter(b => {
      const c = 3 * each - a - b;
      return c > 0 && a - x === each && b + x - y === each && c + y === each;
    }).map(b => [a, b])), "baskets"),
  "equalizing-age-times-later": ([sum, years, times]) => {
    const [adult, child] = only(range(1, sum).map(age => [sum - age, age])
      .filter(([a, b]) => a + years === (b + years) * times), "ages");
    assert.ok(adult >= 18 && adult <= 60 && child >= 5 && child <= 12);
    return [adult, child];
  },
  "pattern-growing-beads": (numbers, prompt) => {
    const beads = [], length = numbers.at(-1);
    for (let group = 1; beads.length < length; group += 1) {
      beads.push("红");
      for (let i = 0; i < group; i += 1) beads.push("蓝");
    }
    return beads.slice(0, length).filter(colour => colour === /([红蓝])珠？$/u.exec(prompt)[1]).length;
  },
  "pattern-interleaved-two": ([a, b, c, d, e, f]) => {
    assert.ok(a + a === c && c + c === e && b > d && b - d === d - f);
    return [e + e, f - (b - d)];
  },
  "pattern-snake-grid": ([width, ...numbers]) => {
    const target = numbers.pop(), rows = [];
    let value = 1;
    while (value <= Math.max(target, numbers.length)) {
      const row = range(1, width).map(() => value++);
      rows.push(rows.length % 2 ? row.reverse() : row);
    }
    assert.deepEqual(rows.flat().slice(0, numbers.length), numbers);
    const row = rows.findIndex(values => values.includes(target));
    return [row + 1, rows[row].indexOf(target) + 1];
  },
  "substitution-three-chain": ([perMelon, perPineapple, melons, pineapples]) => {
    let apples = 0;
    while (melons-- > 0) pineapples += perMelon;
    while (pineapples-- > 0) apples += perPineapple;
    return apples;
  },
  "substitution-excess-deficit": ([a, r, b, s]) => {
    assert.ok(b > a && r > 0 && s > 0);
    const kids = only(range(1, 100).filter(n => n * a + r === n * b - s), "children");
    const total = Array(kids).fill(a).reduce((sum, amount) => sum + amount, r);
    assert.ok(kids * a + r === total && kids * b - s === total);
    return [kids, total];
  },
  "backwards-half-two-steps": ([more, less, left]) => only(range(1, 200).filter(total => {
    if (total % 2) return false;
    const first = total / 2 + more, remaining = total - first;
    if (remaining <= 0 || remaining % 2) return false;
    const second = remaining / 2 - less;
    return second > 0 && remaining - second === left && left > 0;
  }), "biscuits"),
  "reasoning-pigeonhole-socks": ([each, need], prompt) => {
    const colours = prompt.match(/[红黄蓝绿]/gu).length;
    assert.ok(each >= need && [3, 4].includes(colours));
    // Enumerate all draws by colour counts. Find the largest hand without a matching set.
    let longest = 0;
    const draw = (remaining, held) => {
      if (!remaining) { longest = Math.max(longest, held); return; }
      for (let n = 0; n <= each && n < need; n += 1) draw(remaining - 1, held + n);
    };
    draw(colours, 0);
    return longest + 1;
  },
  "reasoning-magic-square": (_, prompt) => {
    const cells = [...prompt.matchAll(/排：([^。]+)/gu)].flatMap(match => match[1].split("、"));
    assert.equal(cells.length, 9);
    assert.equal(cells.filter(cell => cell === "？").length, 1);
    const lines = [[0,1,2], [3,4,5], [6,7,8], [0,3,6], [1,4,7], [2,5,8], [0,4,8], [2,4,6]];
    const values = cells.map(Number), sum = line => line.reduce((s, i) => s + values[i], 0);
    const target = lines.map(sum).find(Number.isFinite);
    assert.ok(Number.isFinite(target));
    // Every empty cell must be forced by a line with exactly one unknown.
    while (values.some(Number.isNaN)) {
      const line = lines.find(indices => indices.filter(i => Number.isNaN(values[i])).length === 1);
      assert.ok(line, prompt);
      const missing = line.find(i => Number.isNaN(values[i]));
      values[missing] = target - sum(line.filter(i => i !== missing));
    }
    assert.deepEqual(lines.map(sum), Array(8).fill(target));
    return values[cells.indexOf("？")];
  },
  "reasoning-cube-stairs": ([rows, width, ...heights]) => {
    assert.equal(heights.length, rows);
    let blocks = 0;
    for (const layer of range(1, Math.max(...heights))) for (const height of heights) {
      if (height >= layer) blocks += width;
    }
    return blocks;
  },
  "reasoning-round-robin-matches": ([players, played]) => {
    const games = [];
    for (const a of range(1, players)) for (const b of range(1, players)) if (a < b) games.push([a, b]);
    assert.ok(played > 0 && played < games.length);
    return [games.length, games.slice(played).length];
  },
  "reasoning-four-rank-clues": (_, prompt) => {
    const [, behind, ahead, follows, leader, middle, asked] =
      /(小.)排在(小.)后面，(小.)紧跟在(小.)后面。(小.)不是第一，也不是最后。(小.)排第几？/u.exec(prompt);
    const permutations = names => names.length ? names.flatMap(name =>
      permutations(names.filter(other => other !== name)).map(rest => [name, ...rest])) : [[]];
    const orders = permutations(["小宇", "小乐", "小可", "小琪"]);
    assert.equal(orders.length, 24);
    const order = only(orders.filter(row => row.indexOf(behind) > row.indexOf(ahead)
      && row.indexOf(follows) === row.indexOf(leader) + 1 && row[0] !== middle && row[3] !== middle), prompt);
    return order.indexOf(asked) + 1;
  },

  // A rope of 80 places in four layers of 20, cut through the middle of all of them.
  "rope-folded-twice": () => { const layer = at => { const turn = Math.floor(at / 20), inside = at % 20; return turn % 2 ? 20 - inside : inside; }; let pieces = 1; for (let at = 1; at < 80; at += 1) if (layer(at) === 10) pieces += 1; return pieces; },
  "lamp-to-lamp": ([start, lamp, minutes, , all]) => { const each = only(range(1, 10).filter(one => (lamp - start) * one === minutes), "minutes a gap"); let at = start, time = 0; while (time < all) { time += each; at += 1; } return at; },
  "rectangle-formation": ([left, right, front, back]) => { const side = (one, other) => only(range(1, 20).filter(size => range(1, size).some(at => at === one && size - at + 1 === other)), "side"); return side(left, right) * side(front, back); },
  "passing-around": ([toMing, toGang, each]) => only(range(0, 40).filter(ming => ming + toMing - toGang === each), "cards"),
  "ages-by-times": ([older, times]) => only(range(1, 60).filter(age => age + older === age * times), "age"),
  "count-the-twos": ([from, to]) => range(from, to).join("").split("").filter(digit => digit === "2").length,
  "squares-in-a-square": ([, side]) => { let squares = 0; for (const size of range(1, side)) for (let row = 0; row + size <= side; row += 1) for (let column = 0; column + size <= side; column += 1) squares += 1; return squares; },
  "empty-bottles": ([swap, , bought]) => { let drunk = 0, full = bought, empty = 0; while (full) { drunk += full; empty += full; full = Math.floor(empty / swap); empty %= swap; } return drunk; },
  "river-crossing": ([people, seats]) => { let here = people, trips = 0; for (;;) { here -= Math.min(seats, here); trips += 1; if (!here) return trips; here += 1; } },
  // The fewest weighings that always do: the worst of the three outcomes, for the best way to put coins on the scales.
  "light-coin": ([coins]) => { const need = left => left <= 1 ? 0 : 1 + Math.min(...range(1, Math.floor(left / 2)).map(side => Math.max(need(side), need(left - side * 2)))); return `${need(coins)} 次`; },
  "same-colour-balls": ([each]) => { const colours = 3; return range(1, colours * each).find(taken => { const without = some => some === 0 ? [[]] : without(some - 1).flatMap(hand => range(1, colours).map(colour => [...hand, colour])); return without(taken).every(hand => new Set(hand).size < hand.length); }); },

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

const olympiadIds = new Set(Object.values(olympiad).flat().map(family => family.family_id));
const olympiadRows = {
  "equalizing-three-baskets-reverse": ["甲筐", "乙筐"],
  "equalizing-age-times-later": ["大人", "小朋友"],
  "pattern-interleaved-two": ["第一个", "第二个"],
  "pattern-snake-grid": ["第几行", "第几列"],
  "substitution-excess-deficit": ["小朋友", "糖果"],
  "reasoning-round-robin-matches": ["一共", "还剩"],
};

test("the bank has the agreed size, and every question names its place", () => {
  assert.equal(BANK_VERSION, "1.5.0");
  assert.equal(FAMILIES.length, 89);
  assert.equal(olympiadIds.size, 20);
  for (const [name, families] of Object.entries(olympiad)) {
    const ids = FAMILIES.filter(family => family.topic === name.toLowerCase()).map(family => family.family_id);
    assert.equal(families.length, name === "REASONING" ? 5 : 3);
    for (const family of families) assert.ok(ids.includes(family.family_id), family.family_id);
  }
  assert.equal(FAMILIES.filter(family => olympiadIds.has(family.family_id) && [4, 5].includes(family.level)).length, 20);
  assert.ok(CURATED.length >= 30 && CURATED.length <= 40, `${CURATED.length} curated`);
  assert.equal(new Set(QUESTIONS.map(family => family.family_id)).size, QUESTIONS.length);
  const topics = new Map(topicCatalog().list().map(topic => [topic.id, topic]));
  for (const family of QUESTIONS) {
    assert.ok(Object.hasOwn(TOPICS, family.topic), family.family_id);
    assert.ok([1, 2, 3, 4, 5].includes(family.level), family.family_id);
    assert.match(topics.get(family.taxonomy_topic_id)?.subject ?? "", /^Math/u, family.family_id);
    assert.ok(Object.hasOwn(SOLVERS, family.family_id) !== Object.hasOwn(SEVERAL, family.family_id), `${family.family_id} has one independent solution`);
  }
  assert.deepEqual(Object.keys(TOPICS), WORKSHEET_TOPICS);
  // Every topic has hard questions with new numbers, including at least one competition family.
  for (const topic of Object.keys(TOPICS)) assert.ok(FAMILIES.some(family => family.topic === topic && family.level === 5), topic);
  for (const topic of Object.keys(TOPICS)) for (const level of [3, 4]) assert.ok(FAMILIES.filter(family => family.topic === topic && family.level === level).length >= 2, `${topic} ${level}`);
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
      assert.equal(Boolean(question.diagram), family.topic === "geometry" || Boolean(family.diagram), where);
      prompts.add(printedQuestion(question));
      if (family.family_id === "geo-clock-elapsed") assert.deepEqual(question.blanks, ["时", "分"]);
      if (olympiadIds.has(family.family_id)) assert.deepEqual(question.blanks, olympiadRows[family.family_id], where);
      const numbers = printed(prompt);
      if (SEVERAL[family.family_id]) assert.deepEqual(question.accepted, SEVERAL[family.family_id](numbers).map(answer => [String(answer)]), where);
      else {
        const solved = SOLVERS[family.family_id](numbers, prompt, question.diagram);
        if (question.kind === "choice") {
          assert.equal(question.answer, solved, where);
          assert.equal(question.options.filter(option => option === solved).length, 1, where);
          assert.ok(question.options.length >= 3 && question.options.length <= 4 && new Set(question.options).size === question.options.length, where);
        } else assert.deepEqual(question.accepted, [[solved].flat().map(String)], where);
      }
      for (const answers of question.accepted ?? []) {
        assert.equal(answers.length, question.blanks?.length ?? 1, where);
        answers.forEach((answer, i) => {
          const { form, value } = parseNumericAnswer(answer);
          const zero = family.family_id === "geo-symmetry-grid" || (family.family_id === "geo-clock-elapsed" && i === 1);
          assert.equal(form, "integer", where);
          assert.ok(value >= (zero ? 0 : 1) && value <= 200, where);
        });
      }
      // What the learner is told: short, true, and it does name the answer.
      const equations = checkEquations(explanation);
      if (FAMILIES.includes(family) && !["truth-and-lies", "reasoning-four-rank-clues"].includes(family.family_id)) assert.ok(equations >= 1, where);
      const sentences = explanation.split("。").filter(Boolean).length;
      assert.ok(sentences >= 2 && sentences <= 4, `${sentences} sentences: ${explanation}`);
      assert.ok(explanation.length <= 130, `${explanation.length}: ${explanation}`);
      for (const answer of question.answer ? [question.answer] : question.accepted.flat()) assert.ok(explanation.includes(answer), `${where} / ${explanation}`);
      assert.ok(prompt.length <= (olympiadIds.has(family.family_id) ? 85 : 110) && !/undefined|NaN|\s{2}/u.test(prompt + explanation), where);
    }
    assert.equal(prompts.size, all.length, "different inputs, different printed questions");
    total += all.length;
  });
}

/** A repeatable source of chance. */
const chance = seed => () => { seed = (seed + 0x6D2B79F5) | 0; let t = Math.imul(seed ^ (seed >>> 15), 1 | seed); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
const DAY = 24 * 60 * 60 * 1000, NOW = Date.parse("2026-03-10T08:00:00Z");
const remember = (questions, at, status = "correct") => questions.map(({ family_id, instance_id }) => ({ family_id, instance_id, status, created_at: new Date(at).toISOString() }));

// Challenge sheets can require more slots than there are distinct families at one level.
const distinctFamilies = (style, families, size) => {
  if (style !== "challenge") return Math.min(size, families.length);
  const levels = Array.from({ length: size }, (_, i) => [3, 4, 4, 5, 5][i % 5]);
  return [3, 4, 5].reduce((sum, level) => sum + Math.min(levels.filter(n => n === level).length, families.filter(f => f.level === level).length), 0);
};

test("a sheet of five maximizes family variety, has at most two choices, and goes from plain to hard", () => {
  for (const topic of [MIXED, ...Object.keys(TOPICS)]) for (const style of STYLES) for (const seed of range(1, 40)) {
    const sheet = pickQuestions({ diagrams: true, size: 5, style, topic, now: NOW, random: chance(seed) });
    assert.equal(sheet.length, 5);
    assert.equal(new Set(sheet.map(question => question.family_id)).size, distinctFamilies(style, asks(style, topic), 5));
    assert.deepEqual(sheet.map(question => question.level), sheet.map(question => question.level).sort());
    assert.ok(sheet.filter(question => question.kind === "choice").length <= 2);
    if (topic === MIXED) assert.equal(new Set(sheet.map(question => question.topic)).size, 5);
    else assert.ok(sheet.every(question => question.topic === topic));
  }
});

/** The levels each style may ask, worked out here from what was agreed and not from the bank. */
const WITHIN = { foundation: [1, 2, 3], thinking: [2, 3], challenge: [3, 4, 5] };
const asks = (style, topic = MIXED) => QUESTIONS.filter(family => (topic === MIXED || family.topic === topic) && WITHIN[style].includes(family.level) && (style === "foundation" || family.kind !== "calculation"));

test("each style keeps to its levels, and only foundation has plain sums", () => {
  const seen = new Set();
  for (const topic of [MIXED, ...Object.keys(TOPICS)]) for (const style of STYLES) for (const size of [1, 4, 5, 8, 20]) for (const seed of range(1, 12)) {
    // Also with every plain sum answered wrong before: that is no reason to bring one into a sheet of puzzles.
    const sums = remember(FAMILIES.filter(family => family.kind === "calculation").map(family => build(family, instances(family)[seed])), NOW - 9 * DAY, "incorrect");
    for (const question of pickQuestions({ diagrams: true, size, style, topic, history: seed % 2 ? sums : [], now: NOW, random: chance(seed) })) {
      assert.ok(WITHIN[style].includes(question.level), `${style} ${question.family_id}`);
      if (style === "foundation") { if (question.kind === "calculation") seen.add(question.family_id); continue; }
      assert.notEqual(question.kind, "calculation", question.family_id);
      // More than a sum with an instruction before it: there is a story, a row of numbers or symbols to think about.
      assert.ok(!/算一算|[=] \?$/u.test(question.prompt), question.prompt);
    }
  }
  assert.deepEqual([...seen].sort(), ["almost-round", "make-a-hundred"]);
  const mix = (style, seeds = range(1, 60)) => seeds.map(seed => pickQuestions({ size: 5, style, topic: MIXED, now: NOW, random: chance(seed) }).map(question => question.level).join(""));
  assert.deepEqual([...new Set(mix("thinking"))], ["22333"]);
  assert.deepEqual([...new Set(mix("challenge"))], ["34455"]);
});

test("challenge sheets scale the level mix across every topic and keep it when reviewing mistakes", () => {
  const missed = remember(FAMILIES.filter(family => family.level === 3).map(family => build(family, instances(family)[0])), NOW, "incorrect");
  for (const topic of [MIXED, ...Object.keys(TOPICS)]) for (const seed of range(1, 20)) for (const size of [5, 10]) {
    const sheet = pickQuestions({ diagrams: true, style: "challenge", topic, size, history: seed % 2 ? missed : [], now: NOW, random: chance(seed) });
    assert.equal(sheet.map(question => question.level).join(""), size === 5 ? "34455" : "3344445555", topic);
    assert.equal(new Set(sheet.map(question => question.instance_id)).size, size);
    assert.ok(topic === MIXED || sheet.every(question => question.topic === topic));
  }
});

const everyInstance = families => families.flatMap(family => instances(family).map(instance => build(family, instance)));

const geometryKinds = {
  "geo-count-segments": "segments", "geo-count-triangles-fan": "triangles_fan",
  "geo-count-rectangles-grid": "grid", "geo-count-squares-grid": "grid",
  "geo-count-cubes-stair": "unit_cubes", "geo-count-cubes-corner": "unit_cubes",
  "geo-perimeter-stair": "rectilinear_perimeter", "geo-perimeter-joined-squares": "joined_squares",
  "geo-perimeter-cut-strips": "rectilinear_perimeter", "geo-clock-elapsed": "clock",
  "geo-symmetry-grid": "grid", "geo-grid-area-composite": "grid",
  "geo-matchstick-triangles": "matchsticks", "geo-matchstick-squares": "matchsticks",
};

test("every geometry instance has bounded public JSON, taxonomy evidence and a clear 960×540 writing row", () => {
  const families = QUESTIONS.filter(family => family.topic === "geometry");
  assert.equal(families.length, 14);
  assert.deepEqual(new Set(families.map(f => f.level)), new Set([1, 2, 3, 4, 5]));
  const catalog = topicCatalog();
  const all = everyInstance(families);
  assert.equal(all.length, 1059);
  assert.ok(!all.some(q => q.family_id === "geo-count-squares-grid" && q.params.rows === 3 && q.params.cols === 3));
  for (const [id, topic] of [["geo-count-triangles-fan", "cn:math:g4:triangles"], ["geo-count-rectangles-grid", "cn:math:g3:rect-area"], ["geo-count-squares-grid", "cn:math:g6:number-shapes"]]) {
    assert.equal(families.find(f => f.family_id === id).taxonomy_topic_id, topic);
  }
  for (let start = 0; start < all.length; start += 20) {
    const sheet = { questions: all.slice(start, start + 20), cards: true }, keys = answerKeys(sheet);
    const { items, pages } = publicWorksheet(sheet, {});
    items.forEach((item, i) => {
      const { family_id, instance_id, diagram, taxonomy_topic_id } = sheet.questions[i], { key } = keys[i];
      assert.equal(diagram.kind, geometryKinds[family_id], instance_id);
      assert.deepEqual(JSON.parse(JSON.stringify(item.diagram)), diagram);
      assert.ok(isWorksheetDiagram(item.diagram), instance_id);
      assert.ok(!("diagram" in key) && !("accepted" in item) && !("params" in item) && !("explanation" in item));
      assert.ok(catalog.has(taxonomy_topic_id));
      assert.deepEqual(worksheetCounts([{ key_json: JSON.stringify(key), status: "correct" }]).topic_results,
        { [taxonomy_topic_id]: { attempted: 1, correct: 1 } });
      const { item_bbox: row, prompt_bbox: prompt, answer_bbox, scratch_bbox, result_bbox } = item;
      const page = pages[Math.floor(i / 2)].bbox;
      assert.deepEqual([page.width, page.height, row.height, prompt.width, prompt.height], [960, 540, 193, 322, 146]);
      assert.ok(row.y >= page.y + 88 && row.y + row.height <= page.y + 484 && row.x >= 0 && row.x + row.width <= 960);
      const parts = [prompt, answer_bbox, scratch_bbox, result_bbox];
      parts.forEach((a, at) => {
        assert.ok(a.x >= row.x && a.y >= row.y && a.x + a.width <= row.x + row.width && a.y + a.height <= row.y + row.height);
        for (const b of parts.slice(at + 1)) assert.ok(a.x + a.width <= b.x || b.x + b.width <= a.x
          || a.y + a.height <= b.y || b.y + b.height <= a.y, instance_id);
      });
      // Two 24px lines, a 3px gap, at least 95px for the diagram. Reserve 48px for number and gutter.
      assert.ok(item.prompt.length <= 44 && item.prompt.length <= 2 * Math.floor((prompt.width - 48) / 19), instance_id);
      assert.ok(prompt.height - 2 * 24 - 3 >= 95);
    });
  }
});

test("a diagram cannot carry markup, private answers or unbounded geometry into a worksheet", () => {
  for (const diagram of ["<svg/>", { kind: "grid", rows: 3, cols: 4, accepted: [["5"]] }, { kind: "segments", gaps: [1, "2"] },
    { kind: "triangles_fan", rays: 1e9, bars: 1 }, { kind: "grid", rows: 2, cols: 2, shaded: [4] },
    { kind: "grid", rows: 2, cols: 2, axis: "vertical" }, { kind: "grid", rows: 2, cols: 2, axis: "vertical", shaded: [] },
    { kind: "unit_cubes", heights: [[2], [1, 2]] }, { kind: "unit_cubes", heights: [[1.5]] },
    { kind: "rectilinear_perimeter", width: 10, height: 6, steps: 2, cuts: 1 }, { kind: "clock", hour: 12, minute: 60 },
    { kind: "matchsticks", shape: "circles" }, { kind: "joined_squares", count: -1, side: 4 }]) {
    assert.equal(isWorksheetDiagram(diagram), false);
    assert.throws(() => publicWorksheet({ questions: [{ prompt: "?", diagram }] }, {}), /Invalid worksheet diagram/u);
  }
});

const floorLevels = floor => [[2, 3, 3, 4], [3, 3, 4, 4], [3, 4, 4, 5], [4, 4, 5, 5]][floor - 1] ?? [4, 5, 5, 5];

test("every floor of the tower has four puzzles of the agreed levels, new ones however long one climbs", () => {
  let history = [];
  for (const seed of range(1, 40)) for (const floor of [...range(1, 10), 60]) {
    const now = NOW + seed * DAY / 2, sheet = pickFloor({ diagrams: true, floor, history, now, random: chance(seed * 100 + floor) });
    assert.deepEqual(sheet.map(question => question.level), floorLevels(floor), `floor ${floor}`);
    assert.equal(new Set(sheet.map(question => question.topic)).size, 4);
    assert.ok(sheet.every(question => question.kind !== "calculation") && sheet.filter(question => question.kind === "choice").length <= 1);
    const week = new Set(history.filter(entry => Date.parse(entry.created_at) > now - 7 * DAY).map(entry => entry.instance_id));
    for (const { instance_id } of sheet) assert.ok(!week.has(instance_id), instance_id);
    // Every other question went wrong: what comes back still fits the floor.
    history = [...remember(sheet, now, "incorrect").map((entry, index) => index % 2 ? entry : { ...entry, status: "correct" }), ...history];
  }
});

test("a floor keeps its levels when all of one were asked this week: what was asked longest ago comes round again", () => {
  for (const [floor, levels] of range(1, 5).map(floor => [floor, floorLevels(floor)])) for (const used of new Set(levels)) for (const seed of range(1, 5)) {
    // One a second, the first of them longest ago; everything of the other levels is still to be asked.
    const all = everyInstance(QUESTIONS.filter(family => family.level === used && family.kind !== "calculation"));
    const history = all.flatMap((question, index) => remember([question], NOW - all.length * 1000 + index * 1000)).reverse();
    const sheet = pickFloor({ diagrams: true, floor, history, now: NOW, random: chance(seed) });
    assert.deepEqual(sheet.map(question => question.level), levels, `floor ${floor}, level ${used}`);
    assert.equal(new Set(sheet.map(question => question.instance_id)).size, 4);
    const oldest = new Set(all.filter(question => question.kind !== "choice").slice(0, 1).map(question => question.instance_id));
    assert.ok(sheet.some(question => oldest.has(question.instance_id) || question.instance_id === all[0].instance_id));
  }
});

test("practice never asks the question it is for, however long ago that was and whatever else was asked", () => {
  for (const focus of [...QUESTIONS, ...WARM_UPS]) {
    const wrong = build(focus, instances(focus)[0]), more = WARM_UPS.includes(focus) ? pickWarmUpsAlike : pickAlike, long = remember([wrong], NOW - 60 * DAY, "incorrect");
    // The family has few others left, or everything was asked this week and the question itself longest ago.
    const few = remember(everyInstance([focus]).slice(3), NOW), everything = remember(everyInstance(WARM_UPS.includes(focus) ? WARM_UPS : QUESTIONS.filter(family => family.topic === focus.topic)).filter(question => question.instance_id !== wrong.instance_id), NOW);
    for (const history of [long, [...few, ...long], [...everything, ...long]]) {
      const drill = more({ diagrams: true, family_id: focus.family_id, instance_id: wrong.instance_id, size: 4, history, now: NOW, random: chance(3) });
      assert.equal(new Set(drill.map(question => question.instance_id)).size, 4, focus.family_id);
      assert.ok(drill.every(question => question.instance_id !== wrong.instance_id), focus.family_id);
      if (!WARM_UPS.includes(focus)) {
        assert.ok(drill.every(question => question.topic === focus.topic && (focus.kind === "calculation" || question.kind !== "calculation")), focus.family_id);
        assert.equal(new Set(drill.map(question => question.family_id)).size, 4, focus.family_id);
      }
    }
  }
});

test("drills start with one direct retry or its curated match, then use distinct families of the topic", () => {
  for (const focus of QUESTIONS) for (const seed of range(1, 4)) {
    const wrong = build(focus, instances(focus)[0]), history = remember([wrong], NOW, "incorrect"), what = `${focus.family_id} ${seed}`;
    const drill = pickAlike({ diagrams: true, family_id: focus.family_id, instance_id: wrong.instance_id, size: 4, history, now: NOW + 1000, random: chance(seed) });
    assert.equal(new Set(drill.map(question => question.instance_id)).size, 4, what);
    assert.ok(drill.every(question => question.instance_id !== wrong.instance_id && question.topic === focus.topic), what);
    const ids = drill.map(question => question.family_id);
    assert.equal(new Set(ids).size, 4, what);
    if (instances(focus).length >= 2) assert.equal(ids[0], focus.family_id, what);
    else if (ALIKE[focus.family_id]) assert.equal(ids[0], ALIKE[focus.family_id], what);
    if (focus.kind !== "calculation") assert.ok(drill.every(question => question.kind !== "calculation"), what);
  }
  for (const [one, like] of Object.entries(ALIKE)) assert.ok(CURATED.some(family => family.family_id === one) && FAMILIES.some(family => family.family_id === like), one);
  // The family used up this week but for one question: that one, then the others of the topic, plain sums left out.
  const boats = FAMILIES.find(family => family.family_id === "divide-boats"), all = remember(everyInstance([boats]), NOW, "correct");
  const last = pickAlike({ family_id: "divide-boats", size: 4, history: all.slice(1), now: NOW + 1000, random: chance(1) });
  assert.equal(last[0].instance_id, all[0].instance_id);
  assert.ok(last.slice(1).every(question => question.topic === "reasoning" && question.family_id !== "divide-boats" && question.kind !== "calculation"));
  assert.equal(new Set(last.map(question => question.family_id)).size, 4);
  // Everything asked this week: what was asked longest ago, and still nothing twice.
  assert.equal(new Set(pickAlike({ family_id: "divide-boats", size: 4, history: remember(everyInstance(QUESTIONS), NOW), now: NOW, random: chance(1) }).map(question => question.instance_id)).size, 4);
  assert.equal(pickAlike({ family_id: "warm-up-add", size: 4 }), null);
  assert.equal(pickAlike({ family_id: "toString", size: 4 }), null);
});

test("repeated drills vary the nearby families and skip a focus with no fresh instances", () => {
  const family_id = "transfer-sum-times", focus = FAMILIES.find(family => family.family_id === family_id);
  const request = { family_id, instance_id: instances(focus)[0].instance_id, size: 4, now: NOW };
  const sets = range(1, 20).map(seed => {
    const drill = pickAlike({ ...request, random: chance(seed) });
    assert.ok(drill.every(question => question.level === focus.level));
    return drill.slice(1).map(question => question.family_id).sort().join();
  });
  assert.ok(new Set(sets).size > 1);
  const history = remember(everyInstance([focus]), NOW);
  const drill = pickAlike({ ...request, history, random: chance(1) });
  assert.ok(drill.every(question => question.family_id !== family_id));
  assert.equal(new Set(drill.map(question => question.family_id)).size, 4);
});

test("drills exhaust fresh families before reusing one and fall back to the oldest eligible instance", () => {
  const topic = QUESTIONS.filter(family => family.topic === "equalizing");
  const [focus, sibling] = topic, [wrong, first, second] = instances(focus), [other] = instances(sibling);
  const fresh = new Set([first, second, other].map(item => item.instance_id));
  const recent = remember(everyInstance(topic).filter(item => !fresh.has(item.instance_id)), NOW);
  const oldest = instances(topic[2])[0].instance_id;
  recent.find(entry => entry.instance_id === oldest).created_at = new Date(NOW - DAY).toISOString();
  const request = { family_id: focus.family_id, instance_id: wrong.instance_id, size: 4, now: NOW, random: chance(1) };
  const drill = pickAlike({ ...request, history: recent });
  assert.deepEqual(drill.slice(0, 3).map(q => q.family_id), [focus.family_id, sibling.family_id, focus.family_id]);
  assert.deepEqual(new Set(drill.slice(0, 3).map(q => q.instance_id)), fresh);
  assert.equal(drill[3].instance_id, oldest);
  const full = pickAlike({ ...request, size: topic.length + 1 });
  assert.equal(new Set(full.slice(0, topic.length).map(q => q.family_id)).size, topic.length);
  assert.equal(new Set(full.map(q => q.instance_id)).size, full.length);
});

test("practice on one warm-up is more sums of that kind", () => {
  for (const focus of WARM_UPS) {
    const history = remember([build(focus, instances(focus)[0])], NOW, "incorrect");
    const drill = pickWarmUpsAlike({ family_id: focus.family_id, size: 4, history, now: NOW, random: chance(2) });
    assert.ok(drill.length === 4 && drill.every(question => question.family_id === focus.family_id && question.instance_id !== history[0].instance_id));
    assert.equal(new Set(drill.map(question => question.instance_id)).size, 4);
  }
  const [add] = WARM_UPS, used = remember(everyInstance([add]), NOW);
  assert.ok(pickWarmUpsAlike({ family_id: add.family_id, size: 4, history: used, now: NOW, random: chance(2) }).every(question => question.family_id === "warm-up-subtract"));
  assert.equal(new Set(pickWarmUpsAlike({ family_id: add.family_id, size: 4, history: remember(everyInstance(WARM_UPS), NOW), now: NOW, random: chance(2) }).map(question => question.instance_id)).size, 4);
  assert.equal(pickWarmUpsAlike({ family_id: "queue-total", size: 4 }), null);
});

test("thinking asks for more than foundation does, and challenge for more than thinking", () => {
  const mean = style => range(1, 200).flatMap(seed => pickQuestions({ size: 5, style, topic: MIXED, now: NOW, random: chance(seed) })).reduce((sum, question) => sum + question.level, 0) / 1000;
  assert.ok(mean("foundation") < 1.6, `${mean("foundation")}`);
  assert.ok(mean("thinking") > 2.5 && mean("challenge") > 3.3, `${mean("thinking")} ${mean("challenge")}`);
});

test("one topic every day, three times a day: no question comes back within seven days", () => {
  for (const topic of [MIXED, ...Object.keys(TOPICS)]) {
    let history = [];
    for (const turn of range(0, 41)) {
      const now = NOW + turn * DAY / 3;
      const sheet = pickQuestions({ diagrams: true, size: 5, style: "thinking", topic, history, now, random: chance(turn + 1) });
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


test("a question of this week never comes back while there is another one left, in its topic or outside it", () => {
  const patterns = QUESTIONS.filter(family => family.topic === "patterns"), one = family => instances(family).length === 1;
  const week = history => new Set(history.map(entry => entry.instance_id));
  // Every fixed question of the bank was asked yesterday: only families with new numbers are left.
  const fixed = remember(everyInstance(QUESTIONS.filter(one)), NOW - DAY);
  for (const topic of [MIXED, ...Object.keys(TOPICS)]) for (const style of STYLES) for (const size of [5, 10]) for (const seed of range(1, 20)) {
    const sheet = pickQuestions({ diagrams: true, size, style, topic, history: fixed, now: NOW, random: chance(seed) });
    assert.ok(sheet.every(question => !week(fixed).has(question.instance_id)), `${topic} ${size}`);
    assert.equal(new Set(sheet.map(question => question.instance_id)).size, size);
    // The families that have new numbers left come first, then the same ones again: the topic is not left.
    const many = asks(style, topic).filter(family => !one(family));
    assert.equal(new Set(sheet.map(question => question.family_id)).size, distinctFamilies(style, many, size), `${topic} ${style} ${size}`);
    if (topic !== MIXED) assert.ok(sheet.every(question => question.topic === topic), topic);
  }
  // Only choices are left of the topic: they are taken, although a sheet is mostly written.
  const isChoice = family => build(family, instances(family)[0]).kind === "choice";
  const noWriting = remember(everyInstance(patterns.filter(family => !isChoice(family))), NOW - DAY);
  const choices = pickQuestions({ size: 5, style: "thinking", topic: "patterns", history: noWriting, now: NOW, random: chance(1) });
  assert.ok(choices.every(question => !week(noWriting).has(question.instance_id)));
  assert.ok(choices.every(question => question.topic === "patterns"));
  assert.equal(new Set(choices.map(question => question.family_id)).size, asks("thinking", "patterns").filter(isChoice).length);
  // Nothing at all is left of it.
  const all = remember(everyInstance(patterns), NOW - DAY);
  assert.ok(pickQuestions({ size: 5, style: "thinking", topic: "patterns", history: all, now: NOW, random: chance(1) }).every(question => question.topic !== "patterns"));
});

test("a bank used up this week starts over with what was asked longest ago", () => {
  let at = NOW;
  const first = family => Number(asks("thinking", "patterns").includes(family)), order = [...QUESTIONS].sort((a, b) => first(b) - first(a));
  const history = everyInstance(order).flatMap(question => remember([question], at += 1000)).reverse();
  const sheet = pickQuestions({ size: 5, style: "thinking", topic: "patterns", history, now: at + 1000, random: chance(1) });
  assert.equal(new Set(sheet.map(question => question.family_id)).size, 5);
  assert.ok(sheet.every(question => question.topic === "patterns"));
  assert.ok(sheet.some(question => question.instance_id === instances(order[0])[0].instance_id));
});

test("any topic week after week, using every available family within the level mix", () => {
  for (const topic of [MIXED, ...Object.keys(TOPICS)]) for (const style of STYLES) {
    const families = asks(style, topic).length;
    for (const size of range(1, 20)) {
      const sheet = pickQuestions({ diagrams: true, size, style, topic, now: NOW, random: chance(size) }), what = `${topic} ${style} ${size}`;
      assert.equal(sheet.length, size, what);
      assert.equal(new Set(sheet.map(printedQuestion)).size, size, what);
      assert.ok(topic === MIXED || sheet.every(question => question.topic === topic), what);
      const times = Object.values(Object.groupBy(sheet, question => question.family_id)).map(list => list.length);
      assert.equal(times.length, distinctFamilies(style, asks(style, topic), size), what);
      if (size <= families) assert.ok(sheet.filter(question => question.kind === "choice").length <= Math.max(1, Math.ceil(size * .4)), what);
      assert.deepEqual(sheet.map(question => question.level), sheet.map(question => question.level).sort(), what);
    }
    // The longest sheet every day of a week: nothing comes twice, and the topic is not left.
    let history = [];
    for (const day of range(0, 6)) {
      const now = NOW + day * DAY, sheet = pickQuestions({ diagrams: true, size: 20, style, topic, history, now, random: chance(day) }), asked = new Set(history.map(entry => entry.instance_id));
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
    if (count >= 9) assert.equal(new Set(warmUps.map(question => question.family_id)).size, WARM_UPS.filter(family => family.level === 1).length);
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
  const [sum, expected] = prompt.split(" = ");
  if (sum.includes("□")) {
    // Substitute every possible positive answer independently of the generating formula.
    return only(range(1, 100).filter(value => {
      const trial = sum.replace("□", String(value));
      const divide = /^(\d+) ÷ (\d+)/u.exec(trial);
      if (divide && Number(divide[1]) % Number(divide[2])) return false;
      return solveSum(`${trial} = ?`) === Number(expected);
    }), prompt);
  }
  assert.equal(expected, "?");
  const plain = sum.replace(/\(([^()]+)\)/gu, (_, inside) => String(solveSum(`${inside} = ?`)));
  const parts = /^(\d+(?: [-+×÷] \d+){1,2})$/u.exec(plain)[1].split(" ").map(part => /\d/u.test(part) ? Number(part) : part);
  for (const signs of ["×÷", "+-"]) for (let at = 1; at < parts.length;) {
    if (signs.includes(parts[at])) parts.splice(at - 1, 3, COUNT[parts[at]](parts[at - 1], parts[at + 1])); else at += 2;
  }
  return only(parts, prompt);
}

test("styles select distinct warm-up tiers even when all recent sums are exhausted", () => {
  for (const history of [[], remember(everyInstance(WARM_UPS), NOW)]) {
    for (const seed of range(1, history.length ? 1 : 40)) {
      const pick = style => pickWarmUps({ count: 20, style, history, now: NOW, random: chance(seed) });
      assert.deepEqual(pick(undefined), pick("foundation"));
      const thinking = pick("thinking"), challenge = pick("challenge");
      for (const { prompt, params: { a, b } } of thinking) {
        if (/^\d+ [×÷] \d+ =/u.test(prompt)) assert.ok(Math.min(a, b) >= 4, prompt);
        if (/^\d+ \+ \d+ =/u.test(prompt)) assert.ok(a % 10 + b % 10 >= 10, prompt);
        if (/^\d+ - \d+ =/u.test(prompt)) assert.ok(a % 10 < b % 10, prompt);
      }
      assert.equal(thinking.filter(q => q.prompt.includes("(")).length, 5);
      assert.equal(new Set(challenge.map(q => q.prompt)).size, 20);
      assert.equal(challenge.filter(q => q.prompt.includes("□")).length, 5);
      assert.equal(challenge.filter(q => q.prompt.includes("(")).length, 5);
      assert.equal(challenge.filter(q => q.family_id.startsWith("warm-up-group")).length, 5);
      for (const { prompt, level, params: { a, b } } of challenge) {
        assert.equal(prompt.match(/[-+×÷]/gu).length, 2, prompt);
        if (level === 1) assert.ok(Math.min(a, b) >= 6, prompt);
      }
    }
  }
});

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
  assert.equal(total, 16864);
  assert.equal(new Set(QUESTIONS.flatMap(instances).map(instance => instance.instance_id)).size, total);
});

test("each fixed original has fresh review versions with independently checked answers", async () => {
  const { reviewFamily, pickReview } = await import("./worksheet-bank/review.mjs");
  const cuts = ([layers, n]) => range(1, layers).flatMap(() => range(1, n)).length + 1;
  const solvers = {
    ...SOLVERS,
    "same-colour-balls": ([each, need]) => {
      const counts = range(0, each);
      const short = counts.flatMap(a => counts.flatMap(b => counts.filter(c => Math.max(a, b, c) < need).map(c => a + b + c)));
      return Math.max(...short) + 1;
    },
    "folded-rope": cuts, "rope-folded-twice": cuts,
    heaviest: (_, prompt) => {
      const names = prompt.match(/小[鹿熊羊]/gu);
      return only([...new Set(names)].filter(n => !prompt.includes(n + "比")), prompt);
    },
    "one-true-label": (_, prompt) => {
      const [a,b,,c] = prompt.match(/[白绿紫]盒/gu);
      return only(["白盒","绿盒","紫盒"].filter(box => [box === a,box !== b,box !== c].filter(Boolean).length === 1), prompt);
    },
    "who-likes-what": (_, prompt) => {
      const [x,y,z] = prompt.match(/游泳|滑冰|跑步/gu);
      const games = ["游泳","滑冰","跑步"];
      return only(games.flatMap(a => games.flatMap(b => games.filter(c => a !== x && a !== y && b !== z && new Set([a,b,c]).size === 3))), prompt);
    },
  };
  for (const original of CURATED) {
    const id = original.family_id, family = reviewFamily(id);
    const all = instances(family).map(instance => build(family, instance));
    assert.ok(all.length >= 5, id);
    assert.equal(new Set([original.make({}).prompt, ...all.map(q => q.prompt)]).size, all.length + 1, id);
    for (const q of all) {
      const numbers = printed(q.prompt);
      if (SEVERAL[id]) assert.deepEqual(q.accepted, SEVERAL[id](numbers).map(n => [String(n)]));
      else {
        const answer = solvers[id](numbers, q.prompt);
        if (q.options) {
          assert.equal(q.answer, answer, q.prompt);
          assert.equal(new Set(q.options).size, q.options.length);
          assert.ok(q.options.includes(answer), q.prompt);
        } else assert.deepEqual(q.accepted, [[answer].flat().map(String)], q.prompt);
      }
      checkEquations(q.explanation);
      for (const answer of q.options ? [q.answer] : q.accepted.flat()) assert.ok(q.explanation.includes(answer), q.prompt);
    }
    const open = [{ family_id: id, last_missed_instance_id: all[0].instance_id }];
    const picked = pickReview({ open, size: 4, now: NOW, history: remember(all, NOW), random: chance(1) });
    assert.equal(new Set([all[0], ...picked].map(q => q.instance_id)).size, 3);
  }
});

test("all worksheet families reference enabled native math topics and preserve their problem types", () => {
  const catalog = topicCatalog();
  const families = new Map([...QUESTIONS, ...WARM_UPS].map(f => [f.family_id, f]));
  for (const [id, family] of families) {
    assert.match(family.taxonomy_topic_id, /^cn:math:/, id);
    assert.ok(catalog.hasEnabled(family.taxonomy_topic_id), id);
  }
  for (const [id, suffix] of Object.entries({
    "heads-and-legs": "g4:chicken-rabbit", "chickens-and-rabbits": "g4:chicken-rabbit",
    "interval-path-length": "g3:tree-planting", "interval-circle": "g5:loop-trees",
    "queue-total": "g1:queue", "overlap-both": "g3:sets", "equal-give": "g1:balance",
    "sum-and-difference": "g4:sum-difference", "reasoning-pigeonhole-socks": "g6:pigeon",
    "light-coin": "g5:balance-puzzles", "backwards-number": "g3:working-backward",
    "geo-perimeter-joined-squares": "g3:perimeter", "geo-perimeter-stair": "g3:perimeter-translation",
    "geo-grid-area-composite": "g5:trapezoid", "warm-up-add": "g2:column-sums",
    "warm-up-divide": "g2:quotient", "warm-up-divide-then-add": "g2:mixed-operations",
  })) assert.equal(families.get(id).taxonomy_topic_id, "cn:math:" + suffix, id);
  const times = families.get("warm-up-times");
  for (const item of instances(times)) {
    const { a, b } = item.params;
    assert.equal(build(times, item).taxonomy_topic_id, Math.max(a, b) <= 6 ? "cn:math:g2:tables-six" : "cn:math:g2:tables-seven-to-nine");
  }
});
