# K–12 component map: summary (2026-11-21)

**What this is.** The math plan's step 4 says to build components in a ranked order. Under the owner's working rules of 2026-11-21, that list is now **one component per teaching need**, with the child's action being the idea itself.
- Each need below was taken from the Common Core standards, area by area, with codes recorded from the pages on thecorestandards.org. I spot-checked a sample against the pages.
- Nothing came from the question set's text.
- Nothing is built, and no lesson-generation calls were made.

**Detail:** `fractions.md` (fractions) and `areas/*.md` (the other eleven areas), in this folder.

## 1. How much exists today
| Band | Teaching needs | A card fully shows it | Partly | Missing |
|---|---|---|---|---|
| K–2 | 63 | 0 | 13 | 50 |
| 3–5 (incl. fractions) | 96 | 0 | 38 | 58 |
| 6–8 | 132 | 0 | 52 | 80 |
| High school | 158 | 0 | 55 | 103 |
| **All** | **449** | **0** | **158** | **291** |

- **"Partly"** means an existing drawing card draws something the child should see, but the child can't do the step. Usually the card shows the finished picture, and often it prints the answer too.
- **Text on the board alone counts as missing.**
- **No need is fully served today.** Every idea first listed as "already served by a card" was re-tested. None passed both tests (the child does the step; the child types an answer the screen hasn't shown), so each became a row.

## 2. Shared pieces: what most components need
These are building blocks, not components. Building them first unlocks many components.

| Shared piece | Needs | Today |
|---|---|---|
| **The card can hold back a value until the child types it** (a count, a result, a measure; the card confirms afterwards) | Every need | A new option for each card. Several cards print the answer today (section 4) |
| **Tap or drag**: pour, mark, count, move pieces, points or handles | About 277 can only be done properly with one: 104 have nothing else, and in 173 a slider could stand in but is marked weak | New |
| **A slider bound to something new** (a count, a cut, copies, a scale) | Named in about 250 | The slider exists; each binding is new work in its card |
| **Place a point on a figure** | Named in about 60 | Exists on geometry cards; the cards it would go on are new |
| **A typed answer in a required form** ("2 3/4", "6√2", "10π") **or within a tolerance** (estimates, measurements) | About 30 | New: today a typed answer is compared by value only |
| **An expression or equation answer; a list in any order** | About 20 | New |
| **Random draws, checked against the child's own results** | About 10 | New |

**Picture pieces that recur** (approximate counts):
- a coordinate grid where the child places points, lines and shapes (about 50 needs, grades 6–12);
- a tape or bar that is cut, copied and labelled (about 25);
- data plots the child builds: picture and bar graphs, line plots, dot plots, histograms, box plots, scatter plots (about 25, every band);
- measuring tools that don't print their reading: ruler, clock, scale, beaker, protractor (about 20);
- counters and groups (about 20, K–5);
- angle pieces (about 15);
- base-ten blocks and place-value disks with trading (about 12);
- algebra tiles (about 10);
- a balance (about 8);
- a compass and straightedge (7).

## 3. Provisional build order
This order is provisional. It ranks the plan's existing picture kinds by **how many of the question set's open questions need each one** (the plan's coverage measure, counts only), highest first. The needs that fall under each picture kind are listed in this map. Within a kind, needs follow the order a child meets them.

| Rank | Picture kind (open questions) | Needs in this map |
|---|---|---|
| 1 | Fraction models (10) | 42 (the fraction map's 27, plus fraction pictures in other areas) |
| 2 | Counters and ten frames (9) | 30 (mostly K–2) |
| 3 | Data charts (8) | 36 (every band) |
| 4 | Polygon figures (7) | 27 (grades 3–HS) |
| 5 | Place value (6) | 15 (K–5) |
| 5 | Probability (6) | 17 (grades 7–HS) |
| 7 | Tape diagrams and ratio tables (5) | 26 (grades 3–8) |
| 8 | 3D solids, extended (4) | 24 |
| 8 | Coordinate plane, extended (4) | 41 |
| 10 | Measuring tools (3) | 14 (K–5) |
| 11 | Seven kinds with 2 each: number-line extensions, symmetry and transformations, the unit-square array, rearrangements, clocks and money, written methods, angles | 1–14 each |
| 18 | Four kinds with 1 each: a balance, constructions, calculus pictures, circle-and-arc extensions | 5–15 each |
| 22 | Two kinds with no open question yet: function-plot extensions, illustrations | 14 and 2 |
| — | **61 needs that no existing picture kind covers** (algebra tiles, exponent ladders, mapping diagrams…) | Ranked only after the next step |

**The next step after you review this list:** freeze it. Then a fresh agent re-tags the coverage measure against it, returning question IDs and tags only, so the questions never shape the list. The plan's ranking then follows that measure again, as the plan says.

**Within rank 1, the four fraction components are already sketched and reviewed:** how many fit, mixed numbers, joining and taking away, and a fraction of a length on a tape.

## 4. Existing cards that don't fit their needs
These are component fixes, not rules.
- **`solid_3d` shows any measure the lesson asks it to show,** volume or surface area. That is the answer the child should find.
- **`number_line_solution` draws a continuous ray for whole-number stories.** "$50 a week plus $3 a sale, at least $100" draws 17.5 sales.
- **`number_line_rounding` draws the jump to the rounded result itself.**
- **`rectangle_unit_square_array` stops at 8 × 8.**
- **`function_plot` lets the child only slide a parameter.** The child can't place points or draw a line, and the program places its marks.
- **`circle_polygon_bounds` computes the ratio of perimeter to diameter as it changes.** Whether it prints it can't be confirmed from the source.
- **There is no vertical number line,** which the standards name for temperatures and elevations.
- **The rearrangement cards give the child only a progress slider.**

## 5. Outside the standards
Calculus topics (limits, derivatives, area under a curve) have no Common Core code. They are listed in `areas/hs-functions.md` as pictures only.

## How the map was checked
- **A Fable review read a sample of every area rules-first:** is the action the idea, can the check be passed without doing it, and is any need folded?
- **Its findings were applied.** It found:
  - the K–2 early-number map was a sketch, now rebuilt in full from the standards;
  - ideas waved through as "served", now re-tested;
  - a wrong "fully" count;
  - fraction-map gaps (fractions and decimals on a number line, multiplication as scaling), now added;
  - double counting of percent, now removed;
  - folded rows, now split;
  - slider-only actions in high-school geometry, now redesigned or marked weak.
