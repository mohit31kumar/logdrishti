import assert from "node:assert/strict";
import { test } from "node:test";
import { configureVercel } from "./configure-vercel.mjs";

test("same-origin API rewrite precedes SPA fallback; Git deploys stay disabled", () => {
  const result = configureVercel(
    { git: { deploymentEnabled: false } },
    "https://logdrishti-api.onrender.com",
  );
  assert.deepEqual(result.rewrites, [
    {
      source: "/api/:path*",
      destination: "https://logdrishti-api.onrender.com/api/:path*",
    },
    { source: "/(.*)", destination: "/index.html" },
  ]);
  assert.equal(result.git.deploymentEnabled, false);
});

test("rejects untrusted or noncanonical proxy origins", () => {
  for (const input of [
    undefined,
    "http://logdrishti.onrender.com",
    "https://example.com",
    "https://x.onrender.com.evil.com",
    "https://x.onrender.com/",
    "https://x.onrender.com:444",
    "https://user@x.onrender.com",
    "https://x.onrender.com/path",
    "https://x.onrender.com?q=1",
  ])
    assert.throws(() => configureVercel({}, input));
});
