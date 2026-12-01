import { readFileSync } from 'node:fs';
import { PGlite } from '@electric-sql/pglite';
import pg from 'pg';

export interface Db {
  query<T>(sql: string, params?: unknown[]): Promise<T[]>;
  tx<T>(fn: (db: Db) => Promise<T>): Promise<T>;
  close(): Promise<void>;
}

export const DEFAULT_SETTINGS_SQL = `INSERT INTO settings (id, tables, devices, open_min, close_min, admin_pin, admin_chat_id)
  VALUES (1, 4, 4, 540, 1260, '1234', NULL) ON CONFLICT DO NOTHING`;

type Queryable = { query: (sql: string, params?: unknown[]) => Promise<{ rows: unknown[] }> };

function queryOf(q: Queryable): Pick<Db, 'query'> {
  return {
    async query<T>(sql: string, params?: unknown[]) {
      return (await q.query(sql, params)).rows as T[];
    },
  };
}

function pgDb(pool: pg.Pool): Db {
  return {
    ...queryOf(pool as unknown as Queryable),
    async tx<T>(fn: (db: Db) => Promise<T>) {
      const client = await pool.connect();
      const txDb: Db = {
        ...queryOf(client as unknown as Queryable),
        tx: (inner) => inner(txDb),
        close: async () => {},
      };
      let broken = false;
      try {
        await client.query('BEGIN');
        const result = await fn(txDb);
        await client.query('COMMIT');
        return result;
      } catch (e) {
        try {
          await client.query('ROLLBACK');
        } catch {
          broken = true;
        }
        throw e;
      } finally {
        client.release(broken ? true : undefined);
      }
    },
    close: () => pool.end(),
  };
}

function pgliteDb(lite: PGlite): Db {
  return {
    ...queryOf(lite as unknown as Queryable),
    tx: (fn) =>
      lite.transaction(async (t) => {
        const txDb: Db = {
          ...queryOf(t as unknown as Queryable),
          tx: (inner) => inner(txDb),
          close: async () => {},
        };
        return fn(txDb);
      }),
    close: () => lite.close(),
  };
}

export async function createDb(opts: { url: string | null; dataDir?: string; memory?: boolean }): Promise<Db> {
  const schema = readFileSync(new URL('./schema.sql', import.meta.url), 'utf8');
  let db: Db;
  if (opts.url) {
    const pool = new pg.Pool({ connectionString: opts.url });
    // Idle connections get dropped by the host (e.g. Neon); without a listener Node would crash.
    pool.on('error', (e) => console.error('pg pool error', e));
    db = pgDb(pool);
    await db.query(schema);
  } else {
    const lite = new PGlite(opts.memory ? 'memory://' : (opts.dataDir ?? '.data'));
    await lite.exec(schema);
    db = pgliteDb(lite);
  }
  await db.query(DEFAULT_SETTINGS_SQL);
  return db;
}
