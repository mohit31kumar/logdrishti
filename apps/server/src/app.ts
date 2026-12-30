import express from "express";
import helmet from "helmet";
import { PHASE, PRODUCT_NAME } from "@logdrishti/shared";

export interface Dependencies {
  databaseReady(): Promise<boolean>;
  redisReady(): Promise<boolean>;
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
  app.use((_req, res) => {
    res.status(404).json({ error: "Not found" });
  });
  return app;
}
