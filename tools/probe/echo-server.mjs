import { createServer } from "node:http";

const port = Number(process.env.ECHO_PORT ?? 8787);
const server = createServer((req, res) => {
  console.log(`${req.method} ${req.url}\n  cookie: ${req.headers.cookie ?? "<none>"}`);
  const body = JSON.stringify({ cookie: req.headers.cookie ?? null, url: req.url });
  res.writeHead(200, { "content-type": "application/json; charset=utf-8" });
  res.end(body);
});
server.listen(port, "0.0.0.0", () => console.log(`echo server on ${port}`));
