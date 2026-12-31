import assert from "node:assert/strict";
import test from "node:test";
import {
  selectPackages,
  verifyReleaseVersions,
  verifyTrustedPublisher,
} from "./npm-release.mjs";

const packages = ["node", "express", "socket.io"];
const catalog = Object.fromEntries(
  packages.map((name) => [
    name,
    {
      name: "@logdrishti/" + name,
      version: "0.2.0",
      dependencies: name === "node" ? {} : { "@logdrishti/node": "0.2.0" },
    },
  ]),
);
const published = Object.fromEntries(
  packages.map((name) => [
    name,
    {
      name: "@logdrishti/" + name,
      versions: { "0.1.0": {} },
      "dist-tags": { latest: "0.1.0" },
    },
  ]),
);
const env = {
  GITHUB_ACTIONS: "true",
  GITHUB_REPOSITORY: "mohit31kumar/logdrishti",
  GITHUB_REF: "refs/heads/main",
  GITHUB_WORKFLOW_REF:
    "mohit31kumar/logdrishti/.github/workflows/npm-release.yml@refs/heads/main",
  ACTIONS_ID_TOKEN_REQUEST_URL:
    "https://oidc.example.invalid/token?api-version=2",
  ACTIONS_ID_TOKEN_REQUEST_TOKEN: "test-request-token",
};

test("only approved packages can be selected", () => {
  assert.deepEqual(selectPackages("all"), packages);
  assert.deepEqual(selectPackages("express"), ["express"]);
  assert.throws(() => selectPackages("database"), /Invalid/);
});
test("fresh versions may be staged in dependency order", () => {
  assert.doesNotThrow(() =>
    verifyReleaseVersions(catalog, published, packages),
  );
});
test("never overwrite a published version", () => {
  const existing = structuredClone(published);
  existing.node.versions["0.2.0"] = {};
  assert.throws(
    () => verifyReleaseVersions(catalog, existing, ["node"]),
    /already published/,
  );
});
test("never move latest backwards", () => {
  const existing = structuredClone(published);
  existing.node["dist-tags"].latest = "0.3.0";
  assert.throws(
    () => verifyReleaseVersions(catalog, existing, ["node"]),
    /advance/,
  );
});
test("adapter-only stage requires its exact core version to be available", () => {
  assert.throws(
    () => verifyReleaseVersions(catalog, published, ["express"]),
    /Required Node SDK/,
  );
  const existing = structuredClone(published);
  existing.node.versions["0.2.0"] = {};
  assert.doesNotThrow(() =>
    verifyReleaseVersions(catalog, existing, ["express"]),
  );
});
test("reject adapter dependency mismatch", () => {
  const manifests = structuredClone(catalog);
  manifests.express.dependencies["@logdrishti/node"] = "0.1.0";
  assert.throws(
    () => verifyReleaseVersions(manifests, published, packages),
    /exact packed Node SDK/,
  );
});
test("OIDC exchange validates every selected package without publishing", async () => {
  const calls = [];
  await verifyTrustedPublisher("all", env, async (url, options) => {
    calls.push([url, options.method ?? "GET"]);
    assert.equal(options.redirect, "error");
    if (url.startsWith("https://oidc.example.invalid")) {
      assert.equal(
        new URL(url).searchParams.get("audience"),
        "npm:registry.npmjs.org",
      );
      assert.equal(options.headers.Authorization, "Bearer test-request-token");
      return new Response(JSON.stringify({ value: "test-identity-token" }), {
        status: 200,
      });
    }
    assert.equal(options.headers.Authorization, "Bearer test-identity-token");
    return new Response(
      JSON.stringify({ token_type: "oidc", token: "test-exchange-token" }),
      { status: 201 },
    );
  });
  assert.equal(calls.length, 6);
  assert.deepEqual(
    calls.filter(([, method]) => method === "POST").map(([url]) => url),
    packages.map(
      (name) =>
        "https://registry.npmjs.org/-/npm/v1/oidc/token/exchange/package/@logdrishti%2f" +
        name,
    ),
  );
});
test("OIDC fails closed outside the trusted workflow and on rejected exchange", async () => {
  await assert.rejects(
    verifyTrustedPublisher(
      "all",
      { ...env, GITHUB_REF: "refs/heads/other" },
      () => assert.fail("Unexpected request"),
    ),
    /protected main/,
  );
  await assert.rejects(
    verifyTrustedPublisher("node", env, async (url) =>
      url.startsWith("https://oidc.example.invalid")
        ? new Response(JSON.stringify({ value: "test-identity-token" }), {
            status: 200,
          })
        : new Response("sensitive response body", { status: 401 }),
    ),
    /HTTP 401/,
  );
});
