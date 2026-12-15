const https = require("node:https"),
  fs = require("node:fs"),
  assert = require("node:assert/strict");
const proxy = require("../ocr-proxy.cjs");
const srv = https.createServer(
  { cert: fs.readFileSync("../lan.crt"), key: fs.readFileSync("../lan.key") },
  (req, res) => proxy(req, res).catch(() => res.destroy()),
);
srv.listen(0, "127.0.0.1", async () => {
  try {
    const port = srv.address().port,
      origin = "https://127.0.0.1:" + port;
    const send = (path, png, source = origin, cuts = "[]") =>
      new Promise((resolve, reject) => {
        const req = https.request(
          origin + "/api/ocr/" + path,
          {
            method: png ? "POST" : "GET",
            rejectUnauthorized: false,
            headers: png
              ? {
                  "Content-Length": png.length,
                  "Content-Type": "image/png",
                  "X-Cuts": cuts,
                  Origin: source,
                }
              : {},
          },
          (r) => {
            let data = "";
            r.on("data", (c) => (data += c));
            r.on("end", () => resolve([r.statusCode, JSON.parse(data)]));
          },
        );
        req.on("error", reject);
        req.end(png);
      });
    const png = fs.readFileSync("studio/check/ink.png");
    assert.equal((await send("health"))[1].model, "UniMERNet Base");
    assert.equal(
      (await send("recognize", png, "https://invalid.example"))[0],
      403,
    );
    assert.equal((await send("recognize", png, origin, "[0]"))[0], 400);
    const [code, data] = await send("recognize", png);
    console.log(code, data);
    assert.equal(code, 200);
    assert.ok(data.lines[0]);
    console.log("HTTPS proxy PASS");
  } finally {
    srv.close();
  }
});
