# Figure instrument, paper test 1: report (2026-11-30)

Question: for each of the 15 needs in `needs.md`, can the `geometry` kind, as it stands, draw the object the teacher shows and let it change?

Basis: OLL `origin/main` at `6c04cceb` (read with `git show`). Nothing was built, rendered or sent to a model.

## How each claim was checked

- **Read in code**: the renderer (`packages/web-runtime/src/board-view.ts`, `drawGeometry`, lines 1121–1348), the binding rules (`packages/core/src/capabilities.ts` 59–66, `packages/core/src/index.ts` 1003–1060, 3098–3134), `revise` (index.ts 2087–2092, 3179–3183), the expression language (`packages/core/src/math-expression.ts`), the drag (`board-view.ts` 1582–1603, 3855–3878), the tick rule (`packages/web-runtime/src/axis-ticks.ts`) and the frame (`packages/web-runtime/src/plot.ts` 295–306).
- **Run**: every content below passes the `origin/main` authoring schema (ajv) inside a small lesson, and passes validate, normalize and reduce in the core build that was already in the checkout, used read-only. It is an older build (2026-11-25), so a pass is strong but not exact evidence for `origin/main`. The checked-out branch's `core/src/index.ts` differs from `origin/main` in tap-card code only, with no geometry lines. Each lesson was reduced at the starting values, at all minimums and at all maximums. The end states of the animations were read from the reducer. `revise` contents were also checked as `geometryContent` on their own, because neither the schema nor the core checks them.
- **Inferred**: how the picture looks. Nothing was rendered. Pixel sizes and tick steps come from my port of `plotFrame` and `planAxisTicks` for the 404 × 280 card (frame 362 × 246). Label collisions are judged from the fixed offsets in the code. That a drag works outside a task is inferred from `runtime.ts` 1062.

## The rating rule

- **FULL**: a model can write the content directly, with plain numbers and one-term bindings.
- **RECIPE**: plain builder code must compute coordinates, radians, closed formulas or ranges, or use one of the tricks below. No change to the kind.
- **KIND**: the object or its change cannot be shown without adding to the kind.
- **NO**: another instrument.

"Change" means the teacher can drive it: `animate` on a variable, or `revise`. What the learner can move is reported on its own line and does not change the rating; where a stricter reading would change it, the section says so. A missing measure or label is reported under "Could mislead". Tick numbering does not change a rating either: where the range must be fitted to get unit lines (needs 2, 6, 13) the section says so, and one general range-fitting helper would cover it.

Each RECIPE rating says which size of work it is. **General helper**: code that would serve any figure (a point at a distance and angle, degrees to radians, a right-angle mark, an angle mark from three points on a figure that does not move). **Figure-specific**: closed formulas written for that one figure. A moving figure needs them because one binding cannot read another and there is no atan2.

## What the kind does today

Drawing (board-view.ts):
- It always draws a grid with tick numbers, and the axis lines when 0 is in range (1152–1173). No field turns them off. The renderer picks the tick steps.
- Axis names default to "x" and "y" (1176–1177). An empty `label` removes the name.
- It draws polygons (filled, label at the middle), regular polygons, circles, segments (solid, dashed, "projection"; label at the midpoint), arcs and filled sectors (label just outside the middle of the arc) and points (dot, label up-right).
- It does not draw curves, endless lines, arrowheads, angle marks from three points, right-angle marks, equal-length ticks, free text or pictures.
- Arc angles are radians, counter-clockwise from +x (1093–1109). The schema does not say this.
- Labels are plain 10 px text at fixed offsets. A point with `visible: false` draws no label (1309).

Change:
- Bindable fields: point `x`, `y`; circle `radius`; arc `radius`, `start_angle`, `end_angle`; regular polygon `sides`, `radius`, `rotation`. Nothing else: not visibility, labels, tones or axes.
- Expressions: numbers, variables, `pi`, `e`, `+ − * / ^` and the one-argument functions abs, acos, asin, atan, ceil, cos, exp, floor, ln, log, round, sin, sqrt, tan. No atan2, min, max or "if". One binding cannot read another.
- A binding may carry a `label` (prefix, number, suffix). It shows that field's own value and replaces the part's label.
- `hide_when_undefined` is allowed on point `x`/`y` only. It hides the dot and its label, not the segments or polygons on that point (index.ts 1029; board-view.ts 1183, 1269).
- Caps: 64 bindings on a card, 16 variables in a lesson, 8 regular polygons.
- **`revise` replaces the whole content and may not carry bindings.** A revised geometry card stops following its variables. So "add parts step by step" by `revise` and "keep a slider live" cannot both be done on one card. A builder can reveal points and arc or circle marks from a step variable (two tricks below). Segments, polygons and segment labels cannot be hidden that way.

Learner:
- A variable with a slider control gets a slider that shows its label, value and unit (`variable-controls.ts`).
- A point may be an `angle_control`: dragging it sets one variable to the pointer's angle about a centre point, counter-clockwise from +x, in degrees if the variable's unit says so. This is the only drag. There is no free drag, no drag along a line and no tap on a part. `AUTHORING.md` §11 says the same.

Tricks a builder can use today (flagged where used):
- **Ray**: a long segment, cut at the frame.
- **Right-angle mark**: two short segments on three hidden points (the existing builder does this, `plugin-math/src/geometry.ts` 335–346).
- **Line from a centre**: a filled arc with start = end draws one line from the rim to the centre (need 1). Read from the code and the SVG arc rule; passed the core check; not rendered.
- **Live number**: an arc of radius 0, bound with `allow_zero`, draws only its label; a label on its angle binding shows any expression (need 12). Passed the core check; a degenerate case.
- **On/off mark**: a circle radius bound with `allow_zero` to an expression that is 0 or a size, built from `abs` and `ceil` (need 14).
- **Reveal a point by a step variable**: `hide_when_undefined` with `x + 0*sqrt(step − k)`. Run in the core on a small test: hidden at step 0, shown at step 1. It hides the dot and its label only.
- **Reveal a mark by a step variable**: arc or circle radius bound with `allow_zero` to `size*ceil((step − k + 0.5)/100)`. Run in the core on the same test: radius 0 before step k, full size from step k.

## 1. Measuring an angle with a protractor (4.MD.C.6): KIND

**Object.** An angle of 65° that starts 20° above the horizontal, its measure not written. Beside it a protractor that can be moved and turned. What is written below is the most the kind can hold: a rim, a mark every 10° with the outer scale's numbers, and an inner scale numbered every 30°.

Lesson variables:

```json
[
  {"as": "move_x", "initial": 3, "min": -2, "max": 5, "label": "protractor across", "control": {"kind": "slider", "step": 0.1}},
  {"as": "move_y", "initial": 1.5, "min": -1, "max": 3.5, "label": "protractor up", "control": {"kind": "slider", "step": 0.1}},
  {"as": "turn", "initial": 0, "min": 0, "max": 360, "label": "protractor turn", "unit": "°", "wrap": true, "control": {"kind": "slider", "step": 1}}
]
```

Content (`write`):

```json
{
  "title": "An angle and a protractor",
  "axes": {"x": {"min": -3, "max": 6.5, "label": ""}, "y": {"min": -2.5, "max": 5, "label": ""}, "equal_scale": true},
  "points": [
    {"as": "vertex", "x": 0, "y": 0, "label": "V"},
    {"as": "ray-1-end", "x": 18.7939, "y": 6.8404, "visible": false},
    {"as": "ray-2-end", "x": 1.7431, "y": 19.9239, "visible": false},
    {"as": "pro-centre", "x": 3, "y": 1.5, "visible": false},
    {"as": "pro-handle", "x": 5.5, "y": 1.5, "interaction": {"kind": "angle_control", "variable": "turn", "center": "pro-centre"}}
  ],
  "segments": [
    {"as": "ray-1", "from": "vertex", "to": "ray-1-end"},
    {"as": "ray-2", "from": "vertex", "to": "ray-2-end"}
  ],
  "arcs": [
    {"as": "pro-rim", "center": "pro-centre", "radius": 2.5, "start_angle": 0, "end_angle": 3.1416},
    {"as": "mark-0", "center": "pro-centre", "radius": 2.5, "start_angle": 0.0, "end_angle": 0.0, "filled": true, "label": "0"},
    {"as": "mark-10", "center": "pro-centre", "radius": 2.5, "start_angle": 0.1745, "end_angle": 0.1745, "filled": true, "label": "10"},
    {"as": "mark-20", "center": "pro-centre", "radius": 2.5, "start_angle": 0.3491, "end_angle": 0.3491, "filled": true, "label": "20"},
    {"as": "mark-30", "center": "pro-centre", "radius": 2.5, "start_angle": 0.5236, "end_angle": 0.5236, "filled": true, "label": "30"},
    {"as": "mark-40", "center": "pro-centre", "radius": 2.5, "start_angle": 0.6981, "end_angle": 0.6981, "filled": true, "label": "40"},
    {"as": "mark-50", "center": "pro-centre", "radius": 2.5, "start_angle": 0.8727, "end_angle": 0.8727, "filled": true, "label": "50"},
    {"as": "mark-60", "center": "pro-centre", "radius": 2.5, "start_angle": 1.0472, "end_angle": 1.0472, "filled": true, "label": "60"},
    {"as": "mark-70", "center": "pro-centre", "radius": 2.5, "start_angle": 1.2217, "end_angle": 1.2217, "filled": true, "label": "70"},
    {"as": "mark-80", "center": "pro-centre", "radius": 2.5, "start_angle": 1.3963, "end_angle": 1.3963, "filled": true, "label": "80"},
    {"as": "mark-90", "center": "pro-centre", "radius": 2.5, "start_angle": 1.5708, "end_angle": 1.5708, "filled": true, "label": "90"},
    {"as": "mark-100", "center": "pro-centre", "radius": 2.5, "start_angle": 1.7453, "end_angle": 1.7453, "filled": true, "label": "100"},
    {"as": "mark-110", "center": "pro-centre", "radius": 2.5, "start_angle": 1.9199, "end_angle": 1.9199, "filled": true, "label": "110"},
    {"as": "mark-120", "center": "pro-centre", "radius": 2.5, "start_angle": 2.0944, "end_angle": 2.0944, "filled": true, "label": "120"},
    {"as": "mark-130", "center": "pro-centre", "radius": 2.5, "start_angle": 2.2689, "end_angle": 2.2689, "filled": true, "label": "130"},
    {"as": "mark-140", "center": "pro-centre", "radius": 2.5, "start_angle": 2.4435, "end_angle": 2.4435, "filled": true, "label": "140"},
    {"as": "mark-150", "center": "pro-centre", "radius": 2.5, "start_angle": 2.618, "end_angle": 2.618, "filled": true, "label": "150"},
    {"as": "mark-160", "center": "pro-centre", "radius": 2.5, "start_angle": 2.7925, "end_angle": 2.7925, "filled": true, "label": "160"},
    {"as": "mark-170", "center": "pro-centre", "radius": 2.5, "start_angle": 2.9671, "end_angle": 2.9671, "filled": true, "label": "170"},
    {"as": "mark-180", "center": "pro-centre", "radius": 2.5, "start_angle": 3.1416, "end_angle": 3.1416, "filled": true, "label": "180"},
    {"as": "inner-180", "center": "pro-centre", "radius": 1.7, "start_angle": 0.0, "end_angle": 0.0, "label": "180"},
    {"as": "inner-150", "center": "pro-centre", "radius": 1.7, "start_angle": 0.5236, "end_angle": 0.5236, "label": "150"},
    {"as": "inner-120", "center": "pro-centre", "radius": 1.7, "start_angle": 1.0472, "end_angle": 1.0472, "label": "120"},
    {"as": "inner-90", "center": "pro-centre", "radius": 1.7, "start_angle": 1.5708, "end_angle": 1.5708, "label": "90"},
    {"as": "inner-60", "center": "pro-centre", "radius": 1.7, "start_angle": 2.0944, "end_angle": 2.0944, "label": "60"},
    {"as": "inner-30", "center": "pro-centre", "radius": 1.7, "start_angle": 2.618, "end_angle": 2.618, "label": "30"},
    {"as": "inner-0", "center": "pro-centre", "radius": 1.7, "start_angle": 3.1416, "end_angle": 3.1416, "label": "0"}
  ],
  "bindings": [
    {"target": "pro-centre.x", "expression": "move_x"},
    {"target": "pro-centre.y", "expression": "move_y"},
    {"target": "pro-handle.x", "expression": "move_x+2.5*cos(turn*pi/180)"},
    {"target": "pro-handle.y", "expression": "move_y+2.5*sin(turn*pi/180)"},
    {"target": "pro-rim.start_angle", "expression": "turn*pi/180"},
    {"target": "pro-rim.end_angle", "expression": "turn*pi/180+pi"},
    {"target": "mark-0.start_angle", "expression": "turn*pi/180+0.0"},
    {"target": "mark-0.end_angle", "expression": "turn*pi/180+0.0"},
    {"target": "mark-10.start_angle", "expression": "turn*pi/180+0.1745"},
    {"target": "mark-10.end_angle", "expression": "turn*pi/180+0.1745"},
    {"target": "mark-20.start_angle", "expression": "turn*pi/180+0.3491"},
    {"target": "mark-20.end_angle", "expression": "turn*pi/180+0.3491"},
    {"target": "mark-30.start_angle", "expression": "turn*pi/180+0.5236"},
    {"target": "mark-30.end_angle", "expression": "turn*pi/180+0.5236"},
    {"target": "mark-40.start_angle", "expression": "turn*pi/180+0.6981"},
    {"target": "mark-40.end_angle", "expression": "turn*pi/180+0.6981"},
    {"target": "mark-50.start_angle", "expression": "turn*pi/180+0.8727"},
    {"target": "mark-50.end_angle", "expression": "turn*pi/180+0.8727"},
    {"target": "mark-60.start_angle", "expression": "turn*pi/180+1.0472"},
    {"target": "mark-60.end_angle", "expression": "turn*pi/180+1.0472"},
    {"target": "mark-70.start_angle", "expression": "turn*pi/180+1.2217"},
    {"target": "mark-70.end_angle", "expression": "turn*pi/180+1.2217"},
    {"target": "mark-80.start_angle", "expression": "turn*pi/180+1.3963"},
    {"target": "mark-80.end_angle", "expression": "turn*pi/180+1.3963"},
    {"target": "mark-90.start_angle", "expression": "turn*pi/180+1.5708"},
    {"target": "mark-90.end_angle", "expression": "turn*pi/180+1.5708"},
    {"target": "mark-100.start_angle", "expression": "turn*pi/180+1.7453"},
    {"target": "mark-100.end_angle", "expression": "turn*pi/180+1.7453"},
    {"target": "mark-110.start_angle", "expression": "turn*pi/180+1.9199"},
    {"target": "mark-110.end_angle", "expression": "turn*pi/180+1.9199"},
    {"target": "mark-120.start_angle", "expression": "turn*pi/180+2.0944"},
    {"target": "mark-120.end_angle", "expression": "turn*pi/180+2.0944"},
    {"target": "mark-130.start_angle", "expression": "turn*pi/180+2.2689"},
    {"target": "mark-130.end_angle", "expression": "turn*pi/180+2.2689"},
    {"target": "mark-140.start_angle", "expression": "turn*pi/180+2.4435"},
    {"target": "mark-140.end_angle", "expression": "turn*pi/180+2.4435"},
    {"target": "mark-150.start_angle", "expression": "turn*pi/180+2.618"},
    {"target": "mark-150.end_angle", "expression": "turn*pi/180+2.618"},
    {"target": "mark-160.start_angle", "expression": "turn*pi/180+2.7925"},
    {"target": "mark-160.end_angle", "expression": "turn*pi/180+2.7925"},
    {"target": "mark-170.start_angle", "expression": "turn*pi/180+2.9671"},
    {"target": "mark-170.end_angle", "expression": "turn*pi/180+2.9671"},
    {"target": "mark-180.start_angle", "expression": "turn*pi/180+3.1416"},
    {"target": "mark-180.end_angle", "expression": "turn*pi/180+3.1416"},
    {"target": "inner-180.start_angle", "expression": "turn*pi/180+0.0"},
    {"target": "inner-180.end_angle", "expression": "turn*pi/180+0.0"},
    {"target": "inner-150.start_angle", "expression": "turn*pi/180+0.5236"},
    {"target": "inner-150.end_angle", "expression": "turn*pi/180+0.5236"},
    {"target": "inner-120.start_angle", "expression": "turn*pi/180+1.0472"},
    {"target": "inner-120.end_angle", "expression": "turn*pi/180+1.0472"},
    {"target": "inner-90.start_angle", "expression": "turn*pi/180+1.5708"},
    {"target": "inner-90.end_angle", "expression": "turn*pi/180+1.5708"},
    {"target": "inner-60.start_angle", "expression": "turn*pi/180+2.0944"},
    {"target": "inner-60.end_angle", "expression": "turn*pi/180+2.0944"},
    {"target": "inner-30.start_angle", "expression": "turn*pi/180+2.618"},
    {"target": "inner-30.end_angle", "expression": "turn*pi/180+2.618"},
    {"target": "inner-0.start_angle", "expression": "turn*pi/180+3.1416"},
    {"target": "inner-0.end_angle", "expression": "turn*pi/180+3.1416"}
  ]
}
```

**Change.** `{"do": "animate", "variable": "move_x", "value": 0}`, then `{"do": "animate", "variable": "move_y", "value": 0}`, then `{"do": "animate", "variable": "turn", "value": 20}` lays the protractor on the angle: centre on the vertex, 0 mark on the lower ray. The upper ray then leaves the rim half-way between the 60 and 70 marks.

**Learner can move.** The dot at the 0 mark is a drag point: dragging it turns the protractor about its centre (`angle_control`, variable `turn`). Moving the protractor is two sliders (`move_x`, `move_y`). There is no drag that moves it.

**Rating: KIND.** The stand-in above uses 58 of the 64 bindings allowed on a card (schema, `bindings.maxItems`). It leans on a degenerate case: a filled arc whose start and end are equal draws one line from the rim to the centre, at 2 bindings a mark (board-view.ts 1288–1299, and the SVG rule that an arc with equal ends is dropped; not rendered here). A mark drawn as a short segment costs 4. The stand-in falls short of a protractor in three ways:
- No mark finer than 10°. Marks every 5° need 37 × 2 = 74 bindings on their own. Only multiples of 10° can be read, and the standard asks for whole degrees. The 65° angle here cannot be read.
- The second scale does not fit with a number at every mark: 19 more numbers × 2 = 38, which makes 82. Only every third number fits. Picking the scale that starts at 0 on the ray is the point of the need.
- The marks are full lines from the centre (a fan), not ticks at the rim, and they lie over the angle's rays near the vertex.

**Addition to the kind, one line:** a protractor part (semicircle, 1° and 10° ticks, inner and outer numbers) whose centre and turn are bindable and draggable; a general "move and turn this group of parts" with a higher binding cap would also do it.

This is the one borderline rating. If a 10° fan with one full scale is enough, and the angles are kept to multiples of 10°, it is RECIPE with a trick.

**Could mislead.** Each number sits just outside the end of its mark (board-view.ts 1299) and goes round with the protractor. The inner numbers have no line of their own. The rays have no arrowheads. The grid and its numbers stay behind the figure.

## 2. Places on a grid map (5.G.A.2): FULL

**Object.** A first-quadrant grid, places plotted from their pairs, and a walk along the grid lines with the blocks counted.

Lesson variables: none.

First write (grid and one place), then one `revise` with the whole content again (the other places and the walk):

Content (`write`):

```json
{
  "title": "Town map",
  "axes": {"x": {"min": -0.5, "max": 9.5, "label": "blocks east"}, "y": {"min": -0.5, "max": 9.5, "label": "blocks north"}, "equal_scale": true},
  "points": [
    {"as": "library", "x": 3, "y": 2, "label": "library (3, 2)"}
  ]
}
```

Content of the last `revise`:

```json
{
  "title": "Town map",
  "axes": {"x": {"min": -0.5, "max": 9.5, "label": "blocks east"}, "y": {"min": -0.5, "max": 9.5, "label": "blocks north"}, "equal_scale": true},
  "points": [
    {"as": "library", "x": 3, "y": 2, "label": "library (3, 2)"},
    {"as": "park", "x": 3, "y": 8, "label": "park (3, 8)"},
    {"as": "pool", "x": 7, "y": 8, "label": "pool (7, 8)"}
  ],
  "segments": [
    {"as": "walk-1", "from": "library", "to": "park", "label": "6 blocks"},
    {"as": "walk-2", "from": "park", "to": "pool", "label": "4 blocks"}
  ]
}
```

**Change.** Each new place or piece of the walk is one `revise` that carries the whole content. Nothing here is bound, so `revise` is safe.

**Learner can move.** Nothing in this content. A walker point bound to a variable (`walker.y` = `2+walk`) would give a slider that walks it. It must be written when the card is created, and then the card cannot be revised (see the revise rule above).

**Rating: FULL.** Points, labels and segments are plain numbers. A model can write this directly.

**Could mislead.** With this 10-unit range the grid numbers come every 2 and the odd lines are fainter and unnumbered, so x = 3 is an unnumbered line (y = 2 and y = 8 are numbered). With an 11-unit range (0 to 10 with margins) the x numbers change to 0, 5, 10 while y stays 0, 2, 4 … (ported tick rule; x needs 42 px between numbers, y 34 px). The author cannot set the step. A place label (up-right of the dot) can run into a walk label. The walk has no arrowheads.

## 3. Sketching a graph from a story (8.F.B.5): FULL

**Object.** A time-distance grid, a start point and three straight pieces: walks (rising), waits (flat), runs home (falling, steeper).

Lesson variables:

```json
[
  {"as": "walk_minutes", "initial": 4, "min": 1, "max": 5.5, "label": "minutes walking", "unit": "min", "control": {"kind": "slider", "step": 0.5}},
  {"as": "run_minutes", "initial": 2, "min": 0.5, "max": 4, "label": "minutes running", "unit": "min", "control": {"kind": "slider", "step": 0.5}}
]
```

Content (`write`):

```json
{
  "title": "Walk to the shop, wait, run home",
  "axes": {"x": {"min": -0.5, "max": 10.5, "label": "time (min)"}, "y": {"min": -0.5, "max": 6.5, "label": "distance from home (blocks)"}, "equal_scale": true},
  "points": [
    {"as": "start", "x": 0, "y": 0, "label": "start"},
    {"as": "at-shop", "x": 4, "y": 4},
    {"as": "leaves-shop", "x": 6, "y": 4},
    {"as": "home", "x": 8, "y": 0}
  ],
  "segments": [
    {"as": "walks", "from": "start", "to": "at-shop", "label": "walks"},
    {"as": "waits", "from": "at-shop", "to": "leaves-shop", "label": "waits"},
    {"as": "runs", "from": "leaves-shop", "to": "home", "label": "runs"}
  ],
  "bindings": [
    {"target": "at-shop.x", "expression": "walk_minutes"},
    {"target": "home.x", "expression": "6+run_minutes"}
  ]
}
```

**Change.** `{"do": "animate", "variable": "run_minutes", "value": 1}` makes the last piece steeper (running faster). `walk_minutes` does the same for the first piece. To build the graph piece by piece instead, write only the start point and add one piece with each `revise`. A revised card no longer follows the sliders, so it is one or the other on one card.

**Learner can move.** Two sliders: minutes walking and minutes running. The corners themselves cannot be dragged.

**Rating: FULL.** Points, segments and two one-term bindings. A model can write this directly.

**Could mislead.** The scale is equal on both axes (schema: `equal_scale` is `const true`), so one minute is as wide as one block is tall. That is fine for a sketch without real numbers. A story with real numbers of unlike size (600 m in 10 min) cannot be drawn. The grid numbers always show, though the sketch is about shape, not values.

## 4. Two angles and the side between: one triangle (7.G.A.2): RECIPE

**Object.** A base AB, a ray from each end at a set angle, the point C where the rays meet, and the triangle. The base can grow.

Lesson variables:

```json
[
  {"as": "base_length", "initial": 6, "min": 4, "max": 9, "label": "base", "unit": "cm", "control": {"kind": "slider", "step": 0.5}},
  {"as": "angle_a", "initial": 40, "min": 30, "max": 60, "label": "angle at A", "unit": "°", "control": {"kind": "slider", "step": 5}},
  {"as": "angle_b", "initial": 75, "min": 50, "max": 80, "label": "angle at B", "unit": "°", "control": {"kind": "slider", "step": 5}}
]
```

Content (`write`):

```json
{
  "title": "A base and two angles",
  "axes": {"x": {"min": -1, "max": 10, "label": ""}, "y": {"min": -1, "max": 12, "label": ""}, "equal_scale": true},
  "points": [
    {"as": "a", "x": 0, "y": 0, "label": "A"},
    {"as": "b", "x": 6, "y": 0, "label": "B"},
    {"as": "c", "x": 4.8986, "y": 4.1104, "label": "C"},
    {"as": "ray-a-end", "x": 30.6418, "y": 25.7115, "visible": false},
    {"as": "ray-b-end", "x": -4.3528, "y": 38.637, "visible": false},
    {"as": "handle-a", "x": 1.5321, "y": 1.2856, "interaction": {"kind": "angle_control", "variable": "angle_a", "center": "a"}}
  ],
  "polygons": [
    {"as": "triangle", "points": ["a", "b", "c"], "tone": "primary"}
  ],
  "segments": [
    {"as": "base", "from": "a", "to": "b", "label": "base"},
    {"as": "ray-a", "from": "a", "to": "ray-a-end", "style": "dashed"},
    {"as": "ray-b", "from": "b", "to": "ray-b-end", "style": "dashed"}
  ],
  "arcs": [
    {"as": "mark-a", "center": "a", "radius": 0.8, "start_angle": 0, "end_angle": 0.6981},
    {"as": "mark-b", "center": "b", "radius": 0.8, "start_angle": 1.8326, "end_angle": 3.1416}
  ],
  "bindings": [
    {"target": "b.x", "expression": "base_length"},
    {"target": "c.x", "expression": "base_length*sin(angle_b*pi/180)*cos(angle_a*pi/180)/sin(angle_a*pi/180+angle_b*pi/180)"},
    {"target": "c.y", "expression": "base_length*sin(angle_b*pi/180)*sin(angle_a*pi/180)/sin(angle_a*pi/180+angle_b*pi/180)"},
    {"target": "ray-a-end.x", "expression": "40*cos(angle_a*pi/180)"},
    {"target": "ray-a-end.y", "expression": "40*sin(angle_a*pi/180)"},
    {"target": "ray-b-end.x", "expression": "base_length-40*cos(angle_b*pi/180)"},
    {"target": "ray-b-end.y", "expression": "40*sin(angle_b*pi/180)"},
    {"target": "handle-a.x", "expression": "2*cos(angle_a*pi/180)"},
    {"target": "handle-a.y", "expression": "2*sin(angle_a*pi/180)"},
    {"target": "mark-a.end_angle", "expression": "angle_a*pi/180"},
    {"target": "mark-b.start_angle", "expression": "pi-angle_b*pi/180"}
  ]
}
```

**Change.** `{"do": "animate", "variable": "base_length", "value": 9}`: B moves, C moves out, the triangle grows and both angle marks keep their size. Animating `angle_a` or `angle_b` turns a ray and moves C.

**Learner can move.** The dot on A's ray is a drag point: it turns that ray about A, and the slider shows the degrees. The angle at B and the base length are sliders only. B's ray cannot be a drag point that reads its own measure: `angle_control` reads counter-clockwise from the +x direction (board-view.ts 3868), so a 75° angle at B would read 105°.

**Rating: RECIPE.** Figure-specific. The builder must compute:
- the meeting point as a closed formula (`base·sin B·cos A / sin(A+B)`), since one binding cannot read another;
- the far ends of the rays (a long segment is cut at the frame, so it looks like a ray);
- the angle marks as arcs in radians;
- variable ranges that keep the rays meeting inside the frame. If A + B reaches 180° the formula is not finite and the lesson fails (core index.ts 3116–3131).

**Could mislead.** The angle marks carry no degree number: a bound label on a mark would show radians. Degrees are only on the sliders. There is no protractor (need 1). The rays have no arrowheads. The numbered grid stays behind the figure; here 1 grid unit is 1 cm, which helps.

## 5. Dilation from a centre (8.G.A.3, 8.G.A.4): FULL

**Object.** A triangle on a grid, the centre O, a dashed ray from O through each vertex, and the image triangle.

Lesson variables:

```json
[
  {"as": "scale_a", "initial": 1, "min": 0.5, "max": 2.5, "label": "A: times its distance from O", "control": {"kind": "slider", "step": 0.5}},
  {"as": "scale_b", "initial": 1, "min": 0.5, "max": 2.5, "label": "B: times its distance from O", "control": {"kind": "slider", "step": 0.5}},
  {"as": "scale_c", "initial": 1, "min": 0.5, "max": 2.5, "label": "C: times its distance from O", "control": {"kind": "slider", "step": 0.5}}
]
```

Content (`write`):

```json
{
  "title": "Dilation from O",
  "axes": {"x": {"min": -1, "max": 11}, "y": {"min": -1, "max": 8}, "equal_scale": true},
  "points": [
    {"as": "origin", "x": 0, "y": 0, "label": "O"},
    {"as": "a", "x": 2, "y": 1, "label": "A"},
    {"as": "a-image", "x": 2, "y": 1, "label": "A′"},
    {"as": "ray-a-end", "x": 20, "y": 10, "visible": false},
    {"as": "b", "x": 4, "y": 1, "label": "B"},
    {"as": "b-image", "x": 4, "y": 1, "label": "B′"},
    {"as": "ray-b-end", "x": 40, "y": 10, "visible": false},
    {"as": "c", "x": 3, "y": 3, "label": "C"},
    {"as": "c-image", "x": 3, "y": 3, "label": "C′"},
    {"as": "ray-c-end", "x": 30, "y": 30, "visible": false}
  ],
  "polygons": [
    {"as": "triangle", "points": ["a", "b", "c"], "tone": "primary"},
    {"as": "image", "points": ["a-image", "b-image", "c-image"], "tone": "accent"}
  ],
  "segments": [
    {"as": "ray-a", "from": "origin", "to": "ray-a-end", "style": "dashed"},
    {"as": "ray-b", "from": "origin", "to": "ray-b-end", "style": "dashed"},
    {"as": "ray-c", "from": "origin", "to": "ray-c-end", "style": "dashed"}
  ],
  "bindings": [
    {"target": "a-image.x", "expression": "2*scale_a"},
    {"target": "a-image.y", "expression": "1*scale_a"},
    {"target": "b-image.x", "expression": "4*scale_b"},
    {"target": "b-image.y", "expression": "1*scale_b"},
    {"target": "c-image.x", "expression": "3*scale_c"},
    {"target": "c-image.y", "expression": "3*scale_c"}
  ]
}
```

**Change.** `{"do": "animate", "variable": "scale_a", "value": 2}`, then `{"do": "animate", "variable": "scale_b", "value": 2}`, then `{"do": "animate", "variable": "scale_c", "value": 2}`: one vertex at a time moves out along its ray to twice its distance, and the image triangle follows. A value of 0.5 gives the half-size image.

**Learner can move.** Three sliders, one for each vertex (steps of 0.5). A vertex cannot be dragged along its ray.

**Rating: FULL.** Every binding is "coordinate × variable". A model can write this directly.

**Could mislead.** No side length is shown, so "the sides grow by k" is seen on the grid, not read as numbers. At the start (all scales 1) the image lies on the triangle and the labels A and A′ are drawn at the same spot. The rays have no arrowheads.

## 6. Plotting a table's pairs; a line from the origin (6.RP.A.3.a; 7.RP.A.2.a): FULL

**Object.** A first-quadrant grid with named axes, the table's three pairs as points, and a line from (0, 0) that can be turned.

Lesson variables:

```json
[
  {"as": "dollars_per_mile", "initial": 1, "min": 0, "max": 6, "label": "dollars for each mile", "control": {"kind": "slider", "step": 0.5}}
]
```

Content (`write`):

```json
{
  "title": "Taxi fare",
  "axes": {"x": {"min": -0.5, "max": 5.5, "label": "miles"}, "y": {"min": -0.5, "max": 11.2, "label": "dollars"}, "equal_scale": true},
  "points": [
    {"as": "origin", "x": 0, "y": 0, "visible": false},
    {"as": "pair-1", "x": 1, "y": 5, "label": "(1, 5)"},
    {"as": "pair-2", "x": 2, "y": 7, "label": "(2, 7)"},
    {"as": "pair-3", "x": 4, "y": 11, "label": "(4, 11)"},
    {"as": "line-end", "x": 6, "y": 6, "visible": false}
  ],
  "segments": [
    {"as": "line", "from": "origin", "to": "line-end"}
  ],
  "bindings": [
    {"target": "line-end.y", "expression": "6*dollars_per_mile"}
  ]
}
```

**Change.** `{"do": "animate", "variable": "dollars_per_mile", "value": 5}`: the line turns until it passes through (1, 5). The points (2, 7) and (4, 11) then sit clearly off it. To plot the pairs one at a time, use `revise` before the line is needed; a revised card loses the binding, so the line must then be drawn by `revise` too.

**Learner can move.** One slider (dollars for each mile). A drag is also possible: a dot on the line with `angle_control` about the origin, but it reads the angle, not the rate.

**Rating: FULL.** Points, one segment and one one-term binding. A model can write this directly. It holds only for tables whose two quantities are of like size:
- `equal_scale` is forced. For these numbers the picture is 126 px wide in a 404 px card. A table such as (1, 60), (2, 120) cannot be drawn at all; that needs the `plot` kind. Someone has to check the sizes and send the others to `plot`.
- The range has to be fitted to the tick rule, as in needs 2 and 13. With the natural ranges (x −0.5 to 5.5, y −1 to 13) the x axis gets numbers at 0 and 5 only and no unit lines, so 1, 2 and 4 miles have no grid line. Cutting y to −0.5 to 11.2, as above, gives numbers every 2 and faint unit lines on both axes.

**Could mislead.** The picture is a narrow, steep strip: equal scale makes "5 dollars a mile" look almost vertical. The line stops at the frame without an arrowhead.

## 7. Plotting a function from its formula (HSF-IF.C.7; HSA-REI.D.10): NO

**Object.** The points of a table for y = x² − 2x − 3, then the curve through them.

Lesson variables: none.

Content (`write`):

```json
{
  "title": "y = x² − 2x − 3",
  "axes": {"x": {"min": -3, "max": 5}, "y": {"min": -5, "max": 6}, "equal_scale": true},
  "points": [
    {"as": "p0", "x": -2, "y": 5, "label": "(-2, 5)"},
    {"as": "p1", "x": -1, "y": 0, "label": "(-1, 0)"},
    {"as": "p2", "x": 0, "y": -3, "label": "(0, -3)"},
    {"as": "p3", "x": 1, "y": -4, "label": "(1, -4)"},
    {"as": "p4", "x": 2, "y": -3, "label": "(2, -3)"},
    {"as": "p5", "x": 3, "y": 0, "label": "(3, 0)"},
    {"as": "p6", "x": 4, "y": 5, "label": "(4, 5)"}
  ],
  "segments": [
    {"as": "join-0", "from": "p0", "to": "p1"},
    {"as": "join-1", "from": "p1", "to": "p2"},
    {"as": "join-2", "from": "p2", "to": "p3"},
    {"as": "join-3", "from": "p3", "to": "p4"},
    {"as": "join-4", "from": "p4", "to": "p5"},
    {"as": "join-5", "from": "p5", "to": "p6"}
  ]
}
```

**Change.** Points can be added one at a time with `revise`. The curve cannot be drawn.

**Learner can move.** Nothing.

**Rating: NO.** This needs the `plot` kind. `plot` draws a curve from a formula (`curves[].expression`), points, and its own scale on each axis (checked in core `validatePlotContent` and the example `learner-taught-slope-v2`).

The `geometry` kind has no curve: only straight segments and circular arcs (board-view.ts 1266–1301). Joining the table's points with segments, as above, draws a parabola with corners. A builder could sample 40 short segments, but that is a fixed fake curve. For y = 2ˣ on −2 to 4 the y axis must reach 16; with equal scale the picture is 82 px wide.

**Could mislead.** Straight joins between plotted points teach the wrong shape.

## 8. Adding angles by stacking triangles (HSF-TF.C.9): RECIPE

**Object.** A right triangle with angle α at O, a second right triangle with hypotenuse 1 and angle β, a rectangle round them, and the right side split into sin α cos β and cos α sin β. Here α = 35° and β = 25°.

Lesson variables:

```json
[
  {"as": "stack", "initial": 0, "min": 0, "max": 1, "label": "stack the second triangle", "control": {"kind": "slider", "step": 0.01}}
]
```

Content (`write`):

```json
{
  "title": "Stacking two right triangles",
  "axes": {"x": {"min": -0.2, "max": 2.3, "label": ""}, "y": {"min": -0.15, "max": 1.05, "label": ""}, "equal_scale": true},
  "points": [
    {"as": "o", "x": 0, "y": 0, "label": "O"},
    {"as": "foot", "x": 0.7424, "y": 0},
    {"as": "p", "x": 0.7424, "y": 0.5198},
    {"as": "top-right", "x": 0.7424, "y": 0.866, "visible": false},
    {"as": "top-left", "x": 0, "y": 0.866, "visible": false},
    {"as": "corner-1", "x": 0.6924, "y": 0, "visible": false},
    {"as": "corner-2", "x": 0.6924, "y": 0.05, "visible": false},
    {"as": "corner-3", "x": 0.7424, "y": 0.05, "visible": false},
    {"as": "second-o", "x": 1.3, "y": 0, "visible": false},
    {"as": "second-p", "x": 2.2063, "y": 0, "visible": false},
    {"as": "second-q", "x": 2.2063, "y": 0.4226, "label": "Q"}
  ],
  "polygons": [
    {"as": "first", "points": ["o", "foot", "p"], "tone": "primary"},
    {"as": "second", "points": ["second-o", "second-p", "second-q"], "label": "hypotenuse 1", "tone": "accent"}
  ],
  "segments": [
    {"as": "lower-piece", "from": "foot", "to": "p", "label": "sin α cos β"},
    {"as": "upper-piece", "from": "p", "to": "top-right", "label": "cos α sin β", "style": "projection"},
    {"as": "top", "from": "top-left", "to": "top-right", "style": "dashed"},
    {"as": "left", "from": "o", "to": "top-left", "label": "sin(α + β)", "style": "dashed"},
    {"as": "corner-a", "from": "corner-1", "to": "corner-2"},
    {"as": "corner-b", "from": "corner-2", "to": "corner-3"}
  ],
  "arcs": [
    {"as": "mark-alpha", "center": "o", "radius": 0.2, "start_angle": 0, "end_angle": 0.6109, "label": "α"},
    {"as": "mark-beta", "center": "second-o", "radius": 0.3, "start_angle": 0, "end_angle": 0.4363, "label": "β"}
  ],
  "bindings": [
    {"target": "second-o.x", "expression": "1.3*(1-stack)+0*cos(0.6109*stack)-0*sin(0.6109*stack)"},
    {"target": "second-o.y", "expression": "0*sin(0.6109*stack)+0*cos(0.6109*stack)"},
    {"target": "second-p.x", "expression": "1.3*(1-stack)+0.9063*cos(0.6109*stack)-0*sin(0.6109*stack)"},
    {"target": "second-p.y", "expression": "0.9063*sin(0.6109*stack)+0*cos(0.6109*stack)"},
    {"target": "second-q.x", "expression": "1.3*(1-stack)+0.9063*cos(0.6109*stack)-0.4226*sin(0.6109*stack)"},
    {"target": "second-q.y", "expression": "0.9063*sin(0.6109*stack)+0.4226*cos(0.6109*stack)"},
    {"target": "mark-beta.start_angle", "expression": "0.6109*stack"},
    {"target": "mark-beta.end_angle", "expression": "0.6109*stack+0.4363"}
  ]
}
```

**Change.** `{"do": "animate", "variable": "stack", "value": 1}`: the second triangle slides and turns from lying flat on the right onto the first triangle's hypotenuse. Its top corner Q lands on the rectangle's top edge at (cos 60°, sin 60°) (checked in the reducer: 0.5, 0.866).

**Learner can move.** One slider (`stack`).

**Rating: RECIPE.** Figure-specific. The builder must compute every vertex from α and β, the slide-and-turn expressions for the three moving corners (the same pattern as `buildGeometricRearrangement` in geometry.ts 348–359), the right-angle mark from two short segments, and all angles in radians. To let α and β change too, every coordinate would be bound to them; that fits in the expression language but is not written here.

**Could mislead.** The two piece labels are fixed text and are on show before the triangle is stacked: a part's visibility cannot be bound. Labels are plain text, not typeset maths. The label "hypotenuse 1" is drawn at the triangle's middle, not along the hypotenuse (board-view.ts 1202–1217). The moving triangle has no right-angle mark (6 more bindings). The grid numbers 0, 0.5, 1 stay behind the figure.

## 9. Three parts fix a triangle: SSS, SAS, ASA (HSG.CO.B.8): RECIPE

**Object.** Written in full for SSS: a base of 6, a stick of 5 hinged at A and a stick of 4 hinged at B, and the arc each stick's end can reach.

Lesson variables:

```json
[
  {"as": "swing_a", "initial": 75, "min": 0, "max": 180, "label": "stick at A", "unit": "°"},
  {"as": "swing_b", "initial": 100, "min": 0, "max": 180, "label": "stick at B", "unit": "°"}
]
```

Content (`write`):

```json
{
  "title": "Three sides: swing the two sticks until their ends meet",
  "axes": {"x": {"min": -5.5, "max": 10.5, "label": ""}, "y": {"min": -1, "max": 6, "label": ""}, "equal_scale": true},
  "points": [
    {"as": "a", "x": 0, "y": 0, "label": "A"},
    {"as": "b", "x": 6, "y": 0, "label": "B"},
    {"as": "end-a", "x": 1.2941, "y": 4.8296, "interaction": {"kind": "angle_control", "variable": "swing_a", "center": "a"}},
    {"as": "end-b", "x": 5.3054, "y": 3.9392, "interaction": {"kind": "angle_control", "variable": "swing_b", "center": "b"}}
  ],
  "segments": [
    {"as": "base", "from": "a", "to": "b", "label": "6"},
    {"as": "stick-a", "from": "a", "to": "end-a", "label": "5"},
    {"as": "stick-b", "from": "b", "to": "end-b", "label": "4"}
  ],
  "arcs": [
    {"as": "reach-a", "center": "a", "radius": 5, "start_angle": 0, "end_angle": 3.1416},
    {"as": "reach-b", "center": "b", "radius": 4, "start_angle": 0, "end_angle": 3.1416}
  ],
  "bindings": [
    {"target": "end-a.x", "expression": "5*cos(swing_a*pi/180)"},
    {"target": "end-a.y", "expression": "5*sin(swing_a*pi/180)"},
    {"target": "end-b.x", "expression": "6+4*cos(swing_b*pi/180)"},
    {"target": "end-b.y", "expression": "4*sin(swing_b*pi/180)"}
  ]
}
```

**Change.** `{"do": "animate", "variable": "swing_a", "value": 41.4096}`, then `{"do": "animate", "variable": "swing_b", "value": 124.2289}`: the two ends meet at (3.75, 3.307) (checked in the reducer). The other cases use the same parts. SAS: one ray turned at A, the side as a fixed length along it, and a segment from its end to B. ASA: the content of need 4. Carrying the built triangle onto a given one: bind its three corners to slide, turn and flip variables, as in need 8.

**Learner can move.** The learner drags each stick's end round its hinge. This is the one drag the kind has, and it fits. The carry-over step would be sliders only (slide x, slide y, turn, flip). In the SAS and ASA cases an angle at B has the problem of need 4: the drag reads it from the +x direction, not from the base.

**Rating: RECIPE.** Figure-specific. The builder must compute the meeting angles (cosine rule), the bindings for each of the three cases, and the slide-turn-flip expressions for the carry-over.

**Could mislead.** The drag has no snap, so the learner's two ends meet only by eye, and nothing marks the triangle as closed (no fill can be switched on by a binding). The range 0° to 180° keeps both sticks above the base, so the mirror triangle below cannot be tried. The numbered grid lets the child read lengths, though the need says "nothing else measured".

## 10. An equilateral triangle, a square and a regular hexagon in a circle (HSG.CO.D.13): RECIPE

**Object.** A circle with its centre; a compass set to the radius, stepped round the circle; then the hexagon and the triangle on the six points. For the square, a diameter and its perpendicular bisector.

Lesson variables:

```json
[
  {"as": "swing", "initial": 160, "min": 90, "max": 180, "label": "compass swing", "unit": "°"}
]
```

First write (step one: the compass at the start point), then a `revise` (the finished stepping), then a second card for the square:

Content (`write`):

```json
{
  "title": "Stepping the compass round the circle",
  "axes": {"x": {"min": -3.6, "max": 3.6, "label": ""}, "y": {"min": -2.5, "max": 2.5, "label": ""}, "equal_scale": true},
  "points": [
    {"as": "centre", "x": 0, "y": 0, "label": "O"},
    {"as": "p0", "x": 2, "y": 0, "label": "start"},
    {"as": "pencil", "x": 0.1206, "y": 0.684, "interaction": {"kind": "angle_control", "variable": "swing", "center": "p0"}}
  ],
  "circles": [
    {"as": "circle", "center": "centre", "radius": 2}
  ],
  "segments": [
    {"as": "compass", "from": "p0", "to": "pencil", "style": "dashed", "label": "same as radius"}
  ],
  "arcs": [
    {"as": "mark-0", "center": "p0", "radius": 2, "start_angle": 2.7925, "end_angle": 2.7925}
  ],
  "bindings": [
    {"target": "pencil.x", "expression": "2+2*cos(swing*pi/180)"},
    {"target": "pencil.y", "expression": "2*sin(swing*pi/180)"},
    {"target": "mark-0.start_angle", "expression": "swing*pi/180"}
  ]
}
```

Content of the last `revise`:

```json
{
  "title": "Six steps bring the compass back to the start",
  "axes": {"x": {"min": -3.6, "max": 3.6, "label": ""}, "y": {"min": -2.5, "max": 2.5, "label": ""}, "equal_scale": true},
  "points": [
    {"as": "centre", "x": 0, "y": 0, "label": "O"},
    {"as": "p0", "x": 2.0, "y": 0.0},
    {"as": "p1", "x": 1.0, "y": 1.7321},
    {"as": "p2", "x": -1.0, "y": 1.7321},
    {"as": "p3", "x": -2.0, "y": 0.0},
    {"as": "p4", "x": -1.0, "y": -1.7321},
    {"as": "p5", "x": 1.0, "y": -1.7321}
  ],
  "polygons": [
    {"as": "hexagon", "points": ["p0", "p1", "p2", "p3", "p4", "p5"], "tone": "primary"},
    {"as": "triangle", "points": ["p0", "p2", "p4"], "tone": "accent"}
  ],
  "circles": [
    {"as": "circle", "center": "centre", "radius": 2}
  ],
  "arcs": [
    {"as": "mark-0", "center": "p0", "radius": 2, "start_angle": 1.8944, "end_angle": 2.2944},
    {"as": "mark-1", "center": "p1", "radius": 2, "start_angle": 2.9416, "end_angle": 3.3416},
    {"as": "mark-2", "center": "p2", "radius": 2, "start_angle": 3.9888, "end_angle": 4.3888},
    {"as": "mark-3", "center": "p3", "radius": 2, "start_angle": 5.036, "end_angle": 5.436},
    {"as": "mark-4", "center": "p4", "radius": 2, "start_angle": 6.0832, "end_angle": 6.4832},
    {"as": "mark-5", "center": "p5", "radius": 2, "start_angle": 7.1304, "end_angle": 7.5304}
  ]
}
```

Second card (`write`), the square:

```json
{
  "title": "A diameter and its perpendicular bisector",
  "axes": {"x": {"min": -3.6, "max": 3.6, "label": ""}, "y": {"min": -2.5, "max": 2.5, "label": ""}, "equal_scale": true},
  "points": [
    {"as": "centre", "x": 0, "y": 0, "label": "O"},
    {"as": "east", "x": 2, "y": 0},
    {"as": "west", "x": -2, "y": 0},
    {"as": "north", "x": 0, "y": 2},
    {"as": "south", "x": 0, "y": -2}
  ],
  "circles": [
    {"as": "circle", "center": "centre", "radius": 2}
  ],
  "regular_polygons": [
    {"as": "square", "center": "centre", "radius": 2, "sides": 4, "relation": "inscribed", "tone": "secondary"}
  ],
  "segments": [
    {"as": "diameter", "from": "west", "to": "east"},
    {"as": "bisector", "from": "south", "to": "north", "style": "dashed"}
  ]
}
```

**Change.** `{"do": "animate", "variable": "swing", "value": 120}`: the pencil swings until it meets the circle at the next point, and an arc shows its path. Each later step is one `revise` that adds a point and a compass mark. The last `revise` is shown below.

**Learner can move.** The learner drags the pencil round the compass point (`angle_control` about the start point). After the first `revise` the card is fixed. A live swing for each of the six steps would need six variables, all written when the card is created.

**Rating: RECIPE.** General helper. The builder must compute the six points on the circle, the compass marks as arcs in radians, and the order of the steps. The square is direct (`regular_polygons`, `sides: 4`; its first corner is at angle 0, `core/src/regular-polygon.ts` 15–18, so the corners are the ends of the diameter and the bisector).

**Could mislead.** The compass is a dashed segment of fixed length, not a tool: the child cannot set a wrong width. Nothing snaps or lights when the pencil meets the circle. The grid and axis lines stay behind a compass-and-straightedge figure.

## 11. Solving a right triangle from a story (HSG.SRT.C.8): RECIPE

**Object.** A right triangle for "a 5 m ladder against a wall, 62° to the ground": the ladder and the angle marked as given, the wall marked "?".

Lesson variables: none.

Content (`write`):

```json
{
  "title": "A 5 m ladder against a wall",
  "axes": {"x": {"min": -1.5, "max": 5.5, "label": ""}, "y": {"min": -0.7, "max": 5.3, "label": ""}, "equal_scale": true},
  "points": [
    {"as": "foot", "x": 0, "y": 0},
    {"as": "wall-base", "x": 2.3474, "y": 0},
    {"as": "wall-top", "x": 2.3474, "y": 4.4147},
    {"as": "corner-1", "x": 2.0474, "y": 0, "visible": false},
    {"as": "corner-2", "x": 2.0474, "y": 0.3, "visible": false},
    {"as": "corner-3", "x": 2.3474, "y": 0.3, "visible": false}
  ],
  "polygons": [
    {"as": "triangle", "points": ["foot", "wall-base", "wall-top"], "tone": "neutral"}
  ],
  "segments": [
    {"as": "ground", "from": "foot", "to": "wall-base", "label": "ground"},
    {"as": "wall", "from": "wall-base", "to": "wall-top", "label": "wall ?"},
    {"as": "ladder", "from": "foot", "to": "wall-top", "label": "ladder 5 m"},
    {"as": "corner-a", "from": "corner-1", "to": "corner-2"},
    {"as": "corner-b", "from": "corner-2", "to": "corner-3"}
  ],
  "arcs": [
    {"as": "given-angle", "center": "foot", "radius": 0.8, "start_angle": 0, "end_angle": 1.0821, "label": "62°"}
  ]
}
```

**Change.** Nothing moves. The teacher points at one side at a time with `emphasize` on `figure#wall`, `figure#ladder`, `figure#ground` (the renderer draws emphasis on a single segment, board-view.ts 1274) and can `revise` the labels to "opposite", "adjacent", "hypotenuse".

**Learner can move.** Nothing. A tap on a side is not part of the kind.

**Rating: RECIPE.** General helper. The builder must compute the corners to scale from the angle and the side, the angle mark in radians, and the right-angle mark from two short segments.

**Could mislead.** The numbered grid lets the child read the wall's height (about 4.4) straight off the picture, which gives away the "?". The grid cannot be turned off. Drawing the triangle out of scale would hide the answer but mislead in another way. There is no picture of the scene, only labels. Side labels sit at a fixed offset from the middle of each side, so "ladder 5 m" may cross the ladder line (inferred from the offsets).

## 12. A quadrilateral in a circle: opposite angles fill a straight angle (HSG.C.A.3): RECIPE

**Object.** Four points on a circle joined into ABCD. A moves round the circle. The angles at B and D are marked, and copies of them are laid side by side at the right.

Lesson variables:

```json
[
  {"as": "turn", "initial": 70, "min": 30, "max": 150, "label": "A round the circle", "unit": "°"}
]
```

Content (`write`):

```json
{
  "title": "A quadrilateral in a circle",
  "axes": {"x": {"min": -2.7, "max": 5.3, "label": ""}, "y": {"min": -2.7, "max": 2.7, "label": ""}, "equal_scale": true},
  "points": [
    {"as": "centre", "x": 0, "y": 0, "visible": false},
    {"as": "a", "x": 0.684, "y": 1.8794, "label": "A", "interaction": {"kind": "angle_control", "variable": "turn", "center": "centre"}},
    {"as": "b", "x": 1.9696, "y": 0.3473, "label": "B"},
    {"as": "c", "x": -0.684, "y": -1.8794, "label": "C"},
    {"as": "d", "x": -1.9696, "y": 0.3473, "label": "D"},
    {"as": "copies", "x": 4, "y": -0.6, "visible": false},
    {"as": "read-b-at", "x": 2.6, "y": 0.9, "visible": false},
    {"as": "read-d-at", "x": -2.2, "y": 1.1, "visible": false}
  ],
  "polygons": [
    {"as": "quad", "points": ["a", "d", "c", "b"], "tone": "primary"}
  ],
  "circles": [
    {"as": "circle", "center": "centre", "radius": 2}
  ],
  "arcs": [
    {"as": "mark-d", "center": "d", "radius": 0.45, "start_angle": -1.0472, "end_angle": 0.5236},
    {"as": "mark-b", "center": "b", "radius": 0.45, "start_angle": 2.2689, "end_angle": 3.8397},
    {"as": "copy-d", "center": "copies", "radius": 1, "start_angle": 0, "end_angle": 1.5708, "filled": true, "label": "copy of D"},
    {"as": "copy-b", "center": "copies", "radius": 1, "start_angle": 1.5708, "end_angle": 3.1416, "filled": true, "label": "copy of B"},
    {"as": "read-d", "center": "read-d-at", "radius": 0, "start_angle": 0, "end_angle": 90.0},
    {"as": "read-b", "center": "read-b-at", "radius": 0, "start_angle": 0, "end_angle": 90.0}
  ],
  "bindings": [
    {"target": "a.x", "expression": "2*cos(turn*pi/180)"},
    {"target": "a.y", "expression": "2*sin(turn*pi/180)"},
    {"target": "mark-d.end_angle", "expression": "(turn/2-5)*pi/180"},
    {"target": "mark-b.start_angle", "expression": "(turn/2+95)*pi/180"},
    {"target": "copy-d.end_angle", "expression": "(turn+110)/2*pi/180"},
    {"target": "copy-b.start_angle", "expression": "(turn+110)/2*pi/180"},
    {"target": "read-d.radius", "expression": "0", "allow_zero": true},
    {"target": "read-d.end_angle", "expression": "(turn+110)/2", "label": {"precision": 0, "prefix": "D = ", "suffix": "°"}},
    {"target": "read-b.radius", "expression": "0", "allow_zero": true},
    {"target": "read-b.end_angle", "expression": "(250-turn)/2", "label": {"precision": 0, "prefix": "B = ", "suffix": "°"}}
  ]
}
```

**Change.** `{"do": "animate", "variable": "turn", "value": 130}`: A moves along the circle, the marks at B and D follow, the readouts go from 90° and 90° to 120° and 60° (checked in the reducer), and the two copies always fill a half circle.

**Learner can move.** The learner drags A round the circle. This is exactly the kind's drag. The range 30° to 150° keeps A between B and D.

**Rating: RECIPE.** Figure-specific. The builder must compute:
- the direction of each side as a formula in `turn`. The expression language has no two-argument arctangent, but for points on one circle the chord between angles p and q points along (p+q)/2 ± 90°, which is linear (checked against atan2 at four positions);
- the angle marks as arcs with bound ends, in radians;
- the two copies as filled sectors;
- the degree readouts. These use a trick: an arc of radius 0 (bound with `allow_zero`) draws only its label (board-view.ts 1284–1286), and a label on its angle binding shows any expression. It passed the core check. It is a degenerate case, not a documented feature.

**Could mislead.** Without the trick a label on an angle mark would show radians of one arm. The copies are drawn by formula, not traced from the figure, so the child has to trust that they are the same angles. Sector colours are set by the renderer (styles.css 459–460) and cannot match the marks. The marks at A and C are left out here (they stay 100° and 80°). The grid and axis lines stay behind the circle.

## 13. From the completed square to the circle (HSG.GPE.A.1): FULL

**Object.** Axes, the plotted point (7, −2), a centre that can be placed, and a circle whose radius can be stretched.

Lesson variables:

```json
[
  {"as": "centre_x", "initial": 0, "min": -3, "max": 8, "label": "centre: x", "control": {"kind": "slider", "step": 1}},
  {"as": "centre_y", "initial": 0, "min": -6, "max": 4, "label": "centre: y", "control": {"kind": "slider", "step": 1}},
  {"as": "radius", "initial": 1, "min": 0.5, "max": 6, "label": "radius", "control": {"kind": "slider", "step": 0.5}}
]
```

Content (`write`):

```json
{
  "title": "x² + y² − 6x + 4y − 3 = 0",
  "axes": {"x": {"min": -2, "max": 8}, "y": {"min": -7, "max": 3}, "equal_scale": true},
  "points": [
    {"as": "given", "x": 7, "y": -2, "label": "(7, −2)"},
    {"as": "centre", "x": 0, "y": 0, "label": "centre"}
  ],
  "circles": [
    {"as": "circle", "center": "centre", "radius": 1}
  ],
  "bindings": [
    {"target": "centre.x", "expression": "centre_x"},
    {"target": "centre.y", "expression": "centre_y"},
    {"target": "circle.radius", "expression": "radius", "label": {"precision": 1, "prefix": "r = "}}
  ]
}
```

**Change.** `{"do": "animate", "variable": "centre_x", "value": 3}`, then `{"do": "animate", "variable": "centre_y", "value": -2}`, then `{"do": "animate", "variable": "radius", "value": 4}`: the centre goes to (3, −2) and the circle grows until it passes through (7, −2). The circle's label follows as "r = 4".

**Learner can move.** Three sliders (centre x, centre y, radius). The centre cannot be dragged, and the circle cannot be stretched by drag.

**Rating: FULL.** Three plain bindings, the same shape as the existing `buildCoordinateCircle`. A model can write this directly.

**Could mislead.** The centre's label is fixed text: it cannot show "(3, −2)" as it moves, since a bound label shows one number. The two sliders show the numbers. Nothing marks the moment the circle passes through the point. Keep each axis to about 10 units: with the first ranges I tried (14 by 13 units) the x numbers came every 5, the y numbers every 2, and there were no unit lines.

## 14. A two-variable equation's graph is all its solutions (HSA.CED.A.2, HSA.REI.D.10): NO

**Object.** Axes for months and dollars, three plotted pairs of cost = 50 + 12 × months, and a test point that lights when its pair fits.

Lesson variables:

```json
[
  {"as": "test_months", "initial": 3, "min": 0, "max": 12, "label": "months", "control": {"kind": "slider", "step": 1}},
  {"as": "test_dollars", "initial": 120, "min": 0, "max": 200, "label": "dollars", "unit": "$", "control": {"kind": "slider", "step": 2}}
]
```

Content (`write`):

```json
{
  "title": "cost = 50 + 12 × months",
  "axes": {"x": {"min": -1, "max": 13, "label": "months"}, "y": {"min": -10, "max": 210, "label": "dollars"}, "equal_scale": true},
  "points": [
    {"as": "pair-0", "x": 0, "y": 50, "label": "(0, 50)"},
    {"as": "pair-5", "x": 5, "y": 110, "label": "(5, 110)"},
    {"as": "pair-10", "x": 10, "y": 170, "label": "(10, 170)"},
    {"as": "test", "x": 3, "y": 120, "label": "test"}
  ],
  "circles": [
    {"as": "light", "center": "test", "radius": 0}
  ],
  "bindings": [
    {"target": "test.x", "expression": "test_months"},
    {"target": "test.y", "expression": "test_dollars"},
    {"target": "light.radius", "expression": "4*(1-ceil(abs(test_dollars-50-12*test_months)/(abs(test_dollars-50-12*test_months)+0.5)-0.5))", "allow_zero": true}
  ]
}
```

**Change.** `{"do": "animate", "variable": "test_dollars", "value": 86}`: the test point moves to (3, 86) and the ring round it switches on (checked in the reducer: on at (3, 86), off at (3, 120)).

**Learner can move.** Two sliders (months, dollars). There is no free drag.

**Rating: NO.** This needs the `plot` kind (its own scale on each axis, a line from a formula, bound points). In `geometry`, `equal_scale` is `const true`: 14 units of months against 220 units of dollars gives a picture 16 px wide and 246 px tall. Squeezing the dollars to fit would need false numbers on the axis, because the renderer writes the tick numbers itself. The child also cannot label or scale the axes: axes are not bindable.

The "lights up" check itself does work in `geometry`: a circle whose radius is bound, with `allow_zero`, to an on/off expression built from `abs` and `ceil`.

**Could mislead.** Lit points do not stay lit, so "the lit points fill a line" cannot be shown.

## 15. Building a shape with given attributes (K.G.B.5; 1.G.A.1; 2.G.A.1): FULL

**Object.** Corners on a grid joined by sides; the third side does not reach the first corner, so there is a gap.

Lesson variables:

```json
[
  {"as": "gap", "initial": 1, "min": 0, "max": 2, "label": "gap", "control": {"kind": "slider", "step": 0.1}}
]
```

Content (`write`):

```json
{
  "title": "Closed, three sides?",
  "axes": {"x": {"min": -0.5, "max": 6.5, "label": ""}, "y": {"min": -0.5, "max": 5.5, "label": ""}, "equal_scale": true},
  "points": [
    {"as": "corner-1", "x": 1, "y": 1},
    {"as": "corner-2", "x": 5, "y": 1},
    {"as": "corner-3", "x": 3, "y": 4},
    {"as": "loose-end", "x": 2, "y": 1.5}
  ],
  "segments": [
    {"as": "side-1", "from": "corner-1", "to": "corner-2"},
    {"as": "side-2", "from": "corner-2", "to": "corner-3"},
    {"as": "side-3", "from": "corner-3", "to": "loose-end"}
  ],
  "bindings": [
    {"target": "loose-end.x", "expression": "1+gap"},
    {"target": "loose-end.y", "expression": "1+gap/2"}
  ]
}
```

**Change.** `{"do": "animate", "variable": "gap", "value": 0}`: the loose end moves to the first corner and the shape closes. Other shapes ("five angles", "four sides, no square corners") are a `revise` with other points and segments; a `revise` can also add a filled `polygons` entry once the shape is closed.

**Learner can move.** Only the `gap` slider. The child cannot place a corner, join two corners or drag a corner: the only drag turns a point about a centre. If the instrument must let a young child move a corner, this need becomes KIND (free point drag with snap to the grid).

**Rating: FULL.** Points, segments and two one-term bindings. A model can write this directly. The rating covers what the teacher shows and changes.

**Could mislead.** It is a line grid with numbers, not a dot grid, and the numbers cannot be removed. Corners and the loose end are the same red dot. Nothing marks the shape as closed.
