CREATE TABLE "chain_narrators" (
	"id" bigint PRIMARY KEY GENERATED ALWAYS AS IDENTITY (sequence name "chain_narrators_id_seq" INCREMENT BY 1 MINVALUE 1 MAXVALUE 9223372036854775807 START WITH 1 CACHE 1),
	"chain_id" bigint NOT NULL,
	"position" integer NOT NULL,
	"narrator_id" bigint,
	"original_name" text,
	"original_name_arabic" text,
	"transmission_term" text,
	"resolution_status" text DEFAULT 'unresolved' NOT NULL,
	"extraction_confidence" double precision,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "chain_narrators_chain_position_unique" UNIQUE("chain_id","position"),
	CONSTRAINT "chain_narrators_position_non_negative" CHECK ("chain_narrators"."position" >= 0),
	CONSTRAINT "chain_narrators_original_name_present" CHECK (btrim(coalesce("chain_narrators"."original_name", '')) <> '' or btrim(coalesce("chain_narrators"."original_name_arabic", '')) <> ''),
	CONSTRAINT "chain_narrators_resolution_status_valid" CHECK ("chain_narrators"."resolution_status" in ('resolved', 'unresolved', 'ambiguous')),
	CONSTRAINT "chain_narrators_resolved_iff_linked" CHECK (("chain_narrators"."resolution_status" = 'resolved') = ("chain_narrators"."narrator_id" is not null)),
	CONSTRAINT "chain_narrators_extraction_confidence_range" CHECK ("chain_narrators"."extraction_confidence" between 0 and 1)
);
--> statement-breakpoint
CREATE TABLE "chains" (
	"id" bigint PRIMARY KEY GENERATED ALWAYS AS IDENTITY (sequence name "chains_id_seq" INCREMENT BY 1 MINVALUE 1 MAXVALUE 9223372036854775807 START WITH 1 CACHE 1),
	"hadith_id" bigint NOT NULL,
	"source_id" bigint NOT NULL,
	"source_chain_id" text NOT NULL,
	"original_chain_text" text,
	"extraction_method" text NOT NULL,
	"extraction_confidence" double precision,
	"verification_status" text DEFAULT 'unverified' NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "chains_hadith_source_chain_unique" UNIQUE("hadith_id","source_id","source_chain_id"),
	CONSTRAINT "chains_source_chain_id_not_blank" CHECK (btrim("chains"."source_chain_id") <> ''),
	CONSTRAINT "chains_extraction_method_not_blank" CHECK (btrim("chains"."extraction_method") <> ''),
	CONSTRAINT "chains_extraction_confidence_range" CHECK ("chains"."extraction_confidence" between 0 and 1),
	CONSTRAINT "chains_verification_status_valid" CHECK ("chains"."verification_status" in ('verified', 'unverified', 'unresolved'))
);
--> statement-breakpoint
CREATE TABLE "narrator_identity_candidates" (
	"id" bigint PRIMARY KEY GENERATED ALWAYS AS IDENTITY (sequence name "narrator_identity_candidates_id_seq" INCREMENT BY 1 MINVALUE 1 MAXVALUE 9223372036854775807 START WITH 1 CACHE 1),
	"mention_reference" bigint NOT NULL,
	"candidate_narrator_id" bigint NOT NULL,
	"matching_score" double precision NOT NULL,
	"matching_reasons" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"review_status" text DEFAULT 'pending' NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "narrator_identity_candidates_mention_candidate_unique" UNIQUE("mention_reference","candidate_narrator_id"),
	CONSTRAINT "narrator_identity_candidates_matching_score_range" CHECK ("narrator_identity_candidates"."matching_score" between 0 and 1),
	CONSTRAINT "narrator_identity_candidates_reasons_is_array" CHECK (jsonb_typeof("narrator_identity_candidates"."matching_reasons") = 'array'),
	CONSTRAINT "narrator_identity_candidates_review_status_valid" CHECK ("narrator_identity_candidates"."review_status" in ('pending', 'approved', 'rejected'))
);
--> statement-breakpoint
CREATE TABLE "transmission_edges" (
	"id" bigint PRIMARY KEY GENERATED ALWAYS AS IDENTITY (sequence name "transmission_edges_id_seq" INCREMENT BY 1 MINVALUE 1 MAXVALUE 9223372036854775807 START WITH 1 CACHE 1),
	"source_narrator_id" bigint NOT NULL,
	"target_narrator_id" bigint NOT NULL,
	"relationship_type" text DEFAULT 'TRANSMITTED_FROM' NOT NULL,
	"chain_id" bigint NOT NULL,
	"evidence_reference" text NOT NULL,
	"verification_status" text DEFAULT 'unverified' NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "transmission_edges_chain_narrators_type_unique" UNIQUE("chain_id","source_narrator_id","target_narrator_id","relationship_type"),
	CONSTRAINT "transmission_edges_distinct_narrators" CHECK ("transmission_edges"."source_narrator_id" <> "transmission_edges"."target_narrator_id"),
	CONSTRAINT "transmission_edges_evidence_reference_not_blank" CHECK (btrim("transmission_edges"."evidence_reference") <> ''),
	CONSTRAINT "transmission_edges_relationship_type_valid" CHECK ("transmission_edges"."relationship_type" in ('TRANSMITTED_FROM')),
	CONSTRAINT "transmission_edges_verification_status_valid" CHECK ("transmission_edges"."verification_status" in ('verified', 'unverified', 'unresolved'))
);
--> statement-breakpoint
CREATE TABLE "hadiths" (
	"id" bigint PRIMARY KEY GENERATED ALWAYS AS IDENTITY (sequence name "hadiths_id_seq" INCREMENT BY 1 MINVALUE 1 MAXVALUE 9223372036854775807 START WITH 1 CACHE 1),
	"source_id" bigint NOT NULL,
	"book_id" bigint NOT NULL,
	"chapter_id" bigint,
	"source_hadith_id" text NOT NULL,
	"arabic_text" text NOT NULL,
	"original_english_text" text,
	"source_metadata" jsonb DEFAULT '{}'::jsonb NOT NULL,
	"import_status" text DEFAULT 'pending' NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "hadiths_source_book_hadith_unique" UNIQUE("source_id","book_id","source_hadith_id"),
	CONSTRAINT "hadiths_source_hadith_id_not_blank" CHECK (btrim("hadiths"."source_hadith_id") <> ''),
	CONSTRAINT "hadiths_arabic_text_not_blank" CHECK (btrim("hadiths"."arabic_text") <> ''),
	CONSTRAINT "hadiths_import_status_valid" CHECK ("hadiths"."import_status" in ('pending', 'imported', 'flagged'))
);
--> statement-breakpoint
CREATE TABLE "translations" (
	"id" bigint PRIMARY KEY GENERATED ALWAYS AS IDENTITY (sequence name "translations_id_seq" INCREMENT BY 1 MINVALUE 1 MAXVALUE 9223372036854775807 START WITH 1 CACHE 1),
	"hadith_id" bigint NOT NULL,
	"language" text NOT NULL,
	"translator" text,
	"narrator_text" text,
	"translated_text" text NOT NULL,
	"source_reference" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "translations_hadith_language_translator_reference_unique" UNIQUE NULLS NOT DISTINCT("hadith_id","language","translator","source_reference"),
	CONSTRAINT "translations_language_not_blank" CHECK (btrim("translations"."language") <> ''),
	CONSTRAINT "translations_translated_text_not_blank" CHECK (btrim("translations"."translated_text") <> '')
);
--> statement-breakpoint
CREATE TABLE "narrator_aliases" (
	"id" bigint PRIMARY KEY GENERATED ALWAYS AS IDENTITY (sequence name "narrator_aliases_id_seq" INCREMENT BY 1 MINVALUE 1 MAXVALUE 9223372036854775807 START WITH 1 CACHE 1),
	"narrator_id" bigint NOT NULL,
	"alias" text NOT NULL,
	"normalized_alias" text NOT NULL,
	"source" text,
	"alias_type" text NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "narrator_aliases_narrator_alias_type_unique" UNIQUE("narrator_id","alias","alias_type"),
	CONSTRAINT "narrator_aliases_alias_not_blank" CHECK (btrim("narrator_aliases"."alias") <> ''),
	CONSTRAINT "narrator_aliases_normalized_alias_not_blank" CHECK (btrim("narrator_aliases"."normalized_alias") <> ''),
	CONSTRAINT "narrator_aliases_alias_type_valid" CHECK ("narrator_aliases"."alias_type" in ('kunya', 'nasab', 'laqab', 'ism', 'variant'))
);
--> statement-breakpoint
CREATE TABLE "narrator_merge_audit" (
	"id" bigint PRIMARY KEY GENERATED ALWAYS AS IDENTITY (sequence name "narrator_merge_audit_id_seq" INCREMENT BY 1 MINVALUE 1 MAXVALUE 9223372036854775807 START WITH 1 CACHE 1),
	"source_narrator_id" bigint NOT NULL,
	"target_narrator_id" bigint NOT NULL,
	"merged_by" text NOT NULL,
	"reason" text NOT NULL,
	"affected_chain_ids" bigint[] NOT NULL,
	"previous_snapshot" jsonb NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "narrator_merge_audit_distinct_narrators" CHECK ("narrator_merge_audit"."source_narrator_id" <> "narrator_merge_audit"."target_narrator_id"),
	CONSTRAINT "narrator_merge_audit_merged_by_not_blank" CHECK (btrim("narrator_merge_audit"."merged_by") <> ''),
	CONSTRAINT "narrator_merge_audit_reason_not_blank" CHECK (btrim("narrator_merge_audit"."reason") <> ''),
	CONSTRAINT "narrator_merge_audit_snapshot_is_object" CHECK (jsonb_typeof("narrator_merge_audit"."previous_snapshot") = 'object')
);
--> statement-breakpoint
CREATE TABLE "narrators" (
	"id" bigint PRIMARY KEY GENERATED ALWAYS AS IDENTITY (sequence name "narrators_id_seq" INCREMENT BY 1 MINVALUE 1 MAXVALUE 9223372036854775807 START WITH 1 CACHE 1),
	"source_id" bigint,
	"source_record_id" text,
	"canonical_name" text NOT NULL,
	"arabic_name" text,
	"normalized_arabic_name" text,
	"kunya" text,
	"nasab" text,
	"laqab" text,
	"birth_year" integer,
	"death_year" integer,
	"biography" text,
	"identity_status" text DEFAULT 'provisional' NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "narrators_source_record_unique" UNIQUE("source_id","source_record_id"),
	CONSTRAINT "narrators_canonical_name_not_blank" CHECK (btrim("narrators"."canonical_name") <> ''),
	CONSTRAINT "narrators_source_record_requires_source" CHECK ("narrators"."source_record_id" is null or "narrators"."source_id" is not null),
	CONSTRAINT "narrators_life_years_ordered" CHECK ("narrators"."birth_year" <= "narrators"."death_year"),
	CONSTRAINT "narrators_identity_status_valid" CHECK ("narrators"."identity_status" in ('verified', 'provisional', 'merged'))
);
--> statement-breakpoint
CREATE TABLE "books" (
	"id" bigint PRIMARY KEY GENERATED ALWAYS AS IDENTITY (sequence name "books_id_seq" INCREMENT BY 1 MINVALUE 1 MAXVALUE 9223372036854775807 START WITH 1 CACHE 1),
	"source_id" bigint NOT NULL,
	"source_book_id" text NOT NULL,
	"name" text NOT NULL,
	"arabic_name" text,
	"slug" text NOT NULL,
	"collection_metadata" jsonb DEFAULT '{}'::jsonb NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "books_source_book_unique" UNIQUE("source_id","source_book_id"),
	CONSTRAINT "books_source_slug_unique" UNIQUE("source_id","slug"),
	CONSTRAINT "books_id_source_unique" UNIQUE("id","source_id"),
	CONSTRAINT "books_source_book_id_not_blank" CHECK (btrim("books"."source_book_id") <> ''),
	CONSTRAINT "books_name_not_blank" CHECK (btrim("books"."name") <> ''),
	CONSTRAINT "books_slug_not_blank" CHECK (btrim("books"."slug") <> '')
);
--> statement-breakpoint
CREATE TABLE "chapters" (
	"id" bigint PRIMARY KEY GENERATED ALWAYS AS IDENTITY (sequence name "chapters_id_seq" INCREMENT BY 1 MINVALUE 1 MAXVALUE 9223372036854775807 START WITH 1 CACHE 1),
	"book_id" bigint NOT NULL,
	"source_chapter_id" text NOT NULL,
	"chapter_number" text,
	"title" text,
	"arabic_title" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "chapters_book_source_chapter_unique" UNIQUE("book_id","source_chapter_id"),
	CONSTRAINT "chapters_id_book_unique" UNIQUE("id","book_id"),
	CONSTRAINT "chapters_source_chapter_id_not_blank" CHECK (btrim("chapters"."source_chapter_id") <> '')
);
--> statement-breakpoint
CREATE TABLE "data_sources" (
	"id" bigint PRIMARY KEY GENERATED ALWAYS AS IDENTITY (sequence name "data_sources_id_seq" INCREMENT BY 1 MINVALUE 1 MAXVALUE 9223372036854775807 START WITH 1 CACHE 1),
	"name" text NOT NULL,
	"source_url" text,
	"version" text,
	"license" text,
	"attribution" text,
	"checksum" text,
	"import_metadata" jsonb DEFAULT '{}'::jsonb NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "data_sources_name_version_unique" UNIQUE NULLS NOT DISTINCT("name","version"),
	CONSTRAINT "data_sources_name_not_blank" CHECK (btrim("data_sources"."name") <> '')
);
--> statement-breakpoint
ALTER TABLE "chain_narrators" ADD CONSTRAINT "chain_narrators_chain_id_chains_id_fk" FOREIGN KEY ("chain_id") REFERENCES "public"."chains"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "chain_narrators" ADD CONSTRAINT "chain_narrators_narrator_id_narrators_id_fk" FOREIGN KEY ("narrator_id") REFERENCES "public"."narrators"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "chains" ADD CONSTRAINT "chains_hadith_id_hadiths_id_fk" FOREIGN KEY ("hadith_id") REFERENCES "public"."hadiths"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "chains" ADD CONSTRAINT "chains_source_id_data_sources_id_fk" FOREIGN KEY ("source_id") REFERENCES "public"."data_sources"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "narrator_identity_candidates" ADD CONSTRAINT "narrator_identity_candidates_mention_fk" FOREIGN KEY ("mention_reference") REFERENCES "public"."chain_narrators"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "narrator_identity_candidates" ADD CONSTRAINT "narrator_identity_candidates_narrator_fk" FOREIGN KEY ("candidate_narrator_id") REFERENCES "public"."narrators"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "transmission_edges" ADD CONSTRAINT "transmission_edges_source_narrator_id_narrators_id_fk" FOREIGN KEY ("source_narrator_id") REFERENCES "public"."narrators"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "transmission_edges" ADD CONSTRAINT "transmission_edges_target_narrator_id_narrators_id_fk" FOREIGN KEY ("target_narrator_id") REFERENCES "public"."narrators"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "transmission_edges" ADD CONSTRAINT "transmission_edges_chain_id_chains_id_fk" FOREIGN KEY ("chain_id") REFERENCES "public"."chains"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "hadiths" ADD CONSTRAINT "hadiths_source_id_data_sources_id_fk" FOREIGN KEY ("source_id") REFERENCES "public"."data_sources"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "hadiths" ADD CONSTRAINT "hadiths_book_source_fk" FOREIGN KEY ("book_id","source_id") REFERENCES "public"."books"("id","source_id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "hadiths" ADD CONSTRAINT "hadiths_chapter_book_fk" FOREIGN KEY ("chapter_id","book_id") REFERENCES "public"."chapters"("id","book_id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "translations" ADD CONSTRAINT "translations_hadith_id_hadiths_id_fk" FOREIGN KEY ("hadith_id") REFERENCES "public"."hadiths"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "narrator_aliases" ADD CONSTRAINT "narrator_aliases_narrator_id_narrators_id_fk" FOREIGN KEY ("narrator_id") REFERENCES "public"."narrators"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "narrator_merge_audit" ADD CONSTRAINT "narrator_merge_audit_source_narrator_id_narrators_id_fk" FOREIGN KEY ("source_narrator_id") REFERENCES "public"."narrators"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "narrator_merge_audit" ADD CONSTRAINT "narrator_merge_audit_target_narrator_id_narrators_id_fk" FOREIGN KEY ("target_narrator_id") REFERENCES "public"."narrators"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "narrators" ADD CONSTRAINT "narrators_source_id_data_sources_id_fk" FOREIGN KEY ("source_id") REFERENCES "public"."data_sources"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "books" ADD CONSTRAINT "books_source_id_data_sources_id_fk" FOREIGN KEY ("source_id") REFERENCES "public"."data_sources"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "chapters" ADD CONSTRAINT "chapters_book_id_books_id_fk" FOREIGN KEY ("book_id") REFERENCES "public"."books"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "chain_narrators_narrator_id_idx" ON "chain_narrators" USING btree ("narrator_id");--> statement-breakpoint
CREATE INDEX "chains_source_id_idx" ON "chains" USING btree ("source_id");--> statement-breakpoint
CREATE INDEX "narrator_identity_candidates_candidate_narrator_id_idx" ON "narrator_identity_candidates" USING btree ("candidate_narrator_id");--> statement-breakpoint
CREATE INDEX "narrator_identity_candidates_review_status_idx" ON "narrator_identity_candidates" USING btree ("review_status");--> statement-breakpoint
CREATE INDEX "transmission_edges_source_target_idx" ON "transmission_edges" USING btree ("source_narrator_id","target_narrator_id");--> statement-breakpoint
CREATE INDEX "transmission_edges_target_narrator_id_idx" ON "transmission_edges" USING btree ("target_narrator_id");--> statement-breakpoint
CREATE INDEX "hadiths_source_hadith_idx" ON "hadiths" USING btree ("source_id","source_hadith_id");--> statement-breakpoint
CREATE INDEX "hadiths_book_id_idx" ON "hadiths" USING btree ("book_id");--> statement-breakpoint
CREATE INDEX "hadiths_chapter_id_idx" ON "hadiths" USING btree ("chapter_id");--> statement-breakpoint
CREATE INDEX "narrator_aliases_normalized_alias_idx" ON "narrator_aliases" USING btree ("normalized_alias");--> statement-breakpoint
CREATE INDEX "narrator_merge_audit_source_narrator_id_idx" ON "narrator_merge_audit" USING btree ("source_narrator_id");--> statement-breakpoint
CREATE INDEX "narrator_merge_audit_target_narrator_id_idx" ON "narrator_merge_audit" USING btree ("target_narrator_id");--> statement-breakpoint
CREATE INDEX "narrators_normalized_arabic_name_idx" ON "narrators" USING btree ("normalized_arabic_name");