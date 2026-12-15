# 视频平台支持矩阵

表列源码配置的精确主机，类型取决于路径识别；仅列出可识别的常见类型，不保证每个链接都可用。封面候选顺序是 oEmbed → og:image → twitter:image → platform_api → embed_fallback；仅 YouTube、TikTok、Vimeo 调用 oEmbed，仅抖音和 B 站取得 platform_api 候选，并非每个平台都执行所有步骤。embed_fallback 表示无封面来源标签，非保证取得图片。平台来源可变化或受限。

| 阶段和平台 | 短链主机 | 页面主机 | 常见类型 | 播放、封面与退化 |
|---|---|---|---|---|
| 1 抖音 | v.douyin.com、iesdouyin.com、www.iesdouyin.com | douyin.com、www.douyin.com、m.douyin.com、open.douyin.com | SHORT_URL、VIDEO_URL、NOTE_URL、LIVE_URL、EMBED_URL | 官方接口提供有效 iframe 时嵌入；笔记及未取得播放器使用外链；公开页面/平台封面，机房可能被要求登录或验证 |
| 1 B 站 | b23.tv | bilibili.com、www.bilibili.com、m.bilibili.com、player.bilibili.com | SHORT_URL、VIDEO_URL、LIVE_URL、EMBED_URL | 官方 iframe；页面或平台封面，保留 p、t；受视频权限限制 |
| 1 快手 | v.kuaishou.com、c.kuaishou.com | kuaishou.com、www.kuaishou.com、m.kuaishou.com、www.gifshow.com | SHORT_URL、VIDEO_URL、LIVE_URL | 公开页面封面及 external 外链 |
| 1 小红书 | xhslink.com | xiaohongshu.com、www.xiaohongshu.com、m.xiaohongshu.com | NOTE_URL | external 外链；可能要求登录或验证。当前类型检测优先 NOTE_URL，短链不一定进入展开逻辑 |
| 1 YouTube | youtu.be | youtube.com、www.youtube.com、m.youtube.com、youtube-nocookie.com、www.youtube-nocookie.com | SHORT_URL、VIDEO_URL、LIVE_URL、EMBED_URL | oEmbed/页面封面，官方 iframe；地区或嵌入许可可能限制 |
| 1 TikTok | vm.tiktok.com、vt.tiktok.com、m.tiktok.com | tiktok.com、www.tiktok.com | SHORT_URL、VIDEO_URL、LIVE_URL、EMBED_URL | oEmbed/页面封面，官方播放器；地区或风控可能限制 |
| 1 Vimeo | 无 | vimeo.com、www.vimeo.com、player.vimeo.com | VIDEO_URL、EMBED_URL | oEmbed/页面封面，官方 iframe；隐私设置可能限制 |
| 1 MP4/WebM/HLS | 无 | HTTPS 直链主机 | VIDEO_URL | direct 播放；通常无自动封面；受网络、跨域和格式支持影响 |
| 2 微信视频号 | 无 | channels.weixin.qq.com、finder.video.qq.com | VIDEO_URL、LIVE_URL、UNKNOWN_URL | external 外链及公开页面元数据；可能要求微信或登录 |

不要绕过验证码或登录；只使用有权访问及展示的内容，遵守平台许可、隐私和版权要求。引用封面和嵌入播放仍受原平台规则约束。扩展平台须先增加精确主机、适配器、安全验证和测试。
