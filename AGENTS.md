# AGENTS.md — Octos Learn 项目速览

> 给 agent 的快速导览。细节以 `docs/README.md` 索引的文档为准。

## 项目是什么

AI 驱动的无限白板学习产品：学生用手写、语音或拍照提问，AI 老师实时生成带互动画面（函数图、几何动画、滑块）、手写体板书和语音旁白的数学课程，直接在白板上播放交互。

- 公网：`https://learn.pitun.cc`（BYOK + 邮箱注册）
- 技术栈：React 19 + TypeScript + Vite 7 + Tailwind 4；后端是 Rust `octos serve`；课程由私有 DSL（OLL）表达
- 当前内容焦点：中小学数学；并行建设精品课程包（CoursePack）

## 多仓库边界

本仓库（`octos-learn`）只是产品前端。改动前先确认该改哪个仓库：

| 仓库 | 职责 |
|---|---|
| `octos-learn`（本仓库） | 产品前端、白板渲染、Android 打包、公网部署脚本、BYOK 产品适配服务（旧 hosted-tts 保留作历史） |
| `octos` | 通用 Rust 服务端：认证、profile 隔离、会话、文件、模型配置、技能运行 |
| `learning-coach` | 课程生成技能：理解学习请求、生成课程计划、编译 OLL |
| `octos-lesson-language`（OLL） | 课程 DSL、校验器、确定性播放 Runtime |
| `octos-course-library` | 精品课程内容与 CoursePack 发布 |
| `agora-sensevoice-demo` | 私有 ASR：Agora RTC → 本地 SenseVoice worker |

原则：产品专属逻辑留在本仓库；通用能力缺失时才改 `octos`。

## 目录速览

```
src/            前端源码
android/        Android APK 工程（WebView 壳）
services/       BYOK 产品适配服务与旧 hosted-tts（Node 零依赖）
build/          Android 运行时 stub、本地课程包服务器（TS 源码）
deploy/         服务器部署配置模板（nginx/systemd/env 示例）
scripts/        构建、部署、课程包工具脚本
tests/          Playwright 测试
docs/           全部文档（唯一文档目录，索引见 docs/README.md）
public/         静态资源源（构建时拷入 dist）
dist/           Vite 构建输出（gitignored）
delivery/       生成的对外交付包（gitignored）
scratch/        本地工具脚本依赖（gitignored）
```

## 常用命令

```bash
pnpm install                # 安装依赖
pnpm dev                    # 本地开发（http://localhost:5174）
pnpm build:public           # 公网构建 → dist/
pnpm test:unit              # Vitest 单元测试
pnpm test                   # Playwright 全部测试
pnpm test:e2e:smoke         # 冒烟测试
pnpm lint                   # ESLint
scripts/deploy-public-web.sh        # 部署 dist/ 到公网并校验（--verify 只校验）
```

本地人工开发与验收统一正常启动（用户要求，2026-10-19）：前端 `pnpm dev:https`，固定 `https://127.0.0.1:5173/`；后端使用当前候选代码、默认本机 `~/.octos` 账号 / 配置 / 已安装 Learning Coach，监听 `127.0.0.1:50080`。除非用户明确要求，不为人工验收另建临时账号、临时数据目录、替代端口或仅支持部分功能的预览环境。完整启动步骤见 `docs/DEVELOPMENT_HANDOFF.md`。

## 核心约定（违反等于返工）

1. **速度是硬门槛**：任何合入不得回退首个可播放片段的生成速度（p50 对照交错基线，零新增模型往返）。
2. **OLL 承载正确性**：AI 负责理解学生意图，数学正确性由程序保证；课程改动优先落在 OLL 语义而非前端补丁。
3. **BYOK**：课程模型、ASR、TTS 与可选 Jev 全部由用户自带凭据承担费用，配置与本人 Key 统一由 Octos 管理。课程仍由服务端生成；ASR / TTS 优先由本人设备直连供应商，网页跨域受限时允许经 VPS 转发；Jev 在网页和 APK 上都经 VPS 转发（电视直连可能被供应商按地区拒绝，HTTP 451）；始终使用本人 Key。共享平台凭据禁止下发。ASR / TTS / Jev Key 保存到本人既有 profile；APK 只加密保留本机录入的 ASR / TTS 副本，不从服务器下载 Key，原生层直接调用语音供应商；网页，以及 APK 的 Jev，由本仓库产品服务使用账号保存的本人 Key 转发。Key 不进入 Git、构建变量、课程、日志或遥测。
4. **文档**：所有 markdown 放 `docs/`（`.gitignore` 全局忽略 `*.md`，仅放行 `docs/**/*.md`、根 `README.md` 和本文件）。改文档结构时同步更新 `docs/README.md` 索引。
5. **部署**：前端只走 `scripts/deploy-public-web.sh`（rsync 镜像 + 公网资源校验），不要手动 scp 单个文件——曾因半部署导致入口 JS 404。
6. 服务器运行配置只放服务器 `/etc/octos-learn/*.env`（0600）；本人凭据经 Octos 既有 profile 存储管理，不借用进程环境作为缺配置回退。仓库只有示例，不含实际凭据。
7. **PR 语言**：所有 PR 的标题和描述统一使用英文。
8. **持续记录与交接**：推进个性化老师与学习记忆时，持续维护全阶段 TODO、阶段 TODO、`docs/personalized-teachers-phase2/WORK_LOG.md` 和 `HANDOFF.md`。每次重要变更、发现问题、结束一轮或交接前更新实际进展、提交、验证、授权/费用边界和下一步，随时保持可接手；失败与停止记录保留。实现、测试、独立审查、真实质量、合并、发布分别写清楚。

## 深入阅读

- `docs/README.md` — 全部文档索引（部署手册、开发交接、专题计划、路线图）
- `docs/DEVELOPMENT_HANDOFF.md` — 本地开发与仓库协作的权威约定
- `docs/PUBLIC_DEPLOYMENT_RUNBOOK.md` — 公网部署/升级/回滚
- `docs/ROADMAP_DEV.md` — 当前里程碑与 backlog
- `docs/PERSONALIZED_TEACHERS_TODO.md` — 个性化老师与学习记忆的全阶段进展；推进该专题时持续更新总清单与对应阶段明细，不只维护当前阶段
