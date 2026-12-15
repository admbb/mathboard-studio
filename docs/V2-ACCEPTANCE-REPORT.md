# Excalidraw Math Workspace V2.0 验收报告

> 验收日期：2026-12-16
> 仓库路径：`E:\AI\Excalidraw\math-build`（分支：`master`）
> 编排协作：Antigravity 总控 + Orca 原生多智能体编排（开发：Codex `gpt-6.1-terra` High；独立 QA：Codex `gpt-6-luna` High）

---

## 1. 分阶段交付与 Git 提交记录

| 阶段 | 核心内容 | 状态 |
| --- | --- | --- |
| Phase 0 (`32946c4`) | 基线审计报告 `docs/V2-AUDIT-REPORT.md`、`.gitignore` 隔离 `.sync-data/` | 已提交 |
| Phase 1 (`e7f48b5`) | `core/`（Feature Flags、Schema、14-store IndexedDB `mathboard-v2`、`idb-keyval` 无损迁移与 `pre-migration` 备份、`CanvasActionSDK`、版本历史与回收站、`StatusPill`） | 已提交 |
| Phase 2 (`bea03a4`) | MathLive V2 专业公式编辑器（离线 20 个 `.woff2` 字体、`MathObjectV2`、4 输入模式、10 类数学键盘、收藏 CRUD/导入导出、SymPy/OCR Provider、官方 `.excalidraw` v2 导出/回环） | 已提交 |
| Phase 3 (`a8cc946`) | 离线优先与多设备同步（Service Worker `sw.js`、SHA-256 + OPFS/IDB 资源仓、Sync Server `5006` + `schema.sql`、A–G 冲突引擎、`BroadcastChannel` 多标签锁、`.mathpack` ZIP 备份恢复、`WorkspaceDataHub`） | 已提交 |
| Phase 4 (`81bb5bd`) | Orca Agent V2 双向画布控制（13 个 V2 标准 MCP 工具 + 5 个 V1 兼容别名、Multi-Node 主机管理、AgentProvider、10 个教学预设与导入导出、9 态持久化任务队列与 `audit.jsonl`、Scoped Token TTL/撤销、选区优先可移除上下文芯片、`CanvasActionSDK` 锁定/版本冲突/幂等守卫、停靠布局切换） | 已提交 |
| Phase 5 + 专项修复（本次提交） | 双端 3 标签统一设置中心（`SettingsPanel.tsx` / `settings.css`）、`runSyncCycle` 远端拉取落库、`/api/sync/` 代理注入脚本、`package.json` `start:sync` & `test:v2`、`.env.example` 与 8 份部署/数据库/API/验收文档、3 项用户反馈修复（Orca 提示条自适应多行换行、`orca/cli.cjs` 自动解析本地 Worktree 解决 `No Orca workspace contains`、视频链接默认抓取并渲染封面） | 待本次提交 |

---

## 2. 自动化测试全量实测结果（最终代码修改后实跑）

全部 9 项测试命令串行实跑均返回 **退出码 0（0 失败、0 跳过）**：

| 命令 | 退出码 | 实测关键断言输出 |
| --- | --- | --- |
| `npm run test:v2` | `0` | `Phase 1 unit/browser PASS`；`Phase 2 unit/browser PASS`（零 CDN / 零字体 4xx / `input[type=file] === 1`）；`Phase 3 Sync/Conflicts A-G/Assets/.mathpack/offline SW/multi-tab PASS`；`Phase 4 MCP stdio V2 (18 tools)/Bridge V2/Nodes/Providers/10 Presets/9 Task States/Tokens/A4 & Infinite Canvas PASS`；`Phase 5 A4 AI+MathLive+revisions+settings/Infinite Canvas settings/.mathpack+.excalidraw round-trip/device A push -> B pull restore PASS` |
| `npm run test:orca` | `0` | `CHECK 1..7 PASS`（真实 Orca CLI `v1.4.310` 发现 5 个 Agent、安全/白名单/HTTPS-LAN-Tailscale 适配器、会话与注册表、MCP stdio、产物管理、独立 A4 与无限画布预览/确认/撤销/学生隔离） |
| `npm test` | `0` | `norm-test` `16 passed`；`formula PASS`；`flows PASS`；`TOUCH PASS`（1180/1280/390/844/360 零横向溢出）；`perf` `insert PASS`（1000 元素 `paint 183.7ms`, `median 12.1ms`, `p95 24ms`） |
| `npm run test:a4` | `0` | Chromium `A4 PASS` & WebKit `A4 PASS`（静息 `input[type=file] === 1`，零多余后台 POST） |
| `npm run test:sdk` | `0` | `A4 Chrome PASS`、`board Chrome PASS`、`A4 WebKit PASS`、`switch PASS` |
| `npm run test:video` | `0` | `video.cjs PASS`（1080p/540p 截图与删除原视频后独立 PNG 保留）& `video-cors.cjs PASS` |
| `npm run test:layout` | `0` | `PASS`（10,000 对象 `build 7.85ms`, `query 10.21ms`, `plan 66.13ms`） |
| `node studio/check/a4-parity.cjs` | `0` | `A4 PARITY PASS`（8 项对等检查：文件输入、图形/文字/图片/PDF 导出、公式库与 SymPy 联动、Plotly、600 项素材库与实验控件、专注模式、390x844 零溢出、双端协作与离线重连合并） |
| `node studio/check/video-providers.cjs` | `0` | `VIDEO PROVIDERS PASS`（抖音官方接口探活、SSRF/代理安全校验、A4 竖屏卡与能力自动隐藏、无限画布单播/YouTube 进度/HLS 懒加载） |

### 独立 QA（Luna）与专项补充实测

- **服务健康探活**：`http://127.0.0.1:5005/health`（`orca-bridge` v2.0.0）、`http://127.0.0.1:5006/health`（`mathboard-sync-server` v2.0.0）、`http://192.168.100.82:5080/a4-health`（`MathBoard A4`）均返回 HTTP 200。
- **修复 1（Orca 长报错自适应换行）**：在 Chromium `1180×860` 下渲染含 `No Orca workspace contains the current directory: E:\AI\Excalidraw\math-build` 的 `.orca-banner`，实测 `beforeW === afterW === 388px`、`fitsInsidePanel: true`、`spanHeight: 35px`（多行自动换行且不撑破面板）。
- **修复 2（自动解析 Orca Worktree）**：在 `E:\AI\Excalidraw\math-build` 目录实测 `createOrcaCli().resolveDefaultWorktree()` 成功解析为本机有效工作区 `id:8f1bc4a6-f104-4ce1-868f-7760083fd1fe::C:/Users/csnad/orca/workspaces/excalidraw/sculpin`。
- **修复 3（视频链接默认显示封面）**：`esbuild` 实测 `sdk/core.ts` `card()` 支持 `data:image/jpeg;base64,...` 与 `data:image/webp;base64,...` 封面输出 `preserveAspectRatio="xMidYMid slice"`、暗色底部渐变遮罩与播放三角徽章；`studio/video-proxy.cjs` 通过 B 站/YouTube/抖音封面逻辑、`/api/video/cover` 同源/私网 IP/MIME/650KB 大小限制测试。
- **文档与凭据核对**：凭据模式扫描 `.env.example` 与 `docs/*.md` 无真实密钥/Token 泄露；`docs/DATABASE-SCHEMA.md` 逐项覆盖 `core/db.ts` 全部 14 个 IndexedDB Store，`docs/API-AND-MCP.md` 逐项覆盖 `orca/mcp-tools.cjs` 全部 18 个 MCP 工具。

---

## 3. 真实浏览器视觉验收结果（Orca 内嵌浏览器）

使用 Orca 原生内嵌浏览器对 `http://192.168.100.82:5080/`（独立 A4）与 `http://127.0.0.1:5000/`（无限画布）执行实景渲染截图检查：

- **独立 A4 主界面**：顶部胶囊工具条、模式切换器、`StatusPill`（已保存到本地）与页脚按钮布局清晰，无遮挡与横向溢出。
- **MathLive V2 公式弹窗**：`可视化输入 / LaTeX 源码 / 多行推导 / 公式库` 四模式与 10 类虚拟数学键盘（基础、分数、代数、几何、三角、集合、函数、微积分、统计、自定义收藏）渲染完整。
- **Orca AI V2 面板**：`对话 / 待确认 / 任务 / 产物 / 连接/MCP` 5 个标签、`左 / 分屏 / 右` 停靠切换、`选区优先 / 整页` 范围切换、以及 `.orca-banner` 错误横幅可关闭且不超出边界。
- **独立 A4 高级设置弹窗**：初查时发现因 `data-hub.css` 懒加载导致弹窗样式未预先注入，已补充 `features/settings/settings.css` 浮层居中与深浅色主题样式并复拍截图确认居中清晰。
- **说明**：受课堂服务保护约束，预存在的 `http://127.0.0.1:5000/` 课堂进程未重启（静态前端已通过 `npm run deploy` 更新，`../server.cjs` 与 `../room.cjs` 代理脚本已就位，待课后重启 `5000/5001` 即可启用同源 `/api/orca/` 与 `/api/sync/` 路由）。

---

## 4. 明确区分：尚未在真机或外部云环境验证的项

以下项目受本地单机开发环境限制，**尚未进行真机或外部线上环境实测**，部署上线前需按对应文档完成独立验收：

1. **物理 iPad + Apple Pencil 实机验证**：Apple Pencil 压感/倾斜采样、Safari 添加主屏幕 PWA 离线运行及长时间后台休眠后的 Service Worker 恢复尚未在真机测试（已通过 Chromium/WebKit 触摸与视口自动化测试模拟）。
2. **外部 PostgreSQL 16 与 S3/R2/MinIO 线上持久化**：已交付 `services/sync-server/schema.sql` 与 `object-store.cjs` 适配层，当前 `services/sync-server/server.cjs` 默认运行在本地 JSON/LocalFs 持久化模式，未在外部 PostgreSQL 实例与真实 S3/R2 桶上联调。
3. **Vercel 线上部署与跨公网 Tailscale 多主机联调**：尚未实际部署到 Vercel 生产环境或跨越物理多台主机实测 Tailscale HTTPS 远端 Orca 节点调度。
4. **外网真实视频平台封面逐一人工视觉验收**：已通过 mock `fetchImpl` 与安全边界单测及抖音官方接口探活，但 B 站、YouTube、TikTok、Vimeo、抖音真实外网封面图受网络/防盗链波动未逐平台人工实拍校验。
