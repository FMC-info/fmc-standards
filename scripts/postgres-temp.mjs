// A throwaway PostgreSQL in Docker for checks that must run on the production database engine:
// fmc-check --postgres (X23, the Django tests) and migration-roundtrip.mjs (fmc:migrator).
// The version is the one written in PROGETTO.md ("- PostgreSQL in produzione: 19"), else DEFAULT_POSTGRES.
// The project's config/settings/test.py reads DB_ENGINE and the DB_* values (D55): the real .env
// and the development database are never involved.

import path from 'node:path';
import { existsSync, readFileSync } from 'node:fs';
import { run } from './lib.mjs';

/**
 * Where fmc-check writes the outcome of its last run, read by branch-close-check.mjs: inside the
 * git folder (.git/fmc-check-last.json), so git never shows it as a change and no .gitignore
 * entry is needed. null outside a git repository.
 */
export function fmcCheckRecordPath(root) {
  const result = run('git', ['rev-parse', '--git-path', 'fmc-check-last.json'], { cwd: root });
  return result.ok ? path.resolve(root, result.output.trim()) : null;
}

/** PostgreSQL major version of the production server, for a project that does not write its own. */
export const DEFAULT_POSTGRES = '19';

export const PG = { user: 'fmc', password: 'fmc-check-not-a-real-password', db: 'fmc' };

/**
 * PostgreSQL major version written in PROGETTO.md ("- PostgreSQL in produzione: 19"), or null when
 * the project does not declare PostgreSQL in production. Then closing a branch needs
 * fmc-check --postgres green (Q26): SQLite in memory does not catch every database error.
 */
export function postgresInProduction(root) {
  const file = path.join(root, 'PROGETTO.md');
  const text = existsSync(file) ? readFileSync(file, 'utf8') : '';
  return text.match(/^- PostgreSQL in produzione:\s*(\d+)/m)?.[1] || null;
}

/** PostgreSQL major version used in production, from PROGETTO.md (DEFAULT_POSTGRES when it is not written). */
export function postgresVersion(root) {
  return postgresInProduction(root) || DEFAULT_POSTGRES;
}

/**
 * Start the container and wait until it accepts connections (the image restarts once after init).
 * Returns { id, image, port } or { skip: reason }.
 */
export function startTempPostgres(root) {
  if (!existsSync(path.join(root, 'django', 'config', 'settings', 'test.py'))) {
    return { skip: 'no config/settings/test.py: the test settings choose PostgreSQL from DB_ENGINE (D55)' };
  }
  const image = `postgres:${postgresVersion(root)}`;
  const started = run('docker', ['run', '-d', '--rm', '-e', `POSTGRES_USER=${PG.user}`, '-e', `POSTGRES_PASSWORD=${PG.password}`, '-e', `POSTGRES_DB=${PG.db}`, '-p', '127.0.0.1::5432', image]);
  if (started.missing) return { skip: 'docker not found' };
  if (!started.ok) return { skip: `docker could not start ${image}: ${started.output.split(/\r?\n/).at(-1)}` };
  const id = started.stdout.trim();
  const port = run('docker', ['port', id, '5432/tcp']).stdout.trim().split(/\r?\n/)[0]?.split(':').pop();
  for (let i = 0; i < 90; i++) {
    if (run('docker', ['exec', id, 'psql', '-h', '127.0.0.1', '-U', PG.user, '-d', PG.db, '-c', 'select 1']).ok) return { id, image, port };
    Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 1000);
  }
  run('docker', ['stop', id]);
  return { skip: `${image} did not accept connections within 90 seconds` };
}

export function stopTempPostgres(postgres) {
  if (postgres?.id) run('docker', ['stop', postgres.id]);
}

/** Environment that points config/settings/test.py at the container. */
export function postgresEnv(postgres) {
  return { DB_ENGINE: 'postgres', DB_NAME: PG.db, DB_USER: PG.user, DB_PASSWORD: PG.password, DB_HOST: '127.0.0.1', DB_PORT: postgres.port };
}
