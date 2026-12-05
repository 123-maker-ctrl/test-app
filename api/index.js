import { Readable } from "node:stream";

const BROWSER_HEADERS = {
  "User-Agent":
    "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0.0.0 Safari/537.36",
  Referer: "https://www.eporner.com/",
};

function isAllowedEpornerUrl(rawUrl) {
  try {
    const u = new URL(rawUrl);
    return (
      u.protocol === "https:" &&
      (u.hostname === "eporner.com" || u.hostname.endsWith(".eporner.com"))
    );
  } catch {
    return false;
  }
}

export default async function handler(req, res) {
  res.setHeader("Access-Control-Allow-Origin", "*");
  res.setHeader("Access-Control-Allow-Methods", "GET, OPTIONS");
  res.setHeader("Access-Control-Allow-Headers", "*");

  if (req.method === "OPTIONS") {
    return res.status(200).end();
  }

  const urlObj = new URL(req.url, `https://${req.headers.host}`);
  const { pathname, search, searchParams } = urlObj;

  // ========== 1. API Proxy ==========
  if (pathname.startsWith("/api/")) {
    try {
      const target = `https://www.eporner.com${pathname}${search}`;
      const response = await fetch(target, {
        headers: { ...BROWSER_HEADERS, Accept: "application/json" },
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

  // ========== 2. Resolve Embed -> Direct Media URLs ==========
  if (pathname === "/resolve") {
    const id = (searchParams.get("id") || "").trim();
    if (!id) return res.status(400).json({ error: "Missing id" });

    try {
      const embedUrl = `https://www.eporner.com/embed/${encodeURIComponent(id)}/`;
      const response = await fetch(embedUrl, {
        headers: { ...BROWSER_HEADERS, Accept: "text/html" },
      });
      const html = await response.text();

      const matches =
        html.match(
          /https?:\/\/[^"'\\\s<>]+\.(?:mp4|m3u8)(?:\?[^"'\\\s<>]*)?/gi
        ) || [];
      const uniqueUrls = [...new Set(matches)];

      return res.status(200).json({
        id,
        upstreamStatus: response.status,
        sources: uniqueUrls,
        htmlLength: html.length,
      });
    } catch (err) {
      return res
        .status(502)
        .json({ error: "Resolve failed", message: err.message });
    }
  }

  // ========== 3. Stream Proxy (/stream?url=... or /stream/ENCODED_URL) ==========
  if (pathname === "/stream" || pathname.startsWith("/stream/")) {
    try {
      const rawTarget =
        searchParams.get("url") ||
        (pathname.startsWith("/stream/")
          ? decodeURIComponent(pathname.slice(8))
          : "");

      if (!isAllowedEpornerUrl(rawTarget)) {
        return res.status(403).send("Forbidden");
      }

      const headers = { ...BROWSER_HEADERS };
      if (req.headers.range) {
        headers["Range"] = req.headers.range;
      }

      const response = await fetch(rawTarget, { headers });

      res.status(response.status);
      res.setHeader(
        "Content-Type",
        response.headers.get("content-type") || "video/mp4"
      );
      if (response.headers.get("content-length")) {
        res.setHeader("Content-Length", response.headers.get("content-length"));
      }
      if (response.headers.get("content-range")) {
        res.setHeader("Content-Range", response.headers.get("content-range"));
      }
      res.setHeader(
        "Accept-Ranges",
        response.headers.get("accept-ranges") || "bytes"
      );

      if (!response.body) {
        return res.end();
      }

      const nodeStream = Readable.fromWeb(response.body);
      req.on("close", () => nodeStream.destroy());
      nodeStream.on("error", () => {
        if (!res.headersSent) res.status(502);
        res.end();
      });
      nodeStream.pipe(res);
      return;
    } catch (err) {
      return res.status(502).send(`Stream error: ${err.message}`);
    }
  }

  return res
    .status(200)
    .send(
      "Eporner Proxy is working!\n\nTry:\n/api/v2/video/search/?query=yoga&per_page=5\n/resolve?id=VIDEO_ID\n/stream?url=ENCODED_URL"
    );
}
