// Tests of fetch-packages.mjs (K04, X59): the shared packages downloaded from their releases into vendor/.
// A local server plays the GitHub API. Run on Linux and Windows by .github/workflows/test.yml;
// locally: node --test tests/fetch-packages.test.mjs

import { after, before, test } from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { createHash } from 'node:crypto';
import { existsSync, readFileSync } from 'node:fs';
import { createServer } from 'node:http';
import path from 'node:path';
import { makeProject, scripts, write } from './helpers.mjs';

const WHEEL = 'fmc_django-0.9.0-py3-none-any.whl';
const TGZ = 'fmc-ui-0.9.0.tgz';
const wheelBytes = Buffer.from('wheel 0.9.0 \u0000\u0001\u0002');
const tgzBytes = Buffer.from('tgz 0.9.0 \u0003\u0004');
const sha = (buffer) => createHash('sha256').update(buffer).digest('hex');

// What the fake GitHub serves; a test changes it and puts it back.
const state = { requests: [], wheelSum: sha(wheelBytes), token: 'good-token' };
let server;
let api;

before(async () => {
  server = createServer((req, res) => {
    state.requests.push({ url: req.url, authorization: req.headers.authorization || '' });
    if (req.headers.authorization !== `Bearer ${state.token}`) {
      res.writeHead(401).end('{}');
      return;
    }
    const assets = {
      1: wheelBytes,
      2: Buffer.from(`${state.wheelSum}  ${WHEEL}\n${'0'.repeat(64)}  fmc_django-0.9.0.tar.gz\n`),
      3: tgzBytes,
      4: Buffer.from(`${sha(tgzBytes)}  ${TGZ}\n`),
    };
    const release = (names) => JSON.stringify({ assets: names.map(([id, name]) => ({ id, name })) });
    if (req.url === '/repos/FMC-info/fmc-django/releases/tags/v0.9.0') res.end(release([[1, WHEEL], [2, 'SHA256SUMS']]));
    else if (req.url === '/repos/FMC-info/fmc-ui/releases/tags/v0.9.0') res.end(release([[3, TGZ], [4, 'SHA256SUMS']]));
    else if (/\/releases\/assets\/[1-4]$/.test(req.url)) res.end(assets[req.url.at(-1)]);
    else res.writeHead(404).end('{}');
  });
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  api = `http://127.0.0.1:${server.address().port}`;
});

after(() => server.close());

/** Runs the script without blocking the event loop (the fake API answers from this process). */
function fetchPackages(root, { args = [], env = {} } = {}) {
  const clean = { ...process.env };
  for (const name of ['CI', 'GITHUB_ACTIONS', 'GITHUB_TOKEN', 'GH_TOKEN', 'FMC_PACKAGES_TOKEN']) delete clean[name];
  return new Promise((resolve) => {
    const child = spawn(process.execPath, [path.join(scripts, 'fetch-packages.mjs'), ...args], { cwd: root, env: { ...clean, FMC_PACKAGES_API: api, ...env } });
    let stdout = '';
    child.stdout.on('data', (chunk) => (stdout += chunk));
    child.on('close', (status) => resolve({ status, stdout }));
  });
}

const pinned = (version = '0.9.0') => ({
  'django/requirements.txt': `Django==6.1.4\n# Shared package (K04)\n./vendor/fmc_django-${version}-py3-none-any.whl\n`,
  'angular/package.json': JSON.stringify({ name: 'site', dependencies: { '@fmc/ui': `file:vendor/fmc-ui-${version}.tgz` } }),
});
const ci = { CI: 'true', FMC_PACKAGES_TOKEN: 'good-token' };

test('fetch-packages: downloads the pinned files, checks them and removes the older versions', async () => {
  const root = makeProject(pinned());
  write(root, 'django/vendor/fmc_django-0.8.3-py3-none-any.whl', 'old');
  write(root, 'django/vendor/fmc_django-0.8.3-py3-none-any.whl.sha256', 'old');
  write(root, 'django/vendor/other-1.0.0-py3-none-any.whl', 'not ours');
  state.requests = [];
  const result = await fetchPackages(root, { env: ci });
  assert.equal(result.status, 0, result.stdout);
  assert.deepEqual(readFileSync(path.join(root, 'django', 'vendor', WHEEL)), wheelBytes);
  assert.deepEqual(readFileSync(path.join(root, 'angular', 'vendor', TGZ)), tgzBytes);
  assert.equal(readFileSync(path.join(root, 'django', 'vendor', `${WHEEL}.sha256`), 'utf8').trim(), sha(wheelBytes));
  assert.equal(existsSync(path.join(root, 'django', 'vendor', 'fmc_django-0.8.3-py3-none-any.whl')), false);
  assert.equal(existsSync(path.join(root, 'django', 'vendor', 'fmc_django-0.8.3-py3-none-any.whl.sha256')), false);
  assert.equal(existsSync(path.join(root, 'django', 'vendor', 'other-1.0.0-py3-none-any.whl')), true);
  assert.ok(state.requests.every((r) => r.authorization === 'Bearer good-token'));
  assert.match(result.stdout, /downloaded\s+fmc-django/);
  assert.match(result.stdout, /fetch-packages: ok/);
});

test('fetch-packages: a file already downloaded needs no token and no network', async () => {
  const root = makeProject(pinned());
  assert.equal((await fetchPackages(root, { env: ci })).status, 0);
  state.requests = [];
  const again = await fetchPackages(root, { env: { CI: 'true' }, args: ['--json'] });
  assert.equal(again.status, 0, again.stdout);
  assert.deepEqual(JSON.parse(again.stdout).map((r) => r.status), ['present', 'present']);
  assert.equal(state.requests.length, 0);
});

test('fetch-packages: a file changed after its download is downloaded again', async () => {
  const root = makeProject(pinned());
  assert.equal((await fetchPackages(root, { env: ci })).status, 0);
  write(root, `django/vendor/${WHEEL}`, 'tampered');
  const again = await fetchPackages(root, { env: ci, args: ['--only', 'django', '--json'] });
  assert.equal(again.status, 0, again.stdout);
  assert.deepEqual(JSON.parse(again.stdout).map((r) => [r.side, r.status]), [['django', 'downloaded']]);
  assert.deepEqual(readFileSync(path.join(root, 'django', 'vendor', WHEEL)), wheelBytes);
});

test('fetch-packages: a wrong SHA-256 writes nothing', async () => {
  const root = makeProject(pinned());
  state.wheelSum = 'f'.repeat(64);
  try {
    const result = await fetchPackages(root, { env: ci, args: ['--only', 'django'] });
    assert.equal(result.status, 1, result.stdout);
    assert.match(result.stdout, /SHA-256 of fmc_django-0\.9\.0-py3-none-any\.whl is .* nothing written/);
    assert.equal(existsSync(path.join(root, 'django', 'vendor', WHEEL)), false);
    assert.equal(existsSync(path.join(root, 'django', 'vendor', `${WHEEL}.part`)), false);
  } finally {
    state.wheelSum = sha(wheelBytes);
  }
});

test('fetch-packages: in CI only FMC_PACKAGES_TOKEN counts, never the token of the workflow', async () => {
  const root = makeProject(pinned());
  state.requests = [];
  const result = await fetchPackages(root, { env: { CI: 'true', GITHUB_TOKEN: 'good-token', GH_TOKEN: 'good-token' } });
  assert.equal(result.status, 1, result.stdout);
  assert.match(result.stdout, /FMC_PACKAGES_TOKEN is not set/);
  assert.equal(state.requests.length, 0);
});

test('fetch-packages: a refused token and a missing release are told apart', async () => {
  const root = makeProject(pinned());
  const refused = await fetchPackages(root, { env: { CI: 'true', FMC_PACKAGES_TOKEN: 'bad' }, args: ['--only', 'django'] });
  assert.equal(refused.status, 1);
  assert.match(refused.stdout, /refused the token \(401\)/);
  const missing = await fetchPackages(makeProject(pinned('9.9.9')), { env: ci, args: ['--only', 'angular'] });
  assert.equal(missing.status, 1);
  assert.match(missing.stdout, /answered 404: the release does not exist, or the token cannot read/);
});

test('fetch-packages: the old release URL is an error, a project without the packages is not', async () => {
  const old = makeProject({
    'django/requirements.txt': 'fmc-django @ https://github.com/FMC-info/fmc-django/releases/download/v0.9.0/fmc_django-0.9.0-py3-none-any.whl\n',
    'angular/package.json': JSON.stringify({ dependencies: { '@fmc/ui': 'https://github.com/FMC-info/fmc-ui/releases/download/v0.9.0/fmc-ui-0.9.0.tgz' } }),
  });
  const result = await fetchPackages(old, { env: ci });
  assert.equal(result.status, 1, result.stdout);
  assert.match(result.stdout, /requirements\.txt still installs fmc-django from a release URL/);
  assert.match(result.stdout, /package\.json still installs @fmc\/ui from a release URL/);

  const none = makeProject({ 'django/requirements.txt': 'Django==6.1.4\n-e ../fmc-django\n', 'angular/package.json': JSON.stringify({ dependencies: { '@fmc/ui': 'file:../fmc-ui/dist/fmc-ui' } }) });
  const skipped = await fetchPackages(none, { env: { CI: 'true' }, args: ['--json'] });
  assert.equal(skipped.status, 0, skipped.stdout);
  assert.deepEqual(JSON.parse(skipped.stdout).map((r) => r.status), ['skipped', 'skipped']);
});

test('fetch-packages: wrong usage exits with 2', async () => {
  const result = await fetchPackages(makeProject(pinned()), { args: ['--only', 'server'] });
  assert.equal(result.status, 2);
});
