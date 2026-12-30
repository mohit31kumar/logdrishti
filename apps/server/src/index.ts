import { readEnvironment } from "@logdrishti/shared";
import { createDatabase } from "@logdrishti/database";
import { createRedis, closeRedis } from "@logdrishti/redis";
import pino from "pino";
import { createApp } from "./app.js";

const logger = pino();
const env = readEnvironment();
const db = createDatabase({
  url: env.DATABASE_URL,
  ssl: env.DATABASE_SSL,
  poolMax: env.DATABASE_POOL_MAX,
});
const redis = createRedis(env.REDIS_URL, () =>
  logger.warn("Redis connectivity error"),
);
let stopping = false;
const app = createApp({
  async databaseReady() {
    if (stopping) return false;
    await db.authenticate();
    return true;
  },
  async redisReady() {
    return !stopping && redis.isReady && (await redis.ping()) === "PONG";
  },
});
const server = app.listen(env.PORT, env.HOST, () =>
  logger.info({ port: env.PORT }, "LogDrishti API listening"),
);
server.on("error", () => {
  logger.error("API listener failed");
  void shutdown(1);
});
void redis
  .connect()
  .catch(() => logger.error("Redis initial connection failed"));

async function shutdown(code = 0) {
  if (stopping) return;
  stopping = true;
  const timeout = setTimeout(() => process.exit(1), 15000);
  try {
    await new Promise<void>((resolve) => {
      server.close(() => resolve());
      server.closeIdleConnections();
    });
    await Promise.allSettled([db.close(), closeRedis(redis)]);
    process.exitCode = code;
  } finally {
    clearTimeout(timeout);
  }
}
process.once("SIGTERM", () => void shutdown());
process.once("SIGINT", () => void shutdown());
