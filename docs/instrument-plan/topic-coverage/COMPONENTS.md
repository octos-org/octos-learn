# The components (frozen 2026-12-03, from Coach main 417d0ac and its switch-on pull request #241)

A component is an interactive picture a lesson can put on the board. The teacher (the lesson) sets its starting values
and can change them while talking; the learner can usually move a slider. **Only what is written here counts. Do not
assume a component can do more than its line says.**

Besides components, every lesson can always write text notes and formulas on the board. That is why a written
equation, a written calculation or a sentence is "not a picture" in the tagging rules: it needs no component.

## List A: the 24 components that were on before the geometry drawing component

| ID | What it draws |
|---|---|
| `function_plot` | A flat graph of y = f(x) on x-y axes; changing a number in the formula reshapes the curve. Can mark intercepts, vertex, axis of symmetry, a slope triangle, domain and range, or a piecewise rule. It draws graphs of formulas (up to 8 curves) and can mark up to two points on a curve, fixed or dragged along it. It does not plot a set of data points, bars or shapes. |
| `unit_circle_projection` | The unit circle with a point turning through an angle, its height (or across-distance) traced out as the sine (or cosine) wave. |
| `circle_polygon_bounds` | Estimating pi: a circle between inscribed and circumscribed regular polygons whose number of sides grows. |
| `circle_and_arc` | One circle with a radius and a central angle that opens and closes, showing the arc it cuts off. |
| `coordinate_circle` | A circle on x-y coordinate axes set by its centre and radius. |
| `rectangle_unit_square_array` | A rectangle tiled by unit squares in rows and columns (whole numbers, 1 to 8 a side, each on a slider): area by counting squares, length times width, area versus perimeter. Whole unit squares only; no objects or dots in the squares, no split into partial products, no part-squares. |
| `geometric_rearrangement` | Three fixed area proofs by moving pieces: four right triangles in a square (Pythagorean theorem), squares and rectangles making the square of a sum, two right triangles forming a rectangle. |
| `circle_area_rearrangement` | A circle cut into equal wedges and laid out into a near-rectangle: why a circle's area is pi r squared. |
| `solid_3d` | Everyday 3D solids (cube or box, cylinder, cone, sphere, hemisphere, prism, pyramid, frustum) to turn around, one or two together (side by side, stacked or joined in an L): volume, surface area, counts of faces, edges and vertices, a net by unfolding, a horizontal slice. Whole solids only: it does not fill a box with unit cubes. |
| `function_surface_with_section`, `implicit_surface_with_section` | 3D graphs of two-variable functions and quadric surfaces with a cutting plane (university level). |
| `spring_and_mass` | Physics: a mass on a spring and its position-time curve. |
| `process_diagram` | A static flowchart of 2 to 8 ordered steps or stages, with words in boxes; no numbers that change, no motion. |
| `number_line` | A number line with one jump: start at a number and add or subtract one amount, place a single number, or count on in equal fraction or decimal steps; negatives, fractions and decimals. |
| `number_line_compare` | Two numbers as two points on one number line, to see which is greater. |
| `number_line_solution` | An inequality's solution set on a number line: open or closed endpoints with a ray or an interval. |
| `number_line_rounding` | Rounding on a number line: the number between the two round numbers on either side, with the halfway mark. |
| `number_line_steps` | A number line with two or three jumps in a row, each its own step (tens then ones, bridging through ten). |
| `base_ten_trade` | Base-ten blocks for grades 1-2: loose ones, tens and hundreds, where ten ones are traded for one ten and ten tens for one hundred, until the pile reads as a two- or three-digit number. |
| `place_value_chart` | A place-value chart with value disks (millions to thousandths): build one number from its word name or expanded form, or pull it apart into what each digit is worth. |
| `place_value_trade` | Column addition or subtraction on a place-value chart with disks, each carry or borrow a trade of ten for one: whole numbers to hundred-thousands, decimals to hundredths. |
| `make_ten` | Two ten frames for adding two one-digit numbers whose sum passes ten (8 + 6 = 10 + 4). Only that. |
| `place_value_times_ten` | A place-value chart counting the same amount in another unit: one of a place breaks into ten of the place to its right, ten join into one to its left; "ten times", "one tenth of". |
| `place_value_compare` | Two multi-digit whole numbers or decimals lined up place by place in one chart and compared digit by digit from the largest place. |

All number lines are horizontal, single lines. None is a double number line, a vertical line (thermometer), a ruler or a
clock.

## List B: list A plus the geometry drawing component

| ID | What it draws |
|---|---|
| `figure` | A geometry figure from named points, on a numbered coordinate plane, a plain grid or a plain page. Points are given by coordinates, by a distance and an angle from another point, or as the image of a point under a slide, a turn, a reflection or a scale. Points are joined into segments, rays, lines, polygons, circles and arcs. It can mark an angle and show its size in degrees, mark a right angle, show a segment's length, show a point's coordinates, label a part (for example "?"), draw a segment dashed, find where two lines or two circles cross, and draw an arc through points. Every size shown is measured from the figure. Sliders move points (so shapes stretch, turn, slide, flip or grow), the learner can also drag a point that turns about a centre, and parts can appear one step at a time (constructions). Up to 12 points, 8 polygons, 8 circles, 8 arcs, 16 segments. |

What the geometry drawing component does **not** do: curves of formulas and data plots; shading or colouring a
chosen region or part of a shape; unit squares inside a shape (the unit-square array does rectangles); showing an
area or a perimeter as a number (it shows lengths and angles); 3D; a protractor, ruler or other measuring tool laid on
the figure; arrowheads; the learner placing new points or dragging a point anywhere (sliders, and turning a point
about a centre, only); pictures of real objects.

## Nothing on either list draws these

Fraction pictures (bars, circles or grids cut into equal parts; fraction strips); counters, dots or objects in groups,
arrays of objects, ten frames outside `make_ten`, number bonds and part-whole diagrams; tape and bar models, ratio
tables, double number lines; data charts (tally charts, pictographs, bar charts, line plots, dot plots, histograms,
box plots, scatter plots, pie charts, tables of data); probability pictures (spinners, dice, outcome grids, tree
diagrams); measuring tools (ruler, protractor, scale, measuring jug, thermometer); clocks and coins; a balance;
algebra tiles; number charts (hundred chart, multiplication table); Venn and Carroll diagrams; area models for
multiplication with partial products.
