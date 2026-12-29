import type { Db, Statement } from '../store/db.ts';

export function d1(database: D1Database): Db {
  const prepare = ([sql, ...params]: Statement) => database.prepare(sql).bind(...params);
  return {
    async all<T>(...statement: Statement) {
      return (await prepare(statement).all<T>()).results;
    },
    async write(...statements) {
      await database.batch(statements.map(prepare));
    },
  };
}
