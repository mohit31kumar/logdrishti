import { describe, expect, it } from "vitest";
import request from "supertest";
import { createApp } from "./app.js";

describe("foundation API", () => {
  it("reports liveness and security headers", async () => {
    const response = await request(
      createApp({
        databaseReady: async () => true,
        redisReady: async () => true,
      }),
    )
      .get("/api/v1/health/live")
      .expect(200);
    expect(response.body.product).toBe("LogDrishti");
    expect(response.headers["x-content-type-options"]).toBe("nosniff");
    expect(response.headers["x-powered-by"]).toBeUndefined();
  });
  it("reports ready only when both dependencies are connected", async () => {
    await request(
      createApp({
        databaseReady: async () => true,
        redisReady: async () => true,
      }),
    )
      .get("/api/v1/health/ready")
      .expect(200);
  });
  it("reports degraded without leaking connection errors", async () => {
    const response = await request(
      createApp({
        databaseReady: async () => {
          throw new Error("secret");
        },
        redisReady: async () => false,
      }),
    )
      .get("/api/v1/health/ready")
      .expect(503);
    expect(response.body).toEqual({
      status: "not-ready",
      database: false,
      redis: false,
    });
    expect(response.text).not.toContain("secret");
  });
  it("does not expose unimplemented ingestion", async () => {
    await request(
      createApp({
        databaseReady: async () => true,
        redisReady: async () => true,
      }),
    )
      .post("/api/v1/ingest/logs")
      .send({ logs: [] })
      .expect(404);
  });
});
