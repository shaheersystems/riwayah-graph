import { existsSync } from "node:fs";
import { fileURLToPath, pathToFileURL } from "node:url";
import { type Database, createDatabase } from "./client.js";

/** Runs `task` when its module is the process entry point, and does nothing when imported. */
export async function runAsCli(moduleUrl: string, task: (db: Database) => Promise<string>) {
  const entry = process.argv[1];
  if (!entry || pathToFileURL(entry).href !== moduleUrl) return;

  // Variables already set in the environment take precedence over the repository's .env file.
  const envFile = fileURLToPath(new URL("../../../.env", import.meta.url));
  if (existsSync(envFile)) process.loadEnvFile(envFile);

  const { db, close } = createDatabase();
  try {
    console.log(`[riwayah/database] ${await task(db)}`);
  } catch (error) {
    console.error("[riwayah/database] failed:", error);
    process.exitCode = 1;
  } finally {
    await close();
  }
}
