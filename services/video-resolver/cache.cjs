function createResolverCache(opts = {}) {
 const defaults = {shortUrl:900000, metadata:1800000, cover:3600000, playback:600000};
 const pools = Object.fromEntries(Object.keys(defaults).map(name => [name, new Map()]));
 const ttl = {...defaults, ...opts.ttl}; const max = Math.max(1, opts.maxEntries || 500); let hits = 0, misses = 0;
 function pool(name) { if (!pools[name]) throw Error('Unknown cache namespace'); return pools[name]; }
 return {
  get(name, key) { const p = pool(name), v = p.get(key); if (!v || v.until <= Date.now()) { p.delete(key); misses++; return undefined; } hits++; return v.value; },
  set(name, key, value) { const p = pool(name); if (name === 'playback' && /(?:[?&]|%3[fF]|%26)(?:expires|signature|auth_key|x-expires)=/i.test(typeof value === 'string' ? value : JSON.stringify(value))) return false; p.delete(key); while (p.size >= max) p.delete(p.keys().next().value); p.set(key, {value, until:Date.now() + ttl[name]}); return true; },
  clear(name) { if (name) pool(name).clear(); else Object.values(pools).forEach(p => p.clear()); },
  stats() { return {hits, misses, sizes:Object.fromEntries(Object.entries(pools).map(([k,v]) => [k,v.size]))}; }
 };
}
module.exports = {createResolverCache};
