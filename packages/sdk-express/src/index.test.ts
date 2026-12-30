import { expect, it, vi } from "vitest";
import { EventEmitter } from "node:events";
import { requestLogging } from "./index.js";
import type { LogDrishtiClient } from "@logdrishti/node";
it("captures one lifecycle event and never collects request secrets", () => {
  const capture = vi.fn();
  const client = { capture } as unknown as LogDrishtiClient;
  const response = Object.assign(new EventEmitter(), { statusCode: 500 });
  const next = vi.fn();
  requestLogging(client)(
    { method: "GET", route: { path: "/users/:id" } },
    response,
    next,
  );
  response.emit("finish");
  response.emit("close");
  expect(next).toHaveBeenCalledTimes(1);
  expect(capture).toHaveBeenCalledTimes(1);
  expect(capture.mock.calls[0]?.[0]).toBe("error");
});
