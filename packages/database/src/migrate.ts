import { fileURLToPath } from "node:url";
import { migrate } from "drizzle-orm/node-postgres/migrator";
import { runAsCli } from "./cli.js";
import type { Database } from "./client.js";

const migrationsFolder = fileURLToPath(new URL("../migrations", import.meta.url));

/** Applies pending migrations. Already-applied migrations are skipped. */
export async function runMigrations(db: Database): Promise<void> {
  await migrate(db, { migrationsFolder });
}

await runAsCli(import.meta.url, async (db) => {
  await runMigrations(db);
  return "migrations are up to date";
});
