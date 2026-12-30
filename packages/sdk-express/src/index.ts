import type { LogDrishtiClient } from "@logdrishti/node";
export type { SdkOptions } from "@logdrishti/node";
export const ADAPTER_READY = true as const;
// Structural types preserve Express 4/5 compatibility without depending on Express.
type Request = { method?: string; route?: { path?: unknown } };
type Response = {
  statusCode: number;
  once(event: "finish" | "close", listener: () => void): unknown;
};
export function requestLogging(client: LogDrishtiClient) {
  return (req: Request, res: Response, next: () => void): void => {
    const start = performance.now();
    let done = false;
    const record = (completed: boolean) => {
      if (done) return;
      done = true;
      try {
        const route =
          typeof req.route?.path === "string" ? req.route.path : "(unmatched)";
        const status = res.statusCode;
        client.capture(
          status >= 500 ? "error" : status >= 400 ? "warn" : "info",
          "adapter",
          "HTTP request",
          {
            method: req.method,
            route,
            status,
            durationMs: Math.round(performance.now() - start),
            completed,
          },
        );
      } catch {
        /* Fail open. */
      }
    };
    res.once("finish", () => record(true));
    res.once("close", () => record(false));
    next();
  };
}
