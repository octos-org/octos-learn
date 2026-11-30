# Fraction component map (2026-11-21, overnight; revised after a rules-first review)

This follows the owner's working rules of 2026-11-21. The question for each teaching need is: what should the child see and do, and does any component show that? The answer is a component for each need, not a rule.

The rows are the blueprint's 15 fraction ideas, split by picture as the scoring scope already splits them, plus two near misses. On 2026-11-21 they were checked against the standards themselves (3.NF, 4.NF, 5.NF, fetched from thecorestandards.org):
- three rows were added: fractions on a number line, decimals on a number line, and multiplication as scaling;
- the percent rows moved to `areas/6-8-ratio-number.md` (6.RP.A.3.c), so they are counted once;
- the algebraic-area near miss moved to `areas/hs-number-algebra.md` (algebra tiles).

The word-problem standards (4.NF.B.3.d, 5.NF.B.6, 5.NF.B.7.c) use the pictures of their operation rows, with no new picture of their own.
- **Each need gets its own component by default.** Shared drawing code is a building note, not a reason to merge rows.
- **The review split out needs this map had folded** into a neighbour: decomposing, comparing by benchmark or by piece size, comparing decimals, tenths as hundredths, and a fraction of a set of objects.

**Evidence:**
- the teacher pictures in the blueprint, written before any card;
- the audit's verdicts for today's card, written before the runs (`learning-coach/docs/FRACTION_REDESIGN_2026-11-19.md`);
- the readings of the six runs (`../*/reading.md`, `learning-coach/docs/FRACTION_PROBE_2026-11-19.md`).

The FD and FM questions are evidence only; both were used for tuning. Nothing here comes from the 160-question set, the sealed set, or a local compile. Nothing is built and no model calls are made.

## The first finding: the fraction card has no learner control
Every other math card lets the learner do something:
- the number lines (including those that place fractions), the function plot, the circles, the unit-square array, the rearrangements and the 3D solids all have at least a slider;
- some also have a draggable point or a 3D view.

The fraction card has none (`student_controls: []`).

**So on the fraction card, the child watches and never does the thing the idea is about:** cutting, counting, grouping into wholes, joining, dealing out.

## How to read the map
- **"Does"** is the child's action. By the rules, that action must be the idea itself, and the child decides when to stop.
- **"Checked by"** is how the program knows the action is done, from typed state only.
  - **Every check ends with something the child types that the screen has not shown.** Setting a slider to a number given in the question, or stopping at the end of a range, proves nothing on its own.
  - Counts, number forms and results stay hidden until the child has typed them.
- **"Control":**
  - *slider*: OLL's existing learner slider on a lesson variable;
  - *typed*: OLL's existing numeric answer. It compares values only (6/8 = 3/4 = 0.75), so "write it as a mixed number" needs a new form option;
  - *tap or drag*: a new control, such as tapping a piece or dragging pieces, which does not exist today.
- **No check is a choice between answers** ("more than half"): a choice can be guessed, so each such row asks for a typed number instead.
- **Bindings:**
  - **"binding exists"**: today's fraction builder lets a lesson variable drive a numerator, including over several wholes (`FRACTION_MODEL_BINDINGS`);
  - **"new binding"**: anything else, such as a cut, pieces moved, copies or the scoop size;
  - **beware:** today's card also prints the mixed or whole form ("= 2 1/3") beside a bound numerator, which would show the answer, so a new component must withhold it.
- **"Today"** is the audit's verdict for the FD case, and what the runs drew.

## The map
| Need (blueprint, standard) | The child sees | The child does | Checked by | Control | Today | Harm in the runs |
|---|---|---|---|---|---|---|
| **Equal shares; an unequal cut is not a share** (B01, 2.G.A.3) | One shape cut into 2, 3 or 4 parts; the same shape cut unequally beside it, labelled "not halves" | Moves one, two or three cuts across the shape; each piece's size shows; they are halves, thirds or fourths only when all pieces are equal | All pieces equal; then the share's name typed (1/3) | Sliders on the cut positions (new bindings) or drag (new) | Partly: equal shares drawn by the trial card; no unequal cut, no control (FD-01 "mostly") | None. The probes drew "1/2" for the unequal-sandwich near miss in all three; the probe review called forbidding it wrong, since a true half beside an unequal cut is good teaching |
| **Unit fractions; a/b is a pieces of 1/b** (B02, 3.NF.A.1) | One whole in b parts, each labelled 1/b; the count in unit fractions (1/b, 2/b, …) appears only after the child types it | Shades pieces one at a time, counting in unit fractions, and stops at the amount the story gives in pieces ("we ate 5 of the 6 slices") | The shaded count; then the fraction typed, which the story did not state | Slider on the numerator (binding exists); tap is more natural | Partly: the amount drawn by the trial card; no unit labels or count (FD-03 "partly"; short in all three runs) | Low; the step taught is missing |
| **Fractions on a number line** (3.NF.A.2.a–b) | 0 to 1 cut into b equal lengths; a point at a/b, unlabelled | Lays lengths of 1/b from 0, one at a time, until reaching the point | The lengths laid; then the point's fraction typed (not shown) | Tap to lay a length (new), or a slider on lengths laid (new binding); a weak stand-in if the point is labelled | Partly: `number_line` places a fraction point and draws a jump; the child does not lay unit lengths | — |
| **Decimals on a number line** (4.NF.C.6) | 0 to 1 in tenths, one tenth opened into hundredths; a point, unlabelled | Opens the tenth the point is in, then counts the hundredths | The tenth opened; then the point's decimal typed (not shown) | Tap to open a tenth (new); a slider on the point (exists on number lines); dragging the point itself is new | Partly: `number_line` places decimals; no opening a tenth into hundredths | — |
| **Whole numbers as fractions** (B03, 3.NF.A.3.c) | Several wholes, each in b parts, all shaded: 12/3 = 4 | Builds wholes from pieces of 1/b and stops at the number of wholes asked; every b pieces close a whole | The wholes built; then the count of pieces typed ("4 = ?/3") | Bound numerator over several wholes (exists), but its printed "= 4" must be withheld (new); tap (new) | Partly: the amount drawn by the trial card, uncounted (FD-04 "mostly"); the model computes 12 itself | **FD-04 misleading in re-run 2** ("Each share is 12/9") |
| **Equivalent fractions** (B04, 3.NF.A.3.a–b, 4.NF.A.1) | Two equal wholes; the second's parts each cut into n; the shaded lengths line up | Cuts every piece into n and watches the shaded amount stay the same | The cut made; then the new numerator typed (1/2 = ?/8) | Slider on the cut (new binding) | Partly: the trial card can draw it with a cut, but no run wrote it that way (re-run 2); FD-06 "fully", FD-05 "partly" | FD-05's narration cut a bar the card did not show, in all three runs |
| **Comparing by re-cutting to a common size** (B05, 4.NF.A.2) | Two equal wholes, both re-cut until their pieces match: 5/8 = 15/24, 2/3 = 16/24 | Re-cuts both wholes until the pieces are the same size, then compares the counts | The common cut; then "how many more pieces" typed | Slider on the common cut (new binding) | Partly: two fractions with ">" or "<", no re-cut (FD-07 "mostly") | Low. FD-07's "5/8 < 2/3" is too close to see without the re-cut |
| **Comparing with a benchmark (1/2)** (B05, 4.NF.A.2) | Both fractions on equal wholes with a line at the half | Moves each fraction's edge and sees which side of the half it falls on, and by how much | Each fraction's distance from 1/2 typed (3/8 is 1/8 less) | Slider on each edge (new bindings) | Missing: | — |
| **Comparing by piece size (same numerator or same denominator)** (B05, 3.NF.A.3.d) | 3/4 and 3/8: the same number of pieces, of two sizes | Matches piece to piece; sees fourths are twice eighths | "How many times as much" typed (3/4 is 2 times 3/8) | Tap (new) or a slider on pieces matched | Partly: drawn as two fractions, no matching (FD-08 "fully") | None |
| **Joining and separating parts of the same whole** (B06, 4.NF.B.3.a) | One whole; the first addend in one colour, the second joined in another; a sum over 1 spills into a second whole; or parts crossed out | Moves the second addend's pieces in one at a time, or crosses pieces out | All moved or crossed; then the result typed | Slider on pieces moved (new binding); tap or drag is more natural (new) | Missing: (FD-09, FD-10 audit "partly") | In every dev run the card drew one amount, or two wholes compared ("7/10 > 3/10" under a subtraction, "2/8 < 3/8" under an addition). It never drew the operation |
| **Decomposing a fraction in more than one way** (B06, 4.NF.B.3.b) | 3/8 as three unit pieces, split into groups: 1/8 + 2/8, 1/8 + 1/8 + 1/8 | Moves dividers between the pieces to make each different split | Each new split typed as an equation | Drag (new), or a slider on one divider | Missing: | — |
| **Mixed numbers and improper fractions** (B07, 4.NF.B.3.b–c: 2 1/8 = 8/8 + 8/8 + 1/8; rewriting a mixed number as a fraction) | Full wholes in b parts, then one partly shaded: 2 1/3 = 7/3 | Builds the amount from unit pieces and stops on their own; each full whole is grouped as 1 whole | What was built is the amount; then the other form typed | Bound numerator (exists), with its printed form withheld (new); typed answer needs a form option (new); tap (new) | Partly: the amount drawn by the trial card, uncounted (FD-11 "partly") | **FD-11 misleading in re-run 1** ("Each share is 7/9") |
| **A whole number times a fraction** (B08, 4.NF.B.4) | n copies of a/b, then regrouped into wholes: 5 × 3/4 = 15/4 = 3 3/4 | Adds copies one at a time, then regroups the pieces into wholes | The copies made; then the product typed | Slider on copies (new binding) | Missing: one amount only (FD-12 "partly"; short in all three runs) | Low; card-off number lines drew 0 → 0.75 → 3.75 |
| **Tenths and hundredths on a grid** (B09, 4.NF.C.5–6) | A hundred grid; tenths as columns, hundredths as squares; above 1, a full grid plus part of another | Shades columns, then squares, to show an amount given in pieces ("4 tenths and 3 hundredths") | The shading; then the decimal typed, which the question did not state | Two sliders, one numerator expression (binding exists); tap is more natural; the typed form needs a form option (new) | Partly: drawn by the trial card's grid, no learner control (FD-14 "mostly", FD-13 "partly") | FM-11's "1.6" as two parts was drawn "100/100 > 60/100" (probes 1 and 3), and its right 160/100 was lost in probe 2 (since fixed). FM-10 was filled by rows against a narration of columns (probes 1–2, since fixed) |
| **Tenths as hundredths** (B09, 4.NF.C.5) | One grid: 3 columns, then each column cut into 10 squares: 3/10 = 30/100 | Cuts the shaded columns into squares and counts them | The cut; then the hundredths typed | Slider on the cut (new binding) | Missing: | — |
| **Comparing decimals** (B09, 4.NF.C.7) | Two same-size grids: 0.5 and 0.50 cover the same area | Shades both and compares the areas | The difference typed (0.5 and 0.50: 0) | Two sliders (binding exists) | Partly: number_line_compare places both; no grids (FD-13 got a number line) | Low |
| **Adding and taking away, unlike denominators** (B10, 5.NF.A.1–2) | Both fractions on equal wholes, each re-cut to the common size, then joined | Re-cuts both until the pieces match, then joins | The common cut, the join; then the sum typed | Two sliders (new bindings) | Missing: (FD-15: the audit predicted "misleading") | **FD-15 drew "2/5 > 1/4" in an addition lesson** in the diagnostic and in re-run 2 |
| **Fraction as division: wholes shared** (B11-wholes, 5.NF.B.3) | a wholes, each cut into b; one piece from each whole given to each person | Deals one piece from each whole to a person | All dealt; then one person's share typed | Slider on pieces dealt (new binding); drag is more natural | Partly: drawn by the trial card's share view; no dealing (FD-16 "partly"; good in re-runs 1 and 2) | Low |
| **Fraction as division: a labelled length** (B11-tape, 5.NF.B.3) | A tape labelled 3 m, to be cut into 4 equal pieces; each piece's length stays hidden until the child types it | Cuts the tape into equal pieces, then reads one piece's length | The cut; then one piece's length typed | Slider on the cut (new), on the new tape | Missing: (FD-17 "not drawable") | **FM-14 misleading in probes 2 and 3** (3/4 of one bar for a 3 m cloth). FD-17 drew "3/4 of one whole" in the diagnostic and fell short in re-run 1 |
| **A fraction of a length** (B12, 5.NF.B.4.a) | A tape for the quantity (24 km) in b parts, each labelled with its value; a parts marked | Cuts the tape into equal parts and marks parts; an equivalent cut counts | The marks make the fraction; then the length typed | Slider on the cut (new) and tap for marks (new), on the new tape | Missing: (FD-18 "not drawable"; the model rightly drew no card) | Low |
| **A fraction of a set of objects** (B12, objects, 5.NF.B.4.a) | 12 marbles in b equal groups; a groups marked | Deals the objects into b equal groups, then marks a groups | The groups made; then the number of objects typed | Drag (new) | Missing: | FM-N2's 12 marbles were drawn as a bar in probe 1 |
| **Fraction times fraction** (B13, 5.NF.B.4.b) | A unit square: a of b columns shaded one way, c of d rows the other; the overlap is the product | Shades columns, then rows, and counts the overlap | The shading; then the product typed | Two sliders (new bindings), on a new area drawing | Partly: one-way cut only (FD-19 "mostly") | FM-13 misleading in probe 2 (a dropped second card, since fixed) |
| **Multiplication as scaling** (5.NF.B.5.a–b) | A bar of length n, and room beside it for a copy scaled by a factor (3/4, 1, 5/4) | Builds the scaled copy: cuts the bar into the factor's pieces (quarters) and lays down as many as the factor's top (3 of 4, or 5 of 4), seeing it end short of the bar or past it, without multiplying | The copy built (typed state); then the length it is short of, or past, the bar typed (n/4), which the screen does not show | Tap to cut and to lay each piece (new) | Missing: no card draws a bar beside its scaled copy | — |
| **Unit fraction ÷ whole number** (B14-unit-div-whole, 5.NF.B.7.a) | The unit fraction's part cut into n; one piece's size labelled (1/3 ÷ 2 = 1/6) | Cuts the piece into n and names one piece | The cut; then one piece's size typed | Slider on the cut (new binding) | Partly: drawn by the trial card's split view, but the child can't make the cut (FD-21 audit "fully", good in every run) | None |
| **Whole number ÷ unit fraction: how many fit** (B14-whole-div-unit, 5.NF.B.7.b) | n wholes, each cut into d; the pieces counted; 3 ÷ (1/4) = 12 | Pours scoops one at a time until the wholes are full, counting; then changes the scoop size and compares | Full; then the count typed (nothing numbered until then) | Tap (new). A slider on the bound numerator exists, but it can be dragged to full without counting | Missing: everywhere (FD-20 audit "partly": 12/4, uncounted) | **The worst.** With the card it misled or was lost in 4 of 6 runs (FD-20 in re-runs 1 and 2; FM-15 in probes 1 and 2). With no card, FD-20 was wrong in all 3 runs (3 → 3.25). FM-15 was right in probe 3, and the diagnostic dropped FD-20's wrong card |
| **Near miss: a ratio of two parts** (X01, 6.RP.A.3) | Two tapes of equal unit blocks (4 blue, 1 white) | Adds batches one at a time (4 blue and 1 white each) until the total is reached | The batches; then each colour's amount typed | Slider on batches (new), on the new tape | Missing: a fraction card misleads | **FD-23 misleading** ("3/5 > 2/5", diagnostic). FM-N5's ratio was drawn as two fractions in probe 1 |
| **Near miss: percent change** (X03, 7.RP.A.3) | A before tape and an after tape; the change marked against the before amount | Stretches the after tape to the new amount | The stretch; then the percent typed | New, on the new tape | Missing: FD-24 got a grid of 20/80, or a number line 80 → 100 | Low (true but not the picture) |

## Ranking for the sketches
Ranked by harm in the runs, then weight in the standards; cost comes last. The sketches are at **Fraction Component Sketches** (`sketches/`).

1. **How many fit** (B14-whole-div-unit). No component anywhere draws it, and it did the most harm in the runs.
2. **Mixed numbers and improper fractions** (B07). Two misleading cards came from this need and its sibling B03, which is a separate component on the same drawing and is not sketched.
3. **Joining and separating** (B06, 4.NF.B.3.a). The operation was never drawn. Decomposing (4.NF.B.3.b) and unlike denominators (B10) are separate components that build on it.
4. **A fraction of a length on a tape** (B12). Three more needs here share its drawing but are separate components: a labelled length (B11-tape), a ratio (X01) and percent change (X03). Percent of a quantity, also on a tape, is in the grades 6–8 ratio map. A fraction of a set of objects is drawn as groups, also separately. The tape is queued for its own decision record, and it covers the near misses that misled.

**After these: the pictures that exist but lack the step and the action.**
- B02: the count in unit fractions;
- B04: the cut;
- the three B05 rows;
- the three B09 rows;
- fractions and decimals on a number line (the number-line cards place the point, but the child does not lay the lengths).

Today's card draws their amounts. It cannot show the step being taught, and the child cannot act on it.

## Parked for later (not tonight; not rules)
- how a component is chosen and checked, and request size;
- first replies without values;
- keeping section 1;
- the probe design;
- a typed-answer form option in OLL (new).
