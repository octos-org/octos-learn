# Instrument plan: interactive components across all subjects

**Written 2026-11-30 for the product owner and for any agent who takes this work over.** It needs nothing but the three repositories and this file. An agent on another machine can start from here.

**Status of each part.**
- **Approved by the owner on 2026-11-30:** the direction (section 3), the order of the math work (section 6) and the holds (section 3.3).
- **Proposed, not yet approved:** everything collected in section 11. Each is marked "proposed" where it appears.
- **Precedence:** where this plan and an older document disagree, this plan wins. Section 10 lists each conflict.

## 0. How to read this

| If you want | Read |
|---|---|
| What we are doing and why | Sections 2 and 3 |
| What to do first | Section 6. Phase 1, step 1.1 is done: the owner approved the figure scope note on 2026-11-30 ([instrument-plan/figure-scope.md](instrument-plan/figure-scope.md), #275). Steps 1.2 to 1.5 are done and merged (2026-12-03); the state and what comes next are at the end of step 1.6, under "Runs 4 to 6 and the merge of 2026-12-03". The owner approved the switch-on on 2026-12-03 and it is merged and installed (OLL #138, Learn #286, Coach #241; Coach 0.31.0). Phase 2, step 2.1 is done: the owner approved the data charts note on 2026-12-03 ([instrument-plan/data-charts-scope.md](instrument-plan/data-charts-scope.md), #285); the OLL work and its test page come next. Step 1.7, the first topic coverage count, is done ([instrument-plan/topic-coverage/SUMMARY.md](instrument-plan/topic-coverage/SUMMARY.md)) |
| What you must not do | Section 8 |
| What needs the owner | Section 11, and every "owner" mark in section 6 |
| What you cannot do away from the owner's machine | Section 9 |
| How coverage is measured | Section 5.1 |

## 1. The product and the words used

**Octos Learn** is an AI whiteboard for learning. A learner asks a question by handwriting, voice or photo. An AI teacher answers with a lesson on the board: narration, board writing and interactive pictures the learner can move.

**The repositories.** Keep them side by side in one folder.

| Name used here | GitHub | Role |
|---|---|---|
| **Learn** | `octos-org/octos-learn` | The app, the lesson player's host, Studio, and the plan documents (this file) |
| **Coach** | `alan0x/learning-coach` | Generates a lesson with the model, then validates and compiles it |
| **OLL** | `alan0x/octos-lesson-language` | The lesson language, its validator, the player, and the subject plugins |

These are the Git remotes in use on 2026-11-30. Learn's root `README.md` names `octos-org` for Coach and OLL; use whichever your access resolves.

**Words.**
- **Owner:** the product owner, who decides direction, judges lesson quality and approves paid runs.
- **Lesson pipeline:** question → outline → the model writes the whole lesson timeline, narration and board actions together → Coach validates and compiles it to OLL → the player plays it. The lesson is fixed when it is generated.
- **Component:** an interactive picture a lesson can use. In Coach's code each one is a **recipe**.
- **Recipe:** a small named builder. It takes what the model writes (a formula, numbers, labels) and produces lesson content. Every component is a recipe, old or new.
- **Drawing kind:** what OLL's player can draw. There are 11 general kinds (`text`, `math`, `shape`, `diagram`, `geometry`, `plot`, `scene3d`, `image`, `table`, `note`, `ink`) and 8 kinds added for single cards (the number line, the fraction card, the trading mat, the place-value chart and four place-value cards). A new kind is called a "runtime extension" in older documents.
- **Subject plugin:** the package that holds one subject's recipes. OLL has `plugin-math`, `plugin-physics`, `plugin-chemistry`, `plugin-biology`, `plugin-earth-space` and `plugin-shared`. Coach has the matching generation layer in `src/plugins/`.
- **Trial:** a recipe that exists but is off by default. Coach offers it only when it is named in the environment variable `LEARNING_COACH_TRIAL_RECIPES`.
- **Jev:** a small, fast model that Learn asks before every lesson request. It scores every component for the question. Coach offers the lesson model the top 3. Without Jev scores a lesson is plain board writing with no component.
- **Component line:** the one line per component that Jev reads. The lines live in OLL (`*_COMPONENT_LINES` in each plugin, joined in `packages/plugin-subjects/src/index.ts`).
- **Studio:** the part of Learn where a learner records their own lesson. A **Studio tool** is an entry in Studio's Insert panel that places a component by hand, using the same builder as Coach.
- **CoursePack:** a curated, hand-made lesson pack.
- **Instrument** and **need-card:** the two kinds of component. Section 4 defines them.
- **Picture kind:** a tag in the needs map that groups needs by the picture they call for, such as `data_charts`. It is not a drawing kind: a picture kind says what a lesson needs, and a drawing kind says what the player can draw.
- **Lesson number** (or lesson variable): a number the lesson declares, which the model animates and the learner may slide. A **binding** ties a part of a picture to a lesson number, so the picture follows it.
- **Revise:** the lesson action that replaces a card's content with new content.
- **The three lesson paths:** AI lessons (Coach), learner-recorded lessons (Studio) and CoursePacks. All three end as OLL.
- **The question set:** 160 fixed K–12 math questions in Coach, used only to measure. A quarter are **held out** and must never be read; the rest are **open**. **M1** is the hand count of how many questions a component can draw.
- **Judge:** a script that checks a generated lesson against a test case's expected facts.
- **Inert change:** a change that does nothing until the other repository's matching change is installed.

## 2. What happened, and why the direction changed

**Before 2026-11-10: fast and broad.** The function plot, the unit circle, the circle polygons, the circle and arc and others were each added in one to five commits. They are recipes on drawing kinds OLL already had. The function plot takes a formula, so one component covers every function lesson.

**2026-11-12: the turn.** The owner paused expansion into other subjects, because new math components were progressing slowly, and made math the whole of the next phase ([MATH_EXPRESSIVENESS_PLAN.md](MATH_EXPRESSIVENESS_PLAN.md)). The work became: measure misleading lessons on a fixed question set and close the gaps.

**2026-11-21: one component per teaching need.** A map of 449 K–12 teaching needs was written from the Common Core standards. The rule became one component for each need, with the child doing the step and typing an answer the screen has not shown.

**2026-11-10 to 2026-11-30: the cost.**
- About 320 pull requests merged across the three repositories. Before that, OLL and Coach merged 1 to 7 a week.
- The result was 6 of 449 needs done.
- The trading mat alone took 31 pull requests: 1 for the card, 11 for status documents, 8 for new abilities, 6 for Chinese, 3 for measurement.
- The fraction card failed three paid probes and is still off.
- The top-ranked need is the main picture for 4 of 119 open test questions; most needs serve 1.

**Why each new card covered so little.** A need-card builds in one teaching procedure: the question kind, the demonstration steps, the practice and the gesture. An early component shows one mathematical object and takes open content from the model. The request cost is about the same: the function plot adds about 1.6 KB to a request, and the times-ten card about 1.4 KB.

**Why each new card cost so much.**
1. Each needed its own new drawing kind in OLL, where the early components used a kind that existed.
2. Each went through an acceptance bar the early components never met: a decision record, about 21 test cases in two languages, a judge, a sketch, paid runs, review rounds and a rollout across three repositories.
3. Cards were built while the rules were still changing, so several were built twice.

**2026-11-30: the owner's conclusion.** In the owner's words: "we should build out the instrument lane across all subjects first, and only then move on to the need-card lane for a specific subject, instead of jumping straight into the need-card lane for math like we are now."

## 3. The direction (owner, 2026-11-30)

### 3.1 Approved
1. **There are two lanes:** instruments and need-cards (section 4).
2. **Instruments come first, across all subjects.** Need-cards for a subject come only after that subject's instruments are on.
3. **Order:** first what math's instrument lane still lacks, then the instruments for the other subjects.
4. **The math order:**
   1. the figure instrument, because it is the only large row that needs no new drawing kind in OLL;
   2. data charts, built as a shared cross-subject instrument, because it is math's next open row and also the first instrument the science subjects need;
   3. function plot and number line extensions, worked in alongside as smaller items;
   4. counters and the tape, only if the owner reopens them.

### 3.2 What stays as it is
- **24 components are on by default,** as of Coach 0.30.0 (main `3b644d7`), Learn main `a11e05a0` and OLL main `6c04cce`. The list is the recipe registry in Coach `src/plugins/` (`math.ts`, `physics.ts`, `shared.ts`). With the two trials below that makes the 26 component lines Jev reads.
- **The 6 needs counted as done** are the trading mat (K2N-23), the place-value chart (35P-05), the column card (35P-07), making ten (K2N-19), times ten (35P-04) and comparing by place (35P-06).
- **Trials, built but off:** `fraction_model` and `constant_speed_motion`. **Retired:** `cube_with_section`.
- The lesson pipeline, Jev's component picking and every rule in section 8.

### 3.3 On hold (owner)
- **Counters** (OLL decision 0022, on hold since 2026-11-19).
- **The fraction card** (a trial; on hold since 2026-11-29).
- **The "what makes ten" question kind** for the making-ten card (2026-11-29).
- **The tape diagram.** It was decided as its own card on 2026-11-19 and not built. It is item 4 of the math order (phase 5 in section 6), and waits for the owner.
- **The single general fallback component** (2026-11-30). On 2026-11-23 the owner asked for one component for when nothing else fits. It was designed on paper under the name "sketch card" and never built. Separate instruments go ahead in its place.
- **No new math need-card starts.**

## 4. The two lanes

| | Instrument | Need-card |
|---|---|---|
| **Shows** | One object or family: a function, a figure, a vector, a circuit, a data set, a labelled picture | One teaching procedure for one need: trading ten ones, making ten |
| **Main input** | Open content the model writes as typed values: a formula, a list of points, data rows, labelled parts | A named question object from a short fixed list of kinds |
| **Teaching** | The model writes it around the instrument, as it does for the function plot | The card carries the demonstration steps and an optional practice |
| **Covers** | Many needs across grades | One need |
| **Examples** | Function plot, number line, circle figures, 3D solids, process diagram | Column card, making ten, times ten, comparing by place |

**Not an instrument:** one card with modes that switch between teaching procedures. The fraction card was built that way (five views) and the owner rejected it.

**Which lane? Ask in this order.**
1. Does a component that is already on show this? Then build nothing; improve its Jev line or its description.
2. Can an instrument show it, new or existing? Then it goes in the instrument lane.
3. Only if an instrument is on, and the owner has seen lessons where it teaches this need badly, does the need enter the need-card lane.

**The process for each lane** is in [instrument-plan/COMPONENT_PROCESS_DRAFT.md](instrument-plan/COMPONENT_PROCESS_DRAFT.md). It is a draft: the lanes are approved, and the steps inside each lane are proposed (section 11, decisions 2 and 3).

## 5. Where math stands

The full survey is [instrument-plan/MATH_INSTRUMENT_GAPS.md](instrument-plan/MATH_INSTRUMENT_GAPS.md). In short:

**The test.** The needs map says no need is fully served, by the need-card test. The instrument test asks only whether the teacher can show the object and change it. By that test, on 2026-11-18, the components then on drew 39 of the 119 open questions fully and 18 partly; 19 needed a component extended and 43 needed a new one.

**Missing instruments.** "Open questions" are upper bounds, because one question can carry more than one tag.

| Instrument | Needs in the map | Open questions | Cost | State |
|---|---|---|---|---|
| Figure: points, segments, polygons, angles, circles | 102 | up to 17 | Recipe on `geometry`, plus small additions to that kind | **Phase 1** |
| Fraction model | 42 | 10 | Kind exists | The existing card is on hold; no instrument is proposed |
| Data charts | 35 | 8 | New kind (not yet checked) | **Phase 2** |
| Counters and groups | 30 | 9 | New kind (not yet checked) | On hold |
| Tape, ratio table, double number line | 26 | 5 | New kind (not yet checked) | On hold |
| Probability: spinner, outcome grid, tree | 17 | 6 | Mixed (not yet checked) | Later |
| Measuring tools | 14 | 3 | New kind (not yet checked) | Later, with physics |
| Balance; clock and coins; algebra tiles; number charts | 4 to 9 each | 0 to 2 each | Not yet checked | Later |

The counts come from reading each row's picture-kind tag by its first word. They can differ by one or two from the map's own `SUMMARY.md` (for example 35 against 36 for data charts).

**Instruments on today that need extending:** the function plot (30 tagged needs), the number line (14), 3D solids (24), the unit-square array (13) and the rearrangements (8). **Phase 3** covers the first two.

**About fifteen instruments** would cover math, against 449 need-cards. A test on 2026-11-21 showed that a small set of shared building blocks does not build everything, because objects are local to a topic. So expect about fifteen, not three.

**The figure row was tested on paper** ([instrument-plan/figure-paper-test-1/result.md](instrument-plan/figure-paper-test-1/result.md)). A fresh agent wrote the geometry content for 15 of the 102 needs, chosen by rule. The existing kind draws 12 of the 15 without any change to the kind: 6 as it stands, and 6 after the recipe computes something first. One needs a part of its own (a protractor), and 2 belong to the function plot. The test also listed what the kind lacks (phase 1, step 1.1).

### 5.1 How coverage is measured (owner, 2026-12-01)

**Approved:** coverage is counted by topic, against an outside list of what children learn. The first count comes once the figure instrument is on (phase 1, step 1.7).

- **The list.** The math topics of the Marble Skill Taxonomy ([`withmarbleapp/os-taxonomy`](https://github.com/withmarbleapp/os-taxonomy)), pinned at commit `d0e68328407b5c60a45f1e40bc0ef3a4e601284e` (2026-11-30): 514 math topics, ages 3 to 15, in 12 domains.
  - Learn's star map already uses an older pin of the same taxonomy (`c7ed5497`, 567 math topics before upstream merged some; `services/learning-history/taxonomy/`).
  - The newer pin is used because it has a teaching note for 511 of the 514 math topics.
- **What is tagged, for each topic.** The agent reads the topic's name, description and evidence, and the key pictures its teaching note lists (`pedagogy.keyRepresentations` in `data/teaching-research.json`). The question: can the components that are on show the topic's key picture?
  - The tag is one of: fully, partly, not, or no picture needed.
  - For partly and not, the tag also names the instrument that would: an extension of one that is on, or a row of the [gap survey](instrument-plan/MATH_INSTRUMENT_GAPS.md).
  - An agent tags; it is free.
- **The number.** Topics fully shown, out of 514, by age band and by domain.
  - The band comes from the topic's start age: K–2 up to age 7 (193 topics), 3–5 ages 8 to 10 (225), 6–8 ages 11 to 13 (96).
- **A check.** A second agent tags 50 topics drawn at random, and the agreement is reported with the number.
- **When.** After an instrument is switched on, the topics its picture kinds touch are tagged again and the gain is reported. The first count tags every topic twice: with the components that were on before the figure, and with the figure.
- **Nothing is held out.** Building toward these topics is the goal, so there is nothing to keep unseen.
- **High school is not covered.** No topic starts after age 13, and the taxonomy's Common Core links stop at grade 8. Grades 9 to 12 have no coverage number until a source for them is chosen.
- **The question set's count (M1) is no longer the coverage measure.** Its last number, 35 of 145 questions fully drawn (2026-11-18), is reported once beside the first topic count. The question set keeps its other uses (section 10).
- **Licence.** All three repositories are public.
  - The tag file is a database derived from the taxonomy, so it is published under ODbL 1.0 with Marble's attribution.
  - Text copied from the taxonomy stays under CC BY-SA 4.0. Copy topic IDs and tags, and quote teaching-note text only where a tag needs it.
  - The files go in `docs/instrument-plan/topic-coverage/` with a `NOTICE.txt` like the star map's (`services/learning-history/taxonomy/NOTICE.txt`).

## 6. The work, in order

**How the phases run.**
- **The math order of section 3.1 is the priority.** If there is one agent, do phase 1, then 2, then 3. If there are several, phases 1 to 4 are independent tracks and may run at the same time, one agent per track (owner, 2026-11-27).
- **The lead** is the agent the owner is talking to. The lead integrates across repositories and batches the owner's reviews. A track agent reports to the lead, or to the owner through its pull request if there is no lead.
- **Where a note for the owner goes:** a docs pull request to Learn that adds one file under `docs/instrument-plan/` (for example `figure-scope.md`), labelled "No review needed", with "for the owner's review" in its description. Do not merge it; the owner's approval is the merge or a comment.
- Every phase opens with a free step that ends at an owner review. Do not build before that review.
- Every exit test below is written before the work. Do not change it after a run.
- **Stop rule for every phase:** if an exit test fails, stop and report the result to the owner. Do not redesign without the owner.
- Each component follows the instrument lane of the process draft and the technical steps of section 7.

### Phase 0. Land this plan
- **Step 0.1:** the owner reads this plan and merges its pull request, or asks for changes.
- **Step 0.2:** after the merge, update [MATH_WORK_STACK.md](MATH_WORK_STACK.md) so its top layer says the work is now this plan. One docs pull request.

### Phase 1. The figure instrument
**What it is.** One instrument that draws a figure from an open list of points, segments, polygons, circles and arcs, on a grid or plain. It covers six picture kinds of the needs map: coordinate plane (41 needs), polygon figure (27), angles (11), symmetry and moves (9), constructions (9), and circle and arc (5). The rows are in [instrument-plan/math-needs-map/areas/](instrument-plan/math-needs-map/areas/). In each area file the last column, "Candidate", begins with the tag: `coordinate_plane_ext`, `geometry_polygon_figure`, `geometry_angles`, `geometry_symmetry_transformations`, `geometry_constructions` or `circle_and_arc_ext`. Match on the tag as a prefix, because some cells add a note after it.

**What exists.** OLL's `geometry` kind (`geometryContent` in `schema/authoring/v0.1.schema.json`; drawn by `drawGeometry` in `packages/web-runtime/src/board-view.ts`) draws points, polygons by their corners, regular polygons, circles, segments, arcs and axes, with values bound to lesson variables. Coach has seven geometry recipes, and each draws one fixed figure. No recipe offers the kind openly.

**Step 1.1 (free): a one-page scope note for the owner.** **Done:** [instrument-plan/figure-scope.md](instrument-plan/figure-scope.md), approved by the owner on 2026-11-30 (#275). Where the list below and the note differ, the note wins. The step asked for a note that states:
- **What the model writes:** the points and what joins them, and which lengths and angles to show. Angles are written in degrees.
- **What the learner moves.**
- **Which additions to the kind are in the first version.** The paper test found these, ordered by how many of its 15 needs asked for each:
  1. turning off the grid, the tick numbers and the axis lines (8); without it a numbered grid can give away the side a lesson asks for;
  2. dragging a point freely, on the grid or along a line (7); today a point can only be turned about a centre;
  3. showing or hiding a part by a lesson number (6);
  4. an angle mark with its degrees, and a right-angle mark (5);
  5. an arrowhead on a ray or line (5);
  6. a number label that follows any expression (4);
  7. a tick step the lesson sets (3).

  **Decided (owner, 2026-11-30, in the scope note):** additions 1, 3 and 4, a live segment length (a narrow form of addition 6), and segments the player extends into rays and lines. Free drag (addition 2), arrowheads (5), labels that follow any formula (6) and a tick step (7) come later. Section 11, decision 6 has the summary.
- **Two traps to close:**
  - Arcs are written in radians with no check, so a model writing 62 for 62° gets a wrong arc. The recipe takes degrees and converts; the kind itself does not change, so published lessons keep playing.
  - Revising a geometry card drops its slider bindings. The note says whether the first version fixes this in the kind or builds each figure once and never revises it.
- **What is out:** curves and unlike axis scales (the function plot draws them) and the protractor (measuring tools).
- **About 8 example questions in total** across the six picture kinds, some in English and some in Chinese. Write them fresh from the standards and check them with Coach `scripts/case-overlap.mjs` (section 8.4).

The step ends when the owner approves the note.

**Step 1.2: OLL.** In progress as OLL #137 (2026-11-30). The approved additions to the `geometry` kind, each with a browser check; a decision record for them (the next number is 0030), because an addition to a kind changes what lessons can say and must stay playable; the recipe builder in `packages/plugin-math`; and a test page that shows the instrument with every example question's figure. A recipe that adds nothing to a kind needs no decision record.

**Step 1.3: the owner looks at the test page.** This is before any Coach work. **Done 2026-12-01:** the owner saw the test page and asked for the build to go on.

**Step 1.4: Coach and Jev.** A trial recipe that is off by default; the component line for Jev in OLL; the size check and the byte-identity check of section 7; and the Jev before-and-after check of section 7, step 3, before Learn takes the OLL version that has the line.
- **Status (2026-12-01).** The trial recipe is Coach #226, merged after one review round: off by default; the figure adds 3,553 B to a first request. The Jev line is OLL #138, reviewed.
  - The check ran with 204 Jev calls and the owner accepted it.
  - Every needed component was offered as before (80 of 86), and two cases lost a 0.01 second component.
  - The figure ranked first for all 8 example questions.
  - #138 merges at step 1.6 (see section 7, step 3).

**Step 1.5 (paid, on the owner's machine): one run** of the example questions with Jev picking, then the objective checks. Record the generation time of each lesson.
- **Run 1 (2026-12-01): exit test missed on one line.** It used 18 model calls and 8 Jev calls.
  - 7 of 8 questions produced a lesson. The construction question (FIG-07) was lost to a Coach defect: a step number that only shows parts counted as "no effect". The fix is Coach #227.
  - The other lines passed: all 7 lessons played to the end in Learn's player with no errors, Jev offered the figure first for all 8, and the figure was used in 7 of 8 lessons.
  - Lessons took 11 to 17 s each.
  - By the stop rule this is reported to the owner. The record is in the handoff folder, `runs/figure-instrument/paid-run-1/RESULT.md`.
  - **FIG-07 rerun (owner's go-ahead), after #227 merged:** 2 model calls, 1 Jev call, 17.0 s. The lesson uses the figure and a process diagram, plays to the end with no errors, and its exercise succeeds.
  - With the rerun, 8 of 8 questions have a clean figure lesson. Next is step 1.6: the owner reviews the 8 lessons.

**Step 1.6: the owner reviews** about 8 lessons. Approval puts the instrument on by default, by the adoption steps of section 7. Learn takes the figure's Jev line (OLL #138) at this step, together with the switch-on.
- **Review of run 1 (2026-12-01): not approved.** The lessons used the figure but did not teach with it. Causes and the owner's decisions are in [the scope note, amendment 1](instrument-plan/figure-scope.md#amendment-1-owner-2026-12-01-after-the-review-of-paid-run-1).
- **To do, in order:**
  1. Find out why FIG-06's rotation was not seen moving (the player, or the review page).
  2. OLL: a geometry revision keeps the card's bindings, and parts can be added (amendment 1, item 1).
  3. OLL: an arc through given points, and computed crossing points (item 2); a label that follows a point (item 3); a decision record amending 0030.
  4. Coach: a later section adds parts to the figure (item 1); the figure's numbers named in the section's request, and an unused planned number recorded (item 4); arcs through points and crossing points in the schema (item 2), within the size budget.
  5. Learn and Coach pins, then a new paid run on the 8 questions (owner's go-ahead), then a new review set.
- **Status of the to-do (2026-12-02):**
  - **Item 1, done.** FIG-06's rotation was hidden by the lesson itself: the model put "appears from 90" on the turned triangle. The card text now keeps `appears` to construction steps.
  - **Items 2 and 3, done.** OLL #139 is merged (player 0.22.0, math plugin 0.14.0): revisions keep their bindings and frame; crossings, arcs through points and coordinates that follow a point are computed by OLL.
  - **Item 4 is Coach #228:** `figure_additions` in later sections, crossings and arcs in the schema, the slider rule, and a record of an unused planned slider.
  - **Item 5:** Learn #279 pins the merged OLL; after #228, the paid run waits for the owner.
- **Paid run 2 (2026-12-02, owner's go-ahead):** 20 model calls and 8 Jev calls.
  - Every objective line passes: 8 of 8 lessons, all using the figure, playing clean, every learner task succeeding.
  - 7 of 8 lessons have sliders (run 1: 3), and 5 add to the figure in later sections.
  - Found for the owner's review: FIG-05's angles contradict each other (∠1 = 50°, ∠2 = ∠3 = 70°), because a crossing that moves with the slider is not in this version.
  - The record is in the handoff folder, `runs/figure-instrument/paid-run-2/RESULT.md`.
- **Fixes after run 2 (owner, 2026-12-02):**
  - Coach #229, two small fixes:
    - a part's `appears` can only name one of the section's lesson numbers (FIG-01 wrote "1" for n1);
    - a point whose coordinates are shown keeps its label's words without written coordinates (FIG-06 "A(1,1)(1, 1)"; FIG-01's moving "School (2, 5)" kept its first position).
  - Dropped: letting formulas use a slider's own symbol. FIG-08's refusal was an arc's ends written as point names, not a symbol.
  - Decision 0030 amendment 2 (the owner asked for both on 2026-12-02):
    - **Crossings and arcs that move with a slider (FIG-05, FIG-08).** The player computes a crossing of two lines or two circles, and an arc through points, from the figure as it stands. Where they have no place (lines turned parallel, circles apart) they are hidden with their parts.
      - The builder writes a construction only when a lesson number moves what it reads, so fixed constructions and existing lessons are unchanged.
      - Feature `geometry:constructions`: player 0.23.0, math plugin 0.15.0.
      - OLL #140 and Coach #230 (card text; stacked on #229).
    - **FIG-07's formula card.** The card cut a long formula at every implication arrow, even inside `\begin{aligned}…\end{aligned}`. It now cuts only at top-level arrows (OLL #140).
  - Order: OLL #140 (the owner merges), then Learn's pin, then Coach #229 and #230 re-pinned. Paid run 3 on the 8 questions needs the owner's go-ahead.
  - **Merged 2026-12-02** after a third-party Codex review and a confirmation review. The owner authorized Claude to merge:
    - OLL #140 → 279126f;
    - Learn #280 (pin, player 0.23.0);
    - Coach #229 and #230.
- **Paid run 3 (2026-12-02, owner's go-ahead):** 17 model calls and 8 Jev calls.
  - Every objective line passes: 8 of 8 lessons, all using the figure, playing clean, no refusals.
  - Fixed since run 2: FIG-06's labels; FIG-05's angles now agree, because its crossings are computed.
  - Sliders in only 4 of 8 lessons: FIG-01 and FIG-05 wrote starting values instead of n1.
  - Amendment 2 was not exercised: no lesson moved a crossing or an arc.
  - FIG-08's slider disagrees with its figure, and FIG-03's ladder changes length. The owner keeps both as known issues.
  - The record is in the handoff folder, `runs/figure-instrument/paid-run-3/RESULT.md`.
- **After run 3 (owner, 2026-12-02):**
  - Measures written into labels are dropped where the player shows the measure (Coach #231; the owner merges).
  - Lost sliders: a program fallback or a clear request, no refusal.
  - The owner's principle: the model does meaning, code does everything deterministic. That leads to [amendment 3](instrument-plan/figure-scope.md#amendment-3-proposal-2026-12-02-after-paid-run-3-a-slider-says-what-it-controls-and-the-program-does-the-rest), a draft for the owner's review.
- **Amendment 3 review (owner, 2026-12-02).**
  - Decision 2 is accepted: formulas stay as the fallback for what the kinds do not cover.
  - Decisions 1 and 3 wait for a discussion of how they affect the other interactive components. The analysis is in the scope note. The recommendation for decision 1 changed to (b), the declarations in the figure itself.
  - Coach #231 had its code-review round (fixes in 933aa6c) and a Codex round (fixes in a0a3d25).
  - The leaked label example is replaced in Coach #232, which the owner merges.
  - **Decided (owner, 2026-12-02):** decision 1 is (b), the declarations in the figure itself; decision 3 is (B), in two steps. Both as recommended.
  - **To do:**
    1. **Step A, Coach only: built as Coach #233** (stacked on #231 and #232): `lesson_numbers` in the figure for coordinates, distance, direction, move amounts and steps; the card text; the size measured; free replays of runs 1 to 3. Two review rounds: /code-review (6 findings, all fixed) and Codex `gpt-6.2-sol` (3 findings on #233 and 4 on #231; all fixed but one, a two-digit angle name, declined).
    2. **Order changed (owner, 2026-12-02):** the owner asked for #231, #232 and #233 to be merged once the Codex round is clean, then step B, then paid run 4. Step B is reviewed with /code-review and then Codex before the run.
    3. **Step B:** OLL (decision 0030 amendment 3: line–circle crossing, an angle whose arm ends on a circle or line, "keeps its length", "lies on"; browser check), then the Learn pin, then Coach.
    4. Paid run 4 on the same 8 questions (owner's go-ahead, 2026-12-02), then the render check and a review page. It checks step A and step B together.
- **Runs 4 to 6 and the merge of 2026-12-03.** The records are in the handoff folder, `runs/figure-instrument/` (`paid-run-4/`, `paid-run-5/RESULT.md`, `paid-run-6/RESULT.md`, `implementations/`, `name-off-axes/`).
  - **Paid runs 4 and 5 (2026-12-02).** After them the owner closed FIG-01 ("users can expand the x/y-axis range by clicking Explore"). FIG-02 (a point's mirror image) and FIG-03 (the ladder) still had no slider that kept the picture right: asked to write such a picture's rules itself, the model left them out.
  - **A third track (owner, 2026-12-03): named components with inputs, built on the geometry drawing component.** The model picks one and passes its inputs by name; the picture and its rules are written once, by us. Two are built, as trials that are off by default:
    - `right_triangle_leg`: a right triangle with a hypotenuse of fixed length; one leg is the slider, the other follows, and the asked leg shows "?";
    - `point_mirror_in_axis`: a point on the coordinate plane and its mirror image in the x axis or the y axis.
    - The standing rules of this track are not written yet.
  - **Paid run 6 (2026-12-03, owner's go-ahead): 16 model calls and 8 Jev calls.** In 8 of 8 lessons the component was picked, its numbers planned and listed, and the picture right at every slider stop played. The ladder is solved in 3 of 3 lessons, the mirror image in 2 of 3. **The owner reviewed the set on 2026-12-03 and found no issues.**
  - **Label places (OLL #144 to #146):** labels keep clear of one another and of circle and arc outlines, and a point's name keeps off the axes and right-angle marks. These reach every picture the geometry drawing component draws.
  - **Built after that review:** a later triangle on a slider that is already set keeps the slider's range, or is drawn still when it cannot or when its leg would go under a tenth of its hypotenuse (Coach #239 and #240; the owner chose both rules on 2026-12-03).
  - **Merged 2026-12-03, on the owner's instruction to Claude, in the order OLL, Learn, Coach:**
    - OLL #141 to #146 → `b78078e` (player 0.24.0);
    - Learn #281 (the pin to `b78078e`) and #274 (this plan);
    - Coach #234 to #240 → `417d0ac`. Coach's own OLL pin stays `b8fd99a`, which is now part of OLL `main`; every replay ran on that combination.
  - **What reaches learners now (corrected 2026-12-03): not confirmed.** The earlier line here said the label changes reach learners through Learn's pin; that was not checked. What was observed: Learn's deploy workflow last ran in October, and the public site is deployed by hand (`scripts/deploy-public-web.sh`), which was not seen to run after the merge; the owner's Learn checkout is at `a11e05a0` (2026-11-30); the installed Coach is 0.30.0, from before the batch. The geometry drawing component and the two named components were trials, off by default, when this was written. OLL #138 (the Jev line) stays open until the switch-on, as step 1.6 says.
  - **Parked by the owner (2026-12-03), not closed; nothing is being built for them:**
    1. a "drag it to 9" task lands on 8.99 (the shared slider-stop and target rules);
    2. FIG-02c holds a second picture, from the geometry drawing component, that is wrong when dragged;
    3. the part that draws a triangle the program then draws still can speak as if it moves;
    4. a rarer case a reviewer named and nobody reproduced: the lesson's final form removes an earlier picture the part-by-part form kept, so a triangle told as still can move.
  - **What comes next, by this plan:** step 1.6's switch-on needs the owner's approval in so many words (the review of run 6 was "no issues"; the adoption steps of section 7 follow an approval); step 1.7, the first coverage count, is free; then phase 2, step 2.1.
  - **The switch-on (2026-12-03).** The owner approved it: "I approve enabling the geometry drawing component by default."
    - Only the geometry drawing component goes on. The two components built on it stay trials, because the approval names it alone. Ladder and mirror questions therefore get the drawing component's own lessons (paid runs 3 to 5), not the named components' (run 6).
    - **Coach #241** (version 0.31.0) moves it to the default list, last, where the paid runs offered it. Free checks: 156 recorded request lines of runs 1 to 5 and 171 of run 6 are byte-identical to `main` with the trial named; 18 first requests that do not offer it are identical to `main` with trials off; the tool entry, with no trial setting, picks it for a geometry question, where 0.30.0 ignores Jev's score for it. `npm test` 974 of 974. One code review, nothing blocking.
    - **A correction to "requests unchanged".** Against the installed 0.30.0, version 0.31.0 also carries the earlier batch: a first request that offers two or three components with required fields is 26 B longer (the owner's option A of 2026-12-02, Coach #236). A request that offers none is unchanged.
    - **OLL #138** (the Jev line) is up to date with `main` and green. Its before-and-after check of 204 Jev calls was accepted on 2026-12-01 and the line has not changed since, so that check is not owed again.
    - **Done 2026-12-03, on the owner's word** ("I already instructed you to merge the changes"): merged in the order OLL #138 (`cd0f6a7`), Learn #286 (the pin, `4d155c0`), Coach #241 (`f055968`, version 0.31.0), each on green checks. Coach 0.31.0 is installed in the owner's profile, with the 0.30.0 copy kept as a backup, and the owner's Learn checkout is at `4d155c0`. The owner's approval was the merge instruction; no second word was needed.
    - **Not run:** the paid smoke lesson of section 7 step 8 (it needs the owner's word and does not block). **Not done:** the public site deploy (`scripts/deploy-public-web.sh`).

**Step 1.7 (free): the first topic coverage count** (section 5.1). Every topic is tagged without and with the figure, a second agent checks 50, and the owner gets both numbers and the gain. The tagging may run alongside steps 1.4 to 1.6; the numbers are reported once the figure is on.
- **Done 2026-12-03** ([the summary](instrument-plan/topic-coverage/SUMMARY.md)). Topics fully shown: 6 of 514 before the geometry drawing component, 15 with it. Key pictures shown: 211 of 1,653 before, 354 with it. Topics with at least one key picture shown: 152 before, 219 with it. The second tagger gave the same tag to 47 of 50 topics.
- "Fully shown" asks for every one of a topic's key pictures (3.2 on average), which is why the first number is small. The counting rule was fixed before tagging and names the other two numbers as its companions.
- The pictures still missing point most often to counters and groups (177 key pictures), tape and ratio (139), data charts (139), more of the number lines (136) and the fraction model (102).

**Exit test.**
- Every example question produces a lesson.
- In every lesson that chose the figure, it renders in Learn's player and the lesson plays to the end.
- Jev offers the figure (in its top 3) for all 8 example questions.
- The lesson model uses the figure in at least 6 of the 8 lessons. Without this line the test could pass with the figure in no lesson at all, because the line above it checks only lessons that chose the figure.
- Any 3 components together, with every trial on, stay under 14,000 B of schema.
- With the trial off, default requests are byte-identical to before.
- The owner approves the review set.

**Repositories, in this order:** OLL; then Learn pins the new OLL; then Coach pins it and adds the recipe. The new drawing is inert until Coach uses it. The new Jev line is not: Learn asks Jev every line on every lesson, so the line changes Jev's scores for every lesson as soon as Learn pins it. The before-and-after check of section 7, step 3 comes before that pin.

### Phase 2. Data charts, in the shared plugin
**Why second.** It is math's next open row (35 needs in every grade band, 8 open questions). It is also the first instrument physics, chemistry, biology and Earth science need, so it is the bridge to the other subjects. The subject plan lists it as B6 in `plugin-shared`: bar, line, scatter and dot plots with values that can be revised.

**Step 2.1 (free): a survey and a design note for the owner.**
- **Done: the owner approved the note on 2026-12-03** ([instrument-plan/data-charts-scope.md](instrument-plan/data-charts-scope.md)). First version: bar chart (also as a picture graph), dot plot, scatter plot with a line, line graph. The scatter plot and the line graph use the plot kind as it is; the bar chart and the dot plot get a new drawing kind.
- List the math rows (the needs map's rows whose "Candidate" cell begins with `data_charts`, about 35) and the chart uses the science subjects need.
- Propose the chart types of the first version, what the model writes (data rows and a chart type) and what the learner moves.
- Check whether any existing kind can draw them. If not, this is a new general drawing kind and needs an OLL decision record.
- Write about 8 example questions, half from math and half from science.

The step ends when the owner approves the note. After that, steps 1.2 to 1.6 apply, with `plugin-shared` in place of `plugin-math`. The build is not specified further here, because the cost has not been checked.

**Exit test:** the same lines as phase 1, with data charts in place of the figure, on its own example questions.

**Repositories:** as in phase 1.

### Phase 3. Function plot and number line extensions
**Step 3.1 (free): a ranked list for the owner.**
- Function plot: the 30 rows tagged `function_plot_ext` and `function_plot_calculus_ext`, plus about 11 untagged rows that are plot or unit-circle pictures. Known gaps: shading under a curve, a tangent, crossing points, half-plane regions, a swept vertical line, and the learner placing a point.
- Number line: the 14 rows tagged `number_line_ext`, plus about 13 untagged rows that are number-line pictures. Known gaps: a vertical line, repeated jumps of one size, a mirror at zero.
- Rank the gaps by how many needs each serves, and propose the first three.

The step ends when the owner approves the list. Each extension is then a small item through steps 1.2 to 1.6, with the phase 1 exit test.

**Repositories:** OLL and Coach.

### Phase 4. Instruments for the other subjects
**Starting point.** [SUBJECT_EXPANSION_PLAN.md](SUBJECT_EXPANSION_PLAN.md) §7 lists them, and its §4 gives the plugin contract:
- **shared:** pictures with labels (B1); task kinds label, choice, order and match (B2); a free-layout diagram (B3); data charts (B6, phase 2 here); a timeline;
- **physics:** vectors and forces (B4); circuits (B7); measuring tools (B8);
- **chemistry:** chemical notation and particle models (B5);
- **biology, Earth and space:** the shared tools and their own pictures.

Today chemistry, biology and Earth and space have no component. Physics has the spring, and constant-speed motion as a trial.

**Step 4.1 (free): a survey for the owner,** like the math survey, for each subject: the objects its teaching needs, which existing kinds can draw them, and a proposed order. The subject plan's own next step was vectors with the pilot lesson "force and acceleration", and the free-layout diagram with the pilot lesson "water cycle".

The step ends when the owner confirms the list and the order (section 11, decision 1). Do not build before that.

### Phase 5. Not started
- **Counters and the tape:** only if the owner reopens them (section 3.3).
- **The need-card lane for any subject:** only after that subject's instruments are on, and only for a need where the owner has seen an instrument teach badly.

## 7. How a component reaches a lesson

These steps apply to every new component.

1. **OLL builder.** A recipe builder in the subject's plugin (`packages/plugin-<subject>/src/`), registered in that plugin's builder list. A new drawing kind also needs its schema, renderer, execution feature and a decision record in `decisions/`.
2. **Coach recipe, as a trial.** The recipe's card, guidance, schema fragment and compiler go in `src/plugins/` (math: `math.ts`, `math-compilers.ts`). Register it as a trial in `src/plugins/index.ts`, so it is offered only when named in `LEARNING_COACH_TRIAL_RECIPES`.
3. **Jev line.** One line in the plugin's `*_COMPONENT_LINES` in OLL. Without it no lesson gets the component.
   - Learn asks Jev every line on every lesson, including the lines of trials that are off (`COMPONENT_IDS` in OLL `packages/plugin-subjects/src/index.ts`). Jev answers one choice, so a new line takes score from the others, and Coach's pick (the top 3; no component when `none` scores at least 0.8) can change for lessons that never use the new component.
   - **Before-and-after check (owner, 2026-12-01).** Before Learn pins the OLL version with the line, run the 47 cases of the Jev component probe of 2026-11-28 (the handoff folder's `runs/cross/jev-components/dev-cases.json`, on the owner's machine) twice without the line and twice with it. Compare what Coach would offer: the top 3, and whether a case is board only. Jev's top 3 already differed on repeat in 3 of 47 cases, so a case counts as changed only when both repeats change. Report every changed case to the owner, who decides whether the pin goes ahead.
   - About 190 Jev calls. Ask the owner first (section 8.5).
   - **When Learn takes the line (2026-12-01): at switch-on, together with the adoption, not before.** Until Coach offers the component by default, a Jev answer that ranks it first leaves a lesson only the weaker cards. The paid run does not need Learn's pin: it asks Jev through Coach's own copy of the lines (`eval/jev-component-lines.json`), which carries the new line with the trial.
   - Keep the OLL pull request with the line open until then, so no unrelated Learn pin takes it early.
4. **Size.** Any 3 components together, with every trial on, must stay under Coach's provider schema budget of 14,000 B. The provider's own limit was measured on 2026-11-28 between 14,249 B (accepted) and 14,333 B (rejected). Coach's check is `test/provider-schema-budget.test.mjs`, which `npm test` runs. It is free and needs no key. `npm run contract:lesson-plan-vertex` is a different check: it sends the schemas to the provider, so it needs the owner's key.
5. **Byte identity.** `npm test` in Coach fails if any default request or produced lesson changes. With the trial off, nothing may change.
6. **Pins.** Coach and Learn pin OLL by commit.
   - Coach: `oll-contract.json` (the build checks it) and the built `lesson-plan.js` and `main`, which are committed.
   - Learn: `package.json`, `pnpm-lock.yaml` and `learning-stack-bom.json`. Run the full unit suite before pushing.
   - Learn gets the new OLL version before Coach can produce the component.
7. **Objective checks on generated lessons:** each lesson generated; each chosen component rendered in Learn's player; each lesson played to the end; generation time. No separate paid speed comparison for now (owner, 2026-11-30): with Jev offering at most 3 components, adding components does not enlarge a request.
8. **Adoption, after the owner approves:**
   - move the recipe from trial to default in Coach;
   - confirm that scored requests are byte-identical before and after;
   - run one paid smoke lesson through the real tool entry with no trial setting;
   - extend the schema check to the adopted set;
   - roll out in this order: merge the Learn change that is inert against the old Coach, then install the new Coach once, with a backup of the installed copy.

## 8. Rules that bind this work

Each rule is the owner's, with its date. Where a rule replaces something in [MATH_EXPRESSIVENESS_HANDOFF.md](MATH_EXPRESSIVENESS_HANDOFF.md) (written 2026-11-18), it says so.

### 8.1 Design
1. **What a component is for (2026-11-26).** It makes an abstract concept easier to understand through an intuitive, interactive visual. Name the concept first.
2. **Check the component's fit first (2026-11-21).** When a lesson is wrong, first ask whether the component can show what is being taught. Fix the component; do not add a rule that prevents the wrong picture.
3. **A refusal masks a problem (2026-11-28).** Never present refuse-and-retry as a fix. Change the design or the information so the wrong output cannot be written.
4. **Inputs are explicit (2026-11-28).** Every choice that changes what is drawn is a named input the model states. The program validates it and never infers intent from numbers.
5. **Wording never decides the picture (2026-11-16).** "Model-generated wording must never determine what is actually drawn. Mathematical correctness must be enforced through validated structured data and deterministic logic."
6. **The pipeline stays (2026-11-22).** The model writes the whole lesson timeline. The program never adds its own narration, demonstration or practice.
7. **The model never names a control (2026-11-24).** It writes starting data, the changes it shows and any practice goal. The program draws, checks and maps the learner's gestures. How to work a component is the component's own fixed text, in English and Chinese.
8. **Practice is optional (2026-11-28).** No recipe, schema or check may require practice.
9. **One component per teaching need holds inside the need-card lane (2026-11-21; scoped 2026-11-30).** An instrument is one per object or family. Neither lane allows one card with modes for different procedures.
10. **A new gesture needs the owner's approval (2026-11-23).** By default reuse sliders, taps and the existing point control.
11. **Desktop and large TV screens (2026-11-26, 2026-11-28).** Do not design, measure or test phone sizes. Small windows are not a concern.
12. **Speed.** No change may slow the first playable section, and no change may add a model round trip (Learn `AGENTS.md`, rule 1).
13. **Request size is tracked, not capped (2026-11-24).** Do not shorten a component's guidance to fit a byte budget. The provider's schema limit in section 7 is a real limit.

### 8.2 Checking and review
1. **Objective checks only (2026-11-24).** An agent checks that lessons generate, render and play, and how fast. Whether a lesson teaches well is the owner's judgment. Do not set narration or "misleading" pass bars.
2. **Small review sets (2026-11-25).** Give the owner at most about 8 lessons: one per distinct kind, plus anything lost or odd. Include only components in their final shape. Run a full case set only when a rate is being measured.
3. **A written pass bar (2026-11-18).** Before a paid run, write down the cases, the repeats and the pass bar. Never change the bar after the run. A near pass is a miss.

### 8.3 Pull requests
1. **English, one commit per task, branched from the latest main.** Work in your own worktree, not in a shared checkout.
2. **Label each pull request** "Needs code review" or "No review needed". Lessons, requests, recipes, renderers and judges need review. Pins, documents and records do not.
3. **Review (2026-11-19; replaces "reviews run until nothing blocks" in the handoff document).**
   - Blocking means only something the pull request causes: the learner sees something wrong that main would not show; a lesson is lost; a request changes unintentionally; a test or runtime path breaks.
   - A second round re-checks only the first round's fixes. Other findings become recorded follow-ups.
4. **Merge only on verified checks (2026-11-21).** For the exact head commit, confirm each required check is `success` through the GitHub API, then merge with `--match-head-commit`. For Learn the required checks are "e2e Octos Learn smoke" and "unit tests and production build". Never merge on an empty status.
5. **Merge authority (2026-11-18).** After review and green checks, the agent merges. The exception is this plan's own pull request, which waits for the owner.
6. **Status.** One update per milestone to [MATH_WORK_STACK.md](MATH_WORK_STACK.md), not one per pull request.

### 8.4 Test questions
1. **Never read these:**
   - Coach `testsuite/math-expressiveness-question-set.json`, a quarter of which is held out;
   - Coach `testsuite/math-expressiveness-m1-*.json` and `math-expressiveness-m2m3-*.json`, the tag files; only the counts copied into this plan's folder may be used;
   - any folder named `sealed/`.
2. **Never use for tuning:** Coach `eval/subject-routing-heldout.json`.
3. **Write new cases fresh from the standards,** never from the question set. Check them with Coach `node scripts/case-overlap.mjs <your cases.json>`: the bar is at most 0.20 overlap with open questions and 0.15 with held-out ones. You may run this script. It reads the question set itself and prints only case IDs and scores.
4. **Do not run recursive searches over Coach `testsuite/`.**

### 8.5 Money
1. **A paid model call needs the owner's go-ahead.** State the model, the purpose and the expected number of calls, and report the actual count afterwards.
2. **The pre-authorization of 2026-11-22 does not travel.** The owner authorized paid probes in advance for the agent on the owner's machine, using a dedicated development key. An agent anywhere else has neither the key nor the authorization, and asks first.
3. **Prefer free checks:** replays, fixtures, schema and size measurements, paper tests.

### 8.6 Working with the owner
1. Give short answers with a recommendation, in plain words. Lead with the need in words and put any ID in brackets.
2. Before proposing a design, read how the working components do it and what was already tried and rejected (sections 2 and 3.3).
3. Use a reviewer model, if you have one, before committing to an approach and before declaring done.
4. Do not idle on CI or reviewers; run independent work alongside (2026-11-25).

## 9. What is not in the repositories

| On the owner's machine only | What it means for you |
|---|---|
| A handoff folder with the evidence from paid runs, replay tools and sealed case sets | Section 2's numbers come from it. The parts later phases need are copied into [instrument-plan/](instrument-plan/). You do not need the rest |
| A model profile with a dedicated development key, used for every paid run | You cannot make paid runs. Ask the owner |
| The Jev key, in the owner's own profile | You cannot ask Jev, so you cannot re-probe a component line or make a run "with Jev picking". Those happen on the owner's machine, or with a key the owner gives you |
| The installed Coach (0.30.0) and its backup | You cannot change what the owner's app runs. Rollout (section 7, step 8) is done on the owner's machine |
| The owner's needs-map page, a private page that shows progress on the 449 needs | Its source is not in git. Leave it to the agent on the owner's machine |
| The general fallback's paper designs ("sketch card") | On hold. Not needed |

**What you can do anywhere:** every free step in section 6; OLL and Coach code with their own test suites (`npm test` in each); Learn's unit tests (`pnpm test:unit`) and Playwright tests; schema and size checks; paper tests.

## 10. Older documents and where they stand

| Document | Still stands | Replaced by this plan |
|---|---|---|
| [MATH_EXPRESSIVENESS_PLAN.md](MATH_EXPRESSIVENESS_PLAN.md) (2026-11-12) | The question set and its held-out rule (§3); the written pass bar (§5) | "Math is the whole of the next phase"; the per-component definition of done (§5 items 1 to 10), which is now the need-card lane, and whose "phone width included" (item 2) is replaced by rule 8.1.11; re-measuring M1 to M3 after every component (§4); M1 as the coverage measure, replaced by the topic count of section 5.1 (2026-12-01) |
| [SUBJECT_EXPANSION_PLAN.md](SUBJECT_EXPANSION_PLAN.md) (2026-11-09) | The plugin contract (§4); Jev's part (§5, §5.6); the list of capabilities (§7) | Its "Paused" note, for instruments. Its per-capability gates (§8 P3, §9) are under review: section 11, decision 2 |
| [MATH_WORK_STACK.md](MATH_WORK_STACK.md) | The record of what was done and decided up to 2026-11-29 | Its working rule 4 ("each designed for a specific teaching need") now applies inside the need-card lane only |
| [MATH_EXPRESSIVENESS_HANDOFF.md](MATH_EXPRESSIVENESS_HANDOFF.md) (2026-11-18) | The repository map (§1); the two principles (§2); the data rules (§3) | Its review rule and its request ceilings: sections 8.3 and 8.1 here |
| OLL decisions 0023 and 0025 to 0029 | The records of the place-value cards | Nothing |

## 11. Decisions open for the owner

1. **The other subjects' list and first items.** The direction is settled. Is the list in [SUBJECT_EXPANSION_PLAN.md](SUBJECT_EXPANSION_PLAN.md) §7 still the list, with vectors and the free-layout diagram first after data charts? (Phase 4.)
2. **How heavy the instrument lane is.** The subject plan requires, for each capability, a Studio tool, all three lesson paths, a speed gate and a blind review of 10 lessons per subject. Proposed: defer the first two, and replace the last two with the free size check and the owner's review of about 8 lessons. The full table is in the process draft, section 4. **The speed part is settled:** no paid speed check for now (owner, 2026-11-30). The rest is open.
3. **The need-card process** described on 2026-11-29 (process draft, section 5): approve it as the second lane, or change it.
4. **Typed content and pictures.** In an instrument, what the model types is what gets drawn. Proposed reading of rule 8.1.5: typed, validated content may decide the picture; narration and free wording never do.
5. **Facts outside math.** A program cannot check most of biology or Earth science. Proposed: check what can be checked (an equation balances, units agree), tell the model not to state figures it was not given, and make the owner's review of lessons the gate before a subject goes on.
6. **The figure instrument's first version.** **Decided by the owner on 2026-11-30**, in [instrument-plan/figure-scope.md](instrument-plan/figure-scope.md) (#275):
   - additions 1, 3 and 4, plus a live segment length and segments the player extends into rays and lines (the last approved during the build);
   - free point drag later;
   - every shown measure is computed by the player;
   - a figure is never revised.

   Decision 4's reading is confirmed for this instrument.
7. **Where the process document lives once approved.** Proposed: `docs/COMPONENT_PROCESS.md`.

## 12. Files that come with this plan

| File | What it is |
|---|---|
| [instrument-plan/COMPONENT_PROCESS_DRAFT.md](instrument-plan/COMPONENT_PROCESS_DRAFT.md) | The two lanes step by step. Draft |
| [instrument-plan/MATH_INSTRUMENT_GAPS.md](instrument-plan/MATH_INSTRUMENT_GAPS.md) | The survey of math's missing instruments |
| [instrument-plan/figure-paper-test-1/](instrument-plan/figure-paper-test-1/) | The figure instrument's paper test: `needs.md` (the 15 needs), `result.md` (ratings and what the kind lacks), `report.md` (the geometry content written for each need, usable as worked examples) |
| `instrument-plan/topic-coverage/` (from step 1.7) | The topic coverage count of section 5.1: one tag per taxonomy topic, the counting script, the summary and the licence notice |
| [instrument-plan/math-needs-map/](instrument-plan/math-needs-map/) | The frozen map of 449 math teaching needs (2026-11-21): `SUMMARY.md`, `NEEDS-INDEX.md` (one ID per need), `fractions.md`, eleven area files in `areas/`, and `FREEZE.md` with each file's hash. **Frozen: do not edit.** `areas/EXISTING-COMPONENTS.md` and `areas/CANDIDATES.md` are the component list and the open-question counts as of 2026-11-18 |

**Reading the map for instruments.** Each row has a "Candidate" column that names its picture kind. The "Today" column and the child's actions were written for the need-card test, so read them as background, not as the instrument's requirements.
