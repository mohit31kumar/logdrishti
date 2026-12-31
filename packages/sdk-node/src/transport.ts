import { setTimeout, clearTimeout } from "node:timers";
import { request as httpRequest } from "node:http";
import { request as httpsRequest } from "node:https";
import type { Config } from "./config.js";
import type { EncodedEvent } from "./normalize.js";
import { SDK_VERSION } from "./types.js";

export type Delivery =
  | { kind: "ok" }
  | { kind: "retry"; reason: string; retryAfterMs?: number }
  | { kind: "suspend"; reason: string };
export type Response = { status: number; body: string; retryAfter?: string };
export function post(
  config: Config,
  path: string,
  body: string,
  signal?: AbortSignal,
): Promise<Response> {
  return new Promise((resolve, reject) => {
    let url: URL;
    try {
      url = new URL(config.endpoint + path);
    } catch {
      reject(new Error("Invalid ingestion URL"));
      return;
    }
    let settled = false;
    const finish = (error?: Error, response?: Response) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      signal?.removeEventListener("abort", abort);
      if (error) reject(error);
      else resolve(response!);
    };
    const request = (url.protocol === "https:" ? httpsRequest : httpRequest)(
      url,
      {
        method: "POST",
        agent: false,
        headers: {
          "content-type": "application/json",
          "content-length": Buffer.byteLength(body),
          authorization: "Bearer " + config.apiKey,
          "user-agent": `LogDrishti-Node/${SDK_VERSION}`,
        },
      },
      (res) => {
        let size = 0;
        const chunks: Buffer[] = [];
        res.on("data", (chunk: Buffer) => {
          size += chunk.length;
          if (size > 64 * 1024) {
            res.destroy();
            request.destroy();
            finish(new Error("Response too large"));
            return;
          }
          chunks.push(chunk);
        });
        res.on("error", () => finish(new Error("Response interrupted")));
        res.on("aborted", () => finish(new Error("Response interrupted")));
        res.on("end", () =>
          finish(undefined, {
            status: res.statusCode ?? 0,
            body: Buffer.concat(chunks).toString("utf8"),
            retryAfter:
              typeof res.headers["retry-after"] === "string"
                ? res.headers["retry-after"]
                : undefined,
          }),
        );
      },
    );
    const abort = () => {
      request.destroy();
      finish(new Error("Request cancelled"));
    };
    request.on("socket", (socket) => {
      socket.unref();
    });
    request.on("error", () => finish(new Error("Transport unavailable")));
    const timer = setTimeout(() => {
      request.destroy();
      finish(new Error("Request timeout"));
    }, config.requestTimeoutMs);
    timer.unref();
    if (signal?.aborted) {
      abort();
      return;
    }
    signal?.addEventListener("abort", abort, { once: true });
    request.end(body);
  });
}
function retryAfter(value: string | undefined): number | undefined {
  if (!value) return;
  const delay = /^\d+$/.test(value)
    ? Number(value) * 1000
    : Date.parse(value) - Date.now();
  return Number.isFinite(delay)
    ? Math.max(0, Math.min(delay, 24 * 60 * 60 * 1000))
    : undefined;
}
function classify(response: Response): Delivery {
  const { status } = response;
  if (status >= 200 && status < 300) return { kind: "ok" };
  if (
    status === 408 ||
    status === 425 ||
    status === 429 ||
    status >= 500 ||
    status === 0
  )
    return {
      kind: "retry",
      reason: "HTTP " + status,
      retryAfterMs: retryAfter(response.retryAfter),
    };
  return { kind: "suspend", reason: "HTTP " + status };
}
export async function deliver(
  config: Config,
  batch: EncodedEvent[],
  signal?: AbortSignal,
): Promise<Delivery> {
  try {
    const body =
      '{"logs":[' + batch.map((event) => event.json).join(",") + "]}";
    const response = await post(config, "/api/v1/ingest/logs", body, signal);
    const disposition = classify(response);
    if (disposition.kind !== "ok") return disposition;
    const ack = JSON.parse(response.body) as { acknowledgedEventIds?: unknown };
    if (!ack || !Array.isArray(ack.acknowledgedEventIds))
      return { kind: "retry", reason: "Missing durable acknowledgement" };
    const expected = new Set(batch.map((e) => e.event.eventId));
    const acknowledged = new Set(ack.acknowledgedEventIds);
    if (
      acknowledged.size !== expected.size ||
      ![...expected].every((id) => acknowledged.has(id))
    )
      return { kind: "retry", reason: "Incomplete durable acknowledgement" };
    return { kind: "ok" };
  } catch {
    return { kind: "retry", reason: "Transport or acknowledgement failure" };
  }
}
export async function control(
  config: Config,
  path: string,
  payload: unknown,
  signal?: AbortSignal,
): Promise<Delivery> {
  try {
    return classify(await post(config, path, JSON.stringify(payload), signal));
  } catch {
    return { kind: "retry", reason: "Control request failed" };
  }
}
