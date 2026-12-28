import { type SQL, sql } from "drizzle-orm";
import { type AnyPgColumn, bigint, timestamp } from "drizzle-orm/pg-core";

/** Signed 64-bit integer keys map directly onto the integer node ids HydraDB requires. */
export const primaryId = () =>
  bigint("id", { mode: "number" }).primaryKey().generatedAlwaysAsIdentity();

export const foreignId = (name: string) => bigint(name, { mode: "number" });

export const createdAt = () =>
  timestamp("created_at", { withTimezone: true }).notNull().defaultNow();

/** `updated_at` is refreshed by Drizzle; writers outside Drizzle must set it themselves. */
export const timestamps = () => ({
  createdAt: createdAt(),
  updatedAt: timestamp("updated_at", { withTimezone: true })
    .notNull()
    .defaultNow()
    .$onUpdate(() => new Date()),
});

// CHECK constraints are DDL, so values are inlined instead of bound as parameters.
export const oneOf = (column: AnyPgColumn, values: readonly string[]): SQL =>
  sql`${column} in (${sql.raw(values.map((value) => `'${value}'`).join(", "))})`;

export const notBlank = (column: AnyPgColumn): SQL => sql`btrim(${column}) <> ''`;

export const unitInterval = (column: AnyPgColumn): SQL => sql`${column} between 0 and 1`;
