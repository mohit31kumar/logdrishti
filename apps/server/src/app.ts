import express from "express";
import type { ErrorRequestHandler } from "express";
import { z } from "@logdrishti/shared";
import { ApiError } from "./security.js";
import { createLogs } from "./logs.js";
import type { Security } from "./security.js";
import helmet from "helmet";
import { PHASE, PRODUCT_NAME } from "@logdrishti/shared";

export interface Dependencies {
  databaseReady(): Promise<boolean>;
  redisReady(): Promise<boolean>;
  security?: Security;
  trustProxy?: boolean;
}

async function check(fn: () => Promise<boolean>): Promise<boolean> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    return await Promise.race([
      Promise.resolve().then(fn),
      new Promise<boolean>((resolve) => {
        timer = setTimeout(() => resolve(false), 2000);
      }),
    ]);
  } catch {
    return false;
  } finally {
    clearTimeout(timer);
  }
}
export function createApp(deps: Dependencies): express.Express {
  const app = express();
  app.disable("x-powered-by");
  if (deps.trustProxy) app.set("trust proxy", "loopback");
  app.use(helmet());
  app.use(express.json({ limit: "256kb" }));
  app.get("/api/v1/health/live", (_req, res) => {
    res
      .set("Cache-Control", "no-store")
      .json({ status: "ok", product: PRODUCT_NAME, phase: PHASE });
  });
  app.get("/api/v1/health/ready", async (_req, res) => {
    const [database, redis] = await Promise.all([
      check(deps.databaseReady),
      check(deps.redisReady),
    ]);
    const ready = database && redis;
    res
      .set("Cache-Control", "no-store")
      .status(ready ? 200 : 503)
      .json({ status: ready ? "ready" : "not-ready", database, redis });
  });
  if (deps.security) {
    app.use("/api/v1", createLogs(deps.security));
    app.use("/api/v1", deps.security.router);
  }
  app.use((_req, res) => {
    res.status(404).json({ error: "Not found" });
  });
  const handleError: ErrorRequestHandler = (
    error: unknown,
    _req,
    res,
    next,
  ) => {
    if (res.headersSent) {
      next(error);
      return;
    }
    const status =
      error instanceof ApiError
        ? error.status
        : error instanceof z.ZodError
          ? 400
          : typeof error === "object" &&
              error !== null &&
              "status" in error &&
              error.status === 413
            ? 413
            : typeof error === "object" &&
                error !== null &&
                "status" in error &&
                error.status === 400
              ? 400
              : 503;
    res
      .status(status)
      .set("Cache-Control", "no-store")
      .json({
        error:
          error instanceof ApiError
            ? error.message
            : status === 400
              ? "Invalid request"
              : status === 413
                ? "Request too large"
                : "Service unavailable",
      });
  };
  app.use(handleError);
  return app;
}
