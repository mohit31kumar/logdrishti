import { describe, expect, it } from "vitest";
import { createDatabase } from "./index.js";

describe("managed PostgreSQL TLS", () => {
  it.each(["disable", "no-verify", "require", "verify-full"])(
    "enforces verified TLS with URI sslmode=%s",
    async (mode) => {
      const db = createDatabase({
        url: `postgresql://user:password@database.example.test/db?sslmode=${mode}&uselibpqcompat=true`,
        ssl: true,
      });
      try {
        // The constructor must not leave a URI-selected insecure SSL mode.
        expect(db.config.dialectOptions).toMatchObject({
          sslmode: "verify-full",
          ssl: {},
        });
        // Inspect the options that reach the actual connection hook without
        // making a network connection.
        db.addHook("beforeConnect", (config) => {
          expect(config.dialectOptions).toMatchObject({
            ssl: { rejectUnauthorized: true },
          });
          throw new Error("stop before network access");
        });
        await expect(db.authenticate()).rejects.toThrow(
          "stop before network access",
        );
      } finally {
        await db.close();
      }
    },
  );
  it("keeps the unsecured loopback development default when TLS is not requested", async () => {
    const db = createDatabase({
      url: "postgresql://local:local@127.0.0.1/demo",
      ssl: false,
    });
    try {
      expect(db.config.dialectOptions).not.toHaveProperty("ssl");
    } finally {
      await db.close();
    }
  });
});
