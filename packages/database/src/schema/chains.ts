import { sql } from "drizzle-orm";
import {
  check,
  doublePrecision,
  foreignKey,
  index,
  integer,
  jsonb,
  pgTable,
  text,
  unique,
} from "drizzle-orm/pg-core";
import {
  RELATIONSHIP_TYPES,
  RESOLUTION_STATUSES,
  REVIEW_STATUSES,
  VERIFICATION_STATUSES,
} from "./enums.js";
import { hadiths } from "./hadiths.js";
import { foreignId, notBlank, oneOf, primaryId, timestamps, unitInterval } from "./helpers.js";
import { narrators } from "./narrators.js";
import { dataSources } from "./sources.js";

export const chains = pgTable(
  "chains",
  {
    id: primaryId(),
    hadithId: foreignId("hadith_id")
      .notNull()
      .references(() => hadiths.id, { onDelete: "cascade" }),
    sourceId: foreignId("source_id")
      .notNull()
      .references(() => dataSources.id, { onDelete: "restrict" }),
    /**
     * Identifies the chain within its hadith and source so re-imports update it in place. Use the
     * source's own chain identifier, or the chain's ordinal in the source text if it has none.
     */
    sourceChainId: text("source_chain_id").notNull(),
    /** Verbatim source text; null when the source only supplies structured narrators. */
    originalChainText: text("original_chain_text"),
    /** For example `structured_source_field` or `experimental_text_parser`. */
    extractionMethod: text("extraction_method").notNull(),
    extractionConfidence: doublePrecision("extraction_confidence"),
    verificationStatus: text("verification_status", { enum: VERIFICATION_STATUSES })
      .notNull()
      .default("unverified"),
    ...timestamps(),
  },
  (t) => [
    // Leads with hadith_id, so it also serves lookups by hadith.
    unique("chains_hadith_source_chain_unique").on(t.hadithId, t.sourceId, t.sourceChainId),
    index("chains_source_id_idx").on(t.sourceId),
    check("chains_source_chain_id_not_blank", notBlank(t.sourceChainId)),
    check("chains_extraction_method_not_blank", notBlank(t.extractionMethod)),
    check("chains_extraction_confidence_range", unitInterval(t.extractionConfidence)),
    check("chains_verification_status_valid", oneOf(t.verificationStatus, VERIFICATION_STATUSES)),
  ],
);

/**
 * Ordered narrator mentions. `position` is the only authority for chain order: 0 is the mention
 * nearest the compiler, and each following position is the teacher of the one before it.
 */
export const chainNarrators = pgTable(
  "chain_narrators",
  {
    id: primaryId(),
    chainId: foreignId("chain_id")
      .notNull()
      .references(() => chains.id, { onDelete: "cascade" }),
    position: integer("position").notNull(),
    narratorId: foreignId("narrator_id").references(() => narrators.id, { onDelete: "restrict" }),
    originalName: text("original_name"),
    originalNameArabic: text("original_name_arabic"),
    transmissionTerm: text("transmission_term"),
    resolutionStatus: text("resolution_status", { enum: RESOLUTION_STATUSES })
      .notNull()
      .default("unresolved"),
    extractionConfidence: doublePrecision("extraction_confidence"),
    ...timestamps(),
  },
  (t) => [
    unique("chain_narrators_chain_position_unique").on(t.chainId, t.position),
    index("chain_narrators_narrator_id_idx").on(t.narratorId),
    check("chain_narrators_position_non_negative", sql`${t.position} >= 0`),
    check(
      "chain_narrators_original_name_present",
      sql`btrim(coalesce(${t.originalName}, '')) <> '' or btrim(coalesce(${t.originalNameArabic}, '')) <> ''`,
    ),
    check(
      "chain_narrators_resolution_status_valid",
      oneOf(t.resolutionStatus, RESOLUTION_STATUSES),
    ),
    // A mention is linked to a canonical narrator exactly when it is resolved.
    check(
      "chain_narrators_resolved_iff_linked",
      sql`(${t.resolutionStatus} = 'resolved') = (${t.narratorId} is not null)`,
    ),
    check("chain_narrators_extraction_confidence_range", unitInterval(t.extractionConfidence)),
  ],
);

/**
 * Directed edges derived from adjacent resolved mentions. The source narrator is the student and
 * the target narrator is the teacher they transmitted from.
 */
export const transmissionEdges = pgTable(
  "transmission_edges",
  {
    id: primaryId(),
    sourceNarratorId: foreignId("source_narrator_id")
      .notNull()
      .references(() => narrators.id, { onDelete: "restrict" }),
    targetNarratorId: foreignId("target_narrator_id")
      .notNull()
      .references(() => narrators.id, { onDelete: "restrict" }),
    relationshipType: text("relationship_type", { enum: RELATIONSHIP_TYPES })
      .notNull()
      .default("TRANSMITTED_FROM"),
    chainId: foreignId("chain_id")
      .notNull()
      .references(() => chains.id, { onDelete: "cascade" }),
    evidenceReference: text("evidence_reference").notNull(),
    verificationStatus: text("verification_status", { enum: VERIFICATION_STATUSES })
      .notNull()
      .default("unverified"),
    ...timestamps(),
  },
  (t) => [
    // Leads with chain_id, so it also serves lookups by chain.
    unique("transmission_edges_chain_narrators_type_unique").on(
      t.chainId,
      t.sourceNarratorId,
      t.targetNarratorId,
      t.relationshipType,
    ),
    index("transmission_edges_source_target_idx").on(t.sourceNarratorId, t.targetNarratorId),
    index("transmission_edges_target_narrator_id_idx").on(t.targetNarratorId),
    check(
      "transmission_edges_distinct_narrators",
      sql`${t.sourceNarratorId} <> ${t.targetNarratorId}`,
    ),
    check("transmission_edges_evidence_reference_not_blank", notBlank(t.evidenceReference)),
    check(
      "transmission_edges_relationship_type_valid",
      oneOf(t.relationshipType, RELATIONSHIP_TYPES),
    ),
    check(
      "transmission_edges_verification_status_valid",
      oneOf(t.verificationStatus, VERIFICATION_STATUSES),
    ),
  ],
);

export const narratorIdentityCandidates = pgTable(
  "narrator_identity_candidates",
  {
    id: primaryId(),
    /** The `chain_narrators` mention this candidate could resolve. */
    mentionReference: foreignId("mention_reference").notNull(),
    candidateNarratorId: foreignId("candidate_narrator_id").notNull(),
    matchingScore: doublePrecision("matching_score").notNull(),
    matchingReasons: jsonb("matching_reasons").$type<string[]>().notNull().default([]),
    reviewStatus: text("review_status", { enum: REVIEW_STATUSES }).notNull().default("pending"),
    ...timestamps(),
  },
  (t) => [
    // Named explicitly: the generated names exceed PostgreSQL's 63-character limit.
    foreignKey({
      name: "narrator_identity_candidates_mention_fk",
      columns: [t.mentionReference],
      foreignColumns: [chainNarrators.id],
    }).onDelete("cascade"),
    foreignKey({
      name: "narrator_identity_candidates_narrator_fk",
      columns: [t.candidateNarratorId],
      foreignColumns: [narrators.id],
    }).onDelete("cascade"),
    unique("narrator_identity_candidates_mention_candidate_unique").on(
      t.mentionReference,
      t.candidateNarratorId,
    ),
    index("narrator_identity_candidates_candidate_narrator_id_idx").on(t.candidateNarratorId),
    index("narrator_identity_candidates_review_status_idx").on(t.reviewStatus),
    check("narrator_identity_candidates_matching_score_range", unitInterval(t.matchingScore)),
    check(
      "narrator_identity_candidates_reasons_is_array",
      sql`jsonb_typeof(${t.matchingReasons}) = 'array'`,
    ),
    check(
      "narrator_identity_candidates_review_status_valid",
      oneOf(t.reviewStatus, REVIEW_STATUSES),
    ),
  ],
);
