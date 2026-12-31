import { z } from "zod";

export const PRODUCT_NAME = "LogDrishti";
export const PHASE = 7;
export { z };
export const logLevelSchema = z.enum([
  "trace",
  "debug",
  "info",
  "warn",
  "error",
  "fatal",
]);
export const registrationModeSchema = z.enum([
  "public",
  "invitation-only",
  "disabled",
]);

const urlFor = (protocols: string[]) =>
  z
    .url()
    .refine(
      (value) =>
        URL.canParse(value) && protocols.includes(new URL(value).protocol),
      "Unsupported URL scheme",
    );
const booleanString = z
  .enum(["true", "false"])
  .default("false")
  .transform((v) => v === "true");
export const environmentSchema = z.object({
  NODE_ENV: z
    .enum(["development", "test", "production"])
    .default("development"),
  HOST: z.string().default("127.0.0.1"),
  PORT: z.coerce.number().int().min(1).max(65535).default(4000),
  DATABASE_URL: urlFor(["postgres:", "postgresql:"]),
  // Optional direct (non-pooled) database connection for migration commands.
  DATABASE_MIGRATION_URL: urlFor(["postgres:", "postgresql:"]).optional(),
  DATABASE_SSL: booleanString,
  DATABASE_POOL_MAX: z.coerce.number().int().min(1).max(100).default(10),
  REDIS_URL: urlFor(["redis:", "rediss:"]),
  REGISTRATION_MODE: registrationModeSchema.default("public"),
  MAX_ORGANIZATIONS: z.coerce.number().int().min(1).max(1000).default(10),
  MAX_PROJECTS: z.coerce.number().int().min(1).max(1000).default(20),
  MAX_API_KEYS: z.coerce.number().int().min(1).max(1000).default(50),
  REGISTRATION_GLOBAL_LIMIT: z.coerce
    .number()
    .int()
    .min(1)
    .max(100000)
    .default(1000),
  REGISTRATION_RATE_LIMIT: z.coerce.number().int().min(1).max(1000).default(10),
  MAIL_DAILY_LIMIT: z.coerce.number().int().min(1).max(100000).optional(),
  DEFAULT_RETENTION_DAYS: z.coerce.number().int().min(1).max(90).default(7),
});
export type Environment = z.infer<typeof environmentSchema>;
export function readEnvironment(
  source: NodeJS.ProcessEnv = process.env,
): Environment {
  const result = environmentSchema.safeParse(source);
  if (!result.success) {
    // Do not include values: connection strings can contain credentials.
    throw new Error(
      "Invalid configuration: " +
        result.error.issues.map((i) => i.path.join(".")).join(", "),
    );
  }
  return result.data;
}

export const logEventSchema = z.object({
  schemaVersion: z.literal(1),
  eventId: z.uuid(),
  timestamp: z.iso.datetime({ offset: true }),
  level: logLevelSchema,
  source: z.enum([
    "console",
    "stdout",
    "stderr",
    "process",
    "adapter",
    "manual",
  ]),
  message: z.string().max(32768),
  instanceId: z.uuid(),
  sessionId: z.uuid(),
  sequence: z.number().int().nonnegative(),
  service: z.string().min(1).max(128),
  environment: z.string().min(1).max(128),
  context: z.record(z.string(), z.unknown()).optional(),
  error: z
    .object({
      name: z.string(),
      message: z.string(),
      stack: z.string().optional(),
    })
    .optional(),
});
export type LogEvent = z.infer<typeof logEventSchema>;

// Versioned SDK ingestion and service signal contracts.
export const ingestionBatchSchema = z
  .object({ logs: z.array(logEventSchema).min(1).max(100) })
  .strict();
export const ingestionAckSchema = z
  .object({ acknowledgedEventIds: z.array(z.uuid()).min(1).max(100) })
  .strict();
export const serviceSignalSchema = z
  .object({
    schemaVersion: z.literal(1),
    instanceId: z.uuid(),
    sessionId: z.uuid(),
    service: z.string().min(1).max(128),
    environment: z.string().min(1).max(128),
    timestamp: z.iso.datetime({ offset: true }),
    startedAt: z.iso.datetime({ offset: true }),
    sdkVersion: z.string().min(1).max(32),
    metrics: z.object({
      pid: z.number().int().positive(),
      uptimeSeconds: z.number().nonnegative(),
      rssBytes: z.number().nonnegative(),
      heapUsedBytes: z.number().nonnegative(),
      heapTotalBytes: z.number().nonnegative(),
      cpuUserMicros: z.number().nonnegative(),
      cpuSystemMicros: z.number().nonnegative(),
    }),
    queue: z.object({
      memoryEvents: z.number().int().nonnegative(),
      diskEvents: z.number().int().nonnegative(),
      dropped: z.number().int().nonnegative(),
    }),
  })
  .strict();
