const {PLATFORM_CONFIGS}=require('../platforms.cjs');
const {resolveRedirects}=require('../redirect.cjs');
const external=()=>({type:'external',embedUrl:null,playable:false});
function makeAdapter(id){
 const config=PLATFORM_CONFIGS.find(p=>p.id===id);
 function parseVideoId(input){const u=new URL(input),p=u.pathname;let m;
  if(id==='douyin')return (/\/(?:video|note)\/(\d+)/.exec(p)||/\/share\/video\/(\d+)/.exec(p)||[])[1]||u.searchParams.get('modal_id')||u.searchParams.get('vid')||null;
  if(id==='bilibili')return (/\/(BV[\da-z]{10}|av\d+)/i.exec(p)||[])[1]||u.searchParams.get('bvid')||(u.searchParams.get('aid')?'av'+u.searchParams.get('aid'):null);
  if(id==='kuaishou')return (/\/(?:short-video|fw\/photo)\/([^/]+)/.exec(p)||[])[1]||u.searchParams.get('photoId');
  if(id==='xiaohongshu')return (/\/(?:explore|discovery\/item)\/([^/]+)/.exec(p)||[])[1]||null;
  if(id==='youtube')return (u.hostname==='youtu.be'?p.split('/')[1]:(/\/(?:shorts|live|embed)\/([^/]+)/.exec(p)||[])[1]||u.searchParams.get('v'))||null;
  if(id==='tiktok')return (/\/(?:video|v|embed\/v2|player\/v1)\/(\d+)/.exec(p)||[])[1]||null;
  if(id==='vimeo')return (/\/(?:video\/)?(\d+)/.exec(p)||[])[1]||null;return null;
 }
 return {platformId:id,displayName:config.displayName,match(input){try{const h=new URL(input).hostname;return [...config.shortHosts,...config.pageHosts].includes(h);}catch{return false;}},
 detectUrlType(input){const u=new URL(input);if(config.shortHosts.includes(u.hostname.toLowerCase()))return 'SHORT_URL';if(id==='xiaohongshu'||id==='douyin'&&/\/note\//.test(u.pathname))return 'NOTE_URL';if(/\/(?:live)\//.test(u.pathname))return 'LIVE_URL';if(/\/(?:embed|player)\//.test(u.pathname))return 'EMBED_URL';if(parseVideoId(input))return 'VIDEO_URL';return config.shortHosts.includes(u.hostname)?'SHORT_URL':'UNKNOWN_URL';},
 resolveShortUrl(input,ctx={}){return resolveRedirects(input,ctx);},parseVideoId,
 async fetchMetadata(input,ctx={}){return require('./metadata.cjs').fetchMetadata(id,input,parseVideoId(input),ctx);},
 buildPlayback(input,meta={}){const u=new URL(input),vid=parseVideoId(input);if(!vid||['kuaishou','xiaohongshu','wechat_channels'].includes(id)||id==='douyin'&&/\/note\//.test(u.pathname))return external();let url=null;
 if(id==='douyin')url=meta.embedUrl||null;
 if(id==='bilibili'){const q=new URLSearchParams();q.set(/^av/i.test(vid)?'aid':'bvid',vid.replace(/^av/i,''));q.set('page',u.searchParams.get('p')||'1');q.set('high_quality','1');q.set('danmaku','0');q.set('autoplay','0');if(u.searchParams.get('t'))q.set('t',u.searchParams.get('t'));url='https://player.bilibili.com/player.html?'+q;}
 if(id==='youtube')url='https://www.youtube.com/embed/'+encodeURIComponent(vid)+'?enablejsapi=1&rel=0&modestbranding=1&playsinline=1'+(u.searchParams.get('t')?'&start='+encodeURIComponent(u.searchParams.get('t')):'');
 if(id==='tiktok')url='https://www.tiktok.com/player/v1/'+vid+'?rel=0';
 if(id==='vimeo')url='https://player.vimeo.com/video/'+vid+'?api=1&dnt=1'+(u.searchParams.get('h')?'&h='+encodeURIComponent(u.searchParams.get('h')):'');
 return url?{type:'iframe',embedUrl:url,playable:true}:external();}
 };
}
module.exports={makeAdapter};

