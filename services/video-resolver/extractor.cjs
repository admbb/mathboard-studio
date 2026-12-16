const {VideoResolverError}=require('./errors.cjs');
const {detectPlatformByHost,SHORT_LINK_HOSTS}=require('./platforms.cjs');
const VIDEO_HOSTS = ["bilibili.com", "b23.tv", "douyin.com", "iesdouyin.com", "youtube.com", "youtube-nocookie.com", "youtu.be", "tiktok.com", "vimeo.com", "kuaishou.com", "xiaohongshu.com", "xhslink.com", "weixin.qq.com"];
const URL_CANDIDATES = /(?:https?:\/\/|\/\/|(?:[a-z0-9-]+\.)+[a-z]{2,})[^\s<>"'\x60\u3000-\u303f\uff00-\uffef\[\]{}]*/gi;
function normalizeUrlCandidate(raw) {
  let candidate = raw.replace(/[.,;:!?'"\])}>，。！？；：”’】》]+$/g, "");
  if (/^(?:javascript|data|file|vbscript|blob):/i.test(candidate)) return null;
  const explicit = /^https?:\/\//i.test(candidate);
  if (candidate.startsWith("//")) candidate = "https:" + candidate;
  else if (!explicit) candidate = "https://" + candidate;
  try {
    const u = new URL(candidate), host = u.hostname.toLowerCase();
    if (!['http:', 'https:'].includes(u.protocol) || !host.includes('.') || u.username || u.password || ['localhost','127.0.0.1','192.168.100.82'].includes(host)) return null;
    const known = VIDEO_HOSTS.some(h => host === h || host.endsWith('.' + h));
    const ip = /^(?:\d+\.){3}\d+$/.test(host) || host.includes(':');
    const stream = /\.(?:mp4|m4v|mov|ogv|webm|m3u8?)$/i.test(u.pathname) && !ip && !host.endsWith('.localhost');
    if (!explicit && !raw.startsWith('//') && !known && !stream) return null;
    return candidate;
  } catch { return null; }
}
function extractShareInput(raw){
 const text=String(raw||'').trim(); if(!text||text.length>4096) throw new VideoResolverError('INVALID_URL','请输入有效的视频链接或分享文本');
 const matches=[...text.matchAll(URL_CANDIDATES)].filter(m => !m.index || /[\s，。！？：；()\[\]【】]/.test(text[m.index - 1]));
 const urls=matches.map(m=>normalizeUrlCandidate(m[0])).filter(Boolean);
 const valid=urls.filter(s=>{const u=new URL(s);return !(SHORT_LINK_HOSTS.has(u.hostname)&&u.pathname==='/');});
 if(!valid.length)throw new VideoResolverError('INVALID_URL','请输入完整的视频链接');
 const rawUrl=valid.find(s=>{const u=new URL(s);return detectPlatformByHost(u.hostname)||/\.(mp4|m4v|mov|ogv|webm|m3u8?)$/i.test(u.pathname);})||valid[0];
 const hintTitle=((/【([^】]+)】/.exec(text)||[])[1]||text.slice(0,matches[0]?.index||0)).replace(/[\x00-\x1f\x7f]/g,' ').replace(/\s+/g,' ').trim().slice(0,96);
 return {urls,rawUrl,hintTitle};
}
module.exports={extractShareInput};
