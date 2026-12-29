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

const dialTicks = radius => repeat(60, i => group(`rotate(${i * 6})`,
  line(`M0 -${radius}v${i % 5 ? 10 : 22}`, i % 5 ? brass : dark, i % 5 ? 3 : 6)));
const squareGrid = (cols, rows, step, color, width) => line(
  repeat(cols - 1, i => `M${(i + 1) * step} 0V${rows * step}`) +
  repeat(rows - 1, i => `M0 ${(i + 1) * step}H${cols * step}`), color, width);

const illustrations = {
  "g3-seconds": () => plate("10 + 5 = 15", "60 s = 1 min",
    group("translate(378 338)",
      ring(0, 0, 228, dark, 0.04) + dialTicks(214) +
      wash("M0 0L-155.88 -90A180 180 0 0 1 0 -180Z", teal, 0.23, 3) +
      wash("M0 0V-180A180 180 0 0 1 90 -155.88Z", red, 0.28, 3) +
      guide("M0 0L-155.88 -90", dark) + dot(-155.88, -90, dark) +
      line("M-22 38.1L90 -155.88", red, 9) + dot(90, -155.88) + dot(0, 0, ink, 16) +
      label(0, -246, "0", 35) + label(271, 13, 15) + label(0, 276, 30) + label(-271, 13, 45) +
      label(-230, -123, 50, 36, dark) + label(140, -213, 5, 36, clay) +
      label(0, 109, "15 s", 54, dark)), 66),

  "g3-estimate": () => plate("28 + 39", "50 < 67 < 70",
    [28, 39].map((price, i) => group(`translate(${226 + i * 292} 220) rotate(${i ? 9 : -9})`,
      wash("M-114 -65H68L123 0L68 65H-114Z", i ? red : teal, 0.19) +
      ring(79, 0, 12, brass, 0, 5) + label(-22, 18, "¥" + price, 58))).join("") +
    line("M98 442H658", ink, 5) + repeat(21, i =>
      line(`M${118 + i * 26} 442v${i % 5 ? 13 : 25}`, ink, 4)) +
    line("M548 396H118l18 -12m-18 12 18 12", teal, 7) +
    line("M572 396H638l-18 -12m18 12-18 12", red, 7) +
    line("M560 378V442", gold, 5) + dot(560, 442, ink, 14) + label(560, 357, 67, 40) +
    label(118, 522, 50, 46, dark) + label(378, 522, 60) + label(638, 522, 70, 46, clay)),

  "g3-metric": () => plate("1 km", "= 1000 m",
    wash("M96 156H236V232H376V308H516V384H656V420H96Z", teal, 0.12, 5) +
    ["m", "dm", "cm", "mm"].map((unit, i) =>
      group(`translate(${96 + i * 140} ${156 + i * 76})`,
        label(70, -23, unit, 44, dark) +
        repeat(10, j => line(`M${14 * j} 0v${j % 5 ? 10 : 19}`, teal, 3)) +
        (i === 3 ? "" : label(70, 64, "×10", 35, clay)))).join("") +
    line("M145 478H607a48 48 0 0 1 0 96H145a48 48 0 0 1 0 -96Z", brass, 5) +
    line("M145 494H607a32 32 0 0 1 0 64H145a32 32 0 0 1 0 -64Z", gold, 3) +
    line("M293 478H459l-16 -10m16 10-16 10", red, 7) + label(376, 539, "1000 m", 38)),

  "g3-tonnes": () => plate("1 t", "= 1000 kg",
    wash("M307 535L378 194L449 535Z", gold, 0.19) + line("M270 535H486", dark, 10) +
    line("M172 194H584", ink, 11) + ring(378, 194, 29, brass, 1) + dot(378, 194, ink) +
    repeat(2, i => group(`translate(${172 + 412 * i} 194)`,
      line("M-109 241L0 0L109 241", brass, 4) + dot(0, 0, dark) +
      wash("M-112 241Q0 339 112 241Z", teal, 0.4) +
      (i ? repeat(2, j => group(`translate(0 ${119 + j * 61})`,
        line("M-70 0H70V61H-70Z", ivory, 0, `fill="${ivory}"`) +
        wash("M-70 0H70V61H-70Z", red, 0.21, 5) + label(0, 42, "500 kg", 34)))
        : ring(0, 106, 23, dark) + wash("M-52 127H52L78 241H-78Z", teal, 0.28) +
          label(0, 207, "1 t", 58)))) + label(378, 146, "=", 60)),

  "g3-long-sums": () => plate("403 − 158", "= 245",
    guide("M299 121V556M503 121V556", brass, 3) +
    repeat(3, i => group(`translate(${192 + 204 * i} 0)`,
      label(0, 150, [4, 0, 3][i], 56) + label(0, 555, [3, 9, 13][i], 50, [dark, brass, clay][i]) +
      (i === 2 ? "" : line("M46 128Q102 85 158 128l-20 1m20-1-6-19", brass, 5)))) +
    repeat(3, i => group(`translate(${94 + 21 * i} ${292 - 31 * i})`,
      line("M0 0H150V150H0Z", ivory, 0, `fill="${ivory}"`) +
      wash("M0 0H150V150H0Z", teal, 0.21, 4) + squareGrid(10, 10, 15, teal, 1.8))) +
    repeat(9, i => group(`translate(${323 + 18 * i} 261)`,
      wash("M0 0H15V150H0Z", gold, 0.42, 3) + squareGrid(1, 10, 15, brass, 1.6))) +
    repeat(13, i => wash(`M${532 + i % 5 * 30} ${273 + Math.floor(i / 5) * 51}h21v21h-21Z`, red, 0.4, 4)), 68),

  "g3-multiplicative-comparison": () => plate("3 × 2 = 6", "6 ÷ 2 = 3",
    guide("M132 155V482M296 155V482") +
    repeat(2, row => group(`translate(132 ${178 + 192 * row})`,
      repeat(row ? 3 : 1, i => group(`translate(${164 * i} 0)`,
        wash("M0 0H164V104H0Z", row ? teal : red, 0.16) +
        dot(48, 52, row ? dark : red, 22) + dot(116, 52, row ? dark : red, 22))) +
      label(-45, 69, row ? 6 : 2, 50))) +
    line("M132 509v16H624v-16M296 509v16M460 509v16", brass, 5) +
    repeat(3, i => label(214 + i * 164, 574, i + 1, 36, dark)) +
    line("M331 226Q455 226 455 339l-12 -16m12 16 12-16", brass, 5) + label(507, 282, "×3", 47, clay)),

  "g3-single-product": () => plate("204 × 3 = 612", "240 × 3 = 720",
    [204, 240].map((value, row) => group(`translate(95 ${189 + row * 221})`,
      [value, value * 3].map((number, side) => group(`translate(${side * 362} 0)`,
        repeat(3, i => {
          const digit = String(number)[i];
          const color = digit === "0" ? red : teal;
          return group(`translate(${i * 72} 0)`, wash("M0 0H66V113H0Z", color, 0.16, 4) +
            label(33, 78, digit, 61, digit === "0" ? clay : dark));
        }))).join("") +
      line("M233 60H337l-16 -12m16 12-16 12", brass, 5) + label(285, 33, "×3", 39) +
      (row ? line("M144 136H210M506 136H572", red, 7)
        : line("M535 -13Q500 -58 467 -13l1 -15m-1 15 15-1", red, 5) + label(502, -49, 1, 32, clay)))).join(""), 54),

  "g3-perimeter": () => plate("2 × (5 + 3)", "= 16",
    wash("M198 124H558V340H198Z", gold, 0.09, 0) +
    line("M198 124H558M198 340H558", teal, 12) + line("M198 124V340M558 124V340", red, 12) +
    label(378, 103, 5, 42, dark) + label(602, 247, 3, 42, clay) +
    repeat(4, i => dot(i % 2 ? 558 : 198, i < 2 ? 124 : 340, ink, 10)) +
    line("M378 378V438l-13 -17m13 17 13-17", brass) +
    repeat(16, i => wash(`M${90 + i * 36} 480h36v48h-36Z`, i % 8 < 5 ? teal : red, 0.32, 4)) +
    repeat(2, i => label(180 + i * 288, 582, 5, 40, dark) + label(324 + i * 288, 582, 3, 40, clay)), 67),

  "g3-fractions": () => plate("½ > ¼", "¼ + ¼ = ½",
    repeat(2, i => group(`translate(${226 + i * 304} 276)`,
      ring(0, 0, 128, ink, 0.025, 5) +
      wash(i ? "M0 0V-128A128 128 0 0 1 128 0Z" : "M0 -128A128 128 0 0 1 0 128Z",
        i ? red : teal, 0.42) +
      line("M0 -128V128" + (i ? "M-128 0H128" : ""), ink, 5) + dot(0, 0, gold, 10) +
      repeat(4, j => wash(`M${j * 64 - 128} 186h64v48h-64Z`, j < 2 - i ? (i ? red : teal) : brass,
        j < 2 - i ? 0.4 : 0.04, 4)) + label(0, 302, i ? "¼" : "½", 58, i ? clay : dark)))),

  "g3-sets": () => plate("5 + 4 − 2", "= 7",
    ring(264, 338, 184, teal, 0.14) + ring(492, 338, 184, red, 0.13) +
    wash("M378 193.57A184 184 0 0 1 378 482.43A184 184 0 0 1 378 193.57Z", gold, 0.37, 4) +
    dot(183, 338, dark, 23) + dot(253, 283, dark, 23) + dot(253, 393, dark, 23) +
    repeat(2, i => dot(378, 292 + 92 * i, brass, 23) + dot(537, 292 + 92 * i, red, 23)) +
    label(232, 126, 5, 51, dark) + label(524, 126, 4, 51, clay) +
    line("M378 505v31", brass, 4) + label(378, 587, 2, 48, brass)),

  "g3-perimeter-translation": () => plate("2 × (8 + 5)", "= 26",
    guide("M124 183H636V503") +
    wash("M124 183H316V311H508V439H636V503H124Z", teal, 0.14) +
    line("M124 183H316M316 311H508M508 439H636M124 503H636", teal, 11) +
    line("M124 183V503M316 183V311M508 311V439M636 439V503", red, 11) +
    line("M411 265V196m-12 14 12-14 12 14M548 368H620m-14-12 14 12-14 12", brass) +
    label(380, 561, "8") + label(80, 354, "5"), 70),

  "g3-directions": () => plate("NE ↔ SW", "180°",
    group("translate(378 338)",
      ring(0, 0, 201, brass, 0.04, 4) + ring(0, 0, 177, brass, 0, 3) +
      repeat(32, i => group(`rotate(${i * 11.25})`, line("M0 -201v11", brass, 3))) +
      repeat(8, i => {
        const length = i % 2 ? 160 : 215;
        const color = i === 1 || i === 5 ? red : i % 2 ? brass : teal;
        return group(`rotate(${i * 45})`,
          wash(`M0 0L-27 -64L0 -${length}Z`, color, 0.76, 4) +
          wash(`M0 0L27 -64L0 -${length}Z`, color, 0.14, 4));
      }) + dot(0, 0, ink, 17) +
      label(0, -232, "N") + label(249, 14, "E") + label(0, 265, "S") + label(-249, 14, "W") +
      label(181, -166, "NE", 40, clay) + label(-181, 193, "SW", 40, clay) +
      label(-181, -166, "NW", 36, brass) + label(181, 193, "SE", 36, brass)), 68),

  "g3-single-division": () => plate("609 ÷ 3", "= 203",
    guide("M319 98V576M485 98V576", brass, 3) +
    [2, 0, 3].map((n, i) => label(204 + i * 193, 148, n, 62, i === 1 ? clay : dark)).join("") +
    repeat(3, row => group(`translate(100 ${184 + row * 135})`,
      wash("M0 0H554V108H0Z", teal, 0.05, 4) +
      repeat(2, i => group(`translate(${18 + i * 95} 15)`,
        wash("M0 0H78V78H0Z", teal, 0.24, 4) + squareGrid(10, 10, 7.8, teal, 1))) +
      guide("M278 16H318V92H278Z", red, 4) +
      repeat(3, i => wash(`M${422 + i * 43} 40h28v28h-28Z`, gold, 0.5, 4))))),

  "g3-double-table": () => plate("12 − 8 = 4", "9 − 6 = 3",
    wash("M103 144H653V526H103Z", teal, 0.04, 5) +
    wash("M103 144H653V234H103ZM103 234H203V526H103Z", gold, 0.13, 0) +
    line("M203 144V526M428 144V526M103 234H653M103 380H653", dark, 4) +
    line("M103 144L203 234", brass, 4) + ring(315, 189, 23, teal, 0.32, 5) +
    wash("M541 161L571 212H511Z", red, 0.32, 5) +
    label(153, 322, "A", 45) + label(153, 469, "B", 45) +
    [12, 6, 8, 9].map((n, i) => group(`translate(${223 + i % 2 * 225} ${308 + Math.floor(i / 2) * 146})`,
      wash(`M0 -32h${15 * n}v64H0Z`, i % 2 ? red : teal, 0.28, 5) +
      label(7.5 * n, 14, n, 42))).join(""), 66),

  "g3-two-product": () => plate("14 × 12", "140 + 28 = 168",
    group("translate(132 197)",
      wash("M0 0H420V300H0Z", teal, 0.21) + wash("M0 300H420V360H0Z", red, 0.32) +
      squareGrid(14, 12, 30, brass, 2) + line("M0 300H420", ink, 6) +
      line("M0 -21v-13H420v13M443 0h12V300h-12M443 300h12V360h-12", brass, 4) +
      label(210, -49, 14) + label(500, 165, 10, 43, dark) + label(500, 346, 2, 43, clay) +
      line("M142 115h136v70H142Z", teal, 4, `fill="${ivory}"`) + label(210, 168, 140, 50, dark) +
      line("M166 305h88v50h-88Z", red, 4, `fill="${ivory}"`) + label(210, 344, 28, 40, clay))),

  "g3-area": () => plate("1 dm²", "= 100 cm²",
    group("translate(154 142)",
      wash("M0 0H400V400H0Z", teal, 0.1) +
      wash("M0 360H400V400H0Z", teal, 0.33, 0) + squareGrid(10, 10, 40, teal, 3) +
      wash("M360 0H400V40H360Z", red, 0.52) +
      line("M0 -18v-12H400v12M-18 0h-12V400h12", brass, 4) +
      label(200, -49, "1 dm", 38) + group("translate(-51 200) rotate(-90)", label(0, 0, "1 dm", 38)) +
      line("M412 20H463V65", clay, 4) + dot(380, 20, red, 9) + label(470, 106, "1 cm²", 35, clay) +
      label(200, 460, "10 × 10", 42, dark))),

  "g3-rect-area": () => plate("4 × 3 = 12", "S = a × b",
    group("translate(149 209)",
      repeat(12, i => group(`translate(${i % 4 * 112} ${Math.floor(i / 4) * 112})`,
        wash("M0 0H104V104H0Z", i < 4 ? red : teal, i < 4 ? 0.28 : 0.15, 5) +
        line("M13 36V13H36", i < 4 ? clay : dark, 3) + dot(52, 52, i < 4 ? red : teal, 10))) +
      line("M0 -20v-16H440v16M-20 0h-16V328h16", brass, 5) +
      label(220, -56, 4, 45, clay) + label(-72, 178, 3, 45, dark) +
      repeat(3, i => label(491, 66 + i * 112, 4 * (i + 1), 40, i ? dark : clay))), 68),

  "g3-calendar": () => plate("15:00", "3 + 12 = 15",
    group("translate(378 338)",
      ring(0, 0, 253, dark, 0.04) + dialTicks(243) + ring(0, 0, 161, teal, 0.09, 4) +
      wash("M0 0L214 -57A221.5 221.5 0 0 1 214 57Z", gold, 0.25, 3) +
      repeat(12, i => {
        const angle = (i + 1) * Math.PI / 6;
        const hour = (r, n, color) => label(r * Math.sin(angle), 12 - r * Math.cos(angle), n, 35, color);
        return hour(125, i + 1, dark) + hour(192, i + 13, i === 2 ? clay : ink);
      }) +
      line("M0 0V-96", dark, 9) + line("M0 0H88", red, 13) +
      ring(192, 0, 27, red, 0, 4) + dot(0, 0, ink, 15))),

  "g3-tenths": () => plate("0.4 + 0.3", "= 0.7 m",
    group("translate(98 304)",
      wash("M0 0H560V126H0Z", gold, 0.18, 5) +
      repeat(11, i => line(`M${i * 56} 0v${i % 5 ? 38 : 65}`, ink, 5)) +
      repeat(10, i => line(`M${i * 56 + 28} 0v19`, brass, 3)) +
      wash("M0 -21V-72H224V-21Z", teal, 0.32, 5) +
      wash("M224 -21V-72H392V-21Z", red, 0.35, 5) +
      label(112, -99, "0.4", 46, dark) + label(308, -99, "0.3", 46, clay) +
      label(0, 187, 0) + label(560, 187, "1 m") + label(280, 108, "0.5", 35) +
      guide("M392 -18V208", clay) + line("M0 199v14H392v-14", dark, 5) +
      dot(392, 0, red) + label(196, 269, "0.7 m", 45, dark))),

  "g3-outfits": () => plate("3 × 2 = 6", "2 + 2 + 2",
    group("translate(110 336)",
      line("M0 0L135 -120M0 0H95M0 0L120 107", brass, 5) + dot(0, 0, ink, 14) +
      [teal, red, gold].map((color, i) => group(`translate(184 ${(i - 1) * 164})`,
        line("M85 0L246 -40M85 0L246 40", color, 5) +
        wash("M-24 -48Q0 -12 24 -48L72 -23L52 12L33 3V48H-33V3L-52 12L-72 -23Z", color, 0.31, 5) +
        line("M-28 32H28", color, 4) +
        repeat(2, j => group(`translate(307 ${j ? 40 : -40})`,
          wash("M-29 -28H29L39 28H8L0 5L-8 28H-39Z", j ? brass : dark, j ? 0.24 : 0.55, 4) +
          line("M-29 -15H29", j ? brass : dark, 4))))).join(""))),

  "g3-working-backward": () => plate("18 ÷ 2 − 4", "= 5",
    group("translate(151 338)",
      repeat(2, i => group(`translate(${i * 225} 0)`,
        line("M0 -80C0 -211 225 -211 225 -80l-13 -20m13 20 13-20", teal, 7) +
        line("M225 80C225 211 0 211 0 80l-13 20m13-20 13 20", red, 7) +
        label(112, -202, i ? "×2" : "+4", 46, dark) + label(112, 239, i ? "÷2" : "−4", 46, clay))) +
      guide("M64 0H161M289 0H386") +
      [5, 9, 18].map((n, i) => ring(i * 225, 0, 61, i ? teal : red, 0.14) +
        label(i * 225, 19, n, 55)).join("")), 66),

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
