import { readEnvironment } from "@logdrishti/shared";
import { createDatabase } from "@logdrishti/database";
import { createRedis, closeRedis } from "@logdrishti/redis";
import pino from "pino";
import { createApp } from "./app.js";
import { createSecurity } from "./security.js";
import nodemailer from "nodemailer";
import { randomBytes } from "node:crypto";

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
const shutdownController = new AbortController();
const production = env.NODE_ENV === "production";
const signingKey = process.env.JWT_SIGNING_KEY;
if (
  production &&
  (!signingKey ||
    !process.env.APP_ORIGIN ||
    !process.env.SMTP_HOST ||
    !process.env.SMTP_FROM)
)
  throw new Error(
    "Production requires JWT_SIGNING_KEY, APP_ORIGIN, SMTP_HOST and SMTP_FROM",
  );
if (
  Boolean(process.env.GITHUB_CLIENT_ID) !==
  Boolean(process.env.GITHUB_CLIENT_SECRET)
)
  throw new Error("Configure both GitHub OAuth credentials");
const smtpPort = Number(process.env.SMTP_PORT ?? 587);
if (
  process.env.SMTP_HOST &&
  (!Number.isInteger(smtpPort) || smtpPort < 1 || smtpPort > 65535)
)
  throw new Error("SMTP_PORT must be a valid TCP port");
if (Boolean(process.env.SMTP_USER) !== Boolean(process.env.SMTP_PASSWORD))
  throw new Error(
    "Configure both SMTP credentials, or neither for unauthenticated SMTP",
  );
const smtp = process.env.SMTP_HOST
  ? nodemailer.createTransport({
      host: process.env.SMTP_HOST,
      port: smtpPort,
      secure: smtpPort === 465,
      requireTLS: smtpPort !== 465,
      disableFileAccess: true,
      disableUrlAccess: true,
      connectionTimeout: 10000,
      greetingTimeout: 10000,
      socketTimeout: 20000,
      auth: process.env.SMTP_USER
        ? { user: process.env.SMTP_USER, pass: process.env.SMTP_PASSWORD }
        : undefined,
    })
  : undefined;
const security = createSecurity({
  db,
  redis,
  shutdownSignal: shutdownController.signal,
  env,
  origin: process.env.APP_ORIGIN ?? "http://localhost:5173",
  signingKey: signingKey || randomBytes(32).toString("hex"),
  github:
    process.env.GITHUB_CLIENT_ID && process.env.GITHUB_CLIENT_SECRET
      ? {
          clientId: process.env.GITHUB_CLIENT_ID,
          clientSecret: process.env.GITHUB_CLIENT_SECRET,
        }
      : undefined,
  async mail(to, subject, text) {
    if (!smtp) throw new Error("SMTP not configured");
    await smtp.sendMail({
      from: process.env.SMTP_FROM,
      to: { address: to, name: "" },
      subject,
      text,
      disableFileAccess: true,
      disableUrlAccess: true,
    });
  },
});
const app = createApp({
  security,
  trustProxy: process.env.TRUST_PROXY_LOOPBACK === "true",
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
  shutdownController.abort();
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
