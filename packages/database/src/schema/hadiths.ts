import { check, foreignKey, index, jsonb, pgTable, text, unique } from "drizzle-orm/pg-core";
import { IMPORT_STATUSES } from "./enums.js";
import { foreignId, notBlank, oneOf, primaryId, timestamps } from "./helpers.js";
import { books, chapters, dataSources } from "./sources.js";

export const hadiths = pgTable(
  "hadiths",
  {
    id: primaryId(),
    sourceId: foreignId("source_id")
      .notNull()
      .references(() => dataSources.id, { onDelete: "restrict" }),
    bookId: foreignId("book_id").notNull(),
    chapterId: foreignId("chapter_id"),
    sourceHadithId: text("source_hadith_id").notNull(),
    /** Verbatim source text. Never overwrite with normalized or corrected text. */
    arabicText: text("arabic_text").notNull(),
    /** Verbatim source text. Never overwrite with normalized or corrected text. */
    originalEnglishText: text("original_english_text"),
    /** Source-specific fields, including the source URL or citation when available. */
    sourceMetadata: jsonb("source_metadata").$type<Record<string, unknown>>().notNull().default({}),
    importStatus: text("import_status", { enum: IMPORT_STATUSES }).notNull().default("pending"),
    ...timestamps(),
  },
  (t) => [
    unique("hadiths_source_book_hadith_unique").on(t.sourceId, t.bookId, t.sourceHadithId),
    foreignKey({
      name: "hadiths_book_source_fk",
      columns: [t.bookId, t.sourceId],
      foreignColumns: [books.id, books.sourceId],
    }).onDelete("restrict"),
    foreignKey({
      name: "hadiths_chapter_book_fk",
      columns: [t.chapterId, t.bookId],
      foreignColumns: [chapters.id, chapters.bookId],
    }).onDelete("restrict"),
    index("hadiths_source_hadith_idx").on(t.sourceId, t.sourceHadithId),
    index("hadiths_book_id_idx").on(t.bookId),
    index("hadiths_chapter_id_idx").on(t.chapterId),
    check("hadiths_source_hadith_id_not_blank", notBlank(t.sourceHadithId)),
    check("hadiths_arabic_text_not_blank", notBlank(t.arabicText)),
    check("hadiths_import_status_valid", oneOf(t.importStatus, IMPORT_STATUSES)),
  ],
);

export const translations = pgTable(
  "translations",
  {
    id: primaryId(),
    hadithId: foreignId("hadith_id")
      .notNull()
      .references(() => hadiths.id, { onDelete: "cascade" }),
    language: text("language").notNull(),
    translator: text("translator"),
    narratorText: text("narrator_text"),
    translatedText: text("translated_text").notNull(),
    sourceReference: text("source_reference"),
    ...timestamps(),
  },
  (t) => [
    // Leads with hadith_id, so it also serves lookups by hadith.
    unique("translations_hadith_language_translator_reference_unique")
      .on(t.hadithId, t.language, t.translator, t.sourceReference)
      .nullsNotDistinct(),
    check("translations_language_not_blank", notBlank(t.language)),
    check("translations_translated_text_not_blank", notBlank(t.translatedText)),
  ],
);
