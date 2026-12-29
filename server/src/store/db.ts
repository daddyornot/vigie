/** Le strict nécessaire d'une base SQLite. Déménager de Cloudflare revient à fournir une autre version de ceci. */
export type Param = string | number | null;
export type Statement = [sql: string, ...params: Param[]];

export interface Db {
  all<T>(...statement: Statement): Promise<T[]>;
  /** Tout passe, ou rien. */
  write(...statements: Statement[]): Promise<void>;
}
