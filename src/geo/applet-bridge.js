(() => {
  const defaultOrigin =
    location.protocol === "https:"
      ? "https://192.168.100.82:5443"
      : "http://127.0.0.1:5000";
  const basePrefix = location.pathname.startsWith("/ggb/") ? "/ggb" : "";
  const allowed = new Set(
    location.protocol === "https:"
      ? ["https://192.168.100.82:5443", "http://192.168.100.82:5080"]
      : ["http://127.0.0.1:5000", "http://192.168.100.82:5080"],
  );
  const qp = new URLSearchParams(location.search).get("p") || "";
  if (
    location.hostname === "127.0.0.1" &&
    /^http:\/\/127\.0\.0\.1:\d{1,5}$/.test(qp)
  ) {
    allowed.add(qp);
  }
  allowed.add(location.origin);
  let targetOrigin = allowed.has(qp) ? qp : defaultOrigin;
  const send = (type, data = {}) =>
    parent.postMessage({ type, ...data }, targetOrigin);
  let api,
    started = false;
  let timer,
    prior,
    stable,
    settling = false;
  function view() {
    try {
      const v = JSON.parse(api.getViewProperties(1));
      if (v.width > 0 && v.height > 0 && v.invXscale > 0 && v.invYscale > 0)
        return v;
    } catch {}
  }
  function resize(immediate = false) {
    if (!api) return;
    if (immediate === true) {
      clearTimeout(timer); prior = null; settling = false;
      requestAnimationFrame(() => { if (api) { api.setSize(innerWidth, innerHeight); stable = view(); } });
      return;
    }
    prior = prior || stable || view();
    settling = true;
    api.setSize(innerWidth, innerHeight);
    clearTimeout(timer);
    timer = setTimeout(() => {
      const v = view(),
        p = prior;
      prior = null;
      settling = false;
      stable = v;
      if (
        !api ||
        !v ||
        !p ||
        Math.abs(v.width - p.width) + Math.abs(v.height - p.height) < 3
      )
        return;
      const scale = Math.min(p.width, p.height) / Math.min(v.width, v.height);
      const cx = p.xMin + (p.width * p.invXscale) / 2,
        cy = p.yMin + (p.height * p.invYscale) / 2;
      const dx = (v.width * p.invXscale * scale) / 2,
        dy = (v.height * p.invYscale * scale) / 2;
      if ([cx, cy, dx, dy].every(Number.isFinite))
        api.setCoordSystem(cx - dx, cx + dx, cy - dy, cy + dy);
    }, 360);
  }
  const fail = (e) => send("error", { error: String(e?.message || e) });
  window.addEventListener("message", (ev) => {
    if (ev.source !== parent || !allowed.has(ev.origin)) return;
    targetOrigin = ev.origin;
    const { action, mode, source, local, format, compact, viewport } =
      ev.data || {};
    try {
      if (action === "init" && !started) {
        started = true;
        const s = document.createElement("script");
        s.src = local
          ? basePrefix + "/runtime/deployggb.js"
          : "https://www.geogebra.org/apps/deployggb.js";
        s.onerror = () => send("failed");
        s.onload = () => {
          try {
            send("loading");
            const a = new GGBApplet(
              {
                id: "mathGgb",
                appName: mode,
                language: "zh",
                country: "CN",
                width: innerWidth,
                height: innerHeight,
                showMenuBar: false,
                showToolBar: !compact,
                showAlgebraInput: !compact,
                showResetIcon: false,
                showToolBarHelp: false,
                enableShiftDragZoom: true,
                enableRightClick: true,
                enableLabelDrags: true,
                enableUndoRedo: true,
                allowStyleBar: true,
                useBrowserForJS: false,
                preventFocus: true,
                ...(source ? { ggbBase64: source } : {}),
                appletOnLoad: (instance) => {
                  api = instance;
                  let wait;
                  api.registerUpdateListener(() => {
                    if (!settling) stable = view();
                    if (compact) {
                      clearTimeout(wait);
                      wait = setTimeout(() => send("changed"), 180);
                    }
                  });
                  if (compact) {
                    try {
                      api.setPerspective(mode === "3d" ? "T" : "G");
                    } catch {}
                  }
                  stable = view();
                  resize();
                  if (compact && mode !== "3d" && viewport)
                    setTimeout(() => {
                      const {
                        xMin,
                        yMin,
                        width,
                        height,
                        invXscale,
                        invYscale,
                      } = viewport;
                      if (
                        !api ||
                        ![
                          xMin,
                          yMin,
                          width,
                          height,
                          invXscale,
                          invYscale,
                        ].every(Number.isFinite) ||
                        width <= 0 ||
                        height <= 0
                      )
                        return;
                      const cx = xMin + (width * invXscale) / 2,
                        cy = yMin + (height * invYscale) / 2;
                      const scale =
                        Math.max(
                          (width * invXscale) / innerWidth,
                          (height * invYscale) / innerHeight,
                        ) / 2;
                      if (scale > 0 && scale < 1e8)
                        api.setCoordSystem(
                          cx - innerWidth * scale,
                          cx + innerWidth * scale,
                          cy - innerHeight * scale,
                          cy + innerHeight * scale,
                        );
                    }, 680);
                  send("ready", {
                    version: api.getVersion(),
                    count: api.getObjectNumber(),
                  });
                },
              },
              true,
            );
            if (local)
              a.setHTML5Codebase(location.origin + basePrefix + "/runtime/web3d/", true);
            a.inject("app");
          } catch (e) {
            fail(e);
          }
        };
        document.head.appendChild(s);
      }
      if (!api) return;
      if (action === "reset") {
        if (["AG", "G", "T"].includes(ev.data.perspective)) { try { api.setPerspective(ev.data.perspective); } catch {} }
        if (typeof source === "string" && source) api.setBase64(source); else api.reset();
        resize(true);
        send("ready", { version: api.getVersion(), count: api.getObjectNumber(), reused: true });
      }
      if (action === "perspective") {
        if (["AG", "G", "T"].includes(ev.data.perspective)) { try { api.setPerspective(ev.data.perspective); } catch {} }
        resize(true);
      }
      if (action === "resize") resize();
      if (action === "plot") {
        const commands = ev.data.commands, expr = ev.data.expr;
        const safe = (s) => typeof s === "string" && s.length <= 500 &&
          !/(__proto__|constructor|prototype|[;{}\[\]"'\x60\\$])/i.test(s) &&
          /^(?:[a-zA-Z]\w*\(x\)\s*=\s*)?(?:sin|cos|tan|cot|sec|csc|asin|acos|atan|exp|ln|log|abs|sqrt|cbrt|pi|e|[xy 0-9+*/^().,=-])+$/.test(s);
        let success = false;
        if (commands !== undefined) {
          if (!Array.isArray(commands) || commands.length > 8 || !commands.length || !commands.every(safe)) throw Error("函数无法绘制，请检查表达式。");
          for (const command of commands) if (api.evalCommand(command)) success = true;
        } else if (safe(expr)) success = !!api.evalCommand(expr.includes("=") ? expr : "f(x)=" + expr);
        if (!success) throw Error("函数无法绘制，请检查表达式。");
      }
      if (action === "template") {
        if (ev.data.b64) {
          if (typeof ev.data.b64 !== "string" || !/^UEsDB[A-Za-z0-9+/]+=*$/.test(ev.data.b64) || ev.data.b64.length > 2000000) throw Error("构造文件不完整或过大。");
          api.setBase64(ev.data.b64); resize(true); return;
        }
        const list = {
          trig: ["A=Slider(0.5,4,0.1)", "w=Slider(0.5,4,0.1)", "SetValue(A,2)", "SetValue(w,1)", "f(x)=A*sin(w*x)"],
          tangent: ["f(x)=x^2", "a=Slider(-3,3,0.1)", "SetValue(a,1)", "P=(a,f(a))", "Tangent(P,f)"],
          ellipse: ["F_1=(-3,0)", "F_2=(3,0)", "c=Ellipse(F_1,F_2,5)", "P=Point(c)"],
          cone: ["Cone((0,0,0),(0,0,3),2)"],
          parabola: ["a=Slider(-4,4,0.1)", "SetValue(a,1)", "f(x)=a*x^2"],
          circle: ["O=(0,0)", "c=Circle(O,1)", "P=Point(c)", "Segment(O,P)"],
          triangle: ["A=(-3,-1)", "B=(3,-1)", "C=(1,3)", "Polygon(A,B,C)"],
          solid: ["A=(0,0,0)", "B=(2,0,0)", "Cube(A,B)"],
          area: [
            "b=Slider(0.1,4,0.1)",
            "SetValue(b,2)",
            "f(x)=x^2",
            "Integral(f,0,b)",
          ],
        };
        const commands = list[ev.data.name];
        if (!Array.isArray(commands)) throw Error("未知模板");
        for (const c of commands) {
          if (c.startsWith("SetValue")) {
            api.setValue(c[9], Number(c[11]));
            continue;
          }
          if (!api.evalCommand(c)) throw Error("请在空白构造中添加模板");
        }
      }
      if (action === "center") {
        const v = view();
        if (v) {
          clearTimeout(timer);
          prior = null;
          settling = false;
          const scale = 8 / Math.min(v.width, v.height);
          api.setCoordSystem(
            -v.width * scale,
            v.width * scale,
            -v.height * scale,
            v.height * scale,
          );
        }
      }
      if (action === "dispose") {
        api.remove();
        api = null;
      }
      if (action === "save" || action === "export" || action === "switch") {
        if (action === "export" && !api.getObjectNumber())
          throw Error("请先添加点、线或函数。");
        api.getBase64((b64) => {
          try {
            if (!b64) throw Error("构造保存失败");
            if (action !== "export") return send("source", { b64 });
            if (format === "svg")
              api.exportSVG((svg) =>
                svg
                  ? send("image", { format, svg, b64, viewport: view() })
                  : fail("当前视图不支持 SVG，请切换到绘图区或使用 PNG。"),
              );
            else
              send("image", {
                format,
                viewport: view(),
                png: api.getPNGBase64(2, true, 144),
                b64,
              });
          } catch (e) {
            fail(e);
          }
        });
      }
    } catch (e) {
      fail(e);
    }
  });
  window.addEventListener("resize", resize);
  send("boot");
})();
