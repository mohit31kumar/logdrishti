// Native Render pilot entrypoint: migrate once, then supervise the API and
// worker together. Do not use this on a horizontally scaled deployment.
import { spawn } from "node:child_process";
import { fileURLToPath } from "node:url";

const root = fileURLToPath(new URL("..", import.meta.url));
const children = new Set();
let stopping = false;
let failed = false;

function child(script, args = []) {
  const proc = spawn(
    process.execPath,
    ["--env-file-if-exists=.env", script, ...args],
    {
      cwd: root,
      env: process.env,
      stdio: "inherit",
    },
  );
  children.add(proc);
  const done = new Promise((resolve) => {
    proc.once("error", () => resolve({ code: 1, signal: null }));
    proc.once("exit", (code, signal) => resolve({ code, signal }));
  }).finally(() => children.delete(proc));
  return { proc, done };
}

async function stop(code) {
  if (stopping) return;
  stopping = true;
  failed = code !== 0;
  const pending = [...children];
  for (const proc of pending) proc.kill("SIGTERM");
  const timer = setTimeout(() => {
    for (const proc of children) proc.kill("SIGKILL");
  }, 18000);
  timer.unref();
  await Promise.all(
    pending.map(
      (proc) =>
        new Promise((resolve) => {
          if (proc.exitCode !== null || proc.signalCode !== null || !proc.pid)
            resolve();
          else {
            proc.once("exit", resolve);
            proc.once("error", resolve);
          }
        }),
    ),
  );
  clearTimeout(timer);
  process.exitCode = failed ? 1 : 0;
}
process.once("SIGTERM", () => void stop(0));
process.once("SIGINT", () => void stop(0));

const migration = await child("packages/database/dist/cli.js", ["up"]).done;
if (stopping) {
  // A shutdown signal can arrive during migration.
} else if (migration.code !== 0) {
  console.error("Cloud startup stopped: database migration failed");
  await stop(1);
} else {
  const api = child("apps/server/dist/index.js");
  const worker = child("apps/worker/dist/index.js");
  const first = await Promise.race([
    api.done.then(() => "API"),
    worker.done.then(() => "maintenance worker"),
  ]);
  if (!stopping) {
    console.error("Cloud startup stopped: " + first + " exited unexpectedly");
    await stop(1);
  }
}
