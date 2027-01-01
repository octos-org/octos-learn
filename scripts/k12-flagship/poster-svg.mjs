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

  "g4-large-numbers": () => plate("306247000", "≈ 30625 万",
    ["3", "0624", "7000"].map((digits, i) => {
      const width = digits.length * 55;
      const color = [brass, teal, red][i];
      return group(`translate(${[108, 190, 437][i]} 188)`,
        wash(`M0 0h${width}v102H0Z`, color, 0.12, 4) +
        label(width / 2, -28, ["亿级", "万级", "个级"][i], 33, color) +
        repeat(digits.length, j => label(27.5 + j * 55, 70, digits[j], 55)) +
        line(`M0 121v14h${width}v-14`, color, 4));
    }).join("") +
    line("M122 463H632", ink, 5) + repeat(11, i =>
      line(`M${122 + 51 * i} 463v${i % 5 ? 12 : 25}`, ink, 4)) +
    guide("M377 418V463") + dot(479, 463) + dot(632, 463, dark) +
    line("M479 432Q555 356 632 432l-21 -2m21 2-2-21", red, 6) +
    label(154, 547, "30624 万", 36) + label(601, 547, "30625 万", 36, dark), 64),

  "g4-land": () => plate("1 km²", "= 100 ha",
    group("translate(102 176)",
      wash("M0 0H340V340H0Z", teal, 0.12) + squareGrid(10, 10, 34, teal, 2.5) +
      wash("M306 136H340V170H306Z", red, 0.65, 4) +
      line("M0 -26v-12H340v12", brass, 4) + label(170, -56, "1 km", 43) +
      label(170, 400, "10 × 10", 45, dark)) +
    guide("M442 312L512 246M442 346L512 400", brass, 3) +
    wash("M512 246H666V400H512Z", red, 0.18) +
    repeat(5, i => line(`M${524 + i * 32} 260v126`, clay, 3)) +
    line("M512 225v-9H666v9", brass, 4) + label(589, 196, "100 m", 37) +
    label(589, 461, "1 ha", 47, clay)),

  "g4-angles": () => plate("60°", "180° − 120°",
    group("translate(378 465)",
      wash("M-276 0A276 276 0 0 1 276 0Z", teal, 0.06, 5) +
      repeat(37, i => group(`rotate(${5 * i - 180})`,
        line(`M272 0h-${i % 6 ? (i % 2 ? 12 : 21) : 32}`, i === 24 ? red : brass, i % 6 ? 3 : 5))) +
      repeat(7, i => {
        const a = i * Math.PI / 6;
        const baseline = i === 0 || i === 6 ? -20 : 10;
        return label(319 * Math.cos(a), -319 * Math.sin(a) + baseline, 180 - i * 30, 32, brass) +
          label(204 * Math.cos(a), -204 * Math.sin(a) + baseline, i * 30, 34, i === 2 ? clay : dark);
      }) +
      wash("M0 0H116A116 116 0 0 0 58 -100.46Z", gold, 0.27, 4) +
      line("M-15 0H158", dark, 8) + line("M0 0L80 -138.56", red, 8) +
      dot(0, 0, ink, 14) + dot(80, -138.56) +
      line("M-276 24v28H276V24", teal, 5) + label(0, 120, "60°", 49, clay))),

  "g4-wide-product": () => plate("125 × 16", "1250 + 750 = 2000",
    group("translate(158 160)",
      repeat(2, row => group(`translate(0 ${row * 220})`,
        wash(`M0 0H368v${row ? 132 : 220}H0Z`, row ? red : teal, 0.16) +
        wash(`M368 0H460v${row ? 132 : 220}H368Z`, gold, 0.22) +
        label(-47, row ? 81 : 125, row ? 6 : 10, 43, row ? clay : dark) +
        label(184, row ? 85 : 129, row ? 600 : 1000, 56) +
        label(414, row ? 79 : 123, row ? 150 : 250, 37))) +
      label(184, -27, 100, 44) + label(414, -27, 25, 44) +
      line("M0 378v12H460v-12", brass, 4) + label(230, 443, 125, 44, dark)), 69),

  "g4-rates": () => plate("6 × 3 = 18", "60 × 3 = 180",
    repeat(3, i => group(`translate(${198 + i * 180} 0)`,
      wash("M-78 141H39L78 202L39 263H-78Z", teal, 0.15, 5) +
      ring(45, 202, 8, brass, 0, 4) + label(-17, 220, "¥6", 53, dark) +
      guide("M0 292V348", brass, 3) +
      line("M-90 457H90", red, 8) + label(0, 420, "60 km", 38, clay) +
      label(0, 536, "1 h", 40))) +
    repeat(4, i => dot(108 + i * 180, 457, ink, 14)), 65),

  "g4-parallel": () => plate("AB ∥ DC", "AH ⊥ DC",
    guide("M99 494V174H499V494", brass) +
    line("M99 174A320 320 0 0 1 249 211.33l-20 3m20-3-8-18", red, 6) +
    wash("M249 211.33H649L499 494H99Z", teal, 0.12) +
    line("M249 211.33V494", red, 5) + line("M249 463H280V494", ink, 4) +
    line("M437 199.33l16 12-16 12M287 482l16 12-16 12", dark, 5) +
    dot(249, 211.33) + dot(649, 211.33, dark) + dot(499, 494, dark) + dot(99, 494, dark) + dot(249, 494) +
    label(249, 148, "A") + label(650, 148, "B") + label(499, 555, "C") +
    label(99, 555, "D") + label(249, 555, "H", 42, clay)),

  "g4-two-division": () => plate("168 ÷ 24", "= 84 ÷ 12 = 7",
    [6, 7, 8].map((q, i) => group(`translate(${170 + 208 * i} 0)`,
      label(0, 151, "× " + q, 47, i === 1 ? dark : brass) +
      ring(0, 249, 71, i === 1 ? teal : brass, i === 1 ? 0.2 : 0.04, 5) +
      label(0, 266, 24 * q, 49) + guide("M0 338V416", brass, 3) +
      dot(0, 431, i === 1 ? dark : red, 13))).join("") +
    line("M94 431H145M195 431H353M403 431H561M611 431H662", ink, 5) +
    repeat(2, i => group(`translate(${170 + 416 * i} 455) scale(${i ? -1 : 1} 1)`,
      line("M0 0Q96 126 192 0l-22 5m22-5-2 22", i ? red : teal, 6))) +
    label(274, 572, "+24", 44, dark) + label(482, 572, "−24", 44, clay)),

  "g4-bar-charts": () => plate("4 × 2 = 8", "8 − 6 = 2",
    repeat(6, i => group(`translate(144 ${528 - 80 * i})`,
      line("M-12 0H522", brass, 2.5, 'opacity="0.45"') +
      label(-42, 13, i * 2, 38))) +
    [4, 8, 6, 10].map((n, i) => group(`translate(${220 + 122 * i} 528)`,
      wash(`M-38 0v-${n * 40}h76V0Z`, i === 1 ? red : teal, 0.33, 5) +
      label(0, 59, "ABCD"[i], 41, i === 1 ? clay : dark))).join("") +
    line("M144 94V528H676", ink, 5) +
    line("M281 208h12V288h-12", red, 5)),

  "g4-optimize": () => plate("3 × 2 = 6", "3 × 3 min = 9 min",
    [["A", "B"], ["A", "C"], ["B", "C"]].map((pair, i) =>
      group(`translate(${180 + 198 * i} 0)`,
        line("M-14 383V436a14 14 0 0 0 28 0V383", brass, 7) +
        wash("M-87 188a87 87 0 0 1 174 0V297a87 87 0 0 1-174 0Z", brass, 0.06, 5) +
        pair.map((cake, j) => {
          const flipped = i === 2 || (i === 1 && j === 0);
          const color = flipped ? red : teal;
          return group(`translate(0 ${188 + j * 109})`,
            ring(0, 0, 47, color, 0.21, 5) + label(0, 10, cake, 44) +
            (flipped ? dot(-10, 30, red, 6) + dot(10, 30, red, 6) : dot(0, 30, dark, 6)));
        }).join("") +
        label(0, 564, "3 min", 38))).join("") +
    line("M81 498H675", brass, 4) + repeat(4, i => dot(81 + i * 198, 498, dark, 10)), 67),

  "g4-page-digit-counting": () => plate("9 + 3 × 2", "= 15",
    line("M378 383Q251 341 100 383V151M378 383Q505 341 656 383V151", brass, 5) +
    repeat(2, i => group(`translate(378 0) scale(${i ? 1 : -1} 1)`,
      wash("M0 155Q113 90 255 132V354Q129 315 0 371Z", i ? red : teal, 0.1, 5) +
      repeat(3, j => line(`M37 ${177 + j * 33}q84 -33 179 -12`, brass, 3)))) +
    label(246, 306, 9, 56, dark) + label(510, 306, 10, 56, clay) +
    repeat(9, i => wash(`M${95 + i * 36} 451h30v51h-30Z`, teal, 0.25, 3)) +
    repeat(3, i => group(`translate(${433 + i * 80} 451)`,
      wash("M0 0h30v51H0ZM36 0h30v51H36Z", red, 0.25, 3))) +
    label(254, 566, "1 – 9", 40, dark) + label(548, 566, "10 – 12", 40, clay), 68),

  "g4-nested-operations": () => plate("48 ÷ 8", "= 6",
    label(378, 190, "48 ÷ [2 × (3 + 1)]", 63) +
    line("M415 216v16H595v-16M505 232v32", red, 5) +
    ring(505, 313, 46, red, 0.15, 5) + label(505, 331, 4, 52, clay) +
    label(350, 330, "2 ×", 53) +
    line("M286 377v16H600v-16M443 393v27", teal, 5) +
    ring(443, 469, 46, teal, 0.15, 5) + label(443, 487, 8, 52, dark) +
    label(232, 486, "48 ÷", 53) +
    line("M155 534v16H501v-16", brass, 5)),

  "g4-cube-views": () => {
    const cube = (x, y, color) => group(`translate(${x} ${y})`,
      line("M0 0v-94l82-41 82 41V0L82 41Z", ivory, 0, `fill="${ivory}"`) +
      wash("M0 -94l82-41 82 41-82 41Z", color, 0.1, 5) +
      wash("M0 -94l82 41V41L0 0Z", color, 0.27, 5) +
      wash("M82 -53l82-41V0L82 41Z", color, 0.46, 5));
    return plate("2 + 1 + 1", "= 4",
      cube(191, 372, teal) + cube(109, 413, teal) + cube(191, 454, teal) + cube(109, 319, red) +
      line("M111 534l50-25m-18-5 18 5-6 18M192 95v54m-12-17 12 17 12-17M72 167l50 25m-18 5 18-5-6-18", brass, 5) +
      guide("M407 106V568", brass, 3) +
      [["正面", 0, 2, 3], ["上面", 2, 0, 3], ["左面", 1, 2, 3]].map(([view, top, ...base], i) =>
        group(`translate(550 ${91 + 183 * i})`,
          label(-78, 75, view, 34, dark) +
          [top, ...base].map(cell => wash(`M${cell % 2 * 62} ${Math.floor(cell / 2) * 62}h62v62h-62Z`,
            cell === top ? red : teal, 0.24, 4)).join(""))).join(""), 69);
  },

  "g4-operation-laws": () => plate("25 × 6", "100 + 50 = 150",
    group("translate(123 166)",
      repeat(6, i => {
        const color = i % 3 === 2 ? red : teal;
        return group(`translate(${i % 3 * 168 + (i % 3 === 2 ? 16 : 0)} ${Math.floor(i / 3) * 168})`,
          wash("M0 0H160V160H0Z", color, 0.14, 4) + squareGrid(5, 5, 32, color, 2));
      }) +
      label(164, -30, "25 × 4", 44, dark) + label(432, -30, "25 × 2", 44, clay) +
      line("M0 353v14H328v-14M352 353v14H512v-14", brass, 4) +
      label(164, 425, 100, 53, dark) + label(432, 425, 50, 53, clay))),

  "g4-decimals": () => plate("0.03 × 10", "= 0.3",
    repeat(2, i => group(`translate(${90 + 316 * i} 211)`,
      wash(i ? "M0 0H260V78H0Z" : "M0 0H78V26H0Z", i ? teal : red, 0.45, 0) +
      squareGrid(10, 10, 26, brass, 2) +
      line("M0 0H260V260H0Z", i ? teal : red, 5) +
      label(130, 339, i ? "0.3" : "0.03", 56, i ? dark : clay))) +
    line("M220 181Q378 37 536 181l-25-3m25 3-6-24", brass, 5) +
    label(378, 176, "×10", 44), 66),

  "g4-triangles": () => plate("180°", "∠A + ∠B + ∠C",
    wash("M128 367L308 127L628 367Z", teal, 0.07, 6) +
    wash("M128 367l48-64A80 80 0 0 1 208 367Z", teal, 0.38, 4) +
    wash("M628 367H548A80 80 0 0 1 564 319Z", red, 0.4, 4) +
    wash("M308 127l48 36a60 60 0 0 1-84 12Z", gold, 0.44, 4) +
    guide("M308 127V367", dark, 4) + line("M308 339H336V367", dark, 4) +
    label(97, 382, "A", 43, dark) + label(308, 97, "B", 43, brass) + label(666, 382, "C", 43, clay) +
    group("translate(378 560)",
      wash("M0 0H-123A123 123 0 0 1-73.8-98.4Z", teal, 0.38, 4) +
      wash("M0 0L-73.8-98.4A123 123 0 0 1 98.4-73.8Z", gold, 0.44, 4) +
      wash("M0 0L98.4-73.8A123 123 0 0 1 123 0Z", red, 0.4, 4) +
      line("M-183 0H183", ink, 5) + dot(0, 0, ink, 10))),

  "g4-decimal-sums": () => plate("3.4 + 2.15", "= 5.55",
    wash("M305 98H365V575H305Z", gold, 0.11, 0) +
    guide("M335 100V575", brass, 3) +
    [dark, teal, red].map((color, i) =>
      line(`M${[191, 375, 515][i]} 112h116`, color, 6)).join("") +
    ["340", "215", "555"].map((digits, row) => group(`translate(0 ${214 + row * 156})`,
      repeat(3, i => label([249, 433, 573][i], 0, digits[i], 88,
        row === 0 && i === 2 ? brass : row === 2 ? dark : ink)) +
      dot(335, 0, red, 14))).join("") +
    label(125, 370, "+", 81, clay) + line("M95 417H656", ink, 6), 63),

  "g4-grid-motion": () => plate("A → A′", "+6",
    group("translate(90 170)",
      squareGrid(12, 7, 48, brass, 2) + line("M0 0H576V336H0Z", brass, 3) +
      repeat(2, i => group(`translate(${144 + 288 * i} 0)`,
        guide("M0 0V355", dark, 4) +
        repeat(2, side => group(`scale(${side ? 1 : -1} 1)`,
          wash("M0 144L96 48V144L48 192L96 288L0 240Z", side ? red : teal, i ? 0.33 : 0.12, 5))) +
        dot(-96, 48, dark) + label(-96, -33, i ? "A′" : "A", 45, dark))) +
      line("M48 33V-10H336V33", ink, 4) +
      line("M144 391H432l-17-11m17 11-17 11", brass, 5) +
      repeat(6, i => dot(144 + 48 * i, 391, i % 2 ? gold : brass, 9)) +
      label(192, -31, 6, 42))),

  "g4-mean-and-grouped-bars": () => plate("18 ÷ 3", "= 6",
    repeat(3, i => group(`translate(${213 + 171 * i} 523)`,
      [4 + 2 * i, 8 - 2 * i].map((n, j) => group(`translate(${j * 68 - 34} 0)`,
        wash(`M-28 0v-${n * 40}h56V0Z`, j ? red : teal, 0.32, 5) +
        label(0, -n * 40 - 17, n, 38, j ? clay : dark))).join("") +
      label(0, 57, i + 1, 40))) +
    line("M107 127V523H667", ink, 5) + guide("M109 283H664", dark, 4) +
    label(72, 297, 6, 42, dark) +
    line("M521 139C403 38 138 53 179 262l-15-17m15 17 8-21", teal, 5)),

  "g4-sum-difference": () => plate("30 − 6", "24 ÷ 2 = 12",
    group("translate(88 0)",
      guide("M0 172V488M328 172V488", brass, 3) +
      repeat(2, i => group(`translate(0 ${205 + 161 * i})`,
        wash("M0 0H328V85H0Z", teal, 0.16) + label(164, 61, "?", 55, dark))) +
      wash("M328 366H492V451H328Z", red, 0.2) +
      label(410, 426, 6, 51, clay) +
      line("M0 161v-16H328v16", brass, 5) + label(164, 117, 12, 46, dark) +
      line("M0 498v16H492v-16", brass, 5) + label(246, 575, 18, 46, dark) +
      line("M519 205q19 0 19 23v77q0 23 16 23-16 0-16 23v77q0 23-19 23", brass, 4) +
      label(595, 343, 30, 42))),

  "g4-ages": () => plate("12 − 6", "15 − 9 = 6",
    repeat(3, i => group(`translate(${149 + 224 * i} ${305 - 87 * i})`,
      guide("M0 0V52M0 122V174", brass, 3) +
      label(0, -32, 9 + 3 * i, 46, dark) + label(0, 240, 3 + 3 * i, 46, clay) +
      ring(0, 87, 31, ivory, 1, 2) + label(0, 100, 6, 39, brass))) +
    repeat(2, i => group(`translate(149 ${305 + 174 * i})`,
      line("M-44 17L492 -191", i ? red : teal, 7) +
      repeat(3, j => dot(224 * j, -87 * j, i ? red : dark, 13)))) +
    line("M149 588H597l-17-11m17 11-17 11", brass, 4) +
    repeat(3, i => dot(149 + i * 224, 588, brass, 9)) +
    label(261, 568, "+3", 34) + label(485, 568, "+3", 34)),

  "g4-chicken-rabbit": () => {
    // Only the sign shows the species. The fence hides which feet belong to each head.
    const eyes = (x, y) => dot(x - 15, y, ink, 7) + dot(x + 15, y, ink, 7);
    const sign = line("M184 136H572a60 60 0 0 1 0 120H184a60 60 0 0 1 0-120Z", brass, 5, `fill="${ivory}"`) +
      group("translate(184 196)",
        wash("M-24 -30Q-40 -64 -15 -57Q-6 -85 9 -60Q35 -72 23 -30Z", red, 0.95, 5) +
        ring(0, 0, 42, gold, 0.32) + eyes(0, -4) + wash("M-12 10H12L0 24Z", red, 0.9, 4)) +
      group("translate(572 196)",
        wash("M-29 -26C-69 -117 -16 -133 -9 -40M9 -40C16 -133 69 -117 29 -26", teal, 0.22, 6) +
        ring(0, 0, 42, teal, 0.14) + eyes(0, -4) + line("M-10 20Q0 27 0 9Q0 27 10 20", dark, 4) +
        wash("M-6 8H6L0 14Z", red, 1, 3)) +
      label(378, 212, "各抬两只脚", 48);
    const heads = repeat(8, i => group(`translate(${133 + i * 70} 380)`,
      ring(0, 0, 30, teal, 0.55, 3) + eyes(0, -6)));
    const feet = repeat(22, i => group(`translate(${122 + i * 24} 468)`,
      line("M0 0v58q0 6 9 6", brass, 10)));
    const fence = wash("M98 300H658V443H98Z", ink, 0.98) +
      `<g id="heads">${heads}</g><g id="feet">${feet}</g>` +
      repeat(2, i => group(`translate(0 ${282 + 132 * i})`,
        line("M78 0H678V58H78Z", brass, 6, 'fill="#edd4a4"') +
        line("M126 22H288M466 36H614M318 36H354", gold, 4))) +
      repeat(2, i => group(`translate(${86 + 584 * i} 0)`,
        line("M-18 539V283L0 264L18 283V539Z", brass, 5, 'fill="#e2b979"') +
        dot(0, 311, ink, 7) + dot(0, 443, ink, 7))) +
      line("M68 540H688", dark, 6);
    return plate("8 个头", "22 只脚", sign + fence);
  },

  "g4-inclusion-exclusion-venn": () => plate("两张名单", "一共几人？",
    ring(278, 338, 180, teal, 0.17) + ring(478, 338, 180, red, 0.15) +
    wash("M378 188.33A180 180 0 0 1 378 487.67A180 180 0 0 1 378 188.33Z", gold, 0.53, 4) +
    // Each bracket spans a whole club, including the shared members.
    line("M98 149V130H458V149", teal, 5) + label(278, 109, "画画组 28 人", 46, dark) +
    line("M298 527V546H658V527", red, 5) + label(478, 601, "音乐组 24 人", 46, clay) +
    group("translate(199 338) rotate(-20)",
      line("M-8 61C-87 51 -79 -61 4 -61C65 -61 83 6 43 12Q13 12 18 39Q23 66 -8 61Z", dark, 6, `fill="${ivory}"`) +
      ring(-17, 19, 11, dark, 0.14, 4) + dot(-35, -18, teal, 12) +
      dot(0, -35, gold, 12) + dot(34, -19, red, 12)) +
    group("translate(557 338)",
      wash("M-28 -36L49 -56V-34L-28 -14Z", clay, 1, 6) +
      line("M-28 -14V43M49 -34V23", clay, 9) +
      repeat(2, i => group(`translate(${-44 + i * 77} ${46 - i * 20}) rotate(-24)`,
        `<ellipse rx="23" ry="16" fill="${clay}"/>`))) +
    label(378, 355, "10 人", 48), 72),

  "g4-meeting-speed": () => plate("600 ÷ 100", "t = 6 min",
    axis(140, 502) + guide("M140 142H620V502") +
    wash("M140 502L620 142V502Z", teal, 0.14) +
    wash("M140 142L620 382V142Z", red, 0.13) +
    guide("M428 286V502") + dot(428, 286) + label(428, 556, 6) +
    label(296, 192, "40", 44, clay) + label(267, 479, "60", 44, dark), 69),

  "g5-train-bridge": () => plate("车尾离桥时", "车头走了多远？",
    // The nose is just reaching the near bank. Both dimensions use 1.5 px per metre.
    wash("M86 357H236V484L173 384H86Z", gold, 0.2, 5) +
    repeat(3, i => group(`translate(${236 + 150 * i} 357)`,
      wash("M0 126V0H150V126H139V96a64 64 0 0 0-128 0v30Z", teal, 0.23, 6) +
      line("M31 127q11 -10 22 0t22 0t22 0t22 0", teal, 5))) +
    line("M74 354H696", dark, 10) + line("M236 375H686", teal, 4) +
    line("M86 327V257H167Q189 257 199 271L231 307Q236 312 236 327Z", clay, 6, 'fill="#f3c499"') +
    line("M164 259V326M88 307H224", clay, 5) +
    line("M181 274H201L218 294H181Z", ink, 3, `fill="${ink}"`) +
    repeat(2, i => line(`M${103 + 31 * i} 283h12`, ink, 13)) +
    repeat(3, i => dot(109 + 50 * i, 338, ink, 13)) +
    guide("M236 221V353", red, 4) + dot(236, 322, red, 11) +
    line("M283 285H535l-24 -17m24 17-24 17", red, 8) +
    line("M86 221V198H236V221", clay, 5) + label(161, 171, "100 m", 49, clay) +
    line("M236 506V525H686V506", dark, 5) + label(461, 585, "300 m", 49, dark), 64),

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

  "g11-derivative-zeros": () => {
    // Show the parameter's vertical motion without fixing a zero line or marking roots.
    const cubic = t => {
      const x = 4.2 * t - 2.1;
      return [329 + 110 * x, 338 - 56 * (x ** 3 - 3 * x)];
    };
    return plate("x³ − 3x + a", "不同零点有几个？",
      [-72, 72].map(dy => group(`translate(0 ${dy})`,
        `<g opacity="0.65" stroke-dasharray="12 12">${curve(cubic, brass, 5)}</g>`)).join("") +
      curve(cubic, teal, 9) +
      line("M621 163V513M605 184L621 163L637 184M605 492L621 513L637 492", red, 7) +
      dot(621, 338, red, 19) + label(668, 355, "a", 54, clay), 68);
  },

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
