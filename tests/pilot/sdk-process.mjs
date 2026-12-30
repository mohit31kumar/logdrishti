// Monitored application fixture. Never point it at a real project's endpoint.
import { initialize } from "../../packages/sdk-node/dist/index.js";
import { requestLogging } from "../../packages/sdk-express/dist/index.js";
import { EventEmitter } from "node:events";
import { attachSocketLogging } from "../../packages/sdk-socketio/dist/index.js";

const client = initialize({
  endpoint: process.env.PILOT_INGEST_ORIGIN,
  apiKey: process.env.PILOT_INGEST_KEY,
  service: "pilot-app",
  environment: "local",
  batchSize: 25,
  flushIntervalMs: 100,
  heartbeatIntervalMs: 500,
  requestTimeoutMs: 1000,
  retryMaxMs: 1000,
  diskBuffer: {
    enabled: true,
    directory: process.env.PILOT_SPOOL,
    maxBytes: 1024 * 1024,
  },
});
process.send?.({ ready: true, sessionId: client.sessionId });
process.on("message", async ({ id, action, message }) => {
  try {
    if (action === "capture") {
      console.log("Pilot console started");
      process.stdout.write("Pilot stdout marker\n");
      process.stderr.write("Pilot stderr marker\n");
      client.log("error", "Pilot application error", {
        password: "pilot-redaction-fixture",
      });
      const response = new EventEmitter();
      response.statusCode = 200;
      requestLogging(client)(
        { method: "GET", route: { path: "/pilot" } },
        response,
        () => {},
      );
      response.emit("finish");
      const server = new EventEmitter();
      const socket = new EventEmitter();
      const detach = attachSocketLogging(server, client);
      server.emit("connection", socket);
      socket.emit("disconnect", "transport close");
      detach();
    } else if (action === "emit") {
      console.log(message);
    } else if (action === "burst") {
      for (let i = 0; i < 100; i++) client.log("info", "Pilot burst " + i);
    } else if (action === "crash") {
      // Preserve and observe native fatal termination; delivery after a fatal
      // exception is intentionally not guaranteed by an asynchronous SDK.
      setImmediate(() => {
        throw new Error("Synthetic pilot crash");
      });
      return;
    } else if (action === "shutdown") {
      const stats = await client.shutdown({ timeoutMs: 8000 });
      process.send?.({ id, stats }, () => process.disconnect());
      return;
    }
    const stats = await client.flush({ timeoutMs: 3000 });
    process.send?.({ id, stats });
  } catch {
    process.send?.({ id, failure: true });
  }
});
