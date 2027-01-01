import type { Database } from "@riwayah/database";
import type { HydraDbExecutor } from "../client.js";
import { GRAPH_NODE_LABELS } from "../schema/model.js";
import {
  DEFAULT_SYNC_BATCH_SIZE,
  GraphSyncError,
  type SyncOptions,
  type SyncReport,
  deleteNodesByIds,
  fetchExistingNodeIds,
  loadProjectionDataset,
  projectDataset,
} from "./sync.js";

/**
 * Clears all projected nodes (and their attached edges) owned by `riwayah-graph` in HydraDB,
 * then replays the entire authoritative PostgreSQL state from scratch.
 */
export async function clearProjectedGraph(
  client: HydraDbExecutor,
  batchSize = DEFAULT_SYNC_BATCH_SIZE,
): Promise<number> {
  const existingIds = new Set<number>();
  for (const label of GRAPH_NODE_LABELS) {
    const ids = await fetchExistingNodeIds(client, label);
    for (const id of ids) existingIds.add(id);
  }
  return deleteNodesByIds(client, [...existingIds], batchSize);
}

export async function rebuildGraph(
  db: Database,
  client: HydraDbExecutor,
  options: SyncOptions = {},
): Promise<SyncReport> {
  const startedAt = Date.now();
  const batchSize = options.batchSize ?? DEFAULT_SYNC_BATCH_SIZE;

  try {
    const removed = await clearProjectedGraph(client, batchSize);
    const dataset = await loadProjectionDataset(db);
    const projected = await projectDataset(client, dataset, {
      ...options,
      pruneStale: false,
    });
    return {
      nodesSynced: projected.nodesSynced,
      edgesSynced: projected.edgesSynced,
      staleRemoved: removed + projected.staleRemoved,
      errors: projected.errors,
      durationMs: Date.now() - startedAt,
      syncedAt: projected.syncedAt,
    };
  } catch (error) {
    if (error instanceof GraphSyncError) throw error;
    const report: SyncReport = {
      nodesSynced: 0,
      edgesSynced: 0,
      staleRemoved: 0,
      errors: [
        {
          step: "rebuildGraph",
          message: error instanceof Error ? error.message : String(error),
        },
      ],
      durationMs: Date.now() - startedAt,
      syncedAt: new Date().toISOString(),
    };
    throw new GraphSyncError(
      `Graph rebuild failed: ${report.errors[0]?.message ?? "unknown error"}`,
      report,
      { cause: error },
    );
  }
}
