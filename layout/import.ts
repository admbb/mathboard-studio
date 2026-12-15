import { createImageElement } from "../src/core/elementFactory";
import { dataURL, drawBlob, encode } from "../sdk/capture";
export async function readImages(
  files: File[],
  trim: boolean,
  number: boolean,
) {
  if (
    !files.length ||
    files.length > 32 ||
    files.reduce((n, f) => n + f.size, 0) > 48000000
  )
    throw Error("一次最多 32 张、合计 48 MB");
  let pixels = 0;
  const pending = [];
  for (const file of files) {
    if (!["image/png", "image/jpeg", "image/webp"].includes(file.type))
      throw Error("仅支持 PNG、JPEG 与 WebP 图片");
    const original = await dataURL(file);
    const row = await drawBlob(file, async (im) => {
      const w = im.naturalWidth,
        h = im.naturalHeight;
      pixels += w * h;
      if (pixels > 64000000) throw Error("总像素超过 6400 万，请分批导入");
      let left = 0,
        top = 0,
        width = w,
        height = h,
        url = original;
      if (trim) {
        const c = document.createElement("canvas"),
          k = Math.min(1, 1000 / Math.max(w, h));
        c.width = Math.max(1, Math.round(k * w));
        c.height = Math.max(1, Math.round(k * h));
        const g = c.getContext("2d")!;
        g.drawImage(im, 0, 0, c.width, c.height);
        const d = g.getImageData(0, 0, c.width, c.height).data;
        let x = c.width,
          y = c.height,
          r = -1,
          b = -1;
        for (let i = 0; i < d.length; i += 4)
          if (d[i + 3] > 8 && Math.min(d[i], d[i + 1], d[i + 2]) < 245) {
            const u = (i / 4) % c.width,
              v = Math.floor(i / 4 / c.width);
            x = Math.min(u, x);
            y = Math.min(v, y);
            r = Math.max(r, u);
            b = Math.max(b, v);
          }
        if (r >= x && b >= y) {
          left = Math.max(0, Math.floor((x - 3) / k));
          top = Math.max(0, Math.floor((y - 3) / k));
          width = Math.min(w, Math.ceil((r + 4) / k)) - left;
          height = Math.min(h, Math.ceil((b + 4) / k)) - top;
        }
        c.width = 1;
      }
      if (trim || number || file.type === "image/webp") {
        const c = document.createElement("canvas"),
          caption = number ? Math.max(20, Math.round(width * 0.05)) : 0;
        c.width = width;
        c.height = height + caption;
        const g = c.getContext("2d")!;
        g.drawImage(im, left, top, width, height, 0, 0, width, height);
        if (number) {
          g.fillStyle = "#fff";
          g.fillRect(0, height, width, caption);
          g.fillStyle = "#1f3656";
          g.font = Math.round(caption * 0.65) + "px sans-serif";
          g.fillText(
            String(pending.length + 1).padStart(2, "0") + "   " + file.name,
            5,
            height + caption * 0.76,
            width - 8,
          );
          height += caption;
        }
        url = await dataURL(await encode(c));
        c.width = 1;
      }
      const { element, fileEntry } = createImageElement({
        width,
        height,
        x: 0,
        y: 0,
        svg: "",
        metadata: {
          layoutImage: {
            title: file.name,
            originalWidth: w,
            originalHeight: h,
          },
        } as any,
      });
      return {
        element,
        fileEntry: {
          ...fileEntry,
          mimeType: url === original ? file.type : "image/png",
          dataURL: url,
        },
        original,
      };
    });
    pending.push(row);
  }
  return pending;
}
