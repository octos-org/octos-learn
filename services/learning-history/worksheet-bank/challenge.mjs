// Competition-style question families for a strong Grade 2 learner: level 3 takes two or three steps, level 4 also a
// turn that has to be found. Built, and solved again in worksheet-bank.test.mjs, like the families in families.mjs, and
// within the same numbers: sums within 200, products and quotients from the tables.
import { grid, range } from "./questions.mjs";

const WEEKDAYS = ["一", "二", "三", "四", "五", "六", "日"];
const list = numbers => numbers.join("、");
const plus = numbers => numbers.join(" + ");
const sum = numbers => numbers.reduce((total, number) => total + number, 0);

export const INTERVALS = [
  {
    family_id: "interval-saw-rest", level: 3, taxonomy_topic_id: "cn:math:g5:loop-trees",
    domain: () => grid({ pieces: range(4, 8), minutes: range(3, 9), rest: range(1, 3) }, ({ minutes, rest }) => rest < minutes),
    make({ pieces, minutes, rest }) {
      const cuts = pieces - 1, rests = cuts - 1, sawing = cuts * minutes, resting = rests * rest, total = sawing + resting;
      return {
        prompt: `小熊把一根木头锯成 ${pieces} 段。每锯断一次要 ${minutes} 分钟，每两次之间休息 ${rest} 分钟。从开始锯到全部锯完，一共要多少分钟？`,
        answer: total, unit: "分钟",
        explanation: `锯成 ${pieces} 段要锯 ${cuts} 次，${cuts} × ${minutes} = ${sawing}。${cuts} 次中间只休息 ${rests} 次，${rests} × ${rest} = ${resting}。合起来，${sawing} + ${resting} = ${total}，一共要 ${total} 分钟。`,
      };
    },
  },
  {
    family_id: "interval-two-sides", level: 4, taxonomy_topic_id: "cn:math:g3:tree-planting",
    domain: () => grid({ side: range(4, 10), gap: range(2, 9) }),
    make({ side, gap }) {
      const trees = side * 2, gaps = side - 1, length = gaps * gap;
      return {
        prompt: `一条路的两边都种了树，两边种得一样多，一共 ${trees} 棵。每边从路的一头种到另一头，相邻两棵树相距 ${gap} 米。这条路长多少米？`,
        answer: length, unit: "米",
        explanation: `先只看一边，${trees} ÷ 2 = ${side}，一边有 ${side} 棵。${side} 棵树中间有 ${side} - 1 = ${gaps} 个空。每个空 ${gap} 米，${gaps} × ${gap} = ${length}，路长 ${length} 米。`,
      };
    },
  },
  {
    family_id: "interval-fold-and-cut", level: 4, taxonomy_topic_id: "cn:math:g5:loop-trees",
    domain: () => grid({ folds: [1, 2, 3], layer: range(2, 9), piece: range(2, 9) }, ({ folds, layer, piece }) => {
      const pieces = 2 ** folds * layer / piece;
      return Number.isInteger(pieces) && pieces >= 3 && pieces <= 9 && piece !== layer;
    }),
    make({ folds, layer, piece }) {
      const layers = 2 ** folds, rope = layers * layer, pieces = rope / piece, cuts = pieces - 1;
      return {
        prompt: `一根绳子对折 ${folds} 次后，长 ${layer} 分米。把绳子重新拉直，再剪成一段一段的，每段长 ${piece} 分米，正好剪完。一共要剪几刀？`,
        answer: cuts, unit: "刀",
        explanation: `对折 ${folds} 次就有 ${layers} 层，${layers} × ${layer} = ${rope}，绳子长 ${rope} 分米。${rope} ÷ ${piece} = ${pieces}，剪成 ${pieces} 段。剪的刀数比段数少 1，${pieces} - 1 = ${cuts}，要剪 ${cuts} 刀。`,
      };
    },
  },
];

const SHAPES = { 3: "三角形", 4: "正方形", 5: "五边形", 6: "六边形" };
export const QUEUES = [
  {
    family_id: "queue-around-shape", level: 3, taxonomy_topic_id: "cn:math:g5:loop-trees",
    domain: () => grid({ sides: [3, 4, 5, 6], each: range(3, 10) }),
    make({ sides, each }) {
      const own = each - 1, total = sides * own;
      return {
        prompt: `同学们站成一个${SHAPES[sides]}的圈，每个角上都站 1 人，每条边上都有 ${each} 人，两头角上的人也算在里面。这一圈一共有多少人？`,
        answer: total, unit: "人",
        explanation: `角上的人同时站在两条边上，会被数两次。让每条边只数一头的角，${each} - 1 = ${own}，每条边算 ${own} 人。一共 ${sides} 条边，${sides} × ${own} = ${total}，一共有 ${total} 人。`,
      };
    },
  },
  {
    family_id: "overlap-three-boards", level: 3, taxonomy_topic_id: "cn:math:g3:sets",
    domain: () => grid({ board: range(10, 30), over: range(2, 5) }),
    make({ board, over }) {
      const laid = board * 3, lost = over * 2, total = laid - lost;
      return {
        prompt: `三根木条都长 ${board} 厘米，把它们一根接一根钉成一长条，每个接头的地方重叠 ${over} 厘米。钉好后一共长多少厘米？`,
        answer: total, unit: "厘米",
        explanation: `不重叠时长 ${board} + ${board} + ${board} = ${laid} 厘米。三根木条只有 2 个接头，2 × ${over} = ${lost}，一共短了 ${lost} 厘米。${laid} - ${lost} = ${total}，钉好后长 ${total} 厘米。`,
      };
    },
  },
  {
    family_id: "overlap-neither", level: 4, taxonomy_topic_id: "cn:math:g4:inclusion-exclusion-venn",
    domain: () => grid({ swim: range(12, 20), ride: range(12, 20), both: range(4, 7), neither: range(3, 6) }, ({ swim, ride }) => swim !== ride),
    make({ swim, ride, both, neither }) {
      const counted = swim + ride, either = counted - both, total = either + neither;
      return {
        prompt: `二（1）班有 ${total} 人。会游泳的有 ${swim} 人，会骑车的有 ${ride} 人，两样都会的有 ${both} 人。两样都不会的有多少人？`,
        answer: neither, unit: "人",
        explanation: `两样都会的 ${both} 人被数了两次，要去掉一次。${swim} + ${ride} - ${both} = ${either}，至少会一样的有 ${either} 人。剩下的就是两样都不会的，${total} - ${either} = ${neither}，有 ${neither} 人。`,
      };
    },
  },
  {
    family_id: "queue-crossing", level: 4, taxonomy_topic_id: "cn:math:g1:queue",
    domain: () => grid({ front: range(8, 15), back: range(8, 15), between: range(2, 5) }, ({ front, back, between }) => front - between >= 4 && back - between >= 4),
    make({ front, back, between }) {
      const counted = front + back, twice = between + 2, total = counted - twice;
      return {
        prompt: `同学们排成一队，红红排在明明的前面，两人之间有 ${between} 人。从前往后数，明明是第 ${front} 个；从后往前数，红红是第 ${back} 个。这一队一共有多少人？`,
        answer: total, unit: "人",
        explanation: `两次数的人里，红红、明明和他们中间的 ${between} 人都被数了两次，${between} + 2 = ${twice}。${front} + ${back} = ${counted}，去掉多数的 ${twice} 人，${counted} - ${twice} = ${total}，一共有 ${total} 人。`,
      };
    },
  },
];

export const EQUALIZING = [
  {
    family_id: "hidden-difference", level: 3, taxonomy_topic_id: "cn:math:g4:sum-difference",
    domain: () => grid({ given: range(4, 12), over: range(1, 8) }, ({ given, over }) => given * 2 - over >= 3 && over !== given),
    make({ given, over }) {
      const moved = given * 2, apart = moved - over;
      return {
        prompt: `哥哥的弹珠比弟弟多。哥哥给弟弟 ${given} 颗以后，反而比弟弟少了 ${over} 颗。哥哥原来比弟弟多多少颗？`,
        answer: apart, unit: "颗",
        explanation: `哥哥少了 ${given} 颗，弟弟多了 ${given} 颗，两人的差一共变了 ${given} + ${given} = ${moved} 颗。变过头了 ${over} 颗，所以原来多 ${moved} - ${over} = ${apart} 颗。`,
      };
    },
  },
  {
    family_id: "transfer-sum-times", level: 4, taxonomy_topic_id: "cn:math:g4:sum-difference",
    domain: () => grid({ small: range(4, 9), times: range(2, 4), given: range(2, 6) }, ({ small, given }) => small - given >= 2),
    make({ small, times, given }) {
      const big = small * times, total = big + small, parts = times + 1, first = big + given, second = small - given;
      return {
        prompt: `姐姐和妹妹一共有 ${total} 张贴纸。姐姐送给妹妹 ${given} 张以后，姐姐的张数正好是妹妹的 ${times} 倍。原来两人各有多少张？`,
        blanks: ["姐姐", "妹妹"], row: [first, second], unit: "张",
        explanation: `送完以后，妹妹是 1 份，姐姐是 ${times} 份，${total} ÷ ${parts} = ${small}，妹妹有 ${small} 张，姐姐有 ${small} × ${times} = ${big} 张。再把 ${given} 张还回去，姐姐原来有 ${big} + ${given} = ${first} 张，妹妹原来有 ${small} - ${given} = ${second} 张。`,
      };
    },
  },
  {
    family_id: "three-in-steps", level: 4, taxonomy_topic_id: "cn:math:g4:sum-difference",
    domain: () => grid({ least: range(3, 9), second: range(1, 5), third: range(1, 5) }, ({ second, third }) => second !== third),
    make({ least, second, third }) {
      const middle = least + second, most = middle + third, total = least + middle + most, above = second + third, level = least * 3;
      return {
        prompt: `小猫、小狗、小熊一共摘了 ${total} 个桃子。小狗比小猫多摘 ${second} 个，小熊比小狗多摘 ${third} 个。小猫摘了多少个？`,
        answer: least, unit: "个",
        explanation: `都和小猫比：小狗多 ${second} 个，小熊多 ${second} + ${third} = ${above} 个。把多的都拿走，${total} - ${second} - ${above} = ${level}，这时三个一样多。${level} ÷ 3 = ${least}，小猫摘了 ${least} 个。`,
      };
    },
  },
];

/** Short rows of numbers that are repeated. */
const CYCLES = [[1, 2, 3], [2, 5, 1], [3, 1, 4], [4, 0, 2], [1, 3, 2, 2], [2, 0, 4, 1], [1, 1, 3, 4], [5, 1, 0, 2, 1]];
export const PATTERNS = [
  {
    family_id: "pattern-two-rows", level: 3, taxonomy_topic_id: "cn:math:g1:patterns",
    domain: () => grid({ up: range(1, 9), by: range(2, 5), down: range(30, 40), less: range(2, 5) }, ({ by, less }) => by !== less),
    make({ up, by, down, less }) {
      const first = range(0, 3).map(at => up + at * by), second = range(0, 3).map(at => down - at * less);
      return {
        prompt: `两队数交替排在一起，每队每次都加（或都减）同一个数。找规律，填一填：${range(0, 2).map(at => `${first[at]}，${second[at]}`).join("，")}，${first[3]}，□。□ 里是多少？`,
        answer: second[3],
        explanation: `隔一个看一个，就能看出两队数。一队是 ${list(first)}，每次多 ${by}；另一队是 ${list(second.slice(0, 3))}，每次少 ${less}。□ 在第二队里，${second[2]} - ${less} = ${second[3]}，所以填 ${second[3]}。`,
      };
    },
  },
  {
    family_id: "pattern-staircase", level: 4, taxonomy_topic_id: "cn:math:g6:number-shapes",
    domain: () => grid({ top: range(1, 6), more: range(1, 3), layers: range(5, 8) }, ({ top, more, layers }) => top + more * (layers - 1) <= 20),
    make({ top, more, layers }) {
      const rows = range(0, layers - 1).map(at => top + at * more), total = sum(rows);
      return {
        prompt: `用积木搭一个楼梯形：最上面一层放 ${top} 块，往下每一层都比上面一层多 ${more} 块，一共搭 ${layers} 层。一共要用多少块积木？`,
        answer: total, unit: "块",
        explanation: `从上往下，每层依次是 ${list(rows)} 块。全部加起来，${plus(rows)} = ${total}，一共要用 ${total} 块。头尾两两配对，算起来更快，每一对都是 ${top} + ${rows.at(-1)} = ${top + rows.at(-1)}。`,
      };
    },
  },
  {
    family_id: "pattern-cycle-sum", level: 4, taxonomy_topic_id: "cn:math:g2:cycles",
    domain: () => grid({ cycle: range(0, CYCLES.length - 1), place: range(13, 38) }, ({ cycle, place }) => { const size = CYCLES[cycle].length; return place % size > 0 && place < size * 10; }),
    make({ cycle, place }) {
      const order = CYCLES[cycle], size = order.length, groups = Math.floor(place / size), left = place % size, one = sum(order), whole = groups * one;
      const rest = order.slice(0, left), more = sum(rest), total = whole + more;
      return {
        prompt: `按“${list(order)}”的顺序一直重复写下去：${[...order, ...order].join("，")}……前 ${place} 个数加起来是多少？`,
        answer: total,
        explanation: `每 ${size} 个数是一组，一组的和是 ${plus(order)} = ${one}。${place} ÷ ${size} = ${groups}……${left}，${groups} 组的和是 ${groups} × ${one} = ${whole}。还剩 ${left} 个数，和是 ${more}，${whole} + ${more} = ${total}。`,
      };
    },
  },
  {
    family_id: "calendar-first-day", level: 4, taxonomy_topic_id: "cn:math:g3:calendar",
    domain: () => grid({ date: range(12, 31), today: range(0, 6) }),
    make({ date, today }) {
      const days = date - 1, weeks = Math.floor(days / 7), left = days % 7, name = index => `星期${WEEKDAYS[(index + 14) % 7]}`, first = today - left;
      return {
        prompt: `今天是这个月的 ${date} 日，${name(today)}。这个月的 1 日是星期几？`,
        // As for a weekday to come: where the right day stands among four in a row says nothing.
        options: range(0, 3).map(place => name(first + 7 - (weeks + today) % 4 + place)), answer: name(first),
        explanation: `从 1 日到 ${date} 日，过了 ${date} - 1 = ${days} 天。${left
          ? `${days} ÷ 7 = ${weeks}……${left}，往回退 ${weeks} 个星期还是${name(today)}，再往回退 ${left} 天，就是${name(first)}。`
          : `${days} ÷ 7 = ${weeks}，正好往回退 ${weeks} 个星期，所以也是${name(first)}。`}`,
      };
    },
  },
];

export const SUBSTITUTION = [
  {
    family_id: "symbol-equal", level: 3, taxonomy_topic_id: "cn:math:g5:equations",
    domain: () => grid({ circle: range(2, 9), times: range(2, 5) }),
    make({ circle, times }) {
      const triangle = circle * times, total = triangle + circle, parts = times + 1;
      return {
        prompt: `△ = ${Array(times).fill("○").join(" + ")}，△ + ○ = ${total}。同样的图形代表同样的数，△ 是多少？`,
        answer: triangle,
        explanation: `把 △ 换成 ${times} 个 ○，第二个算式里就一共有 ${times} + 1 = ${parts} 个 ○。${total} ÷ ${parts} = ${circle}，○ 是 ${circle}。${times} × ${circle} = ${triangle}，△ 是 ${triangle}。`,
      };
    },
  },
  {
    family_id: "balance-take-away", level: 4, taxonomy_topic_id: "cn:math:g5:equations",
    domain: () => grid({ right: [1, 2], apart: range(2, 4), plums: range(1, 5), each: range(2, 9) }),
    make({ right, apart, plums, each }) {
      const left = right + apart, others = plums + apart * each, more = others - plums;
      return {
        prompt: `天平左边放 ${left} 个桃和 ${plums} 个李子，右边放 ${right} 个桃和 ${others} 个李子，两边正好一样重。桃都一样重，李子也都一样重。1 个桃和多少个李子一样重？`,
        answer: each, unit: "个",
        explanation: `两边同时拿走 ${right} 个桃和 ${plums} 个李子，还是一样重。左边剩 ${left} - ${right} = ${apart} 个桃，右边剩 ${others} - ${plums} = ${more} 个李子。${more} ÷ ${apart} = ${each}，1 个桃和 ${each} 个李子一样重。`,
      };
    },
  },
  {
    family_id: "backwards-two-days", level: 4, taxonomy_topic_id: "cn:math:g3:working-backward",
    domain: () => grid({ left: range(3, 12), more: range(1, 6) }),
    make({ left, more }) {
      const evening = left * 2, half = evening + more, total = half * 2;
      return {
        prompt: `一袋坚果，小松鼠第一天吃了一半，又多吃了 ${more} 颗。第二天吃了剩下的一半，还剩 ${left} 颗。这袋坚果原来有多少颗？`,
        answer: total, unit: "颗",
        explanation: `倒着想。第二天吃以前有 ${left} + ${left} = ${evening} 颗。加上第一天多吃的 ${more} 颗，${evening} + ${more} = ${half}，正好是原来的一半。${half} + ${half} = ${total}，原来有 ${total} 颗。`,
      };
    },
  },
  {
    family_id: "symbol-ring", level: 4, taxonomy_topic_id: "cn:math:g6:multi-equation",
    domain: () => grid({ triangle: range(3, 10), circle: range(2, 9), square: range(2, 9) }, ({ triangle, circle, square }) => new Set([triangle, circle, square]).size === 3 && triangle + circle + square <= 20),
    make({ triangle, circle, square }) {
      const first = triangle + circle, second = circle + square, third = triangle + square, twice = first + second + third, all = twice / 2;
      return {
        prompt: `△ + ○ = ${first}，○ + □ = ${second}，△ + □ = ${third}。同样的图形代表同样的数，△ 是多少？`,
        answer: triangle,
        explanation: `三个算式加起来，每个图形都加了两次，${first} + ${second} + ${third} = ${twice}。取一半，${twice} ÷ 2 = ${all}，就是 △、○、□ 各一个的和。去掉 ○ 和 □ 的 ${second}，${all} - ${second} = ${triangle}，△ 是 ${triangle}。`,
      };
    },
  },
];

const SPEAKERS = ["小猫", "小狗", "小兔"], DEEDS = ["吃了蛋糕", "打碎了花瓶"];
/** What the speaker can say: that it was not them, or which of the two others it was. */
const claims = speaker => ["not", ...[0, 1, 2].filter(other => other !== speaker)];
const isTrue = (claim, speaker, who) => claim === "not" ? who !== speaker : who === claim;
const truths = (said, who) => said.map((claim, speaker) => isTrue(claim, speaker, who) ? speaker : -1).filter(speaker => speaker >= 0);
const CLAIMS = [0, 1, 2].map(claims);
const statements = ({ cat, dog, rabbit }) => [cat, dog, rabbit].map((which, speaker) => CLAIMS[speaker][which]);
export const REASONING = [
  {
    family_id: "misread-addend", level: 3, taxonomy_topic_id: "cn:math:g2:column-sums",
    domain: () => grid({ tens: [0, 1], digit: range(1, 9), seen: range(1, 9), total: [52, 65, 74, 83, 96] }, ({ tens, digit, seen, total }) => Math.abs(digit - seen) >= 2 && Math.abs(digit - seen) <= 5 && total - seen * (tens ? 10 : 1) >= 12),
    make({ tens, digit, seen, total }) {
      const place = tens ? "十" : "个", more = seen > digit, apart = Math.abs(seen - digit), wrong = apart * (tens ? 10 : 1), right = more ? total - wrong : total + wrong;
      return {
        prompt: `小马虎算一道加法题，把一个加数${place}位上的 ${digit} 看成了 ${seen}，算出来是 ${total}。正确的得数是多少？`,
        answer: right,
        explanation: `${place}位上的 ${digit} 看成 ${seen}，${Math.max(seen, digit)} - ${Math.min(seen, digit)} = ${apart}，就${more ? "多" : "少"}加了 ${apart} 个${tens ? "十" : "一"}，也就是 ${wrong}。${more ? "多加的要减掉" : "少加的要补上"}，${total} ${more ? "-" : "+"} ${wrong} = ${right}，正确的得数是 ${right}。`,
      };
    },
  },
  {
    family_id: "wheels-count", level: 3, taxonomy_topic_id: "cn:math:g4:chicken-rabbit",
    domain: () => grid({ bikes: range(1, 8), trikes: range(2, 8) }, ({ bikes, trikes }) => bikes + trikes >= 5 && bikes + trikes <= 10),
    make({ bikes, trikes }) {
      const all = bikes + trikes, wheels = bikes * 2 + trikes * 3, two = all * 2;
      return {
        prompt: `车棚里停着自行车和三轮车一共 ${all} 辆，数一数有 ${wheels} 个轮子。自行车有 2 个轮子，三轮车有 3 个轮子。两种车各有几辆？`,
        blanks: ["自行车", "三轮车"], row: [bikes, trikes], unit: "辆",
        explanation: `如果 ${all} 辆都是自行车，只有 ${all} × 2 = ${two} 个轮子，少了 ${wheels} - ${two} = ${trikes} 个。每把 1 辆换成三轮车就多 1 个轮子，所以三轮车有 ${trikes} 辆。${all} - ${trikes} = ${bikes}，自行车有 ${bikes} 辆。`,
      };
    },
  },
  {
    family_id: "handshakes-left", level: 3, taxonomy_topic_id: "cn:math:g2:pairs-and-handshakes",
    domain: () => grid({ children: range(5, 9), done: range(3, 9) }, ({ children, done }) => done < children * (children - 1) / 2 - 1),
    make({ children, done }) {
      const rounds = range(1, children - 1).reverse(), all = sum(rounds), left = all - done;
      return {
        prompt: `${children} 个小朋友见面，每两个人都要握一次手。现在已经握了 ${done} 次，还要握多少次？`,
        answer: left, unit: "次",
        explanation: `一个一个来，第 1 个人和别人握 ${rounds[0]} 次，第 2 个人再握 ${rounds[1]} 次，每次少 1。${plus(rounds)} = ${all}，一共要握 ${all} 次。${all} - ${done} = ${left}，还要握 ${left} 次。`,
      };
    },
  },
  {
    family_id: "heads-and-legs", level: 4, taxonomy_topic_id: "cn:math:g4:chicken-rabbit",
    domain: () => grid({ chickens: range(1, 8), rabbits: range(2, 8) }, ({ chickens, rabbits }) => chickens + rabbits >= 6 && chickens + rabbits <= 10),
    make({ chickens, rabbits }) {
      const heads = chickens + rabbits, legs = chickens * 2 + rabbits * 4, two = heads * 2, more = legs - two;
      return {
        prompt: `鸡和兔关在同一个笼子里，从上面数有 ${heads} 个头，从下面数有 ${legs} 条腿。鸡和兔各有几只？`,
        blanks: ["鸡", "兔"], row: [chickens, rabbits], unit: "只",
        explanation: `如果 ${heads} 只都是鸡，只有 ${heads} × 2 = ${two} 条腿，少了 ${legs} - ${two} = ${more} 条。每把 1 只鸡换成兔，就多 2 条腿，${more} ÷ 2 = ${rabbits}，兔有 ${rabbits} 只。${heads} - ${rabbits} = ${chickens}，鸡有 ${chickens} 只。`,
      };
    },
  },
  {
    family_id: "magic-cross", level: 4, taxonomy_topic_id: "cn:math:g6:number-shapes",
    domain: () => grid({ first: range(1, 12), middle: [0, 2, 4] }),
    make({ first, middle }) {
      const numbers = range(first, first + 4), all = sum(numbers), centre = first + middle, line = (all + centre) / 2, twice = line * 2;
      return {
        prompt: `把 ${list(numbers)} 填进十字形的五个格子，每个数用一次。横着三个数的和是 ${line}，竖着三个数的和也是 ${line}。正中间的数是多少？`,
        answer: centre,
        explanation: `横着的和加上竖着的和，${line} + ${line} = ${twice}，正中间的数加了两次。五个数各加一次，${plus(numbers)} = ${all}。多出来的就是正中间的数，${twice} - ${all} = ${centre}。`,
      };
    },
  },
  {
    family_id: "remainder-both-ways", level: 4, taxonomy_topic_id: "cn:math:g2:remainder",
    domain: () => grid({ a: range(3, 6), b: range(4, 7), left: [1, 2], from: [10, 15, 20, 25, 30] }, ({ a, b, left, from }) => {
      const fits = range(from + 1, from + 14).filter(number => number % a === left && number % b === left);
      return a < b && fits.length === 1 && fits[0] < a * 10 && fits[0] < b * 10;
    }),
    make({ a, b, left, from }) {
      const fits = by => range(from + 1, from + 14).filter(number => number % by === left), answer = fits(a).find(number => number % b === left);
      return {
        prompt: `一盒棋子比 ${from} 颗多，比 ${from + 15} 颗少。每 ${a} 颗一堆，最后剩 ${left} 颗；每 ${b} 颗一堆，最后也剩 ${left} 颗。这盒棋子有多少颗？`,
        answer, unit: "颗",
        explanation: `在这些数里，每 ${b} 颗一堆剩 ${left} 颗的有 ${list(fits(b))}。再看哪个每 ${a} 颗一堆也剩 ${left} 颗，${answer} ÷ ${a} = ${Math.floor(answer / a)}……${left}，正好。检查一下，${answer} ÷ ${b} = ${Math.floor(answer / b)}……${left}，所以有 ${answer} 颗。`,
      };
    },
  },
  {
    family_id: "truth-and-lies", level: 4, taxonomy_topic_id: "cn:math:g2:logic-puzzles",
    domain: () => grid({ cat: [0, 1, 2], dog: [0, 1, 2], rabbit: [0, 1, 2], honest: [1, 2], deed: [0, 1] }, ({ honest, deed: _deed, ...said }) => [0, 1, 2].filter(who => truths(statements(said), who).length === honest).length === 1),
    make({ honest, deed, ...which }) {
      const said = statements(which), who = [0, 1, 2].find(one => truths(said, one).length === honest);
      const speech = said.map((claim, speaker) => `${SPEAKERS[speaker]}说：“${claim === "not" ? "不是我。" : `是${SPEAKERS[claim]}。`}”`).join("");
      return {
        prompt: `小猫、小狗、小兔里，有一个${DEEDS[deed]}。${speech}三句话里只有 ${honest} 句是真的。谁${DEEDS[deed]}？`,
        options: SPEAKERS, answer: SPEAKERS[who],
        explanation: `一个一个试，数一数有几句真话。${[0, 1, 2].filter(one => one !== who).map(one => `如果是${SPEAKERS[one]}，${truths(said, one).length ? `有 ${truths(said, one).length} 句真话` : "一句真话也没有"}，不行`).join("；")}。如果是${SPEAKERS[who]}，正好有 ${honest} 句真话，是${truths(said, who).map(speaker => SPEAKERS[speaker]).join("和")}说的。所以是${SPEAKERS[who]}${DEEDS[deed]}。`,
      };
    },
  },
];
