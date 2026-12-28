import { relations } from "drizzle-orm";
import { chainNarrators, chains, narratorIdentityCandidates, transmissionEdges } from "./chains.js";
import { hadiths, translations } from "./hadiths.js";
import { narratorAliases, narratorMergeAudit, narrators } from "./narrators.js";
import { books, chapters, dataSources } from "./sources.js";

export const dataSourcesRelations = relations(dataSources, ({ many }) => ({
  books: many(books),
  hadiths: many(hadiths),
  chains: many(chains),
  narrators: many(narrators),
}));

export const booksRelations = relations(books, ({ one, many }) => ({
  source: one(dataSources, { fields: [books.sourceId], references: [dataSources.id] }),
  chapters: many(chapters),
  hadiths: many(hadiths),
}));

export const chaptersRelations = relations(chapters, ({ one, many }) => ({
  book: one(books, { fields: [chapters.bookId], references: [books.id] }),
  hadiths: many(hadiths),
}));

export const hadithsRelations = relations(hadiths, ({ one, many }) => ({
  source: one(dataSources, { fields: [hadiths.sourceId], references: [dataSources.id] }),
  book: one(books, { fields: [hadiths.bookId], references: [books.id] }),
  chapter: one(chapters, { fields: [hadiths.chapterId], references: [chapters.id] }),
  translations: many(translations),
  chains: many(chains),
}));

export const translationsRelations = relations(translations, ({ one }) => ({
  hadith: one(hadiths, { fields: [translations.hadithId], references: [hadiths.id] }),
}));

export const narratorsRelations = relations(narrators, ({ one, many }) => ({
  source: one(dataSources, { fields: [narrators.sourceId], references: [dataSources.id] }),
  aliases: many(narratorAliases),
  mentions: many(chainNarrators),
  identityCandidates: many(narratorIdentityCandidates),
  /** Edges in which this narrator is the student. */
  teacherEdges: many(transmissionEdges, { relationName: "student" }),
  /** Edges in which this narrator is the teacher. */
  studentEdges: many(transmissionEdges, { relationName: "teacher" }),
  mergesAsSource: many(narratorMergeAudit, { relationName: "mergeSource" }),
  mergesAsTarget: many(narratorMergeAudit, { relationName: "mergeTarget" }),
}));

export const narratorAliasesRelations = relations(narratorAliases, ({ one }) => ({
  narrator: one(narrators, { fields: [narratorAliases.narratorId], references: [narrators.id] }),
}));

export const narratorMergeAuditRelations = relations(narratorMergeAudit, ({ one }) => ({
  sourceNarrator: one(narrators, {
    fields: [narratorMergeAudit.sourceNarratorId],
    references: [narrators.id],
    relationName: "mergeSource",
  }),
  targetNarrator: one(narrators, {
    fields: [narratorMergeAudit.targetNarratorId],
    references: [narrators.id],
    relationName: "mergeTarget",
  }),
}));

export const chainsRelations = relations(chains, ({ one, many }) => ({
  hadith: one(hadiths, { fields: [chains.hadithId], references: [hadiths.id] }),
  source: one(dataSources, { fields: [chains.sourceId], references: [dataSources.id] }),
  chainNarrators: many(chainNarrators),
  transmissionEdges: many(transmissionEdges),
}));

export const chainNarratorsRelations = relations(chainNarrators, ({ one, many }) => ({
  chain: one(chains, { fields: [chainNarrators.chainId], references: [chains.id] }),
  narrator: one(narrators, { fields: [chainNarrators.narratorId], references: [narrators.id] }),
  identityCandidates: many(narratorIdentityCandidates),
}));

export const transmissionEdgesRelations = relations(transmissionEdges, ({ one }) => ({
  chain: one(chains, { fields: [transmissionEdges.chainId], references: [chains.id] }),
  sourceNarrator: one(narrators, {
    fields: [transmissionEdges.sourceNarratorId],
    references: [narrators.id],
    relationName: "student",
  }),
  targetNarrator: one(narrators, {
    fields: [transmissionEdges.targetNarratorId],
    references: [narrators.id],
    relationName: "teacher",
  }),
}));

export const narratorIdentityCandidatesRelations = relations(
  narratorIdentityCandidates,
  ({ one }) => ({
    mention: one(chainNarrators, {
      fields: [narratorIdentityCandidates.mentionReference],
      references: [chainNarrators.id],
    }),
    candidateNarrator: one(narrators, {
      fields: [narratorIdentityCandidates.candidateNarratorId],
      references: [narrators.id],
    }),
  }),
);
