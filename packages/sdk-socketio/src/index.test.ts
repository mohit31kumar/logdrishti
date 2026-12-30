import { expect, it, vi } from "vitest";
import { EventEmitter } from "node:events";
import { attachSocketLogging } from "./index.js";
import type { LogDrishtiClient } from "@logdrishti/node";
it("observes connection and disconnect only and removes its listeners", () => {
  const io = new EventEmitter(),
    socket = new EventEmitter(),
    capture = vi.fn();
  const detach = attachSocketLogging(io, {
    capture,
  } as unknown as LogDrishtiClient);
  io.emit("connection", socket);
  socket.emit("message", "private");
  socket.emit("disconnect", "transport close");
  detach();
  expect(capture).toHaveBeenCalledTimes(2);
  expect(JSON.stringify(capture.mock.calls)).not.toContain("private");
  expect(io.listenerCount("connection")).toBe(0);
});
