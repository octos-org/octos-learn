# Figure instrument, paper test 1: result (2026-11-30)

Basis: OLL `origin/main` at `6c04cceb`. Test: can the `geometry` kind, as it stands, draw the object the teacher shows and let it change? The rating rule, the contents and the checks are in `report.md`. Nothing was rendered: how a picture looks is inferred from the renderer code.

| # | Need | Rating | Reason | Learner can move today |
|---|---|---|---|---|
| 1 | Protractor on an angle | KIND | Only a 10° fan with one full scale fits the 64-binding cap; 5° marks or a full second scale do not | turn by drag; move by 2 sliders |
| 2 | Places on a grid map | FULL | Points, labels and walk segments; each step is a `revise` | nothing (a slider, if a walker is bound) |
| 3 | Graph from a story | FULL | Corners and straight pieces; a corner bound to a slider makes a piece steeper | 2 sliders |
| 4 | Two angles and a side (ASA) | RECIPE, figure-specific | Builder computes the meeting-point formula, ray ends, radians and safe ranges | turn A's ray by drag; 2 sliders |
| 5 | Dilation from a centre | FULL | Image corner = coordinate × variable | 3 sliders |
| 6 | Table pairs, line from origin | FULL | Points and a line that turns; holds for like-sized quantities only | 1 slider |
| 7 | Function from its formula | NO | No curve in the kind; use `plot` (curve from a formula, own axis scales) | nothing |
| 8 | Stacking triangles (angle sum) | RECIPE, figure-specific | Builder computes all corners and the slide-and-turn expressions | 1 slider |
| 9 | SSS, SAS, ASA | RECIPE, figure-specific | Sticks swing on hinges; builder computes meeting angles and each case's bindings | swing each stick by drag |
| 10 | Hexagon, triangle, square in a circle | RECIPE, general helper | Six points and compass marks in radians; steps by `revise` | swing the compass by drag (first step) |
| 11 | Right triangle from a story | RECIPE, general helper | Corners to scale, the angle mark and the right-angle mark | nothing |
| 12 | Quadrilateral in a circle | RECIPE, figure-specific | Side directions as formulas; degree readouts use a zero-radius-arc trick | drag A round the circle |
| 13 | Completed square to circle | FULL | Centre and radius bound to three variables; the label shows r | 3 sliders |
| 14 | Equation graph = all solutions | NO | 12 months against 200 dollars at forced equal scale is 16 px wide; use `plot` | 2 sliders |
| 15 | Building a shape (K–2) | FULL | Teacher shows a gap and closes it; other shapes by `revise` | gap slider only; no corner can be placed or dragged |

**Count: FULL 6 (2, 3, 5, 6, 13, 15) · RECIPE 6 (4, 8, 9, 10, 11, 12) · KIND 1 (1) · NO 2 (7, 14).**

Ratings that lean on a reading:
- Need 1 is KIND for a real protractor. A 10° fan with one scale, for angles in multiples of 10°, would be RECIPE with a trick.
- Need 15 is FULL for what the teacher shows. If the child must move a corner it is KIND (free drag).
- Needs 2, 6 and 13 are FULL, but the range must be fitted to the renderer's tick rule to get unit lines. Need 6 also fails for unlike-sized quantities (then `plot`).

Size of the recipe work: a **general helper** (point at a distance and angle, degrees to radians, right-angle mark, angle mark from three points, range fitting) covers 10 and 11 and the range fitting in 2, 6, 13. Needs 4, 8, 9 and 12 need **figure-specific** closed formulas: every moving coordinate is a formula in the variables, because a binding cannot read another binding and there is no atan2.

## Additions the `geometry` kind would need, by number of needs

"Blocking" means the need was rated KIND or NO because of it. "Note" means the picture works without it but is weaker or could mislead.

1. **Plain figure: turn off the grid, tick numbers and axis lines** (1, 4, 8, 9, 10, 11, 12, 15). Note. In 11 the numbered grid gives away the asked side.
2. **Direct point drag: free, snapped to the grid, or along a line** (1, 2, 3, 5, 13, 14, 15). Note; today the only drag turns a point about a centre.
3. **Visibility of a part bound to a variable, or a `revise` that keeps bindings** (2, 3, 6, 8, 10, 12). Note; today `revise` drops bindings, and only points and arc or circle marks can be revealed by a trick.
4. **Angle mark from three points with a degree label, and a right-angle mark** (4, 8, 9, 11, 12). Note; today the builder computes arcs in radians.
5. **Arrowhead on a ray, line or walk** (1, 2, 4, 5, 6). Note.
6. **A number label bound to any expression (length, degrees, a pair)** (4, 5, 12, 13). Note; a bound label shows only its own field.
7. **Tick step set by the author** (2, 6, 13). Note; the renderer can number x every 5 and y every 2 in one picture.
8. **Unequal axis scales** (6, 7, 14). Blocking for 14 and part of 7; `plot` already has it.
9. **A drag angle with its own zero direction and sense** (4, 9). Note; an angle at the right end of a base reads 105° for 75°.
10. **A protractor part, or move-and-turn for a group of parts with a higher binding cap** (1). Blocking.
11. **A curve from a formula** (7). Blocking; `plot` already has it.
12. **A second point style (small grid dot against a corner)** (15). Note.

## Schema points where I had to guess or read the code

- Arc angles: unit and direction are not stated. The renderer uses radians, counter-clockwise from +x.
- The binding `target` pattern admits any `part.field`. The real list (point x/y, circle radius, arc radius and angles, regular polygon sides/radius/rotation) is only in core `capabilities.ts`.
- `revise` content is an untyped object. Neither the schema nor the core checks it as geometry, and only the core says it drops bindings.
- `radius` has `minimum: 0`, but the core rejects 0 unless a binding has `allow_zero`.
- What a binding `label` shows, and that it replaces the part's own label, is only in the core.
- `angle_control`: degrees or radians depends on the text of the variable's `unit`. Not in the schema.
- Segment style `projection` has no stated meaning (the renderer draws it dashed and pink).
- Axis `label`: the default "x"/"y", and that "" removes it, are only in the renderer.
- Variable `wrap`: I used it on a 0–360° turn and assumed it wraps round; not traced.
- `plotContent` is untyped in the schema, so the `plot` route for 7 and 14 was checked in core code and one example, not written out.
