# Math: what the instrument lane still lacks (2026-11-30)

Part of the [instrument plan](../INSTRUMENT_PLAN.md). Read that first. This survey was written by the agent working with the owner on 2026-11-30. "My judgment" and "my reading" mean that agent's view, not something checked.

**Status.** A survey from files that already existed. Nothing is built and no paid call was made. The owner approved the order in section 7 on 2026-11-30.

**Sources.**
- The frozen needs map ([math-needs-map/](math-needs-map/)): 449 needs, each tagged with a picture kind on 2026-11-21.
- Open-question counts per picture kind ([math-needs-map/areas/CANDIDATES.md](math-needs-map/areas/CANDIDATES.md), 2026-11-18, counts only; held-out questions excluded).
- OLL's authoring schema and Coach's recipe list on `origin/main`.
- The general fallback's paper tests (on the owner's machine only).

## 1. Which test this uses

The needs map says no need is fully served. It uses the need-card test: the child does the step and types an answer the screen has not shown.

The instrument test is different: can the teacher show the object and change it? By that test, on 2026-11-18, the components then on drew 39 of the 119 open questions fully and 18 partly. Another 19 needed an existing component extended, and 43 needed a component that did not exist.

So this survey counts a need as an instrument gap only when its object cannot be drawn. Where the map says "partly", the object is usually drawn and only the child's step is missing. That is need-card work, and it is not counted here.

## 2. Instruments on today

| Instrument | Drawing kind | Recipes |
|---|---|---|
| Function plot | `plot` | 1 |
| Number line | `number_line` | 5 (moves, compare, solution set, rounding, steps) |
| Circle figures | `geometry` | 4 (unit circle, circle and arc, coordinate circle, circle polygons) |
| Unit-square array | `geometry` | 1 |
| Rearrangements | `geometry` | 2 |
| 3D solids and surfaces | `scene3d` | 3 |
| Board writing | `text`, `math`, `table`, `diagram` | Text, formulas, tables, process diagram |

The place-value chart, the trading mat and the four place-value cards are need-cards, each on its own drawing kind.

## 3. Missing instruments

"Needs" counts rows of the map under the picture kinds named, reading each row's tag by its first word; the map's own `SUMMARY.md` can differ by one or two (36 for data charts, 61 rows with no kind). "Open questions" sums the 2026-11-18 counts for those kinds; one question can carry more than one tag, so each sum is an upper bound.

| # | Instrument | The model writes | The learner moves | Needs | Open questions | Cost | Notes |
|---|---|---|---|---|---|---|---|
| 1 | **Figure**, on a grid or plain: points, segments, polygons, angles, circles | The points and what joins them; which lengths and angles to show | Slides a number; turns a point about a centre. No free drag today | 102 | up to 17 | **Recipe on `geometry`, plus small additions to the kind** (paper test 1, below) | Covers six picture kinds: coordinate plane 41, polygon figure 27, angles 11, symmetry and moves 9, constructions 9, circle and arc 5 |
| 2 | **Data charts**: picture and bar graphs, dot plots, histograms, box plots, scatter plots | The data rows and the chart type | Changes a value; adds a data point | 35 | 8 | New kind (my judgment) | **Shared with every science subject.** In the paused plan as B6 in `shared` |
| 3 | **Counters and groups**: counters, ten frames, equal groups | Counts, group sizes, the frame | Taps or moves a counter | 30 | 9 | New kind (my judgment) | No instrument exists. The work so far is need-card work: decision 0022 (on hold since 2026-11-19) and the making-ten card |
| 4 | **Tape**: a bar cut into labelled parts; ratio table; double number line | Lengths, cuts, labels | Slides a cut or a length | 26 | 5 | New kind for the tape; the ratio table on `table` (my judgment) | Decided as its own card on 2026-11-19; not built |
| 5 | **Fraction model** | The fractions and the shape | Nothing today | 42 | 10 | Kind exists (`fraction_model`) | No instrument exists. The work so far is need-card work: the trial card with five views (off, on hold) and four need-card sketches |
| 6 | **Probability**: spinner, outcome grid, tree | Outcomes and their chances | Spins; fills a cell | 17 | 6 | Mixed: the grid on `table`, the spinner on `geometry`, the tree needs a free-layout diagram (my judgment) | The free-layout diagram is B3 in `shared` |
| 7 | **Measuring tools**: ruler, beaker, scale, protractor | The tool and the true reading | Reads it; moves the object | 14 | 3 | New kind (my judgment) | **Shared with physics** (B8) |
| 8 | **Balance** | What is on each pan | Adds or removes items | 9 | 1 | New kind (my judgment) | |
| 9 | **Clock and coins** | A time; a set of coins | Turns the hands | 5 | 2 | New kind for the clock; pictures for coins (my judgment) | |
| 10 | **Algebra tiles** | The expression | Moves tiles; makes zero pairs | about 4 | 1 | New kind (my judgment) | Among the map's 60 rows with no picture kind |
| 11 | **Number charts**: hundred chart, times table | The range; which cells show | Taps a cell | about 4 | 0 | Recipe on `table` (my judgment) | Among the same 60 rows |

**What was checked for row 1.**
- OLL's `geometry` kind has drawn points, polygons by their corners, segments, circles, arcs and axes since August. A point can be turned about a centre by dragging; there is no free drag. (I first wrote "draggable", which overstated it.)
- No Coach recipe offers them openly. Each of the seven geometry recipes draws one fixed figure.

**Paper test 1 (2026-11-30, [figure-paper-test-1/](figure-paper-test-1/)).** A fresh agent wrote the geometry content for 15 of the 102 needs, chosen by rule (every 7th in file order). Every content passed OLL's schema and core checks. Nothing was rendered, so how the pictures look is inferred from the drawing code.

| Rating | Count | Meaning |
|---|---|---|
| Full | 6 | The kind draws the object and its change as it stands |
| Recipe | 6 | The recipe must compute something first; 2 need a general helper, 4 need formulas written for that one figure |
| Kind | 1 | The protractor: it needs a part of its own |
| No | 2 | Both are curves or unlike scales, which the function plot already draws |

So 12 of 15 are drawn without changing the kind. The test also found what the kind lacks, by how many of the 15 needs ask for it:
1. Turning off the grid, the tick numbers and the axis lines (8). On a plain triangle the numbered grid can give away the side the lesson asks for.
2. Dragging a point freely, on the grid or along a line (7).
3. Showing or hiding a part by a lesson number, or revising a figure without losing its sliders (6).
4. An angle mark with its degrees, and a right-angle mark (5).
5. An arrowhead on a ray or line (5).
6. A number label that follows any expression (4).
7. A tick step the lesson sets (3).

Two traps were found: arcs are written in radians with no check, and revising a geometry card drops its slider bindings.

**The other 36 rows with no picture kind.** By my reading, 24 of the 60 are number-line, plot or unit-circle pictures (section 4). The rest are small families of one to five needs: ladders of powers, sorting loops, two-way tables from cards, a rolling wheel.

**Rows 3 and 5 name objects, not the existing cards.** Counters and fraction pictures are listed because nothing on today can draw them. The components built or designed for them so far belong to the need-card lane and stay on hold there. A plain instrument for either (counters in a frame or in groups; a whole cut into equal parts with some shaded) would be a new, separate item, and is not proposed yet.

## 4. Instruments on today that need extending

| Instrument | Needs | Of which "partly" | Open questions | What is missing |
|---|---|---|---|---|
| Function plot | 30, plus about 11 untagged | 25 | 1 | Shading under a curve, a tangent, crossing points, half-plane regions, a swept vertical line. The learner can only slide a parameter and cannot place a point |
| Number line | 14, plus about 13 untagged | 9 | 2 | A vertical line, repeated jumps of one size, a mirror at zero. Zoom was added on 2026-11-25 |
| 3D solids | 24 | 20 | 4 | More than two solids, stacks of unit cubes, faces pointed out one by one |
| Unit-square array | 13 | 12 | 2 | More than 8 by 8, several rectangles, irregular shapes |
| Rearrangements | 8 | 5 | 2 | More piece sets |

Place value has 15 needs and 6 open questions; the chart, the mat and the four cards serve 6 of the needs.

## 5. The sketch card

"Sketch card" is my name for the general fallback the owner asked for on 2026-11-23: a component for when no other fits. It was tested on paper three times and not built. It is one component with eight kinds of piece: counters, groups, bar, grid, shape, value, line and plane. It overlaps rows 1, 3 and 4.

- **Paper results:** draft 2 drew 5 of 15 needs fully and 5 partly. Draft 3 moved one "partly" to "full" and one to "no".
- **Size:** at least 2,695 B. On 2026-11-23 that did not fit the request. Since Jev picks three components per lesson (2026-11-28) the limit is different, and the card has not been re-measured.
- **Risk:** its schema is one object with eight kinds and few required fields. That is the shape that made the fraction card's first replies leave values out.

## 6. How many instruments

About ten are missing and five need extending. The blocks test of 2026-11-21 already showed that a small shared set does not build everything, because objects are local to a topic. So math needs roughly fifteen instruments, against 449 need-cards.

Rows 1 to 5 hold 235 of the 449 needs.

## 7. The order (approved by the owner, 2026-11-30)

1. **The figure instrument.** It is the only large row that is a recipe on a kind OLL already has. Its paper test is done (section 3). The next step is the scope note (instrument plan, phase 1).
2. **Data charts, built in `shared`.** It is math's next largest open row, and it is also the first instrument every science subject needs. That makes it the bridge to the other subjects.
3. **Extensions to the function plot and the number line,** as small items alongside.
4. **Counters and the tape,** only if the owner reopens them.

## 8. Decisions (all settled on 2026-11-30)

1. ~~Is the order in section 7 right?~~ **Approved (owner, 2026-11-30).**
2. **Decided (owner, 2026-11-30): the holds stand.** Counters (0022) and the fraction card stay on hold.
3. **Decided (owner, 2026-11-30): the tape waits** with counters, until the owner reopens it.
4. **Decided (owner, 2026-11-30): the single general fallback is on hold.** Separate instruments go ahead, the figure first. The question as it was put: **Sketch card or separate instruments.** Recommended: separate instruments for the figure, counters and the tape, each with a small schema of its own, and the sketch card's piece designs reused for them. The alternative is one sketch card for all three.
