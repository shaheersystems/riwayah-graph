import { existsSync } from "node:fs";
import { fileURLToPath, pathToFileURL } from "node:url";
import { createDatabase } from "@riwayah/database";
import { createHydraDbClient } from "../client.js";
import { GRAPH_PROJECTION_VERSION, syncGraph } from "../projection/index.js";

function loadRepoEnvIfPresent(): void {
  const envFile = fileURLToPath(new URL("../../../../.env", import.meta.url));
  if (existsSync(envFile)) {
    process.loadEnvFile(envFile);
  }
}

export async function runSyncCli(): Promise<void> {
  loadRepoEnvIfPresent();
  const { db, close: closeDb } = createDatabase();
  const client = createHydraDbClient();
  try {
    const report = await syncGraph(db, client);
    console.log(
      `[riwayah/graph] sync v${GRAPH_PROJECTION_VERSION} complete: nodes=${report.nodesSynced}, edges=${report.edgesSynced}, staleRemoved=${report.staleRemoved}, errors=${report.errors.length}, durationMs=${report.durationMs}`,
    );
    if (report.errors.length > 0) {
      console.error("[riwayah/graph] sync reported errors:", report.errors);
      process.exitCode = 1;
    }
  } catch (error) {
    console.error("[riwayah/graph] graph:sync failed:", error);
    process.exitCode = 1;
  } finally {
    await Promise.allSettled([client.close(), closeDb()]);
  }
}

const entry = process.argv[1];
if (entry && pathToFileURL(entry).href === import.meta.url) {
  await runSyncCli();
}
