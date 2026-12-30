import { randomUUID } from "node:crypto";
import { expect, it } from "vitest";
import {
  createDatabase,
  createMigrator,
  defineFoundationModel,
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
    const verify = new URL(mail.get(email)!).searchParams.get("verify");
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
      { token: new URL(mail.get(second)!).searchParams.get("verify") },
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
}, 45000);
