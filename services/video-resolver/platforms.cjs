const PLATFORM_CONFIGS = Object.freeze([
 {id:'douyin',displayName:'抖音',shortHosts:['v.douyin.com','iesdouyin.com','www.iesdouyin.com'],pageHosts:['douyin.com','www.douyin.com','m.douyin.com','open.douyin.com']},
 {id:'bilibili',displayName:'哔哩哔哩',shortHosts:['b23.tv'],pageHosts:['bilibili.com','www.bilibili.com','m.bilibili.com','player.bilibili.com']},
 {id:'kuaishou',displayName:'快手',shortHosts:['v.kuaishou.com','c.kuaishou.com'],pageHosts:['kuaishou.com','www.kuaishou.com','m.kuaishou.com','www.gifshow.com']},
 {id:'xiaohongshu',displayName:'小红书',shortHosts:['xhslink.com'],pageHosts:['xiaohongshu.com','www.xiaohongshu.com','m.xiaohongshu.com']},
 {id:'youtube',displayName:'YouTube',shortHosts:['youtu.be'],pageHosts:['youtube.com','www.youtube.com','m.youtube.com','youtube-nocookie.com','www.youtube-nocookie.com']},
 {id:'tiktok',displayName:'TikTok',shortHosts:['vm.tiktok.com','vt.tiktok.com','m.tiktok.com'],pageHosts:['tiktok.com','www.tiktok.com']},
 {id:'vimeo',displayName:'Vimeo',shortHosts:[],pageHosts:['vimeo.com','www.vimeo.com','player.vimeo.com']},
 {id:'wechat_channels',displayName:'微信视频号',shortHosts:[],pageHosts:['channels.weixin.qq.com','finder.video.qq.com'],stage:2}
]);
const ALLOWED_RESOLVE_HOSTS = new Set(PLATFORM_CONFIGS.flatMap(p => [...p.shortHosts, ...p.pageHosts]));
const SHORT_LINK_HOSTS = new Set(PLATFORM_CONFIGS.flatMap(p => p.shortHosts));
function detectPlatformByHost(hostname) { return PLATFORM_CONFIGS.find(p => p.shortHosts.includes(String(hostname).toLowerCase()) || p.pageHosts.includes(String(hostname).toLowerCase())) || null; }
module.exports = { PLATFORM_CONFIGS, ALLOWED_RESOLVE_HOSTS, SHORT_LINK_HOSTS, detectPlatformByHost };
