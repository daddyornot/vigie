import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import type { Db, Statement } from '../store/db.ts';

const MIGRATIONS = join(import.meta.dirname, '../../migrations');

export const migrations = (): string[] =>
  readdirSync(MIGRATIONS)
    .filter((f) => f.endsWith('.sql'))
    .sort()
    .map((f) => readFileSync(join(MIGRATIONS, f), 'utf8'));

/** Base en mémoire, pour la démonstration et les tests. */
export function sqlite(): Db {
  const db = new DatabaseSync(':memory:');
  for (const sql of migrations()) db.exec(sql);
  return {
    async all<T>(...[sql, ...params]: Statement) {
      return db.prepare(sql).all(...params) as T[];
    },
    async write(...statements) {
      db.exec('BEGIN');
      try {
        for (const [sql, ...params] of statements) db.prepare(sql).run(...params);
        db.exec('COMMIT');
      } catch (e) {
        db.exec('ROLLBACK');
        throw e;
      }
    },
  };
}
