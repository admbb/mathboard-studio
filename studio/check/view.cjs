const pw = require("./base.cjs");
async function page(b, w = 1440, h = 900, touch = false) {
  const p = await b.newPage({
    serviceWorkers: process.env.LIVE ? "allow" : "block",
    locale: "zh-CN",
    viewport: { width: w, height: h },
    hasTouch: touch,
    isMobile: touch,
    ignoreHTTPSErrors: true,
  });
  p.setDefaultTimeout(6500);
  p.on("response", (r) => {
    if (r.status() >= 400)
      console.log(
        r.status(),
        new URL(r.url()).pathname.replace(/(scenes|rooms)\/.*/, "$1/…"),
      );
  });
  p.on("pageerror", (e) => console.error(e.message.slice(0, 200)));
  p.on("console", (m) => {
    if (m.type() === "error" && !m.text().includes("unload"))
      console.log(m.text().slice(0, 160));
  });
  if (!process.env.LIVE)
    await p.route(
      /^http:\/\/127.0.0.1:5000\/(?:$|assets\/(?:mb\/|index-CAT))/,
      (r) =>
        r.fulfill({
          path:
            "studio/preview" +
            (new URL(r.request().url()).pathname === "/"
              ? "/index.html"
              : new URL(r.request().url()).pathname),
        }),
    );
  await p.goto(process.env.LIVE || "http://127.0.0.1:5000/", {
    waitUntil: "domcontentloaded",
  });
  await p.waitForSelector(".mb-head");
  p.btn = (n) =>
    p
      .locator('#excalimath button[aria-label="' + n + '"]')
      .first()
      .click();
  p.snap = async (n) => {
    await p.waitForTimeout(420);
    await p.screenshot({ path: "studio/check/" + n + ".png" });
  };
  return p;
}
module.exports = { page, pw };
if (require.main === module)
  (async () => {
    const b = await pw.chromium.launch({ channel: "chrome" });
    try {
      await Promise.all(
        [
          [1440, 900],
          [820, 1180],
          [390, 844],
        ].map(async ([w, h]) => {
          const p = await page(b, w, h, w < 1000);
          await p.snap("home" + w);
          await p
            .btn("数学研究")
            .catch(() => p.selectOption(".mb-modeSelect", "1"));
          await p.snap("math" + w);
        }),
      );
    } finally {
      await b.close();
    }
  })();
