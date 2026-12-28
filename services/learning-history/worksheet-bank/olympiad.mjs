// Grade 2 competition problems. Generate from feasible arrangements, then ask for a hidden quantity.
import { grid, range } from "./questions.mjs";

const list = values => values.join("、");
const plus = values => values.join(" + ");

export const INTERVALS = [
  {
    family_id: "interval-tree-and-lamp", level: 4, taxonomy_topic_id: "cn:math:g3:tree-planting",
    domain: () => grid({ gaps: range(4, 9), distance: range(3, 8), pots: range(2, 5) }),
    make({ gaps, distance, pots }) {
      const length = gaps * distance, total = gaps * pots;
      return {
        prompt: `路长${length}米，沿一侧每隔${distance}米种一棵树，两端都种。相邻两树间摆${pots}盆花，一共摆多少盆花？`,
        answer: total, unit: "盆",
        explanation: `花摆在树之间，只数空隙。路刚好分成 ${length} ÷ ${distance} = ${gaps} 段，每段摆 ${pots} 盆，一共 ${gaps} × ${pots} = ${total} 盆。`,
      };
    },
  },
  {
    family_id: "interval-stairs-with-rest", level: 4, taxonomy_topic_id: "cn:math:g5:loop-trees",
    domain: () => grid({ top: range(6, 10), minutes: range(2, 5), rest: range(1, 3) }),
    make({ top, minutes, rest }) {
      const flights = top - 1, stops = Math.floor((flights - 1) / 2), climb = flights * minutes, pause = stops * rest;
      return {
        prompt: `从1楼爬到${top}楼，每爬一层用${minutes}分钟，每爬完两层休息${rest}分钟。到${top}楼不休息，共用几分钟？`,
        answer: climb + pause, unit: "分钟",
        explanation: `要爬 ${top} - 1 = ${flights} 层，走了 ${flights} × ${minutes} = ${climb} 分钟。只在${list(range(1, stops).map(i => i * 2 + 1))}楼休息，共 ${stops} × ${rest} = ${pause} 分钟。合起来用 ${climb} + ${pause} = ${climb + pause} 分钟。`,
      };
    },
  },
  {
    family_id: "interval-square-two-rings", level: 5, taxonomy_topic_id: "cn:math:g5:loop-trees",
    domain: () => grid({ outer: range(5, 14), inner: range(3, 13) }, ({ outer, inner }) => outer > inner),
    make({ outer, inner }) {
      const side = outer + inner - 2, total = side * 4;
      return {
        prompt: `花盆摆成内外两个正方形。外圈每边${outer}盆，内圈每边${inner}盆，都包括两端的角。每个角只有一盆，一共多少盆？`,
        answer: total, unit: "盆",
        explanation: `顺着每圈走，每边都算起点，不算终点，这样角就只算一次。内外两圈同一方向共算 ${outer} - 1 + ${inner} - 1 = ${side} 盆。四个方向共 ${plus(Array(4).fill(side))} = ${total} 盆。`,
      };
    },
  },
];

export const QUEUES = [
  {
    family_id: "queue-rect-grid", level: 4, taxonomy_topic_id: "cn:math:g1:queue",
    domain: () => grid({ front: range(2, 5), back: range(2, 5), left: range(2, 5), right: range(2, 5) },
      ({ front, back, left, right }) => front + back !== left + right),
    make({ front, back, left, right }) {
      const rows = front + back - 1, columns = left + right - 1;
      return {
        prompt: `同学们排成实心长方形。乐乐从前数第${front}排，从后数第${back}排，从左数第${left}列，从右数第${right}列。一共多少人？`,
        answer: rows * columns, unit: "人",
        explanation: `前后数都算了乐乐这一排，共 ${front} + ${back} - 1 = ${rows} 排。左右数也多算了一列，共 ${left} + ${right} - 1 = ${columns} 列。每排 ${columns} 人，一共 ${rows} × ${columns} = ${rows * columns} 人。`,
      };
    },
  },
  {
    family_id: "queue-between-crossed", level: 5, taxonomy_topic_id: "cn:math:g1:queue",
    domain: () => grid({ total: range(14, 22), front: range(9, 15), back: range(9, 15) },
      ({ total, front, back }) => Math.max(front, back) < total && front + back >= total + 3),
    make({ total, front, back }) {
      const second = total - back + 1, between = front - second - 1;
      return {
        prompt: `${total}人排成一队。甲从前数第${front}，乙从后数第${back}。甲和乙之间隔着几个人？`,
        answer: between, unit: "人",
        explanation: `都从前数，乙排第 ${total} - ${back} + 1 = ${second}，原来乙在甲前面。从乙的下一位数到甲的前一位，中间有 ${front} - ${second} - 1 = ${between} 人。`,
      };
    },
  },
  {
    family_id: "overlap-three-unequal", level: 5, taxonomy_topic_id: "cn:math:g3:sets",
    domain: () => grid({ first: range(15, 18), middle: range(20, 23), last: range(25, 28), left: [2, 4], right: [3, 5] }),
    make({ first, middle, last, left, right }) {
      const laid = first + middle + last, total = laid - left - right;
      return {
        prompt: `三块木板分别长${first}、${middle}、${last}厘米，依次搭接成一条，全长${total}厘米。第一处重叠${left}厘米，第二处重叠的部分长几厘米？`,
        answer: right, unit: "厘米",
        explanation: `不重叠时共长 ${first} + ${middle} + ${last} = ${laid} 厘米。两个接头一共重叠 ${laid} - ${total} = ${left + right} 厘米。去掉第一处，第二处重叠 ${left + right} - ${left} = ${right} 厘米。`,
      };
    },
  },
];

export const EQUALIZING = [
  {
    family_id: "equalizing-buy-and-give", level: 4, taxonomy_topic_id: "cn:math:g1:balance",
    domain: () => grid({ first: range(15, 19), second: range(10, 14), more: range(2, 6), extra: range(2, 6) },
      ({ first, second, more, extra }) => first + more > second + extra && (first + more - second - extra) % 2 === 0 && more !== extra),
    make({ first, second, more, extra }) {
      const a = first + more, b = second + extra, difference = a - b;
      return {
        prompt: `甲有${first}本书，乙有${second}本书。甲又买了${more}本，乙又买了${extra}本。甲给乙几本书就一样多？`,
        answer: difference / 2, unit: "本",
        explanation: `现在甲有 ${first} + ${more} = ${a} 本，乙有 ${second} + ${extra} = ${b} 本。甲比乙多 ${a} - ${b} = ${difference} 本。每给一本，甲少一本，乙多一本，差就少两本，所以给 ${difference} ÷ 2 = ${difference / 2} 本。`,
      };
    },
  },
  {
    family_id: "equalizing-three-baskets-reverse", level: 5, taxonomy_topic_id: "cn:math:g3:working-backward",
    domain: () => grid({ first: range(2, 6), second: range(2, 6), each: range(9, 16) }, ({ first, second }) => first !== second),
    make({ first, second, each }) {
      const a = each + first, b = each + second - first;
      return {
        prompt: `把甲筐的${first}个苹果放进乙筐，再把乙筐的${second}个放进丙筐，三筐就各有${each}个。原来甲筐和乙筐各有多少个？`,
        blanks: ["甲筐", "乙筐"], row: [a, b], unit: "个",
        explanation: `倒着搬，先从丙筐拿回 ${second} 个，乙筐就有 ${each} + ${second} = ${each + second} 个。再从乙筐还给甲筐 ${first} 个，甲筐原有 ${each} + ${first} = ${a} 个，乙筐原有 ${each + second} - ${first} = ${b} 个。`,
      };
    },
  },
  {
    family_id: "equalizing-age-times-later", level: 5, taxonomy_topic_id: "cn:math:g4:ages",
    domain: () => grid({ later: range(7, 9), years: range(1, 4), times: range(3, 6) },
      ({ later, years, times }) => later - years >= 5 && later * times - years >= 23 && later * times - years <= 50),
    make({ later, years, times }) {
      const child = later - years, adult = later * times - years, sum = adult + child, then = sum + years * 2;
      return {
        prompt: `大人和小朋友今年的年龄加起来是${sum}岁。${years}年后，大人的年龄正好是小朋友的${times}倍。今年两人各几岁？`,
        blanks: ["大人", "小朋友"], row: [adult, child], unit: "岁",
        explanation: `两人都长大了，${years}年后共 ${sum} + ${years} + ${years} = ${then} 岁。小朋友占一份，大人占 ${times} 份，每份 ${then} ÷ ${times + 1} = ${later} 岁。今年小朋友 ${later} - ${years} = ${child} 岁，大人 ${sum} - ${child} = ${adult} 岁。`,
      };
    },
  },
];

export const PATTERNS = [
  {
    family_id: "pattern-growing-beads", level: 4, taxonomy_topic_id: "cn:math:g6:number-shapes",
    domain: () => grid({ length: range(15, 44), colour: ["red", "blue"] }),
    make({ length, colour }) {
      const starts = [1];
      while (starts.at(-1) + starts.length + 1 <= length) starts.push(starts.at(-1) + starts.length + 1);
      const red = starts.length, blue = length - red, askRed = colour === "red";
      return {
        prompt: `按“1红1蓝、1红2蓝、1红3蓝、1红4蓝……”串珠子，每组比前一组多一颗蓝珠。前${length}颗里有几颗${askRed ? "红" : "蓝"}珠？`,
        answer: askRed ? red : blue, unit: "颗",
        explanation: `每组开头是红珠，从第1颗起，依次往后跳2、3、4……格。前${length}颗中红珠在第${list(starts)}颗，共${red}颗。下一颗红珠在第 ${starts.at(-1)} + ${red + 1} = ${starts.at(-1) + red + 1} 颗，已超出范围。${askRed ? "" : `蓝珠有 ${length} - ${red} = ${blue} 颗。`}`,
      };
    },
  },
  {
    family_id: "pattern-interleaved-two", level: 4, taxonomy_topic_id: "cn:math:g1:patterns",
    domain: () => grid({ start: range(2, 6), high: range(35, 42), step: range(2, 6) }),
    make({ start, high, step }) {
      const next = start * 8, lower = high - step * 3;
      return {
        prompt: `两列数交替出现，一列每次翻倍，另一列每次减去同一个数。${list([start, high, start * 2, high - step, start * 4, high - step * 2])}……接下来应该依次填哪两个数？`,
        blanks: ["第一个", "第二个"], row: [next, lower],
        explanation: `隔一个看一个，${list([start, start * 2, start * 4])}每次翻倍，下一个是 ${start * 4} + ${start * 4} = ${next}。另一列${list([high, high - step, high - step * 2])}每次少${step}，下一个是 ${high - step * 2} - ${step} = ${lower}。`,
      };
    },
  },
  {
    family_id: "pattern-snake-grid", level: 5, taxonomy_topic_id: "cn:math:g2:cycles",
    domain: () => grid({ number: range(13, 68) }),
    make({ number }) {
      const row = Math.ceil(number / 4), end = row * 4, odd = row % 2 === 1;
      const column = odd ? number - (end - 4) : end - number + 1;
      const counted = row <= 8 ? `${row} × 4 = ${end}` : `先数8行有32个数，再数${row - 8}行有 ${row - 8} × 4 = ${end - 32} 个，共 32 + ${end - 32} = ${end}`;
      return {
        prompt: `每行4个数，左右交替拐弯。各行从左看依次是1、2、3、4，8、7、6、5，9、10、11、12……${number}在第几行、从左数第几列？`,
        blanks: ["第几行", "第几列"], row: [row, column], units: ["行", "列"],
        explanation: `每行4个，${counted} 个。第${row}行从左数是${list(odd ? range(end - 3, end) : range(end - 3, end).reverse())}，所以${number}在第${column}列。`,
      };
    },
  },
];

export const SUBSTITUTION = [
  {
    family_id: "substitution-three-chain", level: 4, taxonomy_topic_id: "cn:math:g3:multiplicative-comparison",
    domain: () => grid({ rate: range(2, 4), apples: range(2, 6), melons: range(2, 4), pineapples: range(1, 4) },
      ({ rate, melons, pineapples }) => rate * melons + pineapples <= 9),
    make({ rate, apples, melons, pineapples }) {
      const swapped = melons * rate, all = swapped + pineapples;
      return {
        prompt: `一个西瓜能换${rate}个菠萝，一个菠萝能换${apples}个苹果。${melons}个西瓜和${pineapples}个菠萝一共能换多少个苹果？`,
        answer: all * apples, unit: "个",
        explanation: `先把西瓜换成菠萝，能换 ${melons} × ${rate} = ${swapped} 个。加上原有的，共 ${swapped} + ${pineapples} = ${all} 个菠萝。再换成苹果，能换 ${all} × ${apples} = ${all * apples} 个。`,
      };
    },
  },
  {
    family_id: "substitution-excess-deficit", level: 5, taxonomy_topic_id: "cn:math:g5:surplus-and-shortfall",
    domain: () => grid({ kids: range(4, 9), low: range(2, 5), difference: [2, 3], extra: range(1, 6) },
      ({ kids, difference, extra }) => extra < kids && kids * difference - extra <= 12),
    make({ kids, low, difference, extra }) {
      const high = low + difference, short = kids * difference - extra, total = kids * low + extra;
      return {
        prompt: `老师分糖，每人分${low}颗就多${extra}颗，每人分${high}颗就少${short}颗。有几个小朋友？一共有几颗糖？`,
        blanks: ["小朋友", "糖果"], row: [kids, total], units: [["个", "人"], "颗"],
        explanation: `每人多分 ${high} - ${low} = ${difference} 颗，要用掉多的再补上缺的，共多用 ${extra} + ${short} = ${extra + short} 颗。有 ${extra + short} ÷ ${difference} = ${kids} 个小朋友。按第一种分法，分出 ${kids} × ${low} = ${kids * low} 颗，共 ${kids * low} + ${extra} = ${total} 颗。`,
      };
    },
  },
  {
    family_id: "backwards-half-two-steps", level: 5, taxonomy_topic_id: "cn:math:g3:working-backward",
    domain: () => grid({ more: range(1, 5), less: range(1, 4), left: range(5, 12) }, ({ less, left }) => left > 2 * less),
    make({ more, less, left }) {
      const half = left - less, after = half * 2, firstHalf = after + more;
      return {
        prompt: `一袋饼干，第一天吃的比一半多${more}块，第二天吃的比剩下的一半少${less}块，最后还剩${left}块。这袋饼干原来有多少块？`,
        answer: firstHalf * 2, unit: "块",
        explanation: `第二天少吃了${less}块，最后剩的比一半多${less}块，一半是 ${left} - ${less} = ${half} 块。第一天吃完还剩 ${half} + ${half} = ${after} 块。补回第一天多吃的，原来的一半是 ${after} + ${more} = ${firstHalf} 块。原来有 ${firstHalf} + ${firstHalf} = ${firstHalf * 2} 块。`,
      };
    },
  },
];

const players = ["小宇", "小乐", "小可", "小琪"];
const places = range(0, 3);

export const REASONING = [
  {
    family_id: "reasoning-pigeonhole-socks", level: 4, taxonomy_topic_id: "cn:math:g6:pigeon",
    domain: () => grid({ colours: [3, 4], each: range(5, 9), need: range(3, 6) }, ({ each, need }) => each >= need),
    make({ colours, each, need }) {
      const limit = need - 1, possible = colours * limit;
      return {
        prompt: `袋里有${list([..."红黄蓝绿"].slice(0, colours).map(colour => colour + "球"))}各${each}个。闭眼每次摸一个，不放回。至少摸几个，才能保证有${need}个球同色？`,
        answer: possible + 1, unit: "个",
        explanation: `最不巧时，每种颜色都摸到 ${need} - 1 = ${limit} 个，一共 ${colours} × ${limit} = ${possible} 个，还没有${need}个同色。再摸一个，哪种颜色都能凑够，所以至少摸 ${possible} + 1 = ${possible + 1} 个。`,
      };
    },
  },
  {
    family_id: "reasoning-magic-square", level: 5, taxonomy_topic_id: "cn:math:g6:number-shapes",
    domain: () => grid({ scale: range(1, 4), shift: range(0, 9), flip: [0, 1] }),
    make({ scale, shift, flip }) {
      // Scaling, shifting and reflecting preserve the eight equal sums. No line through the target is complete.
      const [a, , c, , e, f, g, h, i] = (flip ? [6, 1, 8, 7, 5, 3, 2, 9, 4] : [8, 1, 6, 3, 5, 7, 4, 9, 2]).map(n => n * scale + shift);
      const sum = g + h + i;
      return {
        prompt: `九宫格中，横、竖、斜的和都相等。上排：？、空、${c}。中排：空、空、${f}。下排：${list([g, h, i])}。左上角的问号处应该填几？`,
        answer: a,
        explanation: `看下排，每条线的和是 ${g} + ${h} + ${i} = ${sum}。沿右上到左下的斜线，中心是 ${sum} - ${c} - ${g} = ${e}。再看另一条斜线，左上角是 ${sum} - ${e} - ${i} = ${a}。`,
      };
    },
  },
  {
    family_id: "reasoning-cube-stairs", level: 4, taxonomy_topic_id: "cn:math:g5:volume",
    domain: () => grid({ rows: [3, 4], width: range(2, 8), first: range(1, 3) }),
    make({ rows, width, first }) {
      const heights = range(first, first + rows - 1), counts = heights.map(height => height * width);
      const total = counts.reduce((sum, n) => sum + n);
      return {
        prompt: `用小正方体靠墙搭实心台阶，前后${rows}排，每排${width}列。从前往后，各排依次高${list(heights)}块。算上被挡住的，共用了几块？`,
        answer: total, unit: "块",
        explanation: `每排都有${width}列，每列从底到顶都要数。各排用的块数是${heights.map((height, i) => `${width} × ${height} = ${counts[i]}`).join("、")}。合起来是 ${plus(counts)} = ${total} 块。`,
      };
    },
  },
  {
    family_id: "reasoning-round-robin-matches", level: 5, taxonomy_topic_id: "cn:math:g2:pairs-and-handshakes",
    domain: () => grid({ players: range(5, 9), played: range(2, 15) }, ({ players, played }) => played < players * (players - 1) / 2),
    make({ players, played }) {
      const total = players * (players - 1) / 2;
      return {
        prompt: `${players}位同学下棋，每两人恰好比一场。一共要比几场？已经比了${played}场，还剩几场？`,
        blanks: ["一共", "还剩"], row: [total, total - played], unit: "场",
        explanation: `按顺序数，只算和后面同学的比赛，这样每场只算一次。一共有 ${plus(range(1, players - 1).reverse())} = ${total} 场。还剩 ${total} - ${played} = ${total - played} 场。`,
      };
    },
  },
  {
    family_id: "reasoning-four-rank-clues", level: 5, taxonomy_topic_id: "cn:math:g2:logic-puzzles",
    domain: () => grid({ first: places, second: places, third: places, who: places },
      ({ first, second, third }) => new Set([first, second, third]).size === 3),
    make({ first, second, third, who }) {
      const order = [first, second, third, places.find(i => ![first, second, third].includes(i))];
      const [a, b, c, d] = order.map(i => players[i]), rank = order.indexOf(who) + 1;
      return {
        prompt: `四人赛跑，名次不并列。${c}排在${a}后面，${d}紧跟在${c}后面。${b}不是第一，也不是最后。${players[who]}排第几？`,
        answer: rank, unit: "名",
        explanation: `${c}前面有${a}，后面紧跟${d}，只能排第二或第三。若排第二，${b}就只能排最后，不合题意。所以${c}排第三，${d}排第四，${b}只能排第二，${a}排第一。${players[who]}排第${rank}名。`,
      };
    },
  },
];
