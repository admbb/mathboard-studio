const {VideoResolverError}=require('./errors.cjs');
const {detectPlatformByHost,SHORT_LINK_HOSTS}=require('./platforms.cjs');
function extractShareInput(raw){
 const text=String(raw||'').trim(); if(!text||text.length>4096) throw new VideoResolverError('INVALID_URL','请输入有效的视频链接或分享文本');
 const matches=[...text.matchAll(/https?:\/\/[^\s<>"'`\u3000-\u303f\uff00-\uffef\[\]{}]+/gi)];
 const urls=[]; for(const m of matches){const s=m[0].replace(/[.,;:!?'"\])}>，。！？；：”’】》]+$/g,''); try{const u=new URL(s);if(u.hostname&&!u.username&&!u.password)urls.push(u.href);}catch{}}
 const valid=urls.filter(s=>{const u=new URL(s);return !(SHORT_LINK_HOSTS.has(u.hostname)&&u.pathname==='/');});
 if(!valid.length)throw new VideoResolverError('INVALID_URL','请输入完整的视频链接');
 const rawUrl=valid.find(s=>{const u=new URL(s);return detectPlatformByHost(u.hostname)||/\.(mp4|m4v|mov|ogv|webm|m3u8?)$/i.test(u.pathname);})||valid[0];
 const hintTitle=((/【([^】]+)】/.exec(text)||[])[1]||text.slice(0,matches[0]?.index||0)).replace(/[\x00-\x1f\x7f]/g,' ').replace(/\s+/g,' ').trim().slice(0,96);
 return {urls,rawUrl,hintTitle};
}
module.exports={extractShareInput};
