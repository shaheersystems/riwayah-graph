import { getTableName, sql } from "drizzle-orm";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import {
  type Database,
  books,
  chainNarrators,
  chains,
  chapters,
  dataSources,
  hadiths,
  narratorAliases,
  narratorIdentityCandidates,
  narratorMergeAudit,
  narrators,
  runMigrations,
  seedFixtures,
  translations,
  transmissionEdges,
} from "../src/index.js";
import { createTestDatabase } from "./test-database.js";

const tables = [
  books,
  chainNarrators,
  chains,
  chapters,
  dataSources,
  hadiths,
  narratorAliases,
  narratorIdentityCandidates,
  narratorMergeAudit,
  narrators,
  transmissionEdges,
  translations,
];

let db: Database;
let drop: (() => Promise<void>) | undefined;

beforeAll(async () => {
  const testDatabase = await createTestDatabase();
  db = testDatabase.db;
  drop = testDatabase.drop;
});

afterAll(() => drop?.());

const readAll = async () =>
  Object.fromEntries(
    await Promise.all(
      tables.map(async (table) => [
        getTableName(table),
        (await db.execute(sql`select * from ${table} order by id`)).rows,
      ]),
    ),
  );

describe("migrations and fixture seed", () => {
  it("migrates an empty database and re-runs without changes", async () => {
    await runMigrations(db);
    await runMigrations(db);
    const { rows } = await db.execute<{ name: string }>(
      sql`select table_name as name from information_schema.tables where table_schema = 'public' order by 1`,
    );
    expect(rows.map((row) => row.name)).toEqual(tables.map(getTableName).sort());
  });

  it("seeds once and leaves identical rows on every re-run, even concurrently", async () => {
    const results = await Promise.all([seedFixtures(db), seedFixtures(db)]);
    expect(results.sort()).toEqual(["already-seeded", "seeded"]);
    const before = await readAll();
    expect(await seedFixtures(db)).toBe("already-seeded");
    expect(await readAll()).toEqual(before);
  });

  it("labels fixture data as synthetic and leaves every chain and edge unverified", async () => {
    const [source] = await db.select().from(dataSources);
    expect(source?.name).toContain("[FIXTURE]");
    expect(source?.importMetadata).toMatchObject({ fixture: true, verified: false });
    for (const narrator of await db.select().from(narrators)) {
      expect(narrator.canonicalName).toContain("[FIXTURE]");
      expect(narrator.identityStatus).toBe("provisional");
    }
    const claims = [
      ...(await db.select().from(chains)),
      ...(await db.select().from(transmissionEdges)),
    ];
    expect(new Set(claims.map((claim) => claim.verificationStatus))).toEqual(
      new Set(["unverified"]),
    );
  });

  it("points edges from student to teacher and never bridges an unresolved mention", async () => {
    const edges = await db.query.transmissionEdges.findMany({
      with: { sourceNarrator: true, targetNarrator: true },
      orderBy: transmissionEdges.evidenceReference,
    });
    expect(
      edges.map((edge) => [
        edge.sourceNarrator.sourceRecordId,
        edge.targetNarrator.sourceRecordId,
        edge.evidenceReference,
      ]),
    ).toEqual([
      ["fixture-narrator-a", "fixture-narrator-b", "fixture-hadith-1/chain-1#0-1"],
      ["fixture-narrator-b", "fixture-narrator-c", "fixture-hadith-1/chain-1#1-2"],
      ["fixture-narrator-b", "fixture-narrator-c", "fixture-hadith-2/chain-1#0-1"],
    ]);
  });
});
