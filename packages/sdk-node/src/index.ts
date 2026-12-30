// Phase 01 public surface only. No side effects, process hooks, or network requests.
export const SDK_VERSION = "0.1.0";
export const SDK_READY = false as const;
export interface SdkOptions {
  endpoint: string;
  apiKey: string;
  service: string;
  environment: string;
  capture?: {
    console?: boolean;
    stdout?: boolean;
    stderr?: boolean;
    errors?: boolean;
    warnings?: boolean;
  };
  redaction?: {
    enabled?: boolean;
    useDefaults?: boolean;
    fields?: string[];
    replacement?: string;
  };
  diskBuffer?: { enabled?: boolean; maxBytes?: number; directory?: string };
}
export function validateOptions(input: SdkOptions): void {
  let endpoint: URL;
  try {
    endpoint = new URL(input.endpoint);
  } catch {
    throw new Error("Invalid endpoint");
  }
  if (
    endpoint.protocol !== "https:" &&
    !(
      endpoint.protocol === "http:" &&
      ["localhost", "127.0.0.1", "[::1]"].includes(endpoint.hostname)
    )
  ) {
    throw new Error(
      "Endpoint must use HTTPS (HTTP is allowed for loopback development only)",
    );
  }
  if (endpoint.username || endpoint.password)
    throw new Error("Endpoint must not include credentials");
  if (
    ![input.apiKey, input.service, input.environment].every(
      (v) => typeof v === "string" && v.trim().length > 0,
    )
  ) {
    throw new Error("API key, service and environment are required");
  }
}
