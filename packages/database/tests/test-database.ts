import { randomUUID } from "node:crypto";
import pg from "pg";
import { expect } from "vitest";
import { createDatabase, resolveDatabaseUrl } from "../src/index.js";

/** Creates a throwaway database on the configured server, so tests never touch development data. */
export async function createTestDatabase() {
  const name = `riwayah_test_${randomUUID().replaceAll("-", "")}`;
  await runOnServer(`create database ${name}`);

  const url = new URL(resolveDatabaseUrl());
  url.pathname = `/${name}`;
  const { db, close } = createDatabase(url.href);
  return {
    db,
    async drop() {
      await close();
      await runOnServer(`drop database ${name} with (force)`);
    },
  };
}

async function runOnServer(statement: string) {
  const client = new pg.Client({ connectionString: resolveDatabaseUrl() });
  try {
    await client.connect();
    await client.query(statement);
  } catch (cause) {
    throw new Error(
      "Database tests need PostgreSQL. Run `docker compose up -d --wait postgres`, or set DATABASE_URL.",
      { cause },
    );
  } finally {
    await client.end();
  }
}

/** Asserts that PostgreSQL itself rejected the write, and that the named constraint did it. */
export async function expectViolation(write: PromiseLike<unknown>, constraint: string) {
  const error = await Promise.resolve(write).then(
    () => undefined,
    (reason: unknown) => reason,
  );
  expect(error, `expected ${constraint} to reject the write`).toBeInstanceOf(Error);
  expect((error as Error).cause).toMatchObject({ constraint });
}
