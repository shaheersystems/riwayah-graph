import { eq } from "drizzle-orm";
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
  translations,
  transmissionEdges,
} from "../src/index.js";
import { createTestDatabase, expectViolation } from "./test-database.js";

let db: Database;
let drop: (() => Promise<void>) | undefined;
let sequence = 0;
const next = (prefix: string) => `${prefix}-${++sequence}`;

beforeAll(async () => {
  const testDatabase = await createTestDatabase();
  db = testDatabase.db;
  drop = testDatabase.drop;
  await runMigrations(db);
});

afterAll(() => drop?.());

function first<T>(rows: T[]): T {
  const [row] = rows;
  if (row === undefined) throw new Error("expected a returned row");
  return row;
}

const addSource = async () =>
  first(
    await db
      .insert(dataSources)
      .values({ name: next("source") })
      .returning(),
  );

const addBook = async (sourceId: number) => {
  const key = next("book");
  return first(
    await db
      .insert(books)
      .values({ sourceId, sourceBookId: key, name: key, slug: key })
      .returning(),
  );
};

const addNarrator = async (canonicalName = next("narrator")) =>
  first(await db.insert(narrators).values({ canonicalName }).returning());

async function addHadith() {
  const source = await addSource();
  const book = await addBook(source.id);
  const values = {
    sourceId: source.id,
    bookId: book.id,
    sourceHadithId: next("hadith"),
    arabicText: "نص",
  };
  return {
    source,
    book,
    values,
    hadith: first(await db.insert(hadiths).values(values).returning()),
  };
}

async function addChain() {
  const { source, hadith } = await addHadith();
  const values = {
    hadithId: hadith.id,
    sourceId: source.id,
    sourceChainId: next("chain"),
    extractionMethod: "test",
  };
  return {
    source,
    hadith,
    values,
    chain: first(await db.insert(chains).values(values).returning()),
  };
}

describe("narrators", () => {
  it("allows distinct narrators to share identical names", async () => {
    const names = {
      canonicalName: "Shared",
      arabicName: "مشترك",
      normalizedArabicName: "مشترك",
      kunya: "أبو",
      nasab: "ابن",
      laqab: "لقب",
    };
    const rows = await db.insert(narrators).values([names, names]).returning();
    expect(new Set(rows.map((row) => row.id)).size).toBe(2);
  });

  it("allows different narrators to share an alias but rejects repeating it for one", async () => {
    const [a, b] = [await addNarrator(), await addNarrator()];
    const alias = { alias: "أبو", normalizedAlias: "ابو", aliasType: "kunya" as const };
    await db.insert(narratorAliases).values([
      { ...alias, narratorId: a.id },
      { ...alias, narratorId: b.id },
    ]);
    await expectViolation(
      db.insert(narratorAliases).values({ ...alias, narratorId: a.id }),
      "narrator_aliases_narrator_alias_type_unique",
    );
  });

  it("rejects a repeated source record identifier, and one without a source", async () => {
    const source = await addSource();
    const row = { canonicalName: "N", sourceId: source.id, sourceRecordId: "7" };
    await db.insert(narrators).values(row);
    await expectViolation(db.insert(narrators).values(row), "narrators_source_record_unique");
    await expectViolation(
      db.insert(narrators).values({ canonicalName: "N", sourceRecordId: "7" }),
      "narrators_source_record_requires_source",
    );
  });

  it("rejects a death before birth but accepts either year being unknown", async () => {
    await expectViolation(
      db.insert(narrators).values({ canonicalName: "N", birthYear: 80, deathYear: 20 }),
      "narrators_life_years_ordered",
    );
    await db.insert(narrators).values({ canonicalName: "N", deathYear: 20 });
  });
});

describe("hadiths", () => {
  it("rejects a duplicate (source, book, source hadith id)", async () => {
    const { values } = await addHadith();
    await expectViolation(db.insert(hadiths).values(values), "hadiths_source_book_hadith_unique");
  });

  it("allows the same source hadith id in another book", async () => {
    const { source, values } = await addHadith();
    const otherBook = await addBook(source.id);
    await db.insert(hadiths).values({ ...values, bookId: otherBook.id });
  });

  it("rejects a book that belongs to another source", async () => {
    const { values } = await addHadith();
    const otherSource = await addSource();
    await expectViolation(
      db.insert(hadiths).values({ ...values, sourceId: otherSource.id }),
      "hadiths_book_source_fk",
    );
  });

  it("rejects a chapter that belongs to another book", async () => {
    const { source, values } = await addHadith();
    const otherBook = await addBook(source.id);
    const chapter = first(
      await db.insert(chapters).values({ bookId: otherBook.id, sourceChapterId: "1" }).returning(),
    );
    await expectViolation(
      db.insert(hadiths).values({
        ...values,
        sourceHadithId: next("hadith"),
        chapterId: chapter.id,
      }),
      "hadiths_chapter_book_fk",
    );
  });

  it("stores original text byte for byte", async () => {
    const { values } = await addHadith();
    const arabicText = "  حَدَّثَنَا\u200f  أبُو\n ";
    const row = first(
      await db
        .insert(hadiths)
        .values({ ...values, sourceHadithId: next("hadith"), arabicText })
        .returning(),
    );
    expect(row.arabicText).toBe(arabicText);
  });

  it("rejects a repeated translation even when its translator is unknown", async () => {
    const { hadith } = await addHadith();
    const row = { hadithId: hadith.id, language: "en", translatedText: "text" };
    await db.insert(translations).values(row);
    await expectViolation(
      db.insert(translations).values(row),
      "translations_hadith_language_translator_reference_unique",
    );
  });
});

describe("data sources", () => {
  it("rejects a repeated name even when the version is unknown", async () => {
    const source = await addSource();
    await expectViolation(
      db.insert(dataSources).values({ name: source.name }),
      "data_sources_name_version_unique",
    );
  });

  it("cannot be deleted while records still depend on them", async () => {
    const { source } = await addHadith();
    await expect(db.delete(dataSources).where(eq(dataSources.id, source.id))).rejects.toThrow();
  });
});

describe("chains", () => {
  it("rejects a repeated chain identifier within a hadith and source", async () => {
    const { values } = await addChain();
    await expectViolation(db.insert(chains).values(values), "chains_hadith_source_chain_unique");
  });

  it("are unverified unless stated otherwise", async () => {
    const { chain } = await addChain();
    expect(chain.verificationStatus).toBe("unverified");
  });

  it("reject a duplicate position and allow it in another chain", async () => {
    const [{ chain }, { chain: other }] = [await addChain(), await addChain()];
    const mention = { position: 0, originalName: "A" };
    await db.insert(chainNarrators).values([
      { ...mention, chainId: chain.id },
      { ...mention, chainId: other.id },
    ]);
    await expectViolation(
      db.insert(chainNarrators).values({ ...mention, chainId: chain.id }),
      "chain_narrators_chain_position_unique",
    );
  });

  it("reject a negative position", async () => {
    const { chain } = await addChain();
    await expectViolation(
      db.insert(chainNarrators).values({ chainId: chain.id, position: -1, originalName: "A" }),
      "chain_narrators_position_non_negative",
    );
  });

  it("link a mention to a narrator exactly when it is resolved", async () => {
    const { chain } = await addChain();
    const narrator = await addNarrator();
    const mention = { chainId: chain.id, position: 0, originalName: "A" };
    await expectViolation(
      db.insert(chainNarrators).values({ ...mention, resolutionStatus: "resolved" }),
      "chain_narrators_resolved_iff_linked",
    );
    await expectViolation(
      db
        .insert(chainNarrators)
        .values({ ...mention, resolutionStatus: "ambiguous", narratorId: narrator.id }),
      "chain_narrators_resolved_iff_linked",
    );
  });

  it("require an original spelling in at least one script", async () => {
    const { chain } = await addChain();
    await db
      .insert(chainNarrators)
      .values({ chainId: chain.id, position: 0, originalNameArabic: "أ" });
    await expectViolation(
      db.insert(chainNarrators).values({ chainId: chain.id, position: 1 }),
      "chain_narrators_original_name_present",
    );
  });

  it("reject an unknown verification status and an out-of-range confidence", async () => {
    const { values } = await addChain();
    const row = { ...values, sourceChainId: next("chain") };
    await expectViolation(
      db.insert(chains).values({ ...row, verificationStatus: "sahih" as "verified" }),
      "chains_verification_status_valid",
    );
    await expectViolation(
      db.insert(chains).values({ ...row, extractionConfidence: 1.1 }),
      "chains_extraction_confidence_range",
    );
  });
});

describe("transmission edges", () => {
  async function edgeValues() {
    const { chain } = await addChain();
    const [student, teacher] = [await addNarrator(), await addNarrator()];
    return {
      chainId: chain.id,
      sourceNarratorId: student.id,
      targetNarratorId: teacher.id,
      evidenceReference: "test#0-1",
    };
  }

  it("reject a parallel edge in one chain but keep the same pair's evidence from another", async () => {
    const edge = await edgeValues();
    const { chain: other } = await addChain();
    await db.insert(transmissionEdges).values([edge, { ...edge, chainId: other.id }]);
    await expectViolation(
      db.insert(transmissionEdges).values(edge),
      "transmission_edges_chain_narrators_type_unique",
    );
  });

  it("reject blank evidence, self-transmission, and a missing chain", async () => {
    const edge = await edgeValues();
    await expectViolation(
      db.insert(transmissionEdges).values({ ...edge, evidenceReference: " " }),
      "transmission_edges_evidence_reference_not_blank",
    );
    await expectViolation(
      db.insert(transmissionEdges).values({ ...edge, targetNarratorId: edge.sourceNarratorId }),
      "transmission_edges_distinct_narrators",
    );
    await expectViolation(
      db.insert(transmissionEdges).values({ ...edge, chainId: 999_999_999 }),
      "transmission_edges_chain_id_chains_id_fk",
    );
  });
});

describe("narrator identity candidates", () => {
  it("reject a repeated candidate and a score outside 0 to 1", async () => {
    const { chain } = await addChain();
    const narrator = await addNarrator();
    const mention = first(
      await db
        .insert(chainNarrators)
        .values({ chainId: chain.id, position: 0, originalName: "A" })
        .returning(),
    );
    const candidate = {
      mentionReference: mention.id,
      candidateNarratorId: narrator.id,
      matchingScore: 0.5,
      matchingReasons: ["exact_normalized_alias"],
    };
    const row = first(await db.insert(narratorIdentityCandidates).values(candidate).returning());
    expect(row).toMatchObject({ ...candidate, reviewStatus: "pending" });
    await expectViolation(
      db.insert(narratorIdentityCandidates).values(candidate),
      "narrator_identity_candidates_mention_candidate_unique",
    );
    await expectViolation(
      db.insert(narratorIdentityCandidates).values({ ...candidate, matchingScore: 1.5 }),
      "narrator_identity_candidates_matching_score_range",
    );
  });
});

describe("narrator merge audit", () => {
  it("keeps the snapshot and affected chains, and protects the merged narrator", async () => {
    const [source, target] = [await addNarrator(), await addNarrator()];
    const entry = {
      sourceNarratorId: source.id,
      targetNarratorId: target.id,
      mergedBy: "reviewer",
      reason: "same person",
      affectedChainIds: [3, 1, 2],
      previousSnapshot: { narrator: { canonicalName: source.canonicalName } },
    };
    await db.insert(narratorMergeAudit).values(entry);
    const row = await db.query.narratorMergeAudit.findFirst({
      where: eq(narratorMergeAudit.sourceNarratorId, source.id),
    });
    expect(row).toMatchObject(entry);
    await expectViolation(
      db.delete(narrators).where(eq(narrators.id, source.id)),
      "narrator_merge_audit_source_narrator_id_narrators_id_fk",
    );
  });

  it("rejects merging a narrator into itself", async () => {
    const narrator = await addNarrator();
    await expectViolation(
      db.insert(narratorMergeAudit).values({
        sourceNarratorId: narrator.id,
        targetNarratorId: narrator.id,
        mergedBy: "reviewer",
        reason: "mistake",
        affectedChainIds: [],
        previousSnapshot: {},
      }),
      "narrator_merge_audit_distinct_narrators",
    );
  });
});
