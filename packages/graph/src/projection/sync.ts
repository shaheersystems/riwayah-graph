import {
  type Database,
  books,
  chainNarrators,
  chains,
  chapters,
  hadiths,
  narrators,
  transmissionEdges,
} from "@riwayah/database";
import { asc, inArray, or } from "drizzle-orm";
import type { HydraDbExecutor } from "../client.js";
import {
  type BelongsToEdge,
  type BookNodeProps,
  type ChainNodeProps,
  type ChapterNodeProps,
  GRAPH_NODE_LABELS,
  type GraphNodeLabel,
  type GraphProjectionDataset,
  type GraphRelationshipType,
  type HadithNodeProps,
  type HasChainEdge,
  type HasNarratorEdge,
  type NarratorNodeProps,
  type NextInChainEdge,
  type TransmittedFromEdge,
  assertUniqueGraphNodeIds,
  parsePositivePgId,
  toGraphEdgeId,
  toGraphNodeId,
} from "../schema/model.js";

export const DEFAULT_SYNC_BATCH_SIZE = 200;

export interface SyncErrorEntry {
  step: string;
  message: string;
  batchIndex?: number;
}

export interface SyncReport {
  nodesSynced: number;
  edgesSynced: number;
  staleRemoved: number;
  errors: SyncErrorEntry[];
  durationMs: number;
  syncedAt: string;
}

export interface SyncOptions {
  batchSize?: number;
  continueOnError?: boolean;
}

export class GraphSyncError extends Error {
  constructor(
    message: string,
    public readonly report: SyncReport,
    options?: ErrorOptions,
  ) {
    super(message, options);
    this.name = "GraphSyncError";
  }
}

export function chunkArray<T>(items: readonly T[], batchSize: number): T[][] {
  const size = Math.max(1, Math.floor(batchSize));
  const chunks: T[][] = [];
  for (let i = 0; i < items.length; i += size) {
    chunks.push(items.slice(i, i + size));
  }
  return chunks;
}

/**
 * Builds `NEXT_IN_CHAIN` edges strictly from adjacent resolved `chain_narrators` ordered by
 * `position`. Never bridges across unresolved or ambiguous mentions or missing positions.
 */
export function deriveNextInChainEdges(
  mentions: ReadonlyArray<{
    id: number;
    chainId: number;
    position: number;
    narratorId: number | null;
    transmissionTerm: string | null;
  }>,
): NextInChainEdge[] {
  const sorted = [...mentions].sort((a, b) =>
    a.chainId !== b.chainId ? a.chainId - b.chainId : a.position - b.position,
  );
  const edges: NextInChainEdge[] = [];

  for (let i = 1; i < sorted.length; i += 1) {
    const prev = sorted[i - 1];
    const curr = sorted[i];
    if (!prev || !curr) continue;
    if (prev.chainId !== curr.chainId) continue;
    if (curr.position !== prev.position + 1) continue;
    if (prev.narratorId === null || curr.narratorId === null) continue;
    if (prev.narratorId === curr.narratorId) continue;

    edges.push({
      id: toGraphEdgeId("NEXT_IN_CHAIN", prev.id),
      sourceId: toGraphNodeId("Narrator", prev.narratorId),
      targetId: toGraphNodeId("Narrator", curr.narratorId),
      chain_id: String(prev.chainId),
      position: prev.position,
      transmission_term: curr.transmissionTerm,
      evidence_reference: `chain:${prev.chainId}#${prev.position}-${curr.position}`,
    });
  }

  return edges;
}

export async function loadProjectionDataset(db: Database): Promise<GraphProjectionDataset> {
  const [
    bookRows,
    chapterRows,
    hadithRows,
    chainRows,
    narratorRows,
    chainNarratorRows,
    transmissionEdgeRows,
  ] = await Promise.all([
    db.select().from(books).orderBy(asc(books.id)),
    db.select().from(chapters).orderBy(asc(chapters.id)),
    db.select().from(hadiths).orderBy(asc(hadiths.id)),
    db.select().from(chains).orderBy(asc(chains.id)),
    db.select().from(narrators).orderBy(asc(narrators.id)),
    db
      .select()
      .from(chainNarrators)
      .orderBy(asc(chainNarrators.chainId), asc(chainNarrators.position)),
    db.select().from(transmissionEdges).orderBy(asc(transmissionEdges.id)),
  ]);

  const bookNodes: BookNodeProps[] = bookRows.map((row) => ({
    id: toGraphNodeId("Book", row.id),
    pg_id: String(row.id),
    name: row.name,
    arabic_name: row.arabicName,
    slug: row.slug,
    source_id: String(row.sourceId),
  }));

  const chapterNodes: ChapterNodeProps[] = chapterRows.map((row) => ({
    id: toGraphNodeId("Chapter", row.id),
    pg_id: String(row.id),
    title: row.title,
    arabic_title: row.arabicTitle,
    chapter_number: row.chapterNumber,
    book_id: String(row.bookId),
  }));

  const hadithNodes: HadithNodeProps[] = hadithRows.map((row) => ({
    id: toGraphNodeId("Hadith", row.id),
    pg_id: String(row.id),
    source_hadith_id: row.sourceHadithId,
    source_id: String(row.sourceId),
    book_id: String(row.bookId),
    chapter_id: row.chapterId !== null ? String(row.chapterId) : null,
    import_status: row.importStatus,
  }));

  const chainNodes: ChainNodeProps[] = chainRows.map((row) => ({
    id: toGraphNodeId("Chain", row.id),
    pg_id: String(row.id),
    hadith_id: String(row.hadithId),
    source_id: String(row.sourceId),
    extraction_method: row.extractionMethod,
    extraction_confidence: row.extractionConfidence,
    verification_status: row.verificationStatus,
  }));

  const narratorNodes: NarratorNodeProps[] = narratorRows.map((row) => ({
    id: toGraphNodeId("Narrator", row.id),
    pg_id: String(row.id),
    canonical_name: row.canonicalName,
    arabic_name: row.arabicName,
    identity_status: row.identityStatus,
    birth_year: row.birthYear,
    death_year: row.deathYear,
  }));

  assertUniqueGraphNodeIds([
    ...bookNodes.map((n) => ({ id: n.id, label: "Book" as const, pg_id: n.pg_id })),
    ...chapterNodes.map((n) => ({ id: n.id, label: "Chapter" as const, pg_id: n.pg_id })),
    ...hadithNodes.map((n) => ({ id: n.id, label: "Hadith" as const, pg_id: n.pg_id })),
    ...chainNodes.map((n) => ({ id: n.id, label: "Chain" as const, pg_id: n.pg_id })),
    ...narratorNodes.map((n) => ({ id: n.id, label: "Narrator" as const, pg_id: n.pg_id })),
  ]);

  const transmittedFrom: TransmittedFromEdge[] = transmissionEdgeRows.map((row) => ({
    id: toGraphEdgeId("TRANSMITTED_FROM", row.id),
    sourceId: toGraphNodeId("Narrator", row.sourceNarratorId),
    targetId: toGraphNodeId("Narrator", row.targetNarratorId),
    pg_id: String(row.id),
    chain_id: String(row.chainId),
    evidence_reference: row.evidenceReference,
    verification_status: row.verificationStatus,
  }));

  const hasNarrator: HasNarratorEdge[] = chainNarratorRows
    .filter((row): row is typeof row & { narratorId: number } => row.narratorId !== null)
    .map((row) => ({
      id: toGraphEdgeId("HAS_NARRATOR", row.id),
      sourceId: toGraphNodeId("Chain", row.chainId),
      targetId: toGraphNodeId("Narrator", row.narratorId),
      pg_id: String(row.id),
      chain_id: String(row.chainId),
      position: row.position,
      original_name: row.originalName ?? row.originalNameArabic ?? "",
      original_name_arabic: row.originalNameArabic,
      resolution_status: row.resolutionStatus,
      transmission_term: row.transmissionTerm,
    }));

  const hasChain: HasChainEdge[] = chainRows.map((row) => ({
    id: toGraphEdgeId("HAS_CHAIN", row.id),
    sourceId: toGraphNodeId("Hadith", row.hadithId),
    targetId: toGraphNodeId("Chain", row.id),
    hadith_id: String(row.hadithId),
    chain_id: String(row.id),
  }));

  const belongsTo: BelongsToEdge[] = [
    ...hadithRows.map((row) => ({
      id: toGraphEdgeId("BELONGS_TO_HADITH_BOOK", row.id),
      sourceId: toGraphNodeId("Hadith", row.id),
      sourceLabel: "Hadith" as const,
      targetId: toGraphNodeId("Book", row.bookId),
      targetLabel: "Book" as const,
      pg_id: `hadith:${row.id}:book:${row.bookId}`,
    })),
    ...hadithRows
      .filter((row): row is typeof row & { chapterId: number } => row.chapterId !== null)
      .map((row) => ({
        id: toGraphEdgeId("BELONGS_TO_HADITH_CHAPTER", row.id),
        sourceId: toGraphNodeId("Hadith", row.id),
        sourceLabel: "Hadith" as const,
        targetId: toGraphNodeId("Chapter", row.chapterId),
        targetLabel: "Chapter" as const,
        pg_id: `hadith:${row.id}:chapter:${row.chapterId}`,
      })),
    ...chapterRows.map((row) => ({
      id: toGraphEdgeId("BELONGS_TO_CHAPTER_BOOK", row.id),
      sourceId: toGraphNodeId("Chapter", row.id),
      sourceLabel: "Chapter" as const,
      targetId: toGraphNodeId("Book", row.bookId),
      targetLabel: "Book" as const,
      pg_id: `chapter:${row.id}:book:${row.bookId}`,
    })),
  ];

  const nextInChain = deriveNextInChainEdges(chainNarratorRows);

  return {
    books: bookNodes,
    chapters: chapterNodes,
    hadiths: hadithNodes,
    chains: chainNodes,
    narrators: narratorNodes,
    transmittedFrom,
    hasNarrator,
    hasChain,
    belongsTo,
    nextInChain,
  };
}

/**
 * Strips `null` and `undefined` fields from row maps and groups rows by their present property
 * keys. HydraDB disallows `null` values in `$rows` parameter maps and requires explicit
 * `SET alias.prop = row.prop` clauses in `UNWIND` upserts.
 */
function groupRowsByPresentKeys(
  rows: readonly Record<string, unknown>[],
  allowedKeys: readonly string[],
  structuralKeys: readonly string[],
): Array<{ propKeys: string[]; rows: Record<string, unknown>[] }> {
  const groups = new Map<string, { propKeys: string[]; rows: Record<string, unknown>[] }>();

  for (const row of rows) {
    const cleanRow: Record<string, unknown> = {};
    for (const key of structuralKeys) {
      if (row[key] !== undefined && row[key] !== null) {
        cleanRow[key] = row[key];
      }
    }

    const presentProps: string[] = [];
    for (const key of allowedKeys) {
      const value = row[key];
      if (value !== undefined && value !== null) {
        cleanRow[key] = value;
        presentProps.push(key);
      }
    }

    const signature = presentProps.join(",");
    let group = groups.get(signature);
    if (!group) {
      group = { propKeys: presentProps, rows: [] };
      groups.set(signature, group);
    }
    group.rows.push(cleanRow);
  }

  return [...groups.values()];
}

const NODE_PROPERTY_KEYS: Record<GraphNodeLabel, readonly string[]> = {
  Book: ["pg_id", "name", "arabic_name", "slug", "source_id"],
  Chapter: ["pg_id", "title", "arabic_title", "chapter_number", "book_id"],
  Hadith: ["pg_id", "source_hadith_id", "source_id", "book_id", "chapter_id", "import_status"],
  Chain: [
    "pg_id",
    "hadith_id",
    "source_id",
    "extraction_method",
    "extraction_confidence",
    "verification_status",
  ],
  Narrator: [
    "pg_id",
    "canonical_name",
    "arabic_name",
    "identity_status",
    "birth_year",
    "death_year",
  ],
};

async function executeBatched<T>(
  items: readonly T[],
  batchSize: number,
  step: string,
  errors: SyncErrorEntry[],
  continueOnError: boolean,
  runner: (batch: T[], batchIndex: number) => Promise<void>,
): Promise<number> {
  let processed = 0;
  const batches = chunkArray(items, batchSize);
  for (let i = 0; i < batches.length; i += 1) {
    const batch = batches[i];
    if (!batch || batch.length === 0) continue;
    try {
      await runner(batch, i);
      processed += batch.length;
    } catch (error) {
      errors.push({
        step,
        batchIndex: i,
        message: error instanceof Error ? error.message : String(error),
      });
      if (!continueOnError) throw error;
    }
  }
  return processed;
}

/**
 * Upserts a batch of nodes using HydraDB's supported `UNWIND ... MERGE (n {id: row.id}) SET n:Label, ...`
 * form (HydraDB rejects `ON CREATE` / `ON MATCH` and requires labels to be applied in `SET`).
 */
export async function upsertNodeBatch(
  client: HydraDbExecutor,
  label: GraphNodeLabel,
  rows: readonly Record<string, unknown>[],
): Promise<void> {
  if (rows.length === 0) return;

  const groups = groupRowsByPresentKeys(rows, NODE_PROPERTY_KEYS[label], ["id"]);
  for (const group of groups) {
    const setParts = [`n:${label}`, ...group.propKeys.map((key) => `n.${key} = row.${key}`)];
    await client.query(`UNWIND $rows AS row MERGE (n {id: row.id}) SET ${setParts.join(", ")}`, {
      rows: group.rows,
    });
  }
}

async function upsertEdgeBatch(
  client: HydraDbExecutor,
  sourceLabel: GraphNodeLabel,
  targetLabel: GraphNodeLabel,
  relType: GraphRelationshipType,
  propKeys: readonly string[],
  rows: readonly Record<string, unknown>[],
): Promise<void> {
  if (rows.length === 0) return;

  const groups = groupRowsByPresentKeys(rows, propKeys, ["id", "sourceId", "targetId"]);
  for (const group of groups) {
    const setClause = group.propKeys.map((key) => `r.${key} = row.${key}`).join(", ");
    await client.query(
      `UNWIND $rows AS row
       MATCH (s:${sourceLabel} {id: row.sourceId}), (t:${targetLabel} {id: row.targetId})
       MERGE (s)-[r:${relType} {id: row.id}]->(t)
       SET ${setClause}`,
      { rows: group.rows },
    );
  }
}

export async function upsertTransmittedFromBatch(
  client: HydraDbExecutor,
  rows: readonly TransmittedFromEdge[],
): Promise<void> {
  await upsertEdgeBatch(
    client,
    "Narrator",
    "Narrator",
    "TRANSMITTED_FROM",
    ["pg_id", "chain_id", "evidence_reference", "verification_status"],
    rows as unknown as Record<string, unknown>[],
  );
}

export async function upsertHasNarratorBatch(
  client: HydraDbExecutor,
  rows: readonly HasNarratorEdge[],
): Promise<void> {
  await upsertEdgeBatch(
    client,
    "Chain",
    "Narrator",
    "HAS_NARRATOR",
    [
      "pg_id",
      "chain_id",
      "position",
      "original_name",
      "original_name_arabic",
      "resolution_status",
      "transmission_term",
    ],
    rows as unknown as Record<string, unknown>[],
  );
}

export async function upsertHasChainBatch(
  client: HydraDbExecutor,
  rows: readonly HasChainEdge[],
): Promise<void> {
  await upsertEdgeBatch(
    client,
    "Hadith",
    "Chain",
    "HAS_CHAIN",
    ["hadith_id", "chain_id"],
    rows as unknown as Record<string, unknown>[],
  );
}

export async function upsertBelongsToBatch(
  client: HydraDbExecutor,
  rows: readonly BelongsToEdge[],
): Promise<void> {
  if (rows.length === 0) return;

  const groups: Array<{
    sourceLabel: "Hadith" | "Chapter";
    targetLabel: "Book" | "Chapter";
    items: BelongsToEdge[];
  }> = [
    { sourceLabel: "Hadith", targetLabel: "Book", items: [] },
    { sourceLabel: "Hadith", targetLabel: "Chapter", items: [] },
    { sourceLabel: "Chapter", targetLabel: "Book", items: [] },
  ];

  for (const row of rows) {
    const group = groups.find(
      (g) => g.sourceLabel === row.sourceLabel && g.targetLabel === row.targetLabel,
    );
    if (group) group.items.push(row);
  }

  for (const group of groups) {
    if (group.items.length === 0) continue;
    await upsertEdgeBatch(
      client,
      group.sourceLabel,
      group.targetLabel,
      "BELONGS_TO",
      ["pg_id"],
      group.items as unknown as Record<string, unknown>[],
    );
  }
}

export async function upsertNextInChainBatch(
  client: HydraDbExecutor,
  rows: readonly NextInChainEdge[],
): Promise<void> {
  await upsertEdgeBatch(
    client,
    "Narrator",
    "Narrator",
    "NEXT_IN_CHAIN",
    ["chain_id", "position", "transmission_term", "evidence_reference"],
    rows as unknown as Record<string, unknown>[],
  );
}

export async function fetchExistingNodeIds(
  client: HydraDbExecutor,
  label: GraphNodeLabel,
): Promise<number[]> {
  const result = await client.query(`MATCH (n:${label}) RETURN n.id AS id`);
  const ids: number[] = [];
  for (const row of result.rows) {
    const id = row.id;
    if (typeof id === "number" && Number.isSafeInteger(id)) {
      ids.push(id);
    }
  }
  return ids;
}

export async function deleteNodesByIds(
  client: HydraDbExecutor,
  ids: readonly number[],
  batchSize = DEFAULT_SYNC_BATCH_SIZE,
): Promise<number> {
  let removed = 0;
  for (const batch of chunkArray(ids, batchSize)) {
    if (batch.length === 0) continue;
    await client.query("UNWIND $rows AS row MATCH (n {id: row.id}) DETACH DELETE n", {
      rows: batch.map((id) => ({ id })),
    });
    removed += batch.length;
  }
  return removed;
}

async function removeStaleEdgesByType(
  client: HydraDbExecutor,
  relType: GraphRelationshipType,
  desiredIds: ReadonlySet<number>,
  batchSize: number,
): Promise<number> {
  const existing = await client.query(`MATCH ()-[r:${relType}]->() RETURN r.id AS id`);
  const staleIds: number[] = [];
  for (const row of existing.rows) {
    const id = row.id;
    if (typeof id === "number" && Number.isSafeInteger(id) && !desiredIds.has(id)) {
      staleIds.push(id);
    }
  }
  let removed = 0;
  for (const batch of chunkArray(staleIds, batchSize)) {
    await client.query(`UNWIND $rows AS row MATCH ()-[r:${relType} {id: row.id}]->() DELETE r`, {
      rows: batch.map((id) => ({ id })),
    });
    removed += batch.length;
  }
  return removed;
}

async function removeStaleEdgesForFullSync(
  client: HydraDbExecutor,
  dataset: GraphProjectionDataset,
  batchSize: number,
): Promise<number> {
  let staleRemoved = 0;
  staleRemoved += await removeStaleEdgesByType(
    client,
    "TRANSMITTED_FROM",
    new Set(dataset.transmittedFrom.map((e) => e.id)),
    batchSize,
  );
  staleRemoved += await removeStaleEdgesByType(
    client,
    "HAS_NARRATOR",
    new Set(dataset.hasNarrator.map((e) => e.id)),
    batchSize,
  );
  staleRemoved += await removeStaleEdgesByType(
    client,
    "NEXT_IN_CHAIN",
    new Set(dataset.nextInChain.map((e) => e.id)),
    batchSize,
  );
  staleRemoved += await removeStaleEdgesByType(
    client,
    "HAS_CHAIN",
    new Set(dataset.hasChain.map((e) => e.id)),
    batchSize,
  );
  staleRemoved += await removeStaleEdgesByType(
    client,
    "BELONGS_TO",
    new Set(dataset.belongsTo.map((e) => e.id)),
    batchSize,
  );
  return staleRemoved;
}

export async function projectDataset(
  client: HydraDbExecutor,
  dataset: GraphProjectionDataset,
  options: SyncOptions & { pruneStale?: boolean } = {},
): Promise<SyncReport> {
  const startedAt = Date.now();
  const batchSize = options.batchSize ?? DEFAULT_SYNC_BATCH_SIZE;
  const continueOnError = options.continueOnError ?? false;
  const pruneStale = options.pruneStale ?? true;
  const errors: SyncErrorEntry[] = [];
  let nodesSynced = 0;
  let edgesSynced = 0;
  let staleRemoved = 0;

  const finish = (): SyncReport => ({
    nodesSynced,
    edgesSynced,
    staleRemoved,
    errors,
    durationMs: Date.now() - startedAt,
    syncedAt: new Date().toISOString(),
  });

  try {
    const nodeEntries: Array<{ label: GraphNodeLabel; rows: Record<string, unknown>[] }> = [
      { label: "Book", rows: dataset.books as unknown as Record<string, unknown>[] },
      { label: "Chapter", rows: dataset.chapters as unknown as Record<string, unknown>[] },
      { label: "Hadith", rows: dataset.hadiths as unknown as Record<string, unknown>[] },
      { label: "Chain", rows: dataset.chains as unknown as Record<string, unknown>[] },
      { label: "Narrator", rows: dataset.narrators as unknown as Record<string, unknown>[] },
    ];

    for (const entry of nodeEntries) {
      nodesSynced += await executeBatched(
        entry.rows,
        batchSize,
        `upsert:${entry.label}`,
        errors,
        continueOnError,
        (batch) => upsertNodeBatch(client, entry.label, batch),
      );
    }

    edgesSynced += await executeBatched(
      dataset.belongsTo,
      batchSize,
      "upsert:BELONGS_TO",
      errors,
      continueOnError,
      (batch) => upsertBelongsToBatch(client, batch),
    );
    edgesSynced += await executeBatched(
      dataset.hasChain,
      batchSize,
      "upsert:HAS_CHAIN",
      errors,
      continueOnError,
      (batch) => upsertHasChainBatch(client, batch),
    );
    edgesSynced += await executeBatched(
      dataset.hasNarrator,
      batchSize,
      "upsert:HAS_NARRATOR",
      errors,
      continueOnError,
      (batch) => upsertHasNarratorBatch(client, batch),
    );
    edgesSynced += await executeBatched(
      dataset.transmittedFrom,
      batchSize,
      "upsert:TRANSMITTED_FROM",
      errors,
      continueOnError,
      (batch) => upsertTransmittedFromBatch(client, batch),
    );
    edgesSynced += await executeBatched(
      dataset.nextInChain,
      batchSize,
      "upsert:NEXT_IN_CHAIN",
      errors,
      continueOnError,
      (batch) => upsertNextInChainBatch(client, batch),
    );

    if (pruneStale) {
      const desiredIdsByLabel: Record<GraphNodeLabel, Set<number>> = {
        Book: new Set(dataset.books.map((n) => n.id)),
        Chapter: new Set(dataset.chapters.map((n) => n.id)),
        Hadith: new Set(dataset.hadiths.map((n) => n.id)),
        Chain: new Set(dataset.chains.map((n) => n.id)),
        Narrator: new Set(dataset.narrators.map((n) => n.id)),
      };

      const staleNodeIds: number[] = [];
      for (const label of GRAPH_NODE_LABELS) {
        const existingIds = await fetchExistingNodeIds(client, label);
        const desired = desiredIdsByLabel[label];
        for (const id of existingIds) {
          if (!desired.has(id)) {
            staleNodeIds.push(id);
          }
        }
      }
      if (staleNodeIds.length > 0) {
        staleRemoved += await deleteNodesByIds(client, staleNodeIds, batchSize);
      }

      staleRemoved += await removeStaleEdgesForFullSync(client, dataset, batchSize);
    }

    return finish();
  } catch (error) {
    const report = finish();
    if (report.errors.length === 0) {
      report.errors.push({
        step: "sync",
        message: error instanceof Error ? error.message : String(error),
      });
    }
    throw new GraphSyncError(
      `Graph projection sync failed with ${report.errors.length} error(s): ${report.errors[0]?.message ?? "unknown error"}`,
      report,
      { cause: error },
    );
  }
}

/**
 * Idempotently synchronizes the full PostgreSQL dataset into HydraDB and removes stale projections.
 */
export async function syncGraph(
  db: Database,
  client: HydraDbExecutor,
  options: SyncOptions = {},
): Promise<SyncReport> {
  const dataset = await loadProjectionDataset(db);
  return projectDataset(client, dataset, { ...options, pruneStale: true });
}

/**
 * Targeted re-synchronization after manual narrator identity merges or edits.
 *
 * Updates the affected `Narrator` nodes (or deletes them if absent in PostgreSQL), strips all
 * stale `TRANSMITTED_FROM`, `NEXT_IN_CHAIN`, and `HAS_NARRATOR` edges touching those narrators,
 * and replays their current PostgreSQL relationships cleanly.
 */
export async function syncAffectedNarrators(
  db: Database,
  client: HydraDbExecutor,
  narratorIds: ReadonlyArray<number | string>,
  options: SyncOptions = {},
): Promise<SyncReport> {
  const startedAt = Date.now();
  const batchSize = options.batchSize ?? DEFAULT_SYNC_BATCH_SIZE;
  const continueOnError = options.continueOnError ?? false;
  const errors: SyncErrorEntry[] = [];
  let nodesSynced = 0;
  let edgesSynced = 0;
  let staleRemoved = 0;

  const finish = (): SyncReport => ({
    nodesSynced,
    edgesSynced,
    staleRemoved,
    errors,
    durationMs: Date.now() - startedAt,
    syncedAt: new Date().toISOString(),
  });

  const uniquePgIds = [...new Set(narratorIds.map((id) => parsePositivePgId(id)))];
  if (uniquePgIds.length === 0) {
    return finish();
  }

  try {
    const affectedGraphIds = uniquePgIds.map((id) => toGraphNodeId("Narrator", id));

    const [narratorRows, mentionRows, edgeRows] = await Promise.all([
      db.select().from(narrators).where(inArray(narrators.id, uniquePgIds)),
      db.select().from(chainNarrators).where(inArray(chainNarrators.narratorId, uniquePgIds)),
      db
        .select()
        .from(transmissionEdges)
        .where(
          or(
            inArray(transmissionEdges.sourceNarratorId, uniquePgIds),
            inArray(transmissionEdges.targetNarratorId, uniquePgIds),
          ),
        ),
    ]);

    const affectedChainIds = [
      ...new Set([...mentionRows.map((m) => m.chainId), ...edgeRows.map((e) => e.chainId)]),
    ];

    const allChainMentions =
      affectedChainIds.length > 0
        ? await db
            .select()
            .from(chainNarrators)
            .where(inArray(chainNarrators.chainId, affectedChainIds))
            .orderBy(asc(chainNarrators.chainId), asc(chainNarrators.position))
        : [];

    const allRelevantNarratorPgIds = new Set<number>(uniquePgIds);
    for (const edge of edgeRows) {
      allRelevantNarratorPgIds.add(edge.sourceNarratorId);
      allRelevantNarratorPgIds.add(edge.targetNarratorId);
    }
    for (const mention of allChainMentions) {
      if (mention.narratorId !== null) allRelevantNarratorPgIds.add(mention.narratorId);
    }

    const neighborPgIds = [...allRelevantNarratorPgIds].filter((id) => !uniquePgIds.includes(id));
    const [neighborRows, affectedChainRows] = await Promise.all([
      neighborPgIds.length > 0
        ? db.select().from(narrators).where(inArray(narrators.id, neighborPgIds))
        : Promise.resolve([]),
      affectedChainIds.length > 0
        ? db.select().from(chains).where(inArray(chains.id, affectedChainIds))
        : Promise.resolve([]),
    ]);

    // 1. Delete stale narrator nodes that no longer exist in PostgreSQL.
    const existingPgIdSet = new Set(narratorRows.map((row) => row.id));
    const deletedGraphIds = uniquePgIds
      .filter((id) => !existingPgIdSet.has(id))
      .map((id) => toGraphNodeId("Narrator", id));
    if (deletedGraphIds.length > 0) {
      staleRemoved += await deleteNodesByIds(client, deletedGraphIds, batchSize);
    }

    // 2. Remove all existing narrator-touching edges for the affected narrators so stale links
    //    from pre-merge narrators are guaranteed gone before replaying current edges.
    const survivingGraphIds = affectedGraphIds.filter((id) => !deletedGraphIds.includes(id));
    const cleanupQueries = [
      "MATCH (n:Narrator {id: $id})-[r:TRANSMITTED_FROM]->(:Narrator) DELETE r",
      "MATCH (:Narrator)-[r:TRANSMITTED_FROM]->(n:Narrator {id: $id}) DELETE r",
      "MATCH (n:Narrator {id: $id})-[r:NEXT_IN_CHAIN]->(:Narrator) DELETE r",
      "MATCH (:Narrator)-[r:NEXT_IN_CHAIN]->(n:Narrator {id: $id}) DELETE r",
      "MATCH (:Chain)-[r:HAS_NARRATOR]->(n:Narrator {id: $id}) DELETE r",
    ];
    for (const id of survivingGraphIds) {
      for (const query of cleanupQueries) {
        await client.query(query, { id });
      }
      staleRemoved += 1;
    }

    // 3. Upsert affected narrators, neighbor narrators referenced by current edges, and chains.
    const allNarratorNodes: NarratorNodeProps[] = [...narratorRows, ...neighborRows].map((row) => ({
      id: toGraphNodeId("Narrator", row.id),
      pg_id: String(row.id),
      canonical_name: row.canonicalName,
      arabic_name: row.arabicName,
      identity_status: row.identityStatus,
      birth_year: row.birthYear,
      death_year: row.deathYear,
    }));
    const chainNodes: ChainNodeProps[] = affectedChainRows.map((row) => ({
      id: toGraphNodeId("Chain", row.id),
      pg_id: String(row.id),
      hadith_id: String(row.hadithId),
      source_id: String(row.sourceId),
      extraction_method: row.extractionMethod,
      extraction_confidence: row.extractionConfidence,
      verification_status: row.verificationStatus,
    }));

    nodesSynced += await executeBatched(
      allNarratorNodes as unknown as Record<string, unknown>[],
      batchSize,
      "upsert:Narrator",
      errors,
      continueOnError,
      (batch) => upsertNodeBatch(client, "Narrator", batch),
    );
    nodesSynced += await executeBatched(
      chainNodes as unknown as Record<string, unknown>[],
      batchSize,
      "upsert:Chain",
      errors,
      continueOnError,
      (batch) => upsertNodeBatch(client, "Chain", batch),
    );

    // 4. Re-project current HAS_NARRATOR, TRANSMITTED_FROM, and NEXT_IN_CHAIN edges.
    const hasNarratorEdges: HasNarratorEdge[] = mentionRows
      .filter((row): row is typeof row & { narratorId: number } => row.narratorId !== null)
      .map((row) => ({
        id: toGraphEdgeId("HAS_NARRATOR", row.id),
        sourceId: toGraphNodeId("Chain", row.chainId),
        targetId: toGraphNodeId("Narrator", row.narratorId),
        pg_id: String(row.id),
        chain_id: String(row.chainId),
        position: row.position,
        original_name: row.originalName ?? row.originalNameArabic ?? "",
        original_name_arabic: row.originalNameArabic,
        resolution_status: row.resolutionStatus,
        transmission_term: row.transmissionTerm,
      }));

    const transmittedFromEdges: TransmittedFromEdge[] = edgeRows.map((row) => ({
      id: toGraphEdgeId("TRANSMITTED_FROM", row.id),
      sourceId: toGraphNodeId("Narrator", row.sourceNarratorId),
      targetId: toGraphNodeId("Narrator", row.targetNarratorId),
      pg_id: String(row.id),
      chain_id: String(row.chainId),
      evidence_reference: row.evidenceReference,
      verification_status: row.verificationStatus,
    }));

    const affectedGraphIdSet = new Set(affectedGraphIds);
    const nextInChainEdges = deriveNextInChainEdges(allChainMentions).filter(
      (edge) => affectedGraphIdSet.has(edge.sourceId) || affectedGraphIdSet.has(edge.targetId),
    );

    edgesSynced += await executeBatched(
      hasNarratorEdges,
      batchSize,
      "upsert:HAS_NARRATOR",
      errors,
      continueOnError,
      (batch) => upsertHasNarratorBatch(client, batch),
    );
    edgesSynced += await executeBatched(
      transmittedFromEdges,
      batchSize,
      "upsert:TRANSMITTED_FROM",
      errors,
      continueOnError,
      (batch) => upsertTransmittedFromBatch(client, batch),
    );
    edgesSynced += await executeBatched(
      nextInChainEdges,
      batchSize,
      "upsert:NEXT_IN_CHAIN",
      errors,
      continueOnError,
      (batch) => upsertNextInChainBatch(client, batch),
    );

    return finish();
  } catch (error) {
    const report = finish();
    if (report.errors.length === 0) {
      report.errors.push({
        step: "syncAffectedNarrators",
        message: error instanceof Error ? error.message : String(error),
      });
    }
    throw new GraphSyncError(
      `Targeted narrator sync failed: ${report.errors[0]?.message ?? "unknown error"}`,
      report,
      { cause: error },
    );
  }
}
