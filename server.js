import http from "node:http";
import https from "node:https";

const PORT = process.env.PORT || 3000;
const BROWSER_UA =
  "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0.0.0 Safari/537.36";
const APP_UA = "SpicyPersonalFlutterApp/1.0 (personal_app)";

const ALLOWED_DOMAINS = [
  "eporner.com",
  "redgifs.com",
  "e621.net",
  "donmai.us",
  "yande.re",
  "waifu.pics",
  "rule34.xxx",
  "realbooru.com",
  "xbooru.com",
  "coomer.st",
  "coomer.su",
  "kemono.cr",
  "kemono.su",
  "pornhub.com",
  "phncdn.com",
];

const API_ROUTES = [
  { prefix: "/redgifs/", origin: "https://api.redgifs.com", host: "api.redgifs.com" },
  { prefix: "/e621/", origin: "https://e621.net", host: "e621.net" },
  { prefix: "/danbooru/", origin: "https://danbooru.donmai.us", host: "danbooru.donmai.us" },
  { prefix: "/yandere/", origin: "https://yande.re", host: "yande.re" },
  { prefix: "/waifupics/", origin: "https://api.waifu.pics", host: "api.waifu.pics" },
  { prefix: "/rule34/", origin: "https://api.rule34.xxx", host: "api.rule34.xxx" },
  { prefix: "/realbooru/", origin: "https://realbooru.com", host: "realbooru.com" },
  { prefix: "/xbooru/", origin: "https://xbooru.com", host: "xbooru.com" },
  { prefix: "/coomer/", origin: "https://coomer.st", host: "coomer.st" },
  { prefix: "/kemono/", origin: "https://kemono.cr", host: "kemono.cr" },
  { prefix: "/pornhub/", origin: "https://www.pornhub.com", host: "www.pornhub.com" },
];

function getAllowedHost(rawUrl) {
  try {
    const u = new URL(rawUrl);
    if (u.protocol !== "https:" && u.protocol !== "http:") return null;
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
  if (host === "rule34.xxx" || host.endsWith(".rule34.xxx")) {
    return { "User-Agent": BROWSER_UA, Referer: "https://rule34.xxx/" };
  }
  if (host === "realbooru.com" || host.endsWith(".realbooru.com")) {
    return { "User-Agent": BROWSER_UA, Referer: "https://realbooru.com/" };
  }
  if (host === "xbooru.com" || host.endsWith(".xbooru.com")) {
    return { "User-Agent": BROWSER_UA, Referer: "https://xbooru.com/" };
  }
  if (host === "coomer.st" || host.endsWith(".coomer.st") || host.endsWith(".coomer.su")) {
    return { "User-Agent": BROWSER_UA, Accept: "text/css", Referer: "https://coomer.st/" };
  }
  if (host === "kemono.cr" || host.endsWith(".kemono.cr") || host.endsWith(".kemono.su")) {
    return { "User-Agent": BROWSER_UA, Accept: "text/css", Referer: "https://kemono.cr/" };
  }
  if (
    host === "pornhub.com" ||
    host.endsWith(".pornhub.com") ||
    host === "phncdn.com" ||
    host.endsWith(".phncdn.com")
  ) {
    return { "User-Agent": BROWSER_UA, Referer: "https://www.pornhub.com/" };
  }
  return { "User-Agent": BROWSER_UA, Referer: "https://www.eporner.com/" };
}

function requestStream(targetUrl, method, headers, redirectsLeft = 4) {
  return new Promise((resolve, reject) => {
    const lib = targetUrl.startsWith("http://") ? http : https;
    const req = lib.request(
      targetUrl,
      { method, headers, family: 4, timeout: 15000 },
      (upstreamRes) => {
        const status = upstreamRes.statusCode || 502;
        if (
          [301, 302, 303, 307, 308].includes(status) &&
          upstreamRes.headers.location &&
          redirectsLeft > 0
        ) {
          upstreamRes.resume();
          const nextUrl = new URL(upstreamRes.headers.location, targetUrl).toString();
          resolve(requestStream(nextUrl, method, headers, redirectsLeft - 1));
          return;
        }
        resolve({ upstreamReq: req, upstreamRes });
      }
    );
    req.on("timeout", () => req.destroy(new Error("Upstream timeout")));
    req.on("error", reject);
    req.end();
  });
}

async function readBody(req) {
  const chunks = [];
  for await (const c of req) chunks.push(c);
  return Buffer.concat(chunks);
}

async function forwardApi(req, res, targetUrl, host) {
  try {
    const headers = { ...headersForHost(host) };
    if (!headers.Accept) headers.Accept = "application/json";
    if (req.headers.authorization) headers.Authorization = req.headers.authorization;
    const init = { method: req.method, headers, redirect: "follow" };
    if (req.method !== "GET" && req.method !== "HEAD") {
      if (req.headers["content-type"]) headers["Content-Type"] = req.headers["content-type"];
      init.body = await readBody(req);
    }
    const upstream = await fetch(targetUrl, init);
    const buf = Buffer.from(await upstream.arrayBuffer());
    res.writeHead(upstream.status, {
      "Content-Type": upstream.headers.get("content-type") || "application/json",
    });
    res.end(buf);
  } catch (err) {
    res.writeHead(502, { "Content-Type": "application/json" });
    res.end(JSON.stringify({ error: "Upstream error", message: err.message }));
  }
}

const server = http.createServer(async (req, res) => {
  res.setHeader("Access-Control-Allow-Origin", "*");
  res.setHeader("Access-Control-Allow-Methods", "GET, POST, HEAD, OPTIONS");
  res.setHeader("Access-Control-Allow-Headers", "*");

  if (req.method === "OPTIONS") {
    res.writeHead(204);
    res.end();
    return;
  }

  const urlObj = new URL(req.url || "/", `http://${req.headers.host || "localhost"}`);
  const { pathname, search, searchParams } = urlObj;

  if (pathname.startsWith("/api/")) {
    return forwardApi(req, res, `https://www.eporner.com${pathname}${search}`, "www.eporner.com");
  }

  for (const route of API_ROUTES) {
    if (pathname.startsWith(route.prefix)) {
      const upstreamPath = pathname.slice(route.prefix.length - 1);
      return forwardApi(req, res, `${route.origin}${upstreamPath}${search}`, route.host);
    }
  }

  if (pathname === "/stream" || pathname.startsWith("/stream/")) {
    try {
      const rawTarget =
        searchParams.get("url") ||
        (pathname.startsWith("/stream/") ? decodeURIComponent(pathname.slice(8)) : "");

      const allowedHost = getAllowedHost(rawTarget);
      if (!allowedHost) {
        res.writeHead(403, { "Content-Type": "text/plain" });
        res.end("Forbidden");
        return;
      }

      const headers = headersForHost(allowedHost);
      if (req.headers.range) headers.Range = req.headers.range;

      const method = req.method === "HEAD" ? "HEAD" : "GET";
      const { upstreamReq, upstreamRes } = await requestStream(rawTarget, method, headers);

      const outHeaders = {
        "Content-Type": upstreamRes.headers["content-type"] || "application/octet-stream",
        "Accept-Ranges": upstreamRes.headers["accept-ranges"] || "bytes",
      };
      if (upstreamRes.headers["content-length"]) {
        outHeaders["Content-Length"] = upstreamRes.headers["content-length"];
      }
      if (upstreamRes.headers["content-range"]) {
        outHeaders["Content-Range"] = upstreamRes.headers["content-range"];
      }

      res.writeHead(upstreamRes.statusCode || 200, outHeaders);
      req.on("close", () => {
        upstreamRes.destroy();
        upstreamReq.destroy();
      });
      upstreamRes.on("error", () => {
        if (!res.headersSent) res.writeHead(502);
        res.end();
      });
      upstreamRes.pipe(res);
      return;
    } catch (err) {
      res.writeHead(502, { "Content-Type": "text/plain" });
      res.end(`Stream error: ${err.message}`);
      return;
    }
  }

  res.writeHead(200, { "Content-Type": "text/plain" });
  res.end(
    "Render Media Proxy is working!\nRoutes: /api/, /redgifs/, /e621/, /danbooru/, /yandere/, /waifupics/, /rule34/, /realbooru/, /xbooru/, /coomer/, /kemono/, /pornhub/, /stream?url=..."
  );
});

server.listen(PORT, "0.0.0.0", () => {
  console.log(`Media Proxy listening on port ${PORT}`);
});
