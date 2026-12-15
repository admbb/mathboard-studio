const { pw, page } = require("./view.cjs"),
  assert = require("node:assert/strict"),
  fs = require("node:fs"),
  { PDFDocument } = require("pdf-lib");
(async () => {
  const b = await pw.chromium.launch({ channel: "chrome" });
  let p;
  try {
    for (const paper of [true, false]) {
      p = paper
        ? await b.newPage({
            viewport: { width: 1180, height: 820 },
            hasTouch: true,
            isMobile: true,
          })
        : await page(b);
      const errors = [];
      p.on("pageerror", (e) => {
        errors.push(e.message);
        console.log(e.message.slice(0, 150));
      });
      p.setDefaultTimeout(6000);
      if (paper) await p.goto("http://192.168.100.82:5080/");
      const click = (name, scope = p) =>
        scope.getByRole("button", { name, exact: true }).first().click();
      const vc = p.locator(".vc"),
        v = p.locator(".vc video");
      const button = (n) => click(n, vc);
      await click("插入交互对象");
      await p
        .getByLabel("本机资源")
        .setInputFiles(
          process.env.MB_VIDEO ||
            "D:/downloads/lesson_integer_solution_voiced.mp4",
        );
      await p
        .locator(".mo-dialog select")
        .first()
        .evaluate((el) => el.value);
      await p.getByText(/文件仅存放/).waitFor();
      await click("插入当前页");
      await click("视频笔记");
      await p.waitForFunction(
        () => document.querySelector(".vc video")?.readyState >= 2,
      );
      const [w, h, d] = await v.evaluate((v) => [
        v.videoWidth,
        v.videoHeight,
        v.duration,
      ]);
      console.log("media", paper, w, h, d, await v.boundingBox());
      await button("分镜与布局");
      await vc.locator("input[type=number]").first().fill("1.25");
      await button("定点截图");
      await vc.getByText(/已截取/).waitFor();
      await button("分镜与布局");
      await button("区域");
      const box = await v.boundingBox();
      await p.mouse.move(box.x + 0.2 * box.width, box.y + 0.2 * box.height);
      await p.mouse.down();
      await p.mouse.move(box.x + 0.7 * box.width, box.y + 0.7 * box.height, {
        steps: 6,
      });
      await p.mouse.up();
      await button("暂停截图");
      await button("清除区域");
      await button("批注");
      await p.mouse.move(box.x + 0.2 * box.width, box.y + 0.2 * box.height);
      await p.mouse.down();
      await p.mouse.move(box.x + 0.6 * box.width, box.y + 0.5 * box.height, {
        steps: 6,
      });
      await p.mouse.up();
      await vc
        .locator(".mo-ink path[data-index]")
        .waitFor({ state: "attached" });
      await button("局部擦");
      await p.mouse.move(box.x + 0.4 * box.width, box.y + 0.15 * box.height);
      await p.mouse.down();
      await p.mouse.move(box.x + 0.4 * box.width, box.y + 0.65 * box.height, {
        steps: 12,
      });
      await p.mouse.up();
      await p.waitForFunction(
        () =>
          document
            .querySelector(".vc path[data-index]")
            ?.getAttribute("d")
            .split("M").length > 2,
      );
      await button("撤回");
      await button("套索");
      await p.mouse.move(box.x + 0.1 * box.width, box.y + 0.1 * box.height);
      await p.mouse.down();
      for (const [x, y] of [
        [0.8, 0.1],
        [0.8, 0.8],
        [0.1, 0.8],
        [0.1, 0.1],
      ])
        await p.mouse.move(box.x + x * box.width, box.y + y * box.height, {
          steps: 4,
        });
      await p.mouse.up();
      await vc.getByText("拖动以移动选中笔迹").waitFor();
      await p.mouse.move(box.x + 0.3 * box.width, box.y + 0.3 * box.height);
      await p.mouse.down();
      await p.mouse.move(box.x + 0.35 * box.width, box.y + 0.4 * box.height, {
        steps: 6,
      });
      await p.mouse.up();
      await button("撤回");
      await button("结束");
      await button("历史 2");
      for (const i of [0, 1]) {
        const dl = p.waitForEvent("download");
        await vc.getByText("PNG", { exact: true }).nth(i).click();
        const buf = fs.readFileSync(await (await dl).path());
        const width = buf.readUInt32BE(16),
          height = buf.readUInt32BE(20);
        console.log("png", width, height, buf.length);
        assert.ok(
          Math.abs(width - w / (i + 1)) < 10 &&
            Math.abs(height - h / (i + 1)) < 10 &&
            buf.length > 1000,
        );
      }
      await button("历史 2");
      await button("分镜与布局");
      if (paper) await vc.getByLabel("插入方式").selectOption("new");
      await button("截入笔记");
      await vc.getByText(/已插入/).waitFor();
      if (paper) await p.getByText("2 / 2", { exact: true }).waitFor();
      if (paper) {
        const a = await p.locator(".page").boundingBox();
        await p.mouse.move(a.x + a.width * 0.3, a.y + a.height * 0.2);
        await p.mouse.down();
        await p.mouse.move(a.x + a.width * 0.7, a.y + a.height * 0.24, {
          steps: 15,
        });
        await p.mouse.up();
        assert.equal(await p.locator(".stage path").count(), 1);
        await click("撤销");
        assert.equal(await p.locator(".stage path").count(), 0);
        await click("重做");
        assert.equal(await p.locator(".stage path").count(), 1);
      }
      await p.screenshot({
        path: "studio/check/vc-" + (paper ? "a4" : "board") + ".png",
      });
      await button("关闭视频笔记");
      await p.waitForTimeout(1500);
      await p.reload();
      if (paper) {
        await click("框选");
        const im = p.locator('.stage image[href^="data:image/png"]').last();
        const rect = await im.boundingBox();
        await p.mouse.click(rect.x + rect.width / 2, rect.y + rect.height / 2);
      } else {
        await p.waitForSelector(".mb-head");
        await p.evaluate(() => {
          const e = __mathBoard
            .getSceneElements()
            .find((e) => e.customData?.videoFrame);
          __mathBoard.updateScene({
            appState: { selectedElementIds: { [e.id]: true } },
          });
        });
      }
      await p.locator(".vc-return button").first().click();
      await p.waitForFunction(
        () =>
          Math.abs(document.querySelector(".vc video")?.currentTime - 1.25) <
          0.02,
      );
      await button("历史 3");
      await vc.getByText(/关联笔记/).waitFor();
      if (paper) {
        await click("上一页");
        await p.getByText("1 / 2", { exact: true }).waitFor();
        await vc.getByRole("button", { name: /第 2 页/ }).click();
        await p.getByText("2 / 2", { exact: true }).waitFor();
        await button("历史 3");
      }
      const exported = p.waitForEvent("download");
      await button("导出交互 HTML");
      const html = fs.readFileSync(await (await exported).path(), "utf8");
      assert.ok(
        html.includes('data-time="1.25"') && html.includes("data:image/png"),
      );
      if (paper) {
        await button("分镜与布局");
        await vc.getByLabel("插入方式").selectOption("pairs");
        await vc.locator("input[type=number]").nth(2).fill("2");
        const batchStart = Date.now();
        await button("从当前定时截取");
        await buttonReady();
        console.log("batch 2 elapsed ms", Date.now() - batchStart);
        async function buttonReady() {
          await vc.getByText("历史 5", { exact: true }).waitFor();
        }
        const checks = vc.locator("input[type=checkbox]");
        await checks.nth(3).check();
        await checks.nth(4).check();
        await button("插入所选 2");
        await p.getByText("3 / 3", { exact: true }).waitFor();
        await p.setViewportSize({ width: 820, height: 1180 });
        await p.waitForTimeout(450);
        await p.screenshot({ path: "studio/check/vc-portrait.png" });
      }

      await button("关闭视频笔记");
      if (paper) {
        const dl = p.waitForEvent("download", { timeout: 30000 });
        await click("导出 PDF");
        const pdf = await PDFDocument.load(
          fs.readFileSync(await (await dl).path()),
        );
        assert.equal(pdf.getPageCount(), 3);
      }
      if (!paper) {
        const id = await p.evaluate(
          () =>
            __mathBoard.getSceneElements().find((e) => e.customData?.videoFrame)
              .customData.videoFrame.clip.asset,
        );
        await p.evaluate(async (id) => {
          const db = await new Promise((ok, no) => {
            const r = indexedDB.open("keyval-store");
            r.onsuccess = () => ok(r.result);
            r.onerror = () => no(r.error);
          });
          const tx = db.transaction("keyval", "readwrite");
          const store = tx.objectStore("keyval");
          const k = "mo:file:" + id;
          const r = store.get(k);
          await new Promise((ok, no) => {
            r.onsuccess = () => {
              if (!r.result) return no(Error("source missing before test"));
              store.delete(k);
            };
            tx.oncomplete = ok;
            tx.onerror = () => no(tx.error);
          });
          db.close();
        }, id);
        await p.reload();
        await p.waitForSelector(".mb-head");
        const width = await p.evaluate(async () => {
          const frame = __mathBoard
            .getSceneElements()
            .find((e) => e.customData?.videoFrame);
          const im = new Image();
          im.src = __mathBoard.getFiles()[frame.fileId].dataURL;
          await im.decode();
          return im.naturalWidth;
        });
        assert.equal(width, w);
        console.log("independent PNG after deleting test video PASS", width);
      }
      assert.deepEqual(errors, []);
      console.log("PASS", paper);
      await p.close();
    }
  } catch (e) {
    console.log(String(e).slice(0, 620));
    console.log((await p.locator("body").innerText()).slice(-460));
    await p.screenshot({ path: "studio/check/video-error.png" });
    process.exitCode = 1;
  } finally {
    await b.close();
  }
})();
