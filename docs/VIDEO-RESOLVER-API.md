# Video Resolver V1 API（以当前源码为准）

```mermaid
flowchart LR
 UI[Video Insert UI] --> Extract[Share Text Extractor] --> Resolver[Video URL Resolver] --> Detector[Platform Detector] --> Redirect[Redirect Engine] --> Adapter[Platform Adapter] --> Metadata[Metadata Parser] --> Thumbnail[Thumbnail Provider] --> Player[Video Player Adapter] --> SDK[Video Object SDK / Asset Manager] --> Canvas[Excalidraw Canvas]
```
这是逻辑组件图，不表示每次请求都会执行每一阶段。

## POST /api/video/resolve

JSON `{ "input": "分享文本或 URL", "preferredPlatform": "douyin" }`，也接受 `url` 代替 `input`。当前 resolver 接收但未使用 `preferredPlatform`。Node 代理要求 `application/json`，上限 16384 字节；Vercel Route 支持预解析 body 或读取流并执行同样上限。Node 还支持 `GET /api/video/resolve?url=...`。Node 要求同源 Origin 和允许的连接来源；Vercel 在 Origin 存在时比较 host，支持 OPTIONS。

成功响应为 HTTP 200：`success:boolean`、`ok:boolean`、`platform`、`urlType`、`originalUrl`、`resolvedUrl`、`canonicalUrl`、`videoId`、`errorCode`、`error`（字符串或 null）；`status` 为 `resolved|partial|failed|restricted`；`resolvedAt` 为 ISO 字符串；`cached:boolean`；`hops` 为数组。`metadata` 含 `title, coverUrl, author, authorAvatar, duration, publishedAt, platformName`；`playback` 含 `type`（`iframe|external|direct`）、`embedUrl`、`playable`。`meta` 为旧字段，含 `provider, videoId, title, canonicalUrl, embedUrl, width, height, aspectRatio, thumbnailUrl, duration, author`。成功取得封面时才附加 `coverDataUrl` 和 `thumbnail`；后者含 `originalCoverUrl, dataUrl, mimeType, width, height, sha256, bytes, fetchedAt, expiresAt, source, cacheState`。外链可为 `success:true` 且 `errorCode: EMBED_NOT_SUPPORTED`；元数据部分失败时 `ok` 与 `success` 可不同。非 2xx POST 错误响应具有 V1 基本字段，但不含 `meta` 和 `coverDataUrl`。

| 错误码 | Node 抛错 HTTP | Vercel 抛错 HTTP |
|---|---:|---:|
| INVALID_URL | 400 | 400 |
| UNSUPPORTED_PLATFORM | 422 | 422 |
| SHORT_URL_EXPIRED | 404 | 404 |
| REDIRECT_BLOCKED | 403 | 403 |
| NETWORK_TIMEOUT | 504 | 504 |
| VIDEO_NOT_FOUND | 404 | 502 |
| PLATFORM_ACCESS_DENIED | 403 | 502 |
| REDIRECT_LIMIT_EXCEEDED、CAPTCHA_REQUIRED、LOGIN_REQUIRED、METADATA_UNAVAILABLE、EMBED_NOT_SUPPORTED | 502 | 502 |

以上仅指抛出的错误；partial 或 external 的错误码也可能随 HTTP 200 返回。请求格式错误可返回 400、413、415（Node）、405；限流返回 429，错误码为 `PLATFORM_ACCESS_DENIED`。默认每 IP 每分钟 30 次，Node health 不限流；Vercel 限流为进程内状态，不能当作跨实例全局限流。Node JSON 响应 `Cache-Control: no-store`。

## 封面与健康

Node `GET /api/video/cover?url=...`：HTTPS 且域名必须匹配下列域或其子域（另允许精确 `img.youtube.com`），不是开放图片代理：`ytimg.com, ggpht.com, hdslb.com, biliimg.com, douyinpic.com, bytedimg.com, byteimg.com, pstatp.com, snssdk.com, iesdouyin.com, kwimgs.com, kuaishou.com, yximgs.com, gifshow.com, xhscdn.com, xiaohongshu.com, tiktokcdn.com, tiktokcdn-us.com, tiktokcdn-eu.com, muscdn.com, ibyteimg.com, tiktokv.com, vimeocdn.com, qpic.cn, wx.qq.com, qlogo.cn`。不允许凭据、IP 字面量或非 443 端口。实际网络请求 DNS 全部结果需为公网地址，并使用验证过的地址连接；重定向最多两次且每跳重新检查。仅接受 JPEG/JPG、PNG、WebP MIME，最多 650×1024 字节。无效 URL 返回 400，获取失败 502。二进制响应含 `Content-Type`, `Content-Length`, `Cache-Control: private, max-age=300`, `X-Cover-Sha256`, `X-Cover-Fetched-At`, `X-Cover-Expires-At`，尺寸可用时有 `X-Cover-Width/Height`。`&format=json` 返回 `ok` 和上述封面元数据及 dataUrl，JSON 为 no-store。封面 MIME 校验不等同于服务端保证完整图片内容：SDK 持久化前额外检查图片签名。

Node `GET /api/video/health` 返回 `ok`, `resolver: v1`, `platforms`, `providers`, `trustedCoverCdns`。独立 Vercel `api/video/resolve.cjs` 只实现 resolve，不自动提供 cover 或 health。

## 对象和缓存

SDK `VideoMeta` 兼容旧字段，新增可选 `originalUrl, resolvedUrl, canonicalUrl, platform, videoId, title, coverUrl, embedUrl, playbackType, resolveStatus, resolvedAt`；注意 SDK 的 `resolvedAt` 为数字，API 返回 ISO 字符串。Asset Manager 的可选字段为 `originalCoverUrl, coverAssetId, coverDataUrl, coverWidth, coverHeight, coverMimeType, coverSha256, coverFetchedAt, coverExpiresAt, coverCacheState, coverSource`；显示配置为 `coverAspectMode`（auto/16:9/9:16/1:1）、`coverDisplayMode`（full/minimal/custom）、`hideTitle`。资源按内容存储，可从本地读取；失败状态不应伪称已缓存。

内存缓存四个命名空间默认 TTL：shortUrl 15 分钟、metadata 30 分钟、cover 60 分钟、playback 10 分钟，每池默认最多 500 项。当前 resolver 实际使用前三者，尚未读写 playback 池；playback 池拒绝部分签名参数，resolver 对常见签名输入及播放地址跳过 metadata 缓存，这不是对所有可能签名格式的保证。

## 部署

Node 宿主挂载 `studio/video-proxy.cjs`，保持同源 Origin 与允许的 Host；健康、封面和解析均由宿主路由。Ubuntu 可使用 Nginx HTTPS 反向代理到受控 Node 宿主，并确认 Host、Origin 与宿主授权配置匹配。Vercel 部署 `api/video/resolve.cjs`，仅提供解析 Route，不在 Serverless 中启动浏览器；浏览器辅助解析需独立部署。部署后需实际确认同源路由、限流与出口网络。
