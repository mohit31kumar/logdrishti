import { randomUUID } from "node:crypto";
import { expect, it } from "vitest";
import {
  createDatabase,
  createMigrator,
  defineFoundationModel,
  maintainDatabase,
} from "../../packages/database/dist/index.js";
import { createRedis, closeRedis } from "../../packages/redis/dist/index.js";

it("migrates a disposable PostgreSQL database and writes through Sequelize", async () => {
  if (!process.env.TEST_DATABASE_URL)
    throw new Error("TEST_DATABASE_URL is required; use a disposable database");
  const db = createDatabase({ url: process.env.TEST_DATABASE_URL });
  const key = "test-" + randomUUID();
  try {
    await db.authenticate();
    await createMigrator(db).up();
    const Model = defineFoundationModel(db);
    await Model.create({ key, value: "ready" });
    expect((await Model.findByPk(key))?.get("value")).toBe("ready");
    await Model.destroy({ where: { key } });
    expect(await createMigrator(db).pending()).toEqual([]);
  } finally {
    await db.close();
  }
});
it("distributes a notification across independent Redis connections", async () => {
  if (!process.env.TEST_REDIS_URL)
    throw new Error("TEST_REDIS_URL is required; use a disposable Redis");
  const producer = createRedis(process.env.TEST_REDIS_URL);
  const subscriber = createRedis(process.env.TEST_REDIS_URL);
  const channel = "logdrishti:test:" + randomUUID();
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    await Promise.all([producer.connect(), subscriber.connect()]);
    let resolveMessage: (message: string) => void = () => {};
    const received = new Promise<string>((resolve, reject) => {
      resolveMessage = resolve;
      timer = setTimeout(
        () => reject(new Error("Notification timed out")),
        3000,
      );
    });
    await subscriber.subscribe(channel, resolveMessage);
    await producer.publish(channel, "ok");
    expect(await received).toBe("ok");
  } finally {
    clearTimeout(timer);
    await Promise.allSettled([closeRedis(producer), closeRedis(subscriber)]);
  }
});

import { createApp } from "../../apps/server/dist/app.js";
import { createSecurity } from "../../apps/server/dist/security.js";
import { readEnvironment } from "../../packages/shared/dist/index.js";

it("verifies accounts, isolates tenants, and durably acknowledges scoped ingestion", async () => {
  const db = createDatabase({ url: process.env.TEST_DATABASE_URL! });
  const redis = createRedis(process.env.TEST_REDIS_URL!);
  await createMigrator(db).up();
  await redis.connect();
  const origin = "http://localhost:5173";
  const mail = new Map<string, string>();
  const env = readEnvironment({
    NODE_ENV: "test",
    DATABASE_URL: process.env.TEST_DATABASE_URL,
    REDIS_URL: process.env.TEST_REDIS_URL,
  });
  const security = createSecurity({
    db,
    redis,
    env,
    origin,
    signingKey: "test-only-signing-key-with-at-least-32-bytes",
    mail: async (to, _subject, text) => {
      mail.set(to, text);
    },
  });
  const server = createApp({
    security,
    databaseReady: async () => true,
    redisReady: async () => true,
  }).listen(0, "127.0.0.1");
  await new Promise<void>((resolve) => server.once("listening", resolve));
  const address = server.address();
  if (!address || typeof address === "string")
    throw new Error("Missing server address");
  const base = "http://127.0.0.1:" + address.port + "/api/v1";
  const cookies = new Map<string, string>();
  const call = async (
    path: string,
    method = "GET",
    body?: unknown,
    headers: Record<string, string> = {},
    jar = cookies,
  ) => {
    const res = await fetch(base + path, {
      method,
      headers: {
        origin,
        "Content-Type": "application/json",
        cookie: [...jar].map(([k, v]) => k + "=" + v).join("; "),
        ...headers,
      },
      ...(body !== undefined ? { body: JSON.stringify(body) } : {}),
    });
    for (const c of res.headers.getSetCookie()) {
      const pair = c.split(";")[0]!;
      const eq = pair.indexOf("=");
      jar.set(pair.slice(0, eq), pair.slice(eq + 1));
    }
    return {
      status: res.status,
      data: res.status === 204 ? null : await res.json(),
    };
  };
  try {
    const email = randomUUID() + "@example.com",
      password = "IntegrationTest-Password-123";
    expect(
      (
        await call(
          "/auth/register",
          "POST",
          { name: "Test", email, password },
          { origin: "https://untrusted.invalid" },
        )
      ).status,
    ).toBe(403);
    expect(
      (await call("/auth/register", "POST", { name: "Test", email, password }))
        .status,
    ).toBe(202);
    expect(
      (await call("/auth/login", "POST", { email, password })).status,
    ).toBe(401);
    const verify = new URLSearchParams(
      new URL(mail.get(email)!).hash.slice(1),
    ).get("verify");
    expect((await call("/auth/verify", "POST", { token: verify })).status).toBe(
      200,
    );
    expect(
      (await call("/auth/login", "POST", { email, password })).status,
    ).toBe(200);
    const org = (await call("/organizations")).data[0].id;
    const project = (
      await call("/organizations/" + org + "/projects", "POST", { name: "App" })
    ).data.id;
    const key = (
      await call("/projects/" + project + "/keys", "POST", {
        name: "test",
        service: "api",
        environment: "test",
      })
    ).data;
    const other = new Map<string, string>();
    const second = randomUUID() + "@example.com";
    await call(
      "/auth/register",
      "POST",
      { name: "Other", email: second, password },
      {},
      other,
    );
    await call(
      "/auth/verify",
      "POST",
      {
        token: new URLSearchParams(
          new URL(mail.get(second)!).hash.slice(1),
        ).get("verify"),
      },
      {},
      other,
    );
    await call("/auth/login", "POST", { email: second, password }, {}, other);
    expect(
      (
        await call(
          "/projects/" + project + "/logs",
          "GET",
          undefined,
          {},
          other,
        )
      ).status,
    ).toBe(404);
    const event = {
      schemaVersion: 1,
      eventId: randomUUID(),
      timestamp: new Date().toISOString(),
      level: "error",
      source: "console",
      message: "password=secret-test",
      instanceId: randomUUID(),
      sessionId: randomUUID(),
      sequence: 1,
      service: "api",
      environment: "test",
    };
    const ingest = (logs: unknown[], authorization = "Bearer " + key.key) =>
      call("/ingest/logs", "POST", { logs }, { authorization }, new Map());
    expect((await ingest([event], "Bearer invalid")).status).toBe(401);
    expect((await ingest([{ ...event, environment: "prod" }])).status).toBe(
      403,
    );
    expect((await ingest([event])).data).toEqual({
      acknowledgedEventIds: [event.eventId],
    });
    expect((await ingest([event])).data).toEqual({
      acknowledgedEventIds: [event.eventId],
    });
    expect((await ingest([{ ...event, message: "changed" }])).status).toBe(409);
    const history = (await call("/projects/" + project + "/logs")).data;
    expect(history).toHaveLength(1);
    expect(history[0].payload.message).not.toContain("secret-test");
    expect(
      (await call("/projects/" + project + "/keys")).data[0],
    ).not.toHaveProperty("hash");
    // Viewer sees only explicitly assigned projects and may not export.
    const otherUser = (await call("/auth/me", "GET", undefined, {}, other)).data
      .id;
    expect(
      (
        await call("/organizations/" + org + "/invitations", "POST", {
          email: second,
          role: "viewer",
        })
      ).status,
    ).toBe(201);
    const invitation = new URLSearchParams(
      new URL(mail.get(second)!).hash.slice(1),
    ).get("invite");
    expect(
      (
        await call(
          "/invitations/accept",
          "POST",
          { token: invitation },
          {},
          other,
        )
      ).status,
    ).toBe(200);
    expect(
      (
        await call(
          "/projects/" + project + "/logs",
          "GET",
          undefined,
          {},
          other,
        )
      ).status,
    ).toBe(404);
    expect(
      (
        await call("/projects/" + project + "/members/" + otherUser, "PUT", {
          role: "viewer",
        })
      ).status,
    ).toBe(200);
    expect(
      (
        await call(
          "/projects/" + project + "/logs",
          "GET",
          undefined,
          {},
          other,
        )
      ).status,
    ).toBe(200);
    expect(
      (
        await call(
          "/projects/" + project + "/logs/export",
          "GET",
          undefined,
          {},
          other,
        )
      ).status,
    ).toBe(403);
    expect(
      (
        await call(
          "/projects/" + project + "/keys",
          "GET",
          undefined,
          {},
          other,
        )
      ).status,
    ).toBe(404);
    // A second API instance receives the durable replay even when producer and consumer differ.
    const db2 = createDatabase({ url: process.env.TEST_DATABASE_URL! });
    const redis2 = createRedis(process.env.TEST_REDIS_URL!);
    await redis2.connect();
    const shutdown = new AbortController();
    const secondSecurity = createSecurity({
      db: db2,
      redis: redis2,
      env,
      origin,
      signingKey: "test-only-signing-key-with-at-least-32-bytes",
      mail: async () => {},
      shutdownSignal: shutdown.signal,
    });
    const replica = createApp({
      security: secondSecurity,
      databaseReady: async () => true,
      redisReady: async () => true,
    }).listen(0, "127.0.0.1");
    await new Promise<void>((resolve) => replica.once("listening", resolve));
    try {
      const replicaAddress = replica.address();
      if (!replicaAddress || typeof replicaAddress === "string")
        throw new Error("Missing replica address");
      const replicaBase = "http://127.0.0.1:" + replicaAddress.port + "/api/v1";
      const batch = Array.from({ length: 10 }, (_, i) => ({
        ...event,
        eventId: randomUUID(),
        sequence: i + 2,
        message: "parallel event " + i,
      }));
      const results = await Promise.all(
        batch.map((log, i) =>
          i % 2 === 0
            ? ingest([log])
            : fetch(replicaBase + "/ingest/logs", {
                method: "POST",
                headers: {
                  "Content-Type": "application/json",
                  Authorization: "Bearer " + key.key,
                },
                body: JSON.stringify({ logs: [log] }),
              }).then(async (r) => ({
                status: r.status,
                data: await r.json(),
              })),
        ),
      );
      expect(results.every((r) => r.status === 200)).toBe(true);
      const abort = new AbortController();
      const timeout = setTimeout(() => abort.abort(), 7000);
      try {
        const response = await fetch(
          replicaBase +
            "/projects/" +
            project +
            "/stream?after=" +
            history[0].cursor,
          {
            headers: {
              cookie: [...cookies].map(([k, v]) => k + "=" + v).join("; "),
            },
            signal: abort.signal,
          },
        );
        expect(response.status).toBe(200);
        const reader = response.body!.getReader();
        const decoder = new TextDecoder();
        let pending = "";
        const ids: string[] = [];
        while (ids.length < 10) {
          const chunk = await reader.read();
          if (chunk.done) break;
          pending += decoder.decode(chunk.value, { stream: true });
          let split = pending.indexOf("\n\n");
          while (split >= 0) {
            const part = pending.slice(0, split);
            pending = pending.slice(split + 2);
            const line = part.split("\n").find((l) => l.startsWith("id: "));
            if (line) ids.push(line.slice(4));
            split = pending.indexOf("\n\n");
          }
        }
        expect(ids).toEqual(
          Array.from({ length: 10 }, (_, i) =>
            String(BigInt(history[0].cursor) + BigInt(i + 1)),
          ),
        );
        await reader.cancel();
      } finally {
        clearTimeout(timeout);
        abort.abort();
      }
    } finally {
      shutdown.abort();
      await new Promise<void>((resolve) => replica.close(() => resolve()));
      await closeRedis(redis2);
      await db2.close();
    }
    // Late duplicate acknowledgement survives retention cleanup without restoring content.
    await db.query(
      "UPDATE log_events SET received_at=now()-interval '8 days' WHERE project_id=$1",
      { bind: [project] },
    );
    expect((await call("/projects/" + project + "/logs")).data).toHaveLength(0);
    await maintainDatabase(db);
    expect((await ingest([event])).data).toEqual({
      acknowledgedEventIds: [event.eventId],
    });
    expect((await call("/projects/" + project + "/logs")).data).toHaveLength(0);

    expect(
      (await call("/projects/" + project + "/keys/" + key.id, "DELETE")).status,
    ).toBe(204);
    expect((await ingest([event])).status).toBe(401);
    const old = new Map(cookies);
    expect((await call("/auth/refresh", "POST", {})).status).toBe(200);
    expect((await call("/auth/refresh", "POST", {}, {}, old)).status).toBe(401);
    expect((await call("/auth/me")).status).toBe(401);
  } finally {
    await new Promise<void>((resolve) => server.close(() => resolve()));
    await closeRedis(redis);
    await db.close();
  }
}, 60000);
