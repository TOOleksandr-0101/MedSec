import { mkdirSync } from "node:fs";
import path from "node:path";
import { DatabaseSync, type SQLInputValue } from "node:sqlite";
import { SCHEMA_SQL } from "./schema.js";

export type DB = DatabaseSync;
export type Params = Record<string, SQLInputValue>;

/** Open (or create) the SQLite database and apply the schema. Use ":memory:" in tests. */
export function openDatabase(databasePath: string): DB {
  if (databasePath !== ":memory:") mkdirSync(path.dirname(databasePath), { recursive: true });
  const db = new DatabaseSync(databasePath);
  db.exec("PRAGMA journal_mode = WAL;");
  db.exec(SCHEMA_SQL);
  return db;
}

/** Run fn inside a write transaction (BEGIN IMMEDIATE serializes concurrent writers). */
export function transaction<T>(db: DB, fn: () => T): T {
  db.exec("BEGIN IMMEDIATE");
  try {
    const result = fn();
    db.exec("COMMIT");
    return result;
  } catch (err) {
    db.exec("ROLLBACK");
    throw err;
  }
}

/** Typed helpers. node:sqlite binds named parameters written as $name in SQL. */
export function getOne<T>(db: DB, sql: string, params: Params = {}): T | undefined {
  return db.prepare(sql).get(params) as T | undefined;
}

export function getAll<T>(db: DB, sql: string, params: Params = {}): T[] {
  return db.prepare(sql).all(params) as T[];
}

export function run(db: DB, sql: string, params: Params = {}): void {
  db.prepare(sql).run(params);
}
