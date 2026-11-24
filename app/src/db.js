import pg from 'pg';
import { readFile, readdir } from 'node:fs/promises';

export const pool = new pg.Pool({ connectionString: process.env.DATABASE_URL });
pool.on('error', (error) => console.error('PostgreSQL connection error:', error.message));

export async function transaction(fn) {
    const db = await pool.connect();
    try {
        await db.query('BEGIN');
        const result = await fn(db);
        await db.query('COMMIT');
        return result;
    } catch (error) {
        await db.query('ROLLBACK');
        throw error;
    } finally {
        db.release();
    }
}

export async function migrate() {
    const dir = new URL('../../db/', import.meta.url);
    await transaction(async (db) => {
        await db.query('SELECT pg_advisory_xact_lock(180321)');
        await db.query('CREATE TABLE IF NOT EXISTS migrations (name text PRIMARY KEY)');
        for (const name of (await readdir(dir)).filter((n) => n.endsWith('.sql')).sort()) {
            if ((await db.query('SELECT 1 FROM migrations WHERE name=$1', [name])).rowCount) continue;
            await db.query(await readFile(new URL(name, dir), 'utf8'));
            await db.query('INSERT INTO migrations(name) VALUES ($1)', [name]);
        }
    });
}
