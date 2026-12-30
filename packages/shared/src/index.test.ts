import { describe, expect, it } from "vitest";
import { readEnvironment, logEventSchema } from "./index.js";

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
