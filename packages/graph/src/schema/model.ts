import type {
  IdentityStatus,
  ImportStatus,
  ResolutionStatus,
  VerificationStatus,
} from "@riwayah/database";

export const GRAPH_NODE_LABELS = ["Narrator", "Hadith", "Chain", "Book", "Chapter"] as const;
export type GraphNodeLabel = (typeof GRAPH_NODE_LABELS)[number];

export const GRAPH_RELATIONSHIP_TYPES = [
  "TRANSMITTED_FROM",
  "HAS_NARRATOR",
  "HAS_CHAIN",
  "BELONGS_TO",
  "NEXT_IN_CHAIN",
] as const;
export type GraphRelationshipType = (typeof GRAPH_RELATIONSHIP_TYPES)[number];

/**
 * Direction convention for all directed HydraDB relationships.
 *
 * HydraDB rejects undirected patterns and requires a single relationship type per pattern.
 * In `TRANSMITTED_FROM`, a student points to the teacher/source from whom they transmitted
 * (matching `chain_narrators.position` i -> i + 1 in PostgreSQL).
 */
export const TRANSMISSION_DIRECTION_CONVENTION = {
  relationshipType: "TRANSMITTED_FROM",
  sourceRole: "student",
  targetRole: "teacher",
  description:
    "Student narrator (chain position i) points to teacher/source narrator (chain position i + 1).",
} as const;

export const GRAPH_RELATIONSHIP_DIRECTIONS = {
  TRANSMITTED_FROM: "Narrator (student) -> Narrator (teacher)",
  HAS_NARRATOR: "Chain -> Narrator",
  HAS_CHAIN: "Hadith -> Chain",
  BELONGS_TO: "Hadith -> Book | Hadith -> Chapter | Chapter -> Book",
  NEXT_IN_CHAIN: "Narrator (position i) -> Narrator (position i + 1)",
} as const satisfies Record<GraphRelationshipType, string>;

/**
 * Namespaced deterministic signed 64-bit integer ID mapping (`pg_id` <-> HydraDB `id`).
 *
 * PostgreSQL tables each have independent `bigint` identity sequences starting at 1, whereas
 * HydraDB node `id` values are global across all labels. Partitioning each label into a disjoint
 * `10^12` stride guarantees:
 *   1. Deterministic, collision-free, invertible `(label, pgId) <-> graphNodeId` mapping.
 *   2. Up to 999,999,999,999 rows per entity table.
 *   3. Every generated ID is `<= 5,999,999,999,999`, safely inside both JavaScript's
 *      `Number.MAX_SAFE_INTEGER` (9,007,199,254,740,991) and signed 64-bit integer max
 *      (9,223,372,036,854,775,807), so Bolt `int64` and HTTP JSON payloads never lose precision.
 */
export const GRAPH_ID_STRIDE = 1_000_000_000_000;
export const MAX_SIGNED_INT64 = 9_223_372_036_854_775_807n;

export const GRAPH_LABEL_ID_NAMESPACE = {
  Narrator: 1,
  Hadith: 2,
  Chain: 3,
  Book: 4,
  Chapter: 5,
} as const satisfies Record<GraphNodeLabel, number>;

/**
 * Disjoint deterministic signed 64-bit integer namespaces for HydraDB relationship `id` keys.
 *
 * HydraDB `UNWIND` relationship `MERGE` requires an explicit integer `id` property on the edge.
 * Assigning each relationship kind its own `10^12` stride ensures zero collisions across edges
 * (including multiple `TRANSMITTED_FROM` or `NEXT_IN_CHAIN` edges between the same narrator pair
 * across different chains) while staying well inside JavaScript's `Number.MAX_SAFE_INTEGER`.
 */
export const GRAPH_EDGE_ID_NAMESPACE = {
  TRANSMITTED_FROM: 11,
  HAS_NARRATOR: 12,
  HAS_CHAIN: 13,
  BELONGS_TO_HADITH_BOOK: 14,
  BELONGS_TO_HADITH_CHAPTER: 15,
  BELONGS_TO_CHAPTER_BOOK: 16,
  NEXT_IN_CHAIN: 17,
} as const;

export type GraphEdgeIdKind = keyof typeof GRAPH_EDGE_ID_NAMESPACE;

export function toGraphEdgeId(kind: GraphEdgeIdKind, pgId: number | string): number {
  const parsed = parsePositivePgId(pgId);
  const namespace = GRAPH_EDGE_ID_NAMESPACE[kind];
  const edgeId = namespace * GRAPH_ID_STRIDE + parsed;
  if (!Number.isSafeInteger(edgeId) || BigInt(edgeId) > MAX_SIGNED_INT64) {
    throw new GraphIdMappingError(
      `Derived graph edge id ${edgeId} for ${kind}(${parsed}) exceeds safe signed 64-bit bounds.`,
    );
  }
  return edgeId;
}

const NAMESPACE_TO_LABEL: ReadonlyMap<number, GraphNodeLabel> = new Map(
  (Object.entries(GRAPH_LABEL_ID_NAMESPACE) as [GraphNodeLabel, number][]).map(([label, ns]) => [
    ns,
    label,
  ]),
);

export class GraphIdMappingError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "GraphIdMappingError";
  }
}

export class GraphIdCollisionError extends Error {
  constructor(
    public readonly graphId: number,
    public readonly existing: { label: GraphNodeLabel; pg_id: string },
    public readonly incoming: { label: GraphNodeLabel; pg_id: string },
  ) {
    super(
      `Graph node id collision on ${graphId}: ${existing.label}(${existing.pg_id}) vs ${incoming.label}(${incoming.pg_id})`,
    );
    this.name = "GraphIdCollisionError";
  }
}

export function parsePositivePgId(pgId: number | string): number {
  let numericId: number;
  if (typeof pgId === "number") {
    numericId = pgId;
  } else if (typeof pgId === "string" && /^[1-9][0-9]*$/.test(pgId.trim())) {
    numericId = Number(pgId.trim());
  } else {
    throw new GraphIdMappingError(
      `Invalid PostgreSQL id "${String(pgId)}": expected a positive integer.`,
    );
  }

  if (!Number.isSafeInteger(numericId) || numericId < 1 || numericId >= GRAPH_ID_STRIDE) {
    throw new GraphIdMappingError(
      `PostgreSQL id ${String(pgId)} is out of supported range [1, ${GRAPH_ID_STRIDE - 1}].`,
    );
  }
  return numericId;
}

export function toGraphNodeId(label: GraphNodeLabel, pgId: number | string): number {
  const parsed = parsePositivePgId(pgId);
  const namespace = GRAPH_LABEL_ID_NAMESPACE[label];
  const graphId = namespace * GRAPH_ID_STRIDE + parsed;
  if (!Number.isSafeInteger(graphId) || BigInt(graphId) > MAX_SIGNED_INT64) {
    throw new GraphIdMappingError(
      `Derived graph id ${graphId} for ${label}(${parsed}) exceeds safe signed 64-bit bounds.`,
    );
  }
  return graphId;
}

export function fromGraphNodeId(graphId: number): { label: GraphNodeLabel; pgId: number } {
  if (!Number.isSafeInteger(graphId) || graphId < GRAPH_ID_STRIDE) {
    throw new GraphIdMappingError(`Graph node id ${graphId} is outside owned namespaces.`);
  }
  const namespace = Math.floor(graphId / GRAPH_ID_STRIDE);
  const pgId = graphId - namespace * GRAPH_ID_STRIDE;
  const label = NAMESPACE_TO_LABEL.get(namespace);
  if (!label || pgId < 1 || pgId >= GRAPH_ID_STRIDE) {
    throw new GraphIdMappingError(`Graph node id ${graphId} does not map to a known node label.`);
  }
  return { label, pgId };
}

export function getOwnedIdRange(label?: GraphNodeLabel): { min: number; max: number } {
  if (label) {
    const namespace = GRAPH_LABEL_ID_NAMESPACE[label];
    return {
      min: namespace * GRAPH_ID_STRIDE + 1,
      max: (namespace + 1) * GRAPH_ID_STRIDE - 1,
    };
  }
  const namespaces = Object.values(GRAPH_LABEL_ID_NAMESPACE);
  const minNamespace = Math.min(...namespaces);
  const maxNamespace = Math.max(...namespaces);
  return {
    min: minNamespace * GRAPH_ID_STRIDE + 1,
    max: (maxNamespace + 1) * GRAPH_ID_STRIDE - 1,
  };
}

export function assertUniqueGraphNodeIds(
  nodes: ReadonlyArray<{ id: number; label: GraphNodeLabel; pg_id: string }>,
): void {
  const seen = new Map<number, { label: GraphNodeLabel; pg_id: string }>();
  for (const node of nodes) {
    const existing = seen.get(node.id);
    if (existing) {
      throw new GraphIdCollisionError(node.id, existing, {
        label: node.label,
        pg_id: node.pg_id,
      });
    }
    seen.set(node.id, { label: node.label, pg_id: node.pg_id });
  }
}

export interface GraphNodeBase {
  id: number;
  pg_id: string;
}

export interface NarratorNodeProps extends GraphNodeBase {
  canonical_name: string;
  arabic_name: string | null;
  identity_status: IdentityStatus;
  birth_year: number | null;
  death_year: number | null;
}

export interface HadithNodeProps extends GraphNodeBase {
  source_hadith_id: string;
  source_id: string;
  book_id: string;
  chapter_id: string | null;
  import_status: ImportStatus;
}

export interface ChainNodeProps extends GraphNodeBase {
  hadith_id: string;
  source_id: string;
  extraction_method: string;
  extraction_confidence: number | null;
  verification_status: VerificationStatus;
}

export interface BookNodeProps extends GraphNodeBase {
  name: string;
  arabic_name: string | null;
  slug: string;
  source_id: string;
}

export interface ChapterNodeProps extends GraphNodeBase {
  title: string | null;
  arabic_title: string | null;
  chapter_number: string | null;
  book_id: string;
}

export interface TransmittedFromEdge {
  id: number;
  sourceId: number;
  targetId: number;
  pg_id: string;
  chain_id: string;
  evidence_reference: string;
  verification_status: VerificationStatus;
}

export interface HasNarratorEdge {
  id: number;
  sourceId: number;
  targetId: number;
  pg_id: string;
  chain_id: string;
  position: number;
  original_name: string;
  original_name_arabic: string | null;
  resolution_status: ResolutionStatus;
  transmission_term: string | null;
}

export interface HasChainEdge {
  id: number;
  sourceId: number;
  targetId: number;
  hadith_id: string;
  chain_id: string;
}

export interface BelongsToEdge {
  id: number;
  sourceId: number;
  sourceLabel: "Hadith" | "Chapter";
  targetId: number;
  targetLabel: "Book" | "Chapter";
  pg_id: string;
}

export interface NextInChainEdge {
  id: number;
  sourceId: number;
  targetId: number;
  chain_id: string;
  position: number;
  transmission_term: string | null;
  evidence_reference: string;
}

export interface GraphProjectionDataset {
  books: BookNodeProps[];
  chapters: ChapterNodeProps[];
  hadiths: HadithNodeProps[];
  chains: ChainNodeProps[];
  narrators: NarratorNodeProps[];
  transmittedFrom: TransmittedFromEdge[];
  hasNarrator: HasNarratorEdge[];
  hasChain: HasChainEdge[];
  belongsTo: BelongsToEdge[];
  nextInChain: NextInChainEdge[];
}
