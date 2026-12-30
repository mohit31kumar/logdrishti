import { Worker } from "bullmq";
import { readEnvironment } from "@logdrishti/shared";
import { MAINTENANCE_QUEUE } from "@logdrishti/redis";
import pino from "pino";

const logger = pino();
const env = readEnvironment();
const url = new URL(env.REDIS_URL);
const connection = {
  host: url.hostname.replace(/^\[|\]$/g, ""),
  port: Number(url.port || 6379),
  username: url.username ? decodeURIComponent(url.username) : undefined,
  password: url.password ? decodeURIComponent(url.password) : undefined,
  db: Number(url.pathname.slice(1) || 0),
  tls: url.protocol === "rediss:" ? { rejectUnauthorized: true } : undefined,
  maxRetriesPerRequest: null,
};
const worker = new Worker(
  MAINTENANCE_QUEUE,
  async (job) => {
    // Actual maintenance jobs are introduced with storage and authentication.
    if (job.name !== "foundation-healthcheck")
      throw new Error("Unsupported job");
    return { status: "ok" };
  },
  { connection, concurrency: 1 },
);
worker.on("error", () => logger.error("Maintenance worker connection error"));
worker.on("ready", () => logger.info("Maintenance worker ready"));
worker.on("failed", () => logger.warn("Maintenance job failed"));
let closing = false;
async function shutdown() {
  if (closing) return;
  closing = true;
  const timer = setTimeout(() => process.exit(1), 15000);
  try {
    await worker.close();
  } finally {
    clearTimeout(timer);
  }
}
process.once("SIGINT", () => void shutdown());
process.once("SIGTERM", () => void shutdown());
