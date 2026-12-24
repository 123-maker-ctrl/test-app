import https from "node:https";

const BROWSER_UA =
  "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0.0.0 Safari/537.36";
const APP_UA = "SpicyPersonalFlutterApp/1.0 (personal_app)";

const ALLOWED_DOMAINS = [
  "eporner.com",
  "redgifs.com",
  "rule34.xxx",
  "e621.net",
  "donmai.us",
  "yande.re",
  "waifu.pics",
  "realbooru.com",
  "xbooru.com",
  "gelbooru.com",
  "coomer.st",
  "kemono.cr",
  "pornhub.com",
  "phncdn.com",
  "redtube.com",
  "rdtcdn.com",
  "chaturbate.com",
  "highwebmedia.com",
  "mmcdn.com",
];

function getAllowedHost(rawUrl) {
  try {
    const u = new URL(rawUrl);
    if (u.protocol !== "https:") return null;
    const h = u.hostname.toLowerCase();
    for (const d of ALLOWED_DOMAINS) {
      if (h === d || h.endsWith(`.${d}`)) return h;
    }
    return null;
  } catch {
    return null;
  }
}

function headersForHost(host) {
  if (!host) return { "User-Agent": BROWSER_UA };
  if (host === "rule34.xxx" || host.endsWith(".rule34.xxx")) {
    return { "User-Agent": APP_UA, Referer: "https://rule34.xxx/" };
  }
  if (host === "realbooru.com" || host.endsWith(".realbooru.com")) {
    return { "User-Agent": BROWSER_UA, Referer: "https://realbooru.com/" };
  }
  if (host === "xbooru.com" || host.endsWith(".xbooru.com")) {
    return { "User-Agent": BROWSER_UA, Referer: "https://xbooru.com/" };
  }
  if (host === "gelbooru.com" || host.endsWith(".gelbooru.com")) {
    return { "User-Agent": BROWSER_UA, Referer: "https://gelbooru.com/" };
  }
  if (host === "coomer.st" || host.endsWith(".coomer.st")) {
    return { "User-Agent": BROWSER_UA, Referer: "https://coomer.st/" };
  }
  if (host === "kemono.cr" || host.endsWith(".kemono.cr")) {
    return { "User-Agent": BROWSER_UA, Referer: "https://kemono.cr/" };
  }
  if (host === "pornhub.com" || host.endsWith(".pornhub.com") || host.endsWith(".phncdn.com")) {
    return { "User-Agent": BROWSER_UA, Referer: "https://www.pornhub.com/" };
  }
  if (host === "redtube.com" || host.endsWith(".redtube.com") || host.endsWith(".rdtcdn.com")) {
    return { "User-Agent": BROWSER_UA, Referer: "https://www.redtube.com/" };
  }
  if (host === "chaturbate.com" || host.endsWith(".chaturbate.com") || host.endsWith(".highwebmedia.com") || host.endsWith(".mmcdn.com")) {
    return { "User-Agent": BROWSER_UA, Referer: "https://chaturbate.com/" };
  }
  if (host === "e621.net" || host.endsWith(".e621.net")) {
    return { "User-Agent": APP_UA, Referer: "https://e621.net/" };
  }
  if (host === "donmai.us" || host.endsWith(".donmai.us")) {
    return { "User-Agent": APP_UA, Referer: "https://danbooru.donmai.us/" };
  }
  if (host === "yande.re" || host.endsWith(".yande.re")) {
    return { "User-Agent": APP_UA, Referer: "https://yande.re/" };
  }
  if (host === "waifu.pics" || host.endsWith(".waifu.pics")) {
    return { "User-Agent": APP_UA };
  }
  if (host === "redgifs.com" || host.endsWith(".redgifs.com")) {
    return { "User-Agent": BROWSER_UA, Referer: "https://www.redgifs.com/" };
  }
  return { "User-Agent": BROWSER_UA, Referer: "https://www.eporner.com/" };
}

async function readRequestBody(req) {
  if (req.body !== undefined) {
    return typeof req.body === "string" ? req.body : JSON.stringify(req.body);
  }
  const chunks = [];
  for await (const chunk of req) chunks.push(chunk);
  return Buffer.concat(chunks).toString("utf8");
}

async function forwardApi(req, res, targetUrl, host, label) {
  try {
    const isArchive =
      host === "coomer.st" ||
      host.endsWith(".coomer.st") ||
      host === "kemono.cr" ||
      host.endsWith(".kemono.cr");
    const headers = {
      Accept: isArchive ? "text/css" : "*/*",
      ...headersForHost(host),
    };
    if (req.headers.authorization) {
      headers["Authorization"] = req.headers.authorization;
    }
    const init = { method: req.method, headers };
    if (req.method !== "GET" && req.method !== "HEAD") {
      headers["Content-Type"] = req.headers["content-type"] || "application/json";
      const body = await readRequestBody(req);
      if (body) init.body = body;
    }

    const response = await fetch(targetUrl, init);
    const data = await response.text();
    res.setHeader(
      "Content-Type",
      response.headers.get("content-type") || "application/json"
    );
    return res.status(response.status).send(data);
  } catch (err) {
    return res
      .status(502)
      .json({ error: `Failed to reach ${label}`, message: err.message });
  }
}

function requestIpv4Stream(targetUrl, method, headers, redirectsLeft = 3) {
  return new Promise((resolve, reject) => {
    const req = https.request(
      targetUrl,
      { method, headers, family: 4, timeout: 8000 },
      (upstreamRes) => {
        const status = upstreamRes.statusCode || 502;
        if (
          [301, 302, 303, 307, 308].includes(status) &&
          upstreamRes.headers.location &&
          redirectsLeft > 0
        ) {
          upstreamRes.resume();
          const nextUrl = new URL(
            upstreamRes.headers.location,
            targetUrl
          ).toString();
          resolve(
            requestIpv4Stream(nextUrl, method, headers, redirectsLeft - 1)
          );
          return;
        }
        resolve({ upstreamReq: req, upstreamRes });
      }
    );
    req.on("timeout", () => req.destroy(new Error("Upstream timeout (8s)")));
    req.on("error", reject);
    req.end();
  });
}

const API_ROUTES = [
  { prefix: "/redgifs/", origin: "https://api.redgifs.com", host: "api.redgifs.com", label: "RedGifs" },
  { prefix: "/rule34/", origin: "https://api.rule34.xxx", host: "api.rule34.xxx", label: "Rule34" },
  { prefix: "/realbooru/", origin: "https://realbooru.com", host: "realbooru.com", label: "Realbooru" },
  { prefix: "/xbooru/", origin: "https://xbooru.com", host: "xbooru.com", label: "XBooru" },
  { prefix: "/coomer/", origin: "https://coomer.st", host: "coomer.st", label: "Coomer" },
  { prefix: "/kemono/", origin: "https://kemono.cr", host: "kemono.cr", label: "Kemono" },
  { prefix: "/pornhub/", origin: "https://www.pornhub.com", host: "www.pornhub.com", label: "Pornhub" },
  { prefix: "/e621/", origin: "https://e621.net", host: "e621.net", label: "e621" },
  { prefix: "/danbooru/", origin: "https://danbooru.donmai.us", host: "danbooru.donmai.us", label: "Danbooru" },
  { prefix: "/yandere/", origin: "https://yande.re", host: "yande.re", label: "Yande.re" },
  { prefix: "/waifupics/", origin: "https://api.waifu.pics", host: "api.waifu.pics", label: "Waifu.pics" },
];

export default async function handler(req, res) {
  res.setHeader("Access-Control-Allow-Origin", "*");
  res.setHeader("Access-Control-Allow-Methods", "GET, POST, HEAD, OPTIONS");
  res.setHeader("Access-Control-Allow-Headers", "*");

  if (req.method === "OPTIONS") {
    return res.status(200).end();
  }

  const urlObj = new URL(req.url, `https://${req.headers.host}`);
  const { pathname, search, searchParams } = urlObj;

  // ========== 1. Eporner API Proxy ==========
  if (pathname.startsWith("/api/")) {
    return forwardApi(
      req,
      res,
      `https://www.eporner.com${pathname}${search}`,
      "www.eporner.com",
      "Eporner"
    );
  }

  // ========== 2. Additional API Proxies ==========
  for (const route of API_ROUTES) {
    if (pathname.startsWith(route.prefix)) {
      const upstreamPath = pathname.slice(route.prefix.length - 1);
      return forwardApi(
        req,
        res,
        `${route.origin}${upstreamPath}${search}`,
        route.host,
        route.label
      );
    }
  }

  // ========== 3. Media Stream Proxy (IPv4) ==========
  if (pathname === "/stream" || pathname.startsWith("/stream/")) {
    try {
      const rawTarget =
        searchParams.get("url") ||
        (pathname.startsWith("/stream/")
          ? decodeURIComponent(pathname.slice(8))
          : "");

      const allowedHost = getAllowedHost(rawTarget);
      if (!allowedHost) {
        return res.status(403).send("Forbidden");
      }

      const headers = headersForHost(allowedHost);
      if (req.headers.range) {
        headers["Range"] = req.headers.range;
      }

      const method = req.method === "HEAD" ? "HEAD" : "GET";
      const { upstreamReq, upstreamRes } = await requestIpv4Stream(
        rawTarget,
        method,
        headers
      );

      const upstreamStatus = upstreamRes.statusCode || 200;
      const upstreamCt = (upstreamRes.headers["content-type"] || "").toLowerCase();
      if (
        upstreamStatus >= 400 ||
        upstreamCt.startsWith("text/") ||
        upstreamCt.includes("json")
      ) {
        upstreamRes.resume();
        upstreamReq.destroy();
        return res
          .status(upstreamStatus >= 400 ? upstreamStatus : 502)
          .send("Upstream did not return media");
      }

      res.status(upstreamStatus);
      res.setHeader(
        "Content-Type",
        upstreamRes.headers["content-type"] || "video/mp4"
      );
      if (upstreamRes.headers["content-length"]) {
        res.setHeader("Content-Length", upstreamRes.headers["content-length"]);
      }
      if (upstreamRes.headers["content-range"]) {
        res.setHeader("Content-Range", upstreamRes.headers["content-range"]);
      }
      res.setHeader(
        "Accept-Ranges",
        upstreamRes.headers["accept-ranges"] || "bytes"
      );

      req.on("close", () => {
        upstreamRes.destroy();
        upstreamReq.destroy();
      });
      upstreamRes.on("error", () => {
        if (!res.headersSent) res.status(502);
        res.end();
      });
      upstreamRes.pipe(res);
      return;
    } catch (err) {
      const detail = err?.code ? `${err.code}: ${err.message}` : err.message;
      return res.status(502).send(`Stream error: ${detail}`);
    }
  }

  return res
    .status(200)
    .send(
      "Media Proxy is working!\nRoutes: /api/, /redgifs/, /rule34/, /realbooru/, /xbooru/, /coomer/, /kemono/, /pornhub/, /e621/, /danbooru/, /yandere/, /waifupics/, /stream?url=..."
    );
}
