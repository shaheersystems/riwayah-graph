import { check, jsonb, pgTable, text, unique } from "drizzle-orm/pg-core";
import { foreignId, notBlank, primaryId, timestamps } from "./helpers.js";

export const dataSources = pgTable(
  "data_sources",
  {
    id: primaryId(),
    name: text("name").notNull(),
    sourceUrl: text("source_url"),
    version: text("version"),
    license: text("license"),
    attribution: text("attribution"),
    checksum: text("checksum"),
    importMetadata: jsonb("import_metadata").$type<Record<string, unknown>>().notNull().default({}),
    ...timestamps(),
  },
  (t) => [
    unique("data_sources_name_version_unique").on(t.name, t.version).nullsNotDistinct(),
    check("data_sources_name_not_blank", notBlank(t.name)),
  ],
);

export const books = pgTable(
  "books",
  {
    id: primaryId(),
    sourceId: foreignId("source_id")
      .notNull()
      .references(() => dataSources.id, { onDelete: "restrict" }),
    /** Book identifier exactly as supplied by the source dataset. */
    sourceBookId: text("source_book_id").notNull(),
    name: text("name").notNull(),
    arabicName: text("arabic_name"),
    slug: text("slug").notNull(),
    collectionMetadata: jsonb("collection_metadata")
      .$type<Record<string, unknown>>()
      .notNull()
      .default({}),
    ...timestamps(),
  },
  (t) => [
    unique("books_source_book_unique").on(t.sourceId, t.sourceBookId),
    unique("books_source_slug_unique").on(t.sourceId, t.slug),
    // Target of the composite FK that keeps a hadith and its book in the same source.
    unique("books_id_source_unique").on(t.id, t.sourceId),
    check("books_source_book_id_not_blank", notBlank(t.sourceBookId)),
    check("books_name_not_blank", notBlank(t.name)),
    check("books_slug_not_blank", notBlank(t.slug)),
  ],
);

export const chapters = pgTable(
  "chapters",
  {
    id: primaryId(),
    bookId: foreignId("book_id")
      .notNull()
      .references(() => books.id, { onDelete: "restrict" }),
    sourceChapterId: text("source_chapter_id").notNull(),
    /** Text because sources use values such as "12a" as well as plain integers. */
    chapterNumber: text("chapter_number"),
    title: text("title"),
    arabicTitle: text("arabic_title"),
    ...timestamps(),
  },
  (t) => [
    unique("chapters_book_source_chapter_unique").on(t.bookId, t.sourceChapterId),
    // Target of the composite FK that keeps a hadith and its chapter in the same book.
    unique("chapters_id_book_unique").on(t.id, t.bookId),
    check("chapters_source_chapter_id_not_blank", notBlank(t.sourceChapterId)),
  ],
);
