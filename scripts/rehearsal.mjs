#!/usr/bin/env node
// Dress rehearsal of a release on the PC, with Docker and fake data (fmc-standards X22, rules P08, P10, P11).
// Nothing here touches production: the images come from the registry, the data are fake (G07).
//
//   1. a throwaway PostgreSQL (the major version of production, PROGETTO.md) gets the schema of the
//      image in production (--old) and, with --data, a fixture of fake data;
//   2. the new backend image (--new) starts with its own entrypoint (migrate, collectstatic, server);
//      the new frontend image copies its files;
//   3. the real NGINX.CONF of the project runs in front, with its snippets; only the TLS lines change
//      (plain HTTP on the same port, X-Forwarded-Proto https), so no certificate is needed;
//   4. checks through nginx: /api/health/, the home page, the pages given with --path, and the
//      maintenance page when NGINX.CONF has a maintenance.flag;
//   5. the previous image runs on the new schema (the rollback of P11): its health or home page, and
//      every NOT NULL column without a database default that it does not know, which would make its
//      inserts fail.
//
// Usage (from the project root):
//   node rehearsal.mjs --old <image tag> --new <image tag> [--site <name>] [--registry ghcr.io/fmc-info]
//        [--path /it/contatti]... [--env KEY=VALUE]... [--data <fixture.json>] [--nginx-image nginx:alpine] [--keep] [--plan] [--json]
// --plan prints what it found (site, domain, images, nginx files) without running Docker.
// Images in a private registry need `docker login ghcr.io` first (a token with read:packages).
// Exit codes: 0 every check passed, 1 a check failed, 2 the rehearsal could not run.

import { randomBytes } from 'node:crypto';
import { chmodSync, cpSync, existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import http from 'node:http';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { run } from './lib.mjs';

const argv = process.argv.slice(2);
const option = (name) => (argv.includes(name) ? argv[argv.indexOf(name) + 1] : '');
const options = (name) => argv.flatMap((a, i) => (a === name ? [argv[i + 1]] : []));
const flag = (name) => argv.includes(name);
const root = process.cwd();
const json = flag('--json');
const read = (file) => (existsSync(path.join(root, file)) ? readFileSync(path.join(root, file), 'utf8') : '');
const fail = (message) => {
  process.stdout.write(`rehearsal: ${message}\n`);
  process.exit(2);
};

// --- What the project says ---------------------------------------------------------------------
function siteName() {
  if (option('--site')) return option('--site');
  const release = read(path.join('.github', 'workflows', 'release.yml'));
  return release.match(/PROJECT:\s*["']?([\w-]+)["']?/)?.[1] || release.match(/\/([\w-]+)-backend\b/)?.[1] || '';
}
const site = siteName();
const registry = option('--registry') || 'ghcr.io/fmc-info';
const oldTag = option('--old');
const newTag = option('--new');
const postgresMajor = read('PROGETTO.md').match(/^- PostgreSQL in produzione:\s*(\d+)/m)?.[1] || '17';

const nginxName = existsSync(root) ? readdirSync(root).find((f) => f.toLowerCase() === 'nginx.conf') : null;
const nginxText = nginxName ? read(nginxName) : '';
const serverNames = [...nginxText.matchAll(/^\s*server_name\s+([^;]+);/gm)].flatMap((m) => m[1].trim().split(/\s+/)).filter((n) => n !== '_' && !n.startsWith('*'));
const domain = serverNames.find((n) => !n.startsWith('www.')) || serverNames[0] || 'localhost';
const wwwRoot = nginxText.match(/\/var\/www\/[\w.-]+/)?.[0] || `/var/www/${site}`;
const maintenanceFlag = nginxText.match(/(\/var\/www\/[\w./-]*maintenance\.flag)/)?.[1] || '';

/** Every file the site configuration includes from conf.d/: found by name under deploy/ or next to NGINX.CONF. */
function includedFiles() {
  const found = [];
  const candidates = [];
  const walk = (dir, depth) => {
    if (depth > 4 || !existsSync(dir)) return;
    for (const entry of readdirSync(dir, { withFileTypes: true })) {
      if (entry.isDirectory()) walk(path.join(dir, entry.name), depth + 1);
      else candidates.push(path.join(dir, entry.name));
    }
  };
  walk(path.join(root, 'deploy'), 0);
  for (const m of nginxText.matchAll(/^\s*include\s+([^;]+);/gm)) {
    const target = m[1].trim();
    if (!/^conf\.d\//.test(target) || found.some((f) => f.target === target.replace(/^conf\.d\//, ''))) continue;
    const name = path.posix.basename(target);
    const source = candidates.find((c) => path.basename(c) === name) || (existsSync(path.join(root, name)) ? path.join(root, name) : null);
    found.push({ target: target.replace(/^conf\.d\//, ''), source });
  }
  return found;
}
const includes = includedFiles();

/** The site configuration without TLS: same port, plain HTTP, the backend told the request was HTTPS. */
function withoutTls(text) {
  return text
    .replace(/^(\s*listen\s+[^;]*?)\s+ssl\b([^;]*);/gm, '$1$2;')
    .replace(/^(\s*listen\s+[^;]*?)\s+http2\b([^;]*);/gm, '$1$2;')
    .replace(/^\s*(ssl_\w+|http2)\s+[^;]*;/gm, (m) => `# rehearsal: ${m.trim()}`)
    .replace(/(proxy_set_header\s+X-Forwarded-Proto\s+)\$scheme\s*;/g, '$1https;');
}

const plan = {
  site,
  domain,
  postgres: `postgres:${postgresMajor}`,
  images: {
    oldBackend: `${registry}/${site}-backend:${oldTag}`,
    newBackend: `${registry}/${site}-backend:${newTag}`,
    newFrontend: `${registry}/${site}-frontend:${newTag}`,
  },
  nginx: nginxName,
  includes: includes.map((i) => ({ target: i.target, source: i.source ? path.relative(root, i.source).split(path.sep).join('/') : null })),
  www: wwwRoot,
  maintenanceFlag: maintenanceFlag || null,
  paths: ['/', ...options('--path')],
};

if (flag('--plan')) {
  process.stdout.write(JSON.stringify(plan, null, 2) + '\n');
  process.exit(0);
}
if (!site) fail('no site name: pass --site <name> (or a release.yml with PROJECT: <name>).');
if (!oldTag || !newTag) fail('pass --old <image tag in production> and --new <image tag to release>.');
if (!nginxName) fail('no NGINX.CONF in the project root.');
const missingInclude = includes.find((i) => !i.source);
if (missingInclude) fail(`NGINX.CONF includes conf.d/${missingInclude.target}, not found under deploy/: add it to the repository.`);
if (run('docker', ['version', '--format', '{{.Server.Version}}']).missing) fail('docker not found: the rehearsal needs Docker on the PC.');

// --- Helpers -------------------------------------------------------------------------------------
const docker = (...args) => run('docker', args);
const id = randomBytes(3).toString('hex');
const network = `fmc-rehearsal-${id}`;
const names = { db: `rehearsal-db-${id}`, backend: `rehearsal-backend-${id}`, old: `rehearsal-old-${id}`, nginx: `rehearsal-nginx-${id}` };
const work = mkdtempSync(path.join(tmpdir(), 'fmc-rehearsal-'));
const results = [];
const check = (name, ok, detail) => results.push({ name, status: ok ? 'PASS' : 'FAIL', detail });
const sleep = (ms) => Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, ms);

function cleanup() {
  if (flag('--keep')) return process.stdout.write(`rehearsal: kept network ${network} and containers ${Object.values(names).join(', ')}; files in ${work}\n`);
  for (const name of Object.values(names)) docker('rm', '-f', name);
  docker('network', 'rm', network);
  // Files written by the containers may belong to their user: remove them from a container first.
  docker('run', '--rm', '-v', `${work}:/w`, '--entrypoint', 'sh', plan.images.newBackend, '-c', 'rm -rf /w/* 2>/dev/null || true');
  rmSync(work, { recursive: true, force: true });
}

/** GET through nginx, as the browser would ask the domain. */
function get(port, urlPath) {
  return new Promise((resolve) => {
    const req = http.request({ host: '127.0.0.1', port, path: urlPath, method: 'GET', headers: { Host: domain }, timeout: 10000 }, (res) => {
      res.resume();
      res.on('end', () => resolve(res.statusCode));
    });
    req.on('error', () => resolve(0));
    req.on('timeout', () => req.destroy());
    req.end();
  });
}

const running = (name) => docker('inspect', '--format', '{{.State.Running}}', name).stdout.trim() === 'true';

async function waitHealthy(port, container, label) {
  for (let i = 0; i < 120; i++) {
    if (!running(container)) {
      const logs = docker('logs', '--tail', '30', container).output;
      return { ok: false, detail: `${label}: the container stopped.\n${logs}` };
    }
    const code = await get(port, '/api/health/');
    if (code === 200) return { ok: true, detail: `${label}: /api/health/ 200` };
    if (code === 404) {
      const home = await get(port, '/');
      if (home > 0 && home < 400) return { ok: true, detail: `${label}: no /api/health/ (older than P10), home ${home}` };
    }
    sleep(2000);
  }
  return { ok: false, detail: `${label}: no answer from /api/health/ within 4 minutes` };
}

// --- Fake .env: keys of .env.example now and in the image in production -------------------------
function envKeys(text) {
  const values = {};
  for (const line of text.split(/\r?\n/)) {
    const m = line.match(/^\s*(?:export\s+)?([A-Za-z_][A-Za-z0-9_]*)\s*=(.*)$/);
    if (m) values[m[1]] = m[2].trim();
  }
  return values;
}
function oldCommit() {
  const label = docker('image', 'inspect', '--format', '{{ index .Config.Labels "org.opencontainers.image.revision" }}', plan.images.oldBackend).stdout.trim();
  if (/^[0-9a-f]{7,40}$/.test(label)) return label;
  return read('PROGETTO.md').match(/^- In produzione:\s*\S+\s*\(([0-9a-f]{7,40})\)/m)?.[1] || oldTag.match(/-([0-9a-f]{7,40})$/)?.[1] || '';
}

// --- Rehearsal -----------------------------------------------------------------------------------
async function rehearse() {
  for (const image of [plan.images.oldBackend, plan.images.newBackend, plan.images.newFrontend]) {
    const pulled = docker('pull', '-q', image);
    if (!pulled.ok && !docker('image', 'inspect', image).ok) throw new Error(`cannot pull ${image} (docker login ghcr.io with a read:packages token?)`);
  }
  const commit = oldCommit();
  const oldExample = commit ? run('git', ['show', `${commit}:django/.env.example`], { cwd: root }).stdout : '';
  const password = randomBytes(12).toString('hex');
  const env = {
    ...envKeys(oldExample),
    ...envKeys(read(path.join('django', '.env.example'))),
    ...Object.fromEntries(options('--env').map((kv) => [kv.split('=')[0], kv.slice(kv.indexOf('=') + 1)])),
    SECRET_KEY: randomBytes(48).toString('base64url'),
    DEBUG: 'False',
    DB_ENGINE: 'postgres',
    DB_HOST: names.db,
    DB_PORT: '5432',
    DB_NAME: 'rehearsal',
    DB_USER: 'rehearsal',
    DB_PASSWORD: password,
    ALLOWED_HOSTS: `${domain},localhost,${site}-backend`,
    EMAIL_BACKEND: 'django.core.mail.backends.locmem.EmailBackend',
  };
  const envFile = path.join(work, 'rehearsal.env');
  writeFileSync(envFile, Object.entries(env).map(([k, v]) => `${k}=${v}`).join('\n') + '\n');

  docker('network', 'create', network);
  const db = docker('run', '-d', '--name', names.db, '--network', network, '-e', 'POSTGRES_USER=rehearsal', '-e', `POSTGRES_PASSWORD=${password}`, '-e', 'POSTGRES_DB=rehearsal', plan.postgres);
  if (!db.ok) throw new Error(`cannot start ${plan.postgres}: ${db.output}`);
  let ready = false;
  for (let i = 0; i < 90 && !ready; i++) {
    ready = docker('exec', names.db, 'psql', '-h', '127.0.0.1', '-U', 'rehearsal', '-d', 'rehearsal', '-c', 'select 1').ok;
    if (!ready) sleep(1000);
  }
  if (!ready) throw new Error(`${plan.postgres} did not start`);

  // 1. Schema of the image in production, then the fake data.
  const oldMigrate = docker('run', '--rm', '--network', network, '--env-file', envFile, plan.images.oldBackend, 'python', 'manage.py', 'migrate', '--noinput');
  check('schema of the image in production (migrate with --old)', oldMigrate.ok, oldMigrate.ok ? '' : oldMigrate.output.split(/\r?\n/).slice(-15).join('\n'));
  if (!oldMigrate.ok) return;
  if (option('--data')) {
    const fixture = path.resolve(option('--data'));
    const loaded = docker('run', '--rm', '--network', network, '--env-file', envFile, '-v', `${fixture}:/tmp/rehearsal-data.json:ro`, plan.images.oldBackend, 'python', 'manage.py', 'loaddata', '/tmp/rehearsal-data.json');
    check('fake data loaded with --old', loaded.ok, loaded.output.split(/\r?\n/).slice(-5).join('\n'));
    if (!loaded.ok) return;
  }

  // 2. New images: backend with its entrypoint, frontend files.
  const www = path.join(work, 'www');
  for (const dir of ['frontend', 'static', 'media']) {
    mkdirSync(path.join(www, dir), { recursive: true });
    chmodSync(path.join(www, dir), 0o777); // the backend runs as a non-root user (P02)
  }
  const front = docker('run', '--rm', '-v', `${path.join(www, 'frontend')}:/output`, plan.images.newFrontend);
  check('frontend files copied by --new', front.ok && readdirSync(path.join(www, 'frontend')).length > 0, front.output.split(/\r?\n/).slice(-5).join('\n'));
  const backendArgs = (name, image, extra = []) => ['run', '-d', '--name', name, '--network', network, '--network-alias', `${site}-backend`, '--env-file', envFile, ...extra, '-v', `${path.join(www, 'static')}:/app/staticfiles`, '-v', `${path.join(www, 'media')}:/app/media`, image];
  const started = docker(...backendArgs(names.backend, plan.images.newBackend));
  if (!started.ok) throw new Error(`cannot start ${plan.images.newBackend}: ${started.output}`);

  // 3. The real NGINX.CONF, without TLS.
  const confd = path.join(work, 'conf.d');
  mkdirSync(confd, { recursive: true });
  writeFileSync(path.join(confd, `${site}.conf`), withoutTls(nginxText));
  for (const inc of includes) {
    mkdirSync(path.dirname(path.join(confd, inc.target)), { recursive: true });
    cpSync(inc.source, path.join(confd, inc.target));
  }
  const ports = [...nginxText.matchAll(/^\s*listen\s+(?:[\d.]+:)?(\d+)/gm)].map((m) => m[1]);
  const httpsPort = ports.includes('443') ? '443' : ports[0] || '80';
  const nginx = docker('run', '-d', '--name', names.nginx, '--network', network, '-p', `127.0.0.1::${httpsPort}`, '-v', `${confd}:/etc/nginx/conf.d:ro`, '-v', `${www}:${wwwRoot}`, option('--nginx-image') || 'nginx:alpine');
  if (!nginx.ok) throw new Error(`cannot start nginx: ${nginx.output}`);
  sleep(1500);
  if (!running(names.nginx)) {
    check('NGINX.CONF loads in nginx', false, docker('logs', '--tail', '20', names.nginx).output);
    return;
  }
  check('NGINX.CONF loads in nginx', true, '');
  const port = Number(docker('port', names.nginx, `${httpsPort}/tcp`).stdout.trim().split(/\r?\n/)[0].split(':').pop());

  // 4. Checks through nginx with the new images.
  const health = await waitHealthy(port, names.backend, 'new images');
  check('new backend starts with its entrypoint and answers /api/health/ (P10)', health.ok, health.detail);
  if (!health.ok) return;
  for (const p of plan.paths) {
    const code = await get(port, p);
    check(`page ${p}`, code > 0 && code < 400, `HTTP ${code}`);
  }
  if (maintenanceFlag) {
    const flagFile = path.join(www, path.posix.relative(wwwRoot, maintenanceFlag));
    writeFileSync(flagFile, '');
    const during = await get(port, '/');
    rmSync(flagFile, { force: true });
    const after = await get(port, '/');
    check('maintenance page with the flag, site back without it', during === 503 && after > 0 && after < 400, `with flag ${during}, without ${after}`);
  }

  // 5. The previous image on the new schema (P11).
  docker('stop', names.backend);
  docker('rm', names.backend);
  const old = docker(...backendArgs(names.old, plan.images.oldBackend, ['-e', 'RUN_MIGRATIONS=False']));
  if (!old.ok) throw new Error(`cannot start ${plan.images.oldBackend}: ${old.output}`);
  const back = await waitHealthy(port, names.old, 'previous image on the new schema');
  check('previous image runs on the new schema (rollback, P11)', back.ok, back.detail);
  const code = [
    'import json',
    'from django.apps import apps',
    'out = {}',
    'for m in apps.get_models(include_auto_created=True):',
    '    if m._meta.managed and not m._meta.proxy:',
    '        out.setdefault(m._meta.db_table, []).extend(f.column for f in m._meta.local_concrete_fields)',
    'print("FMC_JSON" + json.dumps(out))',
  ].join('\n');
  const known = docker('exec', names.old, 'python', 'manage.py', 'shell', '-c', code);
  const columns = known.ok ? JSON.parse(known.stdout.split('FMC_JSON')[1] || '{}') : null;
  if (!columns) {
    check('columns known by the previous image', false, known.output.split(/\r?\n/).slice(-10).join('\n'));
    return;
  }
  const strict = docker('exec', names.db, 'psql', '-U', 'rehearsal', '-d', 'rehearsal', '-At', '-F', '|', '-c',
    "select table_name, column_name from information_schema.columns where table_schema = 'public' and is_nullable = 'NO' and column_default is null and is_identity = 'NO'");
  const blocking = strict.stdout.split(/\r?\n/).filter(Boolean).map((l) => l.split('|')).filter(([table, column]) => columns[table] && !columns[table].includes(column));
  check('previous image can still insert rows: no new NOT NULL column without a database default (P11)', blocking.length === 0, blocking.map(([t, c]) => `${t}.${c} is NOT NULL without default: add db_default=`).join('\n'));
}

process.on('SIGINT', () => {
  cleanup();
  process.exit(130);
});
try {
  await rehearse();
} catch (error) {
  check('rehearsal', false, error.message);
}
cleanup();

const failed = results.filter((r) => r.status === 'FAIL').length;
if (json) {
  process.stdout.write(JSON.stringify({ plan, passed: !failed, results }, null, 2) + '\n');
} else {
  for (const r of results) process.stdout.write(`${r.status} ${r.name}${r.detail && r.status === 'PASS' ? ` (${r.detail})` : ''}\n`);
  for (const r of results.filter((x) => x.status === 'FAIL' && x.detail)) process.stdout.write(`\n--- ${r.name} ---\n${r.detail}\n`);
  process.stdout.write(`\nrehearsal: ${results.length - failed} passed, ${failed} failed\n`);
}
process.exit(failed ? 1 : 0);
