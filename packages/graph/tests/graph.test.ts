import { describe, expect, it } from "vitest";
import { GRAPH_NODE_LABELS, GRAPH_RELATIONSHIP_TYPES } from "../src/index.js";

describe("@riwayah/graph", () => {
  it("exports canonical HydraDB node labels", () => {
    expect(GRAPH_NODE_LABELS).toEqual(["Narrator", "Hadith", "Chain", "Book", "Chapter"]);
  });

  it("exports canonical directed relationship types", () => {
    expect(GRAPH_RELATIONSHIP_TYPES).toEqual([
      "TRANSMITTED_FROM",
      "HAS_NARRATOR",
      "HAS_CHAIN",
      "BELONGS_TO",
      "NEXT_IN_CHAIN",
    ]);
  });
});
