import { runAsCli } from "../cli.js";
import type { Database } from "../client.js";
import {
  books,
  chainNarrators,
  chains,
  chapters,
  dataSources,
  hadiths,
  narratorAliases,
  narratorIdentityCandidates,
  narrators,
  translations,
  transmissionEdges,
} from "../schema/index.js";
import type { NewChainNarrator, NewTransmissionEdge } from "../types.js";
import {
  FIXTURE_CHAINS,
  FIXTURE_HADITHS,
  FIXTURE_NARRATORS,
  FIXTURE_SOURCE,
  type NarratorKey,
} from "./fixtures.js";

export type SeedResult = "seeded" | "already-seeded";

/**
 * Inserts the development fixture in one transaction. The fixture's (name, version) is its
 * idempotency key: when that source exists the whole seed is skipped, so change the fixture's
 * version whenever its contents change.
 */
export function seedFixtures(db: Database): Promise<SeedResult> {
  return db.transaction(async (tx) => {
    const [source] = await tx
      .insert(dataSources)
      .values(FIXTURE_SOURCE)
      .onConflictDoNothing()
      .returning({ id: dataSources.id });
    if (!source) return "already-seeded";
    const sourceId = source.id;

    const book = one(
      await tx
        .insert(books)
        .values({
          sourceId,
          sourceBookId: "fixture-book-1",
          name: "[FIXTURE] Sample Book",
          arabicName: "كتاب تجريبي",
          slug: "fixture-sample-book",
          collectionMetadata: { fixture: true },
        })
        .returning({ id: books.id }),
    );
    const chapter = one(
      await tx
        .insert(chapters)
        .values({
          bookId: book.id,
          sourceChapterId: "fixture-chapter-1",
          chapterNumber: "1",
          title: "[FIXTURE] Sample Chapter",
          arabicTitle: "باب تجريبي",
        })
        .returning({ id: chapters.id }),
    );

    const narratorIds = new Map<NarratorKey, number>();
    for (const { key, aliases, ...narrator } of FIXTURE_NARRATORS) {
      const { id } = one(
        await tx
          .insert(narrators)
          .values({ ...narrator, sourceId, sourceRecordId: key })
          .returning({ id: narrators.id }),
      );
      narratorIds.set(key, id);
      if (aliases.length > 0) {
        await tx
          .insert(narratorAliases)
          .values(aliases.map((alias) => ({ ...alias, narratorId: id, source: "fixture" })));
      }
    }
    const narratorId = (key: NarratorKey) => required(narratorIds.get(key));

    const hadithIds = new Map<string, number>();
    for (const { translatedText, ...hadith } of FIXTURE_HADITHS) {
      const { id } = one(
        await tx
          .insert(hadiths)
          .values({
            ...hadith,
            sourceId,
            bookId: book.id,
            chapterId: chapter.id,
            sourceMetadata: { fixture: true },
            importStatus: "imported",
          })
          .returning({ id: hadiths.id }),
      );
      hadithIds.set(hadith.sourceHadithId, id);
      await tx.insert(translations).values({
        hadithId: id,
        language: "en",
        translator: "Development fixture",
        translatedText,
        sourceReference: hadith.sourceHadithId,
      });
    }

    for (const { sourceHadithId, sourceChainId, originalChainText, mentions } of FIXTURE_CHAINS) {
      const chain = one(
        await tx
          .insert(chains)
          .values({
            hadithId: required(hadithIds.get(sourceHadithId)),
            sourceId,
            sourceChainId,
            originalChainText,
            extractionMethod: "development_fixture",
            verificationStatus: "unverified",
          })
          .returning({ id: chains.id }),
      );

      const edges: NewTransmissionEdge[] = [];
      let previousNarratorId: number | null = null;
      for (const [position, { narrator, candidates, ...mention }] of mentions.entries()) {
        const currentNarratorId = narrator ? narratorId(narrator) : null;
        const row: NewChainNarrator = {
          ...mention,
          chainId: chain.id,
          position,
          narratorId: currentNarratorId,
        };
        const { id: mentionId } = one(
          await tx.insert(chainNarrators).values(row).returning({ id: chainNarrators.id }),
        );
        if (candidates) {
          await tx.insert(narratorIdentityCandidates).values(
            candidates.map(({ narrator: key, ...candidate }) => ({
              ...candidate,
              mentionReference: mentionId,
              candidateNarratorId: narratorId(key),
            })),
          );
        }
        // An unlinked mention breaks the edge sequence; never bridge across it.
        if (previousNarratorId !== null && currentNarratorId !== null) {
          edges.push({
            sourceNarratorId: previousNarratorId,
            targetNarratorId: currentNarratorId,
            chainId: chain.id,
            evidenceReference: `${sourceHadithId}/${sourceChainId}#${position - 1}-${position}`,
          });
        }
        previousNarratorId = currentNarratorId;
      }
      if (edges.length > 0) await tx.insert(transmissionEdges).values(edges);
    }

    return "seeded";
  });
}

function required<T>(value: T | undefined): T {
  if (value === undefined) throw new Error("Fixture refers to a record that was not inserted");
  return value;
}

function one<T>(rows: T[]): T {
  return required(rows[0]);
}

await runAsCli(import.meta.url, async (db) =>
  (await seedFixtures(db)) === "seeded"
    ? "development fixture seeded (synthetic data, not scholarly records)"
    : "development fixture already present; nothing to do",
);
