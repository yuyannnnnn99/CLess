# CLess 技术架构

本文档维护 CLess 的现行模块边界、数据模型、公共契约与关键技术决策。

---

## 1. 总体路线与分层

CLess 采用「**零框架纯 JS 核心层** + **`uni-app` Vue 3 跨端界面层** + **Cloudflare Pages 静态分发与边缘 Worker 层**」三层解耦架构：

- **核心纯逻辑层（`app/src/core/`）**：不依赖任何 `uni`、`plus` 或 DOM API，可直接在 Node.js 运行秒级单测（`npm run test`），同时被 Android App 与 H5 PWA 共用。
- **状态与平台适配层（`app/src/composables/`）**：封装响应式本地分键存储、Android SAF 原生文件选择（`native-picker.js`）、跨端 AI 请求（App 端直连 / PWA 端按需走同域 `/api/chat` 透传）及系统主题同步。
- **界面交互层（`app/src/pages/` 与 `app/src/components/`）**：主周视图 `index.vue` 常驻保活，导入、设置与课程编辑均以全屏滑入组件承载并由 `onBackPress` 分层接管返回键；全站统一采用自绘主题 `picker-view` 底部滚轮，零系统原生 `<picker>`。
- **分发与边缘层（`website/` + `scripts/build-site.mjs`）**：托管于 Cloudflare Pages，提供 `/` 官网入口、`/app/` 离线 PWA、`/dl/*` GitHub Release 同域缓存加速下载与 `/api/chat` 安全受限透传。

---

## 2. 模块职责

### 核心层（`app/src/core/`）

| 模块 | 职责 |
|---|---|
| `constants.js` | 节次/周数上限（6–16 节，1–30 周）、存储结构版本号 `STORAGE_SCHEMA_VERSION`、12 套主题（6 浅 + 6 深）元数据与全局唯一常量 |
| `time.js` | UTC 日历周次双向换算、周次位图编解码、中文周次区间解析、三段作息与可配大课间生成、动态大节小节映射 `getBigSectionRanges`、顺序校验与中文口语时间/节次换算 |
| `engine.js` | 基准层 + 调整覆盖层周求值 `resolveWeek`、结构化 `ENGINE_ERROR_CODES`、同格冲突并排分栏 `layoutDayColumns`、12 色自动避重、导入合并与备份校验 |
| `storage-migration.js` | 本地分键存储版本化幂等迁移管线 `migrateStorageSnapshot`（与备份 `schemaVersion` 统一口径，保障跨版本无损升级） |
| `ai-context.js` | AI 调课/全局改作息/轻查课/事项系统提示词、确定性双周事实 + 全学期课程周次总览 + 当前作息与大节映射上下文构建，以及严格 JSON 对象提取 |
| `ai-instruction.js` | 自然语言 JSON 指令按动作拆分的纯函数落库转换（跨周拆对、多周/全学期周次护栏、生效课表二次定位、口语撤销、轻量事项与独立走 `settings` 通道的全局作息提案 `buildScheduleTimeProposal`） |
| `ai-orchestrator.js` | 纯逻辑多轮对话编排引擎（真多轮追问历史、跨周精确冲突预演、作息跨段预警、唯一确认视图模型 `buildConfirmViewModel` 与异步闭环 `runAiTurn`） |
| `ai-client.js` | 零框架 AI HTTP 路由与容错传输（App 直连、PWA 同域 `/api/chat` 代理回退、`response_format` 自动降级重试） |
| `release-meta.js` | 纯逻辑语义版本比对、体积格式化、发布元数据解析与更新日志事实源 |
| `schedule.js` | 核心层完整聚合出口（同时被根目录 `src/model.mjs` 重导出供 Node 单测使用） |
| `importer/decoders.js`、`decoders/` & `inflate.js` | 零依赖模块化容器解码器（按格式拆为 `common` / `ole2` / `xlsx` / `html` / `xml-csv` 五个子模块，统一输出标准二维网格与纯图片表标记） |
| `importer/plugins/` & `registry.js` | 插件化教务表格提取注册表（内置二维周网格 `weekly-grid.js` 与清单明细表 `list-table.js`），输出课程、未识别单元格 `unparsedCells` 与局部 AI 补洞文本 |
| `xls-parser.js` | 导入层统一聚合出口 |

### 状态与适配层（`app/src/composables/`）

- `timetable.js`：Vue 3 单例 store，持久化至 `kb_schema_version`、`kb_settings`、`kb_bases`、`kb_adjustments`（启动期自动走幂等迁移）。
- `native-theme.js`：从 store 剥离的系统深浅色监听、Android `Window`/`DecorView`/状态栏染色与 PWA `<meta name="theme-color">` / 启动底色缓存桥接。
- `useSplash.js`、`useAiDock.js`、`useAiDialog.js`：首页专属状态机拆分（开屏时序与 PWA 更新提示、底部液态胶囊/键盘跟拍与锁高、AI 多轮对话/确认抽屉与撤销条）。
- `ai.js`：AI 编排薄适配层，胶合本地 store 配置、`core/ai-client.js` 与 `core/ai-orchestrator.js`。
- `importer.js`：怪表纯文本全表 AI 整理与 `unparsedCells` 局部 AI 补洞。
- `updater.js`：跨端更新检查与下载安装薄封装（复用 `core/release-meta.js` 纯逻辑）。
- `native-picker.js` & `download-reader.js`：Android 10+ 分区存储兼容方案，全程走 SAF `content://` + `android.os.FileUtils.copy` 拷入 `_doc/` 沙盒读取（`download-reader.js` 提供 `_doc/` 扫描兜底）。
- `key.empty.js`：开源与正式发包空密钥兜底（由 `app/vite.config.js` 在 `CLESS_RELEASE=1` 或缺失本地调试文件时自动静态映射）。

### 界面交互层（`app/src/pages/` 与 `app/src/components/`）

- `App.vue`：持有 12 套主题令牌、12 色课卡变量及全站共享布局/按钮/顶栏原语（`.btn`、`.sub-topbar` 等唯一定义源），由 `scripts/check-css.mjs` 机械封死跨组件全局 CSS 撞名。
- `pages/index/index.vue`：主周视图常驻壳，负责周课表网格动态分段布局、周次浮层、桌面端半透明切周箭头、课程详情与 AI 确认底抽屉、子页路由与 `onBackPress` 分层返回调度。
- `components/ImportView.vue`、`CourseEditorView.vue` 与 `SettingsView.vue`（及 `components/settings/` 下主题、AI 配置、课程与调课、关于 CLess 四个子面板）：以全屏滑入组件承载次级界面，内置统一自绘主题 `picker-view` 滚轮。

---

## 3. 核心数据契约

- **`SemesterSettings`**：含 `startDate`（第 1 周周一）、`totalWeeks`（1–30）、`sectionsCount`（6–16，默认 11）、`sections`、`timeRule`（含 `morningCount`、`afternoonCount`、三段开课时间、课长/课间及可配大课间位置 `longBreakAfter`）、`showSaturday`、`showSunday`、`showNonCurrentWeek`、`themeMode`（`system | light | dark`）、`lightTheme`（6 套浅色 ID）、`darkTheme`（6 套深色 ID）与 `aiConfig`。
- **`BaseSession`**：排课基本单元，含 `id`、`course`、`teacher`、`location`、`note`、`weekday`（1–7）、`startSection`、`endSection`、`weeks`（长度等于 `totalWeeks` 的 0/1 位图）、`source`（`import | manual`）、`kind`（`course | event`）与 `colorIndex`（0–11）。
- **`Adjustment`**：覆盖层条目，含 `id`、`type`（`reschedule | cancel | swap | add`）、`status`（`active | reverted`）、`anchorWeek`、`scope`（`this_week_only | from_now_on | specific_weeks`）、`target`、`swapWith` 与 `change`。历史 `reverted` 条目按上限自动修剪且绝不裁剪 `active` 记录。
- **`resolveWeek(bases, adjustments, settings, week)`**：纯函数输出 `{ sessions, nonCurrentSessions, conflicts }`。

---

## 4. 关键工程决策

| 决策 | 原因 | 落地方式 |
|---|---|---|
| 基准层 + 调整覆盖层 + 周次位图 | 支撑单双周、跳周、跨周调课与单条无损撤销，不篡改教务原课表 | `engine.js` 纯函数求值，导入重导保留手工课与有效调整 |
| 通用表格机械解析 + 局部 AI 补洞 | 规避按校维护数百条教务抓包脚本的黑洞，同时省 Token 降出错率 | `decoders.js` + 插件化 `registry.js`，仅把未能自动识别的少数格子按需交 AI |
| 12 套独立主题 + OKLCH 等明度色板 | 解决传统课表深浅色换底不换色、对比度参差不齐的问题 | `App.vue` 集中声明 12 套主题变量与磨砂柔釉卡变量，`constants.js` 为唯一事实源 |
| 构建期静态密钥回退（`CLESS_RELEASE=1`） | App 端禁用动态 `import()`，同时必须确保公开仓库与正式发包绝对零密钥 | `app/vite.config.js` 静态映射至 `key.empty.js`，`build-site.mjs` 产物全量扫描 `sk-*` |
| 安卓 `.apk` + 苹果 PWA 双端分发 | 零成本覆盖双端，免苹果开发者年费与国内应用商店早期备案门槛 | Cloudflare Pages 托管 `/app/` PWA 与 `/dl/*` 同域下载代理，`/api/chat` 严格限源与防 SSRF |
