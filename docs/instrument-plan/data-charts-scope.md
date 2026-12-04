# Data charts: survey and scope note

Phase 2, step 2.1 of the [instrument plan](../INSTRUMENT_PLAN.md), written 2026-12-03. Based on OLL main `b78078e`, Coach main `417d0ac`, the needs map and the taxonomy's science topics. Nothing was built when it was written.

**Approved by the owner on 2026-12-03** ("Approved."), on the two choices put to them: the four chart types of decision 1, and option B of decision 2. Decisions 3 to 5 are existing plan rules (8.1.10, the program computes what it shows, example questions are the exit test) and needed no choice. Next: the OLL work and a test page with the 8 questions' charts, which the owner looks at before any Coach work.

**The concept it makes visible:** a list of numbers becomes a shape you can read. How much of each kind there is, where the values bunch and how far they spread, and how one quantity changes with another.

## Decisions for you

1. **The first version draws four chart types (recommended):**
   - a bar chart, which can also be drawn as a picture graph (rows of icons with a key such as "each stands for 5");
   - a dot plot, which the standards also call a line plot (marks stacked over a number line, whole numbers or fractions);
   - a scatter plot, with a straight line across it when the lesson asks for one;
   - a line graph (points joined in order, such as temperature over time).

   Histograms, box plots, split bars for two-way tables, pie charts and sampling pictures come later. Section "What the first version covers" has the counts.
2. **Where it is drawn (recommended: B).**
   - **A:** one new drawing kind for all four types.
   - **B:** a new drawing kind for the bar chart and the dot plot only. The scatter plot and the line graph use the plot kind that the function plot already uses.
   - **I checked B by drawing it.** Today's plot kind, with no change to the drawing kind or the player, draws the scatter plot, a line the learner tilts, the line of best fit and the line graph. "Can an existing drawing kind draw them?" has what was drawn and where the pictures are.
   - So under B half of the first version needs no new drawing. It still needs the usual parts of a component: a builder in OLL's shared plugin, a Coach component and a Jev line. It can be built and shown to you first.
   - **B's costs:** two looks side by side (the plot's look for two charts, a new look for the other two); and on the plot kind a chart cannot have both a slider and data that appears step by step (item 2 in that section). None of the 8 example questions needs both. Either way the lesson model sees one component.
3. **What the learner moves: sliders and steps only (recommended).**
   - A slider changes a value the lesson names (one bar, one dot, the line's tilt).
   - Data can appear one item at a time, a step of the lesson for each.
   - Dragging a dot or pulling a bar by hand is a new gesture (rule 8.1.10). I propose it as the first addition after you have seen lessons.
4. **Every number the chart shows is computed by the program.** The model writes the data and says what to show. It never types a mean, a median, an axis scale or the line of best fit. This is the same rule as the geometry drawing component's measured lengths.
5. **The 8 example questions below become the exit test** and do not change after the run.

## What needs it

### Math: 36 rows of the needs map

These are the rows whose "Candidate" cell begins with `data_charts`, in [math-needs-map/areas/](math-needs-map/areas/). The plan says about 35; the count is 36.

| What the row draws | Rows | Which |
|---|---|---|
| Dot plot or line plot, and what is built on one (mean as balance point, distance from the mean, an outlier, two groups, many samples) | 15 | K–2 #15; 3–5 #8; 6–8 #33, #36, #37, #39, #41, #42; HS #49, #52, #53, #54, #64, #65, #72 |
| Scatter plot (pairs, a line of fit, slope in context, a curved model, residuals, correlation) | 7 | 6–8 #49, #50, #51; HS #58, #59, #60, #61 |
| Bar graph (single-unit scale, scaled, choosing the scale and origin) | 3 | K–2 #16; 3–5 #6; HS number #4 |
| Picture graph (and sorting objects into bins) | 3 | K–2 #3, #8; 3–5 #5 |
| Histogram (and a normal curve over one) | 3 | 6–8 #34; HS #50, #55 |
| Box plot | 2 | 6–8 #38; HS #51 |
| Bars split by share, for a two-way table | 2 | 6–8 #53; HS #57 |
| Towers of cubes levelled to the mean | 1 | 6–8 #35 |

By band: K–2 4, grades 3–5 3, grades 6–8 13, high school 16.

### Science: the key pictures of the taxonomy's science topics

The Marble taxonomy (the plan's coverage list, section 5.1) has a teaching note for 549 of its 560 science topics. 181 of their key pictures contain a chart word. I read all 181: 90 are charts of data, in 74 topics. The other 91 are not (comparison charts of words, flowcharts, photographs, or the word used in another sense).

| Chart | Key pictures | Science topics | Topics by start age (5–7, 8–10, 11–13) |
|---|---|---|---|
| Line graph (a quantity over time, or against another) | 35 | 35 | 2, 14, 19 |
| Bar chart | 16 | 15 | 5, 4, 6 |
| Tally chart | 12 | 12 | 7, 3, 2 |
| Scatter plot or line of best fit | 11 | 10 | 1, 3, 6 |
| A graph, type not said | 7 | 7 | 0, 4, 3 |
| Pictogram | 4 | 4 | 3, 1, 0 |
| Dot plot | 4 | 4 | 0, 3, 1 |
| Histogram | 3 | 2 | 0, 0, 2 |
| Pie chart, stacked chart | 2 | 2 | 0, 1, 1 |
| Choosing the chart type or the axes | 4 | 3 | 1, 1, 1 |

- A key picture that names two charts ("a bar chart or pictogram") is counted in both rows.
- The four types of decision 1 appear in 60 of the 74 topics.
- A results table is listed more often than any chart: 88 key pictures in 82 topics. That number is a word search, not a reading. A generated lesson cannot write a table today, because Coach's lesson model can create only math lines, notes and pictures. That is a separate gap and not part of this note.

So math leans on the dot plot and the scatter plot, and science leans on the line graph and the bar chart. The four types of decision 1 are the union of the two. The tally chart is the largest thing left out; it is closer to a table than to a chart.

## Can an existing drawing kind draw them?

I checked each kind in OLL: `validatePlotContent` in `packages/core/src/index.ts`, `drawPlot` and `drawGeometry` in `packages/web-runtime/src/board-view.ts`, and the number line in `packages/plugin-math/src/number-line.ts`. For the plot kind I also wrote the charts of questions 4, 5 and 8 as plot content, passed them through OLL's lesson check and drew them in the player (free; the files are in the handoff folder, `runs/data-charts/plot-check-2026-12-03/`).

| Chart | Existing kind | Verdict |
|---|---|---|
| Scatter plot | `plot`: separate points on number axes; no limit on their number in the lesson check (60 passed) | Draws it today |
| A line the learner tilts across it | `plot`: a curve `m*x + b` with m and b on sliders | Draws it today |
| Line of best fit | `plot`: the program works out the line and writes it as a curve. When a data value is on a slider the line follows it, because the best-fit slope and height are plain arithmetic in that value | Draws it today |
| Slope triangle on the line | Dropped in the code review of OLL #147 (2026-12-03): its two marks read as data points, could leave the frame and pointed at sliders the chart may not have. The line's legend gives its equation instead (`line of best fit（y = 2.71x − 0.3）`) | Not drawn |
| Line graph | `plot`: straight pieces between neighbouring points, written as one function in pieces (the function plot's piecewise curves) | Draws it today |
| Bar chart | `geometry` can draw filled rectangles, but both axes must use one unit length, ticks cannot carry category names, and there are four fixed colours. `plot` has no bar | New kind |
| Picture graph | Nothing repeats an icon in rows | New kind |
| Dot plot | The number line draws every mark on the line; none can stack | New kind |
| Histogram, box plot | Nothing | New kind, later |

**What was drawn** (each passed OLL's lesson check and played to the end in the player with no page error):

- Question 4: 8 points and a line on two sliders, tilted and lifted.
- Question 4 again with the last score on a slider, moved from 88 down to 60: the point moves and the line of best fit follows it (`q4-best-fit-value-on-slider.png`).
- Question 5: the heating curve, 8 points joined by 7 pieces (`q5-heating-all.png`); and the same chart growing from 2 readings to 8, one step each.
- Question 8: the line of best fit through 5 points, with the slope triangle and its Δx and Δy on the line (`q8-density-fit-with-slope-triangle.png`).
- A line graph of 16 points, the most the note allows (`line-graph-16-points.png`).

The pictures are on your machine in `handoff-math-expressiveness/runs/data-charts/plot-check-2026-12-03/`. They are not in this pull request, because a note is one file.

**What the plot kind cannot do for these two charts (each one run, not only read):**

1. **Points cannot appear with a slider.** Only a point's x and y can follow a lesson number.
2. **Data can appear step by step only on a chart that has no slider.** A later step rewrites the chart with one more reading. OLL refuses that rewrite when the chart has a slider ("only a geometry card is revised with its bindings"), and Coach has the same rule for a rewritten card. The geometry drawing component got past this with an addition to the geometry kind (decision 0030, amendment 1); the plot kind has none.
   - Questions 5 and 6 add points step by step and have no slider. Questions 3 and 4 have a slider and show all their data at once. So the 8 questions fit.
3. **Axis ticks are numbers only.** A line graph over months has to number them 1 to 12; it cannot print "Jan".
4. **Points cannot be dragged** (decision 3).
5. **A trap for the builder:** a plot point marked hidden passes the lesson check and is drawn anyway (6 points marked hidden, 8 drawn). The component must not rely on it.

**The effect of B on the other components that use the plot kind: none in the first version.** Four components write a plot: the function plot, the unit circle, the spring and the constant-speed motion. B adds one optional field to the plot kind (OLL #147, after its code review): a curve may say `legend: false`, so a line graph's pieces are not listed with their formulas (player 0.25.0). None of the four writes that field, so their lessons and requests do not change, and content without it draws as before. If you later want a chart with both a slider and data that appears step by step, points that appear with a slider, or month names on an axis, each is an addition to the plot kind, and its effect on these four is shown to you before it is built.

**Overlap with the function plot.** Needs-map rows 50 and 51 (a line of fit; slope and intercept in context) name the function plot's sliders and slope triangle as "a weak stand-in" today, because the function plot takes at most 2 points. Under B the chart reuses the same line with the data points added, so the two components draw the same line the same way (the chart has no slope triangle: see the table above).

A new drawing kind for the bar chart and the dot plot needs an OLL decision record (the next number is 0031).

## What the model writes

- **The chart type**, a named input: bar, picture, dot, scatter or line. It is never inferred from the data.
- **The data**, in the one shape its type needs:
  - bar and picture: up to 12 rows of a name and a value;
  - dot: up to 30 values;
  - scatter and line: up to 16 pairs.
- **The axis names and the unit** ("hours", "mm").
- **For a picture graph:** what one icon stands for (1, 2, 5 or 10). The program draws the key.
- **What to show**, each a named input: the mean, the median, the line of best fit, a line the learner tilts, the values on the bars.
- **Which values move:** a value written as a lesson number (n1) follows that number's slider, as in the function plot and the geometry drawing component.
- **When data appears:** all at once, or one item for each step of the lesson. It is not tied to a slider (the plot kind cannot do that; see above).

The program chooses the scale, the tick step and the layout. A value between two grid lines lands between them.

## What the learner moves

- A slider for each lesson number: one data value (push one reading far out and watch the mean move while the median stays), or the tilt and height of a line across a scatter plot.
- Steps that add data one item at a time.
- The model never names a control (rule 8.1.7).

## What the first version covers

By the instrument test (can the teacher show the object and change it):

- **About 14 of the 36 math rows:** the picture graphs, bar graphs and line plots of grades K to 5 (6 rows), the dot plot and the outlier (4), and the scatter plot, the line of fit and its slope (4).
- **Not yet, and what would add them:**
  - histogram and box plot: 5 rows;
  - two data sets on one scale: 2 rows;
  - bars split by share: 2 rows;
  - the mean as a balance point, distances from the mean and levelling: 5 rows, which need parts drawn on top of a dot plot;
  - sampling again and again: 3 rows, which need the program to draw random samples;
  - a curved model, residuals, correlation, choosing the scale and origin, sorting into bins: 5 rows.
- **Science:** 60 of the 74 topics that list a chart of data. Left out: the tally chart (12 topics), the histogram (2), the pie chart and the stacked chart (1 each).

**By topic** (the first topic coverage count, step 1.7, 2026-12-03): 139 key pictures in 78 of the 514 math topics are waiting for data charts, and none of the 120 key pictures of Data & Statistics is shown today. 45 of the 139 are, or include, a table or a tally chart, which this component does not draw.

## Size

The request can hold any three components only under 14,000 B of schema. The two largest today, the geometry drawing component and the 3D solids, come to 12,282 B together. As the third beside them the chart may add at most about 1,700 B. The place-value trade card takes 1,529 B in that place, and with it the three fit only after Coach's existing fallback, which drops the range limits on the first section's decimals to make the schema smaller. The function plot takes about 1,500 B. A chart with five types and three data shapes is close to that limit, so its size is measured before anything else in the build. If it is over, the data shapes are merged into one list of rows.

## Example questions

Written fresh from the standards. Overlap with the question set (Coach `case-overlap.mjs`): at most 0.17 with open questions and 0.10 with held-out ones, against bars of 0.20 and 0.15.

| # | Subject (standard) | Question | Chart | Moves |
|---|---|---|---|---|
| 1 | Math (2.MD.D.10) | Our class voted for a favorite fruit: 6 children chose apples, 9 chose bananas, 4 chose grapes and 7 chose oranges. Show the votes on a bar graph. How many more children chose bananas than grapes? | Bar chart, scale of 1 | Bars appear one at a time |
| 2 | Math (5.MD.B.2) | Ten bean seedlings were measured to the nearest quarter inch: 2, 2 1/4, 2 1/4, 2 1/2, 2 1/2, 2 1/2, 2 3/4, 3, 3 and 3 1/4 inches. Make a line plot of the heights. How much taller is the tallest seedling than the shortest? | Dot plot on a line marked in quarters | Marks appear one at a time |
| 3 | Math (6.SP.B.5) | 七位同学上周的阅读时间分别是 2、3、3、4、4、5、21 小时。平均数和中位数各是多少？为什么其中一个被 21 拉走了，另一个几乎没变？ | Dot plot with the mean and the median marked | A slider moves the largest value |
| 4 | Math (8.SP.A.1, A.2) | 八名同学每周练琴的小时数和考级分数是：(1, 62)、(2, 65)、(3, 71)、(4, 70)、(5, 78)、(6, 80)、(7, 85)、(8, 88)。把它们画成散点图。练琴时间和分数有什么关系？怎样画一条直线来概括这种趋势？ | Scatter plot with a line | Sliders tilt and lift the line |
| 5 | Physics and chemistry (NGSS MS-PS1-4) | 把一杯碎冰放在酒精灯上慢慢加热，每分钟记一次温度：−10、−5、0、0、0、0、6、14 ℃。画出温度随时间变化的折线图。为什么中间有一段温度一直是 0 ℃？ | Line graph | Points appear minute by minute |
| 6 | Biology (NGSS MS-LS2-1) | Rabbits were released on a small island and counted every spring: 20, 45, 90, 150, 160, 158. Graph the count year by year. Why does the population stop growing? | Line graph | Points appear year by year |
| 7 | Earth science (NGSS 3-ESS2-1) | A town recorded its rainfall for each month of one year, in millimetres: 12, 15, 30, 55, 90, 140, 160, 150, 80, 40, 20, 10. Show the year as a bar chart. Which season is the wettest, and how can you tell from the chart? | Bar chart, 12 bars, scaled | Nothing |
| 8 | Chemistry (NGSS MS-PS1-2, density) | Five pieces of the same metal were measured: 10 cm3 has a mass of 27 g, 20 cm3 has 54 g, 30 cm3 has 80 g, 40 cm3 has 109 g and 50 cm3 has 135 g. Plot mass against volume. What does the slope of the line through the points tell you about the metal? | Scatter plot with the line of best fit | Nothing, or a slider on the line |

## After your approval

Steps 1.2 to 1.6 of the plan apply, with the shared plugin in place of the math plugin. Under B the order is:

1. The scatter plot and the line graph: a builder in OLL's shared plugin that writes plot content (no new drawing, no decision record), then a Coach trial component, off by default, with the size check. A test page for you before the Coach work, as in phase 1.
2. The bar chart and the dot plot: the new drawing kind in OLL, with a browser check and decision record 0031, and its test page; then they join the same Coach component. The test page then holds all 8 questions' charts.
3. The Jev line and its before-and-after check, about 190 paid Jev calls, which needs your go-ahead.
4. One paid run of the 8 questions, which needs your go-ahead; then the objective checks and a review set for you.

**Exit test:** the same lines as phase 1, with the data chart in place of the geometry drawing component.

## Not in the first version

- Histograms, box plots, pie charts and bars split by share.
- Two data sets on one scale.
- Dragging a dot, a bar or a point by hand, and tapping to add a data point.
- Drawing random samples.
- A curved model over a scatter plot. The function plot draws curves, and whether the two join is a question for after your review.
