export default async function handler(req, res) {
  // Enable CORS
  res.setHeader("Access-Control-Allow-Origin", "*");
  res.setHeader("Access-Control-Allow-Methods", "GET, OPTIONS");
  res.setHeader("Access-Control-Allow-Headers", "*");

  if (req.method === "OPTIONS") {
    return res.status(200).end();
  }

  const { pathname, search } = new URL(req.url, `https://${req.headers.host}`);

  // ========== API Proxy ==========
  if (pathname.startsWith("/api/")) {
    try {
      const target = `https://www.eporner.com${pathname}${search}`;

      const response = await fetch(target, {
        headers: {
          "User-Agent":
            "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36",
          Accept: "application/json",
          Referer: "https://www.eporner.com/",
        },
      });

      const data = await response.text();
      res.status(response.status).send(data);
    } catch (err) {
      res.status(502).json({ error: "Failed to reach Eporner", message: err.message });
    }
    return;
  }

  // ========== Stream Proxy ==========
  if (pathname.startsWith("/stream/")) {
    try {
      const targetUrl = decodeURIComponent(pathname.slice(8));

      if (!targetUrl.includes("eporner")) {
        return res.status(403).send("Forbidden");
      }

      const headers = {
        "User-Agent":
          "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36",
        Referer: "https://www.eporner.com/",
      };

      if (req.headers.range) {
        headers["Range"] = req.headers.range;
      }

      const response = await fetch(targetUrl, { headers });

      // Forward important headers
      res.setHeader("Content-Type", response.headers.get("content-type") || "video/mp4");
      if (response.headers.get("content-length")) {
        res.setHeader("Content-Length", response.headers.get("content-length"));
      }
      if (response.headers.get("content-range")) {
        res.setHeader("Content-Range", response.headers.get("content-range"));
      }
      res.setHeader("Accept-Ranges", "bytes");

      res.status(response.status);
      response.body.pipe(res);
    } catch (err) {
      res.status(502).send("Stream error");
    }
    return;
  }

  // Default
  res.status(200).send(
    "Eporner Proxy is working!\n\nTry:\n/api/v2/video/search/?query=yoga&per_page=5\n/stream/ENCODED_URL"
  );
}
