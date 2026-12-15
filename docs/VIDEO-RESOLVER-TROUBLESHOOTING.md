# 排查视频解析与封面

| 错误码 | 可能原因 | 用户操作 |
|---|---|---|
| INVALID_URL | 输入缺失、截断或格式错误 | 重新复制完整链接 |
| UNSUPPORTED_PLATFORM | 主机不在平台配置 | 使用原链接外链 |
| SHORT_URL_EXPIRED | 短链失效或 404/410 | 重新获取分享链接 |
| REDIRECT_LIMIT_EXCEEDED | 跳转过多或循环 | 浏览器打开并复制最终地址 |
| REDIRECT_BLOCKED | 协议、域名或解析 IP 不安全 | 核对链接，不关闭安全检查 |
| NETWORK_TIMEOUT | 上游网络超时 | 稍后重试或使用外链 |
| PLATFORM_ACCESS_DENIED | 平台拒绝访问，或接口限流 | 浏览器检查权限；限流后稍等 |
| CAPTCHA_REQUIRED | 页面要求验证 | 自行在浏览器完成验证后复制地址或使用原链接 |
| LOGIN_REQUIRED | 页面要求登录 | 自行在浏览器登录后复制地址或使用原链接 |
| VIDEO_NOT_FOUND | 无法识别视频 ID 或视频不存在 | 核对链接或联系发布者 |
| METADATA_UNAVAILABLE | 上游元数据不可用或未分类错误 | 重试或使用外链 |
| EMBED_NOT_SUPPORTED | 不支持官方安全嵌入 | 使用 external 外链卡片；解析成功仍可能携带此码 |

封面失败时，按可用能力退化为官方嵌入播放器、平台图标和标题、原始 URL；用户可手动上传 JPEG/PNG/WebP 封面，或在支持截图的播放器中捕获画面。不是每种播放器都支持截图。图片会受 650 KiB 限制和内容检查。

服务端封面只允许受信 CDN，不是开放图片代理；实际 HTTPS 请求检查 DNS 公网地址并将连接绑定到验证结果，以防 SSRF 和 DNS rebinding。系统不自动绕过登录或验证码；不得记录敏感 Cookie、Token，代码提供敏感字段脱敏辅助，但部署仍需检查全部日志链路。测试注入的 mock fetch 不执行真实 DNS 防护。

排查 iPad Safari 时检查 HTTPS、用户手势、弹窗及剪贴板权限；检查同源 `/api/video/resolve` 的请求状态。既有 5000 课堂服务未重启可能继续返回旧路由 404。Vercel 应确认 Route 已部署，且 cover/health 有单独部署；Serverless 不启动浏览器。

## 自动回归与真实外网探活报告

以下为协调者提供的既有运行结果；本次文档更新未重新执行测试。

Luna（gpt-6-luna High）独立完成八套回归，全部退出码为 0，P0=0、P1=0：

| 套件 | 结果 |
|---|---|
| `npm run test:video-v1` | 14/14 组通过 |
| `node studio/check/video-providers.cjs` | 退出码 0 |
| `npm run test:video` | 退出码 0 |
| `npm run test:sdk` | 退出码 0 |
| `npm run test:a4` | 退出码 0 |
| `node studio/check/a4-parity.cjs` | 退出码 0；静息状态 `input[type=file] === 1` |
| `npm run test:v2` | 退出码 0 |
| `npm test` | 退出码 0 |

在线 A4 健康检查 `http://192.168.100.82:5080/api/video/health` 返回 HTTP 200，`resolver: "v1"`、`trustedCoverCdns: true`。在线探测中，YouTube `https://youtu.be/dQw4w9WgXcQ` 自动解析，取得实时 oEmbed 元数据，并在 A4 画布显示真实封面预览卡片；Bilibili `BV1xx411c7mD` 返回 HTTP 200；Vimeo 随上游限流或环境分别观察到 HTTP 200 和 HTTP 403，403 标记为 `[ENV_LIMITED]`。

物理 iPad Safari 真机与线上生产 Vercel 部署仍未在真实外部环境验证。