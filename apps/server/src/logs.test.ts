import { expect, it } from "vitest";
import { redactEvent } from "./logs.js";
import type { LogEvent } from "@logdrishti/shared";
import { randomUUID } from "node:crypto";
it("redacts sensitive fields, strings and enforced organization rules", () => {
  const event: LogEvent = {
    schemaVersion: 1,
    eventId: randomUUID(),
    timestamp: new Date().toISOString(),
    level: "error",
    source: "console",
    message: "Authorization: Bearer private-token",
    instanceId: randomUUID(),
    sessionId: randomUUID(),
    sequence: 1,
    service: "api",
    environment: "test",
    context: { password: "secret123", customer: { phone: "123456" } },
    error: { name: "Error", message: "api_key=hello", stack: "key real-key" },
  };
  const redacted = redactEvent(
    event,
    { enabled: false },
    { enabled: true, keys: ["customer.phone"] },
    "real-key",
  );
  expect(JSON.stringify(redacted)).not.toMatch(
    /private-token|secret123|123456|api_key=hello|real-key/,
  );
  expect(redacted.eventId).toBe(event.eventId);
});
