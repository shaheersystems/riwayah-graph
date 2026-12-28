import { drizzle } from "drizzle-orm/node-postgres";
import pg from "pg";
import * as schema from "./schema/index.js";

/** Matches the Docker Compose defaults, so local development needs no configuration. */
export const LOCAL_DATABASE_URL =
  "postgresql://riwayah:riwayah_local_dev@localhost:5432/riwayah_graph";

export function resolveDatabaseUrl(): string {
  return process.env.DATABASE_URL || LOCAL_DATABASE_URL;
}

export function createDatabase(connectionString: string = resolveDatabaseUrl()) {
  const pool = new pg.Pool({ connectionString });
  // Without a listener, an idle connection dropped by the server would crash the process.
  pool.on("error", (error) => console.error("[riwayah/database] idle client error", error));
  return { db: drizzle(pool, { schema }), close: () => pool.end() };
}

export type Database = ReturnType<typeof createDatabase>["db"];
