import { readEnvironment } from "@logdrishti/shared";
import { createDatabase, createMigrator } from "./index.js";

const env = readEnvironment();
const db = createDatabase({
  url: env.DATABASE_MIGRATION_URL ?? env.DATABASE_URL,
  ssl: env.DATABASE_SSL,
  poolMax: env.DATABASE_POOL_MAX,
});
try {
  const command = process.argv[2] ?? "pending";
  if (command === "up") await createMigrator(db).up();
  else if (command === "pending")
    console.log(await createMigrator(db).pending());
  else throw new Error("Supported commands: up, pending");
} catch {
  console.error(
    "Database migration command failed. Verify database connectivity and privileges.",
  );
  process.exitCode = 1;
} finally {
  await db.close();
}
