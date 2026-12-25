// The curated originals each have a single instance. Keep their original
// family, topic and rubric, but give review its own parameterized versions.
// Ordinary sheets and drills keep their existing domains and distribution.
import { CURATED } from "./curated.mjs";
import { FAMILIES } from "./families.mjs";
import { WARM_UPS } from "./warm-ups.mjs";
import { build, isTextOnly, lately, range } from "./questions.mjs";

const number = (prompt, answer, explanation, unit) => ({ prompt, answer, explanation, unit });
const choice = (prompt, options, answer, explanation) => ({ prompt, options: options.map(String), answer: String(answer), explanation });
const neighbours = n => {
  const start = n - Math.min(n - 1, n % 4);
  return range(start, start + 3);
};
const rope = (layers, cuts) => number(`把一根绳子${layers === 4 ? "连续对折两次" : "对折一次"}，叠成 ${layers} 层，在不同位置剪 ${cuts} 刀，每刀剪断所有层，不剪折痕。展开后共几段？`,
  layers * cuts + 1, `每刀留下 ${layers} 个切口，共 ${layers} × ${cuts} = ${layers * cuts} 个。段数比切口多 1，共 ${layers * cuts + 1} 段。`, "段");
const orders = names => names.flatMap(a => names.flatMap(b => a === b ? [] : [[a, b, names.find(c => c !== a && c !== b)]]));
const animals = ["小鹿", "小熊", "小羊"], boxes = ["白盒", "绿盒", "紫盒"], games = ["游泳", "滑冰", "跑步"];

const variants = {
  "clock-strikes": n => number(`大钟敲 3 下，从第 1 下到第 3 下用 ${2 * n} 秒。照这样敲 6 下，首尾相隔多少秒？`, 5 * n,
    `前 3 下有两个间隔，每个 ${2 * n} ÷ 2 = ${n} 秒。6 下有五个间隔，共 5 × ${n} = ${5 * n} 秒。`, "秒"),
  "trees-between-houses": n => number(`两栋房子相距 ${3 * n} 米，每隔 3 米种一棵树，两端不种。一共种几棵？`, n - 1,
    `路分成 ${3 * n} ÷ 3 = ${n} 段。两端不种，树比段数少 1，共 ${n - 1} 棵。`, "棵"),
  "circle-of-friends": n => choice(`${n} 人围成一圈，每两个相邻的人之间放一盏灯。共几盏灯？`, neighbours(n), n,
    `每个人右边都有一个空。围成一圈就有 ${n} 个空，放 ${n} 盏灯。`),
  "ahead-and-behind": n => choice(`队伍里小雨前面有 ${n} 人，后面有 3 人。一共有多少人？`, neighbours(n + 4), n + 4,
    `别漏掉小雨自己。全队有 ${n} + 3 + 1 = ${n + 4} 人。`),
  "square-formation": n => number(`同学们站成实心方阵。小雨从前后左右数都是第 ${n} 个，共多少人？`, (2 * n - 1) ** 2,
    `每边有 ${n} + ${n} - 1 = ${2 * n - 1} 人。共 ${2 * n - 1} × ${2 * n - 1} = ${(2 * n - 1) ** 2} 人。`, "人"),
  "joined-boards": n => number(`两根木条各长 15 厘米，搭在一起后总长 ${30 - n} 厘米。重叠了多少厘米？`, n,
    `原来共长 30 厘米。重叠部分是 30 - ${30 - n} = ${n} 厘米。`, "厘米"),
  "still-two-more": n => number(`姐姐给妹妹 ${n} 枚邮票后，还多 2 枚。姐姐原来比妹妹多几枚？`, 2 * n + 2,
    `给出后两人的差缩小了 ${2 * n} 枚。原来相差 ${2 * n} + 2 = ${2 * n + 2} 枚。`, "枚"),
  "ages-later": n => choice(`哥哥 ${n + 7} 岁，弟弟 7 岁。过 3 年，哥哥比弟弟大几岁？`, neighbours(n), n,
    `两人都长了 3 岁，年龄差不变。仍差 ${n + 7} - 7 = ${n} 岁。`),
  "new-books": n => choice(`上层有 ${n + 9} 本书，下层有 9 本。给下层买几本，两层就一样多？`, neighbours(n), n,
    `上层的书不动。下层还少 ${n + 9} - 9 = ${n} 本。`),
  "sum-of-two-before": n => number(`找规律填数：1，${n}，${n + 1}，${2 * n + 1}，${3 * n + 2}，□。`, 5 * n + 3,
    `从第三个数起，每个数都是前两个数的和。下一项是 ${2 * n + 1} + ${3 * n + 2} = ${5 * n + 3}。`),
  "two-patterns-at-once": n => number(`找规律填数：${n}，10，${n + 1}，9，${n + 2}，8，□，7。`, n + 3,
    `隔一个看一个，一队每次多 1，另一队每次少 1。空格在第一队，填 ${n + 2} + 1 = ${n + 3}。`),
  "stick-triangles": n => number(`小棒连摆三角形，第一个用 3 根，以后每个和前一个共用一边。摆 ${n} 个用几根？`, 2 * n + 1,
    `每多一个就添 2 根。共用 3 + ${2 * (n - 1)} = ${2 * n + 1} 根。`, "根"),
  doubling: n => number(`找规律填数：${n}，${2 * n}，${4 * n}，${8 * n}，□。`, 16 * n,
    `每次都把前一个数加倍。填 ${8 * n} + ${8 * n} = ${16 * n}。`),
  "half-the-pond": n => choice(`浮萍面积每天翻倍，第 ${n} 天盖满池塘。第几天盖住一半？`, neighbours(n - 1).map(d => `第 ${d} 天`), `第 ${n - 1} 天`,
    `前一天的面积是当天的一半。所以第 ${n - 1} 天正好盖住一半。`),
  "three-stars": n => number(`☆ + ☆ + ☆ = ${3 * n}，☆ + ◇ = ${2 * n + 1}。◇ 是多少？`, n + 1,
    `一个星是 ${3 * n} ÷ 3 = ${n}。菱形是 ${2 * n + 1} - ${n} = ${n + 1}。`),
  "bus-stop": n => number(`公交车下去 ${n} 人，又上来 4 人，现在有 18 人。到站前有几人？`, 14 + n,
    `上车前有 18 - 4 = 14 人。再加回下车的人，原有 14 + ${n} = ${14 + n} 人。`, "人"),
  heaviest: ([a, b, c]) => choice(`${a}比${b}轻，${b}比${c}轻。谁最重？`, animals, c,
    `从轻到重是${a}、${b}、${c}。所以${c}最重。`),
  "one-true-label": ([a, b, c]) => choice(`只有一盒有糖，只有一句真话。${a}说“在我这里”，${b}说“不在我这里”，${c}说“不在${a}”。糖在哪盒？`, boxes, b,
    `${a}和${c}的话相反，必有一句是真的。所以${b}说的是假话，糖在${b}。`),
  "who-likes-what": ([a, b, c]) => choice(`小鹿、小熊、小羊各选不同的运动。小鹿不选${b}，也不选${c}，小熊不选${b}。小羊选什么？`, games, b,
    `小鹿只能选${a}，小熊只能选${c}。剩下的${b}归小羊。`),
  "snail-in-the-well": n => number(`井深 ${2 * n + 1} 米，蜗牛白天爬 3 米，夜里滑下 1 米。第几天能出井？`, n,
    `每天一上一下净爬 2 米，前 ${n - 1} 天共爬 ${2 * n - 2} 米。再爬 3 米刚好出井，是第 ${n} 天。`, "天"),
  "folded-rope": n => rope(2, n),
  "equal-groups": n => {
    const accepted = range(3, 9).filter(size => n % size === 0);
    return { prompt: `${n} 人平均分组，每组多于 2 人、少于 10 人。写出一种可能的每组人数。`, accepted, unit: "人",
      explanation: `试试哪些数能整除 ${n}。在范围内可选 ${accepted.join("、")} 人。` };
  },
  "chickens-and-rabbits": n => ({ prompt: `鸡兔共 ${n + 4} 只，合计 ${4 * n + 8} 条腿。鸡、兔各几只？`, blanks: ["鸡", "兔"], row: [4, n], unit: "只",
    explanation: `全当鸡就少算了 ${2 * n} 条腿。兔有 ${2 * n} ÷ 2 = ${n} 只，鸡有 ${n + 4} - ${n} = 4 只。` }),
  "rope-folded-twice": n => rope(4, n),
  "lamp-to-lamp": n => number(`路灯等距，从第 1 盏走到第 4 盏用 6 分钟。从第 1 盏以同样速度走 ${2 * n} 分钟到第几盏？`, n + 1,
    `每段走 6 ÷ 3 = 2 分钟。一共走了 ${n} 段，到第 ${n + 1} 盏。`, "盏"),
  "rectangle-formation": n => number(`长方形队伍中，小雨从左数第 ${n}，从右数第 3，从前数第 2，从后数第 3。共几人？`, 4 * (n + 2),
    `每行有 ${n} + 3 - 1 = ${n + 2} 人，共 4 行。一共有 4 × ${n + 2} = ${4 * (n + 2)} 人。`, "人"),
  "passing-around": n => number(`小红给小明 5 张卡，小明又给小刚 2 张，三人这时各有 ${n} 张。小明原有几张？`, n - 3,
    `先加回送出的两张，再还回收到的五张。原有 ${n} + 2 - 5 = ${n - 3} 张。`, "张"),
  "ages-by-times": n => number(`爸爸比小雨大 ${3 * n} 岁，年龄是小雨的 4 倍。小雨几岁？`, n,
    `年龄差是小雨年龄的 3 倍。小雨今年 ${3 * n} ÷ 3 = ${n} 岁。`, "岁"),
  "count-the-twos": n => number(`从 1 连续写到 ${n}，数字“2”共写几次？`, n - 16,
    `个位有 2、12 和 22 三处。十位从 20 到 ${n} 有 ${n - 19} 处，共 ${n - 16} 次。`, "次"),
  "squares-in-a-square": n => {
    const counts = range(1, n).map(i => i * i), total = counts.reduce((sum, v) => sum + v);
    return number(`${n * n} 个小方格拼成每行 ${n} 个的正方形。沿格线能找到多少个大小不同或位置不同的正方形？`, total,
      `从大到小数，各种大小的个数依次是 ${counts.join("、")}。合起来共 ${total} 个。`, "个");
  },
  "empty-bottles": n => number(`3 个空瓶换 1 瓶汽水。买 ${2 * n + 1} 瓶，喝完再换，不能借瓶，最多能喝几瓶？`, 3 * n + 1,
    `每换一瓶喝完，空瓶净少 2 个。能换 ${n} 次，最后剩 1 个空瓶，共喝 ${2 * n + 1} + ${n} = ${3 * n + 1} 瓶。`, "瓶"),
  "river-crossing": n => number(`${2 * n + 1} 人过河，船坐 3 人。没接完时须有一人划回，船至少要向对岸划几次？`, n,
    `前面每次净送 2 人，留下 3 人最后一起过。前面要划 ${n - 1} 次，共 ${n} 次。`, "次"),
  "light-coin": n => {
    const times = n <= 3 ? 1 : n <= 9 ? 2 : 3;
    return choice(`${n} 枚金币中有一枚较轻的假币。用无砝码的天平，至少称几次能保证找出它？`,
      ["1 次", "2 次", "3 次", "4 次"], `${times} 次`, `每次尽量均分三组，称数量相同的两组。一次最多分辨 3 枚，两次 9 枚，三次 27 枚，所以需要 ${times} 次。`);
  },
  "same-colour-balls": n => number(`袋里有红黄蓝三色球各 ${n + 1} 个。闭眼至少摸几个才能保证有 ${n} 个同色？`, 3 * n - 2,
    `最不巧每种颜色都摸到 ${n - 1} 个，共 ${3 * n - 3} 个。再摸一个一定有一种颜色凑够 ${n} 个，所以要 ${3 * n - 2} 个。`, "个"),
};

const values = {
  "still-two-more": range(4, 12), "half-the-pond": range(7, 15),
  heaviest: orders(animals), "one-true-label": orders(boxes), "who-likes-what": orders(games),
  "equal-groups": [12, 15, 18, 21, 27, 28, 30, 32, 36],
  "circle-of-friends": range(9, 17), "two-patterns-at-once": range(11, 19),
  "stick-triangles": [4, 5, 7, 8, 9, 10, 11, 12], "square-formation": [2, 4, 5, 6, 7],
  "passing-around": range(8, 18), "ages-by-times": [6, 7, 9, 10, 11, 12],
  "count-the-twos": range(22, 29), "squares-in-a-square": [2, 4, 5, 6, 7],
  "empty-bottles": range(4, 12), "river-crossing": range(5, 13), "same-colour-balls": range(5, 13),
  "light-coin": [3, 4, 5, 6, 7, 8, 10, 11, 12],
};

const curated = CURATED.map(family => {
  const domain = values[family.family_id] ?? range(3, 11);
  return { ...family, domain: () => domain.map(value => ({ review: value })),
    make: ({ review }) => variants[family.family_id](review) };
});
const families = new Map([...FAMILIES, ...WARM_UPS, ...curated].map(family => [family.family_id, family]));
export const reviewFamily = id => families.get(id);

export function pickReview({ open: mistakes, diagrams, size, history = [], now = Date.now(), random = Math.random }) {
  // Filter before limiting the sheet so older clients can still review later text questions.
  const open = diagrams === true ? mistakes : mistakes.filter(entry => isTextOnly(reviewFamily(entry.family_id)));
  if (!open.length) return [];
  const { fresh, oldest } = lately(history, now);
  const used = new Set(open.map(entry => entry.last_missed_instance_id));
  const taken = instance => used.has(instance.instance_id);
  // Take one per family, then a second each in the same order, up to four.
  const order = open.slice(0, size);
  const extra = Math.min(size, 4) - order.length;
  if (extra > 0) order.push(...open.slice(0, extra));
  return order.map(entry => {
    const family = reviewFamily(entry.family_id);
    const left = fresh(family).filter(instance => !taken(instance));
    // Exhausted this week: use the least recently seen alternative.
    const instance = left.length ? left[Math.floor(random() * left.length)] : oldest([family], taken)[1];
    used.add(instance.instance_id);
    return build(family, instance);
  });
}
