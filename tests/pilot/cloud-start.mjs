// Disposable native CI smoke test of the exact Render startup command.
// No real emails or cloud services. Never run against shared stores.
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { once } from "node:events";
import { createServer } from "node:net";
import { createRequire } from "node:module";
import { fileURLToPath } from "node:url";
import {
  createRedis,
  closeRedis,
  MAINTENANCE_QUEUE,
} from "../../packages/redis/dist/index.js";

const root = fileURLToPath(new URL("../..", import.meta.url));
assert.equal(process.env.LOGDRISHTI_PILOT_DISPOSABLE, "true");
const dbUrl = new URL(process.env.PILOT_DATABASE_URL ?? "");
const redisUrl = new URL(process.env.PILOT_REDIS_URL ?? "");
const loopback = (url) =>
  ["127.0.0.1", "localhost", "[::1]"].includes(url.hostname);
assert(
  ["postgres:", "postgresql:"].includes(dbUrl.protocol) &&
    loopback(dbUrl) &&
    dbUrl.pathname === "/logdrishti_pilot",
);
assert(
  redisUrl.protocol === "redis:" &&
    loopback(redisUrl) &&
    redisUrl.port === "6381" &&
    ["", "/", "/0"].includes(redisUrl.pathname),
);

const server = createServer().listen(0, "127.0.0.1");
await once(server, "listening");
const port = server.address().port;
await new Promise((resolve) => server.close(resolve));
const origin = "http://127.0.0.1:" + port;
const env = {
  ...process.env,
  NODE_ENV: "test",
  HOST: "127.0.0.1",
  PORT: String(port),
  DATABASE_URL: dbUrl.toString(),
  DATABASE_MIGRATION_URL: dbUrl.toString(),
  DATABASE_SSL: "false",
  REDIS_URL: redisUrl.toString(),
  APP_ORIGIN: origin,
  JWT_SIGNING_KEY: "test-only-cloud-supervisor-signing-key",
  MAIL_PROVIDER: "smtp",
  SMTP_HOST: "",
  SMTP_USER: "",
  SMTP_PASSWORD: "",
  GITHUB_CLIENT_ID: "",
  GITHUB_CLIENT_SECRET: "",
};
const require = createRequire(root + "/apps/worker/package.json");
const { Queue } = require("bullmq");
const queue = new Queue(MAINTENANCE_QUEUE, {
  connection: {
    host: redisUrl.hostname.replace(/^\[|\]$/g, ""),
    port: 6381,
    db: 0,
    username: redisUrl.username
      ? decodeURIComponent(redisUrl.username)
      : undefined,
    password: redisUrl.password
      ? decodeURIComponent(redisUrl.password)
      : undefined,
    maxRetriesPerRequest: null,
  },
});
const redis = createRedis(redisUrl.toString());
let child;
let workerPid;
const delay = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
async function waitFor(check, label, ms = 25000) {
  const end = Date.now() + ms;
  while (Date.now() < end) {
    if (await check()) return;
    await delay(250);
  }
  throw new Error("Timed out: " + label);
}
function start(overrides = {}) {
  workerPid = undefined;
  const proc = spawn(process.execPath, ["scripts/cloud-start.mjs"], {
    cwd: root,
    env: { ...env, ...overrides },
    stdio: ["ignore", "pipe", "pipe"],
  });
  let rest = "";
  proc.stdout.on("data", (chunk) => {
    rest += chunk.toString();
    const lines = rest.split("\n");
    rest = lines.pop();
    for (const line of lines) {
      try {
        const entry = JSON.parse(line);
        if (entry.msg === "Maintenance worker ready") workerPid = entry.pid;
      } catch {
        /* Umzug and other non-JSON output */
      }
    }
  });
  proc.stderr.resume();
  return proc;
}
const ready = async () => {
  try {
    return (
      await fetch(origin + "/api/v1/health/ready", {
        signal: AbortSignal.timeout(2500),
      })
    ).ok;
  } catch {
    return false;
  }
};
const timeout = setTimeout(() => {
  child?.kill("SIGTERM");
  console.error("Cloud startup smoke test exceeded deadline");
  process.exit(1);
}, 90000);
try {
  await redis.connect();
  child = start();
  await waitFor(
    async () => (await ready()) && Number.isInteger(workerPid),
    "API and worker startup",
  );
  // Simulate loss of the entire explicitly disposable Redis instance.
  await redis.flushDb();
  await waitFor(
    async () => Boolean(await queue.getJobScheduler("retention-v1")),
    "scheduler recreation after Redis reset",
  );
  const job = await queue.add("foundation-healthcheck", {});
  await waitFor(
    async () => (await job.getState()) === "completed",
    "worker processing",
  );
  assert(await ready());
  const exited = once(child, "exit");
  // An owned child process; the PID is emitted by this test's worker.
  process.kill(workerPid, "SIGTERM");
  assert.equal(
    (await exited)[0],
    1,
    "supervisor must fail if its worker exits",
  );
  assert(!(await ready()));
  child = start();
  await waitFor(
    async () => (await ready()) && Number.isInteger(workerPid),
    "supervisor recovery",
  );
  const graceful = once(child, "exit");
  child.kill("SIGTERM");
  assert.equal((await graceful)[0], 0);
  assert(!(await ready()));
  child = start({ DATABASE_MIGRATION_URL: "invalid" });
  assert.equal(
    (await once(child, "exit"))[0],
    1,
    "no API startup after a failed migration",
  );
  assert(!(await ready()));
  console.log(
    "PASS: native cloud startup, worker supervision, Redis scheduler recreation, graceful shutdown, migration failure.",
  );
} finally {
  clearTimeout(timeout);
  if (child && child.exitCode === null && child.signalCode === null) {
    const exited = once(child, "exit");
    child.kill("SIGTERM");
    await exited;
  }
  await Promise.allSettled([queue.close(), closeRedis(redis)]);
}
