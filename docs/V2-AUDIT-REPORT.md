# Excalidraw Math Workspace V2.0 — Phase 0 现状审计报告

- **审计基准 Commit**: `502d3b0` (`master`)
- **审计环境**: Node.js `v22.22.2`, Orca CLI `1.4.310`
- **构建产物入口**:
  - 无限画布：`build.cjs` -> `studio/preview/` 与 `--deploy` (`../usr/share/nginx/html/`)
  - 独立 A4 笔记本：`a4/build.cjs` -> `a4/dist/`
  - 双端入口均复用 `studio/`、`sdk/`、`orca/`、`normalize.cjs`、`a4/formula.js`

---

## 一、现有模块与依赖基线（避免重复开发）

### 1.1 数学公式与计算底座
- **已安装依赖**（`package.json`）：
  - `mathlive` `^0.111.4`：随包自带完整本地 `.woff2` 字体（`node_modules/mathlive/fonts/KaTeX_*.woff2`，共 20 个字体文件）与静态样式（`mathlive-static.css`、`mathlive-fonts.css`）。
  - `mathjax-full` `3.2.2`：`a4/formula.js` 已实现纯矢量 SVG 渲染（`fontCache: "none"`），无 `<foreignObject>`，放大与导出 PDF/图片清晰。
  - `katex` `^0.16.47`：`src/ui/EquationPanel.tsx` 与 `a4/FormulaModal.jsx` 用于实时公式预览；`src/plugins/equation/renderer.ts` 当前使用 MathML `<foreignObject>`，V2.0 中将优先收敛到纯矢量 SVG 并保持兼容。
  - `normalize.cjs`：AST 级别中国中小学教材排版规范化器（`\dfrac`、带分数、负号处理、三角/对数正体、单位 `\text{...}`、`aligned` 多行等号对齐）。
- **现有公式编辑器入口**：
  - 无限画布：`src/ui/EquationPanel.tsx`（含 4 组快捷键栏、结构化 `◻` 槽位输入框、表达式库；尚无完整 MathLive 视听切换、多行推导行管理器、10 类数学虚拟键盘与离线字体打包）。
  - 独立 A4：`a4/FormulaModal.jsx`（已懒加载 `mathlive` `MathfieldElement`，设 `fontsDirectory = null`，V2.0 需补齐本地 `/mathlive-fonts` 离线分发、10 类虚拟键盘、多行推导、收藏 CRUD 及 `.excalidraw` 全景兼容导出）。
- **辅助微服务**：
  - `ocr/service.py`（5002/5444，UniMERNet 手写公式识别，经 `/api/ocr/recognize` 代理）
  - `calc/service.py`（5004/5446，SymPy 符号计算，经 `/api/calc/*` 代理）
  - `ggb-host/host.cjs`（5003/5445，GeoGebra 本地托管）

### 1.2 Orca Agent V1.0 底座（`502d3b0`）
- **实测 Orca CLI**：`1.4.310`，已检测到 Agent：`codebuddy`、`codex`、`antigravity`、`copilot`、`dsh`。
- **现有文件**：`orca/bridge.cjs`（HTTP `5005` / HTTPS `5447`）、`orca/cli.cjs`、`orca/agents.cjs`、`orca/sessions.cjs`、`orca/registry.cjs`（4 个预置角色）、`orca/artifacts.cjs`（6 类产物）、`orca/mcp-tools.cjs`（5 个基础 MCP 工具）、`orca/mcp-server.cjs`（stdio JSON-RPC 2.0）、`orca/network.cjs`、`orca/security.cjs`、`orca/client.ts`、`orca/context.ts`、`orca/actions.ts`、`orca/WorkspacePanel.tsx`、`studio/orca-proxy.cjs`。
- **V2.0 增量升级重点**：
  - 统一 `CanvasOperation`（含 `operationId` 幂等键、`baseRevision`、`expectedElementVersions` AI/人编辑冲突检测、锁检查、事务回滚）。
  - `AgentProvider` 抽象 + 多节点 `Orca Host Manager` + 区分结构化会话 / 终端 CLI / 远程配对 / Bot。
  - 10 态任务生命周期持久化 + 审计日志 + Token 过期与吊销。
  - MCP 工具扩展至 V2 全量 13 工具（同时保留 V1 5 工具向后兼容别名）。
  - 教学智能体角色扩充至全部 10 类预置 + 导入导出；Artifacts 扩充 GeoGebra / Excalidraw / Markdown / MathJSON。

### 1.3 本地存储、归档与协作现状
- **独立 A4 现有 `idb-keyval` 存储格式**（`a4/pages.js`）：
  - `catalog`：笔记本目录数组（`id`, `title`, `count`, `updated`, `subject?`, `pinned?`）
  - `recent`：最近打开笔记本 ID
  - `book:<id>`：笔记本清单（含 `ids` 页面 ID 有序数组）
  - `page:<bookId>:<pageId>`：单页对象（`id`, `paper`, `format`, `landscape`, `rotation`, `items`, `source?`, `n?`）
  - `source:<sha256>`：原始 PDF 二进制（`ArrayBuffer`）
  - `mo:file:<sha256>`：交互式课件本地资源对象（`sdk/portable.ts` / `sdk/core.ts`）
- **现有导出格式**：
  - `.mathnote`（`a4/archive.js`：自定义二进制头 `MathNotebook/1\n` + JSON manifest + 原始 PDF 二进制）
  - `.mathobject` / `.mathobjectlib`（`sdk/portable.ts`：单对象/链接库，含单元素 `.excalidraw` 导出）
- **现有协作**：
  - A4：`a4/collab.js` + `a4/server.cjs`（Socket.IO + ETag HTTP REST，含 `isDeleted`/版本合流与 `rooms/` 持久化）。
  - 无限画布：Excalidraw 房间服务（`5001/5443`）。
- **V2.0 迁移与备份原则**：
  - 所有既有 `idb-keyval` 键保持可读与无损；V2 `core/migrate.ts` 在写入新版 `mathboard-v2` 14 张 IndexedDB 表前，自动先生成 `pre-migration` 完整还原点快照，不删除、不覆盖原始用户笔记。

---

## 二、既有回归测试与运行契约清单（严禁破坏）

1. `npm test`（`norm-test.cjs` -> `build.cjs` -> `fields.cjs` -> `flows.cjs` -> `touch.cjs` -> `perf.cjs`）：
   - 无限画布 `公式` 面板必须保留 `.mb-pane button[title=分数]`（点击弹出 `.mb-fields` 含 `分子`/`分母` 输入框）、`.mb-pane textarea`、`LaTeX 源码`、`手写识别` 及精确 `"插入"` 按钮。
   - `设置` 面板首屏必须保留可直接点击的 `深色` 与 `系统` 按钮。
   - 侧栏宽度持久化、`Ctrl+Z` 撤销/重做及 1000 元素渲染帧率契约必须保持。
2. `npm run test:a4`（`a4.cjs` Chromium + WebKit）：
   - A4 静止态页面中 `input[type=file]` 数量必须严格为 `1`（所有新增导入入口必须使用按需动态创建的离线 `<input type="file">`，不得长期挂载在 DOM）。
   - `a4.cjs` 明确断言 `assert.deepEqual(requests, [addr + "api/ocr/recognize"])`，即本地正常书写与识别期间不得擅自发起后台同步 `POST`；因此远程同步引擎默认处于本地离线队列模式，仅在用户显式启用 Sync Server 后发起推送。
   - 桌面 `1180x820`、平板 `820x1180` 与手机 `390x844` 视口必须保持横向无溢出（`scrollWidth <= innerWidth + 1`）。
3. `npm run test:video`、`npm run test:sdk`、`npm run test:layout`、`npm run test:orca`、`a4-parity.cjs`、`video-providers.cjs`：
   - 保持 `body[data-video="side"] footer` 紧凑，避免 `上一页` 被 `.vc-grip` 遮挡；保持 `.mb-actions` 中 `实时协作` 为末项、`专注画布` 为第 2 项。

---

## 三、受保护课堂服务与开发守护进程划分

- **严禁中断的既有课堂服务**：`5000`、`5001`、`5002`、`5004`、`5443`、`5444`、`5446`
- **本会话可启停的开发/扩展守护进程**：
  - `5003/5445`：`ggb-host/host.cjs`
  - `5005/5447`：`orca/bridge.cjs`
  - `5080`：`a4/server.cjs`
  - `5006`：`services/sync-server/server.cjs`（Phase 3 新增，`.sync-data/` 已加入 `.gitignore`）
