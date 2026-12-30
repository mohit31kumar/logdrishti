import { createClient } from "redis";

export const LIVE_LOG_CHANNEL_PREFIX = "logdrishti:live:";
export const MAINTENANCE_QUEUE = "logdrishti-maintenance";

export function createRedis(
  url: string,
  onError: () => void = () => {},
): ReturnType<typeof createClient> {
  const client = createClient({
    url,
    disableOfflineQueue: true,
    socket: {
      connectTimeout: 5000,
      reconnectStrategy: (retries) =>
        retries > 5
          ? new Error("Redis connection attempts exhausted")
          : Math.min(1000 * 2 ** retries, 5000),
    },
  });
  client.on("error", onError);
  return client;
}
export async function closeRedis(client: ReturnType<typeof createRedis>) {
  if (client.isOpen) await client.destroy();
}
