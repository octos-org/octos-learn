// All geometry is drawn in the same 1200 × 675 drafting space. No browser,
// remote fonts, lesson HTML or raster assets are needed to build a pack.
const paper = { primary: "#f5eee1", middle: "#edf2ec", high: "#f0e9d9" };
const ink = "#1e3438", teal = "#167d78", dark = "#0f6560";
const red = "#d46b42", clay = "#c16c53", brass = "#9e7948", gold = "#c99646";
const ivory = "#fffaf0";
const repeat = (n, draw) => Array.from({ length: n }, (_, i) => draw(i)).join("");
const line = (d, color = ink, width = 6, extra = "") =>
  `<path d="${d}" stroke="${color}" stroke-width="${width}" ${extra}/>`;
const guide = (d, color = brass, width = 4) => line(d, color, width, 'stroke-dasharray="12 13"');
const wash = (d, color, opacity = 0.2, width = 6) =>
  line(d, color, width, `fill="${color}" fill-opacity="${opacity}"`);
const ring = (x, y, r, color, opacity = 0, width = 6) =>
  `<circle cx="${x}" cy="${y}" r="${r}" stroke="${color}" stroke-width="${width}" fill="${color}" fill-opacity="${opacity}"/>`;
const dot = (x, y, color = red, r = 12) =>
  `<circle cx="${x}" cy="${y}" r="${r}" fill="${color}" stroke="${ivory}" stroke-width="4"/>`;
const label = (x, y, text, size = 42, color = ink) =>
  `<text x="${x}" y="${y}" fill="${color}" font-size="${size}">${text}</text>`;
const group = (transform, art) => `<g transform="${transform}">${art}</g>`;
const axis = (x, y) => line(`M92 ${y}H684m-16 -9 16 9-16 9M${x} 566V104m-9 16 9-16 9 16`, brass, 4);
const curve = (point, color, width = 8) => line("M" + repeat(121, i =>
  point(i / 120).map(v => +v.toFixed(2)).join(",") + " "), color, width);
const plate = (formula, detail, art, size = 76) => ({ formula, detail, art, size });

const illustrations = {
  "g3-perimeter-translation": () => plate("2 × (8 + 5)", "= 26",
    guide("M124 183H636V503") +
    wash("M124 183H316V311H508V439H636V503H124Z", teal, 0.14) +
    line("M124 183H316M316 311H508M508 439H636M124 503H636", teal, 11) +
    line("M124 183V503M316 183V311M508 311V439M636 439V503", red, 11) +
    line("M411 265V196m-12 14 12-14 12 14M548 368H620m-14-12 14 12-14 12", brass) +
    label(380, 561, "8") + label(80, 354, "5"), 70),

  "g3-tree-planting": () => plate("n + 1", "n  ·  n − 1",
    repeat(3, row => group(`translate(136 ${186 + row * 150})`,
      line("M0 0H480", brass) + repeat(5, i =>
        row > 0 && (i === 4 || (i === 0 && row === 2))
          ? ring(i * 120, 0, 15, brass, 0, 4)
          : line(`M${i * 120} 0v-36`, dark) + ring(i * 120, -42, 27, teal, 0.24) + dot(i * 120, 0, red, 10)) +
      label(547, 10, 5 - row))) + label(376, 563, "4 × 5 m", 38, dark)),

  "g4-chicken-rabbit": () => plate("2x + 4y", "5 × 2 + 3 × 4 = 22",
    repeat(8, i => group(`translate(${164 + (i % 4) * 142} ${226 + Math.floor(i / 4) * 210})`,
      ring(0, 0, 54, i < 5 ? gold : teal, 0.2) +
      (i < 5 ? wash("M-16 -54q0-36 16-13q22-24 18 15M-7 8l26 8-26 8Z", red, 0.7, 4)
        : wash("M-26 -47Q-40 -112 -11 -89L-5 -54M8 -54Q24 -125 34 -90L26 -47", teal, 0.3, 5)) +
      dot(-14, -9, ink, 8) + dot(14, -9, ink, 8) +
      repeat(i < 5 ? 2 : 4, j => dot(25 * j - (i < 5 ? 12.5 : 37.5), 83, j < 2 ? brass : red, 11))))),

  "g4-inclusion-exclusion-venn": () => plate("A ∪ B", "28 + 24 − 10",
    ring(280, 338, 193, teal, 0.18) + ring(484, 338, 193, red, 0.16) +
    wash("M382 174.18A193 193 0 0 1 382 501.82A193 193 0 0 1 382 174.18Z", gold, 0.55, 4) +
    label(202, 358, 18, 60, dark) + label(382, 358, 10, 60) + label(565, 358, 14, 60, clay)),

  "g4-meeting-speed": () => plate("600 ÷ 100", "t = 6 min",
    axis(140, 502) + guide("M140 142H620V502") +
    wash("M140 502L620 142V502Z", teal, 0.14) +
    wash("M140 142L620 382V142Z", red, 0.13) +
    guide("M428 286V502") + dot(428, 286) + label(428, 556, 6) +
    label(296, 192, "40", 44, clay) + label(267, 479, "60", 44, dark), 69),

  "g5-train-bridge": () => plate("300 + 100", "400 m  ·  20 s",
    line("M105 356H657M115 470V356H515V470", dark, 10) +
    repeat(3, i => line(`M${115 + i * 133.33} 470v-28a66.67 66.67 0 0 1 133.34 0v28`, teal, 8)) +
    guide("M115 301V198H649V301M515 198V337") +
    label(315, 170, 300) + label(582, 170, 100) +
    wash("M515 332V258H606L649 303V332Z", red, 0.4) +
    line("M536 286H560M585 286H605", ink, 10) +
    dot(544, 339, ink, 16) + dot(619, 339, ink, 16), 70),

  "g5-area-dissection": () => plate("S = ah", "8 × 5 = 40",
    wash("M106 478L226 203H666L546 478Z", teal, 0.17) +
    wash("M106 478L226 203V478Z", red, 0.38) +
    guide("M546 478H666V203", clay) + line("M226 453H251V478", ink, 4) +
    line("M217 165H604m-22-14 22 14-22 14", brass) +
    label(338, 537, "a") + label(263, 357, "h")),

  "g5-sliding-curtain": () => plate("S = ½ah", "½ × 6 × 4 = 12",
    guide("M80 198H693M80 478H693") +
    wash("M135 478L174 198L555 478Z", gold, 0.14, 5) +
    wash("M135 478L365 198L555 478Z", teal, 0.24, 7) +
    wash("M135 478L630 198L555 478Z", red, 0.19, 7) +
    guide("M630 198V478", clay, 5) + line("M630 451H603V478", dark, 5) +
    line("M135 478H555", dark, 11) + dot(135, 478, dark) + dot(555, 478, dark) +
    dot(174, 198, gold) + dot(365, 198, teal) + dot(630, 198, red, 16) +
    line("M265 144H513m-18-12 18 12-18 12", brass, 5) +
    label(345, 541, "a", 52, dark) + label(673, 354, "h", 50, clay)),

  "g6-trapezoid-butterfly": () => plate("S₁ = S₂", "AB ∥ CD",
    line("M210 164H490L658 512H98Z", ink) +
    wash("M210 164L98 512L359.33 280Z", teal, 0.32) +
    wash("M490 164L658 512L359.33 280Z", red, 0.29) +
    dot(359.33, 280, gold) + label(358, 248, "O", 34) +
    label(201, 133, "A") + label(499, 133, "B") + label(659, 564, "C") + label(98, 564, "D") +
    label(208, 336, "1") + label(506, 336, "2")),

  "g6-circle-area": () => plate("S = πr²", "πr × r",
    repeat(16, i => group(`translate(380 228) rotate(${22.5 * i})`,
      wash("M0 0L-25.36 -127.5A130 130 0 0 1 25.36 -127.5Z", i < 8 ? teal : red, 0.27, 4))) +
    repeat(16, i => group(`translate(${189.8 + i * 25.36} ${i % 2 ? 412 : 539.5}) rotate(${i % 2 ? 180 : 0})`,
      wash("M0 0L-25.36 -127.5A130 130 0 0 1 25.36 -127.5Z", i % 2 ? red : teal, 0.27, 4))) +
    label(380, 592, "πr", 38) + label(637, 489, "r")),

  "g7-absolute-distance": () => plate("|x + 2| + |x − 4|", "≥ 6",
    line("M85 467H681m-19 -12 19 12-19 12", brass, 5) +
    wash("M227 467V315H527V467Z", gold, 0.17, 0) +
    line("M117 95L227 315H527L637 95", teal, 9) +
    guide("M227 315V467M527 315V467") + line("M227 467H527", red, 10) +
    dot(227, 315) + dot(527, 315) + label(227, 526, "−2") + label(527, 526, "4") +
    label(377, 276, 6, 50, dark), 55),

  "g7-parallel-bend": () => plate("α + β", "ℓ₁ ∥ ℓ₂",
    line("M98 158H670M98 520H670", dark, 7) + guide("M98 339H670") +
    line("M221 158L534 339L353 520", ink, 8) +
    line("M311 158A90 90 0 0 1 299 203M444 339A90 90 0 0 1 456 294", red, 9) +
    line("M444 339A90 90 0 0 0 470.36 402.64M443 520A90 90 0 0 0 416.64 456.36", gold, 9) +
    label(359, 205, "α") + label(389, 316, "α") + label(400, 409, "β") +
    label(483, 482, "β") + dot(534, 339, ink)),

  "g8-general-horse-shortest-path": () => plate("PA + PB", "≥ AB′",
    wash("M78 356H682V397H78Z", teal, 0.14, 0) + line("M78 356H682", teal) +
    guide("M579 190V522M382 356L579 522") + line("M554 356V331H579", brass, 4) +
    line("M145 156L381.8 356L579 190", dark, 8) + dot(145, 156, dark) + dot(382, 356) +
    dot(579, 190, dark) + dot(579, 522, gold) + label(146, 120, "A") + label(580, 153, "B") +
    label(628, 540, "B′") + label(370, 444, "P")),

  "g8-pythagorean-dissection": () => {
    // Each hypotenuse is an outer edge. The legs are in ratio 1:2.
    const tile = repeat(4, i => group(`rotate(${90 * i} 220 220)`,
      wash("M0 0H440L88 176Z", i % 2 ? teal : red, i % 2 ? 0.42 : 0.36, 6) +
      line("M76 152l24-12 12 24", ink, 4)));
    return plate("a² + b² = c²", "4 × ½ab + (b − a)²",
      group("translate(156 121)", tile +
        wash("M88 176L264 88L352 264L176 352Z", gold, 0.55, 6) +
        line("M0 0H440V440H0Z", ink, 7) + label(220, 232, "(b−a)²", 40) +
        label(220, -23, "c") + label(65, 76, "a", 37) + label(228, 74, "b", 37) +
        repeat(4, i => group(`rotate(${i * 90} 220 220)`, dot(88, 176, ink, 10)))), 72);
  },

  "g8-rotation-congruence": () => plate("AC = BD", "↻ 60°",
    guide("M260 132A330 330 0 0 1 545.79 297M487 203A344.42 344.42 0 0 1 597.81 529.09") +
    wash("M260 462V132L487 203Z", teal, 0.21) +
    group("rotate(60 260 462)", wash("M260 462V132L487 203Z", red, 0.2)) +
    line("M260 362A100 100 0 0 1 346.6 412", gold, 8) +
    dot(260, 462, ink) + label(219, 502, "O") + label(247, 103, "A") + label(507, 180, "C") +
    label(584, 293, "B") + label(620, 570, "D")),

  "g8-linear-functions": () => plate("y = kx + b", "Δy = k · Δx",
    axis(256, 456) + wash("M256 372L416 252V372Z", gold, 0.17, 4) +
    line("M112 480L608 108", teal, 9) + line("M272 108L683 519", red, 8) +
    dot(416, 252) + label(336, 419, "Δx", 36) + label(464, 365, "Δy", 36) +
    dot(256, 372, gold)),

  "g9-inscribed-angle": () => plate("∠AOB", "= 2 ∠APB",
    ring(375, 337, 226, teal, 0.05) +
    wash("M179.28 450L375 337L570.72 450A226 226 0 0 1 179.28 450Z", gold, 0.21, 5) +
    line("M179.28 450L375 111L570.72 450", dark, 7) +
    line("M333 183.75A84 84 0 0 0 417 183.75M317.84 370A66 66 0 0 0 432.16 370", red, 8) +
    dot(375, 337) + dot(375, 111) + dot(179.28, 450) + dot(570.72, 450) +
    label(375, 310, "O", 36) + label(418, 105, "P") + label(138, 487, "A") + label(610, 487, "B")),

  "g9-linked-locus": () => plate("OQ = ½OP", "↺ 30°",
    ring(528, 349, 142, teal, 0.1) + ring(267.67, 312.77, 71, red, 0.15) +
    guide("M120 465L528 349M120 465L267.67 312.77") +
    line("M120 465L528 207", teal, 7) + line("M120 465L232.17 251.28", red, 7) +
    line("M213 406A110 110 0 0 0 171 367.6", gold, 7) +
    dot(120, 465, ink) + dot(528, 207, dark) + dot(232.17, 251.28) +
    label(119, 521, "O") + label(528, 172, "P") + label(205, 219, "Q"), 69),

  "g9-weighted-shortest-path": () => plate("PH = k · PB", "k = sin θ",
    line("M110 490H674M110 490L635 96", ink, 6) +
    wash("M110 490H510L366 298Z", teal, 0.17) +
    line("M366 298L582 586", red, 8) + line("M346 313l15 20 20-15", ink, 4) +
    line("M214 490A104 104 0 0 0 193.2 427.6", gold, 8) +
    dot(110, 490, ink) + dot(366, 298) + dot(510, 490) + dot(582, 586, ink) +
    label(107, 545, "B") + label(339, 267, "H") + label(544, 466, "P") +
    label(631, 602, "A") + label(251, 458, "θ"), 65),

  "g9-quadratic-triangle-area": () => plate("S = ³⁄₂x(3−x)", "Sₘₐₓ = 27 / 8",
    axis(147, 526) + wash("M147 526L297 151V376Z", teal, 0.25) +
    wash("M297 151L447 226L297 376Z", red, 0.24) +
    line("M147 526Q347 -274 547 526", dark, 8) + guide("M297 376V526") +
    dot(147, 526) + dot(297, 151) + dot(447, 226) + dot(297, 376, gold) +
    label(100, 564, "A") + label(494, 232, "B") + label(265, 122, "P") +
    label(341, 410, "D"), 63),

  "g10-sine-transform": () => plate("A sin(ωx + φ)", "T = 2π / ω",
    axis(160, 337) +
    curve(t => [100 + t * 566, 337 - 80 * Math.sin((566 * t - 60) * Math.PI / 240)], brass, 5) +
    guide("M220 337V161H330V337", clay) +
    curve(t => [100 + t * 566, 337 - 176 * Math.sin((566 * t - 120) * Math.PI / 220)], teal) +
    dot(220, 337) + dot(330, 161) + dot(660, 337) + label(361, 256, "A", 40, clay), 61),

  "g10-exponential-inverse": () => plate("aˣ ↔ logₐ x", "y = x",
    axis(275, 437) + guide("M160 552L602 110") +
    curve(t => [275 + 72 * (4.6 * t - 2.5), 437 - 72 * 2 ** (4.6 * t - 2.5)], teal) +
    curve(t => [275 + 72 * 2 ** (4.6 * t - 2.5), 437 - 72 * (4.6 * t - 2.5)], red) +
    guide("M419 149L563 293", brass) + dot(419, 149, dark) + dot(563, 293) +
    label(376, 125, "(2, 4)", 36) + label(609, 350, "(4, 2)", 36), 69),

  "g11-conic-eccentricity": () => {
    // Focus at (366,338). In local coordinates r = |p − ex|.
    // Plot the two hyperbola branches separately. The guide is for e = 1.
    const p = 132;
    const conic = (e, sign, color) => curve(t => {
      const y = (2 * t - 1) * 244;
      const k = e * e - 1;
      const x = e === 1 ? (p * p - y * y) / (2 * p)
        : (p * e + sign * Math.sqrt(p * p + k * y * y)) / k;
      return [366 + x, 338 + y];
    }, color, 7);
    const e = 0.54;
    const a = p / (1 - e * e);
    return plate("e = c / a", "e < 1  ·  e = 1  ·  e > 1",
      line("M71 338H687", brass, 3) + guide("M498 89V586") +
      ring(366, 338, p, gold, 0.07) +
      `<ellipse cx="${366 - a * e}" cy="338" rx="${a}" ry="${Math.sqrt(a * p)}" stroke="${teal}" stroke-width="8"/>` +
      conic(1, 0, red) + conic(1.8, -1, ink) + conic(1.8, 1, ink) +
      dot(366, 338, red, 15) + label(366, 307, "F", 42) + label(526, 116, "ℓ", 38, brass), 86);
  },

  "g11-derivative-secant-tangent": () => plate("f ′(1) = 2", "Δx → 0",
    axis(311, 517) + line("M121 156Q321 916 521 76", teal, 8) +
    guide("M411 417H491V193") + line("M351 537L571 97", red, 8) +
    line("M367 540.2L526 95", brass, 5) + dot(411, 417) + dot(491, 193, dark) +
    label(459, 474, "P") + label(545, 211, "Q")),

  "g11-derivative-zeros": () => plate("x³ − 3x + a", "a = ±2",
    axis(379, 338) + guide("M265 204V338M493 338V472") +
    curve(t => { const x = 4.2 * t - 2.1; return [379 + 114 * x, 338 - 67 * (x ** 3 - 3 * x)]; }, teal) +
    dot(265, 204, gold) + dot(493, 472, gold) + dot(379, 338) +
    dot(379 - 114 * Math.sqrt(3), 338) + dot(379 + 114 * Math.sqrt(3), 338) +
    label(265, 164, "−1", 39) + label(493, 534, "1", 39), 68),

  "g12-galton-board": () => plate("p = ½", "X ∼ B(8, ½)",
    repeat(8, row => repeat(row + 1, j =>
      dot(380 + (2 * j - row) * 31, 101 + row * 40, dark, 10))) +
    line("M380 67l31 40-31 40 31 40 31 40-31 40-31 40 31 40-31 40", red, 6) +
    dot(380, 387, red, 14) +
    [1, 8, 28, 56, 70, 56, 28, 8, 1].map((v, i) =>
      wash(`M${108 + 62 * i} 565v-${v * 2}h48v${v * 2}Z`, teal, 0.33, 4)).join("") +
    line("M86 565H674", brass, 4) +
    curve(t => [100 + 560 * t, 565 - 145 * Math.exp(-(((t - 0.5) * 560 / 124) ** 2))], gold, 6)),
};

function frame() {
  const corner = line("M40 118V40H118M54 84V54H84", brass, 4) +
    wash("M106 54l8-8 8 8-8 8Z", gold, 1, 1);
  return line(repeat(22, i => `M${96 + i * 48} 72V603`) +
    repeat(12, i => `M72 ${74 + i * 48}H1128`), brass, 2, 'opacity="0.09"') +
    corner + group("translate(1200 675) rotate(180)", corner);
}

export function posterSvg({ packId, gradeStage }) {
  const draw = illustrations[packId];
  if (!Object.hasOwn(illustrations, packId) || !Object.hasOwn(paper, gradeStage)) {
    throw new Error("Unknown poster or school stage");
  }
  const { formula, detail, art, size } = draw();
  const escape = text => text.replaceAll("&", "&amp;").replaceAll("<", "&lt;").replaceAll(">", "&gt;");
  const ornament = line("M813 233H893M967 233H1047", brass, 3) +
    wash("M930 216L947 233L930 250L913 233Z", gold, 0.68, 3) + dot(930, 233, dark, 7);
  return `<svg xmlns="http://www.w3.org/2000/svg" width="1200" height="675" viewBox="0 0 1200 675">
  <rect width="1200" height="675" fill="${paper[gradeStage]}"/>
  <g fill="none" stroke-linecap="round" stroke-linejoin="round" text-anchor="middle"
     font-family="Georgia, Times New Roman, serif" font-style="italic">
    ${frame()}
    <g id="diagram">${art}</g>
    ${ornament}
    <g font-weight="bold">${label(930, 357, escape(formula), size)}</g>
    ${label(930, 439, escape(detail), detail.length > 16 ? 37 : 43, dark)}
  </g>
</svg>\n`;
}
