// A loopback-only mock receiver to demonstrate Phase 02 without the future backend.
import { createServer } from "node:http";
import { once } from "node:events";
import { initialize } from "../packages/sdk-node/dist/index.js";
const received = [];
const server = createServer(async (req, res) => {
  try {
    const chunks = [];
    for await (const chunk of req) chunks.push(chunk);
    const body = JSON.parse(Buffer.concat(chunks).toString("utf8"));
    if (req.url === "/api/v1/ingest/logs") {
      received.push(...body.logs);
      res.writeHead(200, { "content-type": "application/json" });
      res.end(
        JSON.stringify({
          acknowledgedEventIds: body.logs.map((event) => event.eventId),
        }),
      );
    } else {
      res.writeHead(204);
      res.end();
    }
  } catch {
    res.writeHead(400);
    res.end();
  }
});
server.listen(0, "127.0.0.1");
await once(server, "listening");
const client = initialize({
  endpoint: "http://127.0.0.1:" + server.address().port,
  apiKey: "demo-only",
  service: "example",
  environment: "development",
});
console.log("Demo server started");
client.log("info", "Example profile", {
  password: "fictional-secret",
  name: "Example",
});
console.warn("Sample warning");
await client.flush();
await client.shutdown();
console.log(
  "Remote mock received:",
  received.map(({ level, source, message }) => ({ level, source, message })),
);
const stats = client.getStats();
console.log("SDK counters:", stats);
if (stats.acknowledged !== 3 || stats.dropped !== 0) process.exitCode = 1;
server.closeAllConnections();
server.close();
