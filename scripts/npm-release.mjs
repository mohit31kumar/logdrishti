import { execFileSync } from "node:child_process";
import { readdirSync } from "node:fs";
import { join, resolve } from "node:path";
import { pathToFileURL } from "node:url";

class ReleaseError extends Error {}

const registry = "https://registry.npmjs.org";
const names = ["node", "express", "socket.io"];
const semver = /^(0|[1-9]\d*)\.(0|[1-9]\d*)\.(0|[1-9]\d*)$/;

export function selectPackages(selection) {
  if (selection === "all") return [...names];
  if (!names.includes(selection))
    throw new ReleaseError("Invalid package selection");
  return [selection];
}

function compareVersion(a, b) {
  if (!semver.test(a) || !semver.test(b))
    throw new ReleaseError("Expected stable numeric semantic versions");
  const left = a.split(".").map(BigInt);
  const right = b.split(".").map(BigInt);
  for (let i = 0; i < 3; i++) {
    if (left[i] > right[i]) return 1;
    if (left[i] < right[i]) return -1;
  }
  return 0;
}

export function verifyReleaseVersions(manifests, existing, selected) {
  const core = manifests.node;
  for (const name of selected) {
    const candidate = manifests[name];
    const packument = existing[name];
    if (
      candidate?.name !== "@logdrishti/" + name ||
      !semver.test(candidate.version) ||
      packument?.name !== candidate.name ||
      !packument.versions
    )
      throw new ReleaseError("Invalid release metadata for " + name);
    if (Object.hasOwn(packument.versions, candidate.version))
      throw new ReleaseError(
        candidate.name +
          "@" +
          candidate.version +
          " already published; bump its version or select only unpublished packages",
      );
    const latest = packument["dist-tags"]?.latest;
    if (!latest || compareVersion(candidate.version, latest) <= 0)
      throw new ReleaseError(
        candidate.name + " must advance the latest stable version",
      );
    if (name !== "node") {
      const required = candidate.dependencies?.["@logdrishti/node"];
      if (!required || required !== core?.version)
        throw new ReleaseError(
          candidate.name + " must depend on the exact packed Node SDK version",
        );
      if (
        !Object.hasOwn(existing.node?.versions ?? {}, required) &&
        !selected.includes("node")
      )
        throw new ReleaseError(
          "Required Node SDK version must be published or staged in the same release",
        );
    }
  }
}

function loadManifests(directory) {
  const files = readdirSync(directory);
  return Object.fromEntries(
    names.map((name) => {
      const packs = files.filter(
        (file) =>
          file.startsWith("logdrishti-" + name + "-") && file.endsWith(".tgz"),
      );
      if (packs.length !== 1)
        throw new ReleaseError("Expected one verified tarball for " + name);
      const manifest = JSON.parse(
        execFileSync(
          "tar",
          ["-xOf", join(directory, packs[0]), "package/package.json"],
          {
            encoding: "utf8",
            maxBuffer: 64 * 1024,
          },
        ),
      );
      if (packs[0] !== "logdrishti-" + name + "-" + manifest.version + ".tgz")
        throw new ReleaseError("Tarball filename and manifest disagree");
      return [name, manifest];
    }),
  );
}

async function packument(name, request) {
  const response = await request(
    registry + "/" + encodeURIComponent("@logdrishti/" + name),
    {
      headers: { Accept: "application/json" },
      redirect: "error",
      signal: AbortSignal.timeout(20000),
      cache: "no-store",
    },
  );
  if (!response.ok)
    throw new ReleaseError(
      "Registry metadata unavailable for " +
        name +
        " (HTTP " +
        response.status +
        ")",
    );
  return response.json();
}

export async function verifyTrustedPublisher(
  selection,
  env = process.env,
  request = fetch,
) {
  if (
    env.GITHUB_ACTIONS !== "true" ||
    env.GITHUB_REPOSITORY !== "mohit31kumar/logdrishti" ||
    env.GITHUB_REF !== "refs/heads/main" ||
    env.GITHUB_WORKFLOW_REF !==
      "mohit31kumar/logdrishti/.github/workflows/npm-release.yml@refs/heads/main" ||
    !env.ACTIONS_ID_TOKEN_REQUEST_URL ||
    !env.ACTIONS_ID_TOKEN_REQUEST_TOKEN
  )
    throw new ReleaseError(
      "Trusted publisher verification requires the protected main GitHub release workflow",
    );
  const url = new URL(env.ACTIONS_ID_TOKEN_REQUEST_URL);
  if (url.protocol !== "https:" || url.username || url.password)
    throw new ReleaseError("Invalid GitHub OIDC request URL");
  url.searchParams.set("audience", "npm:registry.npmjs.org");
  for (const name of selectPackages(selection)) {
    // The exchange is documented by npm's registry API. It never stages,
    // publishes, or changes tags; both credentials remain in process memory.
    const github = await request(url.href, {
      headers: {
        Accept: "application/json",
        Authorization: "Bearer " + env.ACTIONS_ID_TOKEN_REQUEST_TOKEN,
      },
      redirect: "error",
      signal: AbortSignal.timeout(20000),
    });
    if (!github.ok)
      throw new ReleaseError(
        "GitHub OIDC request failed (HTTP " + github.status + ")",
      );
    const proof = await github.json();
    if (typeof proof.value !== "string" || !proof.value)
      throw new ReleaseError("GitHub did not return an OIDC identity token");
    const npm = await request(
      registry + "/-/npm/v1/oidc/token/exchange/package/@logdrishti%2f" + name,
      {
        method: "POST",
        headers: {
          Accept: "application/json",
          Authorization: "Bearer " + proof.value,
        },
        redirect: "error",
        signal: AbortSignal.timeout(20000),
      },
    );
    if (npm.status !== 201)
      throw new ReleaseError(
        "npm trusted publisher exchange rejected for @logdrishti/" +
          name +
          " (HTTP " +
          npm.status +
          ")",
      );
    const result = await npm.json();
    if (
      result.token_type !== "oidc" ||
      typeof result.token !== "string" ||
      !result.token
    )
      throw new ReleaseError(
        "npm did not return a valid short-lived OIDC token",
      );
    // Do not log or save response bodies or either token.
    console.log(
      "Trusted publisher token exchange verified: @logdrishti/" + name,
    );
  }
}

async function main() {
  const [command, selection, directory] = process.argv.slice(2);
  const packages = selectPackages(selection);
  if (command === "verify-trust") {
    await verifyTrustedPublisher(selection);
  } else if (command === "check-versions" && directory) {
    const manifests = loadManifests(resolve(directory));
    const required = new Set(["node", ...packages]);
    const existing = Object.fromEntries(
      await Promise.all(
        [...required].map(async (name) => [name, await packument(name, fetch)]),
      ),
    );
    verifyReleaseVersions(manifests, existing, packages);
    console.log("Selected release versions are new and advance latest.");
  } else {
    throw new ReleaseError(
      "Usage: npm-release.mjs verify-trust <selection> | check-versions <selection> <pack-directory>",
    );
  }
}

if (
  process.argv[1] &&
  import.meta.url === pathToFileURL(resolve(process.argv[1])).href
) {
  main().catch((error) => {
    // Only own error messages are safe; network exceptions may include URLs.
    const message =
      error instanceof ReleaseError
        ? error.message
        : "Release verification failed; inspect connectivity and configuration.";
    console.error(message);
    process.exitCode = 1;
  });
}
