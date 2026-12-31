import { Worker, Queue } from "bullmq";
import { readEnvironment } from "@logdrishti/shared";
import { MAINTENANCE_QUEUE } from "@logdrishti/redis";
import pino from "pino";
import { createDatabase, maintainDatabase } from "@logdrishti/database";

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
const db = createDatabase({
  url: env.DATABASE_URL,
  ssl: env.DATABASE_SSL,
  poolMax: 2,
});
const queue = new Queue(MAINTENANCE_QUEUE, { connection });
queue.on("error", () => logger.error("Maintenance queue error"));
let closing = false;
let scheduling = false;
// Free managed Redis can lose all scheduler state during a restart. Restore
// the stable scheduler ID without resetting an existing schedule.
async function ensureSchedule() {
  if (closing || scheduling) return;
  scheduling = true;
  try {
    if (await queue.getJobScheduler("retention-v1")) return;
    if (closing) return;
    await queue.upsertJobScheduler(
      "retention-v1",
      { every: 60000 },
      {
        name: "retention",
        data: {},
        opts: {
          removeOnComplete: 100,
          removeOnFail: 100,
          attempts: 3,
          backoff: { type: "exponential", delay: 5000 },
        },
      },
    );
    logger.info("Maintenance scheduler configured");
  } catch {
    if (!closing)
      logger.error("Maintenance scheduler setup failed; will retry");
  } finally {
    scheduling = false;
  }
}
void ensureSchedule();
const scheduleTimer = setInterval(() => void ensureSchedule(), 15000);
scheduleTimer.unref();
const worker = new Worker(
  MAINTENANCE_QUEUE,
  async (job) => {
    if (job.name === "retention") {
      await maintainDatabase(db);
      return { status: "ok" };
    }
    if (job.name !== "foundation-healthcheck")
      throw new Error("Unsupported job");
    return { status: "ok" };
  },
  { connection, concurrency: 1 },
);
worker.on("error", () => logger.error("Maintenance worker connection error"));
worker.on("ready", () => logger.info("Maintenance worker ready"));
worker.on("failed", () => logger.warn("Maintenance job failed"));
async function shutdown() {
  if (closing) return;
  closing = true;
  clearInterval(scheduleTimer);
  const timer = setTimeout(() => process.exit(1), 15000);
  try {
    await worker.close();
    await queue.close();
    await db.close();
  } finally {
    clearTimeout(timer);
  }
}
process.once("SIGINT", () => void shutdown());
process.once("SIGTERM", () => void shutdown());
