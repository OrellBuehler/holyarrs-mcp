import { createServer } from "node:http";

const matches = (route, method, path) =>
  (route.method === undefined || route.method === method) &&
  (route.path instanceof RegExp ? route.path.test(path) : route.path === path);

export async function startMock() {
  let routes = [];
  let fallback = { status: 200, body: [] };
  let log = [];

  const server = createServer((req, reply) => {
    const chunks = [];
    req.on("data", (d) => chunks.push(d));
    req.on("end", () => {
      const body = Buffer.concat(chunks);
      const url = new URL(req.url, "http://mock");
      log.push({
        method: req.method,
        url: req.url,
        apiKey: req.headers["x-api-key"],
        accept: req.headers.accept,
        contentType: req.headers["content-type"],
        body: body.toString("utf8"),
      });
      const route = routes.find((r) => matches(r, req.method, url.pathname));
      let response = route ? route.response : fallback;
      if (Array.isArray(response)) {
        route.hits = (route.hits ?? 0) + 1;
        response = response[Math.min(route.hits, response.length) - 1];
      }
      if (response && response.hang) return;
      const status = response.status ?? 200;
      const headers = { ...(response.headers ?? {}) };
      let text = "";
      if (response.raw !== undefined) text = response.raw;
      else if (response.body !== undefined) {
        text = JSON.stringify(response.body);
        if (!Object.keys(headers).some((k) => k.toLowerCase() === "content-type"))
          headers["Content-Type"] = "application/json";
      }
      reply.writeHead(status, headers);
      reply.end(text);
    });
  });

  await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
  const origin = `http://127.0.0.1:${server.address().port}`;

  return {
    origin,
    setCase(next, otherwise) {
      routes = next.map((r) => ({ ...r, hits: 0 }));
      fallback = otherwise ?? { status: 200, body: [] };
      log = [];
    },
    take() {
      const out = log;
      log = [];
      return out;
    },
    close: () => {
      server.closeAllConnections();
      return new Promise((resolve) => server.close(resolve));
    },
  };
}
