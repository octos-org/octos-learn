// All dimensions are in centimetres. The public diagram contains givens only.
import { grid, range } from "./questions.mjs";

const lengthUnits = ["厘米", "cm"];
const areaUnits = ["平方厘米", "cm²", "cm2"];
const pairs = n => n * (n - 1) / 2;
const sum = values => values.reduce((a, b) => a + b, 0);
const addition = values => `${values.join(" + ")} = ${sum(values)}`;
const cells = (rows, cols, filled) => range(0, rows * cols - 1).filter(i => filled(Math.floor(i / cols), i % cols));

function stack(heights, prompt) {
  const columns = heights.flat(), layers = range(1, Math.max(...columns)).map(z => columns.filter(h => h >= z).length);
  return {
    prompt, diagram: { kind: "unit_cubes", heights }, answer: sum(layers), unit: "块",
    explanation: `从下往上分层数，别漏掉上层挡住的积木。各层分别有${layers.join("、")}块，一共 ${addition(layers)} 块。`,
  };
}

function matches(shape, level, extra) {
  return {
    family_id: `geo-matchstick-${shape}`, level, taxonomy_topic_id: "cn:math:g6:number-shapes",
    domain: () => grid({ n: range(4, 31) }),
    make({ n }) {
      const name = shape === "triangles" ? "三角形" : "正方形", added = extra * n;
      return {
        prompt: `照图用火柴连摆${n}个${name}，共需几根火柴？`, diagram: { kind: "matchsticks", shape },
        answer: added + 1, unit: "根",
        explanation: `先摆最左边的一根。每接一个${name}都共用一条边，只需再摆${extra}根。再摆 ${n} × ${extra} = ${added} 根，共 ${added} + 1 = ${added + 1} 根。`,
      };
    },
  };
}

export const GEOMETRY = [
  {
    family_id: "geo-count-segments", level: 1, taxonomy_topic_id: "cn:math:g4:angles",
    domain: () => grid({ n: range(4, 10), spacing: range(0, 3) }),
    make({ n, spacing }) {
      // Vary the spacing so children count endpoints, not equal lengths.
      const pattern = [[1], [1, 2], [2, 1], [1, 1, 2]][spacing];
      const gaps = range(0, n - 2).map(i => pattern[i % pattern.length]);
      return {
        prompt: "用图中任意两点作端点，共有几条不同的线段？", diagram: { kind: "segments", gaps },
        answer: pairs(n), unit: "条",
        explanation: `从左到右依次选左端点，只向右连。第一个点能连${n - 1}条，以后每次少一条，共 ${addition(range(1, n - 1).reverse())} 条。`,
      };
    },
  },
  {
    family_id: "geo-count-triangles-fan", level: 3, taxonomy_topic_id: "cn:math:g4:triangles",
    domain: () => grid({ rays: range(3, 9), bars: range(0, 3) }),
    make({ rays, bars }) {
      const per = pairs(rays), answer = per * (bars + 1);
      return {
        prompt: "大大小小的三角形共有几个？", diagram: { kind: "triangles_fan", rays, bars }, answer, unit: "个",
        explanation: `三角形都共用顶点。在一条横线上选两个底角，有 ${addition(range(1, rays - 1))} 种选法。横线连底边共${bars + 1}条，共 ${per} × ${bars + 1} = ${answer} 个。`,
      };
    },
  },
  {
    family_id: "geo-count-rectangles-grid", level: 4, taxonomy_topic_id: "cn:math:g3:rect-area",
    domain: () => grid({ rows: range(1, 8), cols: range(1, 8) },
      ({ rows, cols }) => rows * cols >= 4 && pairs(rows + 1) * pairs(cols + 1) <= 200),
    make({ rows, cols }) {
      const across = pairs(rows + 1), down = pairs(cols + 1);
      return {
        prompt: "沿格线数长方形，正方形也算。共有几个？", diagram: { kind: "grid", rows, cols }, answer: across * down, unit: "个",
        explanation: `选两条横线和两条竖线就围出一个长方形。横线有${across}种选法，竖线有${down}种选法。共有 ${across} × ${down} = ${across * down} 个。`,
      };
    },
  },
  {
    family_id: "geo-count-squares-grid", level: 3, taxonomy_topic_id: "cn:math:g6:number-shapes",
    // The curated squares-in-a-square puzzle already asks about the 3×3 grid.
    domain: () => grid({ rows: range(2, 7), cols: range(2, 7) }, ({ rows, cols }) => rows !== 3 || cols !== 3),
    make({ rows, cols }) {
      const counts = range(0, Math.min(rows, cols) - 1).map(i => (rows - i) * (cols - i));
      return {
        prompt: "沿格线能找到几个正方形？", diagram: { kind: "grid", rows, cols }, answer: sum(counts), unit: "个",
        explanation: `从边长一格开始，每次把边长加一格，数左上角能放在哪里。按从小到大相加，共 ${addition(counts)} 个。`,
      };
    },
  },
  {
    family_id: "geo-count-cubes-stair", level: 2, taxonomy_topic_id: "cn:math:g5:reconstruct-cube-stacks",
    domain: () => grid({ steps: range(2, 4), width: range(2, 4), low: [1, 2], across: [0, 1] }),
    make({ steps, width, low, across }) {
      const heights = range(1, across ? width : steps).map(r => range(1, across ? steps : width).map(c => low + steps - (across ? c : r)));
      return stack(heights, "实心台阶共用几块小正方体？");
    },
  },
  {
    family_id: "geo-count-cubes-corner", level: 4, taxonomy_topic_id: "cn:math:g5:reconstruct-cube-stacks",
    domain: () => grid({ rows: range(2, 5), cols: range(2, 5), arm: range(2, 5) }, ({ cols, arm }) => arm <= cols),
    make({ rows, cols, arm }) {
      const heights = range(0, rows - 1).map(r => range(0, cols - 1).map(c => c === 0 || (r === 0 && c < arm) ? 2 : 1));
      return stack(heights, "底层铺满长方形，算上被挡住的共有几块积木？");
    },
  },
  {
    family_id: "geo-perimeter-stair", level: 4, taxonomy_topic_id: "cn:math:g3:perimeter-translation",
    domain: () => grid({ width: range(8, 15), height: range(5, 8), steps: range(2, 4) }),
    make({ width, height, steps }) {
      const answer = 2 * (width + height);
      return {
        prompt: "台阶形的周长是多少厘米？", diagram: { kind: "rectilinear_perimeter", width, height, steps }, answer, unit: lengthUnits,
        explanation: `把短横边都移到上面，短竖边都移到右边，正好拼成长方形的两条边。周长是 ${width} + ${height} + ${width} + ${height} = ${answer} 厘米。`,
      };
    },
  },
  {
    family_id: "geo-perimeter-joined-squares", level: 2, taxonomy_topic_id: "cn:math:g3:perimeter",
    domain: () => grid({ count: range(2, 8), side: range(2, 9) }),
    make({ count, side }) {
      const length = count * side, answer = 2 * (length + side);
      return {
        prompt: "用相同的正方形拼成长方形，外圈长几厘米？", diagram: { kind: "joined_squares", count, side }, answer, unit: lengthUnits,
        explanation: `只沿外边走一圈。长是 ${count} × ${side} = ${length} 厘米，宽是${side}厘米。周长是 ${length} + ${side} + ${length} + ${side} = ${answer} 厘米。`,
      };
    },
  },
  {
    family_id: "geo-perimeter-cut-strips", level: 5, taxonomy_topic_id: "cn:math:g3:perimeter",
    domain: () => grid({ width: range(8, 15), height: range(5, 8), cuts: range(2, 5) }),
    make({ width, height, cuts }) {
      const before = 2 * (width + height), extra = 2 * height * cuts;
      return {
        prompt: "沿虚线剪成纸条，所有纸条的周长共几厘米？", diagram: { kind: "rectilinear_perimeter", width, height, cuts },
        answer: before + extra, unit: lengthUnits,
        explanation: `原周长是 ${width} + ${height} + ${width} + ${height} = ${before} 厘米。每剪一刀多两条长${height}厘米的边，共多 ${2 * cuts} × ${height} = ${extra} 厘米。合起来是 ${before} + ${extra} = ${before + extra} 厘米。`,
      };
    },
  },
  {
    family_id: "geo-clock-elapsed", level: 2, taxonomy_topic_id: "cn:math:g3:seconds",
    // Avoid nearly overlapping hands. Use the 12-hour dial even when crossing noon.
    domain: () => grid({ hour: range(1, 12), minute: [0, 10, 15, 25, 30, 40, 45, 55], elapsed: [10, 15, 25, 35, 50] },
      ({ hour, minute }) => Math.cos((hour * 30 - minute * 5.5) * Math.PI / 180) < .9),
    make({ hour, minute, elapsed }) {
      const minutes = minute + elapsed, next = (hour + Math.floor(minutes / 60) - 1) % 12 + 1;
      return {
        prompt: `再过${elapsed}分钟，钟面是几时几分？`, diagram: { kind: "clock", hour, minute },
        blanks: ["时", "分"], row: [next, minutes % 60], units: [["时", "点"], "分钟"],
        explanation: `钟面是${hour}时${minute}分。分针再走${elapsed}分钟，${minute} + ${elapsed} = ${minutes}。满60分进一小时，钟面是${next}时${minutes % 60}分。`,
      };
    },
  },
  {
    family_id: "geo-symmetry-grid", level: 3, taxonomy_topic_id: "cn:math:g4:grid-motion",
    domain: () => grid({ rows: [3, 4, 5], half: [2, 3, 4], seed: range(1, 7) }),
    make({ rows, half, seed }) {
      const cols = half * 2;
      // Build mirrored pairs, some already complete, some missing a square on either side.
      const shaded = [];
      let paired = 0;
      for (let i = 0; i < rows * half; i++) {
        const left = Math.floor(i / half) * cols + i % half, right = left + cols - 1 - 2 * (i % half);
        const state = (seed * (i + 1) + Math.floor(i / half)) % 11;
        if (state < 6) shaded.push(left);
        if (state >= 4 && state < 9) shaded.push(right);
        if (state === 4 || state === 5) paired += 2;
      }
      return {
        prompt: "要让涂色部分沿虚线对折后重合，至少再涂几格？", diagram: { kind: "grid", rows, cols, axis: "vertical", shaded },
        answer: shaded.length - paired, unit: "格",
        explanation: `沿虚线对折，已经配对的${paired}格不用补。每个落单的格子要补一格，至少补 ${shaded.length} - ${paired} = ${shaded.length - paired} 格。`,
      };
    },
  },
  {
    family_id: "geo-grid-area-composite", level: 2, taxonomy_topic_id: "cn:math:g5:trapezoid",
    domain: () => grid({ rows: range(3, 5), cols: range(4, 7), stem: [1, 2], top: [1, 2] }),
    make({ rows, cols, stem, top }) {
      const left = Math.floor((cols - stem) / 2), bar = cols * top, base = (rows - top) * stem;
      const shaded = cells(rows, cols, (r, c) => r < top || (c >= left && c < left + stem));
      return {
        prompt: "每小格面积是1平方厘米，涂色部分有几平方厘米？", diagram: { kind: "grid", rows, cols, shaded }, answer: bar + base, unit: areaUnits,
        explanation: `把涂色部分分成上下两块。上面有 ${cols} × ${top} = ${bar} 格，下面有 ${stem} × ${rows - top} = ${base} 格。面积是 ${bar} + ${base} = ${bar + base} 平方厘米。`,
      };
    },
  },
  matches("triangles", 3, 2),
  matches("squares", 5, 3),
];
