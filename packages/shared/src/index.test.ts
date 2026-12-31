import { describe, expect, it } from "vitest";
import {
  readEnvironment,
  logEventSchema,
  ingestionBatchSchema,
  ingestionAckSchema,
  serviceSignalSchema,
} from "./index.js";

const env = {
  DATABASE_URL: "postgres://local:local@localhost/demo",
  REDIS_URL: "redis://localhost:6379",
};
describe("configuration", () => {
  it("uses approved defaults", () => {
    expect(readEnvironment(env)).toMatchObject({
      REGISTRATION_MODE: "public",
      DEFAULT_RETENTION_DAYS: 7,
      HOST: "127.0.0.1",
    });
  });
  it("accepts an optional direct migration URL and validates it", () => {
    const direct = "postgresql://local:local@localhost/direct";
    expect(readEnvironment(env).DATABASE_MIGRATION_URL).toBeUndefined();
    expect(
      readEnvironment({ ...env, DATABASE_MIGRATION_URL: direct })
        .DATABASE_MIGRATION_URL,
    ).toBe(direct);
    expect(() =>
      readEnvironment({ ...env, DATABASE_MIGRATION_URL: "secret-invalid" }),
    ).toThrow("Invalid configuration: DATABASE_MIGRATION_URL");
  });
  it("supports optional bounded pilot mail quotas", () => {
    expect(readEnvironment(env).MAIL_DAILY_LIMIT).toBeUndefined();
    expect(
      readEnvironment({ ...env, MAIL_DAILY_LIMIT: "20" }).MAIL_DAILY_LIMIT,
    ).toBe(20);
    expect(() => readEnvironment({ ...env, MAIL_DAILY_LIMIT: "0" })).toThrow(
      "MAIL_DAILY_LIMIT",
    );
  });
  it("rejects invalid retention and hides secret values", () => {
    expect(() =>
      readEnvironment({ ...env, DEFAULT_RETENTION_DAYS: "91" }),
    ).toThrow("DEFAULT_RETENTION_DAYS");
    expect(() =>
      readEnvironment({ ...env, DATABASE_URL: "bad-secret" }),
    ).toThrow("Invalid configuration: DATABASE_URL");
  });
  it("rejects incorrect transport schemes", () => {
    expect(() =>
      readEnvironment({ ...env, REDIS_URL: "https://localhost" }),
    ).toThrow("REDIS_URL");
  });
  it("rejects malformed log events", () =>
    expect(logEventSchema.safeParse({ message: "hello" }).success).toBe(false));
});

describe("Phase 02 contracts", () => {
  it("validates the batch and durable acknowledgement shapes", () => {
    const id = "12345678-1234-4234-8234-123456789abc";
    const event = {
      schemaVersion: 1,
      eventId: id,
      timestamp: "2026-12-30T12:00:00.000Z",
      level: "info",
      source: "manual",
      message: "hello",
      instanceId: id,
      sessionId: id,
      sequence: 0,
      service: "api",
      environment: "test",
    };
    expect(ingestionBatchSchema.safeParse({ logs: [event] }).success).toBe(
      true,
    );
    expect(ingestionBatchSchema.safeParse({ logs: [] }).success).toBe(false);
    expect(
      ingestionAckSchema.safeParse({ acknowledgedEventIds: [id] }).success,
    ).toBe(true);
    expect(ingestionAckSchema.safeParse({ ok: true }).success).toBe(false);
  });
  it("rejects invalid control payloads", () =>
    expect(serviceSignalSchema.safeParse({ schemaVersion: 1 }).success).toBe(
      false,
    ));
});
