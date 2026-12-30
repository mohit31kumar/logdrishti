// End-to-end acceptance pilot. No Docker, deployed systems, or production data.
import assert from "node:assert/strict";
import { fork, spawn } from "node:child_process";
import { randomBytes, randomUUID } from "node:crypto";
import { once } from "node:events";
import { readFile, mkdtemp, rm } from "node:fs/promises";
import { createServer, request } from "node:http";
import { createRequire } from "node:module";
import { tmpdir } from "node:os";
import { resolve, sep } from "node:path";
import { fileURLToPath } from "node:url";
import { chromium, expect } from "@playwright/test";
import {
  createDatabase,
  createMigrator,
} from "../../packages/database/dist/index.js";
import {
  createRedis,
  closeRedis,
  MAINTENANCE_QUEUE,
} from "../../packages/redis/dist/index.js";
import { createApp } from "../../apps/server/dist/app.js";
import { createSecurity } from "../../apps/server/dist/security.js";
import { readEnvironment } from "../../packages/shared/dist/index.js";

const root = fileURLToPath(new URL("../..", import.meta.url));
const dbUrl = process.env.PILOT_DATABASE_URL;
const redisUrl = process.env.PILOT_REDIS_URL;
if (process.env.LOGDRISHTI_PILOT_DISPOSABLE !== "true" || !dbUrl || !redisUrl)
  throw new Error(
    "Explicit disposable pilot database and Redis configuration required. See docs/release/local-pilot.md.",
  );
const postgres = new URL(dbUrl);
const redisAddress = new URL(redisUrl);
const loopback = (url) =>
  ["127.0.0.1", "localhost", "[::1]"].includes(url.hostname);
assert(
  ["postgres:", "postgresql:"].includes(postgres.protocol) &&
    loopback(postgres) &&
    postgres.pathname === "/logdrishti_pilot",
  "Use a disposable loopback database named logdrishti_pilot",
);
assert(
  redisAddress.protocol === "redis:" &&
    loopback(redisAddress) &&
    redisAddress.port === "6381" &&
    ["", "/", "/0"].includes(redisAddress.pathname),
  "Use a separate disposable loopback Redis server on port 6381, database 0",
);

const deadline = setTimeout(() => {
  console.error("Local pilot exceeded its 150-second safety deadline");
  for (const child of children) child.kill("SIGTERM");
  process.exit(1);
}, 150000);
const delay = (ms) => new Promise((r) => setTimeout(r, ms));
async function waitFor(check, label, timeout = 15000) {
  const end = Date.now() + timeout;
  while (Date.now() < end) {
    if (await check()) return;
    await delay(150);
  }
  throw new Error("Timed out: " + label);
}
const db = createDatabase({ url: dbUrl });
const redis = createRedis(redisUrl);
const shutdown = new AbortController();
const mail = new Map();
const streams = new Set();
const children = [];
const childErrors = new Map();
let browser, queue, server, relay, app;
let apiUnavailable = false,
  ingestionUnavailable = false;
const spool = await mkdtemp(resolve(tmpdir(), "logdrishti-pilot-"));
const dashboard = resolve(root, "apps/dashboard/dist");
const listen = async (s) => {
  s.listen(0, "127.0.0.1");
  await once(s, "listening");
  return "http://127.0.0.1:" + s.address().port;
};
const close = async (s) => {
  if (!s?.listening) return;
  s.closeAllConnections();
  await new Promise((r) => s.close(r));
};
const count = async (sql, bind) => {
  const [records] = await db.query(sql, { bind });
  return Number(records[0]?.count ?? 0);
};
function launchSdk(endpoint, key) {
  const child = fork(resolve(root, "tests/pilot/sdk-process.mjs"), [], {
    env: {
      ...process.env,
      PILOT_INGEST_ORIGIN: endpoint,
      PILOT_INGEST_KEY: key,
      PILOT_SPOOL: spool,
    },
    stdio: ["ignore", "pipe", "pipe", "ipc"],
  });
  children.push(child);
  const output = { stdout: "", stderr: "" };
  child.stdout.on("data", (data) => {
    output.stdout = (output.stdout + data.toString()).slice(-16000);
  });
  child.stderr.on("data", (data) => {
    output.stderr = (output.stderr + data.toString()).slice(-16000);
  });
  childErrors.set(child, output);
  return child;
}
async function command(child, action, message) {
  const id = randomUUID();
  const result = new Promise((fulfill, reject) => {
    const done = (data) => {
      if (data.id !== id) return;
      clearTimeout(timer);
      child.off("message", done);
      if (data.failure) reject(new Error("Pilot SDK operation failed"));
      else fulfill(data.stats);
    };
    const timer = setTimeout(() => {
      child.off("message", done);
      reject(new Error("Pilot SDK IPC timed out: " + action));
    }, 15000);
    child.on("message", done);
  });
  child.send({ id, action, message });
  return result;
}
let stage = "startup";
try {
  await db.authenticate();
  await createMigrator(db).up();
  await redis.connect();
  assert.equal(await redis.ping(), "PONG");
  // Same-origin production dashboard build, real Express routes, test-only
  // in-memory mail delivery. No browser route mocking or auth bypass.
  server = createServer(async (req, res) => {
    const path = new URL(req.url, "http://127.0.0.1").pathname;
    if (path.startsWith("/api/")) {
      if (apiUnavailable && /\/projects\/[^/]+\/(logs|stream)$/.test(path)) {
        res.writeHead(503, { "Content-Type": "application/json" });
        return res.end(JSON.stringify({ error: "Synthetic local outage" }));
      }
      if (path.endsWith("/stream")) {
        streams.add(res);
        res.on("close", () => streams.delete(res));
      }
      return app(req, res);
    }
    if (req.method !== "GET") {
      res.writeHead(405);
      return res.end();
    }
    const asset = path.startsWith("/assets/");
    const selected = asset
      ? resolve(dashboard, "." + path)
      : resolve(dashboard, "index.html");
    if (!selected.startsWith(dashboard + sep)) {
      res.writeHead(404);
      return res.end();
    }
    try {
      const content = await readFile(selected);
      res.setHeader(
        "Content-Type",
        asset
          ? selected.endsWith(".css")
            ? "text/css"
            : "text/javascript"
          : "text/html; charset=utf-8",
      );
      res.end(content);
    } catch {
      res.writeHead(404);
      res.end();
    }
  });
  const origin = await listen(server);
  const env = readEnvironment({
    NODE_ENV: "test",
    DATABASE_URL: dbUrl,
    REDIS_URL: redisUrl,
    REGISTRATION_MODE: "public",
  });
  const security = createSecurity({
    db,
    redis,
    env,
    origin,
    signingKey: randomBytes(32).toString("hex"),
    shutdownSignal: shutdown.signal,
    mail: async (to, _subject, text) => {
      mail.set(to, text);
    },
  });
  app = createApp({
    security,
    databaseReady: async () => {
      await db.authenticate();
      return true;
    },
    redisReady: async () => (await redis.ping()) === "PONG",
  });
  assert.equal((await fetch(origin + "/api/v1/health/ready")).status, 200);

  // Actual worker executable on the dedicated pilot queue and database.
  const worker = spawn(
    process.execPath,
    [resolve(root, "apps/worker/dist/index.js")],
    {
      env: {
        ...process.env,
        NODE_ENV: "test",
        DATABASE_URL: dbUrl,
        DATABASE_SSL: "false",
        REDIS_URL: redisUrl,
      },
      stdio: ["ignore", "pipe", "pipe"],
    },
  );
  children.push(worker);
  let workerReady = false;
  worker.stdout.on("data", (chunk) => {
    if (chunk.toString().includes("Maintenance worker ready"))
      workerReady = true;
  });
  worker.stderr.resume();
  await waitFor(() => workerReady, "actual BullMQ worker startup");
  const require = createRequire(resolve(root, "apps/worker/package.json"));
  const { Queue } = require("bullmq");
  queue = new Queue(MAINTENANCE_QUEUE, {
    connection: {
      host: redisAddress.hostname.replace(/^\[|\]$/g, ""),
      port: 6381,
      db: 0,
      username: redisAddress.username
        ? decodeURIComponent(redisAddress.username)
        : undefined,
      password: redisAddress.password
        ? decodeURIComponent(redisAddress.password)
        : undefined,
      maxRetriesPerRequest: null,
    },
  });

  stage = "browser authentication, account and project setup";
  browser = await chromium.launch(
    process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE
      ? { executablePath: process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE }
      : {},
  );
  const page = await browser.newPage();
  const email = "pilot-" + randomUUID() + "@example.invalid";
  let password = "Pilot-local-only-" + randomBytes(12).toString("hex");
  await page.goto(origin);
  await page.getByRole("button", { name: "Create account" }).click();
  await page.getByLabel("Full name").fill("Local Pilot");
  await page.getByLabel("Email").fill(email);
  await page.getByLabel("Password", { exact: true }).fill(password);
  await page.getByRole("button", { name: "Continue", exact: true }).click();
  await expect(
    page.getByText("Check your email for a verification link."),
  ).toBeVisible();
  await waitFor(() => mail.has(email), "verification mail");
  await page.goto(mail.get(email));
  await page.reload();
  await page.getByRole("button", { name: "Verify email" }).click();
  await expect(
    page.getByText("Email verified. Sign in to continue."),
  ).toBeVisible();
  await page.getByLabel("Email").fill(email);
  await page.getByLabel("Password", { exact: true }).fill(password);
  await page.getByRole("button", { name: "Sign in", exact: true }).click();
  await page
    .getByRole("button", { name: "Create project", exact: true })
    .click();
  await page.getByLabel("Name", { exact: true }).fill("Local pilot");
  await page.getByRole("button", { name: "Create", exact: true }).click();
  await expect(page.getByRole("heading", { name: "Live logs" })).toBeVisible();
  const project = await page
    .getByLabel("Project", { exact: true })
    .inputValue();
  assert(project);
  await page.getByRole("button", { name: "API keys" }).click();
  await page.getByLabel("Key name").fill("Pilot scoped key");
  await page.getByLabel("Service", { exact: true }).fill("pilot-app");
  await page.getByLabel("Environment", { exact: true }).fill("local");
  await page.getByRole("button", { name: "Create key" }).click();
  await expect(page.getByText("Copy the key — shown only once")).toBeVisible();
  const key = await page.locator(".secret code").innerText();
  assert(/^ld_[A-Za-z0-9_-]{43}$/.test(key));
  await expect(page.locator(".work-panel pre")).toContainText(
    'service: "pilot-app", environment: "local"',
  );
  await page.getByRole("button", { name: "Dismiss" }).click();
  assert.equal(await page.locator(".secret code").count(), 0);
  await page.getByRole("button", { name: "Live logs" }).click();
  await expect(page.locator(".status")).toHaveText("Live");

  stage = "SDK capture, terminal preservation, redaction and live streaming";
  // Relay only transports SDK requests. Controlled fault injection never touches
  // other services or the dashboard connection.
  relay = createServer((req, res) => {
    if (ingestionUnavailable) {
      req.socket.destroy();
      return;
    }
    const target = request(
      origin + req.url,
      { method: req.method, headers: req.headers },
      (upstream) => {
        res.writeHead(upstream.statusCode, upstream.headers);
        upstream.pipe(res);
      },
    );
    target.on("error", () => {
      if (!res.headersSent) res.writeHead(502);
      res.end();
    });
    req.pipe(target);
  });
  const ingestOrigin = await listen(relay);
  const sdk = launchSdk(ingestOrigin, key);
  const [ready] = await once(sdk, "message");
  assert(ready.ready);
  await command(sdk, "capture");
  const history = async (qs = "") => {
    const response = await page.request.get(
      origin + "/api/v1/projects/" + project + "/logs" + qs,
    );
    assert.equal(response.status(), 200);
    return response.json();
  };
  await waitFor(
    async () => (await history()).length === 7,
    "seven captured SDK and adapter records",
  );
  const original = childErrors.get(sdk);
  assert(
    original.stdout.includes("Pilot console started") &&
      original.stdout.includes("Pilot stdout marker") &&
      original.stderr.includes("Pilot stderr marker"),
    "Original terminal output was not preserved",
  );
  const entries = await history();
  assert.equal(new Set(entries.map((e) => e.payload.eventId)).size, 7);
  assert(
    !JSON.stringify(entries).includes("pilot-redaction-fixture"),
    "Synthetic secret reached history",
  );
  for (const source of ["console", "stdout", "stderr", "adapter", "manual"])
    assert(
      entries.some((e) => e.payload.source === source),
      "Missing SDK source " + source,
    );
  await expect(
    page.getByText("Pilot application error", { exact: false }).first(),
  ).toBeVisible();
  await page.getByLabel("Log level").selectOption("error");
  await expect(
    page.getByText("Pilot application error", { exact: false }).first(),
  ).toBeVisible();
  await expect(
    page.getByText("Pilot console started", { exact: true }),
  ).toHaveCount(0);
  await page.getByLabel("Log level").selectOption("");

  stage = "SDK outage and durable recovery";
  ingestionUnavailable = true;
  const offline = await command(sdk, "emit", "Pilot buffered recovery marker");
  assert(
    offline.diskEvents + offline.queuedEvents > 0,
    "Offline message was not buffered",
  );
  await waitFor(
    async () =>
      !(await history("?q=Pilot%20buffered%20recovery%20marker")).length,
    "only acknowledged data is visible",
  );
  ingestionUnavailable = false;
  await waitFor(
    async () =>
      (await history("?q=Pilot%20buffered%20recovery%20marker")).length === 1,
    "buffered log delivered once after network restored",
  );
  await expect(
    page.getByText("Pilot buffered recovery marker", { exact: true }),
  ).toBeVisible();

  stage = "browser reconnect and replay after API outage";
  apiUnavailable = true;
  for (const stream of streams) stream.destroy();
  await expect(page.locator(".status")).toHaveText("Disconnected", {
    timeout: 12000,
  });
  await command(sdk, "emit", "Pilot SSE replay marker");
  apiUnavailable = false;
  await expect(page.locator(".status")).toHaveText("Live", { timeout: 15000 });
  await expect(
    page.getByText("Pilot SSE replay marker", { exact: true }),
  ).toBeVisible();

  stage = "native worker, session lifecycle and bounded burst";
  const start = performance.now();
  await command(sdk, "burst");
  await waitFor(
    async () => (await history("?q=Pilot%20burst&limit=200")).length === 100,
    "100-event burst persisted",
  );
  const elapsed = Math.round(performance.now() - start);
  await page.getByRole("button", { name: "Service health" }).click();
  await expect(page.getByText("online", { exact: true })).toBeVisible();
  const stopped = await command(sdk, "shutdown");
  assert.equal(stopped.queuedEvents + stopped.diskEvents, 0);
  assert.equal(stopped.dropped, 0);
  await waitFor(async () => {
    const [rows] = await db.query(
      "SELECT ended_at FROM service_sessions WHERE project_id=$1 AND session_id=$2",
      { bind: [project, ready.sessionId] },
    );
    return Boolean(rows[0]?.ended_at);
  }, "graceful session end");

  // A second monitored process terminates with an uncaught exception. Preserve
  // the native exit, but do not assert that its final log was delivered.
  const crashing = launchSdk(ingestOrigin, key);
  const [crashReady] = await once(crashing, "message");
  await command(crashing, "emit", "Pilot acknowledged before crash");
  await waitFor(
    async () =>
      (await history("?q=Pilot%20acknowledged%20before%20crash")).length === 1,
    "pre-crash record durable",
  );
  await waitFor(
    async () =>
      (await count(
        "SELECT count(*) FROM service_sessions WHERE project_id=$1 AND session_id=$2",
        [project, crashReady.sessionId],
      )) === 1,
    "crashing session registered",
  );
  const exited = once(crashing, "exit");
  crashing.send({ id: randomUUID(), action: "crash" });
  const [exitCode] = await exited;
  assert.notEqual(
    exitCode,
    0,
    "SDK changed the application's fatal exit semantics",
  );
  assert(childErrors.get(crashing).stderr.includes("Synthetic pilot crash"));
  // Backdate only this test session to exercise status transitions without
  // waiting two real minutes. Offline means loss of contact, not proven crash.
  await db.query(
    "UPDATE service_sessions SET last_seen=now()-interval '3 minutes' WHERE project_id=$1 AND session_id=$2",
    { bind: [project, crashReady.sessionId] },
  );
  const sessions = await (
    await page.request.get(origin + "/api/v1/projects/" + project + "/sessions")
  ).json();
  assert.equal(
    sessions.find((s) => s.session_id === ready.sessionId)?.status,
    "ended",
  );
  assert.equal(
    sessions.find((s) => s.session_id === crashReady.sessionId)?.status,
    "offline",
  );

  await db.query(
    "UPDATE log_events SET received_at=now()-interval '8 days' WHERE project_id=$1 AND event_id=$2",
    { bind: [project, entries[0].payload.eventId] },
  );
  const job = await queue.add("retention", {});
  await waitFor(
    async () => (await job.getState()) === "completed",
    "real retention worker job",
  );
  assert.equal(
    await count(
      "SELECT count(*) FROM log_events WHERE project_id=$1 AND event_id=$2",
      [project, entries[0].payload.eventId],
    ),
    0,
  );
  assert.equal(
    await count(
      "SELECT count(*) FROM log_receipts WHERE project_id=$1 AND event_id=$2",
      [project, entries[0].payload.eventId],
    ),
    1,
  );
  stage = "password recovery and session revocation";
  const recovery = await browser.newPage();
  await recovery.goto(origin);
  await recovery.getByRole("button", { name: "Forgot password?" }).click();
  await recovery.getByLabel("Email").fill(email);
  await recovery.getByRole("button", { name: "Continue", exact: true }).click();
  await expect(
    recovery.getByText("If eligible, check your inbox."),
  ).toBeVisible();
  await waitFor(
    () => mail.get(email)?.includes("#reset="),
    "password-reset email",
  );
  await recovery.goto(mail.get(email));
  await recovery.reload();
  password = "Pilot-reset-" + randomBytes(12).toString("hex");
  await recovery.getByLabel("Password", { exact: true }).fill(password);
  await recovery.getByRole("button", { name: "Continue", exact: true }).click();
  await expect(
    recovery.getByText("Password reset. Sign in again."),
  ).toBeVisible();
  assert.equal(
    (await page.request.get(origin + "/api/v1/auth/me")).status(),
    401,
  );
  await recovery.getByLabel("Email").fill(email);
  await recovery.getByLabel("Password", { exact: true }).fill(password);
  await recovery.getByRole("button", { name: "Sign in", exact: true }).click();
  await expect(
    recovery.getByRole("heading", { name: "Live logs" }),
  ).toBeVisible();
  await recovery.getByRole("button", { name: "API keys" }).click();
  await recovery.getByRole("button", { name: "Revoke", exact: true }).click();
  await expect(recovery.getByText("Revoked", { exact: true })).toBeVisible();
  await recovery.close();
  console.log(
    "PASS: real browser authentication, password recovery, session/key revocation, SDK sources/adapters, redaction, network buffering and SSE replay.",
  );
  console.log(
    "PASS: real worker retention, session end, simulated offline, preserved fatal exit.",
  );
  console.log(
    "100-event synthetic burst persisted in " +
      elapsed +
      " ms (not a production benchmark).",
  );
} catch (error) {
  console.error("Pilot failed at stage: " + stage);
  // Avoid printing URLs with verification tokens, API keys or mail data.
  console.error(
    String(error?.message ?? "Unknown error")
      .replace(/ld_[A-Za-z0-9_-]{43}/g, "[KEY]")
      .replace(/#(?:verify|reset|invite)=[^\s"']+/g, "#[TOKEN]"),
  );
  process.exitCode = 1;
} finally {
  clearTimeout(deadline);
  shutdown.abort();
  for (const child of children) {
    if (child.exitCode === null && child.signalCode === null)
      child.kill("SIGTERM");
  }
  await Promise.allSettled(
    children.map(async (child) => {
      if (child.exitCode !== null || child.signalCode !== null) return;
      await Promise.race([
        once(child, "exit"),
        delay(5000).then(() => child.kill("SIGKILL")),
      ]);
    }),
  );
  await browser?.close().catch(() => {});
  await Promise.allSettled([
    queue?.close(),
    close(server),
    close(relay),
    closeRedis(redis),
    db.close(),
  ]);
  await rm(spool, { recursive: true, force: true });
}
