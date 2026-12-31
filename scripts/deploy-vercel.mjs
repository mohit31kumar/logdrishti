// Deploy the CI-built static dashboard using Node's built-in REST client.
// No Vercel CLI, third-party deployment dependencies or backend credentials.
import { readdir, readFile, lstat } from "node:fs/promises";
import { join, resolve } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { setTimeout as sleep } from "node:timers/promises";
import { configureVercel } from "./configure-vercel.mjs";

const host = "https://api.vercel.com";
const settings = Object.freeze({
  framework: null,
  buildCommand: "",
  installCommand: "",
  outputDirectory: "public",
  nodeVersion: "24.x",
});
const projectName = "logdrishti-dashboard";
const maxBytes = 3 * 1024 * 1024; // conservative inline request cap (before base64)
const maxFiles = 100;

export function deploymentSettings(env) {
  const {
    VERCEL_ORG_ID: team,
    VERCEL_PROJECT_ID: project,
    GITHUB_SHA: commit,
    RENDER_API_ORIGIN: origin,
  } = env;
  if (
    !/^team_[a-zA-Z0-9]+$/.test(team ?? "") ||
    !/^prj_[a-zA-Z0-9]+$/.test(project ?? "")
  ) {
    throw new Error("Expected a Vercel team ID and project ID");
  }
  if (
    !/^[a-f0-9]{40}$/.test(commit ?? "") ||
    env.GITHUB_REF !== "refs/heads/main"
  ) {
    throw new Error("Deployment requires a verified main commit");
  }
  // Verify URL before constructing any API request.
  configureVercel({}, origin);
  return { team, project, commit, origin };
}

export async function createPayload(dist, config) {
  const files = [];
  let total = 0;
  const root = resolve(dist);
  if (!(await lstat(root)).isDirectory())
    throw new Error("Dashboard build directory is required");
  async function walk(path, relative = "") {
    for (const entry of (await readdir(path, { withFileTypes: true })).sort(
      (a, b) => a.name.localeCompare(b.name),
    )) {
      // Only public build assets; no hidden files, source maps or symlinks.
      if (
        !/^[a-zA-Z0-9][a-zA-Z0-9._-]*$/.test(entry.name) ||
        entry.name.endsWith(".map")
      ) {
        throw new Error("Unexpected build output filename");
      }
      const filename = relative + entry.name;
      const absolute = join(path, entry.name);
      if (entry.isDirectory()) {
        await walk(absolute, filename + "/");
      } else if (entry.isFile()) {
        if (
          !/\.(html|js|css|json|svg|png|webp|ico|jpe?g|woff2?|ttf|txt)$/i.test(
            entry.name,
          )
        ) {
          throw new Error("Unexpected build output file type");
        }
        if (
          files.length >= maxFiles ||
          (total += (await lstat(absolute)).size) > maxBytes
        ) {
          throw new Error(
            "Dashboard exceeds the inline static deployment limit",
          );
        }
        files.push({
          file: "public/" + filename,
          encoding: "base64",
          data: (await readFile(absolute)).toString("base64"),
        });
      } else {
        throw new Error(
          "Build output must contain only regular files and directories",
        );
      }
    }
  }
  await walk(root);
  if (
    !files.some((file) => file.file === "public/index.html") ||
    !files.some((file) => file.file.endsWith(".js"))
  ) {
    throw new Error("Dashboard build is incomplete");
  }
  const vercelConfig = configureVercel(
    {
      framework: settings.framework,
      buildCommand: settings.buildCommand,
      installCommand: settings.installCommand,
      outputDirectory: settings.outputDirectory,
      git: { deploymentEnabled: false },
    },
    config.origin,
  );
  files.push({
    file: "vercel.json",
    encoding: "base64",
    data: Buffer.from(JSON.stringify(vercelConfig)).toString("base64"),
  });
  return {
    name: projectName,
    project: config.project,
    target: "production",
    projectSettings: { ...settings },
    meta: { logdrishtiCommit: config.commit },
    files,
  };
}

export async function deploy({
  dist,
  env,
  fetcher = fetch,
  wait = sleep,
  log = console.log,
  attempts = 60,
}) {
  const config = deploymentSettings(env);
  const token = env.VERCEL_TOKEN;
  if (!token || /\s/.test(token))
    throw new Error("Set VERCEL_TOKEN in the cloud-pilot GitHub environment");
  const payload = await createPayload(dist, config);
  const request = async (path, init = {}) => {
    const url = new URL(path, host);
    url.searchParams.set("teamId", config.team);
    let response;
    try {
      response = await fetcher(url, {
        ...init,
        redirect: "error",
        headers: {
          Authorization: `Bearer ${token}`,
          "Content-Type": "application/json",
        },
        signal: AbortSignal.timeout(30_000),
      });
    } catch {
      throw new Error(
        "Vercel API request failed; check the deployment dashboard before retrying",
      );
    }
    if (!response.ok)
      throw new Error(
        `Vercel API ${init.method ?? "GET"} returned HTTP ${response.status}; check project permissions and deployment events`,
      );
    try {
      return await response.json();
    } catch {
      throw new Error("Vercel API returned an invalid response");
    }
  };
  // Inline files avoid a separate team-level file-upload permission. No POST retries.
  let result = await request("/v13/deployments", {
    method: "POST",
    body: JSON.stringify(payload),
  });
  const id = result.id;
  if (!/^dpl_[a-zA-Z0-9]+$/.test(id ?? ""))
    throw new Error("Vercel did not return a valid deployment ID");
  for (let attempt = 0; attempt <= attempts; attempt++) {
    if (
      result.id !== id ||
      (result.projectId && result.projectId !== config.project) ||
      result.target !== "production"
    ) {
      throw new Error(
        "Vercel returned an unexpected deployment identity or target",
      );
    }
    const state = result.readyState;
    if (state === "READY") {
      // Some API responses omit projectId/url. Confirm through the documented
      // project-filtered list if necessary, rather than assuming identity.
      if (!result.projectId || !result.url) {
        const list = await request(
          `/v6/deployments?projectId=${config.project}&target=production&limit=20`,
        );
        const match = list.deployments?.find((item) => item.uid === id);
        if (
          !match ||
          match.projectId !== config.project ||
          match.target !== "production" ||
          match.readyState !== "READY"
        ) {
          throw new Error(
            "Vercel did not confirm the ready deployment in the expected project",
          );
        }
        result = { ...result, projectId: match.projectId, url: match.url };
      }
      if (!/^[a-z0-9][a-z0-9-]*\.vercel\.app$/.test(result.url ?? ""))
        throw new Error("Vercel returned an unexpected deployment URL");
      log(`Vercel production deployment ready: https://${result.url} (${id})`);
      return result;
    }
    if (["ERROR", "CANCELED"].includes(state))
      throw new Error(`Vercel deployment ${id} failed (${state})`);
    if (attempt === attempts) break;
    await wait(10_000);
    result = await request(`/v13/deployments/${id}`);
  }
  throw new Error(
    `Vercel deployment ${id} did not become ready within the polling window`,
  );
}

if (
  process.argv[1] &&
  import.meta.url === pathToFileURL(process.argv[1]).href
) {
  const dist = fileURLToPath(
    new URL("../apps/dashboard/dist", import.meta.url),
  );
  try {
    await deploy({ dist, env: process.env });
  } catch (error) {
    console.error(error.message);
    process.exitCode = 1;
  }
}
