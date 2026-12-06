const assert = require("node:assert/strict");
const http = require("node:http");
const { once } = require("node:events");
const { after, before, test } = require("node:test");

let backend;
let gateway;
let gatewayUrl;

before(async () => {
  backend = http.createServer(async (req, res) => {
    const chunks = [];
    for await (const chunk of req) chunks.push(chunk);
    res.statusCode = 201;
    res.setHeader("content-type", "application/json");
    res.setHeader("set-cookie", [
      "access=test-access; HttpOnly; Path=/",
      "refresh=test-refresh; HttpOnly; Path=/",
    ]);
    res.end(JSON.stringify({
      method: req.method,
      url: req.url,
      body: Buffer.concat(chunks).toString("utf8"),
    }));
  });
  backend.listen(0, "127.0.0.1");
  await once(backend, "listening");

  process.env.BACKEND_API_URL = `http://127.0.0.1:${backend.address().port}`;
  const proxy = require("../api/[...path].js");
  gateway = http.createServer((req, res) => proxy(req, res));
  gateway.listen(0, "127.0.0.1");
  await once(gateway, "listening");
  gatewayUrl = `http://127.0.0.1:${gateway.address().port}`;
});

after(async () => {
  for (const server of [gateway, backend]) {
    if (!server?.listening) continue;
    server.close();
    await once(server, "close");
  }
});

test("gateway forwards HTTP method, path, and query string", async () => {
  const response = await fetch(`${gatewayUrl}/api/v1/health?probe=1`);
  assert.equal(response.status, 201);
  assert.deepEqual(await response.json(), {
    method: "GET",
    url: "/api/v1/health?probe=1",
    body: "",
  });
});

test("gateway streams POST body and preserves multiple Set-Cookie headers", async () => {
  const response = await fetch(`${gatewayUrl}/api/v1/auth/login`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ user: "test" }),
  });
  assert.equal(response.status, 201);
  assert.deepEqual(await response.json(), {
    method: "POST",
    url: "/api/v1/auth/login",
    body: '{"user":"test"}',
  });
  const cookies = response.headers.getSetCookie();
  assert.equal(cookies.length, 2);
  assert.match(cookies[0], /^access=/);
  assert.match(cookies[1], /^refresh=/);
});

test("gateway rejects WebSocket upgrades instead of pretending to proxy them", async () => {
  const target = new URL(`${gatewayUrl}/ws/live`);
  const response = await new Promise((resolve, reject) => {
    const request = http.request({
      hostname: target.hostname,
      port: target.port,
      path: target.pathname,
      headers: { connection: "Upgrade", upgrade: "websocket" },
    }, (res) => {
      const chunks = [];
      res.on("data", (chunk) => chunks.push(chunk));
      res.on("end", () => resolve({
        status: res.statusCode,
        body: Buffer.concat(chunks).toString("utf8"),
      }));
    });
    request.on("error", reject);
    request.end();
  });
  assert.equal(response.status, 426);
  assert.match(JSON.parse(response.body).error, /persistent Render API host/i);
});
