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
.gg-wait{transition:opacity .15s ease;pointer-events:none;position:absolute;inset:0;display:flex;justify-content:center;align-items:center;flex-wrap:wrap;align-content:center;gap:12px;background:var(--bg);padding:15px}
.gg-wait button,.gg-wait a{pointer-events:auto}
.gg-foot{padding:6px 12px;display:flex;justify-content:space-between;align-items:center;gap:8px;flex-wrap:wrap;color:var(--muted);font-size:12px}
.gg-layer a{color:var(--accent)}
.gg-error{padding:7px 12px;color:var(--warn);overflow-wrap:anywhere}
.gg-layer .grow{margin-left:auto}
.gg-tpl-drawer{position:absolute;z-index:5;inset:48px 10px 10px auto;width:min(720px,calc(100% - 20px));overflow:auto;padding:16px;background:var(--bg);color:var(--ink);border:1px solid var(--line);border-radius:12px;box-shadow:0 8px 28px #0004}
.gg-shell{position:relative}.gg-tpl-drawer header,.gg-tpl-head,.gg-tpl-bar,.gg-tpl-actions,.gg-tpl-save,.gg-tpl-chips,.gg-tpl-drawer nav{display:flex;align-items:center;gap:8px;flex-wrap:wrap}.gg-tpl-drawer header{justify-content:space-between}.gg-tpl-drawer h2{font-size:18px;margin:0}.gg-tpl-actions{margin:12px 0}.gg-tpl-actions form{display:flex;gap:6px;flex-wrap:wrap;align-items:center}.gg-tpl-drawer input{min-height:36px;padding:6px 9px;color:var(--ink);background:var(--bg);border:1px solid var(--line);border-radius:7px}.gg-tpl-drawer nav{margin-bottom:12px}.gg-tpl-drawer [aria-pressed=true]{border-color:var(--accent);color:var(--accent)}.gg-tpl-card{border:1px solid var(--line);border-radius:10px;padding:12px}.gg-tpl-card h3{font-size:15px;margin:6px 0}.gg-tpl-card p,.gg-tpl-card span{font-size:12px;color:var(--muted)}.gg-tpl-card button{margin:3px}.gg-tpl-grid{gap:10px}@media(max-width:560px){.gg-tpl-grid{grid-template-columns:1fr!important}.gg-tpl-drawer{inset:44px 4px 4px;width:calc(100% - 8px)}}
@media(max-width:900px),(pointer:coarse){.gg-layer button,.gg-layer select{min-height:42px;padding:6px 9px}.gg-bar{gap:4px;padding:5px}.gg-shell{width:99vw;height:99dvh}.gg-layer{font-size:13px}}
@media(max-width:660px){.gg-shell{width:100vw;height:100dvh;border-radius:0}.gg-foot{font-size:11px}.gg-label{display:none}}

.gg-shell,.gg-box,.gg-sheet,.gg-tpl-drawer{background:#fff;color:#1c1c1e;border:1px solid rgba(60,60,67,.14);border-radius:16px;box-shadow:0 14px 40px rgba(15,23,42,.14)}
.gg-layer:not(.modal) .gg-shell{border-radius:0}
.gg-bar,.gg-foot{background:#f8fafc;border-color:rgba(60,60,67,.14)}
.gg-tpl-card{background:#fff;border:1px solid rgba(60,60,67,.14);border-radius:8px}
:is(.gg-layer,.gg-box,.gg-sheet,.a4-geo-mini) button{height:32px;min-height:32px;padding:0 11px;border-radius:8px;font:500 13px/1 sans-serif;display:inline-flex;align-items:center;justify-content:center;gap:5px;cursor:pointer;transition:background .15s ease,border-color .15s ease,color .15s ease;background:#fff;color:#1c1c1e;border:1px solid rgba(60,60,67,.16)}
:is(.gg-layer,.gg-box,.gg-sheet,.a4-geo-mini) button:hover{background:rgba(15,23,42,.055);border-color:rgba(60,60,67,.24)}
:is(.gg-layer,.gg-box,.gg-sheet,.a4-geo-mini) button:is(.on,.active,[aria-pressed="true"]){background:#e8f1fd;color:#0062ce;border:1px solid #c5dcfa;font-weight:600}
:is(.gg-layer,.gg-box,.gg-sheet,.a4-geo-mini) button:is(.hot,.primary,.gg-primary),.gg-tpl-actions form button{background:#0071ec;color:#fff;border:1px solid #0071ec;font-weight:600}
:is(.gg-layer,.gg-box,.gg-sheet,.a4-geo-mini) button:is(.hot,.primary,.gg-primary):hover,.gg-tpl-actions form button:hover{background:#005ec4}
:is(.gg-layer,.gg-box,.gg-sheet,.a4-geo-mini) button.danger{background:#fef2f2;color:#c81e1e;border:1px solid #fecaca}
:is(.gg-layer,.gg-box,.gg-sheet,.a4-geo-mini) :is(input:not([type="file"]):not([type="checkbox"]),select){height:32px;min-height:32px;border-radius:8px;border:1px solid rgba(60,60,67,.18);background:#fff;color:#1c1c1e;padding:0 10px;font-size:13px}
:is(.gg-layer,.gg-box,.gg-sheet,.a4-geo-mini) :is(input,select):focus{outline:none;border-color:#0071ec;box-shadow:0 0 0 3px rgba(0,113,236,.14)}
:is(:root[data-theme="dark"],body.mb[data-theme="dark"]) :is(.gg-shell,.gg-box,.gg-sheet,.gg-tpl-drawer,.gg-tpl-card){background:#1c1c1e;color:#f5f5f7;border-color:rgba(255,255,255,.12)}
:is(:root[data-theme="dark"],body.mb[data-theme="dark"]) :is(.gg-bar,.gg-foot){background:#242428;border-color:rgba(255,255,255,.12)}
:is(:root[data-theme="dark"],body.mb[data-theme="dark"]) :is(.gg-layer,.gg-box,.gg-sheet,.a4-geo-mini) :is(button,input:not([type="file"]):not([type="checkbox"]),select){background:#242428;color:#f5f5f7;border-color:rgba(255,255,255,.16)}
:is(:root[data-theme="dark"],body.mb[data-theme="dark"]) :is(.gg-layer,.gg-box,.gg-sheet,.a4-geo-mini) button:hover{background:#34343a;border-color:rgba(255,255,255,.24)}
:is(:root[data-theme="dark"],body.mb[data-theme="dark"]) :is(.gg-layer,.gg-box,.gg-sheet,.a4-geo-mini) button:is(.on,.active,[aria-pressed="true"]){background:#173657;color:#a6ceff;border-color:#315e8e}
:is(:root[data-theme="dark"],body.mb[data-theme="dark"]) :is(.gg-layer,.gg-box,.gg-sheet,.a4-geo-mini) button:is(.hot,.primary,.gg-primary),:is(:root[data-theme="dark"],body.mb[data-theme="dark"]) .gg-tpl-actions form button{background:#0071ec;color:#fff;border-color:#0071ec}
:is(:root[data-theme="dark"],body.mb[data-theme="dark"]) :is(.gg-layer,.gg-box,.gg-sheet,.a4-geo-mini) button.danger{background:#491e20;color:#ffb4b4;border-color:#824045}
`
