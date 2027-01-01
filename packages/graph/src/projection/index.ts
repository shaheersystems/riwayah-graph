export const GRAPH_PROJECTION_VERSION = "1.0.0";

export { clearProjectedGraph, rebuildGraph } from "./rebuild.js";
export {
  chunkArray,
  DEFAULT_SYNC_BATCH_SIZE,
  deleteNodesByIds,
  deriveNextInChainEdges,
  fetchExistingNodeIds,
  GraphSyncError,
  loadProjectionDataset,
  projectDataset,
  type SyncErrorEntry,
  type SyncOptions,
  type SyncReport,
  syncAffectedNarrators,
  syncGraph,
  upsertBelongsToBatch,
  upsertHasChainBatch,
  upsertHasNarratorBatch,
  upsertNextInChainBatch,
  upsertNodeBatch,
  upsertTransmittedFromBatch,
} from "./sync.js";
