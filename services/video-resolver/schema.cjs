function validateResolveResponse(p){
 if(!p||typeof p!=='object'||typeof p.success!=='boolean'||typeof p.ok!=='boolean'||!['resolved','partial','failed','restricted'].includes(p.status))return false;
 for(const key of ['platform','urlType','originalUrl','resolvedUrl','canonicalUrl','videoId','errorCode','error'])if(p[key]!==null&&typeof p[key]!=='string')return false;
 if(!p.metadata||typeof p.metadata!=='object'||!p.playback||!Array.isArray(p.hops)||typeof p.cached!=='boolean'||typeof p.resolvedAt!=='string'||Number.isNaN(Date.parse(p.resolvedAt)))return false;
 for(const key of ['title','coverUrl','author','authorAvatar','publishedAt','platformName'])if(p.metadata[key]!==null&&typeof p.metadata[key]!=='string')return false;
 if(p.metadata.duration!==null&&typeof p.metadata.duration!=='number')return false;
 const b=p.playback;if(!['iframe','external','direct'].includes(b.type)||typeof b.playable!=='boolean'||(b.embedUrl!==null&&typeof b.embedUrl!=='string'))return false;
 if(p.thumbnail!==undefined){const t=p.thumbnail;if(!t || typeof t!=='object' || !['cached','failed'].includes(t.cacheState))return false;for(const k of ['originalCoverUrl','dataUrl','mimeType','sha256','fetchedAt','expiresAt','source'])if(t[k]!==null&&typeof t[k]!=='string')return false;for(const k of ['width','height','bytes'])if(t[k]!==null&&(!Number.isFinite(t[k])||t[k]<0))return false;if(t.sha256!==null&&!/^[a-f0-9]{64}$/.test(t.sha256))return false;}
 return true;
}
module.exports={validateResolveResponse};


