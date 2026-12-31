// Generate a same-origin proxy configuration only in the deployment checkout.
// The Render URL is public, but must be an exact HTTPS Render service origin.
import { readFileSync, writeFileSync } from "node:fs";
import { fileURLToPath, pathToFileURL } from "node:url";

export function configureVercel(base, input) {
  const url = new URL(input ?? "");
  if (
    url.protocol !== "https:" ||
    !/^[a-z0-9][a-z0-9-]*\.onrender\.com$/.test(url.hostname) ||
    input !== url.origin ||
    url.port
  ) {
    throw new Error(
      "RENDER_API_ORIGIN must be an exact HTTPS onrender.com origin",
    );
  }
  return {
    ...base,
    rewrites: [
      { source: "/api/:path*", destination: url.origin + "/api/:path*" },
      { source: "/(.*)", destination: "/index.html" },
    ],
  };
}

if (
  process.argv[1] &&
  import.meta.url === pathToFileURL(process.argv[1]).href
) {
  const path = fileURLToPath(new URL("../vercel.json", import.meta.url));
  const base = JSON.parse(readFileSync(path, "utf8"));
  const config = configureVercel(base, process.env.RENDER_API_ORIGIN);
  writeFileSync(path, JSON.stringify(config, null, 2) + "\n");
  console.log("Configured dashboard API proxy and SPA fallback");
}
