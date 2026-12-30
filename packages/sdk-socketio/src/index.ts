import type { LogDrishtiClient } from "@logdrishti/node";
export type { SdkOptions } from "@logdrishti/node";
export const ADAPTER_READY = true as const;
type Socket = {
  on(event: "disconnect", listener: (reason: string) => void): unknown;
  off(event: "disconnect", listener: (reason: string) => void): unknown;
};
type Server = {
  on(event: "connection", listener: (socket: Socket) => void): unknown;
  off(event: "connection", listener: (socket: Socket) => void): unknown;
};
/** Observe lifecycle only; no socket payloads, auth data, rooms or identifiers. */
export function attachSocketLogging(
  io: Server,
  client: LogDrishtiClient,
): () => void {
  const listeners = new Map<Socket, (reason: string) => void>();
  const record = (message: string, reason?: string) => {
    try {
      client.capture("info", "adapter", message, reason ? { reason } : {});
    } catch {
      /* Fail open. */
    }
  };
  const connection = (socket: Socket) => {
    record("Socket connected");
    const disconnect = (reason: string) => {
      record("Socket disconnected", reason);
      listeners.delete(socket);
      socket.off("disconnect", disconnect);
    };
    listeners.set(socket, disconnect);
    socket.on("disconnect", disconnect);
  };
  io.on("connection", connection);
  return () => {
    io.off("connection", connection);
    for (const [socket, listener] of listeners)
      socket.off("disconnect", listener);
    listeners.clear();
  };
}
