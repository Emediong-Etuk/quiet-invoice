import { readdir, readFile } from 'node:fs/promises';
import pg from 'pg';

if (!process.env.DATABASE_URL) throw new Error('DATABASE_URL is not set');
const db = new pg.Client({ connectionString: process.env.DATABASE_URL });
await db.connect();
try {
  await db.query('SELECT pg_advisory_lock(727001)');
  await db.query('CREATE TABLE IF NOT EXISTS migrations (name text PRIMARY KEY, at timestamptz NOT NULL DEFAULT now())');
  const done = new Set((await db.query('SELECT name FROM migrations')).rows.map((r) => r.name));
  const dir = new URL('../migrations/', import.meta.url);
  for (const name of (await readdir(dir)).filter((f) => f.endsWith('.sql')).sort()) {
    if (done.has(name)) continue;
    await db.query('BEGIN');
    await db.query(await readFile(new URL(name, dir), 'utf8'));
    await db.query('INSERT INTO migrations (name) VALUES ($1)', [name]);
    await db.query('COMMIT');
    console.log(`applied ${name}`);
  }
} finally {
  await db.end();
}
