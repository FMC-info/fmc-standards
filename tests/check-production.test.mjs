// Tests of check-production.mjs, release-facts.mjs, rehearsal.mjs and the entrypoint model.
// Run on Linux and Windows by .github/workflows/test.yml; locally: node --test tests/check-production.test.mjs

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import os, { tmpdir } from 'node:os';
import path from 'node:path';
import { goodDockerfile, isWindows, makeProject, scripts, write } from './helpers.mjs';

function checkProduction(root, extraArgs = []) {
  const res = spawnSync(process.execPath, [path.join(scripts, 'check-production.mjs'), '--json', ...extraArgs], { cwd: root, encoding: 'utf8' });
  return { status: res.status, report: JSON.parse(res.stdout) };
}

const goodNginx = [
  '# $request and $proxy_add_x_forwarded_for in a comment are fine',
  "log_format site_noquery '$remote_addr [$time_local] \"$request_method $uri $server_protocol\" $status';",
  'server {',
  '    location /api/ { proxy_set_header X-Forwarded-For $remote_addr; }',
  '}',
  '',
].join('\n');

const goodFrontendDockerfile = 'FROM node:24 AS builder\nRUN npm ci\nFROM alpine:3.24\nARG REVISION\nLABEL org.opencontainers.image.revision=$REVISION\nCOPY --from=builder /app/dist /frontend\nCMD ["sh", "-c", "find /output -mindepth 1 -delete && cp -r /frontend/. /output/"]\n';

test('check-production accepts a correct production configuration (X18)', () => {
  const root = makeProject({
    'NGINX.CONF': goodNginx,
    'django/manage.py': '',
    'django/Dockerfile': goodDockerfile,
    'django/.dockerignore': '__pycache__/\n.env\n',
    'angular/Dockerfile': goodFrontendDockerfile,
    'angular/.dockerignore': 'node_modules/\n**/*.env\n',
    '.github/workflows/ci.yml': 'jobs:\n  test:\n    runs-on: ubuntu-latest\n',
    'deploy/compose.yml': 'services:\n  site-backend:\n    image: ghcr.io/fmc-info/site-backend:${IMAGE_TAG}\n',
  });
  const { status, report } = checkProduction(root, ['--no-deploy-check']);
  assert.equal(status, 0, JSON.stringify(report));
  assert.deepEqual(report.findings, []);
});

test('check-production finds the forbidden nginx variables, a root backend and a .env in the image (X18)', () => {
  const root = makeProject({
    'nginx.conf': [
      "log_format bad '$remote_addr \"$request\" $http_referer'",
      "               ' $args';",
      'location / { proxy_set_header X-Forwarded-For $proxy_add_x_forwarded_for; }',
      '',
    ].join('\n'),
    'django/manage.py': '',
    'django/Dockerfile': 'FROM python:3.14-slim AS build\nUSER app\nFROM python:3.14-slim\nRUN true\n',
    'django/.dockerignore': '.env\n!.env\n',
    'angular/Dockerfile': 'FROM node:24\n',
  });
  const { status, report } = checkProduction(root, ['--no-deploy-check']);
  assert.equal(status, 1);
  const found = report.findings.map((f) => `${f.rule}:${f.file}:${f.line}:${f.message.split(' ').slice(0, 3).join(' ')}`).sort();
  assert.deepEqual(found, [
    'P02:django/Dockerfile:3:The last stage',
    'P05:angular/Dockerfile:1:The last stage',
    'P05:django/Dockerfile:3:The last stage',
    'P07:angular/.dockerignore:1:Missing: without it',
    'P07:django/.dockerignore:1:It does not',
    'P14:nginx.conf:1:log_format writes $args:',
    'P14:nginx.conf:1:log_format writes $http_referer:',
    'P14:nginx.conf:1:log_format writes $request:',
    'P14:nginx.conf:3:X-Forwarded-For from $proxy_add_x_forwarded_for:',
  ]);
});

test('check-production: no inline script or handler in index.html, no inlined critical CSS (A23)', () => {
  const angularJson = (production) => JSON.stringify({ projects: { site: { architect: { build: { options: {}, configurations: { production } } } } } }, null, 2);
  const good = makeProject({
    'angular/src/index.html': '<!doctype html>\n<!-- <script>alert(1)</script> in a comment -->\n<script src="x.js"></script>\n<body><app-root></app-root></body>\n',
    'angular/angular.json': angularJson({ optimization: { scripts: true, styles: { minify: true, inlineCritical: false }, fonts: true } }),
  });
  assert.deepEqual(checkProduction(good, ['--no-deploy-check']).report.findings.filter((f) => f.rule === 'A23'), []);
  const bad = makeProject({
    'angular/src/index.html': '<!doctype html>\n<script>window.x = 1;</script>\n<link rel="stylesheet" href="a.css" media="print" onload="this.media=\'all\'">\n',
    'angular/angular.json': angularJson({ outputHashing: 'all' }),
  });
  const found = checkProduction(bad, ['--no-deploy-check']).report.findings.filter((f) => f.rule === 'A23').map((f) => `${f.file}:${f.line}`).sort();
  assert.deepEqual(found, ['angular/angular.json:8', 'angular/src/index.html:2', 'angular/src/index.html:3']);
  // optimization: false (no inlining at all) and styles: false are fine too.
  for (const production of [{ optimization: false }, { optimization: { styles: false } }]) {
    const root = makeProject({ 'angular/angular.json': angularJson(production) });
    assert.deepEqual(checkProduction(root, ['--no-deploy-check']).report.findings.filter((f) => f.rule === 'A23'), [], JSON.stringify(production));
  }
});

test('check-production finds latest images and a frontend copy that leaves old files (P05, P03)', () => {
  const root = makeProject({
    'django/Dockerfile': goodDockerfile,
    'django/.dockerignore': '.env\n',
    'angular/Dockerfile': goodFrontendDockerfile.replace('find /output -mindepth 1 -delete && ', ''),
    'angular/.dockerignore': '.env\n',
    '.github/workflows/release.yml': 'jobs:\n  images:\n    runs-on: ubuntu-latest\n    steps:\n      # never :latest in a comment counts\n      - run: docker push ghcr.io/fmc-info/site-backend:latest\n',
    'compose.yml': 'services:\n  site-frontend:\n    image: ghcr.io/fmc-info/site-frontend:latest\n',
  });
  const { status, report } = checkProduction(root, ['--no-deploy-check']);
  assert.equal(status, 1);
  const found = report.findings.map((f) => `${f.rule}:${f.file}:${f.line}`).sort();
  assert.deepEqual(found, ['P03:angular/Dockerfile:7', 'P05:.github/workflows/release.yml:6', 'P05:compose.yml:3']);
});

test('check-production runs check --deploy with a fake .env from .env.example, never the real one (X18)', () => {
  // A fake decouple and manage.py: manage.py prints what it received and fails like Django on a bad value.
  const root = makeProject({
    'django/decouple.py': [
      'class RepositoryEnv:',
      '    def __init__(self, path):',
      '        self.data = dict(l.split("=", 1) for l in open(path).read().splitlines() if "=" in l)',
      'class Config:',
      '    def __init__(self, repository):',
      '        self.repository = repository',
      '    def __call__(self, key):',
      '        if key not in self.repository.data:',
      '            raise Exception(f"UndefinedValueError: {key} not found. Declare it as envvar or define a default value.")',
      '        return self.repository.data[key]',
      'def config(key):',
      '    return open(".env").read()',
      '',
    ].join('\n'),
    'django/manage.py': [
      'import os, sys',
      'import decouple',
      'assert sys.argv[1:] == ["check", "--deploy", "--fail-level", "WARNING"], sys.argv',
      'assert os.environ["DJANGO_SETTINGS_MODULE"] == "config.settings.prod"',
      'cfg = decouple.config',
      'assert len(cfg("SECRET_KEY")) >= 50 and cfg("DEBUG") == "False" and cfg("DB_ENGINE") == ""',
      'assert "real-secret" not in str(cfg.repository.data)',
      'cfg("EMAIL_HOST_USER")',
      'if cfg("SECURE_SSL_REDIRECT") != "True":',
      '    print("?: (security.W008) Your SECURE_SSL_REDIRECT setting is not set to True.")',
      '    print("System check identified 1 issue (0 silenced).")',
      '    sys.exit(1)',
      'print("System check identified no issues (0 silenced).")',
      '',
    ].join('\n'),
    'django/.env': 'SECRET_KEY=real-secret\n',
    'django/.env.example': '# example\nSECRET_KEY=change-me\nDEBUG=True\nSECURE_SSL_REDIRECT=False\n',
  });
  const missing = checkProduction(root);
  assert.equal(missing.status, 1);
  assert.match(missing.report.findings[0].message, /EMAIL_HOST_USER is required by the settings but missing from \.env\.example/);

  write(root, 'django/.env.example', '# example\nSECRET_KEY=change-me\nDEBUG=True\nEMAIL_HOST_USER=me@example.test\nSECURE_SSL_REDIRECT=False\n');
  const warned = checkProduction(root);
  assert.equal(warned.status, 1);
  assert.deepEqual(warned.report.findings.map((f) => f.message), ['check --deploy: ?: (security.W008) Your SECURE_SSL_REDIRECT setting is not set to True.']);

  write(root, 'django/.env.example', 'SECRET_KEY=x\nEMAIL_HOST_USER=me@example.test\nSECURE_SSL_REDIRECT=True\n');
  const ok = checkProduction(root);
  assert.equal(ok.status, 0, JSON.stringify(ok.report));
});

test('check-production refuses real-looking secrets in .env.example and accepts placeholders (E02)', () => {
  const root = makeProject({
    'django/.env.example': [
      'SECRET_KEY=cambia-questa-chiave-con-una-lunga-stringa-casuale',
      'DB_PASSWORD=password_db',
      'SETTINGS_ENCRYPTION_KEY=genera-una-chiave-fernet',
      'RECAPTCHA_SITE_KEY=6LcAbCdEfGhIjKlMnOpQrStUvWxYz0123456789',
      'PASSWORD_MIN_LENGTH=12',
      'FIELD_ENCRYPTION_KEY=Zm9vYmFyYmF6cXV4MTIzNDU2Nzg5MDEyMzQ1Njc4OTA=',
      "EMAIL_HOST_PASSWORD='q7Xr2mPz9LkW4vNb8TcY'",
      'STRIPE_WEBHOOK=whsec_9f8e7d6c5b4a3f2e1d0c9b8a',
      '',
    ].join('\n'),
  });
  const e02 = (r) => r.report.findings.filter((f) => f.rule === 'E02').map((f) => `${f.line}:${f.message.split(' ')[0]}`);
  // Placeholders, a public site key and non-secret names pass; a Fernet key and a random password do not.
  assert.deepEqual(e02(checkProduction(root, ['--no-deploy-check'])), ['6:FIELD_ENCRYPTION_KEY', '7:EMAIL_HOST_PASSWORD']);
  // A secret with another name is declared in .claude/fmc.json.
  write(root, '.claude/fmc.json', JSON.stringify({ checkProduction: { secretKeys: ['STRIPE_WEBHOOK'] } }));
  assert.deepEqual(e02(checkProduction(root, ['--no-deploy-check'])), ['6:FIELD_ENCRYPTION_KEY', '7:EMAIL_HOST_PASSWORD', '8:STRIPE_WEBHOOK']);
});

test('check-production generates the secrets of the fake .env: a valid Fernet key from a placeholder (D08, E02)', () => {
  const root = makeProject({
    'django/decouple.py': [
      'class RepositoryEnv:',
      '    def __init__(self, path):',
      '        self.data = dict(l.split("=", 1) for l in open(path).read().splitlines() if "=" in l)',
      'class Config:',
      '    def __init__(self, repository):',
      '        self.repository = repository',
      '    def __call__(self, key):',
      '        return self.repository.data[key]',
      'def config(key):',
      '    raise SystemExit("real .env read")',
      '',
    ].join('\n'),
    'django/manage.py': [
      'import base64, decouple',
      'cfg = decouple.config',
      '# Like Fernet(key): 32 bytes in url-safe base64.',
      'assert len(base64.urlsafe_b64decode(cfg("SETTINGS_ENCRYPTION_KEY"))) == 32, cfg("SETTINGS_ENCRYPTION_KEY")',
      'assert cfg("DB_PASSWORD") != "password_db" and len(cfg("SECRET_KEY")) >= 50',
      'assert cfg("SITE_NAME") == "Demo"',
      'print("System check identified no issues (0 silenced).")',
      '',
    ].join('\n'),
    'django/.env.example': 'SECRET_KEY=change-me\nSETTINGS_ENCRYPTION_KEY=genera-una-chiave-fernet\nDB_PASSWORD=password_db\nSITE_NAME=Demo\n',
  });
  const res = checkProduction(root);
  assert.equal(res.status, 0, JSON.stringify(res.report));
});

test('release-facts lists what changed since the last release and flags the risky parts', () => {
  const progetto = (state) => `# P\n\n## Servizi\n| Servizio | Immagine e versione | Stato in produzione |\n|---|---|---|\n| photon | komoot/photon:0.6 | ${state} |\n\n## Scelte\n`;
  const root = makeProject({
    'django/apps/crm/migrations/0001_initial.py': 'operations = [migrations.CreateModel(name="Quote")]\n',
    'django/.env.example': '# key\nSECRET_KEY=change-me\nOLD_KEY=x\n',
    'django/requirements.txt': 'Django==6.0.1\ndjangorestframework==3.17.0\n',
    'angular/package.json': JSON.stringify({ dependencies: { '@angular/core': '^21.0.0' } }),
    'PROGETTO.md': progetto('installato komoot/photon:0.6 il 2026-11-01'),
  });
  const git = (...a) => spawnSync('git', ['-c', 'user.email=t@e.x', '-c', 'user.name=t', ...a], { cwd: root, encoding: 'utf8' });
  git('tag', 'release-2026-11-01-1000');
  const write = (name, text) => writeFileSync(path.join(root, name), text);
  write('django/apps/crm/migrations/0002_cleanup.py', [
    'operations = [',
    '    migrations.RemoveField(model_name="quote", name="notes"),',
    '    migrations.RunPython(copy_totals),',
    '    migrations.RunPython(fill, migrations.RunPython.noop),',
    ']',
    '',
  ].join('\n'));
  write('django/.env.example', '# key\nSECRET_KEY=change-me\n# new\nPHOTON_URL=http://photon:2322\n');
  write('django/requirements.txt', 'Django==6.0.2\ndjangorestframework==3.17.0\ngunicorn==23.0.0\n');
  write('angular/package.json', JSON.stringify({ dependencies: { '@angular/core': '^21.0.0', 'primeng': '^21.0.0' } }));
  write('PROGETTO.md', progetto('installato komoot/photon:0.5 il 2026-11-01').replace('komoot/photon:0.6 | installato', 'komoot/photon:0.6 | installato'));
  git('add', '-A');
  git('commit', '-q', '-m', 'Cleanup quotes');

  const res = spawnSync(process.execPath, [path.join(scripts, 'release-facts.mjs'), '--since', 'release-2026-11-01-1000', '--json'], { cwd: root, encoding: 'utf8' });
  assert.equal(res.status, 0, res.stderr);
  const report = JSON.parse(res.stdout);
  assert.equal(report.since, 'release-2026-11-01-1000');
  assert.deepEqual(report.commits.map((c) => c.split(' ').slice(1).join(' ')), ['Cleanup quotes']);
  const migration = report.migrations.find((m) => m.file.endsWith('0002_cleanup.py'));
  assert.deepEqual(migration.destructive, ['RemoveField']);
  assert.deepEqual(migration.irreversible, ['RunPython without reverse_code', 'RunPython with noop as reverse']);
  assert.deepEqual(report.env[0].added, ['PHOTON_URL']);
  assert.deepEqual(report.env[0].removed, ['OLD_KEY']);
  const deps = report.dependencies.flatMap((d) => d.changes);
  assert.ok(deps.includes('~ django ==6.0.1 -> ==6.0.2'), deps.join(' | '));
  assert.ok(deps.includes('+ gunicorn ==23.0.0'), deps.join(' | '));
  assert.ok(deps.includes('+ primeng ^21.0.0'), deps.join(' | '));
  assert.match(report.services[0].action, /^update before the release/);
  assert.deepEqual(report.services[0].missingFiles, ['deploy/services/photon/']);
  // gh may be missing where the tests run: the report says so instead of failing.
  assert.equal(typeof report.ci.available, 'boolean');
});

test('release-facts starts from what runs in production and reads shared services by their short name (P05, P12)', () => {
  const progetto = (production) => [
    '# P', '', '## Fatti', '- PostgreSQL in produzione: 17', production, '', '## Servizi',
    '| Servizio | Immagine e versione | A cosa serve | Istanza | Stato in produzione |',
    '|---|---|---|---|---|',
    '| Photon (ricerca di indirizzi su dati OpenStreetMap) | rtuszik/photon-docker:1.3.0 | indirizzi | condivisa (shared-photon) | installato rtuszik/photon-docker:1.3.0 il 2026-12-01 |',
    '| Meilisearch (ricerca) | getmeili/meilisearch:1.12 | ricerca | del sito | da installare |',
    '', '## Scelte', '',
  ].join('\n');
  const root = makeProject({ 'PROGETTO.md': progetto('- In produzione: nessuna immagine'), 'a.txt': '1\n' });
  const git = (...a) => spawnSync('git', ['-c', 'user.email=t@e.x', '-c', 'user.name=t', ...a], { cwd: root, encoding: 'utf8' });
  const production = git('rev-parse', 'HEAD').stdout.trim();
  writeFileSync(path.join(root, 'a.txt'), '2\n');
  git('commit', '-q', '-am', 'Released only to the registry');
  git('tag', 'release-2026-12-12-1801');
  writeFileSync(path.join(root, 'a.txt'), '3\n');
  git('commit', '-q', '-am', 'After the tag');
  const facts = () => JSON.parse(spawnSync(process.execPath, [path.join(scripts, 'release-facts.mjs'), '--json'], { cwd: root, encoding: 'utf8' }).stdout);

  // Without the line it stops (P06): the last tag was only published to the registry, and a report
  // from it would say "Migrations: 0" while production never got them.
  const stopped = spawnSync(process.execPath, [path.join(scripts, 'release-facts.mjs')], { cwd: root, encoding: 'utf8' });
  assert.equal(stopped.status, 2);
  assert.match(stopped.stdout, /no starting point.*In produzione/s);
  assert.match(stopped.stdout, /release-2026-12-12-1801\) is not a starting point/);
  let report;
  // With the line, what runs in production, even if a later tag exists.
  writeFileSync(path.join(root, 'PROGETTO.md'), progetto(`- In produzione: 2026-10-17-1646-${production.slice(0, 7)} (${production.slice(0, 7)}), 2026-10-17`));
  report = facts();
  assert.equal(report.since, production.slice(0, 7));
  assert.match(report.sinceSource, /^production/);
  assert.deepEqual(report.commits.map((c) => c.split(' ').slice(1).join(' ')), ['After the tag', 'Released only to the registry']);

  const [photon, search] = report.services;
  assert.equal(photon.shared, true);
  assert.deepEqual(photon.missingFiles, []);
  assert.match(photon.action, /installed at the declared version/);
  assert.equal(search.shared, false);
  assert.deepEqual(search.missingFiles, ['deploy/services/meilisearch/']);
  assert.equal(search.action, 'install before the release');
});

function runEntrypoint(env, { installed = ['gunicorn', 'daphne'] } = {}) {
  const bin = mkdtempSync(path.join(tmpdir(), 'fmc-bin-'));
  const log = path.join(bin, 'calls.log');
  for (const name of ['python', ...installed]) {
    writeFileSync(path.join(bin, name), `#!/bin/sh\necho "${name} $*" >> "${log}"\n`, { mode: 0o755 });
  }
  const script = path.resolve(import.meta.dirname, '..', 'templates', 'django', 'docker-entrypoint.sh');
  const result = spawnSync('sh', [script], { encoding: 'utf8', env: { PATH: `${bin}:/usr/bin:/bin`, ...env } });
  let calls = '';
  try {
    calls = readFileSync(log, 'utf8');
  } catch {
    calls = '';
  }
  return { ...result, calls };
}

test('entrypoint starts gunicorn by default, after migrate and collectstatic', (t) => {
  if (isWindows) return t.skip('runs in the Linux container');
  const result = runEntrypoint({});
  assert.equal(result.status, 0, result.stderr);
  assert.match(result.calls, /python manage\.py migrate --noinput\n.*createcachetable\n.*collectstatic --noinput\n.*clearsessions\ngunicorn config\.wsgi:application --bind 0\.0\.0\.0:8000 --workers 3/s);
  // P14: the access log never writes the query string or the referer (tokens in links).
  const gunicornLine = result.calls.split('\n').find((line) => line.startsWith('gunicorn'));
  assert.match(gunicornLine, /--access-logformat .*%\(U\)s/);
  assert.doesNotMatch(gunicornLine, /%\((q|r|f)\)s/);
});

test('entrypoint starts daphne when APP_SERVER=daphne and skips migrations on request', (t) => {
  if (isWindows) return t.skip('runs in the Linux container');
  const result = runEntrypoint({ APP_SERVER: 'daphne', APP_PORT: '9000', RUN_MIGRATIONS: 'False' });
  assert.equal(result.status, 0, result.stderr);
  assert.doesNotMatch(result.calls, /migrate/);
  assert.match(result.calls, /daphne --bind 0\.0\.0\.0 --port 9000 --proxy-headers config\.asgi:application/);
});

test('entrypoint stops when the chosen server is unknown or not installed', (t) => {
  if (isWindows) return t.skip('runs in the Linux container');
  const missing = runEntrypoint({ APP_SERVER: 'daphne' }, { installed: ['gunicorn'] });
  assert.equal(missing.status, 1);
  assert.match(missing.stderr, /not installed: add it to requirements\.txt/);
  const unknown = runEntrypoint({ APP_SERVER: 'uwsgi' }, { installed: ['gunicorn', 'daphne', 'uwsgi'] });
  assert.equal(unknown.status, 1);
  assert.match(unknown.stderr, /must be 'gunicorn' or 'daphne'/);
});

test('rehearsal --plan reads site, domain, PostgreSQL version and nginx includes from the project (X22)', () => {
  const root = makeProject({
    '.github/workflows/release.yml': 'env:\n  PROJECT: "demo"\n',
    'PROGETTO.md': '## Fatti\n- PostgreSQL in produzione: 16\n',
    'NGINX.CONF': [
      'server { listen 80 default_server; server_name _; }',
      'server {',
      '    listen 443 ssl;',
      '    server_name www.demo.example;',
      '}',
      'server {',
      '    listen 443 ssl;',
      '    server_name demo.example;',
      '    root /var/www/demo/frontend;',
      '    include conf.d/snippets/demo-headers.conf;',
      '    location / { include conf.d/snippets/demo-headers.conf; }',
      '    if (-f /var/www/demo/maintenance.flag) { return 503; }',
      '}',
      '',
    ].join('\n'),
    'deploy/nginx/demo-headers.conf': 'add_header X-Content-Type-Options nosniff always;\n',
  });
  const res = spawnSync(process.execPath, [path.join(scripts, 'rehearsal.mjs'), '--plan', '--old', '2026-10-17-1646-77a8e5b', '--new', '2026-12-12-1801-01f270f', '--path', '/it/'], { cwd: root, encoding: 'utf8' });
  assert.equal(res.status, 0, res.stdout + res.stderr);
  const plan = JSON.parse(res.stdout);
  assert.equal(plan.site, 'demo');
  assert.equal(plan.domain, 'demo.example');
  assert.equal(plan.postgres, 'postgres:16');
  assert.equal(plan.images.oldBackend, 'ghcr.io/fmc-info/demo-backend:2026-10-17-1646-77a8e5b');
  assert.equal(plan.images.newFrontend, 'ghcr.io/fmc-info/demo-frontend:2026-12-12-1801-01f270f');
  assert.deepEqual(plan.includes, [{ target: 'snippets/demo-headers.conf', source: 'deploy/nginx/demo-headers.conf' }]);
  assert.equal(plan.www, '/var/www/demo');
  assert.equal(plan.maintenanceFlag, '/var/www/demo/maintenance.flag');
  assert.deepEqual(plan.paths, ['/', '/it/']);
});
