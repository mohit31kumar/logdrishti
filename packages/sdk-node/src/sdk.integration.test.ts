import { createServer, type ServerResponse } from "node:http";
import { execFile, spawnSync } from "node:child_process";
import { promisify } from "node:util";
import { once } from "node:events";
import { setTimeout as delay } from "node:timers/promises";
import { mkdtemp, readdir, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import {
  initialize,
  SDK_VERSION,
  type LogDrishtiClient,
  type LogEvent,
  type SdkOptions,
} from "./index.js";

const LOGS = "/api/v1/ingest/logs";
type Recorded = {
  path: string;
  body: { logs?: LogEvent[] };
  authorization?: string;
  userAgent?: string;
};
type Handler = (req: Recorded, res: ServerResponse) => void;
function acknowledge(req: Recorded, res: ServerResponse) {
  res.writeHead(200, { "content-type": "application/json" });
  res.end(
    JSON.stringify({
      acknowledgedEventIds: req.body.logs?.map((event) => event.eventId) ?? [],
    }),
  );
}
const disposers: (() => Promise<unknown>)[] = [];
afterEach(async () => {
  for (const dispose of disposers.splice(0).reverse()) await dispose();
});
async function mock(handler: Handler = acknowledge) {
  const requests: Recorded[] = [];
  const server = createServer(async (req, res) => {
    const chunks: Buffer[] = [];
    for await (const chunk of req) chunks.push(Buffer.from(chunk));
    const request = {
      path: req.url ?? "",
      body: JSON.parse(Buffer.concat(chunks).toString()) as Recorded["body"],
      authorization: req.headers.authorization,
      userAgent: req.headers["user-agent"],
    };
    requests.push(request);
    handler(request, res);
  });
  server.listen(0, "127.0.0.1");
  await once(server, "listening");
  disposers.push(async () => {
    server.closeAllConnections();
    await new Promise<void>((resolve) => server.close(() => resolve()));
  });
  const address = server.address();
  if (!address || typeof address === "string")
    throw new Error("Expected TCP server");
  return {
    endpoint: "http://127.0.0.1:" + address.port,
    requests,
    logs: () =>
      requests.filter((r) => r.path === LOGS).flatMap((r) => r.body.logs ?? []),
  };
}
function start(
  endpoint: string,
  overrides: Partial<SdkOptions> = {},
): LogDrishtiClient {
  const client = initialize({
    endpoint,
    apiKey: "secret-test-key",
    service: "test-service",
    environment: "test",
    capture: {
      console: false,
      stdout: false,
      stderr: false,
      errors: false,
      warnings: false,
    },
    flushIntervalMs: 60000,
    heartbeatIntervalMs: 300000,
    requestTimeoutMs: 500,
    ...overrides,
  });
  disposers.push(() => client.shutdown({ timeoutMs: 200 }));
  return client;
}
describe("SDK transport and capture", () => {
  it("imports without hooks and fails open on bad options", () => {
    const write = process.stdout.write,
      log = console.log;
    const count = process.listenerCount("uncaughtExceptionMonitor");
    const c = start("http://example.com");
    expect(c.getStats().active).toBe(false);
    expect(process.stdout.write).toBe(write);
    expect(console.log).toBe(log);
    expect(process.listenerCount("uncaughtExceptionMonitor")).toBe(count);
  });
  it("sends structured events, filters low levels and sends a stable session", async () => {
    const server = await mock();
    const c = start(server.endpoint);
    c.log("debug", "ignore");
    c.log("info", "hello", { id: 42 });
    c.log("error", new Error("test failure"));
    const stats = await c.flush();
    expect(stats.acknowledged).toBe(2);
    const logs = server.logs();
    expect(logs).toHaveLength(2);
    expect(logs[0]).toMatchObject({
      schemaVersion: 1,
      sessionId: c.sessionId,
      instanceId: c.instanceId,
      sequence: 0,
      source: "manual",
      service: "test-service",
    });
    expect(logs[1]?.error?.message).toBe("test failure");
    expect(
      server.requests.filter((r) => r.path === LOGS)[0]?.authorization,
    ).toBe("Bearer secret-test-key");
    expect(server.requests.filter((r) => r.path === LOGS)[0]?.userAgent).toBe(
      `LogDrishti-Node/${SDK_VERSION}`,
    );
    await delay(30);
    await c.shutdown();
    expect(
      server.requests.some((r) => r.path === "/api/v1/ingest/session/start"),
    ).toBe(true);
    expect(
      server.requests.some((r) => r.path === "/api/v1/ingest/heartbeat"),
    ).toBe(true);
    expect(
      server.requests.some((r) => r.path === "/api/v1/ingest/session/end"),
    ).toBe(true);
  });
  it("redacts nested fields, literals, bearer tokens and stack messages before transmission", async () => {
    const server = await mock();
    const c = start(server.endpoint, {
      redaction: { fields: ["customer.phone"], literals: ["private-value"] },
    });
    c.log(
      "info",
      {
        password: "pass-value",
        customer: { phone: "phone-value", name: "Visible" },
        safe: "private-value",
      },
      "authorization: Bearer auth-value",
      "secret-test-key",
    );
    c.log("error", new Error("password=error-value"));
    c.log("info", "password=%s", "format-secret");
    c.log("info", "cookie: session=foo-secret; another=bar-secret");
    await c.flush();
    const json = JSON.stringify(server.logs());
    for (const forbidden of [
      "pass-value",
      "phone-value",
      "private-value",
      "auth-value",
      "secret-test-key",
      "error-value",
      "format-secret",
      "foo-secret",
      "bar-secret",
    ])
      expect(json).not.toContain(forbidden);
    expect(json).toContain("Visible");
    expect(json).toContain("[REDACTED]");
  });
  it("supports explicitly disabled redaction", async () => {
    const server = await mock();
    const c = start(server.endpoint, { redaction: { enabled: false } });
    c.log("info", { password: "intentionally-visible" });
    await c.flush();
    expect(server.logs()[0]?.message).toContain("intentionally-visible");
  });
  it("handles getters, proxies, cyclic objects, bigint and oversized logs", async () => {
    const server = await mock();
    const c = start(server.endpoint, {
      maxEventBytes: 1024,
      maxRequestBytes: 4096,
    });
    let calls = 0;
    const cyclic: Record<string, unknown> = { big: 2n };
    cyclic.self = cyclic;
    Object.defineProperty(cyclic, "trap", {
      enumerable: true,
      get() {
        calls++;
        throw Error("not allowed");
      },
    });
    c.log(
      "info",
      cyclic,
      new Proxy(
        {},
        {
          ownKeys() {
            throw Error("no");
          },
        },
      ),
    );
    c.log("error", "😀".repeat(10000));
    await c.flush();
    expect(calls).toBe(0);
    expect(server.logs()).toHaveLength(2);
    expect(server.logs()[0]?.message).toContain("[Circular]");
    for (const event of server.logs())
      expect(Buffer.byteLength(JSON.stringify(event))).toBeLessThanOrEqual(
        1024,
      );
  });
  it("does not lose events on an incomplete ACK and retries stable event IDs", async () => {
    let count = 0;
    const server = await mock((r, res) => {
      if (r.path === LOGS && count++ === 0) {
        res.writeHead(200);
        res.end('{"acknowledgedEventIds":[]}');
      } else acknowledge(r, res);
    });
    const c = start(server.endpoint, { retryMaxMs: 100 });
    c.log("info", "retry me");
    await c.flush();
    expect(c.getStats().queuedEvents).toBe(1);
    expect(c.getStats().acknowledged).toBe(0);
    await delay(120);
    await c.flush();
    expect(c.getStats().acknowledged).toBe(1);
    expect(server.logs()).toHaveLength(2);
    expect(server.logs()[0]?.eventId).toBe(server.logs()[1]?.eventId);
  });
  it("backs off on HTTP 429 and supports explicit resume", async () => {
    let count = 0;
    const server = await mock((r, res) => {
      if (r.path === LOGS && count++ === 0) {
        res.writeHead(429, { "retry-after": "1" });
        res.end();
      } else acknowledge(r, res);
    });
    const c = start(server.endpoint, { retryMaxMs: 100 });
    c.log("info", "rate limited");
    await c.flush();
    await c.flush();
    expect(count).toBe(1);
    expect(c.getStats().queuedEvents).toBe(1);
    c.resume();
    await c.flush();
    expect(count).toBe(2);
    expect(c.getStats().acknowledged).toBe(1);
  });
  it("suspends on auth rejection without leaking response contents", async () => {
    const server = await mock((r, res) => {
      if (r.path === LOGS) {
        res.writeHead(401);
        res.end("sensitive-response");
      } else acknowledge(r, res);
    });
    const c = start(server.endpoint);
    c.log("error", "retain");
    await c.flush();
    expect(c.getStats()).toMatchObject({
      suspended: true,
      queuedEvents: 1,
      lastError: "HTTP 401",
    });
    await c.flush();
    expect(server.logs()).toHaveLength(1);
    expect(JSON.stringify(c.getStats())).not.toContain("sensitive-response");
  });
  it("does not follow redirects or send an API key to another origin", async () => {
    const destination = await mock();
    const server = await mock((r, res) => {
      if (r.path === LOGS) {
        res.writeHead(302, { location: destination.endpoint });
        res.end();
      } else acknowledge(r, res);
    });
    const c = start(server.endpoint);
    c.log("info", "never forward");
    await c.flush();
    expect(c.getStats().suspended).toBe(true);
    expect(destination.requests).toHaveLength(0);
  });
  it("bounds queue size and preferentially retains errors", async () => {
    const server = await mock();
    const c = start(server.endpoint, { maxBufferEvents: 2 });
    c.log("info", "old");
    c.log("info", "new");
    c.log("error", "critical");
    c.log("info", "last");
    expect(c.getStats()).toMatchObject({ queuedEvents: 2, dropped: 2 });
    await c.flush();
    expect(server.logs().map((e) => e.level)).toContain("error");
  });
  it("handles stalled HTTP requests within a deadline and preserves the queue", async () => {
    const server = await mock((r, res) => {
      if (r.path !== LOGS) acknowledge(r, res);
    });
    const c = start(server.endpoint, { requestTimeoutMs: 80 });
    c.log("info", "stalled");
    await c.flush({ timeoutMs: 300 });
    expect(c.getStats()).toMatchObject({
      queuedEvents: 1,
      acknowledged: 0,
      failures: 1,
    });
  });
  it("persists only redacted logs and recovers unacknowledged events after restart", async () => {
    const directory = await mkdtemp(join(tmpdir(), "logdrishti-test-"));
    disposers.push(() => rm(directory, { recursive: true, force: true }));
    let offline = true;
    const server = await mock((r, res) => {
      if (r.path === LOGS && offline) {
        res.writeHead(503);
        res.end();
      } else acknowledge(r, res);
    });
    let c = start(server.endpoint, {
      diskBuffer: { enabled: true, directory },
      retryMaxMs: 100,
    });
    c.log("error", { password: "must-not-spool" });
    await c.flush();
    expect(c.getStats()).toMatchObject({ diskEvents: 1, queuedEvents: 0 });
    const scope = (await readdir(directory))[0]!;
    const files = await readdir(join(directory, scope));
    const file = files.find((f) => f.endsWith(".json"))!;
    const persisted = await readFile(join(directory, scope, file), "utf8");
    expect(persisted).not.toContain("must-not-spool");
    const eventId = JSON.parse(persisted).eventId;
    await c.shutdown();
    offline = false;
    c = start(server.endpoint, { diskBuffer: { enabled: true, directory } });
    await c.flush();
    expect(c.getStats()).toMatchObject({ acknowledged: 1, diskEvents: 0 });
    expect(server.logs().at(-1)?.eventId).toBe(eventId);
  });
  it("respects serialized request and event limits while draining multiple batches", async () => {
    const server = await mock();
    const c = start(server.endpoint, {
      maxEventBytes: 1024,
      maxRequestBytes: 4096,
      batchSize: 10,
    });
    for (let i = 0; i < 15; i++) c.log("info", "x".repeat(800), i);
    await c.flush();
    expect(c.getStats().acknowledged).toBe(15);
    const requests = server.requests.filter((r) => r.path === LOGS);
    expect(requests.length).toBeGreaterThan(1);
    for (const r of requests)
      expect(Buffer.byteLength(JSON.stringify(r.body))).toBeLessThanOrEqual(
        4096,
      );
  });
  it("flushes multiple pending memory batches to disk during an outage", async () => {
    const directory = await mkdtemp(join(tmpdir(), "logdrishti-multi-test-"));
    disposers.push(() => rm(directory, { recursive: true, force: true }));
    const server = await mock((r, res) => {
      if (r.path === LOGS) {
        res.writeHead(503);
        res.end();
      } else acknowledge(r, res);
    });
    const c = start(server.endpoint, {
      batchSize: 2,
      diskBuffer: { enabled: true, directory },
    });
    for (let i = 0; i < 5; i++) c.log("info", "offline", i);
    await c.shutdown();
    expect(c.getStats()).toMatchObject({
      diskEvents: 5,
      queuedEvents: 0,
      acknowledged: 0,
    });
  });
  it("restores hooks and ignores repeat initialize calls", async () => {
    const server = await mock();
    const original = console.log;
    const stream = process.stdout.write;
    const count = process.listenerCount("uncaughtExceptionMonitor");
    const c = start(server.endpoint, {
      capture: {
        console: true,
        stdout: true,
        stderr: false,
        errors: true,
        warnings: false,
      },
    });
    expect(console.log).not.toBe(original);
    expect(process.stdout.write).not.toBe(stream);
    expect(start(server.endpoint)).toBe(c);
    await c.shutdown();
    expect(console.log).toBe(original);
    expect(process.stdout.write).toBe(stream);
    expect(process.listenerCount("uncaughtExceptionMonitor")).toBe(count);
  });
});

describe("built SDK in a real Node process", () => {
  const esm = new URL("../dist/index.js", import.meta.url).href;
  const cjs = new URL("../dist/index.cjs", import.meta.url).pathname;
  it("preserves terminal writes and callbacks, avoids console/stdout duplicates, and shares ESM/CJS singleton", async () => {
    const server = await mock();
    const code = String.raw`
      import { initialize } from ${JSON.stringify(esm)};
      import { createRequire } from "node:module";
      const require=createRequire(import.meta.url);
      const options={endpoint:${JSON.stringify(server.endpoint)},apiKey:"child-key",service:"child",environment:"test",flushIntervalMs:60000};
      const client=initialize(options);
      if(require(${JSON.stringify(cjs)}).initialize(options)!==client)throw Error("duplicate singleton");
      console.log("console-probe");
      await new Promise((resolve,reject)=>process.stdout.write("stdout-probe\n",(e)=>e?reject(e):resolve()));
      process.stderr.write("stderr-probe\n");
      await client.flush();
      await client.shutdown();
      console.log("after-shutdown");
    `;
    const output = await promisify(execFile)(
      process.execPath,
      ["--input-type=module", "-e", code],
      { timeout: 10000 },
    );
    expect(output.stdout).toContain("console-probe");
    expect(output.stdout).toContain("stdout-probe");
    expect(output.stderr).toContain("stderr-probe");
    expect(output.stdout).toContain("after-shutdown");
    const logs = server.logs();
    expect(
      logs.filter((e) => e.message.includes("console-probe")),
    ).toHaveLength(1);
    expect(logs.find((e) => e.message.includes("console-probe"))?.source).toBe(
      "console",
    );
    expect(logs.find((e) => e.message.includes("stdout-probe"))?.source).toBe(
      "stdout",
    );
    expect(logs.find((e) => e.message.includes("stderr-probe"))?.source).toBe(
      "stderr",
    );
    expect(logs.some((e) => e.message.includes("after-shutdown"))).toBe(false);
  }, 15000);
  it("does not change a fatal exception or unhandled rejection exit", () => {
    for (const action of [
      'setImmediate(()=>{throw Error("fatal-probe")})',
      'Promise.reject(Error("fatal-probe"))',
    ]) {
      const code = String.raw`import { initialize } from ${JSON.stringify(esm)};initialize({endpoint:"http://127.0.0.1:1",apiKey:"child-key",service:"child",environment:"test"});${action};`;
      const result = spawnSync(
        process.execPath,
        ["--unhandled-rejections=strict", "--input-type=module", "-e", code],
        { encoding: "utf8", timeout: 3000 },
      );
      expect(result.status).toBe(1);
      expect(result.stderr).toContain("fatal-probe");
    }
  });
  it("preloads explicitly from environment and captures startup output", async () => {
    const server = await mock();
    const register = new URL("../dist/register.cjs", import.meta.url).pathname;
    const code = 'console.info("preload-probe");setTimeout(()=>{},1200);';
    const output = await promisify(execFile)(
      process.execPath,
      ["--require", register, "-e", code],
      {
        timeout: 5000,
        env: {
          ...process.env,
          LOGDRISHTI_ENDPOINT: server.endpoint,
          LOGDRISHTI_API_KEY: "child-key",
          LOGDRISHTI_SERVICE: "preload",
          LOGDRISHTI_ENVIRONMENT: "test",
          LOGDRISHTI_ENABLED: "true",
        },
      },
    );
    expect(output.stdout).toContain("preload-probe");
    expect(
      server
        .logs()
        .some(
          (e) => e.message.includes("preload-probe") && e.service === "preload",
        ),
    ).toBe(true);
  }, 10000);
  it("recovers the redacted spool after an abrupt process exit", async () => {
    const directory = await mkdtemp(join(tmpdir(), "logdrishti-crash-test-"));
    disposers.push(() => rm(directory, { recursive: true, force: true }));
    let offline = true;
    const server = await mock((r, res) => {
      if (r.path === LOGS && offline) {
        res.writeHead(503);
        res.end();
      } else acknowledge(r, res);
    });
    const options = {
      endpoint: server.endpoint,
      apiKey: "secret-test-key",
      service: "test-service",
      environment: "test",
      diskBuffer: { enabled: true, directory },
      capture: {
        console: false,
        stdout: false,
        stderr: false,
        errors: false,
        warnings: false,
      },
    };
    const code = String.raw`import { initialize } from ${JSON.stringify(esm)};const c=initialize(${JSON.stringify(options)});c.log("error",{password:"crash-secret"});await c.flush();if(c.getStats().diskEvents!==1)process.exit(2);process.exit(0);`;
    await promisify(execFile)(
      process.execPath,
      ["--input-type=module", "-e", code],
      { timeout: 5000 },
    );
    offline = false;
    const client = start(server.endpoint, {
      diskBuffer: { enabled: true, directory },
    });
    await client.flush();
    expect(client.getStats()).toMatchObject({ diskEvents: 0, acknowledged: 1 });
    expect(JSON.stringify(server.logs())).not.toContain("crash-secret");
  }, 10000);
  it("does not keep an otherwise idle host process alive", () => {
    const code = String.raw`import { initialize } from ${JSON.stringify(esm)};initialize({endpoint:"http://127.0.0.1:1",apiKey:"child-key",service:"child",environment:"test"});`;
    const result = spawnSync(
      process.execPath,
      ["--input-type=module", "-e", code],
      { encoding: "utf8", timeout: 2500 },
    );
    expect(result.error).toBeUndefined();
    expect(result.status).toBe(0);
  });
});
