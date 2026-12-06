import https from "node:https";

const USER_AGENT =
  "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0.0.0 Safari/537.36";

function getAllowedHost(rawUrl) {
  try {
    const u = new URL(rawUrl);
    if (u.protocol !== "https:") return null;
    const h = u.hostname.toLowerCase();
    if (
      h === "eporner.com" ||
      h.endsWith(".eporner.com") ||
      h === "redgifs.com" ||
      h.endsWith(".redgifs.com") ||
      h === "realbooru.com" ||
      h.endsWith(".realbooru.com")
    ) {
      return h;
    }
    return null;
  } catch {
    return null;
  }
}

function browserHeadersForHost(host) {
  let referer = "https://www.eporner.com/";
  if (host && (host === "redgifs.com" || host.endsWith(".redgifs.com"))) {
    referer = "https://www.redgifs.com/";
  } else if (host && (host === "realbooru.com" || host.endsWith(".realbooru.com"))) {
    referer = "https://realbooru.com/";
  }
  return { "User-Agent": USER_AGENT, Referer: referer };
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

export default async function handler(req, res) {
  res.setHeader("Access-Control-Allow-Origin", "*");
  res.setHeader("Access-Control-Allow-Methods", "GET, HEAD, OPTIONS");
  res.setHeader("Access-Control-Allow-Headers", "*");

  if (req.method === "OPTIONS") {
    return res.status(200).end();
  }

  const urlObj = new URL(req.url, `https://${req.headers.host}`);
  const { pathname, search, searchParams } = urlObj;

  // ========== 1. Eporner API Proxy ==========
  if (pathname.startsWith("/api/")) {
    try {
      const target = `https://www.eporner.com${pathname}${search}`;
      const response = await fetch(target, {
        headers: { ...browserHeadersForHost("www.eporner.com"), Accept: "application/json" },
      });
      const data = await response.text();
      res.setHeader(
        "Content-Type",
        response.headers.get("content-type") || "application/json"
      );
      return res.status(response.status).send(data);
    } catch (err) {
      return res
        .status(502)
        .json({ error: "Failed to reach Eporner", message: err.message });
    }
  }

  // ========== 2. RedGifs API Proxy ==========
  if (pathname.startsWith("/redgifs/")) {
    try {
      const upstreamPath = pathname.slice("/redgifs".length);
      const target = `https://api.redgifs.com${upstreamPath}${search}`;
      const headers = {
        ...browserHeadersForHost("api.redgifs.com"),
        Accept: "application/json",
      };
      if (req.headers.authorization) {
        headers["Authorization"] = req.headers.authorization;
      }
      const response = await fetch(target, { headers });
      const data = await response.text();
      res.setHeader(
        "Content-Type",
        response.headers.get("content-type") || "application/json"
      );
      return res.status(response.status).send(data);
    } catch (err) {
      return res
        .status(502)
        .json({ error: "Failed to reach RedGifs", message: err.message });
    }
  }

  // ========== 3. Realbooru API Proxy ==========
  if (pathname.startsWith("/realbooru/")) {
    try {
      const upstreamPath = pathname.slice("/realbooru".length);
      const target = `https://realbooru.com${upstreamPath}${search}`;
      const response = await fetch(target, {
        headers: { ...browserHeadersForHost("realbooru.com"), Accept: "application/json" },
      });
      const data = await response.text();
      res.setHeader(
        "Content-Type",
        response.headers.get("content-type") || "application/json"
      );
      return res.status(response.status).send(data);
    } catch (err) {
      return res
        .status(502)
        .json({ error: "Failed to reach Realbooru", message: err.message });
    }
  }

  // ========== 4. Stream Proxy (Eporner + RedGifs + Realbooru, IPv4) ==========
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

      const headers = browserHeadersForHost(allowedHost);
      if (req.headers.range) {
        headers["Range"] = req.headers.range;
      }

      const method = req.method === "HEAD" ? "HEAD" : "GET";
      const { upstreamReq, upstreamRes } = await requestIpv4Stream(
        rawTarget,
        method,
        headers
      );

      res.status(upstreamRes.statusCode || 200);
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
      "Media Proxy is working!\n\nTry:\n/api/v2/video/search/?query=yoga&per_page=5\n/redgifs/v2/auth/temporary\n/realbooru/index.php?page=dapi&s=post&q=index&json=1&limit=5\n/stream?url=ENCODED_URL"
    );
}
