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
