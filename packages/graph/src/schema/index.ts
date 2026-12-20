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
