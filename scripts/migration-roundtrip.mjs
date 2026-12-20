// Forward and backward test of a migration on a throwaway PostgreSQL (fmc:migrator, Strumenti T18):
//   1. migrate the empty database to the latest state;
//   2. migrate <app> back to the migration before <migration> (or to zero), and check with
//      showmigrations that <migration> is really unapplied;
//   3. migrate <app> forward again.
// The migration before is taken from the migration graph of Django (the dependency of <migration>
// in the same app), not from the file names: a migration replaced by a squashed one (replaces) is
// not in the graph, and "migrate <app> <replaced>" exits 0 without going back (B-25 of bartolomeo).
// With the project's test settings (config/settings/test.py, D55) and the production PostgreSQL
// version (PROGETTO.md, 17 by default): never the development database, never .env.
//
// Usage (from the project root): node migration-roundtrip.mjs <app_label> <migration name> [--json]
//   e.g. node migration-roundtrip.mjs crm 0007_split_codes
// Exit codes: 0 every step passed, 1 a step failed, 2 usage or project error (also a replaced or
// merge migration), 3 PostgreSQL not available (docker missing or not started): say so, do not skip silently.

import path from 'node:path';
import { existsSync, readdirSync } from 'node:fs';
import { pathToFileURL } from 'node:url';
import { djangoTestRun, findPython, run } from './lib.mjs';
import { postgresEnv, startTempPostgres, stopTempPostgres } from './postgres-temp.mjs';

/**
 * Name of the migration before `name` among the migration files of `dir`, "zero" for the first,
 * or null when `name` is not there. Sorted by name, which is the order of the numbers (0001_...).
 * Only a first check that the migration exists, before PostgreSQL starts: the migration to go
 * back to comes from the graph of Django (GRAPH_SCRIPT), which knows about replaces.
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

/**
 * Python run with "manage.py shell -c" on the migrated database: resolves the migration given by
 * the user (full name or prefix) in the migration graph and prints its parent in the same app.
 * App label and name arrive in the environment (FMC_RT_APP, FMC_RT_NAME), never in the code.
 */
export const GRAPH_SCRIPT = [
  'import json, os',
  'from django.db import connection',
  'from django.db.migrations.loader import MigrationLoader',
  'app, name = os.environ["FMC_RT_APP"], os.environ["FMC_RT_NAME"]',
  'loader = MigrationLoader(connection)',
  'out = {}',
  'try:',
  '    key = (app, loader.get_migration_by_prefix(app, name).name)',
  'except Exception as error:',
  '    key = None',
  '    out["error"] = f"migration {name} of {app}: {error}"',
  'if key and key not in loader.graph.nodes:',
  '    by = [k[1] for k, m in loader.disk_migrations.items() if key in (m.replaces or [])]',
  '    out["error"] = f"{key[1]} is replaced by {by[0] if by else \'a squashed migration\'} (replaces): test that one"',
  'elif key:',
  '    parents = sorted(p.key[1] for p in loader.graph.node_map[key].parents if p.key[0] == app)',
  '    out["migration"] = key[1]',
  '    if len(parents) > 1:',
  '        out["error"] = f"{key[1]} is a merge of {\', \'.join(parents)}: no single migration to go back to"',
  '    else:',
  '        out["previous"] = parents[0] if parents else "zero"',
  'print("FMC-MIGRATION-JSON" + json.dumps(out))',
].join('\n');

/** Reads the answer of GRAPH_SCRIPT from the output of manage.py shell. */
export function parseGraph(output) {
  const line = output.split(/\r?\n/).find((l) => l.startsWith('FMC-MIGRATION-JSON'));
  if (!line) return { error: `migration graph not readable:\n${output.split(/\r?\n/).slice(-10).join('\n')}` };
  return JSON.parse(line.slice('FMC-MIGRATION-JSON'.length));
}

/** True when showmigrations <app> lists `name` as not applied ("[ ] name"). */
export function unapplied(output, name) {
  return output.split(/\r?\n/).some((l) => new RegExp(`^\\s*\\[ \\]\\s+${name.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}\\s*$`).test(l));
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
      const step = (stepName, result, ok = result.ok, detail = '') => {
        report.steps.push({ name: stepName, ok, detail: ok ? '' : detail || result.output.split(/\r?\n/).slice(-15).join('\n') });
        if (!ok) code = 1;
        return ok;
      };
      const manage = (...a) => run(python, ['manage.py', ...a, ...settingsArgs], options);
      try {
        if (step('forward to the latest state', manage('migrate', '--noinput'))) {
          const graphRun = run(python, ['manage.py', 'shell', '-c', GRAPH_SCRIPT, ...settingsArgs], { ...options, env: { ...options.env, FMC_RT_APP: label, FMC_RT_NAME: name } });
          const graph = parseGraph(graphRun.output);
          if (graph.error) {
            report.error = graph.error;
            code = 2;
          } else {
            report.migration = graph.migration;
            report.previous = graph.previous;
            const back = `backward: ${label} to ${graph.previous}`;
            if (step(back, manage('migrate', label, graph.previous, '--noinput'))) {
              const shown = manage('showmigrations', label);
              const gone = shown.ok && unapplied(shown.output, graph.migration);
              if (step(`check: ${label} ${graph.migration} is unapplied`, shown, gone, `showmigrations still lists ${graph.migration} as applied:\n${shown.output.split(/\r?\n/).slice(-15).join('\n')}`)) {
                step(`forward again: ${label} to ${graph.migration}`, manage('migrate', label, '--noinput'));
              }
            }
          }
        }
      } finally {
        stopTempPostgres(postgres);
      }
      finish();
    }
  }
}
