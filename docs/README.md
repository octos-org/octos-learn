# Octos Learn 文档索引

- [课程和笔迹 IndexedDB 存储](course-runtime-quality/indexeddb-storage-2026-09-28/REPORT.md)：旧开发缓存清理范围、保存失败重试和验证结果。

## 当前使用

- [Instrument plan](INSTRUMENT_PLAN.md): the current direction for interactive components (owner, 2026-11-30). Two lanes, instruments and need-cards; instruments first, across all subjects; why the direction changed; the work in order (the figure instrument, data charts in the shared plugin, function plot and number line extensions, then the other subjects); the rules that bind the work; what is only on the owner's machine. Written so an agent on another machine can take over. Supporting files in `instrument-plan/`: the process draft, the survey of math's missing instruments, the figure paper test and the frozen map of 449 math teaching needs. Status of the math work up to 2026-11-29: [MATH_WORK_STACK.md](MATH_WORK_STACK.md); repository map and earlier conventions: [MATH_EXPRESSIVENESS_HANDOFF.md](MATH_EXPRESSIVENESS_HANDOFF.md).

- [学生档案](LEARNER_PROFILE.md)：账号级的年级、课程体系与题目风格；字段、接口、离线同步，以及怎样进入课程背景。

- [试卷](WORKSHEETS.md)：白板左侧的小测；题库与核对方式、整屏分页与书写区域、得分、答案何时离开服务器、手写识别与批改、入口和开关。

- [白板响指整理彩蛋](SNAP_NEAT_EASTER_EGG.md)：隔空书写后框选公式，手型＋响指触发原地机器排版替换；0.079 声音门槛、一次撤销恢复、保存与验证边界。

- [响指手型试验](GESTURE_SNAP_TRIAL.md)：本机 `/gesture-lab`，摄像头骨架、中指/食指捏合对照，以及可选的短促声音配对；无需 ASR。

- [隔空书写接入白板](HANDWRITING_BOARD_INTEGRATION_PLAN.md)：从最新 main 独立开发的 `/board` 试用入口、摄像头用途隔离、验证结果与待真人验收项；[手势实验页](HANDWRITING_CAMERA_LAB.md)保留动作说明与调参背景。

- [中英文本地化实施与验收](I18N_IMPLEMENTATION.md)：语言切换、实时课程与旁白语言、三仓库提交、回归结果、真实中英文课程与语音播放验证。
- [中英文课程验收结果](i18n/language-acceptance-results.json)：两门真实课程、4 次模型 / 2 次语音、费用预留、失败记录及待人工试听项。

- [2026-10-20 BYOK 公网部署与电视安装](BYOK_PUBLIC_DEPLOYMENT_2026_10_20.md)：Octos 2.0.3 升级、本人凭据产品服务、网页资源校验、Android 13 Keystore 测试与待完成的电视 E2E。

- [统一语音路由与云端降级](UNIFIED_VOICE_FALLBACK.md)：本地、网页与 APK 私有优先，ASR/TTS 故障回退及配置与验证说明；[2026-10-18 公网部署验收](public-voice-deployment-2026-10-18.json)。

- [Android 滑块优化最终验证](course-runtime-quality/webview-slider-performance-2026-10-10/REPORT.md)：完整 Runtime pin、几何扫描优化、电视最终结果、持续存档与布局恢复验证。

- [v0.1.5 发布记录](RELEASE_V0_1_5.md)：选区通用按钮立即可用，后台识别补充专用操作，附验证范围与交付约定。
- [v0.1.4 发布记录](RELEASE_V0_1_4.md)：框选内容的语音提问不再被文字预判提前要求澄清，附验证范围与交付约定。
- [v0.1.3 release record](RELEASE_V0_1_3.md): Android slider improvements, progress restoration, version display, and geometry generation update.
- [v0.1.2 发布记录](RELEASE_V0_1_2.md)：辅助卡片原稿避让修复和完整九课 APK。

- [v0.1.1 发布记录](RELEASE_V0_1_1.md)：Android 性能与笔迹修复汇总、确切依赖和发布验证范围。

- [课程画面复用与附件归属修复](course-runtime-quality/course-visual-layout-fixes-2026-10-04/REPORT.md)：从 main 分支修复跨组件重复和跨行附件重复占位，包含依赖顺序、回归、电视验证及生产部署验收。

- [皓丽会议大屏“全部应用”入口](ANDROID_APP_DRAWER.md)：原生侧边栏自定义槽、独立 APK 构建安装、升级重绑、实机重启验收与回滚。
- [笔迹与课程布局解耦](course-runtime-quality/android-ink-layout-independence-2026-10-03/REPORT.md)：移除笔迹固定/避障，保留播放隐藏并自动回浏览模式，以及浏览器和电视验证。
- [Android 三维旋转优化](course-runtime-quality/android-orbit-performance-2026-10-03/REPORT.md)：按帧合并拖拽/滚轮、保留 SVG 图元、交线和投影缓存，以及电视对照与 Canvas/WebGL 路线评估。
- [Android 滑块实时更新优化](course-runtime-quality/android-slider-performance-2026-10-03/REPORT.md)：共用布局复用、二维曲线增量更新、三维分层和网格复用，以及电视对照数据。

- [Android 触屏拖拽起步诊断](course-runtime-quality/android-drag-start-2026-10-03/REPORT.md)：重复板书重排、合成层冷启动与暂停期间的预热修复。
- [Android 导航缓存第二阶段](course-runtime-quality/android-performance-2026-10-03-phase2/REPORT.md)：正常预制课布局基线、导航覆盖图对齐及父卡片更新的缓存失效修复。
- [Android 白板性能优化](course-runtime-quality/android-performance-2026-10-02/REPORT.md)：电视缓存开关对照、图形预览缓存、原生控件避让修复与 APK 交付记录；[预制课历史恢复布局修复](course-runtime-quality/android-performance-2026-10-02/HISTORY-LAYOUT.md)。

- [Android 原生笔迹与课程坐标收尾](course-runtime-quality/android-native-ink-2026-10-02/REPORT.md)：电视验收、原生移交与坐标修复、正式运行时依赖和回归门槛。

- [E2E 修复收尾](course-runtime-quality/e2e-closeout-2026-09-30/REPORT.md)：四仓合并、最终课程包、APK快照与分阶段上线。

- [Android 课程目录与真机更新](course-runtime-quality/android-catalog-2026-09-28/REPORT.md)：最新主线 APK、三集九课内嵌快照与 960×540 真机布局验证。
- [09-28 首轮 E2E 复测历史记录](course-runtime-quality/e2e-retest-2026-09-28/REPORT.md)：首轮四仓分支、课程版本与验证；后续版本以收尾记录为准。

- [九门课程内容与发布收尾](course-runtime-quality/nine-course-content-closeout-2026-09-27/REPORT.md)：Claude 修复整合、八段旁白重录、九门公网包校验及 27 张真实截图。
- [白板布局与镜头收尾](course-runtime-quality/whiteboard-closeout-2026-09-27/REPORT.md)：固定提交范围、15 门课真实截图、回归验证与异机协作边界。

- [本地开发交接](DEVELOPMENT_HANDOFF.md)：当前稳定基线、仓库边界、本地启动方式、与公网的差异及后续开发约束。
- [公网部署手册](PUBLIC_DEPLOYMENT_RUNBOOK.md)：构建、安装、升级、回滚和上线核验（前端部署用 `scripts/deploy-public-web.sh`）。
- [公开注册、新手设置与平台旁白语音](PUBLIC_ONBOARDING_AND_TTS.md)：当前用户入口、功能降级、共享 TTS 额度和本次上线记录。
- [发布前 E2E 清单](RELEASE_E2E_CHECKLIST.md)：文字、图片、语音、摄像头、局部辅助、回放和多用户隔离的人工验收。

- [课程集与课程卡片 UI](course-runtime-quality/course-collections-2026-09-27/README.md)：两层导航、课程集编辑配置、统一卡片操作与响应式截图。

- [会话入口与历史标题修复](course-runtime-quality/session-history-2026-09-27/README.md)：恢复侧栏、最近两行、历史标题恢复与只读数据调查。

## 产品与规划

- [产品需求文档（英文）](PRD.md) / [简体中文版](PRD.zh-CN.md)：产品目标、范围、独立需求与验收标准、用户需要追溯、发布决策及质量门槛。

- [产品纲要与未来规划](PRODUCT_OUTLINE_AND_ROADMAP.md)：产品定位、功能模块现状、未来规划汇总。
- [介绍与规划（对外）](ROADMAP_INVESTOR.md)：面向外部介绍的项目背景、现状与打算。
- [开发路线图](ROADMAP_DEV.md)：开发向排期、里程碑、backlog 与来源索引。
- [学科插件计划（英文）](SUBJECT_EXPANSION_PLAN.md)：数学与各学科统一为插件（课程保持声明式）、Jev 识别学科后按插件裁剪生成请求并设载荷上限、并入 Studio Phase B、路线图与验收指标。

## 专题计划

- [Arcade implementation plan](ARCADE_PLAN.md): math fact fluency mini-games on a separate Arcade page, in a hand-drawn notebook style, entertainment first (owner decisions 2026-11-25). Answers are handwritten on tablets and computers, typed on a number pad without touch, or chosen by body movement in front of the TV camera. Built standalone first (2026-11-26): playable on the device with no login or server, then the TV body input, handwriting, full art and sound, and finally records, achievements and star map effects. Covers the scheduler, the answer-driven game interface (Margin Run first, mascot Nib), milestones M0–M7, a TODO list and the outcomes of both review rounds. Developed in parallel with the math work.

- [圆与正多边形周长夹逼](ARCHIMEDES_POLYGON_BOUNDS.md)：割圆术（`circle_polygon_bounds` / OLL `regular_polygons`）的设计、2026-10-18 公网发布记录与浏览器回归测试。

- [学习白板的隔空手势交互设计](AIR_GESTURE_INTERACTION_DESIGN.md) 包含 Apple 手势调研、输入分派和验证门槛。

- [录课摄像头动作接入课程](LEARNER_AVATAR_CAMERA_PERFORMANCE.md)：录课时可选摄像头带动形象；表情/转头按最终配音重新对齐进课包，播放时与配音嘴型合成；隐私与校验边界。
- [耳发随头动与张嘴线条](LEARNER_AVATAR_HEAD_FOLLOW_MOUTH.md)：当前版本；耳朵滞后跟随、转头侧耳朵侧转、头发惯性，张嘴改为光滑抗锯齿下唇。
- [耳廓主动转向：四角色修正](LEARNER_AVATAR_EAR_ORIENTATION.md)：当前耳动实现；独立转向/保持/回正、小角度耳平面投影与单独发梢惯性，附近景与四角色实际动画、60 项测试和素材边界。

- [动物耳部运动：重审当前随动](LEARNER_AVATAR_ANIMAL_EAR_RESEARCH.md)：用户否定旧耳动自然度后的机构资料/论文核查；区分主动耳廓转向与被动发梢随动，列明小熊猫/浣熊身份和证据缺口；后续实现见耳廓主动转向。

- [四角色耳发随动与静止小动作](LEARNER_AVATAR_SECONDARY_MOTION.md)：历史弹簧/正弦版本，用户已否定耳动自然度；保留实现与检查记录，当前以耳廓主动转向为准。

- [四款学生虚拟形象：同页互动预览](LEARNER_AVATAR_FOUR_CHARACTERS.md)：星狐、小熊猫、白兔、女性月猫，独立绑定与同页切换，附真实绘制器输出和原星狐零差异检查。
- [给手势白板研究 agent 的 prompt](LEARNER_GESTURE_WHITEBOARD_RESEARCH_PROMPT.md)：MediaPipe Hand Landmarker、本地白板笔画映射与独立分支协作范围。

- [星狐完整耳朵、随动与眉眼表情](LEARNER_AVATAR_EARS_EXPRESSIONS.md)：当前星狐工作入口；补绘完整耳朵、耳尖/发梢随动、皱眉覆盖修复与眉眼联动、口腔采样改善，附实际程序动画和像素验证。

- [双线推进：星狐优化与神经卡通化实验](LEARNER_AVATAR_TWO_TRACK_PROGRESS.md)：最新工作入口。星狐新增视线、笑眼、眉毛/嘴角独立变化；DCT-Net 真实本地输出、ONNX 转换与 WASM 计算验证，附对照动画、数值检查和实际性能边界。

- [Cartoon 3D Style 深入可行性](LEARNER_AVATAR_CARTOON_STYLE_FEASIBILITY.md)：用户已确认视觉目标；SDK 免费与内容授权分开核查，官方发布包 12 项静态接口检查、Face Generator 网页兼容性缺口、自托管模型元数据、匿名录制/最终配音/安卓落地顺序。尚未运行新模型。

- [截图特效再研究：实时神经卡通化](LEARNER_AVATAR_NEURAL_CARTOON_RESEARCH.md)：用户否定现成角色后，按截图跨平台查找；记录 Google Lens 实际提交与结果读取限制、Snapchat 官方机器学习卡通化线索，以及自有画风、匿名与课程回放的限制。

- [现成虚拟角色初筛](LEARNER_AVATAR_CHARACTER_SHORTLIST.md)：三组真实角色图、作者动作视频来源、成本与网页分发授权状态；尚未购买或接入，供先选外观。

- [虚拟讲师路线重选：现成完整角色优先](LEARNER_AVATAR_DOUYIN_REASSESSMENT.md)：用户否定 DeepAR 外观与费用后，优先调研完整丰富表情 VRM + 开源渲染，专业 Live2D 备选；保留厂商调研和纯角色输出、最终配音回放、课程包及电视验证门槛。新候选尚未集成。

- [二维星狐嘴型与头发/耳朵边缘修正](LEARNER_AVATAR_RESPONSE_FIX.md)：扩大相机张嘴响应与可见行程，撤销头部顶部/两侧的固定约束，附同输入前后对比与既有识别动作回放；保留源图裁切和缺失侧脸限制。

- [学生讲师虚拟形象完整交接](LEARNER_AVATAR_HANDOFF.md)：当前接手入口；四角色/最新耳廓转向、交接提交范围、代码/素材/验证与复现、用户认可边界，以及 M6 目录/动态播放/v2 保存缺口。

- [耳发与嘴巴局部绑定研究](LEARNER_AVATAR_LOCAL_RIG_RESEARCH.md)：核查 PR #119 后的整图网格限制、Live2D/Spine 制作参照与分阶段方案。
- [星狐单耳与侧发 v0.1 记录](LEARNER_AVATAR_LOCAL_RIG_PROGRESS.md)：独立分支 `codex/avatar-local-rig` 的初期小样；50 项测试未覆盖实际耳根接合和相邻发尖误选，用户已否定视觉效果，最新修正见下一项。
- [局部绑定用户反馈与可见接缝修正](LEARNER_AVATAR_LOCAL_RIG_FEEDBACK.md)：v0.1 与 v0.2 均被指出耳部割裂；当前改为沿真实斜向接缝保留连接带，87 个模拟状态无原裂口，52 项相关测试通过，未获整体自然度认可。
- [星狐完整样板持续执行清单](LEARNER_AVATAR_STAR_FOX_TODO.md)：双耳、主要发束、自然动作、高清嘴部及验证的完整工作门槛；机器可读状态与完成检查防止把局部小样当成全部完成。
- [星狐完整样板当前交付](LEARNER_AVATAR_STAR_FOX_2D_SAMPLE.md)：双耳独立绑定、三组主要发束、偶发自然动作、高清口腔与独立口型；素材来源、程序检查、预览与未完成的真人/设备验收边界。
- [星狐单耳绘制姿态试验](LEARNER_AVATAR_EAR_TURN_TRIAL.md)：12 张朝向绘图；v0.1 被指出脱节后，v0.2 移除固定白毛补片并精分头发前景，保留缺陷反例及慢转/纹理一致性限制。
- [当前耳部轻微惯性随动](LEARNER_AVATAR_EAR_INERTIA.md)：按用户新要求取消主动/待机转耳，四角色仅在转头后轻微滞后、回弹、归位；原耳纹理和当前验收入口。
- [角色差异与眉嘴表情增强](LEARNER_AVATAR_EXPRESSIONS.md)：兔耳更柔软、幅度更大，四角色各自惯性；可见眉层、独立眉形及嘴唇细节，同步接入捕捉/手动/录制回放。

- [学生动态头像实施方案](LEARNER_AVATAR_ANIMATION_PLAN.md)：以 Memoji 体验为目标的星狐三维绑定、多来源捕捉、合成配音嘴型、电视适配与分阶段验收；已开始工程验证，验收状态见实施进度。
- [学生动态头像实施进度](LEARNER_AVATAR_ANIMATION_PROGRESS.md)：电脑工程原型、资源、验证结果与待办；附 [Apple 捕捉验证说明](LEARNER_AVATAR_CAPTURE_IOS.md)。
- [正式星狐模型交付规范](LEARNER_AVATAR_MODEL_SPEC.md)：可交给建模/绑定制作人员的通道、资产、自动检查和组合表情验收要求。
- [星狐三维小样 v0.1](LEARNER_AVATAR_STAR_FOX_SAMPLE.md)：本项目直接制作的可编辑模型、21 通道表情、真实 GLB 加载、定格检查与实际质量边界。
- [学生讲师二维方向](LEARNER_AVATAR_2D_DIRECTION.md)：用户否定三维小样后的新路线；二维绘本角色、图层嘴眼动画、教学表现与分阶段验收，尚未替换运行渲染器。
- [二维星狐可播放小样](LEARNER_AVATAR_2D_PREVIEW.md)：插画与独立程序五官、动作/中文配音预览、实际动图导出，以及浏览器验收限制；录课入口已指向新小样。
- [二维星狐完整互动](LEARNER_AVATAR_2D_INTERACTIVE.md)：摄像头参数、校准/录制/回放、连续滑杆与试听接入二维舞台；主入口已改为互动试验室，附聊天内直接拖动版本。
- [二维星狐正面姿态修正](LEARNER_AVATAR_UPRIGHT_POSE.md)：当前 `painted-v0.2` 完整正面立绘、眼口眉重新绑定；说明 MediaPipe → 参数 → Canvas 变形的实际实现，用户已取消继续浏览器验收。
- [原画风二维星狐互动版本](LEARNER_AVATAR_PAINTED_INTERACTIVE.md)：上一版整合记录；连续双眼、开合/圆唇/微笑、抬眉、有限头部变形接入原有控制和录制回放，附实际浏览器截图、动画、像素检查与未验证边界。
- [真实模型输入验证与眨眼修正](LEARNER_AVATAR_REAL_INPUT_VALIDATION.md)：五段本地公开视频的 966 次实际模型推理、真实参数驱动动画、快速眨眼修复、失跟恢复与回放检查；明确原生 Python 与网页 Worker 的差别及浏览器工具阻塞。
- [单张星狐 LivePortrait 实测](LEARNER_AVATAR_SINGLE_IMAGE_VALIDATION.md)：真实运行人像版/动物版与官方动作对照，附离线短片、逐帧报告和复现脚本；当前画面质量与本机速度未通过，不接入产品。
- [同原画面部素材与绑定验证](LEARNER_AVATAR_FACE_RIG_VALIDATION.md)：保留原画细节的分层实测；已修正中性跳变并验证双眼独立控制，附真实浏览器截图、慢速动画、可操作页与摄像头验收边界。
- [单图与直播式二维面部动画调研](LEARNER_AVATAR_SINGLE_IMAGE_RESEARCH.md)：最新范围收敛为面部，核查 VTube Studio/Live2D、单图生成式与自动分层绑定；说明真实可用性、许可和未实测边界。
- [正面二维角色与身体跟随](LEARNER_AVATAR_BODY_CAPTURE.md)：上一轮实现记录，用户已否定画面质量、手臂暂缓；保留原画细腻画风、重新制作头正的独立部件，加入双臂/手腕/三类手势捕捉与排练，身体动作录制回放，附验证与实际设备限制。
- [原始插画表情驱动](LEARNER_AVATAR_ORIGINAL_ART.md)：历史阶段；按用户原图保留毛发、琥珀眼与服装细节；局部绘画素材与纹理形变驱动表情，自然状态实际像素与源图一致。
- [正式星狐制作路线调研](LEARNER_AVATAR_PRODUCTION_RESEARCH.md)：人工制作、AI 辅助与现成资产比较；狐头小样、费用假设、分阶段验收和可直接使用的询价需求。
- [配音与嘴型排练](LEARNER_AVATAR_AUDIO_SYNC.md)：本机音频预览、可选 v2 嘴型课包、完整白板同步播放器，以及高质量发音与正式角色待办。

- [个性化老师与学习记忆实施方案](PERSONALIZED_TEACHERS_AND_MEMORY_PLAN.md)：包含老师基础设定、情境范例、课堂反应和性格验证；记忆统一由 Octos 处理，并规划学习进展、知识地图、趣味成就及老师间共享等待定事项；附[独立审查核对与修订记录](PERSONALIZED_TEACHERS_REVIEW_FOLLOWUP.md)。

- [第二阶段实施计划：学习历史与进展](PERSONALIZED_TEACHERS_PHASE2_PLAN.md)：提出产品服务端 SQLite、设备离线记录和 Octos 记忆的职责建议，明确计数口径、知识点关联、问答交付、分批提交与验收；已授权开始实施，实际进展见[第二阶段实施记录](personalized-teachers-phase2/IMPLEMENTATION.md)；知识点启用前请看[课程对应表审核材料](personalized-teachers-phase2/TOPIC_MAPPING_REVIEW.md)；附[独立审查处理记录](PERSONALIZED_TEACHERS_PHASE2_REVIEW_FOLLOWUP.md)，记录采纳项、不同判断及已核对的代码依据。

- [个性化老师：调整后的推进顺序](PERSONALIZED_TEACHERS_DIRECTION.md)：2026-10-22 用户认可的新顺序——第二阶段收口合并、第三四阶段最小纵向切片、第五阶段前补精度；列出待决定事项与切片技术落点，不删除原目标。

- [老师与记忆最小切片：实施进展](personalized-teachers-slice/PROGRESS.md)：两位预设老师、老师设定与学生背景进入课程生成、兼容旧技能安装、验证与已知限制。

- [学院大厅与成就系统计划](ACADEMY_HALL_AND_ACHIEVEMENTS_PLAN.md)：主页改为学院大厅，星图、成就殿、我的老师独立成页；74 个成就、称号、限时成就和获得动画的分步计划与清单。
- [学生当老师模式计划](LEARNER_TEACHING_MODE_PLAN.md)：孩子录课、用虚拟形象和合成声音发布的方案（面向美国 K–12）；分阶段、录制流程、互动组件、与 OLL 的对应和待决事项。样例与发现见 OLL 仓库 `docs/LEARNER-TAUGHT-V1-FINDINGS.md`。
- [学生当老师模式实施计划](LEARNER_TEACHING_MODE_IMPLEMENTATION_PLAN.md)：从测试修复、OLL 合同扩展、录课工作室、编译器、小章鱼与检查、声音与隐私、我的课程，到账号同意、班级分享和公开社区的里程碑、验收标准与待决事项。
- [学生当老师模式交接](LEARNER_TEACHING_MODE_HANDOFF.md)：当前进展、仓库/分支/PR 与合并顺序、已决事项、代码地图、本地运行与实测脚本、已知问题和剩余工作；接手时先读这一篇。
- [学生讲课表现力计划](LEARNER_EXPRESSIVENESS_PLAN.md)：先让录课工作室用上 OLL 已有的全部能力（文字、表格、图示、完整几何/函数/3D、分组、形象表情、各类练习），再按优先级扩展 OLL（数轴、分数模型、数据图表、选择/排序/匹配/标注练习、图片库等）；现状清单、阶段、验收和待决事项。
- [Math expressiveness plan (K–12)](MATH_EXPRESSIVENESS_PLAN.md) (2026-11-12): superseded in part by the instrument plan (2026-11-30), which ends its math-only scope; its question set and written pass bar still stand. A frozen K–12 question set, four measures (coverage, chosen and correct, never misleads, speed and size), a definition of done per component (now the need-card lane), candidate extensions and new components, and the payload budget.
- [录课演示：做一个纸盒要多少纸板？](RECORDING_GUIDE_BOX_SURFACE_AREA.md) 包含长方体展开、逐面标注、表面积讲解与无盖纸盒练习的逐步录制流程。
- [美国英语语音：Azure AI Speech](EN_US_SPEECH_AZURE.md)：P6 提案实现；为什么选 Azure、ASR / TTS 接入方式、设置页供应商切换、美式英语与儿童音色目录、电视暂不支持等限制。
- [三位老师定稿与素材更新](TEACHER_ART_REFRESH.md)：2026-10-30 三张用户定稿、人物卡/胸像/横版素材、程序接入及创建 PR 前的本地验收。
- [三位老师 Q 版表情素材](TEACHER_CHIBI_PACK.md)：每位八张、共 24 张透明表情；独立素材、提示词与清单，尚未接入产品界面。
- [学习记录放在哪里](LEARNING_RECORDS_PLACEMENT.md)：学习记录支撑星图和成就；“继续学习”和周报进大厅，学习经过在 `/records` 并从星辰直达，删除重复的学习地图标签。
- [精品课与知识点的对应](COURSE_PACK_TOPIC_MAPPINGS.md)：9 节已发布精品课中 3 节对应到星图知识点（模型判断，用户 2026-10-26 决定），6 节因目录缺少高中知识点暂不对应。
- [数学知识点中文名的审定](TOPIC_NAMES_ZH_REVIEW.md)：567 个中文名由模型审阅（用户 2026-10-26 决定），改了 65 条及原因。
- [隔离环境首段画面速度对照](personalized-teachers-phase2/ISOLATED_SPEED_RESULT.md)：方案 B（测试 Key、不含语音），5 对样本，未发现回退。
- [个性化老师全阶段 TODO](PERSONALIZED_TEACHERS_TODO.md)：覆盖底座、学习历史、老师性格、记忆成长、地图成就、主动建议与报告试卷六个阶段及持续改进；维护整体进展、当前下一步和后续决定。

- [个性化老师接手说明](personalized-teachers-phase2/HANDOFF.md)：当前提交、已验证与未验证范围、授权边界和接手顺序；与[持续工作日志](personalized-teachers-phase2/WORK_LOG.md)、[交接证据](personalized-teachers-phase2/HANDOFF_EVIDENCE.json)一起持续维护。

- [第二阶段代码验收对照](personalized-teachers-phase2/CODE_ACCEPTANCE.md)：已实现主链路、失败事实及整课汇总，练习归属待独立审查和真实质量；代码审查与发布、设备验收分开。
- [第二阶段 TODO](personalized-teachers-phase2/TODO.md)：持续维护已完成、当前推进、待办与阻塞原因，区分代码、内容审核、设备验收和发布。

- [实时内容知识点归属实施进展](personalized-teachers-phase2/GENERATED_TOPIC_PROGRESS.md)：完整课程材料、固定知识目录、Octos 空闲分析、可追溯结果与精确版本计数已实现；附免费整链路证据，列明真实质量、默认关闭和待验收边界。

- [知识点准确性验收执行单](personalized-teachers-phase2/TOPIC_ACCURACY_EXECUTION.md)：固定 9 份问题/课程材料、18 次模型请求与 20 美元上限；获准后首份失败，已停止，不续用旧授权。
- [知识点准确性首轮真实结果](personalized-teachers-phase2/TOPIC_ACCURACY_RESULT.md)：2 次请求后拒收，具体原因未知；原路由恢复，已免费修复原文留存，判断质量仍未通过。
- [分析要求漏发修复与单项验证](personalized-teachers-phase2/TOPIC_DIAGNOSIS_EXECUTION.md)：规则漏发及重启连接已修复；获准单项 3 请求后停止。
- [单项真实结果与后续范围](personalized-teachers-phase2/TOPIC_DIAGNOSIS_RESULT.md)：三次查询、无最终回答，已恢复配置；同题 9 请求/9.90 美元范围随后获准并完成，见下一项。
- [同题完整验证结果](personalized-teachers-phase2/TOPIC_COMPLETION_RESULT.md)：另获授权后实际 3 次请求完成，程序与独立 agent 内容复核通过；只覆盖这一题，原路由和配置已恢复。
- [最后七份实际结果](personalized-teachers-phase2/TOPIC_FINAL_SEVEN_RESULT.md)：13 次请求全部完成，经程序及独立 agent 内容复核；九份固定材料覆盖完成，持续分析仍关闭。
- [最后七份受限执行单](personalized-teachers-phase2/TOPIC_FINAL_SEVEN_EXECUTION.md)：排除两道已核对题，最多再用 13 次/14.30 美元，仍在原总预算内；获准后已完成，原策略关闭重执行。
- [新 Android 候选准备](personalized-teachers-phase2/ANDROID_CANDIDATE_PREPARATION.json)：含 JSON 代码框修复，APK 构建和完整性检查通过，未安装或做设备验收。
- [剩余八份实际结果](personalized-teachers-phase2/TOPIC_REMAINING_RESULT.md)：五次真实请求后停止；代码框修复与离线复验，原试验不改判成功。
- [剩余八份质量验收执行单](personalized-teachers-phase2/TOPIC_REMAINING_EXECUTION.md)：排除已通过题，共享 18 请求/20 美元；已获准执行，首项因输出格式停止；免费修复及原回答复验通过，其余七项未运行。

- [第二阶段收尾审查材料](personalized-teachers-phase2/REVIEW_READINESS.md)：固定代码范围、真实 Octos 与电视验收、服务器只读核查、缺项及英文 PR 草稿；[合并前性能验收](personalized-teachers-phase2/PERFORMANCE_ACCEPTANCE_PLAN.md)包含已执行的 30 对免费首段播放对照、反向检查、原始样本及待授权的真实调用。

- [第二阶段真实计时执行器准备](personalized-teachers-phase2/LIVE_PERFORMANCE_PREPARATION.md)：首段画面与匹配旁白计时、持久费用限制和免费故障检查；[alan0x 真实对照执行单](personalized-teachers-phase2/LIVE_PERFORMANCE_EXECUTION.md)固定所选模型/音色、次数、费用依据、停止及恢复步骤，含独立补测记录；没有新增付费调用。

- [第二阶段免费性能覆盖复核](personalized-teachers-phase2/PERFORMANCE_EVIDENCE_REVIEW.md)：两处维护/生成等待遗漏的复现与修正、f28cda2 新 40 对免费测量及验证依据；两组 p50 差异原因未定，未宣称速度通过，旧 APK 与旧构建不代替新候选。

- [第二阶段实现审查处理](personalized-teachers-phase2/REVIEW_FOLLOWUP.md)：未登录删除保留、复习位置与开始事件去重、Octos PR #2854 CI 修正、性能对照补测及逐项判断；附实际验证边界。

- [个性化老师第一阶段核验与接入设计](personalized-teachers-phase1/REPORT.md)：最新 main 基线、本机接口与无模型测试、事实存储比较、Octos 最小扩展草案和《斜率与截距》的知识点映射候选；后续[职责与必要性复核](personalized-teachers-phase1/OCTOS_GAP_REASSESSMENT.md)收窄了原扩展建议。

- [Octos 应用记忆接入](personalized-teachers-phase1/APP_MEMORY_ACCESS.md)：实际链路测试、正文和更新记录的限制，以及复用现有记住、纠正、遗忘和资料挑选能力的最小应用接口草案；旧任务写回按复杂度处理，不作为本轮必做条件。

- [第一阶段独立审查收尾](personalized-teachers-phase1/REVIEW_CLOSEOUT.md)：审查意见的处理、旧建议撤回、测试边界及后续接口实现事项；记录实施前的审查结论，后续接口实现另有审计入口。

- [Octos 记忆接口实施与审计入口](personalized-teachers-phase1/IMPLEMENTATION.md)：两个通用接口的实现提交、验证结果、源文件及限制；上游 PR #2848 已审批并合入 main，附合并前后的提交对应。

- [复用现有 Octos 的 BYOK 修订方案](BYOK_WITH_EXISTING_OCTOS_PLAN.md)：关闭 Octos PR #2839；复用现有 profile / Key 存储与认证，APK 本机录入后加密保存并直连，网页转发放回 octos-learn，不导出已存 Key，包含迁移与验收边界。

- [全面 BYOK 候选实现与验收记录](FULL_BYOK_IMPLEMENTATION_STATUS.md)：当前分支、已实现的管理 / 直连 / 网页 BYOK 转发边界、自动验证与尚未完成的真实供应商 / 电视 / 上线验收。

- [全面 BYOK 与首次使用体验实施方案](FULL_BYOK_IMPLEMENTATION_PLAN.md)：Octos 统一管理课程模型、ASR、TTS 与可选 Jev 本人凭据；电视 ASR、TTS、Jev 直连与网页受限时 VPS 转发，首期语音仅火山新版 API Key，包含 onboarding、缺配置恢复、分阶段改造及平台代付退出。

- 课程模型路由：[Claude 设计依据](PROFILE_MODEL_LESSON_GENERATION_PLAN_CLAUDE.md) / [执行指令](PROFILE_MODEL_LESSON_GENERATION_EXECUTION.md) / [实施报告](PROFILE_MODEL_LESSON_GENERATION_REPORT.md) / [复核跟进](PROFILE_MODEL_LESSON_GENERATION_REVIEW_FOLLOWUP.md)。

- [课程生成跟随设置主模型](PROFILE_MODEL_LESSON_GENERATION_PLAN.md)：基于最新 Octos 的技能模型路由、凭据传递与配置生效状态修改方案；Ark 仅用于 TTS。
- [中小学数学课程包制作与验收](course-pack-platform/K12_MATH_PIPELINE.md) 涵盖离线演练、三位老师的分轨录音、校验和浏览器验收。
- [课程包平台架构与执行计划](course-pack-platform/ARCHITECTURE_AND_EXECUTION_PLAN.md)：CoursePack 分发平台的交付顺序与待决策项。
- [白板辅助执行计划](WHITEBOARD_ASSISTANCE_EXECUTION_PLAN.md) / [实施状态](WHITEBOARD_ASSISTANCE_IMPLEMENTATION_STATUS.md) / [空间融合](WHITEBOARD_ASSISTANCE_SPATIAL_INTEGRATION.md) / [兼容性](WHITEBOARD_ASSISTANCE_COMPATIBILITY.md)：AI 手写板书（board_writing）专题。
- [白板交互执行计划](WHITEBOARD_INTERACTION_EXECUTION_PLAN.md)：多指针手势、捏合、平移、误触抑制等 P1–P7。
- [数学质量改进计划](MATH_QUALITY_IMPROVEMENT_PLAN.md) / [实施状态](MATH_QUALITY_IMPLEMENTATION_STATUS.md)：数学生成质量专题。

## 历史设计记录

- [公网 BYOK 与本地 ASR 执行计划](PUBLIC_BYOK_PRIVATE_ASR_EXECUTION_PLAN.md)：记录公网架构的形成过程；其中早期邀请制等选择已经被后续实现替代。
- [独立产品抽取计划](STANDALONE_EXTRACTION_PLAN.md)：记录从 `octos-web` 抽取独立产品的过程；0–5 阶段已经完成。

实际部署行为以“当前使用”中的文档和 `main` 分支为准。历史设计记录用于解释决策过程，不作为现行配置手册。
