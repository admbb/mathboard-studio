const adapters=['douyin','bilibili','kuaishou','xiaohongshu','youtube','tiktok','vimeo','wechat'].map(name=>require('./'+name+'.cjs'));
module.exports={adapters,findAdapter:input=>adapters.find(a=>a.match(input))||null};
