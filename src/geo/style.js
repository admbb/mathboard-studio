export default `
body.ggb-split #root{width:48%!important;max-width:48vw!important}
body.ggb-split #root>.excalidraw{width:100%!important}
.gg-layer{position:fixed;inset:0;z-index:999;background:#17163061;display:grid;place-items:center;color:var(--ink);font:14px/1.4 "Microsoft YaHei",sans-serif}
.gg-layer *{box-sizing:border-box}
.gg-layer.split{left:48%;background:transparent}
.gg-shell{display:flex;flex-direction:column;background:var(--bg);width:min(96vw,1500px);height:94dvh;border-radius:14px;overflow:hidden;box-shadow:0 5px 35px #18163830;border:1px solid var(--line)}
.gg-layer:not(.modal) .gg-shell{width:100%;height:100dvh;border-radius:0}
.gg-bar{display:flex;align-items:center;gap:6px;padding:8px 10px;flex-wrap:wrap;border-bottom:1px solid var(--line)}
.gg-layer button,.gg-layer select{color:var(--ink);background:var(--bg);border:1px solid var(--line);border-radius:8px;cursor:pointer;font:inherit;min-height:36px;padding:5px 10px}
.gg-layer button:disabled{opacity:.5;cursor:default}
.gg-layer button:hover{border-color:var(--accent)}
.gg-layer button.hot{background:var(--accent);color:white;border-color:var(--accent)}
.gg-stage{flex:1;min-height:0;position:relative;background:white}
.gg-stage iframe{border:0;width:100%;height:100%;display:block}
.gg-wait{position:absolute;inset:0;display:flex;justify-content:center;align-items:center;flex-wrap:wrap;align-content:center;gap:12px;background:var(--bg);padding:15px}
.gg-foot{padding:6px 12px;display:flex;justify-content:space-between;align-items:center;gap:8px;flex-wrap:wrap;color:var(--muted);font-size:12px}
.gg-layer a{color:var(--accent)}
.gg-error{padding:7px 12px;color:var(--warn);overflow-wrap:anywhere}
.gg-layer .grow{margin-left:auto}
@media(max-width:900px),(pointer:coarse){.gg-layer button,.gg-layer select{min-height:42px;padding:6px 9px}.gg-bar{gap:4px;padding:5px}.gg-shell{width:99vw;height:99dvh}.gg-layer{font-size:13px}}
@media(max-width:660px){.gg-shell{width:100vw;height:100dvh;border-radius:0}.gg-foot{font-size:11px}.gg-label{display:none}}
`
