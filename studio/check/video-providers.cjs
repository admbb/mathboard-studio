const pw = require("./base.cjs"),
  assert = require("node:assert/strict"),
  esbuild = require("esbuild"),
  fs = require("node:fs"),
  http = require("node:http"),
  os = require("node:os"),
  path = require("node:path"),
  { pathToFileURL } = require("node:url");

process.env.A4_DIST = process.env.A4_DIST || path.resolve("a4/preview-dist");
const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "video-providers-"));
process.env.A4_ROOMS_DIR = tmpDir;

const createA4Server = require("../../a4/server.cjs");
const { createVideoProxy, resolveVideoInput } = require("../video-proxy.cjs");

function mockResponse(status, body, headers = {}) {
  return {
    status,
    ok: status >= 200 && status < 300,
    headers: {
      get: (k) => {
        const key = Object.keys(headers).find(
          (x) => x.toLowerCase() === k.toLowerCase(),
        );
        return key ? headers[key] : null;
      },
    },
    body: { cancel: async () => {} },
    json: async () => (typeof body === "string" ? JSON.parse(body) : body),
    text: async () => (typeof body === "string" ? body : JSON.stringify(body)),
  };
}

function createMockUpstreamFetch() {
  return async (url) => {
    const u = new URL(url);
    if (u.hostname === "v.douyin.com" && u.pathname.includes("ssrf")) {
      return mockResponse(302, "", {
        Location: "http://127.0.0.1:5004/v1/calculate",
      });
    }
    if (u.hostname === "v.douyin.com" && u.pathname.includes("evil")) {
      return mockResponse(302, "", { Location: "https://evil.example.com/a" });
    }
    if (u.hostname === "v.douyin.com") {
      return mockResponse(302, "", {
        Location: "https://www.douyin.com/video/7146408143612028191",
      });
    }
    if (
      u.hostname === "open.douyin.com" &&
      u.pathname === "/api/douyin/v1/video/get_iframe_by_video"
    ) {
      const vid = u.searchParams.get("video_id");
      if (vid === "9999999999999999999") {
        return mockResponse(200, {
          err_no: 28003004,
          err_msg: "非公开视频",
          data: {},
        });
      }
      if (vid === "8888888888888888888") {
        return mockResponse(200, {
          err_no: 0,
          data: {
            iframe_code:
              '<iframe src=\\"https://evil.example.com/player/video?vid=1\\"></iframe>',
            video_title: "坏地址",
            video_width: 720,
            video_height: 1280,
          },
        });
      }
      return mockResponse(200, {
        err_no: 0,
        err_msg: "",
        data: {
          iframe_code:
            '<iframe width=\\"720\\" height=\\"1280\\" frameborder=\\"0\\" src=\\"https://open.douyin.com/player/video?vid=' +
            vid +
            '&autoplay=0\\" referrerpolicy=\\"unsafe-url\\" allowfullscreen></iframe>',
          video_title: "二次函数顶点公式精讲",
          video_width: 720,
          video_height: 1280,
        },
      });
    }
    if (u.hostname === "b23.tv") {
      return mockResponse(302, "", {
        Location: "https://www.bilibili.com/video/BV1xx411c7mD?p=2&t=18",
      });
    }
    if (u.hostname === "api.bilibili.com") {
      return mockResponse(200, {
        code: 0,
        data: {
          title: "B站数学专题讲解",
          duration: 320,
          pic: "http://i0.hdslb.com/bfs/archive/mock.jpg",
          dimension: { width: 1080, height: 1920, rotate: 0 },
        },
      });
    }
    if (u.hostname === "www.youtube.com" && u.pathname === "/oembed") {
      return mockResponse(200, {
        title: "YouTube Calculus Intro",
        width: 1280,
        height: 720,
        thumbnail_url: "https://i.ytimg.com/vi/dQw4w9WgXcQ/hqdefault.jpg",
      });
    }
    if (u.hostname === "vm.tiktok.com") {
      return mockResponse(302, "", {
        Location: "https://www.tiktok.com/@mathtutor/video/7234567890123456789",
      });
    }
    if (u.hostname === "www.tiktok.com" && u.pathname === "/oembed") {
      return mockResponse(200, {
        title: "TikTok Geometry Hack",
        width: 576,
        height: 1024,
        thumbnail_url: "https://p16-sign.tiktokcdn-us.com/mock.jpg",
      });
    }
    if (u.hostname === "vimeo.com" && u.pathname === "/api/oembed.json") {
      return mockResponse(200, {
        title: "Vimeo Linear Algebra",
        width: 1920,
        height: 1080,
        duration: 410,
        thumbnail_url: "https://i.vimeocdn.com/video/76979871.jpg",
      });
    }
    return mockResponse(404, { error: "unmocked: " + url });
  };
}

async function runUnitAndProxyTests(mockFetch) {
  const unitEntry = path.join(tmpDir, "unit-bundle.mjs");
  esbuild.buildSync({
    stdin: {
      contents: `
        export * from ${JSON.stringify(path.resolve("sdk/video/providers.ts"))};
        export * from ${JSON.stringify(path.resolve("sdk/video/security.ts"))};
        export { card } from ${JSON.stringify(path.resolve("sdk/core.ts"))};
        export * from ${JSON.stringify(path.resolve("sdk/media.ts"))};
      `,
      resolveDir: process.cwd(),
      loader: "ts",
    },
    bundle: true,
    format: "esm",
    platform: "browser",
    outfile: unitEntry,
  });

  // Provide minimal browser globals for unit test import in Node
  globalThis.location = {
    origin: "http://192.168.100.82:5080",
    protocol: "http:",
  };
  const sdk = await import(pathToFileURL(unitEntry).href);

  // 1. Parse all 8 platforms + share text
  const dy = sdk.parseVideoInput(
    "4.82 ufo:/ 【二次函数对称轴】 https://v.douyin.com/iRNBxyz1/ 复制此链接打开抖音",
  );
  assert.equal(dy.provider, "douyin");
  assert.equal(dy.isShortUrl, true);
  assert.equal(dy.isPortraitHint, true);
  assert.equal(dy.hintTitle, "二次函数对称轴");

  const dyFull = sdk.parseVideoInput(
    "https://www.douyin.com/video/7146408143612028191?modal_id=7146408143612028191",
  );
  assert.equal(dyFull.provider, "douyin");
  assert.equal(dyFull.videoId, "7146408143612028191");

  const biliShort = sdk.parseVideoInput("【高数导数】 https://b23.tv/abc123");
  assert.equal(biliShort.provider, "bilibili");
  assert.equal(biliShort.isShortUrl, true);

  const biliFull = sdk.parseVideoInput(
    "https://www.bilibili.com/video/BV1xx411c7mD?p=3&t=65",
  );
  assert.equal(biliFull.provider, "bilibili");
  assert.equal(biliFull.videoId, "BV1xx411c7mD");
  assert.equal(biliFull.page, 3);
  assert.equal(biliFull.startSeconds, 65);

  const ytShort = sdk.parseVideoInput("https://youtu.be/dQw4w9WgXcQ?t=1m5s");
  assert.equal(ytShort.provider, "youtube");
  assert.equal(ytShort.videoId, "dQw4w9WgXcQ");
  assert.equal(ytShort.startSeconds, 65);

  const ytShorts = sdk.parseVideoInput("https://www.youtube.com/shorts/abcdefghijk");
  assert.equal(ytShorts.provider, "youtube");
  assert.equal(ytShorts.isPortraitHint, true);

  const tt = sdk.parseVideoInput(
    "https://www.tiktok.com/@teacher/video/7234567890123456789",
  );
  assert.equal(tt.provider, "tiktok");
  assert.equal(tt.videoId, "7234567890123456789");

  const vm = sdk.parseVideoInput("https://vimeo.com/76979871/abcdef12");
  assert.equal(vm.provider, "vimeo");
  assert.equal(vm.videoId, "76979871");
  assert.equal(vm.vimeoHash, "abcdef12");

  assert.equal(sdk.parseVideoInput("https://cdn.example.com/a.mp4?x=1").provider, "mp4");
  assert.equal(sdk.parseVideoInput("https://cdn.example.com/a.webm").provider, "webm");
  assert.equal(sdk.parseVideoInput("https://cdn.example.com/live/s.m3u8?k=v").provider, "hls");

  // Capabilities matrix
  assert.equal(sdk.capabilitiesFor("hls").canCapture, true);
  assert.equal(sdk.capabilitiesFor("youtube").canCapture, false);
  assert.equal(sdk.capabilitiesFor("youtube").canReadProgress, true);
  assert.equal(sdk.capabilitiesFor("douyin").canCapture, false);
  assert.equal(sdk.capabilitiesFor("douyin").canReadProgress, false);

  // Security validation & whitelists
  for (const bad of [
    "javascript:alert(1)",
    "data:text/html,<script>",
    "file:///c:/video.mp4",
    "https://user:pass@www.youtube.com/watch?v=dQw4w9WgXcQ",
    "http://127.0.0.1:5000/a.mp4",
    "http://192.168.100.82:5080/a.mp4",
  ]) {
    assert.throws(() => sdk.validateVideoUrl(bad), "expected reject for " + bad);
  }
  assert.throws(() =>
    sdk.validateEmbedUrl("douyin", "https://evil.example.com/player/video?vid=1"),
  );
  assert.throws(() =>
    sdk.validateEmbedUrl("douyin", "https://open.douyin.com/other/path"),
  );
  const policy = sdk.iframeSecurityPolicy("douyin");
  assert.ok(!policy.sandbox.includes("allow-top-navigation"));
  assert.ok(policy.allow.includes("camera 'none'"));
  assert.ok(policy.allow.includes("display-capture 'none'"));

  // Portrait SVG card viewBox
  const portraitSvg = sdk.card({
    schemaVersion: 1,
    pluginVersion: 1,
    type: "video",
    title: "竖屏微课",
    url: "https://www.douyin.com/video/7146408143612028191",
    ink: ["M0,0L10,10Z"],
    video: {
      provider: "douyin",
      aspectRatio: 720 / 1280,
      canonicalUrl: "https://www.douyin.com/video/7146408143612028191",
    },
  });
  assert.ok(portraitSvg.includes('viewBox="0 0 540 960"'));
  assert.ok(portraitSvg.includes("竖屏视频"));

  // Server proxy tests (Douyin official API, unescaped iframe_code, SSRF block, other providers)
  const rDy = await resolveVideoInput(
    "https://v.douyin.com/mockok/",
    mockFetch,
  );
  assert.equal(rDy.ok, true);
  assert.equal(
    rDy.meta.embedUrl,
    "https://open.douyin.com/player/video?vid=7146408143612028191&autoplay=0",
  );
  assert.equal(rDy.meta.title, "二次函数顶点公式精讲");
  assert.equal(rDy.meta.width, 720);
  assert.equal(rDy.meta.height, 1280);

  const rDyPriv = await resolveVideoInput(
    "https://www.douyin.com/video/9999999999999999999",
    mockFetch,
  );
  assert.equal(rDyPriv.ok, false);
  assert.ok(rDyPriv.error.includes("非公开视频"));

  const rDyBadHost = await resolveVideoInput(
    "https://www.douyin.com/video/8888888888888888888",
    mockFetch,
  );
  assert.equal(rDyBadHost.ok, false);
  assert.ok(rDyBadHost.error.includes("安全校验"));

  await assert.rejects(() =>
    resolveVideoInput("https://v.douyin.com/ssrf/", mockFetch),
  );
  await assert.rejects(() =>
    resolveVideoInput("https://v.douyin.com/evil/", mockFetch),
  );

  const rBili = await resolveVideoInput("https://b23.tv/mock/", mockFetch);
  assert.equal(rBili.ok, true);
  assert.equal(rBili.meta.provider, "bilibili");
  assert.ok(rBili.meta.embedUrl.startsWith("https://player.bilibili.com/player.html?"));
  assert.equal(rBili.meta.title, "B站数学专题讲解");
  assert.ok(rBili.meta.aspectRatio < 0.9);

  const rYt = await resolveVideoInput("https://youtu.be/dQw4w9WgXcQ?t=12", mockFetch);
  assert.equal(rYt.ok, true);
  assert.equal(rYt.meta.provider, "youtube");
  assert.ok(rYt.meta.embedUrl.includes("enablejsapi=1"));

  const rTt = await resolveVideoInput("https://vm.tiktok.com/mock/", mockFetch);
  assert.equal(rTt.ok, true);
  assert.equal(rTt.meta.provider, "tiktok");
  assert.equal(rTt.meta.title, "TikTok Geometry Hack");

  const rVm = await resolveVideoInput("https://vimeo.com/76979871", mockFetch);
  assert.equal(rVm.ok, true);
  assert.equal(rVm.meta.provider, "vimeo");
  assert.equal(rVm.meta.title, "Vimeo Linear Algebra");

  // Quick real open.douyin.com API smoke probe (never fails suite if host offline; asserts valid structure when reachable)
  try {
    const liveRes = await resolveVideoInput(
      "https://www.douyin.com/video/7146408143612028191",
    );
    assert.equal(liveRes.meta?.provider, "douyin");
    console.log("1b. Live open.douyin.com get_iframe_by_video probe PASS:", liveRes.ok, liveRes.error || liveRes.meta?.embedUrl);
  } catch (e) {
    console.log("1b. Live open.douyin.com unreachable in sandbox:", e.message);
  }

  console.log("1. Video Provider unit & SSRF/proxy tests PASS");
}

async function setupPlayerRoutes(page) {
  await page.route(/^https:\/\/open\.douyin\.com\/player\/video.*/, (route) =>
    route.fulfill({
      contentType: "text/html; charset=utf-8",
      body: "<!doctype html><html><body><div id='dy-player'>Douyin Mock Player</div></body></html>",
    }),
  );
  await page.route(/^https:\/\/player\.bilibili\.com\/player\.html.*/, (route) =>
    route.fulfill({
      contentType: "text/html; charset=utf-8",
      body: "<!doctype html><html><body><div id='bili-player'>Bilibili Mock Player</div></body></html>",
    }),
  );
  await page.route(/^https:\/\/www\.youtube\.com\/embed\/.*/, (route) =>
    route.fulfill({
      contentType: "text/html; charset=utf-8",
      body: `<!doctype html><html><body>
        <div id="yt-player">YouTube Mock Player</div>
        <script>
          window.addEventListener("message", function(ev) {
            try {
              var m = typeof ev.data === "string" ? JSON.parse(ev.data) : ev.data;
              if (m && m.event === "command") window.__lastCmd = m;
            } catch {}
          });
          setTimeout(function() {
            window.parent.postMessage(JSON.stringify({ event: "onReady" }), "*");
            window.parent.postMessage(JSON.stringify({
              event: "infoDelivery",
              info: { currentTime: 23.5, duration: 120, playerState: 1 }
            }), "*");
          }, 120);
        </script>
      </body></html>`,
    }),
  );
  await page.route(/^https:\/\/cdn\.test\.invalid\/live\/.*\.m3u8.*/, (route) =>
    route.fulfill({
      contentType: "application/vnd.apple.mpegurl",
      headers: { "Access-Control-Allow-Origin": "*" },
      body: "#EXTM3U\n#EXT-X-VERSION:3\n#EXT-X-TARGETDURATION:2\n#EXTINF:2.0,\nseg0.ts\n#EXT-X-ENDLIST\n",
    }),
  );
  await page.route(/^https:\/\/cdn\.test\.invalid\/live\/seg0\.ts$/, (route) =>
    route.fulfill({ status: 404, body: "missing test ts" }),
  );
}

(async () => {
  const mockFetch = createMockUpstreamFetch();
  await runUnitAndProxyTests(mockFetch);

  const a4Server = createA4Server({ roomsDir: tmpDir, videoFetch: mockFetch });
  await new Promise((r) => a4Server.listen(0, "127.0.0.1", r));
  const a4Url = "http://127.0.0.1:" + a4Server.address().port;

  // Lightweight preview server for Infinite Canvas so tests don't require restarting 5000
  const boardVideoProxy = createVideoProxy({ fetchImpl: mockFetch });
  const mime = {
    html: "text/html; charset=utf-8",
    js: "text/javascript",
    css: "text/css",
    woff2: "font/woff2",
    woff: "font/woff",
    ttf: "font/ttf",
    png: "image/png",
    svg: "image/svg+xml",
    jpg: "image/jpeg",
    json: "application/json",
    webmanifest: "application/manifest+json",
  };
  const boardServer = http.createServer((req, res) => {
    const f = (req.url || "").split("?")[0].slice(1) || "index.html";
    if (f.startsWith("api/video/")) {
      return boardVideoProxy(req, res, "127.0.0.1:" + req.socket.localPort).catch(() =>
        res.destroy(),
      );
    }
    const candidates = [
      path.resolve("studio/preview", f),
      path.resolve("../usr/share/nginx/html", f),
    ];
    const hit = candidates.find((p) => fs.existsSync(p) && fs.statSync(p).isFile());
    if (!hit) return res.writeHead(404).end();
    const ext = path.extname(hit).slice(1);
    res.setHeader("Content-Type", mime[ext] || "application/octet-stream");
    fs.createReadStream(hit).pipe(res);
  });
  await new Promise((r) => boardServer.listen(0, "127.0.0.1", r));
  const boardUrl = "http://127.0.0.1:" + boardServer.address().port;

  const browser = await pw.chromium.launch({ channel: "chrome" });
  const ctxA4 = await browser.newContext({
    viewport: { width: 1280, height: 860 },
    acceptDownloads: true,
    locale: "zh-CN",
  });
  const ctxBoard = await browser.newContext({
    viewport: { width: 1280, height: 860 },
    acceptDownloads: true,
    locale: "zh-CN",
  });

  try {
    // Verify A4 /api/video/health
    const p = await ctxA4.newPage();
    p.setDefaultTimeout(12000);
    const errors = [];
    p.on("pageerror", (e) => errors.push("A4: " + e.message));
    await setupPlayerRoutes(p);
    await p.goto(a4Url + "/");
    await p.locator(".page").waitFor();

    const health = await p.evaluate(() =>
      fetch("/api/video/health").then((r) => r.json()),
    );
    assert.equal(health.ok, true);
    assert.ok(health.providers.includes("douyin"));
    assert.ok(health.providers.includes("hls"));
    assert.equal(await p.locator("input[type=file]").count(), 1);

    // 2. A4 Douyin share text -> portrait card -> Play/Write/Lock/Fullscreen -> page switch unmount -> export .excalidraw
    await p.getByRole("button", { name: "插入交互对象", exact: true }).click();
    await p
      .getByLabel("资源链接")
      .fill("6.82 复制打开抖音 https://v.douyin.com/mockok/ 看看讲解");
    await p.locator(".mo-detect").getByText("识别平台：抖音").waitFor();
    await p.getByRole("button", { name: "解析信息", exact: true }).click();
    await p.getByText("已识别 抖音 · 竖屏比例").waitFor();
    await p.getByRole("button", { name: "插入当前页", exact: true }).click();
    await p.locator(".mo-dialog").waitFor({ state: "detached" });

    // Card is portrait (< 0.9 aspectRatio)
    const imgBox = await p.locator(".stage svg.sheet image[x]").first().boundingBox();
    assert.ok(imgBox && imgBox.height > imgBox.width, "Douyin card should be portrait");

    // Interactive play mode & sandbox check
    await p.getByRole("button", { name: "交互", exact: true }).click();
    const iframe = p.locator(".mo-host iframe");
    await iframe.waitFor();
    const attrs = await iframe.evaluate((el) => ({
      src: el.src,
      sandbox: el.getAttribute("sandbox"),
      allow: el.getAttribute("allow"),
    }));
    assert.ok(attrs.src.startsWith("https://open.douyin.com/player/video"));
    assert.ok(!attrs.sandbox.includes("allow-top-navigation"));
    assert.ok(attrs.allow.includes("camera 'none'"));

    // Write mode makes iframe inert & allows ink overlay
    await p.getByRole("button", { name: "书写", exact: true }).click();
    assert.equal(await iframe.evaluate((el) => el.inert), true);
    const inkBox = await p.locator(".mo-ink").boundingBox();
    await p.mouse.move(inkBox.x + 25, inkBox.y + 40);
    await p.mouse.down();
    await p.mouse.move(inkBox.x + 120, inkBox.y + 80, { steps: 8 });
    await p.mouse.up();
    await p.locator(".mo-ink path[data-index]").waitFor({ state: "attached" });

    // Fullscreen -> Exit -> Export .excalidraw -> Page switch unmounts iframe
    await p.getByRole("button", { name: "全屏", exact: true }).click();
    await p.locator(".mo-box.mo-full").waitFor();
    await p.getByRole("button", { name: "退出", exact: true }).click();

    await p.locator(".mo-bar").getByText("更多").click();
    assert.equal(
      await p.getByRole("button", { name: "保存当前画面", exact: true }).count(),
      0,
      "Douyin must hide unsupported frame capture",
    );
    const [exDl] = await Promise.all([
      p.waitForEvent("download"),
      p.getByRole("button", { name: "导出 .excalidraw", exact: true }).click(),
    ]);
    const exJson = JSON.parse(fs.readFileSync(await exDl.path(), "utf8"));
    assert.equal(exJson.type, "excalidraw");
    assert.equal(exJson.version, 2);
    assert.equal(
      exJson.elements[0].link,
      "https://www.douyin.com/video/7146408143612028191",
    );
    assert.equal(
      Object.values(exJson.files)[0].mimeType,
      "image/svg+xml",
    );
    assert.equal(exJson.elements[0].customData.mathObject.video.provider, "douyin");

    // Capability adaptation in Douyin Video Notes (hides capture & progress bar)
    await p.getByRole("button", { name: "视频笔记", exact: true }).click();
    const vc = p.locator(".vc");
    await vc.waitFor();
    await vc.locator(".vc-badge").getByText("抖音").waitFor();
    assert.equal(await vc.getByRole("button", { name: "截图", exact: true }).count(), 0);
    assert.equal(await vc.getByRole("button", { name: "书签", exact: true }).count(), 0);
    assert.equal(await vc.locator(".vc-time").count(), 0);
    assert.equal(await vc.getByRole("button", { name: "批注", exact: true }).count(), 1);
    assert.equal(await vc.getByRole("button", { name: "外部打开", exact: true }).count(), 1);
    await vc.getByRole("button", { name: "关闭视频笔记", exact: true }).click();

    // Switching pages releases any active card player
    const r = await p.locator(".page").boundingBox();
    await p.getByRole("button", { name: "框选", exact: true }).click();
    await p.mouse.click(r.x + r.width / 2, r.y + r.height / 2);
    await p.getByRole("button", { name: "交互", exact: true }).click();
    await iframe.waitFor();
    await p.getByRole("button", { name: "插页", exact: true }).click();
    assert.equal(await p.locator(".mo-host iframe").count(), 0);

    // Private Douyin video displays official error + fallback link
    await p.getByRole("button", { name: "插入交互对象", exact: true }).click();
    await p.getByLabel("资源链接").fill("https://www.douyin.com/video/9999999999999999999");
    await p.getByRole("button", { name: "解析信息", exact: true }).click();
    await p.locator(".mo-dialog [role=alert]").getByText(/非公开视频/).waitFor();
    await p.locator(".mo-dialog [role=alert]").getByRole("button", { name: "外部打开原视频" }).waitFor();
    await p.getByRole("button", { name: "关闭", exact: true }).click();

    assert.deepEqual(errors, []);
    console.log("2. A4 Douyin E2E, portrait card, inert write, capability hiding, unmount & .excalidraw export PASS");

    // 3. Infinite Canvas E2E: single active playback (Bilibili -> YouTube stops Bilibili), YouTube progress + timestamp note, HLS lazy load
    const bp = await ctxBoard.newPage();
    bp.setDefaultTimeout(12000);
    const bErrors = [];
    bp.on("pageerror", (e) => bErrors.push("Board: " + e.message));
    await setupPlayerRoutes(bp);
    await bp.goto(boardUrl + "/");
    await bp.waitForSelector(".mb-head");

    // Paste-free / explicit insert Bilibili video #1
    await bp.getByRole("button", { name: "插入交互对象", exact: true }).click();
    await bp.getByLabel("资源链接").fill("https://b23.tv/mockbili");
    await bp.getByRole("button", { name: "插入当前页", exact: true }).click();
    await bp.locator(".mo-dialog").waitFor({ state: "detached" });

    // Activate Bilibili inline playback
    await bp.getByRole("button", { name: "交互", exact: true }).click();
    await bp.locator('.mo-host iframe[src*="player.bilibili.com"]').waitFor();

    // Insert YouTube video #2 & activate -> must stop Bilibili so only 1 iframe plays
    await bp.getByRole("button", { name: "插入交互对象", exact: true }).click();
    await bp.getByLabel("资源链接").fill("https://youtu.be/dQw4w9WgXcQ?t=12");
    await bp.getByRole("button", { name: "插入当前页", exact: true }).click();
    await bp.locator(".mo-dialog").waitFor({ state: "detached" });
    await bp.getByRole("button", { name: "交互", exact: true }).click();
    await bp.locator('.mo-host iframe[src*="youtube.com/embed"]').waitFor();
    assert.equal(await bp.locator(".mo-host iframe").count(), 1);

    // YouTube Video Notes: shows live postMessage progress, hides capture, inserts timestamp card
    await bp.getByRole("button", { name: "视频笔记", exact: true }).click();
    const bvc = bp.locator(".vc");
    await bvc.waitFor();
    await bvc.locator(".vc-badge").getByText("YouTube").waitFor();
    assert.equal(await bvc.getByRole("button", { name: "截图", exact: true }).count(), 0);
    await bvc.locator(".vc-time").getByText("00:23.500").waitFor();
    await bvc.getByRole("button", { name: "插入时间戳笔记", exact: true }).click();
    await bvc.getByText(/已插入时间戳笔记/).waitFor();
    await bvc.getByRole("button", { name: "关闭视频笔记", exact: true }).click();

    // HLS lazy hls.js chunk loading & friendly error fallback with external link
    await bp.getByRole("button", { name: "插入交互对象", exact: true }).click();
    await bp.getByLabel("资源链接").fill("https://cdn.test.invalid/live/stream.m3u8");
    await bp.locator(".mo-detect").getByText("HLS").waitFor();
    await bp.getByRole("button", { name: "插入当前页", exact: true }).click();
    await bp.locator(".mo-dialog").waitFor({ state: "detached" });
    await bp.getByRole("button", { name: "交互", exact: true }).click();
    await bp.locator(".mo-alert").getByRole("button", { name: "外部打开原视频" }).waitFor({ timeout: 10000 });

    assert.deepEqual(bErrors, []);
    console.log("3. Infinite Canvas single-playback, YouTube progress/timestamp card & HLS lazy hls.js fallback PASS");
    console.log("VIDEO PROVIDERS PASS");
  } finally {
    await ctxA4.close().catch(() => {});
    await ctxBoard.close().catch(() => {});
    await browser.close().catch(() => {});
    a4Server.close();
    boardServer.close();
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
})();
