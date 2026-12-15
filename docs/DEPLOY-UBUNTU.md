# Ubuntu Server 部署与生产准备

## 当前能力与前提

当前同步服务运行时将状态写入 `SYNC_DATA_DIR` 中的 `state.json`、`ops.jsonl`，资源由 LocalFs 保存。`DATABASE_URL` 只用于健康信息的 `pgConfigured` 标记，**不会连接 PostgreSQL**；配置 `SYNC_OBJECT_STORE=s3` 和 `SYNC_S3_*` 可建立远端配置描述并在上传初始化中返回信息，但上传、下载和校验实际仍通过 LocalFs。不要仅因健康接口报告配置存在就认为数据库或 S3/R2/MinIO 持久化已经工作。上线前还须解决身份隔离、HTTPS 反代兼容、备份恢复与真实后端问题。

以下步骤供受控环境搭建和验证，不能直接视为已完成生产验收。准备 Ubuntu Server、Node 22 和 npm、现有 GeoGebra/OCR/SymPy 服务、具备对应权限的 Orca CLI。创建专用非特权服务账户 `mathboard`；将仓库置于 `/opt/mathboard`，执行 `npm ci && npm run build`。构建会写本地生成文件；不要覆盖正在使用的课堂实例。数据目录、证书和环境文件限制访问，并先验证备份恢复。

## PostgreSQL 16 与对象存储的独立准备

安装 PostgreSQL 16，按组织的凭据管理方式创建专用登录角色、数据库和最小权限，然后通过已授权连接执行：

```bash
psql -v ON_ERROR_STOP=1 -d mathboard -f /opt/mathboard/services/sync-server/schema.sql
```

架构表和索引是未来接入的基础，详见 [数据库结构](DATABASE-SCHEMA.md)。导入本身不会让当前 Node 服务使用 PostgreSQL，也不完成历史数据迁移。对象存储变量包括 `SYNC_OBJECT_STORE=s3`、`SYNC_S3_ENDPOINT`、`SYNC_S3_BUCKET`、`SYNC_S3_REGION`、`SYNC_S3_ACCESS_KEY`、`SYNC_S3_SECRET_KEY`；目前不提供远程对象实际读写，不能把 MinIO、S3 或 R2 设为唯一备份。机密通过权限受限的环境文件或服务管理机制注入，勿提交仓库。

## Systemd 示例

以下是三个独立单元的模板；按实际安装位置确认 `node` 路径（`command -v node`）及目录权限。各 `EnvironmentFile` 存放于 `/etc/mathboard/`，仅服务账户和管理员可读；文件不存在会阻止启动。A4 默认数据目录位于仓库上级，应显式设定 `A4_ROOMS_DIR`。

```ini
# /etc/systemd/system/mathboard-a4.service
[Unit]
Description=MathBoard A4
After=network.target
[Service]
Type=simple
User=mathboard
Group=mathboard
WorkingDirectory=/opt/mathboard
EnvironmentFile=/etc/mathboard/a4.env
ExecStart=/usr/bin/node /opt/mathboard/a4/server.cjs
Restart=on-failure
[Install]
WantedBy=multi-user.target
```

```ini
# /etc/systemd/system/mathboard-sync.service
[Unit]
Description=MathBoard Sync
After=network.target
[Service]
Type=simple
User=mathboard
Group=mathboard
WorkingDirectory=/opt/mathboard
EnvironmentFile=/etc/mathboard/sync.env
ExecStart=/usr/bin/node /opt/mathboard/services/sync-server/server.cjs
Restart=on-failure
[Install]
WantedBy=multi-user.target
```

```ini
# /etc/systemd/system/mathboard-orca-bridge.service
[Unit]
Description=MathBoard teacher Orca Bridge
After=network.target
[Service]
Type=simple
User=mathboard
Group=mathboard
WorkingDirectory=/opt/mathboard
EnvironmentFile=/etc/mathboard/orca.env
ExecStart=/usr/bin/node /opt/mathboard/orca/bridge.cjs
Restart=on-failure
[Install]
WantedBy=multi-user.target
```

设置 `A4_HOST=127.0.0.1`、`A4_PORT=5080`、`SYNC_HOST=127.0.0.1`、`SYNC_PORT=5006`、`ORCA_BRIDGE_HOST=127.0.0.1`、`ORCA_BRIDGE_PORT=5005`；提供受保护的 `SYNC_AUTH_TOKEN`、`SYNC_DATA_DIR`、`ORCA_BRIDGE_DATA_DIR`，并给 Bridge 配置仅可信教师访问的 TLS 证书。`.env.example` 不会自动加载。执行 `sudo systemctl daemon-reload`，按服务分别 `enable --now`，再用 `systemctl status`、`journalctl -u <服务名>` 和三个本机健康接口检查。实际 Orca CLI 需在该账户的运行环境中可用；不应假定 Windows 课堂的本机 Orca 自动可用。

## Nginx 反向代理示意

此示意保留 `/api/ocr/`、`/api/calc/`、`/api/video/`、`/api/sync/` 原路径给 A4；默认封锁 `/api/orca/`，直到另行部署经独立身份认证、网络隔离的教师网关。证书路径、域名和上游按实际配置替换。`proxy_buffering off` 适用于 SSE。Socket.IO 需要 Upgrade；`sw.js` 显式设置 scope 许可。

```nginx
map $http_upgrade $connection_upgrade {
    default upgrade;
    '' close;
}
server {
    listen 443 ssl;
    server_name board.example.com;
    ssl_certificate /etc/letsencrypt/live/board.example.com/fullchain.pem;
    ssl_certificate_key /etc/letsencrypt/live/board.example.com/privkey.pem;
    client_max_body_size 96m;

    location = /sw.js {
        proxy_pass http://127.0.0.1:5080;
        proxy_set_header Host 127.0.0.1:5080;
        add_header Service-Worker-Allowed / always;
    }
    location ^~ /api/orca/ { return 403; }
    location ~ ^/api/(ocr|calc|video|sync)/ {
        proxy_pass http://127.0.0.1:5080;
        proxy_set_header Host 127.0.0.1:5080;
        proxy_buffering off;
        proxy_read_timeout 300s;
    }
    location / {
        proxy_pass http://127.0.0.1:5080;
        proxy_http_version 1.1;
        proxy_set_header Host 127.0.0.1:5080;
        proxy_set_header Upgrade $http_upgrade;
        proxy_set_header Connection $connection_upgrade;
        proxy_buffering off;
    }
}
```

**关键兼容限制：** A4 `allowedRequest` 要求本机上游 Host 为 `127.0.0.1:5080`，并在存在 Origin 时要求 `http://127.0.0.1:5080`；HTTPS 浏览器会发送真实 HTTPS Origin，所以上例中含 Origin 的请求及 Socket.IO 可能被拒绝。不能将清除或伪造 Origin 当作安全修复；必须先设计受审查的网关或调整应用安全模型并测试。当前代码不提供已经过验证的通用 HTTPS 生产代理方案。OCR、计算和视频代理也有本机来源/Origin 校验。Sync 代理可自动注入本地 Token，因此必须防止未授权请求到达；角色头可伪造，不能单独承担授权。Bridge 单独直连 HTTPS 时还要验证其 Origin 策略和 Token。

使用 Let's Encrypt 证书或 Tailscale HTTPS 前先验证域名、证书和访问范围；公网只开放实际需要的入口。先执行 `nginx -t`，在非课堂时段应用配置，逐项验证健康、静态资源、SSE、Socket.IO、同步和拒绝未授权访问，再上线。
