import express from "express";
import { EventEmitter } from "node:events";
import { rows, defineLogModels } from "@logdrishti/database";
import type { Transaction } from "@logdrishti/database";
import {
  ingestionBatchSchema,
  serviceSignalSchema,
  logLevelSchema,
  z,
} from "@logdrishti/shared";
import { LIVE_LOG_CHANNEL_PREFIX } from "@logdrishti/redis";
import { ApiError, hash } from "./security.js";
import type { Security } from "./security.js";
import type { LogEvent } from "@logdrishti/shared";
type Policy = {
  enabled?: boolean;
  useDefaults?: boolean;
  keys?: string[];
  literals?: string[];
};
type Credential = {
  project_id: string;
  environment: string;
  service: string;
  redaction: Policy;
  organization_policy: Policy;
  daily_limit: number;
};
type Stored = { cursor: string; payload: LogEvent; received_at: string };
const defaultKeys = [
  "password",
  "passwd",
  "pwd",
  "authorization",
  "cookie",
  "set-cookie",
  "access_token",
  "refresh_token",
  "token",
  "api_key",
  "apikey",
  "secret",
  "client_secret",
  "credit_card",
  "private_key",
];
const canonical = (s: string) => s.toLowerCase().replace(/[_-]/g, "");
export function redactEvent(
  event: LogEvent,
  project: Policy,
  org: Policy,
  secret: string,
): LogEvent {
  const enabled = org.enabled === true || project.enabled !== false;
  const defaults =
    (org.enabled === true && org.useDefaults !== false) ||
    project.useDefaults !== false;
  const keys = [
    ...(enabled && defaults ? defaultKeys : []),
    ...(project.enabled === false ? [] : (project.keys ?? [])),
    ...(org.keys ?? []),
  ];
  const names = new Set(keys.map(canonical));
  const literals = [
    secret,
    ...(project.literals ?? []),
    ...(org.literals ?? []),
  ].filter(Boolean);
  const regex = keys.length
    ? new RegExp(
        "([\"']?(?:" +
          keys.map((k) => k.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")).join("|") +
          ")[\"']?\\s*[:=]\\s*)(?:\"[^\"\\r\\n]*\"?|'[^'\\r\\n]*'?|[^,;\\s}\\]]+)",
        "gi",
      )
    : null;
  const clean = (text: string) => {
    for (const literal of literals)
      text = text.replaceAll(literal, "[REDACTED]");
    if (enabled && defaults)
      text = text
        .replace(
          /(\b(?:authorization|cookie|set-cookie)\s*[:=]\s*)[^\r\n]*/gi,
          "$1[REDACTED]",
        )
        .replace(/\b(?:Bearer|Basic)\s+[^\s,;"'}\]]+/gi, "[REDACTED]")
        .replace(
          /\beyJ[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+/g,
          "[REDACTED]",
        )
        .replace(
          /\b([a-z][a-z\d+.-]*:\/\/)[^\s/@]+:[^\s/@]+@/gi,
          "$1[REDACTED]@",
        )
        .replace(
          /-----BEGIN [^-\r\n]*PRIVATE KEY-----[\s\S]*?(?:-----END [^-\r\n]*PRIVATE KEY-----|$)/g,
          "[REDACTED]",
        );
    if (regex) text = text.replace(regex, "$1[REDACTED]");
    return text.slice(0, 32768);
  };
  const visit = (value: unknown, depth = 0, path = ""): unknown => {
    if (depth > 20) return "[TRUNCATED]";
    if (typeof value === "string") return clean(value);
    if (Array.isArray(value))
      return value.slice(0, 1000).map((v) => visit(v, depth + 1, path));
    if (value && typeof value === "object")
      return Object.fromEntries(
        Object.entries(value)
          .slice(0, 1000)
          .map(([k, v]) => {
            const next = path ? path + "." + canonical(k) : canonical(k);
            return [
              clean(k),
              names.has(canonical(k)) || names.has(next)
                ? "[REDACTED]"
                : visit(v, depth + 1, next),
            ];
          }),
      );
    return value;
  };
  return {
    ...event,
    message: clean(event.message),
    ...(event.context
      ? { context: visit(event.context) as LogEvent["context"] }
      : {}),
    ...(event.error
      ? {
          error: {
            name: clean(event.error.name),
            message: clean(event.error.message),
            ...(event.error.stack ? { stack: clean(event.error.stack) } : {}),
          },
        }
      : {}),
  };
}
const cursor = z
  .string()
  .regex(/^\d{1,19}$/)
  .refine((v) => BigInt(v) <= 9223372036854775807n);
const filters = z.object({
  before: cursor.optional(),
  after: cursor.optional(),
  level: logLevelSchema.optional(),
  service: z.string().max(128).optional(),
  environment: z.string().max(128).optional(),
  q: z.string().max(200).optional(),
  limit: z.coerce.number().int().min(1).max(200).default(100),
  from: z.iso.datetime({ offset: true }).optional(),
  to: z.iso.datetime({ offset: true }).optional(),
});
export function createLogs(security: Security): express.Router {
  const { db, redis } = security.options;
  const router = express.Router();
  defineLogModels(db);
  const notifier = new EventEmitter();
  notifier.setMaxListeners(0);
  // Pub/Sub is only a wake-up hint. Every connection also reconciles from PostgreSQL.
  let subscriber: ReturnType<typeof redis.duplicate> | undefined;
  security.options.shutdownSignal?.addEventListener(
    "abort",
    () => {
      if (subscriber?.isOpen) void subscriber.destroy();
    },
    { once: true },
  );
  async function ensureSubscriber() {
    if (subscriber || security.options.shutdownSignal?.aborted) return;
    const client = redis.duplicate();
    subscriber = client;
    client.on("error", () => {});
    try {
      await client.connect();
      await client.pSubscribe(
        LIVE_LOG_CHANNEL_PREFIX + "*",
        (_message, channel) =>
          notifier.emit(channel.slice(LIVE_LOG_CHANNEL_PREFIX.length)),
      );
    } catch {
      if (subscriber === client) subscriber = undefined;
      if (client.isOpen) await client.destroy();
    }
  }
  async function credential(req: express.Request, tx: Transaction) {
    const auth = req.get("authorization") ?? "";
    const secret = auth.startsWith("Bearer ") ? auth.slice(7) : "";
    if (!/^ld_[A-Za-z0-9_-]{43}$/.test(secret))
      throw new ApiError(401, "Invalid API key");
    const [key] = await rows<Credential>(
      db,
      "SELECT k.project_id,k.environment,k.service,p.redaction,o.redaction AS organization_policy,p.daily_limit FROM api_keys k JOIN projects p ON p.id=k.project_id JOIN organizations o ON o.id=p.organization_id WHERE k.hash=$1 AND k.revoked_at IS NULL FOR SHARE OF k",
      [hash(secret)],
      tx,
    );
    if (!key) throw new ApiError(401, "Invalid API key");
    return { key, secret };
  }
  router.post("/ingest/logs", async (req, res) => {
    const body = ingestionBatchSchema.parse(req.body);
    await security.limit("ingest-ip:" + req.ip, 3000, 60);
    const result = await db.transaction(async (tx) => {
      const { key, secret } = await credential(req, tx);
      await security.limit("ingest-project:" + key.project_id, 1200, 60);
      // Lock the project for the entire transaction. Cursors for this project are
      // assigned in commit order, not sequence-allocation order.
      const [project] = await rows<{ log_cursor: string; daily_limit: number }>(
        db,
        "SELECT log_cursor,daily_limit FROM projects WHERE id=$1 FOR UPDATE",
        [key.project_id],
        tx,
      );
      if (!project) throw new ApiError(401, "Invalid API key");
      let next = BigInt(project.log_cursor),
        newCount = 0;
      const acknowledged: string[] = [];
      for (const event of body.logs) {
        if (
          event.service !== key.service ||
          event.environment !== key.environment
        )
          throw new ApiError(403, "API key scope mismatch");
        if (Buffer.byteLength(JSON.stringify(event)) > 65536)
          throw new ApiError(413, "Event too large");
        const fingerprint = hash(JSON.stringify(event));
        const [receipt] = await rows<{ fingerprint: string }>(
          db,
          "SELECT fingerprint FROM log_receipts WHERE project_id=$1 AND event_id=$2",
          [key.project_id, event.eventId],
          tx,
        );
        if (receipt) {
          if (receipt.fingerprint !== fingerprint)
            throw new ApiError(409, "Event ID conflict");
          acknowledged.push(event.eventId);
          continue;
        }
        const clean = redactEvent(
          event,
          key.redaction,
          key.organization_policy,
          secret,
        );
        next++;
        newCount++;
        await rows(
          db,
          "INSERT INTO log_receipts(project_id,event_id,fingerprint) VALUES($1,$2,$3)",
          [key.project_id, event.eventId, fingerprint],
          tx,
        );
        await rows(
          db,
          "INSERT INTO log_events(project_id,cursor,event_id,timestamp,level,service,environment,source,message,instance_id,session_id,payload) VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12::jsonb)",
          [
            key.project_id,
            next.toString(),
            event.eventId,
            event.timestamp,
            event.level,
            event.service,
            event.environment,
            event.source,
            clean.message,
            event.instanceId,
            event.sessionId,
            JSON.stringify(clean),
          ],
          tx,
        );
        acknowledged.push(event.eventId);
      }
      if (newCount) {
        const [usage] = await rows<{ events: number }>(
          db,
          "INSERT INTO daily_usage(project_id,day,events) VALUES($1,(now() AT TIME ZONE 'UTC')::date,$2) ON CONFLICT(project_id,day) DO UPDATE SET events=daily_usage.events+excluded.events RETURNING events",
          [key.project_id, newCount],
          tx,
        );
        if (!usage || usage.events > project.daily_limit)
          throw new ApiError(429, "Daily project quota reached");
        await rows(
          db,
          "UPDATE projects SET log_cursor=$2 WHERE id=$1",
          [key.project_id, next.toString()],
          tx,
        );
      }
      return {
        project: key.project_id,
        cursor: next.toString(),
        acknowledged: [...new Set(acknowledged)],
        newCount,
      };
    });
    res
      .set("Cache-Control", "no-store")
      .json({ acknowledgedEventIds: result.acknowledged });
    if (result.newCount) {
      notifier.emit(result.project);
      void redis
        .publish(LIVE_LOG_CHANNEL_PREFIX + result.project, result.cursor)
        .catch(() => {});
    }
  });
  for (const action of ["session/start", "heartbeat", "session/end"]) {
    router.post("/ingest/" + action, async (req, res) => {
      const signal = serviceSignalSchema.parse(req.body);
      await security.limit("signal-ip:" + req.ip, 3000, 60);
      await db.transaction(async (tx) => {
        const { key } = await credential(req, tx);
        if (
          signal.environment !== key.environment ||
          signal.service !== key.service
        )
          throw new ApiError(403, "API key scope mismatch");
        await security.limit("signals:" + key.project_id, 600, 60);
        await rows(
          db,
          `INSERT INTO service_sessions(project_id,session_id,instance_id,service,environment,started_at,signal_at,ended_at,payload)
    VALUES($1,$2,$3,$4,$5,$6,$7,CASE WHEN $8 THEN now() ELSE NULL END,$9::jsonb)
    ON CONFLICT(project_id,session_id) DO UPDATE SET last_seen=now(),signal_at=excluded.signal_at,payload=excluded.payload,ended_at=COALESCE(service_sessions.ended_at,excluded.ended_at)
    WHERE service_sessions.instance_id=excluded.instance_id AND service_sessions.service=excluded.service AND service_sessions.environment=excluded.environment AND service_sessions.signal_at<=excluded.signal_at AND service_sessions.ended_at IS NULL`,
          [
            key.project_id,
            signal.sessionId,
            signal.instanceId,
            signal.service,
            signal.environment,
            signal.startedAt,
            signal.timestamp,
            action === "session/end",
            JSON.stringify(signal),
          ],
          tx,
        );
      });
      res.json({ accepted: true });
    });
  }
  async function queryLogs(project: string, input: unknown) {
    const q = filters.parse(input);
    const bind: unknown[] = [project];
    const clauses = [
      "l.project_id=$1",
      "l.received_at>=now()-p.retention_days*interval '1 day'",
    ];
    const add = (sql: string, val: unknown) => {
      bind.push(val);
      clauses.push(sql.replace("?", "$" + bind.length));
    };
    if (q.before) add("l.cursor<?", q.before);
    if (q.after) add("l.cursor>?", q.after);
    if (q.level) add("l.level=?", q.level);
    if (q.environment) add("l.environment=?", q.environment);
    if (q.service) add("l.service=?", q.service);
    if (q.from) add("l.timestamp>=?", q.from);
    if (q.to) add("l.timestamp<=?", q.to);
    if (q.q) add("strpos(lower(l.message),lower(?))>0", q.q);
    bind.push(q.limit);
    return rows<Stored>(
      db,
      "SELECT l.cursor::text AS cursor,l.payload,l.received_at FROM log_events l JOIN projects p ON p.id=l.project_id WHERE " +
        clauses.join(" AND ") +
        " ORDER BY l.cursor " +
        (q.after ? "ASC" : "DESC") +
        " LIMIT $" +
        bind.length,
      bind,
    );
  }
  router.get("/projects/:project/logs", async (req, res) => {
    const { user } = await security.authenticate(req);
    const p = await security.projectAccess(user.id, req.params.project);
    await security.limit("history:" + user.id, 180, 60);
    res.set("Cache-Control", "no-store").json(await queryLogs(p.id, req.query));
  });
  router.get("/projects/:project/logs/export", async (req, res) => {
    const { user } = await security.authenticate(req);
    const p = await security.projectAccess(user.id, req.params.project);
    if (p.role === "viewer")
      throw new ApiError(403, "Export permission required");
    await security.limit("export:" + user.id, 10, 60);
    const logs = await queryLogs(p.id, { ...req.query, limit: 200 });
    await security.audit(p.organization_id, user.id, "logs.export", p.id);
    res
      .set({
        "Cache-Control": "no-store",
        "Content-Disposition": 'attachment; filename="logdrishti-logs.json"',
      })
      .json(logs);
  });
  router.get("/projects/:project/sessions", async (req, res) => {
    const { user } = await security.authenticate(req);
    const p = await security.projectAccess(user.id, req.params.project);
    await security.limit("sessions:" + user.id, 120, 60);
    res
      .set("Cache-Control", "no-store")
      .json(
        await rows(
          db,
          "SELECT session_id,instance_id,service,environment,started_at,last_seen,ended_at,payload,CASE WHEN ended_at IS NOT NULL THEN 'ended' WHEN last_seen>now()-interval '60 seconds' THEN 'online' WHEN last_seen>now()-interval '120 seconds' THEN 'stale' ELSE 'offline' END AS status FROM service_sessions WHERE project_id=$1 ORDER BY last_seen DESC LIMIT 200",
          [p.id],
        ),
      );
  });
  router.get("/projects/:project/stream", async (req, res) => {
    const { user } = await security.authenticate(req);
    const p = await security.projectAccess(user.id, req.params.project);
    await security.limit("stream:" + user.id, 30, 60);
    let after = cursor.parse(
      req.get("Last-Event-ID") ?? req.query.after ?? "0",
    );
    let closed = false;
    let wake: () => void = () => {};
    const close = () => {
      closed = true;
      wake();
    };
    res.on("close", close);
    security.options.shutdownSignal?.addEventListener("abort", close, {
      once: true,
    });
    res.status(200).set({
      "Content-Type": "text/event-stream",
      "Cache-Control": "no-cache, no-store",
      "X-Accel-Buffering": "no",
      Connection: "keep-alive",
    });
    res.flushHeaders();
    res.write(": connected\n\n");
    void ensureSubscriber();
    const listener = () => wake();
    notifier.on(p.id, listener);
    try {
      const deadline = Date.now() + 5 * 60 * 1000;
      while (!closed && Date.now() < deadline) {
        await security.authenticate(req);
        await security.projectAccess(user.id, p.id);
        const logs = await queryLogs(p.id, { after, limit: 100 });
        for (const log of logs) {
          if (closed) break;
          after = log.cursor;
          if (
            !res.write(
              "id: " + log.cursor + "\ndata: " + JSON.stringify(log) + "\n\n",
            )
          ) {
            closed = true;
            break;
          }
        }
        if (closed) break;
        if (logs.length === 100) continue;
        res.write(": heartbeat\n\n");
        await new Promise<void>((resolve) => {
          const timer = setTimeout(() => {
            wake = () => {};
            resolve();
          }, 2000);
          wake = () => {
            clearTimeout(timer);
            wake = () => {};
            resolve();
          };
        });
      }
    } catch {
      /* Disconnect on authorization or service failure; browser can reconnect. */
    } finally {
      notifier.off(p.id, listener);
      res.off("close", close);
      security.options.shutdownSignal?.removeEventListener("abort", close);
      res.end();
    }
  });
  return router;
}
