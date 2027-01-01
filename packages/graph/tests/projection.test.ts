import { randomUUID } from "node:crypto";
import {
  chainNarrators,
  createDatabase,
  narrators,
  resolveDatabaseUrl,
  runMigrations,
  seedFixtures,
  transmissionEdges,
} from "@riwayah/database";
import { eq, sql } from "drizzle-orm";
import neo4j from "neo4j-driver";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import {
  type CypherParams,
  GRAPH_EDGE_ID_NAMESPACE,
  GRAPH_ID_STRIDE,
  GRAPH_NODE_LABELS,
  GRAPH_RELATIONSHIP_DIRECTIONS,
  GRAPH_RELATIONSHIP_TYPES,
  type GraphEdgeIdKind,
  GraphIdCollisionError,
  GraphIdMappingError,
  type GraphNodeLabel,
  type GraphProjectionDataset,
  GraphSyncError,
  HydraDbClient,
  HydraDbConfigError,
  type HydraDbExecutor,
  type HydraDbHealthStatus,
  HydraDbQueryError,
  MAX_SIGNED_INT64,
  TRANSMISSION_DIRECTION_CONVENTION,
  assertUniqueGraphNodeIds,
  clearProjectedGraph,
  createHydraDbClient,
  deriveNextInChainEdges,
  fromBoltValue,
  fromGraphNodeId,
  parseHttpQueryResponse,
  projectDataset,
  rebuildGraph,
  resolveHydraDbConfig,
  syncAffectedNarrators,
  syncGraph,
  toBoltValue,
  toGraphEdgeId,
  toGraphNodeId,
} from "../src/index.js";

describe("HydraDB schema model and deterministic int64 ID mapping", () => {
  it("maps every node label and pg_id deterministically and invertibly within signed int64 bounds", () => {
    const seen = new Set<number>();
    for (const label of GRAPH_NODE_LABELS) {
      for (const pgId of [1, 42, 999_999]) {
        const graphId = toGraphNodeId(label, pgId);
        expect(Number.isSafeInteger(graphId)).toBe(true);
        expect(graphId).toBeGreaterThan(0);
        expect(BigInt(graphId) <= MAX_SIGNED_INT64).toBe(true);
        expect(toGraphNodeId(label, String(pgId))).toBe(graphId);
        expect(fromGraphNodeId(graphId)).toEqual({ label, pgId });
        expect(seen.has(graphId)).toBe(false);
        seen.add(graphId);
      }
    }
  });

  it("assigns disjoint IDs across node labels and relationship kinds for identical PostgreSQL IDs", () => {
    const nodeIds = GRAPH_NODE_LABELS.map((label) => toGraphNodeId(label, 1));
    const edgeKinds = Object.keys(GRAPH_EDGE_ID_NAMESPACE) as GraphEdgeIdKind[];
    const edgeIds = edgeKinds.map((kind) => toGraphEdgeId(kind, 1));
    const allIds = [...nodeIds, ...edgeIds];
    expect(new Set(allIds).size).toBe(allIds.length);
    for (const id of allIds) {
      expect(Number.isSafeInteger(id)).toBe(true);
      expect(BigInt(id) <= MAX_SIGNED_INT64).toBe(true);
    }
  });

  it("rejects non-positive, non-integer, and out-of-range PostgreSQL IDs", () => {
    expect(() => toGraphNodeId("Narrator", 0)).toThrow(GraphIdMappingError);
    expect(() => toGraphNodeId("Narrator", -5)).toThrow(GraphIdMappingError);
    expect(() => toGraphNodeId("Narrator", 1.5)).toThrow(GraphIdMappingError);
    expect(() => toGraphNodeId("Narrator", "abc")).toThrow(GraphIdMappingError);
    expect(() => toGraphNodeId("Narrator", GRAPH_ID_STRIDE)).toThrow(GraphIdMappingError);
    expect(() => toGraphEdgeId("TRANSMITTED_FROM", 0)).toThrow(GraphIdMappingError);
    expect(() => fromGraphNodeId(0)).toThrow(GraphIdMappingError);
    expect(() => fromGraphNodeId(99 * GRAPH_ID_STRIDE + 1)).toThrow(GraphIdMappingError);
  });

  it("detects graph node ID collisions explicitly", () => {
    expect(() =>
      assertUniqueGraphNodeIds([
        { id: toGraphNodeId("Narrator", 1), label: "Narrator", pg_id: "1" },
        { id: toGraphNodeId("Hadith", 1), label: "Hadith", pg_id: "1" },
      ]),
    ).not.toThrow();

    expect(() =>
      assertUniqueGraphNodeIds([
        { id: toGraphNodeId("Narrator", 1), label: "Narrator", pg_id: "1" },
        { id: toGraphNodeId("Narrator", 1), label: "Narrator", pg_id: "1" },
      ]),
    ).toThrow(GraphIdCollisionError);
  });

  it("documents student -> teacher direction for TRANSMITTED_FROM and all 5 edge types", () => {
    expect(TRANSMISSION_DIRECTION_CONVENTION.relationshipType).toBe("TRANSMITTED_FROM");
    expect(TRANSMISSION_DIRECTION_CONVENTION.sourceRole).toBe("student");
    expect(TRANSMISSION_DIRECTION_CONVENTION.targetRole).toBe("teacher");
    for (const relType of GRAPH_RELATIONSHIP_TYPES) {
      expect(GRAPH_RELATIONSHIP_DIRECTIONS[relType]).toContain("->");
    }
  });
});

describe("deriveNextInChainEdges", () => {
  it("preserves explicit chain_narrators.position order and never bridges unresolved mentions", () => {
    const edges = deriveNextInChainEdges([
      // Out-of-order input for chain 10: 0(N1) -> 1(N2) -> 2(N3)
      { id: 103, chainId: 10, position: 2, narratorId: 3, transmissionTerm: "عن" },
      { id: 101, chainId: 10, position: 0, narratorId: 1, transmissionTerm: "حدثنا" },
      { id: 102, chainId: 10, position: 1, narratorId: 2, transmissionTerm: "أخبرنا" },
      // Chain 11 with ambiguous/unresolved gap at position 1: 0(N1) -> 1(null) -> 2(N3)
      { id: 111, chainId: 11, position: 0, narratorId: 1, transmissionTerm: "حدثنا" },
      { id: 112, chainId: 11, position: 1, narratorId: null, transmissionTerm: "عن" },
      { id: 113, chainId: 11, position: 2, narratorId: 3, transmissionTerm: "عن" },
    ]);

    expect(edges).toEqual([
      {
        id: toGraphEdgeId("NEXT_IN_CHAIN", 101),
        sourceId: toGraphNodeId("Narrator", 1),
        targetId: toGraphNodeId("Narrator", 2),
        chain_id: "10",
        position: 0,
        transmission_term: "أخبرنا",
        evidence_reference: "chain:10#0-1",
      },
      {
        id: toGraphEdgeId("NEXT_IN_CHAIN", 102),
        sourceId: toGraphNodeId("Narrator", 2),
        targetId: toGraphNodeId("Narrator", 3),
        chain_id: "10",
        position: 1,
        transmission_term: "عن",
        evidence_reference: "chain:10#1-2",
      },
    ]);
  });
});

describe("HydraDbClient configuration, Bolt conversion, health checks, and fallback", () => {
  it("throws HydraDbConfigError when no auth token or token file is available", () => {
    expect(() =>
      resolveHydraDbConfig({
        env: {},
        authTokenFile: "/nonexistent/path/to/auth-token",
      }),
    ).toThrow(HydraDbConfigError);
  });

  it("converts JS integers to neo4j.Integer for Bolt and unwraps them back cleanly", () => {
    const graphId = toGraphNodeId("Narrator", 7);
    const converted = toBoltValue({
      id: graphId,
      confidence: 0.85,
      name: "Malik",
      nullable: null,
    }) as Record<string, unknown>;

    expect(neo4j.isInt(converted.id)).toBe(true);
    expect(converted.confidence).toBe(0.85);
    expect(converted.name).toBe("Malik");
    expect(converted.nullable).toBeNull();
    expect(fromBoltValue(converted.id)).toBe(graphId);
  });

  it("checks both HTTP /healthz JSON and Admin /readyz empty-body 200 responses", async () => {
    const mockFetch: typeof fetch = async (input) => {
      const url = String(input);
      if (url.endsWith("/healthz")) {
        return new Response(JSON.stringify({ status: "ok" }), {
          status: 200,
          headers: { "Content-Type": "application/json" },
        });
      }
      if (url.endsWith("/readyz")) {
        // HydraDB Admin /readyz returns HTTP 200 with an empty body.
        return new Response("", { status: 200 });
      }
      return new Response("Not Found", { status: 404 });
    };

    const client = new HydraDbClient(
      resolveHydraDbConfig({ authToken: "test-token", transport: "http", env: {} }),
      { fetch: mockFetch },
    );

    const health = await client.checkHealth();
    expect(health.healthy).toBe(true);
    expect(health.httpHealthz.ok).toBe(true);
    expect(health.adminReadyz.ok).toBe(true);
    expect(health.adminReadyz.statusCode).toBe(200);
  });

  it("falls back from Bolt connectivity failure to HTTP Query API with cell_id and Bearer auth", async () => {
    let seenAuthHeader: string | null = null;
    let seenUrl = "";
    let seenBody: Record<string, unknown> = {};
    const mockFetch: typeof fetch = async (input, init) => {
      seenUrl = String(input);
      seenAuthHeader = new Headers(init?.headers).get("authorization");
      seenBody = JSON.parse(String(init?.body ?? "{}")) as Record<string, unknown>;
      return new Response(
        JSON.stringify({ columns: ["ok"], rows: [[{ type: "integer", value: 1 }]] }),
        {
          status: 200,
          headers: { "Content-Type": "application/json" },
        },
      );
    };

    const fakeDriver = {
      session: () => ({
        run: async () => {
          const err = new Error("connect ECONNREFUSED 127.0.0.1:7687") as Error & { code: string };
          err.code = "ServiceUnavailable";
          throw err;
        },
        close: async () => {},
      }),
      close: async () => {},
    } as unknown as neo4j.Driver;

    const client = new HydraDbClient(
      resolveHydraDbConfig({
        authToken: "secret-dev-token",
        graphId: "default",
        cellId: "cell-0",
        transport: "auto",
        env: {},
      }),
      { fetch: mockFetch, driver: fakeDriver },
    );

    const result = await client.query("RETURN 1 AS ok");
    expect(result.transport).toBe("http");
    expect(result.rows).toEqual([{ ok: 1 }]);
    expect(seenUrl).toBe("http://127.0.0.1:8443/v1/graphs/default/query");
    expect(seenAuthHeader).toBe("Bearer secret-dev-token");
    expect(seenBody.cell_id).toBe("cell-0");
  });

  it("surfaces HTTP query errors as HydraDbQueryError without swallowing them", async () => {
    const mockFetch: typeof fetch = async () =>
      new Response(JSON.stringify({ error: "syntax error" }), {
        status: 400,
        headers: { "Content-Type": "application/json" },
      });

    const client = new HydraDbClient(
      resolveHydraDbConfig({ authToken: "test-token", transport: "http", env: {} }),
      { fetch: mockFetch },
    );

    await expect(client.query("INVALID CYPHER")).rejects.toThrow(HydraDbQueryError);
  });

  it("parses HydraDB HTTP typed cell envelopes and plain JSON response shapes", () => {
    expect(
      parseHttpQueryResponse({
        columns: ["id", "name", "birth", "tags"],
        rows: [
          [
            { type: "vertex_id", value: 1000000000001 },
            { type: "string", value: "Malik" },
            { type: "null" },
            { type: "list", value: [{ type: "integer", value: 1 }] },
          ],
        ],
      }),
    ).toEqual({
      columns: ["id", "name", "birth", "tags"],
      rows: [{ id: 1000000000001, name: "Malik", birth: null, tags: [1] }],
    });
    expect(parseHttpQueryResponse({ columns: ["id"], rows: [[10], [20]] })).toEqual({
      columns: ["id"],
      rows: [{ id: 10 }, { id: 20 }],
    });
    expect(parseHttpQueryResponse({ records: [{ id: 10 }] })).toEqual({
      columns: ["id"],
      rows: [{ id: 10 }],
    });
  });
});

describe("Projection Cypher dialect compliance and error surfacing", () => {
  const sampleDataset: GraphProjectionDataset = {
    books: [
      {
        id: toGraphNodeId("Book", 1),
        pg_id: "1",
        name: "Book 1",
        arabic_name: "كتاب",
        slug: "book-1",
        source_id: "1",
      },
    ],
    chapters: [
      {
        id: toGraphNodeId("Chapter", 1),
        pg_id: "1",
        title: "Chapter 1",
        arabic_title: "باب",
        chapter_number: "1",
        book_id: "1",
      },
    ],
    hadiths: [
      {
        id: toGraphNodeId("Hadith", 1),
        pg_id: "1",
        source_hadith_id: "h-1",
        source_id: "1",
        book_id: "1",
        chapter_id: "1",
        import_status: "imported",
      },
    ],
    chains: [
      {
        id: toGraphNodeId("Chain", 1),
        pg_id: "1",
        hadith_id: "1",
        source_id: "1",
        extraction_method: "development_fixture",
        extraction_confidence: 0.9,
        verification_status: "unverified",
      },
    ],
    narrators: [
      {
        id: toGraphNodeId("Narrator", 1),
        pg_id: "1",
        canonical_name: "Student",
        arabic_name: "طالب",
        identity_status: "provisional",
        birth_year: 100,
        death_year: 170,
      },
      {
        id: toGraphNodeId("Narrator", 2),
        pg_id: "2",
        canonical_name: "Teacher",
        arabic_name: null,
        identity_status: "verified",
        birth_year: null,
        death_year: 120,
      },
    ],
    transmittedFrom: [
      {
        id: toGraphEdgeId("TRANSMITTED_FROM", 1),
        sourceId: toGraphNodeId("Narrator", 1),
        targetId: toGraphNodeId("Narrator", 2),
        pg_id: "1",
        chain_id: "1",
        evidence_reference: "h-1/c-1#0-1",
        verification_status: "unverified",
      },
    ],
    hasNarrator: [
      {
        id: toGraphEdgeId("HAS_NARRATOR", 1),
        sourceId: toGraphNodeId("Chain", 1),
        targetId: toGraphNodeId("Narrator", 1),
        pg_id: "1",
        chain_id: "1",
        position: 0,
        original_name: "Student",
        original_name_arabic: "طالب",
        resolution_status: "resolved",
        transmission_term: "حدثنا",
      },
    ],
    hasChain: [
      {
        id: toGraphEdgeId("HAS_CHAIN", 1),
        sourceId: toGraphNodeId("Hadith", 1),
        targetId: toGraphNodeId("Chain", 1),
        hadith_id: "1",
        chain_id: "1",
      },
    ],
    belongsTo: [
      {
        id: toGraphEdgeId("BELONGS_TO_HADITH_BOOK", 1),
        sourceId: toGraphNodeId("Hadith", 1),
        sourceLabel: "Hadith",
        targetId: toGraphNodeId("Book", 1),
        targetLabel: "Book",
        pg_id: "hadith:1:book:1",
      },
      {
        id: toGraphEdgeId("BELONGS_TO_HADITH_CHAPTER", 1),
        sourceId: toGraphNodeId("Hadith", 1),
        sourceLabel: "Hadith",
        targetId: toGraphNodeId("Chapter", 1),
        targetLabel: "Chapter",
        pg_id: "hadith:1:chapter:1",
      },
      {
        id: toGraphEdgeId("BELONGS_TO_CHAPTER_BOOK", 1),
        sourceId: toGraphNodeId("Chapter", 1),
        sourceLabel: "Chapter",
        targetId: toGraphNodeId("Book", 1),
        targetLabel: "Book",
        pg_id: "chapter:1:book:1",
      },
    ],
    nextInChain: [
      {
        id: toGraphEdgeId("NEXT_IN_CHAIN", 1),
        sourceId: toGraphNodeId("Narrator", 1),
        targetId: toGraphNodeId("Narrator", 2),
        chain_id: "1",
        position: 0,
        transmission_term: "عن",
        evidence_reference: "chain:1#0-1",
      },
    ],
  };

  it("emits only HydraDB-compliant directed OpenCypher statements without null params", async () => {
    const executed: Array<{ cypher: string; params: CypherParams }> = [];
    const stubClient: HydraDbExecutor = {
      async query(cypher, params = {}) {
        executed.push({ cypher, params });
        return { columns: [], rows: [], transport: "bolt" };
      },
      async checkHealth(): Promise<HydraDbHealthStatus> {
        return {
          healthy: true,
          httpHealthz: { ok: true, statusCode: 200 },
          adminReadyz: { ok: true, statusCode: 200 },
        };
      },
      async close() {},
    };

    const report = await projectDataset(stubClient, sampleDataset, { pruneStale: true });
    expect(report.nodesSynced).toBe(6);
    expect(report.edgesSynced).toBe(7);
    expect(report.errors).toEqual([]);
    expect(executed.length).toBeGreaterThan(0);

    for (const { cypher, params } of executed) {
      expect(cypher).not.toMatch(/\bON\s+CREATE\b/i);
      expect(cypher).not.toMatch(/\bON\s+MATCH\b/i);
      expect(cypher).not.toMatch(/\bRETURN\s+\*/i);
      expect(cypher).not.toMatch(/\bCONTAINS\b/i);
      expect(cypher).not.toMatch(/\bENDS\s+WITH\b/i);
      expect(cypher).not.toMatch(/\)\s*-\s*\[[^\]]*\]\s*-\s*\(/);
      if (Array.isArray(params.rows)) {
        for (const row of params.rows as Record<string, unknown>[]) {
          for (const val of Object.values(row)) {
            expect(val).not.toBeNull();
          }
        }
      }
    }
  });

  it("surfaces failed statements via GraphSyncError with structured report", async () => {
    const failingClient: HydraDbExecutor = {
      async query(cypher) {
        if (cypher.includes("TRANSMITTED_FROM")) {
          throw new Error("simulated HydraDB write failure");
        }
        return { columns: [], rows: [], transport: "bolt" };
      },
      async checkHealth(): Promise<HydraDbHealthStatus> {
        return {
          healthy: true,
          httpHealthz: { ok: true, statusCode: 200 },
          adminReadyz: { ok: true, statusCode: 200 },
        };
      },
      async close() {},
    };

    let caught: unknown;
    try {
      await projectDataset(failingClient, sampleDataset, { pruneStale: false });
    } catch (error) {
      caught = error;
    }

    expect(caught).toBeInstanceOf(GraphSyncError);
    const syncErr = caught as GraphSyncError;
    expect(syncErr.report.errors).toHaveLength(1);
    expect(syncErr.report.errors[0]?.step).toBe("upsert:TRANSMITTED_FROM");
    expect(syncErr.report.errors[0]?.message).toContain("simulated HydraDB write failure");
  });
});

async function isHydraDbAvailable(): Promise<boolean> {
  try {
    const client = createHydraDbClient({ requestTimeoutMs: 2_000, transport: "http" });
    try {
      const health = await client.checkHealth();
      return health.healthy;
    } finally {
      await client.close();
    }
  } catch {
    return false;
  }
}

const hydraAvailable = await isHydraDbAvailable();
const requireHydra = process.env.REQUIRE_HYDRADB_TESTS === "1";

describe.skipIf(!hydraAvailable && !requireHydra)(
  "HydraDB live projection integration (PostgreSQL -> HydraDB)",
  () => {
    let testDbName = "";
    let closeTestDb: (() => Promise<void>) | null = null;
    let db: ReturnType<typeof createDatabase>["db"];
    let client: HydraDbClient;

    async function countGraphEntities() {
      const nodes: Record<GraphNodeLabel, number> = {
        Book: 0,
        Chapter: 0,
        Hadith: 0,
        Chain: 0,
        Narrator: 0,
      };
      for (const label of GRAPH_NODE_LABELS) {
        const res = await client.query(`MATCH (n:${label}) RETURN count(n) AS total`);
        nodes[label] = Number(res.rows[0]?.total ?? 0);
      }

      const edges: Record<(typeof GRAPH_RELATIONSHIP_TYPES)[number], number> = {
        TRANSMITTED_FROM: 0,
        HAS_NARRATOR: 0,
        HAS_CHAIN: 0,
        BELONGS_TO: 0,
        NEXT_IN_CHAIN: 0,
      };
      for (const rel of GRAPH_RELATIONSHIP_TYPES) {
        const res = await client.query(`MATCH ()-[r:${rel}]->() RETURN count(r) AS total`);
        edges[rel] = Number(res.rows[0]?.total ?? 0);
      }

      return { nodes, edges };
    }

    beforeAll(async () => {
      client = createHydraDbClient();
      const health = await client.checkHealth();
      expect(health.healthy).toBe(true);

      testDbName = `riwayah_graph_test_${randomUUID().replaceAll("-", "")}`;
      const admin = createDatabase(resolveDatabaseUrl());
      try {
        await admin.db.execute(sql.raw(`create database ${testDbName}`));
      } finally {
        await admin.close();
      }

      const url = new URL(resolveDatabaseUrl());
      url.pathname = `/${testDbName}`;
      const handle = createDatabase(url.href);
      db = handle.db;
      closeTestDb = handle.close;

      await runMigrations(db);
      await seedFixtures(db);
      await clearProjectedGraph(client);
    }, 30_000);

    afterAll(async () => {
      if (client) {
        await clearProjectedGraph(client).catch(() => {});
        await client.close();
      }
      if (closeTestDb) {
        await closeTestDb();
      }
      if (testDbName) {
        const admin = createDatabase(resolveDatabaseUrl());
        try {
          await admin.db.execute(sql.raw(`drop database if exists ${testDbName} with (force)`));
        } finally {
          await admin.close();
        }
      }
    }, 30_000);

    it("executes queries cleanly over both Bolt 5.x and HTTP Query API", async () => {
      const httpRes = await client.queryViaHttp("RETURN $n AS val", { n: 42 });
      expect(httpRes.transport).toBe("http");
      expect(httpRes.rows).toEqual([{ val: 42 }]);

      const boltRes = await client.queryViaBolt("RETURN $n AS val", { n: 42 });
      expect(boltRes.transport).toBe("bolt");
      expect(boltRes.rows).toEqual([{ val: 42 }]);
    });

    it("syncs all 5 node types and 5 relationship types idempotently with zero duplicate edges", async () => {
      const firstReport = await syncGraph(db, client);
      expect(firstReport.errors).toEqual([]);
      expect(firstReport.nodesSynced).toBe(12);
      expect(firstReport.edgesSynced).toBe(21);

      const countsAfterFirst = await countGraphEntities();
      expect(countsAfterFirst.nodes).toEqual({
        Book: 1,
        Chapter: 1,
        Hadith: 2,
        Chain: 3,
        Narrator: 5,
      });
      // Fixtures:
      // chain-1 (h1): A->B->C (2 TRANSMITTED_FROM, 2 NEXT_IN_CHAIN, 3 HAS_NARRATOR)
      // chain-2 (h1): A -> ambiguous -> C (0 TRANSMITTED_FROM, 0 NEXT_IN_CHAIN, 2 HAS_NARRATOR)
      // chain-1 (h2): B->C -> unresolved (1 TRANSMITTED_FROM, 1 NEXT_IN_CHAIN, 2 HAS_NARRATOR)
      // HAS_CHAIN: 3; BELONGS_TO: 2 Hadith->Book + 2 Hadith->Chapter + 1 Chapter->Book = 5
      expect(countsAfterFirst.edges).toEqual({
        TRANSMITTED_FROM: 3,
        HAS_NARRATOR: 7,
        HAS_CHAIN: 3,
        BELONGS_TO: 5,
        NEXT_IN_CHAIN: 3,
      });

      // Verify student -> teacher direction convention: Narrator A -> Narrator B -> Narrator C
      const directionRes = await client.query(
        `MATCH (student:Narrator)-[r:TRANSMITTED_FROM]->(teacher:Narrator)
         RETURN student.canonical_name AS student, teacher.canonical_name AS teacher, r.evidence_reference AS evidence`,
      );
      const pairs = directionRes.rows.map((r) => `${r.student} -> ${r.teacher}`);
      expect(pairs).toContain("[FIXTURE] Narrator A -> [FIXTURE] Narrator B");
      expect(pairs).toContain("[FIXTURE] Narrator B -> [FIXTURE] Narrator C");
      expect(pairs).not.toContain("[FIXTURE] Narrator B -> [FIXTURE] Narrator A");

      // Re-running syncGraph must produce identical node and edge counts (zero parallel duplicates).
      const secondReport = await syncGraph(db, client);
      expect(secondReport.errors).toEqual([]);
      const countsAfterSecond = await countGraphEntities();
      expect(countsAfterSecond).toEqual(countsAfterFirst);
    }, 30_000);

    it("removes stale edges and updates links cleanly after manual narrator identity merge", async () => {
      const allNarrators = await db.select().from(narrators);
      const narratorA = allNarrators.find((n) => n.canonicalName === "[FIXTURE] Narrator A");
      const homonym1 = allNarrators.find((n) => n.sourceRecordId === "fixture-narrator-homonym-1");
      expect(narratorA).toBeDefined();
      expect(homonym1).toBeDefined();
      if (!narratorA || !homonym1) return;

      // Simulate merging Narrator A into homonym1 in PostgreSQL.
      await db
        .update(narrators)
        .set({ identityStatus: "merged" })
        .where(eq(narrators.id, narratorA.id));
      await db
        .update(chainNarrators)
        .set({ narratorId: homonym1.id })
        .where(eq(chainNarrators.narratorId, narratorA.id));
      await db
        .update(transmissionEdges)
        .set({ sourceNarratorId: homonym1.id })
        .where(eq(transmissionEdges.sourceNarratorId, narratorA.id));

      const mergeSyncReport = await syncAffectedNarrators(db, client, [narratorA.id, homonym1.id]);
      expect(mergeSyncReport.errors).toEqual([]);

      // Old Narrator A must now have identity_status = 'merged' and zero remaining edges.
      const mergedNodeRes = await client.query(
        "MATCH (n:Narrator {id: $id}) RETURN n.identity_status AS status",
        { id: toGraphNodeId("Narrator", narratorA.id) },
      );
      expect(mergedNodeRes.rows[0]?.status).toBe("merged");

      const staleEdgesRes = await client.query(
        "MATCH (n:Narrator {id: $id})-[r:TRANSMITTED_FROM]->(:Narrator) RETURN count(r) AS total",
        { id: toGraphNodeId("Narrator", narratorA.id) },
      );
      expect(Number(staleEdgesRes.rows[0]?.total ?? 0)).toBe(0);

      // Target narrator homonym1 must now own the reassigned TRANSMITTED_FROM edge.
      const targetEdgesRes = await client.query(
        "MATCH (n:Narrator {id: $id})-[r:TRANSMITTED_FROM]->(:Narrator) RETURN count(r) AS total",
        { id: toGraphNodeId("Narrator", homonym1.id) },
      );
      expect(Number(targetEdgesRes.rows[0]?.total ?? 0)).toBe(1);
    }, 30_000);

    it("wipes stale projections and faithfully reconstructs the graph on rebuildGraph", async () => {
      // Inject a stray synthetic node outside PostgreSQL.
      const strayId = toGraphNodeId("Narrator", 999_999);
      await client.query(
        "UNWIND $rows AS row MERGE (n {id: row.id}) SET n:Narrator, n.pg_id = row.pg_id, n.canonical_name = row.canonical_name",
        { rows: [{ id: strayId, pg_id: "999999", canonical_name: "STALE" }] },
      );

      const rebuildReport = await rebuildGraph(db, client);
      expect(rebuildReport.errors).toEqual([]);
      expect(rebuildReport.staleRemoved).toBeGreaterThanOrEqual(1);

      const strayCheck = await client.query(
        "MATCH (n:Narrator {id: $id}) RETURN count(n) AS total",
        { id: strayId },
      );
      expect(Number(strayCheck.rows[0]?.total ?? 0)).toBe(0);

      const countsAfterRebuild = await countGraphEntities();
      expect(countsAfterRebuild.nodes).toEqual({
        Book: 1,
        Chapter: 1,
        Hadith: 2,
        Chain: 3,
        Narrator: 5,
      });
      expect(countsAfterRebuild.edges).toEqual({
        TRANSMITTED_FROM: 3,
        HAS_NARRATOR: 7,
        HAS_CHAIN: 3,
        BELONGS_TO: 5,
        NEXT_IN_CHAIN: 3,
      });
    }, 30_000);
  },
);
