import { HealthResponseSchema } from "@riwayah/contracts";
import { afterAll, describe, expect, it } from "vitest";
import { buildServer } from "../src/server.js";

describe("@riwayah/api", () => {
  const app = buildServer();

  afterAll(async () => {
    await app.close();
  });

  it("responds with a valid health payload on GET /health", async () => {
    const response = await app.inject({ method: "GET", url: "/health" });
    expect(response.statusCode).toBe(200);

    const parsed = HealthResponseSchema.parse(response.json());
    expect(parsed.status).toBe("ok");
    expect(parsed.service).toBe("riwayah-api");
  });
});
