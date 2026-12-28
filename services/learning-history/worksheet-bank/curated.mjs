// Questions written one by one, each a family of its own with a single question. worksheet-bank.test.mjs works every
// one out again in code. The fields are those of families.mjs; `accepted` lists several answers, any of which is right.

/** The family that asks for the same idea with other numbers, where there is one: a fixed question has only its own. */
export const ALIKE = Object.freeze({
  "clock-strikes": "interval-stairs", "trees-between-houses": "interval-flag-count", "circle-of-friends": "interval-circle", "rope-folded-twice": "interval-fold-and-cut", "lamp-to-lamp": "interval-stairs",
  "ahead-and-behind": "queue-total", "square-formation": "queue-around-shape", "joined-boards": "overlap-three-boards", "rectangle-formation": "queue-rect-grid",
  "still-two-more": "hidden-difference", "new-books": "equal-give", "ages-by-times": "sum-and-times", "passing-around": "equalizing-three-baskets-reverse",
  "two-patterns-at-once": "pattern-two-rows", "sum-of-two-before": "pattern-growing-steps", "stick-triangles": "pattern-steps",
  "three-stars": "symbol-pair", "bus-stop": "backwards-number", "half-the-pond": "backwards-half",
  "one-true-label": "truth-and-lies", "who-likes-what": "truth-and-lies", "same-colour-balls": "reasoning-pigeonhole-socks", "equal-groups": "divide-share", "chickens-and-rabbits": "heads-and-legs",
});

const question = (topic, level, family_id, taxonomy_topic_id, made) => ({ topic, level, family_id, taxonomy_topic_id, kind: "fill_blank", domain: () => [{}], make: () => made });

export const CURATED = [
  question("intervals", 3, "clock-strikes", "cn:math:g3:seconds", {
    prompt: "大钟敲 3 下，从第 1 下到第 3 下用了 4 秒。照这样敲 6 下，从第 1 下到第 6 下要用多少秒？",
    answer: 10, unit: "秒",
    explanation: "敲 3 下，中间有 2 个空，4 ÷ 2 = 2，每个空 2 秒。敲 6 下，中间有 5 个空，5 × 2 = 10，要用 10 秒。",
  }),
  question("intervals", 2, "trees-between-houses", "cn:math:g3:tree-planting", {
    prompt: "两栋房子相距 20 米。在它们中间每隔 4 米种一棵树，紧挨房子的地方不种。一共要种多少棵树？",
    answer: 4, unit: "棵",
    explanation: "20 ÷ 4 = 5，中间分成 5 段。两头挨着房子都不种，树比段数少 1，5 - 1 = 4，一共种 4 棵。",
  }),
  question("intervals", 1, "circle-of-friends", "cn:math:g5:loop-trees", {
    prompt: "8 个小朋友手拉手围成一圈，每相邻两个人之间站 1 只小狗。一共要几只小狗？",
    options: ["7", "8", "9", "16"], answer: "8",
    explanation: "围成一圈时，最后一个人和第一个人也是相邻的。所以有几个人就有几个空，8 个人有 8 个空，要 8 只小狗。",
  }),
  question("queues", 1, "ahead-and-behind", "cn:math:g1:queue", {
    prompt: "排队时，乐乐前面有 4 人，后面有 6 人。这一队一共有多少人？",
    options: ["9", "10", "11", "12"], answer: "11",
    explanation: "前面 4 人和后面 6 人里，都没有乐乐自己。4 + 6 + 1 = 11，一共有 11 人。",
  }),
  question("queues", 3, "square-formation", "cn:math:g1:queue", {
    prompt: "小朋友站成一个正方形队伍。从前、后、左、右四个方向数，乐乐都排在第 3 个。这个队伍一共有多少人？",
    answer: 25, unit: "人",
    explanation: "从前数、从后数都是第 3，乐乐被数了两次，3 + 3 - 1 = 5，每列 5 人。从左、右数也一样，每行 5 人。5 × 5 = 25，一共有 25 人。",
  }),
  question("queues", 2, "joined-boards", "cn:math:g3:sets", {
    prompt: "两根木条都长 10 厘米，把它们重叠一部分钉在一起，钉好后总长 17 厘米。重叠的部分长多少厘米？",
    answer: 3, unit: "厘米",
    explanation: "不重叠的话，总长是 10 + 10 = 20 厘米。现在短了 20 - 17 = 3 厘米，这就是重叠的长度。",
  }),
  question("equalizing", 3, "still-two-more", "cn:math:g4:sum-difference", {
    prompt: "哥哥给弟弟 3 块积木以后，还比弟弟多 2 块。哥哥原来比弟弟多多少块？",
    answer: 8, unit: "块",
    explanation: "哥哥少了 3 块，弟弟又多了 3 块，两人的差一下子少了 3 + 3 = 6 块。现在还差 2 块，6 + 2 = 8，原来多 8 块。",
  }),
  question("equalizing", 1, "ages-later", "cn:math:g4:ages", {
    prompt: "今年哥哥 12 岁，妹妹 8 岁。再过 5 年，哥哥比妹妹大几岁？",
    options: ["4", "5", "9", "13"], answer: "4",
    explanation: "过了 5 年，哥哥长 5 岁，妹妹也长 5 岁，两人相差的岁数不会变。12 - 8 = 4，还是大 4 岁。",
  }),
  question("equalizing", 2, "new-books", "cn:math:g1:balance", {
    prompt: "书架第一层有 14 本书，第二层有 8 本书。把新买来的书全部放进第二层，两层就一样多了。新买来几本书？",
    options: ["3", "6", "11", "22"], answer: "6",
    explanation: "新书是从外面买来的，第一层的书没有动，还是 14 本。第二层也要变成 14 本，14 - 8 = 6，所以买来 6 本。",
  }),
  question("patterns", 2, "sum-of-two-before", "cn:math:g1:patterns", {
    prompt: "找规律，填一填：1，1，2，3，5，8，□。□ 里是多少？",
    answer: 13,
    explanation: "从第三个数开始，每个数都是前面两个数的和，比如 3 + 5 = 8。所以下一个数是 5 + 8 = 13。",
  }),
  question("patterns", 3, "two-patterns-at-once", "cn:math:g1:patterns", {
    prompt: "找规律，填一填：1，10，2，9，3，8，□，7。□ 里是多少？",
    answer: 4,
    explanation: "隔一个看一个，就能看出两队数。一队是 1、2、3，每次多 1；另一队是 10、9、8、7，每次少 1。□ 在第一队里，3 + 1 = 4。",
  }),
  question("patterns", 2, "stick-triangles", "cn:math:g6:number-shapes", {
    prompt: "用小棒连着摆三角形：摆 1 个用 3 根，摆 2 个用 5 根，摆 3 个用 7 根。照这样摆 6 个，要用多少根？",
    answer: 13, unit: "根",
    explanation: "第 1 个用 3 根，后面每多摆 1 个，只多用 2 根。还要多摆 5 个，5 × 2 = 10，3 + 10 = 13，要用 13 根。",
  }),
  question("patterns", 1, "doubling", "cn:math:g1:patterns", {
    prompt: "找规律，填一填：1，2，4，8，16，□。□ 里是多少？",
    answer: 32,
    explanation: "每个数都是前一个数的 2 倍，也就是自己加自己。16 + 16 = 32，所以填 32。",
  }),
  question("substitution", 3, "half-the-pond", "cn:math:g3:working-backward", {
    prompt: "池塘里的荷叶每天都长大一倍，第 6 天正好长满整个池塘。第几天长满半个池塘？",
    options: ["第 2 天", "第 3 天", "第 5 天", "第 6 天"], answer: "第 5 天",
    explanation: "倒着想，前一天的荷叶正好是后一天的一半。第 6 天长满整个池塘，6 - 1 = 5，所以第 5 天长满半个池塘。",
  }),
  question("substitution", 2, "three-stars", "cn:math:g5:equations", {
    prompt: "☆ + ☆ + ☆ = 12，☆ + ◇ = 10。同样的图形代表同样的数，◇ 是多少？",
    answer: 6,
    explanation: "三个 ☆ 一共是 12，12 ÷ 3 = 4，☆ 是 4。再看第二个算式，10 - 4 = 6，◇ 是 6。",
  }),
  question("substitution", 2, "bus-stop", "cn:math:g3:working-backward", {
    prompt: "公交车到站后，先下去 8 人，又上来 5 人，现在车上有 20 人。到站前车上有多少人？",
    answer: 23, unit: "人",
    explanation: "倒着往回算。后来上来的 5 人先减掉，20 - 5 = 15。下去的 8 人再加回来，15 + 8 = 23，到站前有 23 人。",
  }),
  question("substitution", 1, "heaviest", "cn:math:g2:logic-puzzles", {
    prompt: "玩跷跷板时，小猫比小狗轻，小狗比小猪轻。谁最重？",
    options: ["小猫", "小狗", "小猪"], answer: "小猪",
    explanation: "小狗比小猫重，小猪又比小狗重。按从轻到重排队，是小猫、小狗、小猪，所以小猪最重。",
  }),
  question("reasoning", 3, "one-true-label", "cn:math:g2:logic-puzzles", {
    prompt: "三个盒子里只有一个装着糖，盒子上的话只有一句是真的。红盒：“糖在这里。”蓝盒：“糖不在这里。”黄盒：“糖不在红盒里。”糖在哪个盒子里？",
    options: ["红盒", "蓝盒", "黄盒"], answer: "蓝盒",
    explanation: "如果糖在红盒，红盒和蓝盒的话都是真的，不行。如果糖在黄盒，蓝盒和黄盒的话都是真的，也不行。糖在蓝盒时，只有黄盒的话是真的，所以在蓝盒。",
  }),
  question("reasoning", 2, "who-likes-what", "cn:math:g2:logic-puzzles", {
    prompt: "小猫、小狗、小兔各喜欢一样：画画、唱歌或跳舞，喜欢的都不同。小猫不喜欢唱歌，也不喜欢跳舞。小狗不喜欢唱歌。小兔喜欢什么？",
    options: ["画画", "唱歌", "跳舞"], answer: "唱歌",
    explanation: "小猫不喜欢唱歌和跳舞，只能是画画。小狗不喜欢唱歌，画画又被选走了，只能是跳舞。剩下的唱歌就是小兔喜欢的。",
  }),
  question("reasoning", 3, "snail-in-the-well", "cn:math:g3:working-backward", {
    prompt: "一口井深 6 米，蜗牛从井底往上爬，白天爬上 3 米，晚上滑下 1 米。它第几天白天能爬出井口？",
    answer: 3, unit: "天",
    explanation: "过了第 1 天，它在 3 - 1 = 2 米高的地方。过了第 2 天，它在 2 + 3 - 1 = 4 米高的地方。第 3 天白天，4 + 3 = 7，已经超过 6 米，爬出来了。",
  }),
  question("reasoning", 3, "folded-rope", "cn:math:g5:loop-trees", {
    prompt: "把一根绳子对折一次，变成并在一起的两层。在这两层的中间剪一刀，两层都剪断。原来的绳子变成几段？",
    options: ["2 段", "3 段", "4 段", "5 段"], answer: "3 段",
    explanation: "对折以后绳子有两层，剪一刀，两层都断了，等于剪了 2 个口子。对折的地方还连着，2 + 1 = 3，变成 3 段。",
  }),
  question("reasoning", 2, "equal-groups", "cn:math:g2:divide", {
    prompt: "24 个小朋友分组做游戏，每组人数一样多，而且比 2 人多、比 10 人少。每组可以是多少人？写出一种就行。",
    accepted: [3, 4, 6, 8], unit: "人",
    explanation: "每组的人数，要能把 24 正好分完。24 ÷ 3 = 8，24 ÷ 4 = 6，反过来也能分。所以每组 3 人、4 人、6 人或 8 人都对。",
  }),
  question("reasoning", 3, "chickens-and-rabbits", "cn:math:g4:chicken-rabbit", {
    prompt: "笼子里有鸡和兔一共 5 只，数一数有 14 条腿。鸡和兔各有几只？",
    blanks: ["鸡", "兔"], row: [3, 2], unit: "只",
    explanation: "如果 5 只都是鸡，只有 5 × 2 = 10 条腿，少了 14 - 10 = 4 条。每把 1 只鸡换成兔，就多 2 条腿，4 ÷ 2 = 2，所以兔有 2 只，鸡有 5 - 2 = 3 只。",
  }),
  question("intervals", 4, "rope-folded-twice", "cn:math:g5:loop-trees", {
    prompt: "把一根绳子对折，再对折，变成并在一起的 4 层。在正中间剪一刀，4 层都剪断。原来的绳子变成几段？",
    answer: 5, unit: "段",
    explanation: "拉直了看，一刀剪断 4 层，绳子上就有 4 个断开的地方。剪断的地方总比段数少 1，4 + 1 = 5，变成 5 段。",
  }),
  question("intervals", 4, "lamp-to-lamp", "cn:math:g3:tree-planting", {
    prompt: "路边的路灯一盏接一盏，相邻两盏隔得一样远。乐乐从第 1 盏走到第 5 盏用了 8 分钟。照这样走，从第 1 盏出发走 16 分钟，走到第几盏？",
    answer: 9, unit: "盏",
    explanation: "从第 1 盏到第 5 盏有 4 个空，8 ÷ 4 = 2，每个空走 2 分钟。16 ÷ 2 = 8，16 分钟走过 8 个空。从第 1 盏开始，1 + 8 = 9，走到第 9 盏。",
  }),
  question("queues", 4, "rectangle-formation", "cn:math:g1:queue", {
    prompt: "同学们站成一个长方形队伍。乐乐从左数是第 2 个，从右数是第 5 个，从前数是第 3 个，从后数是第 2 个。这个队伍一共有多少人？",
    answer: 24, unit: "人",
    explanation: "从左数和从右数，乐乐被数了两次，2 + 5 - 1 = 6，每行 6 人。从前数和从后数也一样，3 + 2 - 1 = 4，一共 4 行。4 × 6 = 24，一共有 24 人。",
  }),
  question("equalizing", 4, "passing-around", "cn:math:g3:working-backward", {
    prompt: "三个小朋友传卡片。小红给小明 4 张，小明又给小刚 3 张，这时三人都有 10 张。小明原来有多少张？",
    answer: 9, unit: "张",
    explanation: "倒着想小明的卡片。把给小刚的 3 张拿回来，10 + 3 = 13。再把小红给的 4 张还回去，13 - 4 = 9，小明原来有 9 张。",
  }),
  question("equalizing", 4, "ages-by-times", "cn:math:g4:ages", {
    prompt: "妈妈比小明大 24 岁，今年妈妈的岁数正好是小明的 4 倍。小明今年几岁？",
    answer: 8, unit: "岁",
    explanation: "把小明的岁数看成 1 份，妈妈就是 4 份，多了 4 - 1 = 3 份。这 3 份就是 24 岁，24 ÷ 3 = 8，小明今年 8 岁。",
  }),
  question("patterns", 4, "count-the-twos", "cn:math:g4:page-digit-counting", {
    prompt: "从 1 开始，一个接一个写到 30。数字“2”一共要写多少次？",
    answer: 13, unit: "次",
    explanation: "先看个位，2、12、22 里各有一个，写 3 次。再看十位，从 20 到 29 有 10 个数，写 10 次。22 的个位和十位各算一次，3 + 10 = 13，一共写 13 次。",
  }),
  question("patterns", 4, "squares-in-a-square", "cn:math:g6:number-shapes", {
    prompt: "9 个一样的小方格拼成一个大正方形，每行 3 个，一共 3 行。图里大大小小的正方形一共有多少个？",
    answer: 14, unit: "个",
    explanation: "按大小分开数。1 个小方格的正方形有 9 个，4 个小方格拼成的有 4 个，最大的有 1 个。9 + 4 + 1 = 14，一共有 14 个。",
  }),
  question("substitution", 4, "empty-bottles", "cn:math:g2:remainder", {
    prompt: "3 个空汽水瓶可以换 1 瓶汽水。乐乐买了 7 瓶汽水，喝完拿空瓶去换，换来的喝完再换。他一共能喝到多少瓶？",
    answer: 10, unit: "瓶",
    explanation: "先喝 7 瓶。7 ÷ 3 = 2……1，换来 2 瓶，还留 1 个空瓶。喝完又有 2 + 1 = 3 个空瓶，再换 1 瓶。7 + 2 + 1 = 10，一共能喝到 10 瓶。",
  }),
  question("reasoning", 4, "river-crossing", "cn:math:g4:optimize", {
    prompt: "9 个人要过河，只有一条小船，每次最多坐 3 人。如果岸边还有人没过河，就要有 1 人把船划回来接人。小船至少要过去几次，才能让所有人都过河？",
    answer: 4, unit: "次",
    explanation: "每次过去 3 人、回来 1 人，对岸只多 3 - 1 = 2 人。最后一次 3 人都不用回来，9 - 3 = 6，前面要送过去 6 人，6 ÷ 2 = 3 次。3 + 1 = 4，至少过去 4 次。",
  }),
  question("reasoning", 4, "light-coin", "cn:math:g5:balance-puzzles", {
    prompt: "9 枚金币里有 1 枚是假的，假的轻一些，看不出来。用一架没有砝码的天平，至少称几次，就一定能找出假的那枚？",
    options: ["1 次", "2 次", "3 次", "4 次"], answer: "2 次",
    explanation: "分成 3 堆，每堆 3 枚，拿两堆来称：哪边轻，假的就在哪边；一样重，就在第三堆。剩下 3 枚也这样称一次。1 + 1 = 2，所以要 2 次。",
  }),
  question("reasoning", 4, "same-colour-balls", "cn:math:g6:pigeon", {
    prompt: "袋子里有红球、黄球、蓝球各 4 个，不能看，只能用手摸。一次至少摸出几个，才能保证里面一定有 2 个颜色相同？",
    answer: 4, unit: "个",
    explanation: "想最不巧的情况，先摸出的 3 个正好是红、黄、蓝各 1 个。再摸 1 个，不管是什么颜色，都会和前面的一个相同。3 + 1 = 4，至少摸出 4 个。",
  }),
];
