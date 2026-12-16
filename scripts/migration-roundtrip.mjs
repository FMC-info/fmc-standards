// Forward and backward test of a migration on a throwaway PostgreSQL (fmc:migrator, Strumenti T18):
//   1. migrate the empty database to the latest state;
//   2. migrate <app> back to the migration before <migration> (or to zero);
//   3. migrate <app> forward again.
// With the project's test settings (config/settings/test.py, D55) and the production PostgreSQL
// version (PROGETTO.md, 17 by default): never the development database, never .env.
//
// Usage (from the project root): node migration-roundtrip.mjs <app_label> <migration name> [--json]
//   e.g. node migration-roundtrip.mjs crm 0007_split_codes
// Exit codes: 0 the three steps passed, 1 a step failed, 2 usage or project error,
// 3 PostgreSQL not available (docker missing or not started): say so, do not skip silently.

import path from 'node:path';
import { existsSync, readdirSync } from 'node:fs';
import { pathToFileURL } from 'node:url';
import { djangoTestRun, findPython, run } from './lib.mjs';
import { postgresEnv, startTempPostgres, stopTempPostgres } from './postgres-temp.mjs';

/**
 * Name of the migration before `name` among the migration files of `dir`, "zero" for the first,
 * or null when `name` is not there. Sorted by name, which is the order of the numbers (0001_...).
 */
export function previousMigration(dir, name) {
  const files = existsSync(dir)
    ? readdirSync(dir).filter((f) => /^\d{4}_\w+\.py$/.test(f)).map((f) => f.slice(0, -3)).sort()
    : [];
  const target = name.replace(/\.py$/, '');
  const index = files.findIndex((f) => f === target || f.startsWith(`${target}_`) || f.split('_')[0] === target);
  if (index === -1) return null;
  return { migration: files[index], previous: index === 0 ? 'zero' : files[index - 1] };
}

/** migrations/ folder of an app label: django/apps/<label>/migrations, django/<label>/migrations, or nested. */
function migrationsDir(django, label) {
  const direct = [path.join(django, 'apps', label, 'migrations'), path.join(django, label, 'migrations')].find(existsSync);
  if (direct) return direct;
  // Nested apps (apps/system/log): the last part of the folder is the label.
  const stack = [path.join(django, 'apps')];
  while (stack.length) {
    const dir = stack.pop();
    if (!existsSync(dir)) continue;
    for (const entry of readdirSync(dir, { withFileTypes: true })) {
      if (!entry.isDirectory() || entry.name.startsWith('.') || entry.name === 'migrations') continue;
      const full = path.join(dir, entry.name);
      if (entry.name === label && existsSync(path.join(full, 'migrations'))) return path.join(full, 'migrations');
      stack.push(full);
    }
  }
  return null;
}

if (import.meta.url === pathToFileURL(process.argv[1] || '').href) {
  const args = process.argv.slice(2);
  const json = args.includes('--json');
  const [label, name] = args.filter((a) => !a.startsWith('--'));
  const root = process.cwd();
  const django = path.join(root, 'django');
  const report = { app: label, steps: [] };
  let code = 0;

  const finish = () => {
    if (json) process.stdout.write(`${JSON.stringify(report, null, 2)}\n`);
    else {
      const out = report.error ? [`migration-roundtrip: ${report.error}`] : [];
      for (const step of report.steps) out.push(`${step.ok ? 'PASS' : 'FAIL'} ${step.name}${step.ok ? '' : `\n${step.detail}`}`);
      if (!report.error) out.push(`migration-roundtrip: ${code ? 'failed' : 'ok'} (${report.image})`);
      process.stdout.write(`${out.join('\n')}\n`);
    }
    process.exitCode = code;
  };

  const dir = label && migrationsDir(django, label);
  const found = dir && name ? previousMigration(dir, name) : null;
  if (!label || !name) {
    report.error = 'Usage: node migration-roundtrip.mjs <app_label> <migration name> [--json]';
    code = 2;
    finish();
  } else if (!existsSync(path.join(django, 'manage.py'))) {
    report.error = 'no django/manage.py: run it from the project root';
    code = 2;
    finish();
  } else if (!found) {
    report.error = `migration ${name} not found in the migrations of ${label}`;
    code = 2;
    finish();
  } else {
    const postgres = startTempPostgres(root);
    if (postgres.skip) {
      report.error = `PostgreSQL not available: ${postgres.skip}. The forward and backward test was NOT run.`;
      code = 3;
      finish();
    } else {
      report.image = postgres.image;
      const python = findPython(root);
      const { args: settingsArgs, env } = djangoTestRun(root);
      const options = { cwd: django, env: { ...process.env, ...env, ...postgresEnv(postgres) } };
      const steps = [
        ['forward to the latest state', ['manage.py', 'migrate', '--noinput', ...settingsArgs]],
        [`backward: ${label} to ${found.previous}`, ['manage.py', 'migrate', label, found.previous, '--noinput', ...settingsArgs]],
        [`forward again: ${label} to ${found.migration}`, ['manage.py', 'migrate', label, '--noinput', ...settingsArgs]],
      ];
      try {
        for (const [stepName, stepArgs] of steps) {
          const result = run(python, stepArgs, options);
          report.steps.push({ name: stepName, ok: result.ok, detail: result.ok ? '' : result.output.split(/\r?\n/).slice(-15).join('\n') });
          if (!result.ok) {
            code = 1;
            break;
          }
        }
      } finally {
        stopTempPostgres(postgres);
      }
      finish();
    }
  }
}
