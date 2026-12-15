# Windows 10/11 部署

## 课前准备

1. 在 PowerShell 执行 `node --version`、`npm --version`、`orca --version`，确认 Node 22、npm 和 Orca CLI 可用，Orca 已登录并具有所需运行环境。进入 `E:\AI\Excalidraw\math-build`；检查现有服务监听端口及数据备份，勿关闭课堂进程。
2. 安装依赖 `npm ci`，执行 `npm run build`。它调用 `node build.cjs && node a4/build.cjs`，分别生成 `studio/preview/` 和 `a4/dist/`，并写入构建辅助文件。应先在独立副本或停课窗口构建，避免覆盖正在使用的文件。
3. `npm run deploy` **不是只构建**：它运行 `node build.cjs --deploy && node studio/serve.cjs`，写入上级 `usr/share/nginx/html/`、构建 A4、复制 GeoGebra 桥接，并修改上级白板服务文件。先审阅脚本与目标、备份并安排停课窗口；不可为测试而在课堂中运行。

## 进程和端口

以下命令分别在独立终端运行；模板 `.env.example` 不会被自动加载，需要在启动进程前设置环境变量或由进程管理器注入。

```powershell
Set-Location 'E:\AI\Excalidraw\math-build'
$env:A4_HOST = '127.0.0.1'
$env:A4_PORT = '5080'
node a4/server.cjs
```

在另外的终端分别启动 `node services/sync-server/server.cjs` 和 `node orca/bridge.cjs`。默认同步地址为 `127.0.0.1:5006`，变量是 `SYNC_HOST`、`SYNC_PORT`；Bridge HTTP 为 `127.0.0.1:5005`，证书可用时 HTTPS 默认为 `5447`，变量是 `ORCA_BRIDGE_HTTPS_HOST`、`ORCA_BRIDGE_HTTPS_PORT`。A4 源码默认 `A4_HOST=192.168.100.82`，其他电脑应显式设置；`A4_DIST`、`A4_ROOMS_DIR` 可调整静态文件与协作房间目录。检查 `http://127.0.0.1:5080/a4-health`、`http://127.0.0.1:5006/health` 和 `http://127.0.0.1:5005/health`。

现有课堂组件代理目标：OCR `127.0.0.1:5002`，GeoGebra 通常 `5003`，SymPy `127.0.0.1:5004`；既有白板服务可能使用 5000、5001，须现场确认。`calc/launch.cjs` 只负责启动 Windows 下 SymPy Python 服务，并非全服务启动器。开机自动化可用任务计划程序逐项运行明确的命令、工作目录和专用账户；建立前确认服务依赖、退出日志和端口冲突。

## 局域网、TLS 与安全

Bridge TLS 使用 `ORCA_TLS_CERT` 和 `ORCA_TLS_KEY` 所指的证书及私钥；无显式配置时尝试仓库上级 `lan.crt` 和 `lan.key`。证书缺失时 HTTPS 不会启动。自签证书须包含访问名称或 IP 的 SAN，且每台 iPad 必须信任签发证书；避免分发私钥。使用 Tailscale 可限制可信设备访问，仍应使用 HTTPS 和 Bearer Token。`ORCA_ALLOWED_ORIGINS` 只接受逗号分隔的 HTTPS Origin。

Windows 防火墙仅向实际需要的可信 LAN 或 Tailscale 来源开放所需端口；5005 应保持回环，5447 只向受信任教师设备开放，5006 不直接暴露给学生。注意 A4 `allowedRequest` 有严格 Host、Origin 和来源限制：源码接受固定 `192.168.100.*` 或 Tailscale 的直接连接，HTTPS 反代的 Host/Origin 未必通过，不能通过关闭校验强行开放。反代和跨设备访问须在隔离环境逐项测试；不要仅依赖客户端可伪造的学生角色头隔离权限。详细限制见 [Ubuntu 部署](DEPLOY-UBUNTU.md)。
