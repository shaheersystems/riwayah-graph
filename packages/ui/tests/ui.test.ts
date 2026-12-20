import { describe, expect, it } from "vitest";
import { cn, getTextDirection } from "../src/index.js";

describe("@riwayah/ui", () => {
  it("joins truthy class names", () => {
    expect(cn("base", false, undefined, null, "active")).toBe("base active");
  });

  it("maps Arabic to RTL and English to LTR", () => {
    expect(getTextDirection("ar")).toBe("rtl");
    expect(getTextDirection("en")).toBe("ltr");
  });
});
