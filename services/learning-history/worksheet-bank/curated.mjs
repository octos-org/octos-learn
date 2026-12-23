// Questions written one by one, each a family of its own with a single question. worksheet-bank.test.mjs works every
// one out again in code. The fields are those of families.mjs; `accepted` lists several answers, any of which is right.

const question = (topic, level, family_id, taxonomy_topic_id, made) => ({ topic, level, family_id, taxonomy_topic_id, kind: "fill_blank", domain: () => [{}], make: () => made });

export const CURATED = [
  question("intervals", 3, "clock-strikes", "mt_RKeheOL9uo", {
    prompt: "大钟敲 3 下，从第 1 下到第 3 下用了 4 秒。照这样敲 6 下，从第 1 下到第 6 下要用多少秒？",
    answer: 10, unit: "秒",
    explanation: "敲 3 下，中间有 2 个空，4 ÷ 2 = 2，每个空 2 秒。敲 6 下，中间有 5 个空，5 × 2 = 10，要用 10 秒。",
  }),
  question("intervals", 2, "trees-between-houses", "mt_Zdv-b-iW5K", {
    prompt: "两栋房子相距 20 米。在它们中间每隔 4 米种一棵树，紧挨房子的地方不种。一共要种多少棵树？",
    answer: 4, unit: "棵",
    explanation: "20 ÷ 4 = 5，中间分成 5 段。两头挨着房子都不种，树比段数少 1，5 - 1 = 4，一共种 4 棵。",
  }),
  question("intervals", 1, "circle-of-friends", "mt_iNdrM2-oJf", {
    prompt: "8 个小朋友手拉手围成一圈，每相邻两个人之间站 1 只小狗。一共要几只小狗？",
    options: ["7", "8", "9", "16"], answer: "8",
    explanation: "围成一圈时，最后一个人和第一个人也是相邻的。所以有几个人就有几个空，8 个人有 8 个空，要 8 只小狗。",
  }),
  question("queues", 1, "ahead-and-behind", "mt_yTWxkzzoOZ", {
    prompt: "排队时，乐乐前面有 4 人，后面有 6 人。这一队一共有多少人？",
    options: ["9", "10", "11", "12"], answer: "11",
    explanation: "前面 4 人和后面 6 人里，都没有乐乐自己。4 + 6 + 1 = 11，一共有 11 人。",
  }),
  question("queues", 3, "square-formation", "mt_RKeheOL9uo", {
    prompt: "小朋友站成一个正方形队伍。从前、后、左、右四个方向数，乐乐都排在第 3 个。这个队伍一共有多少人？",
    answer: 25, unit: "人",
    explanation: "从前数、从后数都是第 3，乐乐被数了两次，3 + 3 - 1 = 5，每列 5 人。从左、右数也一样，每行 5 人。5 × 5 = 25，一共有 25 人。",
  }),
  question("queues", 2, "joined-boards", "mt_yTWxkzzoOZ", {
    prompt: "两根木条都长 10 厘米，把它们重叠一部分钉在一起，钉好后总长 17 厘米。重叠的部分长多少厘米？",
    answer: 3, unit: "厘米",
    explanation: "不重叠的话，总长是 10 + 10 = 20 厘米。现在短了 20 - 17 = 3 厘米，这就是重叠的长度。",
  }),
  question("equalizing", 3, "still-two-more", "mt_yTWxkzzoOZ", {
    prompt: "哥哥给弟弟 3 块积木以后，还比弟弟多 2 块。哥哥原来比弟弟多多少块？",
    answer: 8, unit: "块",
    explanation: "哥哥少了 3 块，弟弟又多了 3 块，两人的差一下子少了 3 + 3 = 6 块。现在还差 2 块，6 + 2 = 8，原来多 8 块。",
  }),
  question("equalizing", 1, "ages-later", "mt_yJmvUCCym7", {
    prompt: "今年哥哥 12 岁，妹妹 8 岁。再过 5 年，哥哥比妹妹大几岁？",
    options: ["4", "5", "9", "13"], answer: "4",
    explanation: "过了 5 年，哥哥长 5 岁，妹妹也长 5 岁，两人相差的岁数不会变。12 - 8 = 4，还是大 4 岁。",
  }),
  question("equalizing", 2, "new-books", "mt_yJmvUCCym7", {
    prompt: "书架第一层有 14 本书，第二层有 8 本书。把新买来的书全部放进第二层，两层就一样多了。新买来几本书？",
    options: ["3", "6", "11", "22"], answer: "6",
    explanation: "新书是从外面买来的，第一层的书没有动，还是 14 本。第二层也要变成 14 本，14 - 8 = 6，所以买来 6 本。",
  }),
  question("patterns", 2, "sum-of-two-before", "mt_fZTn0W_iZR", {
    prompt: "找规律，填一填：1，1，2，3，5，8，□。□ 里是多少？",
    answer: 13,
    explanation: "从第三个数开始，每个数都是前面两个数的和，比如 3 + 5 = 8。所以下一个数是 5 + 8 = 13。",
  }),
  question("patterns", 3, "two-patterns-at-once", "mt_fZTn0W_iZR", {
    prompt: "找规律，填一填：1，10，2，9，3，8，□，7。□ 里是多少？",
    answer: 4,
    explanation: "隔一个看一个，就能看出两队数。一队是 1、2、3，每次多 1；另一队是 10、9、8、7，每次少 1。□ 在第一队里，3 + 1 = 4。",
  }),
  question("patterns", 2, "stick-triangles", "mt_FAXjFkgG6X", {
    prompt: "用小棒连着摆三角形：摆 1 个用 3 根，摆 2 个用 5 根，摆 3 个用 7 根。照这样摆 6 个，要用多少根？",
    answer: 13, unit: "根",
    explanation: "第 1 个用 3 根，后面每多摆 1 个，只多用 2 根。还要多摆 5 个，5 × 2 = 10，3 + 10 = 13，要用 13 根。",
  }),
  question("patterns", 1, "doubling", "mt_uG2mjHFOlO", {
    prompt: "找规律，填一填：1，2，4，8，16，□。□ 里是多少？",
    answer: 32,
    explanation: "每个数都是前一个数的 2 倍，也就是自己加自己。16 + 16 = 32，所以填 32。",
  }),
  question("substitution", 3, "half-the-pond", "mt_20WfHhnL39", {
    prompt: "池塘里的荷叶每天都长大一倍，第 6 天正好长满整个池塘。第几天长满半个池塘？",
    options: ["第 2 天", "第 3 天", "第 5 天", "第 6 天"], answer: "第 5 天",
    explanation: "倒着想，前一天的荷叶正好是后一天的一半。第 6 天长满整个池塘，6 - 1 = 5，所以第 5 天长满半个池塘。",
  }),
  question("substitution", 2, "three-stars", "mt_XuHmIn2xje", {
    prompt: "☆ + ☆ + ☆ = 12，☆ + ◇ = 10。同样的图形代表同样的数，◇ 是多少？",
    answer: 6,
    explanation: "三个 ☆ 一共是 12，12 ÷ 3 = 4，☆ 是 4。再看第二个算式，10 - 4 = 6，◇ 是 6。",
  }),
  question("substitution", 2, "bus-stop", "mt_yTWxkzzoOZ", {
    prompt: "公交车到站后，先下去 8 人，又上来 5 人，现在车上有 20 人。到站前车上有多少人？",
    answer: 23, unit: "人",
    explanation: "倒着往回算。后来上来的 5 人先减掉，20 - 5 = 15。下去的 8 人再加回来，15 + 8 = 23，到站前有 23 人。",
  }),
  question("substitution", 1, "heaviest", "mt_WkKkb7W9Qd", {
    prompt: "玩跷跷板时，小猫比小狗轻，小狗比小猪轻。谁最重？",
    options: ["小猫", "小狗", "小猪"], answer: "小猪",
    explanation: "小狗比小猫重，小猪又比小狗重。按从轻到重排队，是小猫、小狗、小猪，所以小猪最重。",
  }),
  question("reasoning", 3, "one-true-label", "mt_RKeheOL9uo", {
    prompt: "三个盒子里只有一个装着糖，盒子上的话只有一句是真的。红盒：“糖在这里。”蓝盒：“糖不在这里。”黄盒：“糖不在红盒里。”糖在哪个盒子里？",
    options: ["红盒", "蓝盒", "黄盒"], answer: "蓝盒",
    explanation: "如果糖在红盒，红盒和蓝盒的话都是真的，不行。如果糖在黄盒，蓝盒和黄盒的话都是真的，也不行。糖在蓝盒时，只有黄盒的话是真的，所以在蓝盒。",
  }),
  question("reasoning", 2, "who-likes-what", "mt_WkKkb7W9Qd", {
    prompt: "小猫、小狗、小兔各喜欢一样：画画、唱歌或跳舞，喜欢的都不同。小猫不喜欢唱歌，也不喜欢跳舞。小狗不喜欢唱歌。小兔喜欢什么？",
    options: ["画画", "唱歌", "跳舞"], answer: "唱歌",
    explanation: "小猫不喜欢唱歌和跳舞，只能是画画。小狗不喜欢唱歌，画画又被选走了，只能是跳舞。剩下的唱歌就是小兔喜欢的。",
  }),
  question("reasoning", 3, "snail-in-the-well", "mt_RKeheOL9uo", {
    prompt: "一口井深 6 米，蜗牛从井底往上爬，白天爬上 3 米，晚上滑下 1 米。它第几天白天能爬出井口？",
    answer: 3, unit: "天",
    explanation: "过了第 1 天，它在 3 - 1 = 2 米高的地方。过了第 2 天，它在 2 + 3 - 1 = 4 米高的地方。第 3 天白天，4 + 3 = 7，已经超过 6 米，爬出来了。",
  }),
  question("reasoning", 3, "folded-rope", "mt_20WfHhnL39", {
    prompt: "把一根绳子对折一次，变成并在一起的两层。在这两层的中间剪一刀，两层都剪断。原来的绳子变成几段？",
    options: ["2 段", "3 段", "4 段", "5 段"], answer: "3 段",
    explanation: "对折以后绳子有两层，剪一刀，两层都断了，等于剪了 2 个口子。对折的地方还连着，2 + 1 = 3，变成 3 段。",
  }),
  question("reasoning", 2, "equal-groups", "mt_iNdrM2-oJf", {
    prompt: "24 个小朋友分组做游戏，每组人数一样多，而且比 2 人多、比 10 人少。每组可以是多少人？写出一种就行。",
    accepted: [3, 4, 6, 8], unit: "人",
    explanation: "每组的人数，要能把 24 正好分完。24 ÷ 3 = 8，24 ÷ 4 = 6，反过来也能分。所以每组 3 人、4 人、6 人或 8 人都对。",
  }),
  question("reasoning", 3, "chickens-and-rabbits", "mt_RKeheOL9uo", {
    prompt: "笼子里有鸡和兔一共 5 只，数一数有 14 条腿。鸡和兔各有几只？",
    blanks: ["鸡", "兔"], row: [3, 2], unit: "只",
    explanation: "如果 5 只都是鸡，只有 5 × 2 = 10 条腿，少了 14 - 10 = 4 条。每把 1 只鸡换成兔，就多 2 条腿，4 ÷ 2 = 2，所以兔有 2 只，鸡有 5 - 2 = 3 只。",
  }),
];
