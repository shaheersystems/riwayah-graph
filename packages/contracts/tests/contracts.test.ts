import { describe, expect, it } from "vitest";
import {
  ApiErrorSchema,
  HealthResponseSchema,
  PaginationQuerySchema,
  ResolutionStatusSchema,
  VerificationStatusSchema,
} from "../src/index.js";

describe("@riwayah/contracts", () => {
  it("validates domain status enums", () => {
    expect(VerificationStatusSchema.parse("unverified")).toBe("unverified");
    expect(VerificationStatusSchema.safeParse("invalid").success).toBe(false);

    expect(ResolutionStatusSchema.parse("ambiguous")).toBe("ambiguous");
    expect(ResolutionStatusSchema.safeParse("merged").success).toBe(false);
  });

  it("applies pagination defaults and enforces bounds", () => {
    expect(PaginationQuerySchema.parse({})).toEqual({ page: 1, pageSize: 20 });
    expect(PaginationQuerySchema.safeParse({ page: 0 }).success).toBe(false);
    expect(PaginationQuerySchema.safeParse({ pageSize: 101 }).success).toBe(false);
  });

  it("validates health and error response envelopes", () => {
    const health = HealthResponseSchema.parse({
      status: "ok",
      service: "riwayah-api",
      timestamp: new Date().toISOString(),
    });
    expect(health.status).toBe("ok");

    const err = ApiErrorSchema.parse({
      error: { code: "NOT_FOUND", message: "Hadith not found" },
    });
    expect(err.error.code).toBe("NOT_FOUND");
  });
});
