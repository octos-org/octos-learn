# Figure instrument: scope note (for the owner's review)

Phase 1, step 1.1 of the [instrument plan](../INSTRUMENT_PLAN.md), written 2026-11-30. Based on OLL main `6c04cce`, Coach main `3b644d7` and the [paper test](figure-paper-test-1/result.md). **Approved by the owner on 2026-11-30:** all five decisions below, as recommended.

## Decisions for you

This note changes the plan's proposal for the first version (step 1.1 and section 11, decision 6). Free drag moves to later. A live segment length is added, which is a narrow form of the plan's addition 6.

1. **Free point drag: not in the first version (recommended).** The learner moves the figure with sliders, and can turn a point around a centre, which the player already does. Neither is new. None of the 8 example questions below needs more. Free drag (pulling a point anywhere on the grid) is a new gesture. I propose it as the first addition after you have seen lessons. *If you say yes now:* a point whose x and y are each a lesson number can be pulled anywhere, snapping to the slider step. Nothing else changes.
2. **Every number written on the figure is computed by the player.** That means lengths and angle sizes. The model never types a measure. It only asks for one to be shown, so a shown measure is always the figure's true one. A mark is drawn as a square exactly when the angle is 90°.
3. **A figure is built once and never revised.** Coach's request already gives the model no way to revise a component that has a slider, so this cannot be written wrong. The figure changes in two ways: lesson numbers move points, and parts appear when a lesson number reaches a value, for step-by-step constructions. A different figure is a new figure.
4. **This rests on open decision 4** (plan section 11). What the model types (points, measures, which parts to join) decides the picture. Narration never does. Please confirm that reading for this instrument.
5. **The 8 example questions below become the exit test** and do not change after the run.

## What the model writes
- **A frame:** a numbered coordinate plane (axis names and ranges), a plain grid with no numbers, or a plain page. This is a named input, never inferred.
- **Points**, named as in the question (A, B, School). There are three ways to give one:
  - by coordinates, each a number or a formula in the lesson numbers (n1 to n4, as the function plot does);
  - at a distance and an angle from another point;
  - as the image of another point under a slide, a turn, a reflection or a scale.

  Angles are in degrees, counter-clockwise from the right.
- **What joins the points:** segments, rays, lines, polygons, circles (by a radius or through a point), and arcs (compass marks).
- **What to mark:** an angle by its three points, a segment's length, or a label such as "?". Each mark is shown as a mark, with its size, or with the label. An angle mark is always the smaller of the two angles, at most 180°, so the order of the points cannot change it.
- **When a part appears:** from a value of one lesson number on.
- **Rays and lines** are segments the player extends to the edge of the picture. This is a fifth addition to the kind, approved by the owner on 2026-11-30 during the build. If the recipe built them from hidden end points instead, a figure could go past the 64-binding cap or the 256-character formula limit.

## What the learner moves
- A slider for each lesson number.
- Turning a point around a centre, when that point is given at a distance and angle that is a lesson number. The player already does this.
- The program decides which control moves what. The model never names a control (rule 8.1.7).

## Additions to OLL's `geometry` kind
| In the first version | Later |
|---|---|
| No grid, no tick numbers, no axis lines (frame) | Free point drag (decision 1) |
| Show a part from a lesson number's value on | Arrowheads on rays and lines |
| Angle mark from three points, with its size computed live; a square at 90° | A label that follows any formula |
| A segment's length computed live | A tick step the lesson sets |
| A segment the player extends into a ray or a line (approved 2026-11-30, during the build) | |

These need one decision record (OLL 0030). Everything else is the recipe: it turns degrees into radians, works out derived points as formulas, and fits the axis ranges so grid lines fall on whole units.

## Two traps closed
- **Degrees.** Today an arc is written in radians with no check, so a model writing 62 for 62° gets a wrong arc. The recipe takes degrees only and converts them. The kind's arcs do not change, so published lessons keep playing.
- **Revision drops slider bindings.** This is closed by decision 3: a figure is never revised.

## Limits
- **Size of a figure:** up to 12 points, 8 circles and arcs, and 16 other parts (segments, polygons, marks).
  - A moving point uses 2 of the kind's 64 slider bindings. A circle or arc uses up to 3. The worst case is therefore 48.
  - "Appears from" is a field of the part, not a binding, and the computed sizes use no binding. So no figure the model can write goes over the cap.
- **Request size.** Measured on Coach main with both trials on:
  - The two largest components today, the 3D solids and the trading mat, come to 10,278 B together.
  - As the third component beside them, the figure may add at most about 3.7 KB before a request reaches 14,000 B.
  - The function plot adds 1.5 KB in that place.
  - If the figure is over, the image points go first, and the model writes their formulas itself.
  - A later section that draws the figure has more room: the largest such request today is 5.8 KB.

## Not in the first version
- Curves, and axes with unlike scales: these belong to the function plot.
- The protractor: it belongs to measuring tools.
- Points the learner adds by tapping.
- Meeting points that move. Two rays or two circles that cross while a slider moves need a "meeting point" helper. A still figure is fine, because the model types the meeting point.

## Components already on
The figure does not replace any component that is on. Circle and arc, the coordinate circle, the unit circle, circle polygons, the rearrangements and the unit-square array keep their own Jev lines. The figure's line names it for figures from points and measures that none of them draws. Whether any of them later folds into the figure is for after your review.

## Example questions
They are written fresh from the standards. Overlap with the question set (Coach `case-overlap.mjs`) is at most 0.15 with open questions and 0.14 with held-out ones, against bars of 0.20 and 0.15.

| # | Picture kind | Question | Drawn | Moves |
|---|---|---|---|---|
| 1 | coordinate plane (5.G.A.2) | On a town map grid the school is at (2, 5) and the pool is at (7, 1). Walking only along the grid lines, how many blocks right and how many blocks down is it from the school to the pool? | Numbered grid, two places, the walk in two legs with their lengths | Legs appear one at a time |
| 2 | coordinate plane (6.NS.C.6b, C.8) | 点 (−3, 2) 和点 (3, 2) 关于哪条坐标轴对称？这两个点相距多远？ | Numbered grid, a point and its mirror image, the distance | Sliders move the point; its image follows |
| 3 | polygon (8.G.B.7) | 一架 5 米长的梯子斜靠在墙上，梯子底端离墙脚 3 米。梯子顶端离地面有多高？ | Plain page, wall, ground and ladder; right-angle mark; the height marked "?" | Nothing |
| 4 | angles (4.MD.C.7) | Two angles sit side by side and together make a straight line. One of them is 65 degrees. What is the other one, and why? | A straight line and a ray, both angles with their sizes | The ray turns; both sizes update |
| 5 | angles (8.G.A.5) | 两条平行线被第三条直线所截，为什么同位角相等？内错角呢？ | Two parallel lines and a crossing line, angle marks at both crossings | The crossing line turns |
| 6 | moves (8.G.A.3) | Turn the triangle with corners (1, 1), (4, 1) and (1, 3) a quarter turn counterclockwise about the origin. Where does each corner land, and what rule do the coordinates follow? | Numbered grid, the triangle and its turned image | A slider turns the image from 0° to 90° |
| 7 | constructions (HSG.CO.D.12) | 怎样只用圆规和直尺作出一条线段的垂直平分线？为什么这样作出来的线是对的？ | Plain page, a segment, two compass arcs, the bisector, equal lengths shown | Steps appear one at a time |
| 8 | circle (HSG.C.A.2) | A central angle and an inscribed angle stand on the same arc of a circle. Why is the inscribed angle always half of the central angle, wherever its vertex sits on the far side of the circle? | A circle, a central angle and an inscribed angle, both sizes | The vertex moves along the far side of the circle |

Question 8 was reworded on 2026-12-01 (owner), before any run: it said "wherever its vertex sits on the circle". On the near arc the inscribed angle is 180° minus half the central angle, so a slider that goes all the way round would show a size that contradicts the lesson. Its overlap after the change is 0.11 with open questions and 0.13 with held-out ones.

**Coverage of the paper test's 15 needs with this first version:**
- **12 drawn:** 2, 3, 5, 6, 10, 11, 12 and 13; 15 as the teacher shows it; 4, 8 and 9 as still figures.
- **3 out by design:** 1 (protractor), and 7 and 14 (function plot).
- **Need 15 for the child's own hands** needs free drag (decision 1).
- **Needs 4 and 9 with moving parts** need the meeting-point helper.

## After your approval
Step 1.2 builds this in OLL: the five kind additions with a browser check each, decision record 0030, the recipe builder, and a test page with all 8 figures. Then you look at the test page (step 1.3), before any Coach work.

## Amendment 1 (owner, 2026-12-01, after the review of paid run 1)

**The review.** The owner did not approve the review set. The lessons used the figure but did not teach with it:
- FIG-02 and FIG-05 had no slider.
- FIG-05 and FIG-07 talked about parts that were never drawn: ∠3, triangles ACD and ACO, point O.
- FIG-07's arcs did not meet.
- FIG-06's moving corners had no coordinates, and its rotation was not seen moving.

**Why** (evidence in the handoff folder, `runs/figure-instrument/paid-run-1/`):
- **The sliders were lost, not left out.** In FIG-01, FIG-02, FIG-03 and FIG-05 the outline declared the sliders, and the section listed them for the figure (FIG-02: n1 = A's x, starting at −3). But the figure wrote the starting values (`"-3"`) instead of `n1`. No part used the numbers, so Coach dropped them without a word.
- **A figure could not grow.** Decision 3 made it fixed once drawn, and Coach writes a lesson one section at a time, so later narration needed parts the first section never drew.
- **The model typed geometry.** In FIG-07 it wrote each arc's span (±40°), but C lies 49° from A, so the arcs end before they meet.
- **Labels that follow a point** were deferred (addition 6).

**Decided (owner, 2026-12-01).** These replace decision 3 and the deferrals of crossing points and of addition 6:
1. **A later section adds to the figure.** It adds the parts its narration needs (segments, points, angle marks), and the figure keeps its sliders. This needs OLL (today a revision drops the sliders) and Coach.
2. **The program computes construction geometry.** An arc is given by its centre and the points it passes through, and the program sets its ends. Crossing points of circles, arcs and lines are computed, not typed.
3. **Labels that follow a point,** such as A′(−1, 1), updated as the point moves (addition 6, brought forward).
4. **The figure gets the sliders its outline planned.** The narration is not restricted (owner). The section's request names each of the figure's lesson numbers with what it is: "n1 = A's x: write n1 where A's x goes, not −3". The function plot already tells the model the same ("不代入初值").
   - A number the outline planned that the figure then does not use is recorded in the run's report, so the next paid run measures it.

**Not decided here:** real-world connections in lessons (owner, 2026-12-01: hold off).

**After the build:** a new paid run on the same 8 questions (about 20 model calls, owner's go-ahead), then a new review set.

## Amendment 3 (proposal, 2026-12-02, after paid run 3): a slider says what it controls, and the program does the rest

**Status: approved by the owner on 2026-12-02, in two steps.**
- Decision 2 is accepted as recommended.
- After the discussion of how the change affects the other components (below), decision 1 is (b) and decision 3 is (B), both as recommended.
- **Step A is built (Coach #233).** The owner then changed the order (2026-12-02): step B is built next, and paid run 4 checks both steps together.
- **Step B is built (OLL #141, Coach #234; both need code review, the owner merges).** Paid run 4 runs from the branches.
- **Paid run 4 (2026-12-02, `runs/figure-instrument/paid-run-4/RESULT.md`; review page `figure-run-4.html`).**
  - 8 of 8 lessons, playing to the end with no errors, using 18 calls (2 repairs; run 3 had 1, the same FIG-07 slip). All 2,052 slider stops played (one slider moved at a time).
  - **Step A** brought back FIG-01's 4 sliders, and FIG-08's slider now agrees with its figure.
  - **Step B was barely used by the model.** It wrote `angle_from` once (FIG-04, correct) and `on` in 0 of the 2 lessons it applied to. For the ladder the model could not have written it: the wall has one point, and `on line` needs two (`paid-run-4/FOLLOWUP.md`). FIG-03's ladder still stretches. In FIG-05, the drawn transversal passes through neither A nor C, so the angles it states are equal disagree.
  - Written in by hand, `on` builds FIG-03's ladder at a fixed length. Where the foot is farther out than the ladder is long, the top is hidden. Learn's board plays it with no errors (`step-b-injected/`).
  - Whether to change the card text or the component is the owner's call.

**Principle (owner, 2026-12-02).** The model is responsible only for meaning. Anything deterministic is code. A slip is caught by a program fallback or a clearer request, and refusing the reply is the last resort.

**What run 3 showed** (`runs/figure-instrument/paid-run-3/RESULT.md`; review page `figure-run-3.html`). Four faults have one cause: the model was asked to do deterministic work.
- **Sliders lost (FIG-01, FIG-05).** The outline planned numbers. The figure then wrote their starting values ("2", "5") where it should have written `n1`, so no part used them and Coach dropped them.
  - The slider exists only if the model types `n1` into the right text field. This is wiring, not meaning.
  - FIG-01 lost its sliders in run 1, kept them in run 2 and lost them in run 3: the model is near a coin flip here.
- **A slider that disagrees with the figure (FIG-08).** The slider "Inscribed Angle ψ" reads 55° while the drawn ψ reads 35°. The model had to work out that ψ = n1 puts P at angle 180 − 2·n1 around the circle. It wrote that, which gives ψ = 90 − n1.
- **A part that should keep its length does not (FIG-03).** The ladder's foot follows the slider and its top stays put, so the "5 m" ladder stretches. The model would have had to write a formula for the top.

Measures written into labels ("65° = 65°") are fixed separately, in Coach #231.

**How a slider comes about today.**
1. The outline plans a number: label, range, start.
2. The figure writes positions as text, typing `n1` (or a formula such as `180-2*n1`) where a position follows the slider.
3. The builder turns every field that names n1 into a link to the slider. No such field means no slider.

**Proposed.** The model states what each slider controls and which relations hold. The program links the slider and computes every position.

1. **Each of the figure's numbers says what it controls.** This is a structured field, not a formula. The first version offers five kinds:

   | Kind | Example | The program |
   |---|---|---|
   | a point's coordinate | School's x (FIG-01); the foot's distance from the wall (FIG-03) | sets that coordinate |
   | a point's distance from another | P is n1 from O | sets the distance |
   | the size of an angle | ∠BAP = ψ (FIG-08); the transversal's tilt (FIG-04, FIG-05 in run 2) | moves the angle's free arm, then puts its end point where that arm meets what the point lies on: a circle (FIG-08) or a line |
   | the amount of a move | a turn's angle (FIG-06), a slide's distance, a scale factor | sets the amount |
   | a construction step | the step at which a part appears (FIG-07 in run 2) | the existing `appears`, unchanged |

2. **Relations the program keeps.** A part may say:
   - "keeps its length": the ladder AB stays 5 while A moves, so B is where the wall meets the circle of radius 5 about A;
   - "lies on" a circle or a line.

   Each relation is solved by a construction the player computes as the slider moves, as amendment 2's crossings are. One construction is new: **where a line meets a circle**. Amendment 2 has two lines and two circles only. With it, the angle kind and "keeps its length" need nothing else.
3. **The shown measure and the slider are one number.** When a slider controls an angle or length that the figure also shows, the program computes both from the same value, so they cannot disagree (FIG-08).
4. **Nothing is lost silently, and no reply is refused for it.**
   - Declaring what a number controls is what creates its slider, so a declared number cannot be dropped.
   - If the declaration names a part the figure does not have, the program draws the figure without that slider and records it, as today.
   - A refusal (one repair call, about 8–10 s) stays the last resort. It is used only if paid runs show the record is not enough.
5. **Request wording**, whatever the decisions below:
   - the outline's numbers are named in order (the first is n1);
   - the figure's card text puts the slider rule first;
   - the label example "写 学校，不写 学校 (2, 5)", added in Coach #229, copies test question FIG-01. It is replaced with one that is not an example question. **In Coach #232** (owner, 2026-12-02: its own PR, now): "写 P，不写 P (6, 2)", a point in none of the 8 example questions or their answers. The owner merges it.

**What it would have changed in run 3.** These are expectations, to be checked by the next paid run.
- **FIG-01:** four declared coordinates, so four sliders. The hidden corner (7, 5) is the pool's x and the school's y, which the model states as a relation ("lies on" the two grid lines) or as two coordinates.
- **FIG-03:** the foot's distance is declared, and the ladder keeps its length.
- **FIG-05:** a turning transversal (run 2) is declared as an angle. A sliding line (run 3) is declared as the amount of a move.
- **FIG-08:** ψ is declared as an angle, and the figure and the slider agree by construction.

**Decisions for you.**
1. **Where the declaration goes.**
   - **(a)** (recommended in the first draft; see below for why the recommendation is now (b)): on the outline's number, as a required field. It is written when the number is planned, it cannot be left out, and it includes a choice for "not the figure". The cost is that every outline gains the field while the figure is on.
   - **(b) Recommended since the review of 2026-12-02. Decided (owner, 2026-12-02).** In the figure, as a list of its numbers, each with what it is. The first section is written in the same reply as the outline, so its schema cannot require one entry per planned number, and an entry can be left out.
2. **Formulas in positions.**
   - **(a) Recommended. Decided (owner, 2026-12-02).** Keep them as the way to write what the five kinds do not cover, with the card text offering the kinds first. Existing lessons keep playing.
   - **(b)** Remove them from the request.
3. **The first version's kinds:** the five above and the two relations, chosen because each of the 8 example questions needs one. Confirm, or name others.
   - **Decided (owner, 2026-12-02): (B), in two steps.**
     - **Step A (Coach only):** the kinds that fill a field the figure already has:
       - a point's coordinate (`x`, `y`);
       - a point's distance from another (`distance` of a point given `from` one);
       - a move's amount (`by` of a slide, a turn or a scale);
       - a construction step (`appears`).
     - **Added with step A** (proposed; merged with #233 on the owner's go-ahead to merge, 2026-12-02): a point's direction from another (`angle` of a point given `from` one). It is the same point's other field, and it is how a turning point works today (FIG-04, FIG-06). It fills an existing field, so it needs no OLL change.
     - Run 4 checks that lost sliders are fixed.
     - **Step B (before run 4, owner, 2026-12-02):** the size of an angle whose free arm ends on a circle or a line, "keeps its length" and "lies on". These need OLL's line–circle crossing, a new player version and a Learn pin.

**How step A works (Coach).**
- The figure gains `lesson_numbers`: one entry for each lesson number it uses. An entry has:
  - `number` (n1…);
  - `is`: `x`, `y`, `distance`, `slide_x`, `slide_y`, `turn`, `scale` or `step` (and `direction`, if the owner confirms it);
  - `points`: the points it belongs to. A corner on two grid lines is named in two entries (FIG-01's hidden corner).
- Before the figure is read, Coach writes the number's name into each declared field. **The declaration wins over what the field says:** a starting value ("2") or another formula there is replaced. Nothing is refused.
- A declaration that does not fit is skipped, and the number is then recorded as unused, as today:
  - the point is missing;
  - the point is given another way (`x` on a point given `from` another);
  - the same field is declared twice (the first entry wins).
- Declared numbers count as the figure's own on both paths, so a number declared on a figure the outline plans for a later section is recorded too.
- A formula in a position stays the way to write what the kinds do not cover (decision 2). A number that only a formula uses is checked as today.
- **The card text** puts this first and names the outline's numbers in order (n1 is the first).
- **Size:** measured.
  - `lesson_numbers` adds 350 B of schema.
  - The worst case, the figure with the 3D solids and the trading mat, is 13,996 B of the 14,000 B budget (was 13,646). The guard test passes.
  - The owner is not worried about this worst case (2026-12-02), so it is reported, not a condition. The next figure change will likely need a trim.
- **Built in Coach #233** (stacked on #231 and #232; the owner merges).
  - All 24 recorded lessons of runs 1 to 3 replay to identical lessons.
  - With the declarations each outline implies injected into four recorded loss cases, for testing only, 11 of their 12 lost sliders come back. The twelfth is run 1 FIG-03's ladder length, which needs "keeps its length" (step B).
  - Both FIG-05s planned a translation but drew no moved copy, so a declaration has no field to fill there.

**How step B works (OLL #141, Coach #234).** The model says where a point lies. The program computes it as the sliders move.
- **What the model writes.** A point given `from` another can take only one of its distance and angle, plus where it lies:
  - `on` is `line` or `circle`; `of` names the line's two points or the circle's center.
  - A distance on a line keeps its length from `from` while it stays on the line. This is the ladder: its top stays on the wall, and its length stays 5 as the foot slides.
  - An angle on a circle or line ends the angle's arm where it first meets that circle or line. This is the inscribed angle and the turning transversal.
  - `angle_from` measures the angle from the ray toward another point. It is the angle the figure shows there, between 0° and 180°, so the slider and the drawn angle are one number (run 3's FIG-08). `side` says which way it opens; unwritten, it is the side where the point has a place.
  - `lesson_numbers` gains `angle`, which fills the same field as `direction`.
- **What the program does.**
  - **OLL player 0.24.0 adds one construction:** where a line meets a circle. The point is hidden where they don't meet (a ladder too short for its wall, or a length slid to 0). The arm runs through a hidden point the builder writes.
  - **Which crossing is never read from naming order.** On a line, the program takes the crossing between the two named points at the start. If both or neither lie between them, it takes the one nearer their middle; if they are mirrored about it, the higher, then the one to the right. An arm takes its first crossing ahead of its vertex.
  - **Coach settles the model's slips, never refuses them, and records each change** (`figure_point_settled`):
    - both a distance and an angle written on a point that lies on something: Coach keeps the declared one, else the one naming a lesson number, else the angle when `angle_from` is written, else the distance;
    - a side that means nothing is dropped;
    - a written side where the point has no place is left out, one point at a time.
  - **Still refused,** each costing one repair call as today: an angle leaving 0° to 180° over its range; an arm that would meet its line behind its vertex; two circles drawn about the point's circle's center; an arm on a line through its own vertex.
- **Free checks.**
  - All 24 recorded lessons replay identically.
  - The same relations, written in the model's words into run 1 FIG-03, run 3 FIG-03 and run 3 FIG-08, give the following when played in OLL:
    - all 5 of their sliders drive the figure;
    - the ladder keeps its length, and its top is hidden where it can't reach the wall;
    - the drawn ψ equals the slider at 20°, 40°, 50° and 80°.
- **Size: open for the owner.**
  - The worst three-component first request, figure + 3D solids + trading mat, is now 14,067 B, against the 14,000 B budget. It is 1 of 2,925 possible sets, and in runs 1–3 the figure was never offered with either of the other two.
  - One Gemini probe with that real schema was refused ("too many states"), so the budget cannot simply be raised.
  - As built, Coach's existing fallback opens that request's first-section decimals, which brings it to 13,479 B, so the lesson is not lost. Coach's size guard test fails until the owner chooses: accept that fallback for this one set, or trim 67 B from the figure.

**How the other components are affected (for decisions 1 and 3).** The owner asked this on 2026-12-02 before deciding 1 and 3. Checked in Coach main 41f9e77 and OLL main 279126f, and in the recorded replies of paid runs 1 to 3, at no cost.

How a lesson number gets its meaning today. The outline plans the lesson's numbers once, and one number can drive several components at once (Coach checks they agree on its range).

| Components | How each number's meaning is set today |
|---|---|
| Most components, about 20: circle and arc (angle, radius), regular polygon (sides), cross-sections, unit-square array (columns, rows), number line, the rearrangements, physics (phase; time, speed) | The component names its inputs. The section's create lists which lesson number fills each, in order. |
| Function plot | The model writes n1 inside the curve's formula. |
| Figure | The model writes n1 inside positions. Nothing states what n1 is in the figure. |
| Place-value cards (trade, make ten, times ten, compare) | They take no lesson numbers. |

So the figure and the function plot are the two components whose numbers have no named meaning: the model types n1 into their formulas. Amendment 3 gives the figure's numbers a meaning, as the other components have, and leaves the function plot as it is. Whether the function plot loses sliders the same way has not been measured. The model states what a number *is* in the figure (the foot's distance from the wall). The program decides how the learner moves it, so the model still never names a control.

**Decision 1, (a) or (b): what each touches.**
- **(a) On the outline's number.** The outline is shared by every component.
  - In every lesson that offers the figure (one of Jev's 3), each number carries the field, including the numbers that drive the other two components. The model answers "not the figure" for them.
  - A number that drives the figure and another component carries a figure-only meaning at the lesson level.
  - The other components draw exactly as before. Only their outline grows.
- **(b) In the figure.** Only the figure's own input changes. This is how the other components already work: the component names its inputs. Nothing else is touched.
- **Size.** The same either way: about 0.6 KB of schema on a first sketch (declarations 362 B, relations 208 B), plus the card text's wording. It is measured exactly when built. With (a) it sits in the outline; with (b) in the figure's parameters.

**What the runs show.** Across runs 1 to 3, 17 planned numbers were lost, in 9 lessons.
- **16 of them (8 lessons)** were listed in the figure's own number list and then not written into any position: listed, but not wired.
- **1 (run 3's FIG-07, its step number "作图步骤进度")** was used by no component. The lesson's one visual was the figure, created on the path where the outline plans it for a later section. That path has no number list, so nothing recorded the loss. Run 3's record said FIG-07 planned no slider; it is corrected.

So the failure seen is "listed but not wired". (b) is expected to close it, and paid run 4 checks that:
- the figure's number list becomes its list of declarations: each entry is a number and what it is;
- the program wires each entry, so a listed number cannot lose its slider;
- the list is in the figure's own parameters, so it also exists on the later-section path.

The draft's objection to (b), that an entry can be left out, is about a number the figure never lists. Runs 1 to 3 show none on the section path. A required declaration on each entry might make the model list fewer numbers; run 4 measures that too.

**What neither option rules out.**
- **(a):** a declaration naming a part the figure does not draw. It is written in the outline, before the figure's parts. The program draws the figure without that slider and records it.
- **(b):** a planned number the figure never lists. Proposed: Coach records a lesson number that no component uses. Today it records only numbers the figure listed and did not use.
- Neither case refuses a reply, and neither costs a call.
- Neither option changes a lesson that plans no number: FIG-02 planned none in runs 2 and 3. Sliders in 8 of 8 lessons are therefore not expected.

**Recommendation, changed:** (b). The first draft recommended (a). Checking how the other components use numbers shows that (b) is the existing pattern, touches no other component, and closes the failure the runs show.

**Decision 3: what the kinds touch.**
- **Figure only.** The five kinds and the two relations are inputs of the figure recipe. No other component reads them.
- **One shared change.** OLL's `geometry` kind gains one construction, where a line meets a circle. Only the figure writes constructions: in OLL main, `geometry-constructions` is used by `figure-builder.ts` alone, and in Coach main only the figure recipe writes a crossing. The other geometry recipes (circle and arc, coordinate circle, unit circle, circle polygons) never write one, so their cards are unchanged. As with amendment 2, the builder writes a construction only when a lesson number moves it, so existing figure lessons are unchanged too. The checks are OLL's tests and Coach's byte-identity test with the trial off.
- **Player version.** It goes up. An older player refuses only lessons that use the new construction. Learn pins the new OLL, and published lessons play as before.
- **No overlap.** Circle and arc already has its own angle and radius inputs, and the unit circle and the others keep theirs. The figure replaces none of them ("Components already on", above).

**Where the work is.**
- **OLL:** decision 0030, amendment 3. It adds the line-and-circle crossing and the builder's translation of declarations into bindings and constructions. The player version goes up.
- **Coach:** the schema field, compiling declarations, the card text and wording, and the size budget, measured.
- **Speed:** no extra model calls. The request grows by the new field (to be measured, budget below 14,000 B). The builder solves at build time; the player computes constructions while the slider moves, as now.
- **Order:** as before, OLL → Learn pin → Coach, then paid run 4 on the same 8 questions (owner's go-ahead, 2026-12-02), then a new review set.
