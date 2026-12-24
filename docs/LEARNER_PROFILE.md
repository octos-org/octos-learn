# 学生档案（账号级）

学生在读几年级、用哪套课程、喜欢什么风格的题。选填；不填时，课程请求与之前逐字相同。

## 数据

保存在产品服务的 SQLite（`services/learning-history/`，表 `learner_profiles`），每个账号一份。字段、可选值和校验都在 `services/learning-history/learner-profile-contract.mjs`，前后端共用。

| 字段 | 值 |
|---|---|
| `region_curriculum` | `cn_mainland`（默认）、`sg_moe`、`us_ccss`、`uk_national`、`ib_international` |
| `grade_term` | `<年级>_<autumn\|spring>`，如 `primary_2_spring`；年级为 `kindergarten`、`primary_1`–`6`、`junior_1`–`3`、`senior_1`–`3` |
| `age` | 选填，3–99 |
| `challenge_style` | `foundation` 夯实基础、`thinking` 思维进阶（默认）、`olympiad` 奥赛挑战 |
| `notes` | 选填，单行，最多 120 个字符；只用来举例子，不参与任何筛选 |
| `default_warmup_count` | 选填，新试卷的热身题数，0–20；没有时按 3 |
| `default_question_count` | 选填，新试卷的正卷题数，1–20；没有时按 5 |

- 已保存的 id 只增加，不改名、不删除。
- 年级按 12 个学年保存，按课程体系显示名称；英国 Year 13 暂时不能选。

## 接口

`GET` / `PUT` / `DELETE /api/learn/history/learner-profile`，必须带 `X-Learning-Owner`（缺少时 400，与登录账号不符时 409）。

- `GET` 返回 `{ profile_id, revision, learner_profile }`，没填过时 `learner_profile` 为 `null`。
- `PUT` 的内容是上表各字段加 `base_revision`（取自上次读到的 `revision`，从未保存过时为 0）。版本过期时返回 409 和 `{ profile_id, status: "conflict", revision, learner_profile }`，其中是当前保存的内容。
- `DELETE` 在删除账号时使用：删掉这一行，只在 `learner_profile_deletions` 里留下账号和版本号。版本号继续递增，所以别的设备上更早的离线修改之后都会得到 409，不会让档案重新出现。

## 前端

- `src/learning/learner-profile/learner-profile-sync.ts`：按账号保存的本机副本与离线修改。没网时先用本机的，联网后由 `LearnerProfileSender` 补交；如果这期间别的设备已经改过，以先存到账号的为准。本机存储的内容每次读取都重新校验。
- 换账号时，表单重新开始，弹窗关闭并返回 `null`。进行中的读取立即取消；进行中的保存如果因此中断，这次修改直接丢弃，不进离线队列。
- 删除账号（设置 → 个人资料）时，先删服务端档案和本机副本，再删账号；档案删不掉就不删账号，账号没删成则把档案放回去。服务只认当前登录的账号，所以只能删除自己：否则直接报错，不会悄悄留下档案。本机另存一个删除标记，别的标签页里还没返回的读取或保存不会把档案写回来。
- 入口：新建本机账号后的一步（可跳过），以及“设置 → 学生档案”。两个题数只在设置里填（试卷功能打开时才显示），第一次填写的卡片里没有；从没有这两项的表单保存时，已存的题数不变。`useLearnerProfilePrompt()` 供需要档案的功能使用：已填时直接返回，没填时先弹出表单，跳过则返回 `null`。
- 课程：`learnerProfileHeader()` 把档案写成一行，放在 `learner_background` 最前面；兴趣是学生自己写的，加引号并注明不是指令。`LearnerBackgroundCache` 单独读取档案，只读：不提交修改、不写本机存储，读得慢或失败都不影响记忆和学习记录。提交问题时不等待，也不增加模型调用。
