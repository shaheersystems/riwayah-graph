import { sql } from "drizzle-orm";
import { bigint, check, index, integer, jsonb, pgTable, text, unique } from "drizzle-orm/pg-core";
import { ALIAS_TYPES, IDENTITY_STATUSES } from "./enums.js";
import { createdAt, foreignId, notBlank, oneOf, primaryId, timestamps } from "./helpers.js";
import { dataSources } from "./sources.js";

/**
 * Canonical narrators. Names are deliberately NOT unique: distinct historical individuals share
 * identical names. The only natural key is the identifier a source dataset assigns.
 */
export const narrators = pgTable(
  "narrators",
  {
    id: primaryId(),
    sourceId: foreignId("source_id").references(() => dataSources.id, { onDelete: "restrict" }),
    /** Narrator identifier exactly as supplied by the source dataset, when it has one. */
    sourceRecordId: text("source_record_id"),
    canonicalName: text("canonical_name").notNull(),
    arabicName: text("arabic_name"),
    normalizedArabicName: text("normalized_arabic_name"),
    kunya: text("kunya"),
    nasab: text("nasab"),
    laqab: text("laqab"),
    /** Hijri year (AH); negative values are years before the Hijra. */
    birthYear: integer("birth_year"),
    /** Hijri year (AH); negative values are years before the Hijra. */
    deathYear: integer("death_year"),
    biography: text("biography"),
    identityStatus: text("identity_status", { enum: IDENTITY_STATUSES })
      .notNull()
      .default("provisional"),
    ...timestamps(),
  },
  (t) => [
    unique("narrators_source_record_unique").on(t.sourceId, t.sourceRecordId),
    index("narrators_normalized_arabic_name_idx").on(t.normalizedArabicName),
    check("narrators_canonical_name_not_blank", notBlank(t.canonicalName)),
    check(
      "narrators_source_record_requires_source",
      sql`${t.sourceRecordId} is null or ${t.sourceId} is not null`,
    ),
    check("narrators_life_years_ordered", sql`${t.birthYear} <= ${t.deathYear}`),
    check("narrators_identity_status_valid", oneOf(t.identityStatus, IDENTITY_STATUSES)),
  ],
);

export const narratorAliases = pgTable(
  "narrator_aliases",
  {
    id: primaryId(),
    narratorId: foreignId("narrator_id")
      .notNull()
      .references(() => narrators.id, { onDelete: "cascade" }),
    alias: text("alias").notNull(),
    normalizedAlias: text("normalized_alias").notNull(),
    source: text("source"),
    aliasType: text("alias_type", { enum: ALIAS_TYPES }).notNull(),
    ...timestamps(),
  },
  (t) => [
    // Unique per narrator only: different narrators may share an alias.
    unique("narrator_aliases_narrator_alias_type_unique").on(t.narratorId, t.alias, t.aliasType),
    index("narrator_aliases_normalized_alias_idx").on(t.normalizedAlias),
    check("narrator_aliases_alias_not_blank", notBlank(t.alias)),
    check("narrator_aliases_normalized_alias_not_blank", notBlank(t.normalizedAlias)),
    check("narrator_aliases_alias_type_valid", oneOf(t.aliasType, ALIAS_TYPES)),
  ],
);

/**
 * Append-only record of manual merges. The merged narrator row is kept with
 * `identity_status = 'merged'`; RESTRICT stops it being deleted from under its audit entry.
 */
export const narratorMergeAudit = pgTable(
  "narrator_merge_audit",
  {
    id: primaryId(),
    sourceNarratorId: foreignId("source_narrator_id")
      .notNull()
      .references(() => narrators.id, { onDelete: "restrict" }),
    targetNarratorId: foreignId("target_narrator_id")
      .notNull()
      .references(() => narrators.id, { onDelete: "restrict" }),
    mergedBy: text("merged_by").notNull(),
    reason: text("reason").notNull(),
    affectedChainIds: bigint("affected_chain_ids", { mode: "number" }).array().notNull(),
    /** Every row the merge changes, as it was before the merge. */
    previousSnapshot: jsonb("previous_snapshot").$type<Record<string, unknown>>().notNull(),
    createdAt: createdAt(),
  },
  (t) => [
    index("narrator_merge_audit_source_narrator_id_idx").on(t.sourceNarratorId),
    index("narrator_merge_audit_target_narrator_id_idx").on(t.targetNarratorId),
    check(
      "narrator_merge_audit_distinct_narrators",
      sql`${t.sourceNarratorId} <> ${t.targetNarratorId}`,
    ),
    check("narrator_merge_audit_merged_by_not_blank", notBlank(t.mergedBy)),
    check("narrator_merge_audit_reason_not_blank", notBlank(t.reason)),
    check(
      "narrator_merge_audit_snapshot_is_object",
      sql`jsonb_typeof(${t.previousSnapshot}) = 'object'`,
    ),
  ],
);
