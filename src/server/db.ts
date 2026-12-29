import pg from 'pg';
import { config } from './config';

const g = globalThis as unknown as { __qi_pool?: pg.Pool };
export const pool = () => (g.__qi_pool ??= new pg.Pool({ connectionString: config().DATABASE_URL, max: 10 }));
export type Db = Pick<pg.PoolClient, 'query'>;

export async function tx<T>(fn: (db: Db) => Promise<T>): Promise<T> {
  const c = await pool().connect();
  try {
    await c.query('BEGIN');
    const out = await fn(c);
    await c.query('COMMIT');
    return out;
  } catch (e) {
    await c.query('ROLLBACK').catch(() => {});
    throw e;
  } finally {
    c.release();
  }
}
