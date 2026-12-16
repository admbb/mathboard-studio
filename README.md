# MathBoard Studio

面向数学教学与笔记的交互式白板工作台，融合 **无限画布（Infinite Canvas）** 与 **A4 分页手写笔记（A4 Notes）**，支持 LaTeX 数学公式、GeoGebra 离线绘图与自定义模板、SymPy 符号计算、在线/本地手写公式 OCR、视频卡片批注及多设备离线同步。

## 核心特性

- **双模式工作台**：无限画布与 A4 分页笔记一键切换，统一书架管理、跨模式跳转与实时协作房间。
- **手写与绘图体验**：四边可拖拽吸附的纯图标工具坞（支持钢笔、铅笔、荧光笔）、Notability 风格多色笔槽与自定义色轮、压感/防误触/笔画平滑。
- **数学公式与计算**：
  - 支持 MathLive 可视化编辑、多块 LaTeX 复制粘贴自动识别转换、双击编辑与右键一键发送到 GeoGebra 绘制函数。
  - 内置 SymPy 符号计算引擎（方程求解、微积分、化简等）。
- **GeoGebra 离线加速与模板库**：支持悬停预热、gzip/ETag 缓存与自定义 `.ggb` 模板管理。
- **公式识别 OCR（默认在线、本地按需下载）**：
  - **在线 OCR（默认）**：内置 **豆包（火山方舟）** 与 **Gemini** Vision API，零本地大模型存储占用。
  - **本地 OCR（按需安装）**：支持在 **「高级设置 → 数学公式」** 中按需下载 UniMERNet 模型（~1.21 GB，SHA-256 校验）与 Python + PyTorch 运行环境：
    - **Windows / Linux**：支持 `GPU · CUDA 12.8 (~6 GB)` 或 `CPU 轻量版 (~1.5 GB)`。
    - **MacBook (macOS)**：Apple Silicon (M1–M4) 原生支持 `Apple Silicon · MPS 加速 (~1.8 GB)`；Intel Mac 支持 `CPU 通用`。

## 快速开始（Windows / MacBook）

### 1. 安装前端依赖并构建

```bash
npm install
node build.cjs
node a4/build.cjs
```

### 2. 启动服务

- 开发/预览服务：`node studio/serve.cjs` 与 `node a4/server.cjs`
- 跨平台主启动脚本位于 [`host/`](./host/)（包含 `launch.cjs`、`server.cjs`、`room.cjs`、`launch-ocr.cjs`、`ggb-host/host.cjs` 以及 `ocr/` 推理脚本）。

### 3. 配置 OCR（可选）

1. 打开页面右上角 **更多 → 高级设置 → 数学公式 → 公式识别引擎 (OCR)**。
2. **在线 OCR（推荐）**：选择豆包或 Gemini，填入 API Key 保存即可使用（配置保存在本地 `.ocr-config.json`，已加入 `.gitignore` 不会上传）。
3. **本地离线 OCR**：如需离线识别，可在设置卡片中直接一键安装对应平台（Windows CUDA/CPU 或 macOS MPS/CPU）的 Python + PyTorch 环境与 UniMERNet 模型，随时可取消或卸载释放空间。

> 环境变量参考见 [`.env.example`](./.env.example)。
