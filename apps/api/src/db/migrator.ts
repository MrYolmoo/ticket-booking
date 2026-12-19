import { readdir, readFile } from 'node:fs/promises';
import path from 'node:path';
import { CompiledQuery, type Kysely } from 'kysely';
import { Migrator, type Migration, type MigrationProvider } from 'kysely/migration';
import type { DB } from './types.js';

// Resolves to apps/api/migrations from both src/db and dist/db.
const MIGRATIONS_DIR = path.join(import.meta.dirname, '../../migrations');

/**
 * Runs plain .sql files, so the constraints that protect inventory can be
 * reviewed as the exact SQL Postgres executes. Forward-only: a mistake is
 * fixed with a new migration, never by editing one that has already run.
 */
class SqlFileMigrationProvider implements MigrationProvider {
  constructor(private readonly directory: string) {}

  async getMigrations(): Promise<Record<string, Migration>> {
    const files = (await readdir(this.directory)).filter((file) => file.endsWith('.sql'));

    const entries = await Promise.all(
      files.map(async (file): Promise<[string, Migration]> => {
        const sql = await readFile(path.join(this.directory, file), 'utf8');
        return [
          path.basename(file, '.sql'),
          {
            up: async (db) => {
              await db.executeQuery(CompiledQuery.raw(sql));
            },
          },
        ];
      }),
    );

    return Object.fromEntries(entries);
  }
}

/** Applies pending migrations and returns their names. Safe to run from several instances at once. */
export async function migrateToLatest(
  db: Kysely<DB>,
  directory = MIGRATIONS_DIR,
): Promise<string[]> {
  const migrator = new Migrator({ db, provider: new SqlFileMigrationProvider(directory) });
  const { error, results = [] } = await migrator.migrateToLatest();

  if (error) {
    const failed = results.find((result) => result.status === 'Error');
    throw new Error(`Migration failed: ${failed?.migrationName ?? 'unknown'}`, { cause: error });
  }

  return results.map((result) => result.migrationName);
}
