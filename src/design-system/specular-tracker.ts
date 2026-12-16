export function installSpecularTracker(root: Document = document): () => void {
 const win = root.defaultView;
 if (!win) return () => {};
 const motion = win.matchMedia('(prefers-reduced-motion: reduce)');
 const transparency = win.matchMedia('(prefers-reduced-transparency: reduce)');
 let active: HTMLElement | null = null, frame = 0, x = 0, y = 0;
 const suspended = () => root.documentElement.dataset.writing === 'true' || root.documentElement.dataset.reducedTransparency === 'true' || motion.matches || transparency.matches;
 const clear = () => { if (frame) win.cancelAnimationFrame(frame); frame = 0; if (active) active.style.removeProperty('--spec-opacity'); active = null; };
 const update = () => { frame = 0; if (suspended() || !active) { clear(); return; } const r = active.getBoundingClientRect(); active.style.setProperty('--spec-x', (x-r.left)+'px'); active.style.setProperty('--spec-y', (y-r.top)+'px'); active.style.setProperty('--spec-opacity','1'); };
 const move = (event: PointerEvent) => { if (suspended()) return; const target = event.target instanceof Element ? event.target.closest<HTMLElement>('.glass-regular') : null; if (target !== active) { clear(); active = target; } if (!active) return; x = event.clientX; y = event.clientY; if (!frame) frame = win.requestAnimationFrame(update); };
 let listening = false;
 const sync = () => { if (suspended()) { clear(); if (listening) { root.removeEventListener('pointermove',move); listening = false; } } else if (!listening) { root.addEventListener('pointermove',move); listening = true; } };
 const observer = new MutationObserver(sync); observer.observe(root.documentElement,{attributes:true,attributeFilter:['data-writing','data-reduced-transparency']});
 root.addEventListener('pointerleave',clear); motion.addEventListener('change',sync); transparency.addEventListener('change',sync); sync();
 return () => { clear(); observer.disconnect(); root.removeEventListener('pointermove',move); root.removeEventListener('pointerleave',clear); motion.removeEventListener('change',sync); transparency.removeEventListener('change',sync); };
}
