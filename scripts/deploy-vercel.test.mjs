import assert from "node:assert/strict";
import { test } from "node:test";
import { mkdtemp, mkdir, rm, writeFile, symlink } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createPayload, deploymentSettings, deploy } from "./deploy-vercel.mjs";

const env = {
  VERCEL_ORG_ID: "team_example",
  VERCEL_PROJECT_ID: "prj_example",
  GITHUB_REF: "refs/heads/main",
  GITHUB_SHA: "a".repeat(40),
  RENDER_API_ORIGIN: "https://example.onrender.com",
  VERCEL_TOKEN: "test-only-token",
};
const response = (data, status = 200) =>
  new Response(JSON.stringify(data), { status });
const ready = {
  id: "dpl_example",
  projectId: "prj_example",
  target: "production",
  readyState: "READY",
  url: "logdrishti-example.vercel.app",
};
async function fixture(t) {
  const dist = await mkdtemp(join(tmpdir(), "logdrishti-deploy-"));
  t.after(() => rm(dist, { recursive: true, force: true }));
  await mkdir(join(dist, "assets"));
  await writeFile(
    join(dist, "index.html"),
    '<script src="/assets/index.js"></script>',
  );
  await writeFile(join(dist, "assets/index.js"), "console.log('safe')");
  return dist;
}
test("packages only built static files and per-deployment proxy config", async (t) => {
  const payload = await createPayload(
    await fixture(t),
    deploymentSettings(env),
  );
  assert.equal(payload.project, env.VERCEL_PROJECT_ID);
  assert.equal(payload.target, "production");
  assert.equal(payload.projectSettings.framework, null);
  assert.equal(payload.projectSettings.buildCommand, "");
  assert.equal(payload.projectSettings.outputDirectory, "public");
  assert.deepEqual(
    payload.files.map((f) => f.file),
    ["public/assets/index.js", "public/index.html", "vercel.json"],
  );
  const config = JSON.parse(Buffer.from(payload.files[2].data, "base64"));
  assert.deepEqual(config.rewrites, [
    {
      source: "/api/:path*",
      destination: "https://example.onrender.com/api/:path*",
    },
    { source: "/(.*)", destination: "/index.html" },
  ]);
  assert.equal(config.git.deploymentEnabled, false);
  assert(!JSON.stringify(payload).includes(env.VERCEL_TOKEN));
});
test("rejects an invalid project, commit, non-main or proxy origin", () => {
  for (const overrides of [
    { VERCEL_ORG_ID: "other" },
    { VERCEL_PROJECT_ID: "" },
    { GITHUB_SHA: "bad" },
    { GITHUB_REF: "refs/heads/feature" },
    { RENDER_API_ORIGIN: "https://bad.example" },
  ]) {
    assert.throws(() => deploymentSettings({ ...env, ...overrides }));
  }
});
test("rejects hidden files, symlinks, sourcemaps, oversize and incomplete bundles", async (t) => {
  const dist = await fixture(t);
  for (const name of [".env", "source.js.map"]) {
    await writeFile(join(dist, name), "hidden");
    await assert.rejects(
      createPayload(dist, deploymentSettings(env)),
      /Unexpected build output/,
    );
    await rm(join(dist, name));
  }
  await symlink(join(dist, "index.html"), join(dist, "link.html"));
  await assert.rejects(
    createPayload(dist, deploymentSettings(env)),
    /regular files/,
  );
  await rm(join(dist, "link.html"));
  await writeFile(join(dist, "big.js"), Buffer.alloc(3 * 1024 * 1024));
  await assert.rejects(
    createPayload(dist, deploymentSettings(env)),
    /inline static deployment limit/,
  );
  await rm(join(dist, "big.js"));
  await rm(join(dist, "index.html"));
  await assert.rejects(
    createPayload(dist, deploymentSettings(env)),
    /incomplete/,
  );
});
test("posts in exact team and project, polls until verified production readiness", async (t) => {
  const calls = [];
  const result = await deploy({
    dist: await fixture(t),
    env,
    wait: async () => {},
    log: () => {},
    fetcher: async (url, init) => {
      calls.push([String(url), init]);
      return response(
        calls.length === 1 ? { ...ready, readyState: "BUILDING" } : ready,
      );
    },
  });
  assert.equal(result.id, ready.id);
  assert.equal(
    calls[0][0],
    "https://api.vercel.com/v13/deployments?teamId=team_example",
  );
  assert.equal(calls[0][1].method, "POST");
  assert.equal(calls[0][1].redirect, "error");
  assert.equal(calls[0][1].headers.Authorization, "Bearer " + env.VERCEL_TOKEN);
  assert.equal(
    calls[1][0],
    "https://api.vercel.com/v13/deployments/dpl_example?teamId=team_example",
  );
});
test("fails closed without credentials, wrong identity, failed build, timeout or HTTP error", async (t) => {
  const dist = await fixture(t);
  const run = (fetcher, overrides = {}) =>
    deploy({
      dist,
      env,
      wait: async () => {},
      log: () => {},
      attempts: 1,
      fetcher,
      ...overrides,
    });
  await assert.rejects(
    run(() => assert.fail("no network"), { env: { ...env, VERCEL_TOKEN: "" } }),
    /Set VERCEL_TOKEN/,
  );
  for (const item of [
    { ...ready, projectId: "prj_other" },
    { ...ready, target: null },
    { ...ready, id: "invalid" },
    { ...ready, url: "evil.example" },
    { ...ready, readyState: "ERROR" },
    { ...ready, readyState: "BUILDING" },
  ]) {
    await assert.rejects(run(async () => response(item)));
  }
  let attempts = 0;
  await assert.rejects(
    run(async () => {
      attempts++;
      return response({ error: env.VERCEL_TOKEN }, 403);
    }),
    (error) =>
      /HTTP 403/.test(error.message) &&
      !error.message.includes(env.VERCEL_TOKEN),
  );
  assert.equal(attempts, 1);
});

test("confirms reduced deployment response with a project-filtered list", async (t) => {
  const calls = [];
  const result = await deploy({
    dist: await fixture(t),
    env,
    log: () => {},
    fetcher: async (url) => {
      calls.push(String(url));
      return response(
        calls.length === 1
          ? { id: ready.id, target: "production", readyState: "READY" }
          : { deployments: [{ ...ready, uid: ready.id }] },
      );
    },
  });
  assert.equal(result.url, ready.url);
  assert.equal(
    calls[1],
    "https://api.vercel.com/v7/deployments?projectId=prj_example&target=production&limit=20&teamId=team_example",
  );
});
