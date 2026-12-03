# How a component gets added (draft 1, 2026-11-30)

Part of the [instrument plan](../INSTRUMENT_PLAN.md). Read that first; its section 8 holds the rules this process must respect. This draft was written by the agent working with the owner on 2026-11-30; "I" means that agent.

**Status.** Draft. The owner approved section 1's direction and the two lanes on 2026-11-30. The steps inside each lane are proposed, and the open decisions are in section 8. Once approved this becomes `docs/COMPONENT_PROCESS.md`.

## 1. Direction (owner, 2026-11-30)

- **There are two lanes:** instruments and need-cards.
- **Instruments come first, across all subjects.** Need-cards for a subject come only after that subject's instruments are on.
- **Order:** first what math's instrument lane still lacks ([MATH_INSTRUMENT_GAPS.md](MATH_INSTRUMENT_GAPS.md)), then the instruments for the other subjects.
- The four place-value cards stay on. No new math need-card starts by default.

## 2. The two kinds of component

| | Instrument | Need-card |
|---|---|---|
| **Shows** | One object or family: a function, a shape, a vector, a circuit, a data set, a labelled picture | One teaching procedure for one need: trading ten ones, making ten |
| **Main input** | Open content the model writes as typed values: a formula, a list of shapes, data rows, labelled parts | A named question object from a short fixed list of kinds |
| **Teaching** | The model writes it around the instrument, as it does for the function plot | The card carries the demonstration steps and an optional practice |
| **Covers** | Many needs across grades | One need |
| **Examples** | Function plot, number line, the geometry layer, process diagram, 3D solids | Column card, making ten, times ten, comparing by place |

**Not an instrument:** one card with modes that switch between teaching procedures. That was tried with the fraction card and rejected.

**Which lane? Ask in this order.**
1. Does a component that is already on show this? Then nothing is built; improve its Jev line or its description.
2. Can an instrument show it, new or existing? Then it goes in the instrument lane. Count the needs and subjects it serves before building.
3. Only if an instrument is on and teaches this need badly, shown by lessons the owner has reviewed, does it enter the need-card lane.

## 3. Where the instrument list comes from

[SUBJECT_EXPANSION_PLAN.md](../SUBJECT_EXPANSION_PLAN.md) already lists instruments for every subject (its Phase B table, §7). The owner paused that plan on 2026-11-12. The new direction lifts the pause for instruments (owner, 2026-11-30). Section 8, decision 1 asks whether this is still the list.

| Plugin | In the plan | Today |
|---|---|---|
| shared | Pictures with labels (B1); task kinds: label, choice, order, match (B2); free-layout diagram (B3); data charts (B6); timeline | Only the process diagram |
| physics | Vectors and forces (B4); circuits (B7); measuring tools (B8) | Spring and mass; constant-speed motion (a trial, off) |
| chemistry | Chemical notation; particle models (B5) | No component |
| biology | Shared tools plus its own pictures | No component |
| earth and space | Shared tools plus its own pictures | No component |
| math | Number line (B9); fraction and area models (B10); geometry constructions (B11) | Number line done; fractions went to a need-card and is on hold |

The plan's next step when it was paused was P3: vectors and the free-layout diagram, with "force and acceleration" and "water cycle" as pilot lessons.

The single general fallback component (designed on paper as the "sketch card", not built) is on hold (owner, 2026-11-30).

## 4. Instrument lane

**Step 0. Can OLL already draw it, or does it need a new drawing kind?** This decides the cost.
- **Every component is a recipe:** a small named builder that turns the model's inputs into lesson content. The function plot and the place-value cards are both recipes. What differs is what the recipe builds on.
- **OLL has 11 general drawing kinds:** text, math, shape, diagram, geometry, plot, scene3d, image, table, note and ink. The early components are recipes on these: the function plot on `plot`; the unit circle, circle polygons, circle and arc and unit-square array on `geometry`; the solids on `scene3d`. The unit-square array changed Coach only, and the circle polygons added 159 lines to OLL.
- **A new drawing kind** (called a runtime extension in the subject plan) adds its own drawing, state and interaction to OLL. Each recent card needed one: the number line, the fraction card, the trading mat, the chart and the four place-value cards are 8 new kinds. A kind is permanent: every lesson published with it must keep playing.
- **Most rows in section 3 need a new kind** (vectors, circuits, particles, charts), so they will not be as fast as the early components. But a general kind is paid for once, and recipes on it are cheap afterwards, as with `plot`.
- Prefer a recipe on an existing kind. Add a kind only when the object cannot be drawn from existing ones, and make it general to the object, not to one need.

**Steps.**
1. **Name the object and its open input.** List the needs and subjects it serves, and about 8 example questions across that range, in English and Chinese.
2. **OLL.** A recipe builder; for an extension, also its decision record, schema, renderer and execution feature.
3. **Test page.** The instrument on a page with every example question's content. The owner looks here, before any Coach work.
4. **Coach recipe**, as a trial that is off by default. The model writes the content as typed values; the program validates and draws.
5. **The shared steps** of section 6.
6. **One paid run** on the example questions with Jev picking, then objective checks: every lesson generated, rendered, and played to the end, and the instrument used in at least 6 of the 8 lessons (owner, 2026-12-01).
7. **The owner reviews** about 8 lessons per batch of instruments. Approval puts the batch on by default.

**What the paused plan requires per capability, and what I recommend.** This table is the owner's decision.

| The plan requires | Recommend | Why |
|---|---|---|
| Decision record | Keep for extensions; drop for recipes | An extension adds lesson semantics that must stay playable; a recipe adds none |
| Schema, renderer, headless golden, execution feature | Keep | This is the build itself for an extension |
| Coach recipe | Keep | It is how AI lessons use the instrument |
| Studio tool before the capability counts as done | Later, as its own item | It does not affect AI lessons; the shared builder keeps it possible |
| All three lesson paths agree | Later, with the Studio tool | Same reason |
| Speed gate before AI lessons adopt each capability | Replace with the free size check per instrument. **Decided (owner, 2026-11-30):** no paid speed gate for now | Since Jev picks the top 3, a component is in a request only when picked |
| Blind review of 10 lessons per subject before a subject is enabled | Replace with the owner's review of about 8 lessons per batch | Lesson quality is the owner's call |
| Program checks of facts (equations balance, units agree) | Keep, built with the instrument that needs them | Free at lesson time, and facts are the main risk outside math |

**Not in the instrument lane:** a blueprint, 21 development cases, a judge per component, a sealed set, a cold read, a status PR per pull request.

## 5. Need-card lane

**Entry condition.** The subject's instruments are on, and the owner has seen lessons where an instrument teaches this need badly.

The steps below are the process as described to the owner on 2026-11-29. The owner has not approved this text yet (section 8, decision 3).

**0. Choose the need.**
- Take the need the owner has seen an instrument teach badly (the entry condition above). One component serves one teaching need.
- A new gesture needs the owner's approval. By default, reuse taps, ten frames, chart columns and disks.

**1. Design. The owner reviews here.**
1. Name the concept, and make the child's gesture the concept itself. Design for desktop and TV.
2. Write the blueprint and development cases: about 15 fits and about 6 near misses, in English and Chinese, written fresh. Check them with `case-overlap.mjs`.
3. Build a sketch: "watch me", then "your turn" on another example, in both languages.
4. Run a cold read: a fresh agent sees only screenshots and must say what the card shows and what to do.
5. Draft the OLL decision record.
6. The owner reviews the sketch. Approval marks the decision accepted.

**2. Build.**
1. **OLL card.** Every choice that changes what is drawn is a named field. The how-to text is fixed. Lessons carry version requirements.
2. **Coach recipe**, as a trial that is off by default:
   - The question is one named object.
   - Moves name steps (next, to the end, start over) and never carry values.
   - Practice is optional and single, and the praise sits at its end.
   - A question the card cannot show withdraws the card, recorded, with no retry.
   - The program never narrates.
   - A judge checks the lesson against each case.
3. **Jev line** in OLL's component lines, then re-probe Jev on the development cases, and run the before-and-after check of the instrument plan, section 7, step 3.
4. **Size.** Any 3 components with every trial on must stay under 14,000 B. Requests with the trial off stay byte-identical.
5. **PRs.**
   - Review as in the instrument plan, section 8.3: one round, and a second that re-checks only the first round's fixes.
   - Merge only on verified green checks (instrument plan, section 8.3).
   - Learn gets the new OLL version before Coach can produce the card.

**3. Measure. The owner reviews here.**
1. Run a paid smoke, then the development set once with Jev picking. One run per batch of cards.
2. Objective checks only: generation, judges, browser replay with tasks completed by clicks.
3. Send the owner a review set of about 8 lessons plus anomalies, only from cards in their final shape.

**4. On by default.**
- The owner decides. Only then does the need count as done on the map.
- Then the adoption steps of section 6, and update the work stack ([MATH_WORK_STACK.md](../MATH_WORK_STACK.md)).

Several components can run in parallel, one track each. Reviews are batched, with one paid run per batch.

## 6. Steps both lanes share

1. **Jev line.** One line in OLL's component lines, then a re-probe of Jev on the example questions, and the before-and-after check of the instrument plan, section 7, step 3: a new line changes Jev's scores for every lesson. Without the line no lesson gets the component.
2. **Size.** Any 3 components with every trial on stay under 14,000 B. Instruments are the largest: the function plot adds about 1.6 KB.
3. **Byte identity.** Requests that do not offer the component are byte-identical before and after.
4. **Smoke run.** One paid lesson through the real tool entry with no trial setting, at adoption.
5. **Rollout order.** Merge the Learn change that is inert against the old Coach, then install Coach once, with a backup of the installed copy.
6. **PRs.** Review as in the instrument plan, section 8.3: one round, and a second that re-checks only the first round's fixes. Merge only on verified green checks.
7. **Status.** One update per milestone to the work stack.

## 7. Owner rules, by lane

| Rule | Lane |
|---|---|
| Inputs are explicit and typed; the program never infers intent | Both |
| Refusals mask problems; fix the design or the information | Both |
| Practice is optional | Both |
| The program never narrates | Both |
| The model never names a control | Both for new components. Existing instruments still do in places (the function plot's slider points) |
| How-to text is the component's own fixed text | Both |
| No extra model round trips; speed matters | Both |
| Objective checks are the agent's; lesson quality is the owner's | Both |
| Review sets of about 8 lessons, final shape only | Both |
| Paid runs only with the owner's go-ahead and the owner's development key | Both |
| A new gesture needs the owner's approval | Both |
| Desktop and TV; no phone sizes | Both |
| One component per teaching need | Need-card only. An instrument is one per object or family |
| Never tune on held-out questions | Wherever a held-out set exists. Today that is math only |
| Model-written wording never decides what is drawn | **Unclear for instruments** (section 8, decision 4) |
| Correctness comes from program code | **Unclear outside math** (section 8, decision 5) |

## 8. Decisions for the owner

1. **The other subjects' list and first items.** The direction is settled (owner, 2026-11-30): instruments for the other subjects follow math's. Is the list in section 3 still the list, with vectors and the free-layout diagram first after data charts?
2. **The keep-or-drop table in section 4.** Approve, or change rows.
3. **Is the need-card text of 2026-11-29 approved as section 5?**
4. **Wording and pictures.** In an instrument the model's typed content is what gets drawn: a formula, data rows, the labels and arrows of a diagram. My reading: typed, validated content may decide the picture; narration and free wording never do. Is that right?
5. **Facts outside math.** A program cannot compute most of biology or Earth science. The plan's answer is to check what can be checked, tell the model not to state figures it was not given, and have lessons reviewed before a subject is enabled. Is the owner's review the gate?
6. **Where this document lives once approved.** Recommended: `docs/COMPONENT_PROCESS.md`, beside the work stack and the subject plan.
