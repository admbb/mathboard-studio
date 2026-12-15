const net = require("node:net");

const WORKBENCH_PORTS = new Set([
  "5000",
  "5001",
  "5002",
  "5003",
  "5004",
  "5080",
  "5443",
  "5444",
  "5445",
  "5446",
]);

const WORKBENCH_HOSTS = new Set(["192.168.100.82", "127.0.0.1", "localhost"]);

const ALLOWED_RESOLVE_HOSTS = new Set([
  "v.douyin.com",
  "douyin.com",
  "www.douyin.com",
  "m.douyin.com",
  "iesdouyin.com",
  "www.iesdouyin.com",
  "open.douyin.com",
  "b23.tv",
  "bilibili.com",
  "www.bilibili.com",
  "m.bilibili.com",
  "player.bilibili.com",
  "youtu.be",
  "youtube.com",
  "www.youtube.com",
  "m.youtube.com",
  "youtube-nocookie.com",
  "www.youtube-nocookie.com",
  "vm.tiktok.com",
  "vt.tiktok.com",
  "tiktok.com",
  "www.tiktok.com",
  "m.tiktok.com",
  "vimeo.com",
  "www.vimeo.com",
  "player.vimeo.com",
]);

const SHORT_LINK_HOSTS = new Set([
  "v.douyin.com",
  "iesdouyin.com",
  "www.iesdouyin.com",
  "b23.tv",
  "vm.tiktok.com",
  "vt.tiktok.com",
  "m.tiktok.com",
]);

const BROWSER_UA =
  "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36";

function cleanTitle(raw, fallback = "") {
  if (typeof raw !== "string") return fallback;
  const cleaned = raw.replace(/[\u0000-\u001f]/g, " ").replace(/\s+/g, " ").trim();
  return (cleaned || fallback).slice(0, 96);
}

function extractShareInput(raw) {
  const text = String(raw || "").trim();
  if (!text || text.length > 4096 || /[\u0000-\u0008\u000b\u000c\u000e-\u001f]/.test(text)) {
    throw Error("请输入有效的视频链接或分享文本");
  }
  const urlMatch = /https?:\/\/[^\s<>"'`\u3000-\u303f\uff00-\uffef()[\]{}]+/i.exec(text);
  const rawUrl = urlMatch
    ? urlMatch[0].replace(/[.,;:!?'"\])}>，。！？；：”’】》]+$/g, "")
    : text;
  const bracketTitle = /【([^】]{2,80})】/.exec(text)?.[1]?.trim() || "";
  const preText = urlMatch
    ? text
        .slice(0, urlMatch.index)
        .replace(/^\s*[\d.]+\s+[A-Za-z0-9@/_:-]+\s+/, "")
        .replace(/复制此链接.*$/s, "")
        .replace(/长按复制.*$/s, "")
        .trim()
    : "";
  const hintTitle = cleanTitle(bracketTitle || preText, "");
  return { rawUrl, hintTitle };
}

function validateSafeUrl(raw) {
  let u;
  try {
    u = new URL(raw);
  } catch {
    throw Error("请输入包含 https:// 或 http:// 的有效视频链接");
  }
  const host = u.hostname.toLowerCase();
  if (
    !["http:", "https:"].includes(u.protocol) ||
    u.username ||
    u.password ||
    (WORKBENCH_HOSTS.has(host) && WORKBENCH_PORTS.has(u.port))
  ) {
    throw Error("不允许嵌入工作台自身或含凭据的链接");
  }
  return u;
}

function parseDirectProvider(u) {
  const path = u.pathname.toLowerCase();
  if (/\.m3u8?$/.test(path)) return "hls";
  if (/\.webm$/.test(path)) return "webm";
  if (/\.(mp4|m4v|mov|ogv)$/.test(path)) return "mp4";
  return "";
}

function parseDouyinId(u) {
  const host = u.hostname.toLowerCase();
  if (!/(^|\.)(douyin|iesdouyin)\.com$/.test(host)) return "";
  const pathMatch =
    /\/(?:video|note)\/(\d{10,24})/.exec(u.pathname) ||
    /\/share\/video\/(\d{10,24})/.exec(u.pathname);
  if (pathMatch) return pathMatch[1];
  const qp = u.searchParams.get("modal_id") || u.searchParams.get("vid") || "";
  return /^\d{10,24}$/.test(qp) ? qp : "";
}

function parseBilibili(u) {
  const host = u.hostname.toLowerCase();
  if (!/(^|\.)bilibili\.com$/.test(host)) return null;
  const bv = /\/(BV[0-9A-Za-z]{10})\b/.exec(u.pathname)?.[1] || u.searchParams.get("bvid") || "";
  const av = /\/av(\d+)\b/i.exec(u.pathname)?.[1] || u.searchParams.get("aid") || "";
  if (!bv && !av) return null;
  const page = Math.max(1, parseInt(u.searchParams.get("p") || "1", 10) || 1);
  const t = Math.max(0, Number(u.searchParams.get("t") || 0) || 0);
  return { bvid: /^BV[0-9A-Za-z]{10}$/.test(bv) ? bv : "", aid: /^\d+$/.test(av) ? av : "", page, startSeconds: t };
}

function parseYouTube(u) {
  const host = u.hostname.toLowerCase();
  let videoId = "";
  let isShorts = false;
  if (host === "youtu.be") {
    const seg = u.pathname.slice(1).split("/")[0];
    if (/^[A-Za-z0-9_-]{11}$/.test(seg)) videoId = seg;
  } else if (/(^|\.)(youtube\.com|youtube-nocookie\.com)$/.test(host)) {
    const vParam = u.searchParams.get("v") || "";
    const pathMatch = /^\/(shorts|embed|live|v)\/([A-Za-z0-9_-]{11})/.exec(u.pathname);
    if (pathMatch) {
      videoId = pathMatch[2];
      isShorts = pathMatch[1] === "shorts";
    } else if (/^[A-Za-z0-9_-]{11}$/.test(vParam)) {
      videoId = vParam;
    }
  }
  if (!videoId) return null;
  const rawT = u.searchParams.get("t") || u.searchParams.get("start") || "";
  let startSeconds = 0;
  if (/^\d+$/.test(rawT)) startSeconds = Number(rawT);
  else if (rawT) {
    const m = /(?:(\d+)h)?(?:(\d+)m)?(?:(\d+)s)?/.exec(rawT);
    if (m && (m[1] || m[2] || m[3])) {
      startSeconds = (Number(m[1] || 0) * 3600) + (Number(m[2] || 0) * 60) + Number(m[3] || 0);
    }
  }
  return { videoId, isShorts, startSeconds };
}

function parseTikTokId(u) {
  const host = u.hostname.toLowerCase();
  if (!/(^|\.)tiktok\.com$/.test(host)) return "";
  const m =
    /\/@[^/]+\/video\/(\d{10,24})/.exec(u.pathname) ||
    /\/(?:v|embed\/v2|player\/v1)\/(\d{10,24})/.exec(u.pathname);
  return m ? m[1] : "";
}

function parseVimeo(u) {
  const host = u.hostname.toLowerCase();
  if (!/(^|\.)vimeo\.com$/.test(host)) return null;
  const m =
    /\/(?:video\/|channels\/[^/]+\/|groups\/[^/]+\/videos\/)?(\d{4,15})(?:\/([0-9a-f]{6,32}))?/.exec(
      u.pathname,
    );
  if (!m) return null;
  const h = u.searchParams.get("h") || m[2] || "";
  return {
    videoId: m[1],
    hash: /^[0-9a-f]{6,32}$/i.test(h) ? h : "",
  };
}

function extractIframeSrc(iframeCode, expectedHost, expectedPath) {
  const unescaped = String(iframeCode || "").replace(/\\"/g, '"').replace(/\\'/g, "'");
  const m = /<iframe\b[^>]*\bsrc=(?:"([^"]+)"|'([^']+)')/i.exec(unescaped);
  const raw = m?.[1] || m?.[2] || "";
  if (!raw) return "";
  try {
    const u = new URL(raw);
    if (u.protocol !== "https:") return "";
    if (u.hostname.toLowerCase() !== expectedHost) return "";
    if (expectedPath && u.pathname !== expectedPath) return "";
    u.searchParams.set("autoplay", "0");
    return u.href;
  } catch {
    return "";
  }
}

async function resolveShortRedirects(startUrl, fetchImpl, signal) {
  let cur = startUrl;
  for (let hop = 0; hop < 5; hop++) {
    const host = cur.hostname.toLowerCase();
    if (parseDouyinId(cur) || parseBilibili(cur) || parseYouTube(cur) || parseTikTokId(cur) || parseVimeo(cur)) {
      return cur;
    }
    if (!ALLOWED_RESOLVE_HOSTS.has(host) || net.isIP(host)) {
      throw Error("短链接域名不在白名单中");
    }
    const r = await fetchImpl(cur.href, {
      method: "GET",
      redirect: "manual",
      signal,
      headers: {
        "User-Agent": BROWSER_UA,
        "Accept-Language": "zh-CN,zh;q=0.9",
      },
    });
    try {
      await r.body?.cancel?.();
    } catch {}
    if (r.status >= 300 && r.status < 400) {
      const loc = r.headers.get("location");
      if (!loc) break;
      const next = new URL(loc, cur.href);
      const nextHost = next.hostname.toLowerCase();
      if (
        !["http:", "https:"].includes(next.protocol) ||
        next.username ||
        next.password ||
        net.isIP(nextHost) ||
        !ALLOWED_RESOLVE_HOSTS.has(nextHost)
      ) {
        throw Error("短链接跳转到未授权域名：" + nextHost);
      }
      cur = next;
      continue;
    }
    break;
  }
  return cur;
}

async function fetchJsonSafe(fetchImpl, url, signal) {
  const r = await fetchImpl(url, {
    method: "GET",
    redirect: "manual",
    signal,
    headers: {
      "User-Agent": BROWSER_UA,
      Accept: "application/json",
    },
  });
  if (!r.ok) throw Error("HTTP " + r.status);
  return await r.json();
}

// Cover requests resolve and check addresses at connection time to prevent DNS rebinding.
function isPublicCoverIp(address) {
  const family = net.isIP(address);
  if (!family) return false;
  if (family === 6) {
    const lower = address.toLowerCase();
    if (lower.startsWith('::ffff:')) return false;
    // Global unicast only; exclude documentation and special-purpose ranges.
    if (!/^[23][0-9a-f]{0,3}:/.test(lower) || /^2001:(?:db8|0|10|2):/.test(lower) || lower.startsWith('2001::') || lower.startsWith('2002:')) return false;
    return true;
  }
  const a = address.split('.').map(Number);
  return !(a[0] === 0 || a[0] === 10 || a[0] === 127 || a[0] >= 224 ||
    (a[0] === 100 && a[1] >= 64 && a[1] <= 127) ||
    (a[0] === 169 && a[1] === 254) || (a[0] === 172 && a[1] >= 16 && a[1] <= 31) ||
    (a[0] === 192 && (a[1] === 168 || a[1] === 0 || a[1] === 2 || (a[1] === 88 && a[2] === 99))) ||
    (a[0] === 198 && (a[1] === 18 || a[1] === 19 || (a[1] === 51 && a[2] === 100))) ||
    (a[0] === 203 && a[1] === 0 && a[2] === 113));
}
function validateCoverUrl(raw) {
  const u = new URL(raw);
  if (u.protocol !== 'https:' || u.username || u.password || u.port && u.port !== '443' ||
      !u.hostname || u.hostname.toLowerCase() === 'localhost' || u.hostname.toLowerCase().endsWith('.localhost') ||
      (net.isIP(u.hostname.replace(/^\[|\]$/g, '')) && !isPublicCoverIp(u.hostname.replace(/^\[|\]$/g, '')))) throw Error('封面地址不安全');
  return u;
}
async function fetchCoverDataUrl(thumbnailUrl, fetchImpl = globalThis.fetch, signal) {
  let timer; let response;
  const controller = new AbortController();
  const abort = () => controller.abort();
  try {
    const url = validateCoverUrl(thumbnailUrl);
    if (signal?.aborted) return undefined;
    signal?.addEventListener('abort', abort, { once: true });
    timer = setTimeout(abort, 4000);
    const host = url.hostname.toLowerCase();
    const headers = { 'User-Agent': BROWSER_UA };
    if (/(^|\.)(hdslb\.com|bilibili\.com)$/.test(host)) headers.Referer = 'https://www.bilibili.com/';
    if (/(^|\.)(douyinpic\.com|douyin\.com|bytedimg\.com)$/.test(host)) headers.Referer = 'https://www.douyin.com/';
    if (fetchImpl === globalThis.fetch) {
      // Native HTTPS permits a guarded DNS lookup tied to the actual connection.
      response = await new Promise((resolve, reject) => {
        const req = require('node:https').get(url, { headers, autoSelectFamily: false, signal: controller.signal, lookup(hostname, options, callback) {
          require('node:dns').lookup(hostname, { all: true }, (err, addresses) => {
            if (err || !addresses?.length || addresses.some(x => !isPublicCoverIp(x.address))) return callback(err || Error('封面地址不安全'));
            const chosen = addresses[0]; callback(null, chosen.address, chosen.family);
          });
        } }, resolve);
        req.on('error', reject);
      });
      if (response.statusCode !== 200) { response.destroy(); return undefined; }
      const mime = String(response.headers['content-type'] || '').split(';')[0].trim().toLowerCase();
      if (!/^image\/(jpeg|jpg|png|webp)$/.test(mime)) { response.destroy(); return undefined; }
      const chunks = []; let size = 0;
      for await (const chunk of response) { size += chunk.length; if (size > 650 * 1024) { response.destroy(); return undefined; } chunks.push(chunk); }
      return 'data:' + mime + ';base64,' + Buffer.concat(chunks).toString('base64');
    }
    response = await fetchImpl(url.href, { method: 'GET', redirect: 'manual', headers, signal: controller.signal });
    if (!response.ok) return undefined;
    const mime = String(response.headers.get('content-type') || '').split(';')[0].trim().toLowerCase();
    if (!/^image\/(jpeg|jpg|png|webp)$/.test(mime)) return undefined;
    if (Number(response.headers.get('content-length') || 0) > 650 * 1024) return undefined;
    const chunks = []; let size = 0;
    if (response.body && Symbol.asyncIterator in response.body) {
      for await (const chunk of response.body) { size += chunk.length; if (size > 650 * 1024) return undefined; chunks.push(Buffer.from(chunk)); }
    } else { const bytes = Buffer.from(await response.arrayBuffer()); if (bytes.length > 650 * 1024) return undefined; chunks.push(bytes); }
    return 'data:' + mime + ';base64,' + Buffer.concat(chunks).toString('base64');
  } catch { return undefined; } finally { clearTimeout(timer); signal?.removeEventListener('abort', abort); response?.body?.cancel?.().catch?.(() => {}); }
}

async function resolveVideoInputInner(input, fetchImpl = globalThis.fetch) {
  const { rawUrl, hintTitle } = extractShareInput(input);
  let targetUrl = validateSafeUrl(rawUrl);

  const direct = parseDirectProvider(targetUrl);
  if (direct) {
    const seg = decodeURIComponent(targetUrl.pathname.split("/").pop() || "");
    return {
      ok: true,
      meta: {
        provider: direct,
        title: cleanTitle(hintTitle || seg, targetUrl.hostname),
        canonicalUrl: targetUrl.href,
        width: 16,
        height: 9,
        aspectRatio: 16 / 9,
        apiSource: "direct",
      },
    };
  }

  const host = targetUrl.hostname.toLowerCase();
  if (!ALLOWED_RESOLVE_HOSTS.has(host) || net.isIP(host)) {
    throw Error("不支持该域名解析或仅支持直链视频（MP4/WebM/HLS）");
  }

  const ctl = new AbortController();
  const timer = setTimeout(() => ctl.abort(), 9000);
  try {
    if (
      SHORT_LINK_HOSTS.has(host) ||
      (!parseDouyinId(targetUrl) &&
        !parseBilibili(targetUrl) &&
        !parseYouTube(targetUrl) &&
        !parseTikTokId(targetUrl) &&
        !parseVimeo(targetUrl))
    ) {
      targetUrl = await resolveShortRedirects(targetUrl, fetchImpl, ctl.signal);
    }

    const douyinId = parseDouyinId(targetUrl);
    if (douyinId) {
      const canonicalUrl = "https://www.douyin.com/video/" + douyinId;
      const apiUrl =
        "https://open.douyin.com/api/douyin/v1/video/get_iframe_by_video?video_id=" +
        encodeURIComponent(douyinId);
      let j;
      try {
        j = await fetchJsonSafe(fetchImpl, apiUrl, ctl.signal);
      } catch {
        return {
          ok: false,
          error: "无法连接抖音官方开放接口（get_iframe_by_video）",
          meta: {
            provider: "douyin",
            videoId: douyinId,
            title: cleanTitle(hintTitle, "抖音视频 " + douyinId),
            canonicalUrl,
            width: 720,
            height: 1280,
            aspectRatio: 9 / 16,
            apiSource: "get_iframe_by_video",
          },
        };
      }
      if (j?.err_no !== 0 || !j?.data?.iframe_code) {
        return {
          ok: false,
          error:
            "抖音官方接口返回：" +
            (j?.err_msg || "暂不支持公开嵌入（err_no=" + j?.err_no + "）"),
          meta: {
            provider: "douyin",
            videoId: douyinId,
            title: cleanTitle(j?.data?.video_title || hintTitle, "抖音视频 " + douyinId),
            canonicalUrl,
            width: Number(j?.data?.video_width) || 720,
            height: Number(j?.data?.video_height) || 1280,
            aspectRatio: 9 / 16,
            apiSource: "get_iframe_by_video",
          },
        };
      }
      const embedUrl = extractIframeSrc(
        j.data.iframe_code,
        "open.douyin.com",
        "/player/video",
      );
      if (!embedUrl) {
        return {
          ok: false,
          error: "抖音官方返回的播放器地址未通过安全校验",
          meta: {
            provider: "douyin",
            videoId: douyinId,
            title: cleanTitle(j.data.video_title || hintTitle, "抖音视频 " + douyinId),
            canonicalUrl,
            width: 720,
            height: 1280,
            aspectRatio: 9 / 16,
            apiSource: "get_iframe_by_video",
          },
        };
      }
      const width = Number(j.data.video_width) || 720;
      const height = Number(j.data.video_height) || 1280;
      let coverUrl;
      try { const candidate = new URL(j.data.cover_url || j.data.video_cover || j.data.poster || j.data.thumbnail_url || ""); if (candidate.protocol === "https:" && !candidate.username && !candidate.password) coverUrl = candidate.href; } catch {}
      return {
        ok: true,
        meta: {
          provider: "douyin",
          videoId: douyinId,
          title: cleanTitle(j.data.video_title || hintTitle, "抖音视频 " + douyinId),
          embedUrl,
          canonicalUrl,
          width,
          height,
          aspectRatio: width / Math.max(1, height),
          apiSource: "get_iframe_by_video",
          ...(coverUrl ? { thumbnailUrl: coverUrl } : {}),
        },
      };
    }

    const bili = parseBilibili(targetUrl);
    if (bili) {
      const idStr = bili.bvid || "av" + bili.aid;
      const canonicalUrl =
        "https://www.bilibili.com/video/" +
        idStr +
        (bili.page > 1 ? "?p=" + bili.page : "");
      const qs = new URLSearchParams();
      if (bili.bvid) qs.set("bvid", bili.bvid);
      else qs.set("aid", bili.aid);
      qs.set("page", String(bili.page));
      qs.set("high_quality", "1");
      qs.set("danmaku", "0");
      qs.set("autoplay", "0");
      if (bili.startSeconds > 0) qs.set("t", String(Math.floor(bili.startSeconds)));

      let title = hintTitle || "哔哩哔哩 " + idStr;
      let width = 16;
      let height = 9;
      let duration;
      let thumbnailUrl;
      try {
        const viewUrl =
          "https://api.bilibili.com/x/web-interface/view?" +
          (bili.bvid
            ? "bvid=" + encodeURIComponent(bili.bvid)
            : "aid=" + encodeURIComponent(bili.aid));
        const j = await fetchJsonSafe(fetchImpl, viewUrl, ctl.signal);
        if (j?.code === 0 && j.data) {
          title = cleanTitle(j.data.title, title);
          duration = Number(j.data.duration) || undefined;
          const pic = String(j.data.pic || "").replace(/^http:/i, "https:");
          if (/^https:\/\//i.test(pic)) thumbnailUrl = pic;
          const dim = j.data.dimension;
          if (dim?.width > 0 && dim?.height > 0) {
            const portrait = dim.rotate === 1;
            width = portrait ? dim.height : dim.width;
            height = portrait ? dim.width : dim.height;
          }
        }
      } catch {}

      return {
        ok: true,
        meta: {
          provider: "bilibili",
          videoId: idStr,
          title: cleanTitle(title, "哔哩哔哩视频"),
          embedUrl: "https://player.bilibili.com/player.html?" + qs.toString(),
          canonicalUrl,
          width,
          height,
          aspectRatio: width / Math.max(1, height),
          ...(duration ? { duration } : {}),
          ...(thumbnailUrl ? { thumbnailUrl } : {}),
          ...(bili.startSeconds > 0 ? { startSeconds: bili.startSeconds } : {}),
          apiSource: "bilibili_view",
        },
      };
    }

    const yt = parseYouTube(targetUrl);
    if (yt) {
      const canonicalUrl = yt.isShorts
        ? "https://www.youtube.com/shorts/" + yt.videoId
        : "https://www.youtube.com/watch?v=" + yt.videoId;
      let title = hintTitle || "YouTube " + yt.videoId;
      let width = yt.isShorts ? 9 : 16;
      let height = yt.isShorts ? 16 : 9;
      let thumbnailUrl = "https://i.ytimg.com/vi/" + yt.videoId + "/hqdefault.jpg";
      try {
        const oUrl =
          "https://www.youtube.com/oembed?url=" +
          encodeURIComponent(canonicalUrl) +
          "&format=json";
        const j = await fetchJsonSafe(fetchImpl, oUrl, ctl.signal);
        title = cleanTitle(j?.title, title);
        if (/^https:\/\//i.test(String(j?.thumbnail_url || ""))) {
          thumbnailUrl = j.thumbnail_url;
        }
        if (!yt.isShorts && j?.width > 0 && j?.height > 0) {
          width = j.width;
          height = j.height;
        } else if (yt.isShorts && j?.width > 0 && j?.height > 0 && j.width < j.height) {
          width = j.width;
          height = j.height;
        }
      } catch {}

      return {
        ok: true,
        meta: {
          provider: "youtube",
          videoId: yt.videoId,
          title,
          embedUrl:
            "https://www.youtube.com/embed/" +
            yt.videoId +
            "?enablejsapi=1&rel=0&modestbranding=1&playsinline=1" +
            (yt.startSeconds > 0 ? "&start=" + Math.floor(yt.startSeconds) : ""),
          canonicalUrl,
          width,
          height,
          aspectRatio: width / Math.max(1, height),
          ...(thumbnailUrl ? { thumbnailUrl } : {}),
          ...(yt.startSeconds > 0 ? { startSeconds: yt.startSeconds } : {}),
          apiSource: "oembed",
        },
      };
    }

    const tikTokId = parseTikTokId(targetUrl);
    if (tikTokId) {
      const userPath = /\/(@[^/]+\/video\/\d+)/.exec(targetUrl.pathname)?.[1];
      const canonicalUrl = userPath
        ? "https://www.tiktok.com/" + userPath
        : "https://www.tiktok.com/embed/v2/" + tikTokId;
      let title = hintTitle || "TikTok " + tikTokId;
      let width = 9;
      let height = 16;
      let thumbnailUrl;
      try {
        const oUrl =
          "https://www.tiktok.com/oembed?url=" + encodeURIComponent(canonicalUrl);
        const j = await fetchJsonSafe(fetchImpl, oUrl, ctl.signal);
        title = cleanTitle(j?.title, title);
        if (/^https:\/\//i.test(String(j?.thumbnail_url || ""))) {
          thumbnailUrl = j.thumbnail_url;
        }
        if (j?.width > 0 && j?.height > 0 && j.width < j.height) {
          width = j.width;
          height = j.height;
        }
      } catch {}

      return {
        ok: true,
        meta: {
          provider: "tiktok",
          videoId: tikTokId,
          title,
          embedUrl: "https://www.tiktok.com/player/v1/" + tikTokId + "?rel=0",
          canonicalUrl,
          width,
          height,
          aspectRatio: width / Math.max(1, height),
          ...(thumbnailUrl ? { thumbnailUrl } : {}),
          apiSource: "oembed",
        },
      };
    }

    const vimeo = parseVimeo(targetUrl);
    if (vimeo) {
      const canonicalUrl =
        "https://vimeo.com/" +
        vimeo.videoId +
        (vimeo.hash ? "/" + vimeo.hash : "");
      let title = hintTitle || "Vimeo " + vimeo.videoId;
      let width = 16;
      let height = 9;
      let duration;
      let thumbnailUrl;
      try {
        const oUrl =
          "https://vimeo.com/api/oembed.json?url=" +
          encodeURIComponent(canonicalUrl);
        const j = await fetchJsonSafe(fetchImpl, oUrl, ctl.signal);
        title = cleanTitle(j?.title, title);
        if (j?.width > 0 && j?.height > 0) {
          width = j.width;
          height = j.height;
        }
        if (Number(j?.duration) > 0) duration = Number(j.duration);
        if (/^https:\/\//i.test(String(j?.thumbnail_url || ""))) {
          thumbnailUrl = j.thumbnail_url;
        }
      } catch {}

      return {
        ok: true,
        meta: {
          provider: "vimeo",
          videoId: vimeo.videoId,
          title,
          embedUrl:
            "https://player.vimeo.com/video/" +
            vimeo.videoId +
            "?api=1&dnt=1" +
            (vimeo.hash ? "&h=" + encodeURIComponent(vimeo.hash) : ""),
          canonicalUrl,
          width,
          height,
          aspectRatio: width / Math.max(1, height),
          ...(duration ? { duration } : {}),
          ...(thumbnailUrl ? { thumbnailUrl } : {}),
          apiSource: "oembed",
        },
      };
    }

    throw Error("未能从该链接识别到支持的平台视频 ID");
  } finally {
    clearTimeout(timer);
  }
}

async function resolveVideoInput(input, fetchImpl = globalThis.fetch) {
  const result = await resolveVideoInputInner(input, fetchImpl);
  if (result.ok && result.meta?.thumbnailUrl) {
    const coverDataUrl = await fetchCoverDataUrl(result.meta.thumbnailUrl, fetchImpl);
    if (coverDataUrl) result.coverDataUrl = coverDataUrl;
  }
  return result;
}

function createVideoProxy(opts = {}) {
  const fetchImpl = opts.fetchImpl || globalThis.fetch;
  return async function videoProxy(req, res, lanAuthority) {
    const reply = (code, payload) => {
      if (res.writableEnded || res.destroyed) return;
      res
        .writeHead(code, {
          "Content-Type": "application/json; charset=utf-8",
          "Cache-Control": "no-store",
        })
        .end(JSON.stringify(payload));
    };

    const reqPath = (req.url || "").split("?")[0];
    const health = reqPath === "/api/video/health" && req.method === "GET";
    const cover = reqPath === "/api/video/cover" && req.method === "GET";
    if (!health && !cover && (reqPath !== "/api/video/resolve" || req.method !== "POST")) {
      return reply(405, { ok: false, error: "视频解析请求格式错误" });
    }

    if (
      (!req.socket.encrypted &&
        !(
          lanAuthority === "192.168.100.82:5080" &&
          req.headers.host === lanAuthority &&
          req.socket.remoteAddress?.startsWith("192.168.100.")
        ) &&
        !(
          lanAuthority === "127.0.0.1:" + req.socket.localPort &&
          req.headers.host === lanAuthority &&
          req.socket.remoteAddress === "127.0.0.1"
        ) &&
        (!["127.0.0.1:5000", "127.0.0.1:5001"].includes(req.headers.host) ||
          req.socket.remoteAddress !== "127.0.0.1")) ||
      (!health &&
        req.headers.origin !==
          (req.socket.encrypted ? "https://" : "http://") + req.headers.host)
    ) {
      return reply(403, { ok: false, error: "请从白板页面发起视频解析" });
    }

    if (health) {
      return reply(200, {
        ok: true,
        providers: [
          "douyin",
          "bilibili",
          "youtube",
          "tiktok",
          "vimeo",
          "mp4",
          "webm",
          "hls",
        ],
      });
    }

    if (cover) {
      let url;
      try { url = validateCoverUrl(new URL(req.url, 'http://localhost').searchParams.get('url')); }
      catch { return reply(400, { ok: false, error: '封面地址无效或不安全' }); }
      const dataUrl = await fetchCoverDataUrl(url.href, fetchImpl);
      return dataUrl ? reply(200, { ok: true, dataUrl }) : reply(502, { ok: false, error: '封面获取失败' });
    }

    const ctype = (req.headers["content-type"] || "")
      .split(";")[0]
      .trim()
      .toLowerCase();
    if (ctype !== "application/json") {
      return reply(415, { ok: false, error: "仅支持 JSON 解析请求" });
    }

    const parts = [];
    let size = 0;
    for await (const part of req) {
      size += part.length;
      if (size > 4096) {
        return reply(413, { ok: false, error: "分享文本过长（上限 4 KB）" });
      }
      parts.push(part);
    }

    let body;
    try {
      body = JSON.parse(Buffer.concat(parts).toString("utf8"));
    } catch {
      return reply(400, { ok: false, error: "JSON 格式错误" });
    }

    try {
      const result = await resolveVideoInput(body?.input, fetchImpl);
      return reply(200, result);
    } catch (err) {
      return reply(400, {
        ok: false,
        error: err?.message || "无法解析该视频链接",
      });
    }
  };
}

const defaultProxy = createVideoProxy();
module.exports = defaultProxy;
module.exports.createVideoProxy = createVideoProxy;
module.exports.resolveVideoInput = resolveVideoInput;
module.exports.extractShareInput = extractShareInput;
module.exports.ALLOWED_RESOLVE_HOSTS = ALLOWED_RESOLVE_HOSTS;

module.exports.fetchCoverDataUrl = fetchCoverDataUrl;
