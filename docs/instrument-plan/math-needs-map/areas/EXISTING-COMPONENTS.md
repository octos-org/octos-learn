# Existing math components (cards) in AI lessons today

From learning-coach `src/plugins/math.ts` (main). `student_controls` is what the learner can operate. `cube_with_section` is retired (replaced by `solid_3d`); `fraction_model` is a trial, not offered to learners. Guidance is the card text sent to the model (Chinese).

- **function_plot**: controls ["slider"]. Guidance: 函数图：公式引用滑块改曲线；采样点另声明
- **unit_circle_projection**: controls ["slider", "geometry_point"]. Guidance: 单位圆动点、投影线和正弦或余弦曲线共享同一个角度
- **circle_polygon_bounds**: controls ["slider"]. Guidance: 圆周率/割圆术：固定圆与内接、外切正多边形，整数边数${SIDE_COUNT.min}..${SIDE_COUNT.max}，周长与周长÷直径上下界实时计算；边数不是角度。适合圆周率数值计算、割圆法和上下界逼近，例如‘圆周率是什么，它是如何计算的’；同一画面中的固定圆可供定义部分讲解复用，配合周长与直径比值公式，再通过增加多边形边数解释计算过程
- **circle_and_arc**: controls ["slider", "geometry_point"]. Guidance: 圆、圆心角、半径和圆弧；两个数值依次控制角度和半径；不支持用边数冒充角度或用圆弧冒充正多边形。适合需要观察圆心角、圆弧或弧长关系的讲解；若只需要展示整圆、解释圆周长与直径的比值，不应仅因涉及‘圆’就选择本能力；本能力绘制圆、圆弧与半径，不会展示周长与直径的比值
- **cube_with_section**: controls ["slider", "scene3d_view"]. Guidance: 可旋转正方体、顶点、棱、面和可变水平截面
- **function_surface_with_section**: controls ["slider", "scene3d_view"]. Guidance: 可旋转三维函数曲面、可变截面和真实交线
- **implicit_surface_with_section**: controls ["slider", "scene3d_view"]. Guidance: 三变量隐式曲面 F(x,y,z)=c，以及垂直于 x、y 或 z 轴的可变截面和真实交线
- **coordinate_circle**: controls ["slider"]. Guidance: 坐标系中的圆；共享数值可通过 radius_expression（例如 sqrt(n1)）驱动半径
- **solid_3d**: controls ["slider", "scene3d_view"]. Guidance: 立体都选solids（含截面展开），尺寸固定不建数；2个并排，join叠放或拼L；问到的体积/表面积/面棱顶点都写show，无盖不写表面积
- **fraction_model**: controls []. Guidance: 分数等分图：fractions写分子分母的值；view：one、compare两个、equivalent等值、split把每份再分split_each_part份求每份、share把a个整体平分给b份写a/b；shape：bar/circle/grid（百分之几用grid）；不用于不等分、一组物体的几分之几、比；大于1写一个假分数
- **rectangle_unit_square_array**: controls ["slider"]. Guidance: 单位正方形按行列铺满长方形；两个整数依次控制每行方格数（长）和行数（宽），用于面积、周长与平方单位教学
- **geometric_rearrangement**: controls ["slider"]. Guidance: (none)
- **circle_area_rearrangement**: controls ["slider"]. Guidance: 圆面积：扇形等积重排，底趋近πr、高趋近r
- **number_line**: controls ["slider"]. Guidance: 数轴加减：a + b 起点 a、移动 b，终点由程序算；数值写实际大小（3/4 写 0.75）；问位置时起点 0；按分数数数时移动写一步（0.25）；题目写小数时 label_style 用 decimal
- **number_line_compare**: controls ["slider"]. Guidance: 数轴比较两个数：两个数值各画一点（2/3 和 3/5 也能画）
- **number_line_solution**: controls ["slider"]. Guidance: 数轴画不等式解集：先解出边界；relation 写解集形式，数值依次是 a、b（|x−3|<2 写 a<x<b，a=1，b=5）
- **number_line_rounding**: controls ["slider"]. Guidance: 数轴四舍五入：数值是要取整的数，place 写哪一位；两侧的数和结果由程序算
- **number_line_steps**: controls ["slider"]. Guidance: 数轴分步：两到三步的加减（数轴加减是一步），如凑十、先整十再个位、上下移动；数值依次是起点和各步移动量（两步写两个），落点和终点由程序算；往回走的一步不讲一格一格

Plus `board`: plain text, formulas (LaTeX), tables, process diagrams; no drawing. Plus `solid_3d` (see the recipe file) for 3D solids.
