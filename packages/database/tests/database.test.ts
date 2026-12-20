import { describe, expect, it } from "vitest";
import { DATABASE_SCHEMA_VERSION } from "../src/index.js";

describe("@riwayah/database", () => {
  it("exports schema version metadata", () => {
    expect(DATABASE_SCHEMA_VERSION).toBe("0.1.0-scaffold");
  });
});
