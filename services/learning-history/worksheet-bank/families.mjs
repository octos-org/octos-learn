// Question families for Grade 2, spring term (mainland China): each makes many questions from one set of numbers.
//
// `domain` lists every valid set of numbers. `make` turns one set into the prompt, the accepted answer and the
// explanation together, so the three cannot disagree. worksheet-bank.test.mjs solves every question of every family
// again from its printed prompt, by another method, and checks each equation in the explanation.
//
// Numbers stay within what the term has taught: sums within 200, products and quotients from the 9 times table.
// `answer`: one number. `row`: one number for each of `blanks`. `options`: a choice, with `answer` one of them.
// `unit`: what a learner may write after the number.

import * as challenge from "./challenge.mjs";
import { GEOMETRY } from "./geometry.mjs";
import * as olympiad from "./olympiad.mjs";
import { grid, range } from "./questions.mjs";

const INTERVALS = [
  {
    family_id: "interval-path-length", level: 1, taxonomy_topic_id: "cn:math:g3:tree-planting",
    domain: () => grid({ trees: range(4, 10), gap: range(2, 9) }),
    make({ trees, gap }) {
      const gaps = trees - 1, length = gaps * gap;
      return {
        prompt: `小路的一边种了 ${trees} 棵小树，从头到尾排成一行，每相邻两棵之间都是 ${gap} 米。从第 1 棵走到最后 1 棵，一共要走多少米？`,
        answer: length, unit: "米",
        explanation: `${trees} 棵树中间只有 ${gaps} 个空，空比树少 1 个。每个空 ${gap} 米，${gaps} × ${gap} = ${length}，所以要走 ${length} 米。`,
      };
    },
  },
  {
    family_id: "interval-flag-count", level: 2, taxonomy_topic_id: "cn:math:g3:tree-planting",
    domain: () => grid({ parts: range(3, 9), gap: range(2, 9) }),
    make({ parts, gap }) {
      const length = parts * gap, flags = parts + 1;
      return {
        prompt: `一条 ${length} 米长的跑道，从起点到终点每隔 ${gap} 米插一面彩旗，起点和终点都要插。一共要插多少面彩旗？`,
        answer: flags, unit: "面",
        explanation: `${length} ÷ ${gap} = ${parts}，跑道被分成 ${parts} 段。每段的末尾插 1 面，起点还要再插 1 面，${parts} + 1 = ${flags}，一共 ${flags} 面。`,
      };
    },
  },
  {
    family_id: "interval-circle", level: 2, taxonomy_topic_id: "cn:math:g5:loop-trees",
    domain: () => grid({ pots: range(4, 9), gap: range(2, 7) }),
    make({ pots, gap }) {
      const length = pots * gap;
      return {
        prompt: `圆圆的花坛边上摆了一圈花盆，一共 ${pots} 盆，每相邻两盆之间都是 ${gap} 米。沿着花坛边走一圈是多少米？`,
        answer: length, unit: "米",
        explanation: `花盆围成一圈，最后一盆和第一盆之间也有一个空，所以空和花盆一样多，有 ${pots} 个。${pots} × ${gap} = ${length}，走一圈是 ${length} 米。`,
      };
    },
  },
  {
    family_id: "interval-saw-time", level: 2, taxonomy_topic_id: "cn:math:g5:loop-trees",
    domain: () => grid({ pieces: range(3, 9), minutes: range(2, 9) }),
    make({ pieces, minutes }) {
      const cuts = pieces - 1, total = cuts * minutes;
      return {
        prompt: `小熊要把一根长木头锯成 ${pieces} 段，每锯断一次要 ${minutes} 分钟。全部锯完一共要多少分钟？`,
        answer: total, unit: "分钟",
        explanation: `锯 1 次就有 2 段，锯的次数总比段数少 1。锯成 ${pieces} 段要锯 ${cuts} 次，${cuts} × ${minutes} = ${total}，一共要 ${total} 分钟。`,
      };
    },
  },
  {
    family_id: "interval-stairs", level: 3, taxonomy_topic_id: "cn:math:g5:loop-trees",
    domain: () => grid({ low: range(3, 5), high: range(4, 9), seconds: range(3, 9) }, ({ low, high }) => high > low),
    make({ low, high, seconds }) {
      const first = (low - 1) * seconds, total = (high - 1) * seconds;
      return {
        prompt: `小章鱼从 1 楼走到 ${low} 楼用了 ${first} 秒。照这样的速度，它从 1 楼走到 ${high} 楼要用多少秒？`,
        answer: total, unit: "秒",
        explanation: `从 1 楼到 ${low} 楼只走了 ${low - 1} 层楼梯，${first} ÷ ${low - 1} = ${seconds}，每层 ${seconds} 秒。到 ${high} 楼要走 ${high - 1} 层，${high - 1} × ${seconds} = ${total}，所以是 ${total} 秒。`,
      };
    },
  },
];

const QUEUES = [
  {
    family_id: "queue-total", level: 1, taxonomy_topic_id: "cn:math:g1:queue",
    domain: () => grid({ front: range(3, 15), back: range(3, 15) }),
    make({ front, back }) {
      const both = front + back, total = both - 1;
      return {
        prompt: `小动物们排成一队买冰激凌。从前面数，小兔排第 ${front}；从后面数，小兔排第 ${back}。这一队一共有多少只小动物？`,
        answer: total, unit: "只",
        explanation: `从前面数和从后面数，小兔都数到了，多数了 1 次。${front} + ${back} = ${both}，${both} - 1 = ${total}，一共有 ${total} 只小动物。`,
      };
    },
  },
  {
    family_id: "queue-between", level: 2, taxonomy_topic_id: "cn:math:g1:queue",
    domain: () => grid({ first: range(2, 15), between: range(3, 15) }),
    make({ first, between }) {
      const last = first + between + 1, apart = last - first;
      return {
        prompt: `同学们排成一队做操。从前往后数，乐乐排第 ${first}，豆豆排第 ${last}。乐乐和豆豆之间有多少人？`,
        answer: between, unit: "人",
        explanation: `从乐乐往后数到豆豆，要数 ${last} - ${first} = ${apart} 人。这里把豆豆也数进去了，要去掉 1 人，${apart} - 1 = ${between}，中间有 ${between} 人。`,
      };
    },
  },
  {
    family_id: "queue-from-back", level: 2, taxonomy_topic_id: "cn:math:g1:queue",
    domain: () => grid({ total: range(10, 30), front: range(3, 28) }, ({ total, front }) => front <= total - 2 && total - front + 1 !== front),
    make({ total, front }) {
      const ahead = front - 1, back = total - ahead;
      return {
        prompt: `${total} 个小朋友排成一队。从前面数，圆圆是第 ${front} 个。从后面数，圆圆是第几个？`,
        answer: back, unit: "个",
        explanation: `圆圆前面有 ${ahead} 人。从后面数到圆圆，只有前面这 ${ahead} 人没数到。${total} - ${ahead} = ${back}，所以圆圆是第 ${back} 个。`,
      };
    },
  },
  {
    family_id: "overlap-either", level: 2, taxonomy_topic_id: "cn:math:g3:sets",
    domain: () => grid({ paint: range(8, 18), sing: range(8, 18), both: range(2, 6) }, ({ paint, sing }) => paint !== sing),
    make({ paint, sing, both }) {
      const counted = paint + sing, total = counted - both;
      return {
        prompt: `兴趣班里每个人至少学一样。学画画的有 ${paint} 人，学唱歌的有 ${sing} 人，其中 ${both} 人两样都学。这个兴趣班一共有多少人？`,
        answer: total, unit: "人",
        explanation: `两样都学的 ${both} 人被数了两次，要去掉一次。${paint} + ${sing} = ${counted}，${counted} - ${both} = ${total}，一共有 ${total} 人。`,
      };
    },
  },
  {
    family_id: "overlap-both", level: 3, taxonomy_topic_id: "cn:math:g3:sets",
    domain: () => grid({ apples: range(12, 25), bananas: range(12, 25), both: range(3, 9) }, ({ apples, bananas }) => apples !== bananas),
    make({ apples, bananas, both }) {
      const counted = apples + bananas, total = counted - both;
      return {
        prompt: `${total} 个同学去春游，每人至少带了一种水果。带苹果的有 ${apples} 人，带香蕉的有 ${bananas} 人，没有别的水果。两种都带的有多少人？`,
        answer: both, unit: "人",
        explanation: `${apples} + ${bananas} = ${counted}，比 ${total} 人多。多出来的，就是两种都带、被数了两次的人。${counted} - ${total} = ${both}，所以有 ${both} 人。`,
      };
    },
  },
];

const EQUALIZING = [
  {
    family_id: "equal-give", level: 1, taxonomy_topic_id: "cn:math:g1:balance",
    domain: () => grid({ fewer: range(4, 30), given: range(2, 9) }),
    make({ fewer, given }) {
      const more = fewer + given * 2, apart = given * 2;
      return {
        prompt: `小松鼠有 ${more} 颗松果，小刺猬有 ${fewer} 颗松果。小松鼠给小刺猬多少颗，它们的松果就一样多？`,
        answer: given, unit: "颗",
        explanation: `小松鼠多了 ${more} - ${fewer} = ${apart} 颗。把多出来的平均分成 2 份，只给出 1 份，${apart} ÷ 2 = ${given}，所以给 ${given} 颗。`,
      };
    },
  },
  {
    family_id: "equal-before", level: 2, taxonomy_topic_id: "cn:math:g1:balance",
    domain: () => grid({ first: range(14, 40), given: range(2, 9) }, ({ first, given }) => first - given * 2 >= 3),
    make({ first, given }) {
      const same = first - given, before = same - given;
      return {
        prompt: `小红有 ${first} 张贴纸，送给小丽 ${given} 张以后，两个人的贴纸就一样多了。小丽原来有多少张贴纸？`,
        answer: before, unit: "张",
        explanation: `小红送出以后还有 ${first} - ${given} = ${same} 张，这时小丽也是 ${same} 张。其中 ${given} 张是刚得到的，${same} - ${given} = ${before}，小丽原来有 ${before} 张。`,
      };
    },
  },
  {
    family_id: "sum-and-difference", level: 2, taxonomy_topic_id: "cn:math:g4:sum-difference",
    domain: () => grid({ blue: range(4, 15), more: range(2, 10) }),
    make({ blue, more }) {
      const red = blue + more, total = red + blue, twice = blue * 2;
      return {
        prompt: `红队和蓝队一共夺得 ${total} 面小旗，红队比蓝队多 ${more} 面。两队各夺得多少面？`,
        blanks: ["红队", "蓝队"], row: [red, blue], unit: "面",
        explanation: `先拿走红队多的 ${more} 面，${total} - ${more} = ${twice}，这时两队一样多。${twice} ÷ 2 = ${blue}，蓝队有 ${blue} 面。${blue} + ${more} = ${red}，红队有 ${red} 面。`,
      };
    },
  },
  {
    family_id: "sum-and-times", level: 3, taxonomy_topic_id: "cn:math:g4:sum-difference",
    domain: () => grid({ small: range(2, 9), times: range(2, 5) }),
    make({ small, times }) {
      const big = small * times, total = big + small, parts = times + 1;
      return {
        prompt: `小猫和大猫一共钓了 ${total} 条鱼，大猫钓的条数是小猫的 ${times} 倍。它们各钓了多少条？`,
        blanks: ["小猫", "大猫"], row: [small, big], unit: "条",
        explanation: `把小猫的鱼看成 1 份，大猫就是 ${times} 份，一共 ${parts} 份。${total} ÷ ${parts} = ${small}，小猫钓了 ${small} 条。${small} × ${times} = ${big}，大猫钓了 ${big} 条。`,
      };
    },
  },
  {
    family_id: "equal-three", level: 3, taxonomy_topic_id: "cn:math:g4:mean-and-grouped-bars",
    domain: () => grid({ each: range(4, 9), first: range(2, 16), second: range(2, 16) }, ({ each, first, second }) => {
      const third = each * 3 - first - second;
      return third >= 2 && new Set([first, second, third, each]).size === 4;
    }),
    make({ each, first, second }) {
      const total = each * 3, third = total - first - second;
      return {
        prompt: `三个盘子里分别有 ${first} 个、${second} 个和 ${third} 个小包子。移一移，让三个盘子里一样多，每个盘子里是多少个？`,
        answer: each, unit: "个",
        explanation: `移来移去，总数不变，${first} + ${second} + ${third} = ${total}。再平均放进 3 个盘子，${total} ÷ 3 = ${each}，每盘是 ${each} 个。`,
      };
    },
  },
];

const SHAPE_CYCLES = ["▲●■", "★●▲", "▲●●■", "●■■▲", "★▲●●", "■■●▲▲"];
const WEEKDAYS = ["一", "二", "三", "四", "五", "六", "日"];
const PATTERNS = [
  {
    family_id: "pattern-steps", level: 1, taxonomy_topic_id: "cn:math:g1:patterns",
    domain: () => [...grid({ start: range(1, 20), step: range(3, 9) }), ...grid({ start: range(60, 80), step: range(3, 9).map(step => -step) })],
    make({ start, step }) {
      const terms = range(0, 5).map(index => start + index * step), last = terms[4], next = terms[5], size = Math.abs(step);
      return {
        prompt: `找规律，填一填：${terms.slice(0, 5).join("，")}，□。□ 里是多少？`,
        answer: next,
        explanation: `从前往后，每个数都比前一个数${step > 0 ? "多" : "少"} ${size}。${last} ${step > 0 ? "+" : "-"} ${size} = ${next}，所以填 ${next}。`,
      };
    },
  },
  {
    family_id: "pattern-growing-steps", level: 2, taxonomy_topic_id: "cn:math:g1:patterns",
    domain: () => grid({ start: range(1, 10), first: range(1, 5), more: range(1, 2) }),
    make({ start, first, more }) {
      const steps = range(0, 4).map(index => first + index * more);
      const terms = steps.reduce((sum, step) => [...sum, sum.at(-1) + step], [start]), last = terms[4], next = terms[5];
      return {
        prompt: `找规律，填一填：${terms.slice(0, 5).join("，")}，□。□ 里是多少？`,
        answer: next,
        explanation: `相邻两个数依次多 ${steps.slice(0, 4).join("、")}，每次多出来的数又大了 ${more}。下一次该多 ${steps[4]}，${last} + ${steps[4]} = ${next}，所以填 ${next}。`,
      };
    },
  },
  {
    family_id: "pattern-cycle-shape", level: 2, taxonomy_topic_id: "cn:math:g2:cycles",
    domain: () => grid({ cycle: SHAPE_CYCLES, place: range(13, 40) }, ({ cycle, place }) => place < cycle.length * 10),
    make({ cycle, place }) {
      const size = cycle.length, groups = Math.floor(place / size), left = place % size, shape = cycle[(place - 1) % size];
      return {
        prompt: `一串彩珠按这样的规律一直穿下去：${cycle.repeat(3)}……第 ${place} 颗是什么形状？`,
        options: [...new Set(cycle)].sort(), answer: shape,
        explanation: `每 ${size} 颗是一组，不断重复。${left
          ? `${place} ÷ ${size} = ${groups}……${left}，穿完 ${groups} 组，再数到下一组的第 ${left} 颗，是 ${shape}。`
          : `${place} ÷ ${size} = ${groups}，正好穿完 ${groups} 组，就是一组里的最后一颗，是 ${shape}。`}`,
      };
    },
  },
  {
    family_id: "pattern-cycle-count", level: 3, taxonomy_topic_id: "cn:math:g2:cycles",
    domain: () => grid({ reds: range(1, 3), lamps: range(11, 40) }, ({ reds, lamps }) => lamps < (reds + 2) * 10),
    make({ reds, lamps }) {
      const size = reds + 2, groups = Math.floor(lamps / size), left = lamps % size, inGroups = groups * reds, more = Math.min(left, reds), total = inGroups + more;
      return {
        prompt: `一排彩灯按“${[...Array(reds).fill("红"), "黄", "蓝"].join("、")}”的顺序一直重复。前 ${lamps} 盏灯里，红灯有多少盏？`,
        answer: total, unit: "盏",
        explanation: `每 ${size} 盏是一组，一组有 ${reds} 盏红灯。${left
          ? `${lamps} ÷ ${size} = ${groups}……${left}，${groups} 组里有 ${groups} × ${reds} = ${inGroups} 盏红灯。剩下的 ${left} 盏里还有 ${more} 盏红灯，${inGroups} + ${more} = ${total}，一共 ${total} 盏。`
          : `${lamps} ÷ ${size} = ${groups}，正好是 ${groups} 组。${groups} × ${reds} = ${total}，一共 ${total} 盏。`}`,
      };
    },
  },
  {
    family_id: "pattern-weekday", level: 2, taxonomy_topic_id: "cn:math:g3:calendar",
    domain: () => grid({ today: range(0, 6), days: range(9, 60) }),
    make({ today, days }) {
      const weeks = Math.floor(days / 7), left = days % 7, name = index => `星期${WEEKDAYS[index % 7]}`, then = (today + left) % 7;
      return {
        prompt: `今天是${name(today)}。从明天开始数，第 ${days} 天是星期几？`,
        // Four days in a row, the right one in any of the four places: where it stands says nothing.
        options: [0, 1, 2, 3].map(place => name(then + 7 - (weeks + today) % 4 + place)), answer: name(then),
        explanation: `每过 7 天，又回到${name(today)}。${left
          ? `${days} ÷ 7 = ${weeks}……${left}，过完 ${weeks} 个星期，再往后数 ${left} 天，就是${name(then)}。`
          : `${days} ÷ 7 = ${weeks}，正好过完 ${weeks} 个星期，所以还是${name(then)}。`}`,
      };
    },
  },
];

const SUBSTITUTION = [
  {
    family_id: "balance-times", level: 1, taxonomy_topic_id: "cn:math:g3:multiplicative-comparison",
    domain: () => grid({ each: range(3, 9), count: range(2, 9) }),
    make({ each, count }) {
      const total = each * count;
      return {
        prompt: `天平上，1 个菠萝和 ${each} 个橘子一样重。${count} 个菠萝和多少个橘子一样重？`,
        answer: total, unit: "个",
        explanation: `1 个菠萝可以换成 ${each} 个橘子，${count} 个菠萝就能换 ${count} 次。${each} × ${count} = ${total}，所以和 ${total} 个橘子一样重。`,
      };
    },
  },
  {
    family_id: "balance-chain", level: 2, taxonomy_topic_id: "cn:math:g3:multiplicative-comparison",
    domain: () => grid({ rabbits: range(2, 6), squirrels: range(2, 9) }),
    make({ rabbits, squirrels }) {
      const total = rabbits * squirrels;
      return {
        prompt: `玩跷跷板时，1 只小熊和 ${rabbits} 只小兔一样重，1 只小兔和 ${squirrels} 只松鼠一样重。1 只小熊和多少只松鼠一样重？`,
        answer: total, unit: "只",
        explanation: `先把小熊换成 ${rabbits} 只小兔，再把每只小兔换成 ${squirrels} 只松鼠。${rabbits} × ${squirrels} = ${total}，所以和 ${total} 只松鼠一样重。`,
      };
    },
  },
  {
    family_id: "symbol-pair", level: 2, taxonomy_topic_id: "cn:math:g5:equations",
    domain: () => grid({ triangle: range(4, 15), circle: range(2, 20) }, ({ triangle, circle }) => triangle !== circle),
    make({ triangle, circle }) {
      const pair = triangle * 2, mixed = triangle + circle;
      return {
        prompt: `△ + △ = ${pair}，△ + ○ = ${mixed}。同样的图形代表同样的数，○ 是多少？`,
        answer: circle,
        explanation: `两个 △ 一共是 ${pair}，平均分成 2 份，${pair} ÷ 2 = ${triangle}，△ 是 ${triangle}。再看第二个算式，${mixed} - ${triangle} = ${circle}，○ 是 ${circle}。`,
      };
    },
  },
  {
    family_id: "backwards-number", level: 2, taxonomy_topic_id: "cn:math:g3:working-backward",
    domain: () => grid({ number: range(3, 9), times: range(2, 9), added: range(3, 19) }),
    make({ number, times, added }) {
      const product = number * times, result = product + added;
      return {
        prompt: `小章鱼想了一个数，先把它乘 ${times}，再加上 ${added}，得到 ${result}。小章鱼想的数是多少？`,
        answer: number,
        explanation: `倒着往回算。最后加上的先减掉，${result} - ${added} = ${product}。前面乘的再除回去，${product} ÷ ${times} = ${number}，想的数是 ${number}。`,
      };
    },
  },
  {
    family_id: "backwards-half", level: 3, taxonomy_topic_id: "cn:math:g3:working-backward",
    domain: () => grid({ more: range(1, 8), left: range(2, 12) }),
    make({ more, left }) {
      const half = left + more, total = half * 2;
      return {
        prompt: `一盒草莓，小猴先吃掉一半，又吃掉 ${more} 颗，还剩 ${left} 颗。这盒草莓原来有多少颗？`,
        answer: total, unit: "颗",
        explanation: `倒着想，把后来吃的加回去，${left} + ${more} = ${half}，这正好是一半。两个一半合起来，${half} + ${half} = ${total}，原来有 ${total} 颗。`,
      };
    },
  },
];

const REASONING = [
  {
    family_id: "make-a-hundred", level: 1, kind: "calculation", taxonomy_topic_id: "cn:math:g2:round-sums",
    domain: () => grid({ first: range(21, 79), middle: range(12, 59) }, ({ first, middle }) => first % 10 !== 0 && middle % 10 !== 0 && (first + middle) % 10 !== 0 && (100 - first + middle) % 10 !== 0 && first !== 50),
    make({ first, middle }) {
      const last = 100 - first, total = 100 + middle;
      return {
        prompt: `用巧妙的办法算一算：${first} + ${middle} + ${last}`,
        answer: total,
        explanation: `先找能凑成 100 的两个数，${first} + ${last} = 100。再加上中间的数，100 + ${middle} = ${total}。`,
      };
    },
  },
  {
    family_id: "almost-round", level: 1, kind: "calculation", taxonomy_topic_id: "cn:math:g2:round-sums",
    domain: () => grid({ first: range(13, 58), near: [19, 29, 39, 49] }, ({ first, near }) => first % 10 > 1 && first + near < 100),
    make({ first, near }) {
      const round = near + 1, over = first + round, total = over - 1;
      return {
        prompt: `用巧妙的办法算一算：${first} + ${near}`,
        answer: total,
        explanation: `${near} 很接近 ${round}，先当成 ${round} 来加，${first} + ${round} = ${over}。多加了 1，要减回去，${over} - 1 = ${total}。`,
      };
    },
  },
  {
    family_id: "divide-boats", level: 2, taxonomy_topic_id: "cn:math:g2:remainder",
    domain: () => grid({ full: range(2, 8), seats: range(3, 9), left: range(1, 8) }, ({ seats, left }) => left < seats),
    make({ full, seats, left }) {
      const people = full * seats + left, boats = full + 1;
      return {
        prompt: `${people} 个同学去划船，每条船最多坐 ${seats} 人。至少要租多少条船，才能让每个人都有座位？`,
        answer: boats, unit: "条",
        explanation: `${people} ÷ ${seats} = ${full}……${left}，坐满 ${full} 条船，还多 ${left} 人。这 ${left} 人也要再租 1 条船，${full} + 1 = ${boats}，至少要 ${boats} 条。`,
      };
    },
  },
  {
    family_id: "divide-share", level: 1, taxonomy_topic_id: "cn:math:g2:remainder",
    domain: () => grid({ children: range(3, 9), each: range(2, 9), left: range(1, 8) }, ({ children, left }) => left < children),
    make({ children, each, left }) {
      const sweets = children * each + left;
      return {
        prompt: `把 ${sweets} 颗糖平均分给 ${children} 个小朋友，每人分到的尽量多。每人分到几颗，还剩几颗？`,
        blanks: ["每人", "还剩"], row: [each, left], unit: "颗",
        explanation: `${sweets} ÷ ${children} = ${each}……${left}。每人分到 ${each} 颗，还剩 ${left} 颗，比 ${children} 少，不够再分一轮了。`,
      };
    },
  },
  {
    family_id: "digit-riddle", level: 3, taxonomy_topic_id: "cn:math:g6:number-shapes",
    domain: () => grid({ tens: range(2, 9), ones: range(1, 8) }, ({ tens, ones }) => tens > ones),
    make({ tens, ones }) {
      const sum = tens + ones, more = tens - ones, twice = ones * 2;
      return {
        prompt: `我是一个两位数，十位和个位上的数字加起来是 ${sum}，十位上的数字比个位上的大 ${more}。我是多少？`,
        answer: tens * 10 + ones,
        explanation: `先去掉十位多出来的，${sum} - ${more} = ${twice}。平均分成 2 份，${twice} ÷ 2 = ${ones}，个位是 ${ones}。${ones} + ${more} = ${tens}，十位是 ${tens}，我就是 ${tens * 10 + ones}。`,
      };
    },
  },
];

const inTopic = (topic, ...lists) => lists.flat().map(family => ({ kind: "fill_blank", ...family, topic }));
export const FAMILIES = [
  ...inTopic("intervals", INTERVALS, challenge.INTERVALS, olympiad.INTERVALS),
  ...inTopic("queues", QUEUES, challenge.QUEUES, olympiad.QUEUES),
  ...inTopic("equalizing", EQUALIZING, challenge.EQUALIZING, olympiad.EQUALIZING),
  ...inTopic("patterns", PATTERNS, challenge.PATTERNS, olympiad.PATTERNS),
  ...inTopic("substitution", SUBSTITUTION, challenge.SUBSTITUTION, olympiad.SUBSTITUTION),
  ...inTopic("reasoning", REASONING, challenge.REASONING, olympiad.REASONING),
  ...inTopic("geometry", GEOMETRY),
];
