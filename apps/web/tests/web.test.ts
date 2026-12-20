import { VerificationStatusSchema } from "@riwayah/contracts";
import { getTextDirection } from "@riwayah/ui";
import { describe, expect, it } from "vitest";

describe("@riwayah/web workspace integration", () => {
  it("resolves shared ui and contracts packages", () => {
    expect(getTextDirection("ar")).toBe("rtl");
    expect(VerificationStatusSchema.parse("unresolved")).toBe("unresolved");
  });
});
