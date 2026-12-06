const { Readable } = require("node:stream");

const BACKEND_ORIGIN = (
  process.env.BACKEND_API_URL || "https://anti-bots.onrender.com"
).replace(/\/+$/, "");

const REQUEST_HOP_BY_HOP = new Set([
  "connection",
  "content-length",
  "host",
  "keep-alive",
  "proxy-authenticate",
  "proxy-authorization",
  "te",
  "trailer",
  "transfer-encoding",
  "upgrade",
]);

const RESPONSE_HOP_BY_HOP = new Set([
  ...REQUEST_HOP_BY_HOP,
  "content-encoding",
]);

module.exports = async function apiProxy(req, res) {
  if (req.headers.upgrade) {
    res.statusCode = 426;
    res.setHeader("content-type", "application/json; charset=utf-8");
    res.end(JSON.stringify({
      error: "WebSocket connections must use the persistent Render API host.",
    }));
    return;
  }

  const incoming = new URL(req.url || "/", "https://vercel.invalid");
  const target = new URL(incoming.pathname + incoming.search, BACKEND_ORIGIN);
  const headers = new Headers();

  for (const [name, value] of Object.entries(req.headers)) {
    if (REQUEST_HOP_BY_HOP.has(name.toLowerCase()) || value === undefined) continue;
    headers.set(name, Array.isArray(value) ? value.join(", ") : String(value));
  }

  const method = (req.method || "GET").toUpperCase();
  const hasBody = method !== "GET" && method !== "HEAD";
  const init = {
    method,
    headers,
    redirect: "manual",
    ...(hasBody ? { body: req, duplex: "half" } : {}),
  };

  try {
    const upstream = await fetch(target, init);
    res.statusCode = upstream.status;
    res.statusMessage = upstream.statusText;

    for (const [name, value] of upstream.headers) {
      if (RESPONSE_HOP_BY_HOP.has(name.toLowerCase()) || name.toLowerCase() === "set-cookie") {
        continue;
      }
      res.setHeader(name, value);
    }

    const cookies = typeof upstream.headers.getSetCookie === "function"
      ? upstream.headers.getSetCookie()
      : [];
    if (cookies.length) res.setHeader("set-cookie", cookies);

    if (!upstream.body || method === "HEAD") {
      res.end();
      return;
    }

    Readable.fromWeb(upstream.body).pipe(res);
  } catch (error) {
    console.error("api_proxy_upstream_error", {
      name: error && error.name,
      message: error && error.message,
    });
    if (!res.headersSent) {
      res.statusCode = 502;
      res.setHeader("content-type", "application/json; charset=utf-8");
      res.end(JSON.stringify({ error: "The backend API is temporarily unavailable." }));
    } else {
      res.destroy(error);
    }
  }
};
