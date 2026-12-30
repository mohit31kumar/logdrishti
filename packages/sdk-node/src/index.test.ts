import { expect, it } from "vitest";
import { SDK_READY, validateOptions } from "./index.js";
const options = {
  endpoint: "https://logging.example.com",
  apiKey: "test-only",
  service: "backend",
  environment: "production",
};
it("accepts secure configuration without contacting the server", () =>
  expect(() => validateOptions(options)).not.toThrow());
it("rejects insecure remote endpoints", () =>
  expect(() =>
    validateOptions({ ...options, endpoint: "http://example.com" }),
  ).toThrow("HTTPS"));
it("accepts local development only over HTTP", () =>
  expect(() =>
    validateOptions({ ...options, endpoint: "http://127.0.0.1:4000" }),
  ).not.toThrow());
it("exposes the implemented SDK marker without implying connectivity", () =>
  expect(SDK_READY).toBe(true));
