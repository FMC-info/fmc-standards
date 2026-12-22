// Tests of the server models: update-site.sh and the shared services (Photon, Valkey).
// Run on Linux and Windows by .github/workflows/test.yml; locally: node --test tests/server.test.mjs

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { chmodSync, copyFileSync, existsSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { isWindows, write } from './helpers.mjs';

/** Runs install.sh with a fake docker that logs every call with the FORCE_UPDATE it receives. */
function runPhotonInstall(args, { answers = true } = {}) {
  const home = mkdtempSync(path.join(tmpdir(), 'fmc-photon-'));
  const bin = path.join(home, 'bin');
  const log = path.join(home, 'docker.log');
  write(bin, 'docker', [
    '#!/bin/bash',
    `echo "$* FORCE=\${PHOTON_FORCE_UPDATE:-unset}" >> "${log}"`,
    `[ "$1" = run ] && exit ${answers ? 0 : 1}`,
    '[ "$1" = inspect ] && echo rtuszik/photon-docker:2.5.0',
    'exit 0',
    '',
  ].join('\n'));
  spawnSync('chmod', ['+x', path.join(bin, 'docker')]);
  const script = path.resolve(import.meta.dirname, '..', 'templates', 'services', 'photon', 'install.sh');
  const res = spawnSync('bash', [script, ...args], {
    encoding: 'utf8',
    env: { ...process.env, PATH: `${bin}${path.delimiter}${process.env.PATH}`, PHOTON_WAIT_MINUTES: answers ? '1' : '0', PHOTON_POLL_SECONDS: '0' },
  });
  const ups = readFileSync(log, 'utf8').split('\n').filter((l) => / up -d/.test(l)).map((l) => l.replace(/^.* up -d/, 'up -d'));
  return { res, ups };
}

test('photon install.sh --reindex builds once, then recreates the container with FORCE_UPDATE=FALSE (P12)', { skip: isWindows && 'server script: bash on Linux' }, () => {
  const reindex = runPhotonInstall(['--reindex']);
  assert.equal(reindex.res.status, 0, reindex.res.stderr);
  assert.deepEqual(reindex.ups, ['up -d --force-recreate FORCE=TRUE', 'up -d --force-recreate FORCE=FALSE']);
  const plain = runPhotonInstall([]);
  assert.equal(plain.res.status, 0, plain.res.stderr);
  assert.deepEqual(plain.ups, ['up -d FORCE=unset']);
  // Photon never answers: the container keeps FORCE_UPDATE=TRUE and the message says what to do.
  const stuck = runPhotonInstall(['--reindex'], { answers: false });
  assert.equal(stuck.res.status, 1);
  assert.deepEqual(stuck.ups, ['up -d --force-recreate FORCE=TRUE']);
  assert.match(stuck.res.stderr, /run install\.sh again \(without --reindex\)/);
});

/** A fake server: sites folder, fake docker and curl on the PATH, every docker call logged. */
function fakeServer({ nginxFails = false, healthCode = '200' } = {}) {
  const home = mkdtempSync(path.join(tmpdir(), 'fmc-server-'));
  const sites = path.join(home, 'sites');
  const site = path.join(sites, 'demo');
  write(site, 'compose.yml', 'services: {}\n');
  write(site, '.env', 'SECRET_KEY=x\n');
  spawnSync('chmod', ['600', path.join(site, '.env')]);
  write(site, 'site.env', 'DOMAIN=demo.example\nDB_NAME=demo\nDB_USER=demo\n');
  write(site, 'www/frontend/index.html', 'old\n');
  write(sites, 'shared-nginx/conf.d/demo.conf', 'old conf\n');
  const bin = path.join(home, 'bin');
  const log = path.join(home, 'docker.log');
  // Local images: one "repo:tag" per line; untagged ones as "<id> <repo>@<digest>".
  const images = path.join(home, 'images.txt');
  const dangling = path.join(home, 'dangling.txt');
  writeFileSync(images, '');
  writeFileSync(dangling, '');
  write(bin, 'docker', [
    '#!/bin/bash',
    `echo "$*" >> "${log}"`,
    `IMAGES="${images}"; DANGLING="${dangling}"`,
    'last="${@: -1}"',
    'case "$1 $2" in',
    `  "exec shared-nginx") [ "$3" = nginx ] && [ "$4" = -t ] && exit ${nginxFails ? 1 : 0}; exit 0 ;;`,
    '  "exec shared-postgres") echo DUMP; exit 0 ;;',
    '  "image inspect")',
    '    case "$*" in *RepoDigests*) awk -v id="$last" \'$1 == id { $1 = ""; sub(/^ /, ""); print }\' "$DANGLING"; exit 0 ;; esac',
    '    grep -qxF "$last" "$IMAGES" || exit 1',
    '    echo abcdef1234567890; exit 0 ;;',
    '  "image ls")',
    '    case "$*" in *dangling=true*) cut -d" " -f1 "$DANGLING"; exit 0 ;; esac',
    '    grep "^$last:" "$IMAGES"; exit 0 ;;',
    '  "image rm")',
    '    [ -n "$FAIL_RM" ] && [ "$3" = "$FAIL_RM" ] && exit 1',
    '    grep -vxF "$3" "$IMAGES" > "$IMAGES.tmp"; mv "$IMAGES.tmp" "$IMAGES"',
    '    awk -v id="$3" \'$1 != id\' "$DANGLING" > "$DANGLING.tmp"; mv "$DANGLING.tmp" "$DANGLING"',
    '    exit 0 ;;',
    'esac',
    'case "$1" in',
    '  pull) [ -n "$FAIL_PULL" ] && exit 1; grep -qxF "$last" "$IMAGES" || echo "$last" >> "$IMAGES"; exit 0 ;;',
    `  info) echo "${home}"; exit 0 ;;`,
    '  inspect) echo true ;;',
    '  run) for a in "$@"; do case "$a" in *:/output) echo new > "${a%:/output}/index.html" ;; esac; done ;;',
    'esac',
    'exit 0',
    '',
  ].join('\n'));
  write(bin, 'curl', `#!/bin/bash\necho "${healthCode}"\n`);
  spawnSync('chmod', ['+x', path.join(bin, 'docker'), path.join(bin, 'curl')]);
  const script = path.resolve(import.meta.dirname, '..', 'templates', 'server', 'update-site.sh');
  const run = (args, extraEnv = {}) =>
    spawnSync('bash', [script, ...args], { encoding: 'utf8', env: { ...process.env, PATH: `${bin}${path.delimiter}${process.env.PATH}`, SITES_DIR: sites, HEALTH_TIMEOUT: '3', ...extraEnv } });
  const calls = () => (existsSync(log) ? readFileSync(log, 'utf8') : '');
  const localImages = () => readFileSync(images, 'utf8').split('\n').filter(Boolean).sort();
  return { home, sites, site, run, calls, images, dangling, localImages };
}

test('update-site.sh refuses latest and tags without the hash, and touches nothing when an image is missing (P05)', { skip: isWindows && 'server script: bash on Linux' }, () => {
  const server = fakeServer();
  for (const tag of ['latest', '2026-12-12-1801']) {
    const res = server.run(['demo', tag]);
    assert.equal(res.status, 1, tag);
    assert.match(res.stderr, /P05/);
  }
  const res = server.run(['demo', '2026-12-12-1801-01f270f'], { FAIL_PULL: '1' });
  assert.equal(res.status, 1);
  assert.match(res.stderr, /cannot pull .*nothing touched/);
  assert.equal(readFileSync(path.join(server.site, 'www', 'frontend', 'index.html'), 'utf8'), 'old\n');
  assert.doesNotMatch(server.calls(), /compose|pg_dump/);
});

test('update-site.sh updates in order, keeps the copies, and rolls back (P09, P10, P11)', { skip: isWindows && 'server script: bash on Linux' }, () => {
  const server = fakeServer();
  write(server.site, 'image.env', 'SITE=demo\nREGISTRY=ghcr.io/fmc-info\nIMAGE_TAG=2026-10-17-1646-77a8e5b\n');
  write(server.home, 'NGINX.CONF', 'new conf\n');
  const res = server.run(['demo', '2026-12-12-1801-01f270f', '--nginx', path.join(server.home, 'NGINX.CONF')]);
  assert.equal(res.status, 0, res.stdout + res.stderr);
  assert.match(res.stdout, /In produzione: 2026-12-12-1801-01f270f \(abcdef1\)/);
  // Order: pull, frontend into a new folder, nginx -t, stop, backup, new backend, reload.
  const calls = server.calls().split('\n');
  const at = (re) => calls.findIndex((c) => re.test(c));
  const order = [/^pull .*demo-backend/, /^run --rm -v .*frontend\.new:\/output/, /^exec shared-nginx nginx -t/, /compose .* stop backend/, /pg_dump/, /compose .* up -d backend/, /nginx -s reload/];
  const positions = order.map(at);
  assert.ok(positions.every((p, i) => p >= 0 && (i === 0 || p > positions[i - 1])), positions.join(','));
  assert.equal(readFileSync(path.join(server.site, 'image.env'), 'utf8'), 'SITE=demo\nREGISTRY=ghcr.io/fmc-info\nIMAGE_TAG=2026-12-12-1801-01f270f\nFRONTEND_TAG=2026-12-12-1801-01f270f\n');
  assert.equal(readFileSync(path.join(server.site, 'www', 'frontend', 'index.html'), 'utf8'), 'new\n');
  assert.equal(readFileSync(path.join(server.site, 'www', 'frontend.prev', 'index.html'), 'utf8'), 'old\n');
  assert.equal(readFileSync(path.join(server.site, 'prev', 'nginx', 'demo.conf'), 'utf8'), 'old conf\n');
  assert.equal(readFileSync(path.join(server.sites, 'shared-nginx', 'conf.d', 'demo.conf'), 'utf8'), 'new conf\n');

  // A second update, then the rollback puts back what ran before it.
  assert.equal(server.run(['demo', '2026-12-13-0900-1234567']).status, 0);
  const back = server.run(['demo', '--rollback']);
  assert.equal(back.status, 0, back.stdout + back.stderr);
  assert.match(back.stdout, /In produzione: 2026-12-12-1801-01f270f/);
  assert.match(readFileSync(path.join(server.site, 'image.env'), 'utf8'), /IMAGE_TAG=2026-12-12-1801-01f270f/);
  assert.match(readFileSync(path.join(server.site, 'releases.log'), 'utf8'), /rollback to 2026-12-12-1801-01f270f ok/);
});

test('update-site.sh --only frontend swaps only the frontend files, --only backend leaves them, and the rollback undoes each (P18)', { skip: isWindows && 'server script: bash on Linux' }, () => {
  const server = fakeServer();
  // An image.env written before P18: IMAGE_TAG holds for both images.
  write(server.site, 'image.env', 'SITE=demo\nREGISTRY=ghcr.io/fmc-info\nIMAGE_TAG=2026-12-12-1801-01f270f\n');
  // The images that run are on the server.
  writeFileSync(server.images, 'ghcr.io/fmc-info/demo-backend:2026-12-12-1801-01f270f\nghcr.io/fmc-info/demo-frontend:2026-12-12-1801-01f270f\n');
  const tags = () => readFileSync(path.join(server.site, 'image.env'), 'utf8');
  const res = server.run(['demo', '2026-12-17-0900-aaaaaaa', '--only', 'frontend']);
  assert.equal(res.status, 0, res.stdout + res.stderr);
  const calls = server.calls();
  assert.match(calls, /pull -q ghcr.io\/fmc-info\/demo-frontend:2026-12-17-0900-aaaaaaa/);
  assert.doesNotMatch(calls, /demo-backend:2026-12-17|stop backend|up -d backend|pg_dump/);
  assert.match(tags(), /IMAGE_TAG=2026-12-12-1801-01f270f\nFRONTEND_TAG=2026-12-17-0900-aaaaaaa/);
  assert.equal(readFileSync(path.join(server.site, 'www', 'frontend', 'index.html'), 'utf8'), 'new\n');
  assert.match(res.stdout, /In produzione: 2026-12-12-1801-01f270f \(abcdef1\), \S+; frontend 2026-12-17-0900-aaaaaaa \(abcdef1\)/);
  assert.match(readFileSync(path.join(server.site, 'releases.log'), 'utf8'), /update to 2026-12-17-0900-aaaaaaa \(only frontend\) ok/);

  // Rollback: the old frontend files and tags come back.
  const back = server.run(['demo', '--rollback']);
  assert.equal(back.status, 0, back.stdout + back.stderr);
  assert.equal(readFileSync(path.join(server.site, 'www', 'frontend', 'index.html'), 'utf8'), 'old\n');
  assert.match(back.stdout, /In produzione: 2026-12-12-1801-01f270f \(abcdef1\), [0-9-]+$/m);

  // --only backend: backup and new backend, frontend files and their tag untouched, no stale
  // frontend.prev left for a rollback to swap in.
  write(server.site, 'www/frontend.prev/index.html', 'older\n');
  const be = server.run(['demo', '2026-12-17-1000-bbbbbbb', '--only', 'backend']);
  assert.equal(be.status, 0, be.stdout + be.stderr);
  assert.doesNotMatch(server.calls(), /demo-frontend:2026-12-17-1000/);
  assert.match(server.calls(), /pg_dump/);
  assert.match(tags(), /IMAGE_TAG=2026-12-17-1000-bbbbbbb\nFRONTEND_TAG=2026-12-12-1801-01f270f/);
  assert.equal(existsSync(path.join(server.site, 'www', 'frontend.prev')), false);
  assert.equal(server.run(['demo', '--rollback']).status, 0);
  assert.equal(readFileSync(path.join(server.site, 'www', 'frontend', 'index.html'), 'utf8'), 'old\n');
  assert.match(tags(), /IMAGE_TAG=2026-12-12-1801-01f270f/);
});

test('update-site.sh removes the old images of the site after a successful update, never others (P21)', { skip: isWindows && 'server script: bash on Linux' }, () => {
  const server = fakeServer();
  const [old, a, b] = ['2026-11-01-0900-0000001', '2026-12-01-0900-aaaaaaa', '2026-12-02-0900-bbbbbbb'];
  const reg = 'ghcr.io/fmc-info';
  write(server.site, 'image.env', `SITE=demo\nREGISTRY=${reg}\nIMAGE_TAG=${a}\nFRONTEND_TAG=${a}\n`);
  writeFileSync(server.images, [`${reg}/demo-backend:${old}`, `${reg}/demo-frontend:${old}`, `${reg}/demo-backend:${a}`, `${reg}/demo-frontend:${a}`, `${reg}/other-backend:${old}`, 'ghcr.io/komoot/photon:0.7', `${reg}/demo-backendx:${old}`, ''].join('\n'));
  // Untagged: one of this site, one of another site, one shared by this site and another (stays).
  writeFileSync(server.dangling, `sha256:d1 ${reg}/demo-backend@sha256:aa\nsha256:d2 ${reg}/other-frontend@sha256:bb\nsha256:d3 ${reg}/demo-frontend@sha256:cc ${reg}/other-frontend@sha256:cc\n`);
  const res = server.run(['demo', b]);
  assert.equal(res.status, 0, res.stdout + res.stderr);
  // Kept: what runs (b) and the rollback (a); other sites, shared services and a look-alike name untouched.
  assert.deepEqual(server.localImages(), [`${reg}/demo-backend:${a}`, `${reg}/demo-backend:${b}`, `${reg}/demo-backendx:${old}`, `${reg}/demo-frontend:${a}`, `${reg}/demo-frontend:${b}`, `${reg}/other-backend:${old}`, 'ghcr.io/komoot/photon:0.7']);
  assert.equal(readFileSync(server.dangling, 'utf8'), `sha256:d2 ${reg}/other-frontend@sha256:bb\nsha256:d3 ${reg}/demo-frontend@sha256:cc ${reg}/other-frontend@sha256:cc\n`);
  assert.match(res.stdout, new RegExp(`cleanup: removed 3 image\\(s\\) of demo \\(${reg}/demo-backend:${old} ${reg}/demo-frontend:${old} sha256:d1 \\(untagged\\)\\), freed (\\d+ MB|unknown)`));
  assert.match(readFileSync(path.join(server.site, 'releases.log'), 'utf8'), /update to 2026-12-02-0900-bbbbbbb ok.*\n.*cleanup: removed 3 image/);
  // The line for Claude stays the last one.
  assert.match(res.stdout.trim().split('\n').at(-1), /update done\. Tell Claude: In produzione: 2026-12-02-0900-bbbbbbb/);
  assert.doesNotMatch(server.calls(), /image prune/);
});

test('update-site.sh: a removal that fails is a warning, and nothing is removed after a failed update or in a rollback (P21)', { skip: isWindows && 'server script: bash on Linux' }, () => {
  const reg = 'ghcr.io/fmc-info';
  const [old, a, b] = ['2026-11-01-0900-0000001', '2026-12-01-0900-aaaaaaa', '2026-12-02-0900-bbbbbbb'];
  const seed = (server) => {
    write(server.site, 'image.env', `SITE=demo\nREGISTRY=${reg}\nIMAGE_TAG=${a}\nFRONTEND_TAG=${a}\n`);
    writeFileSync(server.images, `${reg}/demo-backend:${old}\n${reg}/demo-frontend:${old}\n${reg}/demo-backend:${a}\n`);
  };
  const server = fakeServer();
  seed(server);
  const res = server.run(['demo', b], { FAIL_RM: `${reg}/demo-backend:${old}` });
  assert.equal(res.status, 0, res.stdout + res.stderr);
  assert.match(res.stdout, new RegExp(`warning: could not remove ${reg}/demo-backend:${old}`));
  assert.match(res.stdout, new RegExp(`cleanup: removed 1 image\\(s\\) of demo .*; not removed: ${reg}/demo-backend:${old}`));

  // A failed update (no health answer): the old images stay for the rollback.
  const failing = fakeServer({ healthCode: '500' });
  seed(failing);
  assert.equal(failing.run(['demo', b]).status, 1);
  assert.doesNotMatch(failing.calls(), /image rm/);
  assert.ok(failing.localImages().includes(`${reg}/demo-backend:${old}`));
  // The rollback removes nothing either.
  write(path.join(failing.home, 'bin'), 'curl', '#!/bin/bash\necho 200\n');
  assert.equal(failing.run(['demo', '--rollback']).status, 0);
  assert.doesNotMatch(failing.calls(), /image rm/);
});

test('update-site.sh --only keeps the tag of the other image; the rollback pulls a previous image that is gone (P21, P11)', { skip: isWindows && 'server script: bash on Linux' }, () => {
  const reg = 'ghcr.io/fmc-info';
  const [a, b, c] = ['2026-12-01-0900-aaaaaaa', '2026-12-02-0900-bbbbbbb', '2026-12-03-0900-ccccccc'];
  const server = fakeServer();
  write(server.site, 'image.env', `SITE=demo\nREGISTRY=${reg}\nIMAGE_TAG=${a}\nFRONTEND_TAG=${a}\n`);
  writeFileSync(server.images, `${reg}/demo-backend:${a}\n${reg}/demo-frontend:${a}\n`);
  // --only backend: the frontend of a stays (it runs), the backend of a stays (rollback).
  assert.equal(server.run(['demo', b, '--only', 'backend']).status, 0);
  assert.deepEqual(server.localImages(), [`${reg}/demo-backend:${a}`, `${reg}/demo-backend:${b}`, `${reg}/demo-frontend:${a}`]);
  // --only frontend: backend b runs, frontend c runs, prev is b + a: backend a goes.
  assert.equal(server.run(['demo', c, '--only', 'frontend']).status, 0);
  assert.deepEqual(server.localImages(), [`${reg}/demo-backend:${b}`, `${reg}/demo-frontend:${a}`, `${reg}/demo-frontend:${c}`]);

  // Rollback with the previous image present: no pull.
  const before = server.calls().length;
  assert.equal(server.run(['demo', '--rollback']).status, 0);
  assert.doesNotMatch(server.calls().slice(before), /^pull/m);

  // Rollback with the previous backend image removed by hand: pulled first.
  const other = fakeServer();
  write(other.site, 'image.env', `SITE=demo\nREGISTRY=${reg}\nIMAGE_TAG=${a}\nFRONTEND_TAG=${a}\n`);
  assert.equal(other.run(['demo', b]).status, 0);
  writeFileSync(other.images, `${reg}/demo-backend:${b}\n${reg}/demo-frontend:${b}\n`);
  const back = other.run(['demo', '--rollback']);
  assert.equal(back.status, 0, back.stdout + back.stderr);
  assert.match(back.stdout, new RegExp(`${reg}/demo-backend:${a} is no longer on the server: pulling it from the registry`));
  assert.ok(other.localImages().includes(`${reg}/demo-backend:${a}`));

  // Not in the registry either: a clear message and nothing touched.
  const gone = fakeServer();
  write(gone.site, 'image.env', `SITE=demo\nREGISTRY=${reg}\nIMAGE_TAG=${a}\nFRONTEND_TAG=${a}\n`);
  assert.equal(gone.run(['demo', b]).status, 0);
  writeFileSync(gone.images, '');
  const failed = gone.run(['demo', '--rollback'], { FAIL_PULL: '1' });
  assert.equal(failed.status, 1);
  assert.match(failed.stderr, new RegExp(`cannot pull ${reg}/demo-backend:${a} for the rollback: the registry does not have it`));
  assert.match(readFileSync(path.join(gone.site, 'image.env'), 'utf8'), new RegExp(`IMAGE_TAG=${b}`));
  assert.equal(readFileSync(path.join(gone.site, 'www', 'frontend', 'index.html'), 'utf8'), 'new\n');
});

test('update-site.sh --only refuses a wrong value, a site with nothing running and the other modes (P18)', { skip: isWindows && 'server script: bash on Linux' }, () => {
  const server = fakeServer();
  for (const args of [['demo', '2026-12-17-0900-aaaaaaa', '--only', 'db'], ['demo', '2026-12-17-0900-aaaaaaa', '--only', 'frontend'], ['demo', '2026-12-17-0900-aaaaaaa', '--only', 'backend', '--test-migrations']]) {
    const res = server.run(args);
    assert.equal(res.status, 1, args.join(' '));
    assert.match(res.stderr, /--only/);
  }
  assert.doesNotMatch(server.calls(), /pull/);
});

test('update-site.sh puts the nginx files back when nginx -t fails, before stopping anything (P09)', { skip: isWindows && 'server script: bash on Linux' }, () => {
  const server = fakeServer({ nginxFails: true });
  write(server.home, 'NGINX.CONF', 'broken conf\n');
  const res = server.run(['demo', '2026-12-12-1801-01f270f', '--nginx', path.join(server.home, 'NGINX.CONF')]);
  assert.equal(res.status, 1);
  assert.match(res.stderr, /nginx -t failed/);
  assert.equal(readFileSync(path.join(server.sites, 'shared-nginx', 'conf.d', 'demo.conf'), 'utf8'), 'old conf\n');
  assert.doesNotMatch(server.calls(), /stop backend|pg_dump/);
});

test('update-site.sh accepts a rollback to an image without /api/health/ when the home page answers (P10)', { skip: isWindows && 'server script: bash on Linux' }, () => {
  const server = fakeServer({ healthCode: '404' });
  write(server.site, 'image.env', 'SITE=demo\nREGISTRY=ghcr.io/fmc-info\nIMAGE_TAG=2026-10-17-1646-77a8e5b\n');
  // The fake curl answers 404 for the health URL and for the home page: no 200 anywhere fails.
  const res = server.run(['demo', '2026-12-12-1801-01f270f']);
  assert.equal(res.status, 1);
  assert.match(res.stderr, /FAILED. Roll back with/);
  write(path.join(server.home, 'bin'), 'curl', '#!/bin/bash\ncase "$*" in *api/health*) echo 404 ;; *) echo 200 ;; esac\n');
  const ok = server.run(['demo', '--rollback']);
  assert.equal(ok.status, 0, ok.stdout + ok.stderr);
  assert.match(ok.stdout, /older than P10/);
});

/**
 * install.sh of the shared Valkey in a temporary folder, with a fake docker that answers like
 * Valkey with the ACL of install.sh (default only PING, sites only under their prefix, no command
 * that lists keys) and logs every call. `leak` makes SCAN answer with a key of another site.
 */
const valkeyInstall = ({ leak = false } = {}) => {
  const dir = mkdtempSync(path.join(tmpdir(), 'fmc-valkey-'));
  for (const f of ['compose.yml', 'install.sh']) copyFileSync(path.resolve(import.meta.dirname, '..', 'templates', 'services', 'valkey', f), path.join(dir, f));
  const bin = path.join(dir, 'bin');
  mkdirSync(bin);
  writeFileSync(path.join(bin, 'docker'), [
    '#!/usr/bin/env bash',
    'echo "$*" >> "$FAKE_LOG"',
    'case "$*" in',
    '  "network inspect app_net") exit 0 ;;',
    '  inspect*) echo valkey/valkey:9.2.2-alpine ;;',
    '  *" ping") echo PONG ;;',
    '  *"get fmc-check") echo "NOPERM User default has no permissions" ;;',
    '  *"--user "*" zadd fmc-check"*) echo "NOPERM No permissions to access a key" ;;',
    '  *"--user "*" zadd "*":fmc-check"*) echo 1 ;;',
    '  *"--user "*" del "*) echo 1 ;;',
    leak ? '  *"--user "*" scan 0") printf "0\\nother:secret\\n" ;;' : '',
    '  *"--user "*" scan "*|*"--user "*" randomkey"|*"--user "*" keys "*|*"--user "*" dbsize") echo "NOPERM User has no permissions to run this command" ;;',
    'esac',
    '',
  ].join('\n'), { mode: 0o755 });
  const log = path.join(dir, 'calls.log');
  const env = { ...process.env, PATH: `${bin}${path.delimiter}${process.env.PATH}`, FAKE_LOG: log, VALKEY_POLL_SECONDS: '0' };
  const install = () => spawnSync('bash', [path.join(dir, 'install.sh')], { encoding: 'utf8', env });
  return { dir, log, install, sites: path.join(dir, 'sites.env') };
};

/** Commands of a site user in users.acl: only what channels_redis (RedisChannelLayer) runs. */
const valkeySiteCommands = '+ping +hello +select +client|setinfo +client|setname +multi +exec +discard +eval +zadd +zcount +zpopmin +bzpopmin +zrange +zrem +zremrangebyscore +expire +del';

test('valkey install.sh writes one ACL user per site from sites.env and checks the prefixes (P19)', { skip: isWindows && 'server script: bash on Linux' }, () => {
  const { dir, log, install, sites } = valkeyInstall();
  const pw1 = 'a'.repeat(64);
  const pw2 = 'b1'.repeat(20);

  // No sites.env, or readable by others: nothing is started.
  assert.match(install().stderr, /sites\.env is missing/);
  writeFileSync(sites, `# comment\npharmastaff=${pw1}\r\nbartolomeo=${pw2}\n`, { mode: 0o644 });
  chmodSync(sites, 0o644);
  assert.match(install().stderr, /permissions 644/);
  chmodSync(sites, 0o600);

  const first = install();
  assert.equal(first.status, 0, first.stdout + first.stderr);
  const sha = (text) => createHash('sha256').update(text).digest('hex');
  assert.equal(readFileSync(path.join(dir, 'users.acl'), 'utf8'), [
    'user default on nopass resetkeys resetchannels -@all +ping',
    `user pharmastaff on #${sha(pw1)} resetkeys ~pharmastaff:* resetchannels -@all ${valkeySiteCommands}`,
    `user bartolomeo on #${sha(pw2)} resetkeys ~bartolomeo:* resetchannels -@all ${valkeySiteCommands}`,
    '',
  ].join('\n'));
  const calls = readFileSync(log, 'utf8');
  assert.match(calls, /up -d --force-recreate/);
  // The passwords never go on the command line of docker.
  assert.doesNotMatch(calls, new RegExp(pw1));
  assert.match(calls, /-e REDISCLI_AUTH -e VALKEYCLI_AUTH /);
  assert.match(first.stdout, /users: pharmastaff bartolomeo/);

  // Same users again: no recreation.
  writeFileSync(log, '');
  assert.equal(install().status, 0);
  assert.doesNotMatch(readFileSync(log, 'utf8'), /force-recreate/);

  // Invalid lines are refused before anything changes.
  for (const [content, message] of [
    [`Pharma=${pw1}\n`, /invalid site name/],
    [`default=${pw1}\n`, /health check/],
    ['shop=short\n', /shorter than 32/],
    [`shop=${'x'.repeat(31)}-\n`, /only letters and digits/],
    [`shop=${pw1}\nshop=${pw2}\n`, /appears twice/],
    ['# nothing\n', /no site in sites\.env/],
  ]) {
    writeFileSync(sites, content);
    const res = install();
    assert.equal(res.status, 1, content);
    assert.match(res.stderr, message);
  }
});

test('valkey install.sh stops when a site can see the key names of the other sites (P19)', { skip: isWindows && 'server script: bash on Linux' }, () => {
  const { install, sites } = valkeyInstall({ leak: true });
  writeFileSync(sites, `pharmastaff=${'a'.repeat(64)}\n`, { mode: 0o600 });
  chmodSync(sites, 0o600);
  const res = install();
  assert.equal(res.status, 1);
  assert.match(res.stderr, /pharmastaff can run 'scan 0' and see the key names of the other sites/);
});

const valkeyImage = readFileSync(path.resolve(import.meta.dirname, '..', 'templates', 'services', 'valkey', 'compose.yml'), 'utf8').match(/image: (\S+)/)[1];

const valkeyDocker = !isWindows && spawnSync('docker', ['info'], { encoding: 'utf8' }).status === 0;

test('valkey users.acl on a real Valkey: a site sees only its own prefix, also in the key names, and channels_redis works (P19)', { skip: valkeyDocker ? false : 'needs Linux and Docker' }, (t) => {
  // users.acl written by install.sh (fake docker), then loaded by the real Valkey of compose.yml.
  const { dir, install, sites } = valkeyInstall();
  const pw = { alpha: 'a1'.repeat(20), beta: 'b2'.repeat(20) };
  writeFileSync(sites, `alpha=${pw.alpha}\nbeta=${pw.beta}\n`, { mode: 0o600 });
  chmodSync(sites, 0o600);
  assert.equal(install().status, 0);
  const name = `fmc-test-valkey-${process.pid}`;
  const started = spawnSync('docker', ['run', '-d', '--rm', '--name', name, '-p', '127.0.0.1::6379', '-v', `${path.join(dir, 'users.acl')}:/etc/valkey/users.acl:ro`, valkeyImage, 'valkey-server', '--aclfile', '/etc/valkey/users.acl', '--save', '', '--appendonly', 'no'], { encoding: 'utf8' });
  assert.equal(started.status, 0, started.stderr);
  t.after(() => spawnSync('docker', ['rm', '-f', name], { encoding: 'utf8' }));
  // The password reaches valkey-cli through the environment, as in install.sh.
  const as = (site, ...args) => {
    const res = spawnSync('docker', ['exec', '-e', `REDISCLI_AUTH=${pw[site]}`, name, 'valkey-cli', '--no-auth-warning', '--user', site, ...args], { encoding: 'utf8' });
    return (res.stdout + res.stderr).trim();
  };
  let ready = '';
  for (let i = 0; i < 50 && ready !== 'PONG'; i++) {
    ready = as('alpha', 'ping');
    if (ready !== 'PONG') spawnSync('sleep', ['0.2']);
  }
  assert.equal(ready, 'PONG');

  // beta keeps a key in database 0 and one in database 3.
  assert.equal(as('beta', 'zadd', 'beta:room-42', '1', 'x'), '1');
  assert.equal(as('beta', '-n', '3', 'zadd', 'beta:room-43', '1', 'x'), '1');
  assert.equal(as('beta', 'eval', 'return 1', '0'), '1');

  // alpha works under its own prefix...
  assert.equal(as('alpha', 'zadd', 'alpha:room', '1', 'x'), '1');
  assert.equal(as('alpha', '-n', '3', 'zrange', 'alpha:room', '0', '-1'), '');
  // ...and sees nothing of beta: no key, no key name, no count, no script or function, no channel.
  for (const db of ['0', '3']) {
    for (const command of [['scan', '0'], ['scan', '0', 'match', 'beta:*'], ['randomkey'], ['keys', '*'], ['dbsize'], ['info', 'keyspace'], ['memory', 'stats'], ['object', 'encoding', 'beta:room-42'], ['exists', 'beta:room-42'], ['type', 'beta:room-42'], ['zrange', 'beta:room-42', '0', '-1'], ['del', 'beta:room-42'], ['function', 'list'], ['function', 'flush'], ['script', 'exists', 'e0e1f9fabfc9d4800c877a703b823ac0578ff8db'], ['script', 'flush'], ['client', 'list'], ['slowlog', 'get'], ['pubsub', 'channels'], ['subscribe', 'beta:x'], ['acl', 'list'], ['acl', 'users'], ['config', 'get', '*'], ['flushdb'], ['set', 'alpha:x', '1']]) {
      const out = as('alpha', '-n', db, ...command);
      assert.match(out, /NOPERM|no permissions/i, `alpha ran ${command.join(' ')} in database ${db}: ${out}`);
      assert.doesNotMatch(out, /room-4/, command.join(' '));
    }
    // Commands called from a script pass through the same list.
    for (const script of ["return redis.call('scan', '0')", "return redis.call('randomkey')", "return redis.call('zrange', 'beta:room-42', 0, -1)"]) {
      const out = as('alpha', '-n', db, 'eval', script, '0');
      assert.match(out, /ACL failure in script/, `${script}: ${out}`);
      assert.doesNotMatch(out, /room-4/, script);
    }
  }

  // channels_redis (RedisChannelLayer) with the prefix of the site: send, groups, receive. Only
  // with a Python that has channels_redis; outside its prefix Valkey refuses.
  const python = [process.env.FMC_TEST_PYTHON, 'python3', 'python'].filter(Boolean).find((p) => spawnSync(p, ['-c', 'import channels_redis'], { encoding: 'utf8' }).status === 0);
  if (!python) {
    t.diagnostic('channels_redis not installed: channel layer part skipped');
    return;
  }
  const port = spawnSync('docker', ['port', name, '6379/tcp'], { encoding: 'utf8' }).stdout.trim().split(/\r?\n/)[0].split(':').pop();
  const layer = [
    'import asyncio, sys',
    'from channels_redis.core import RedisChannelLayer',
    'async def main():',
    '    layer = RedisChannelLayer(hosts=[sys.argv[1]], prefix=sys.argv[2])',
    '    channel = await layer.new_channel()',
    '    await layer.group_add("room", channel)',
    '    await layer.send(channel, {"type": "chat.message", "n": 1})',
    '    first = await layer.receive(channel)',
    '    await layer.group_send("room", {"type": "chat.message", "n": 2})',
    '    second = await layer.receive(channel)',
    '    await layer.group_discard("room", channel)',
    '    await layer.close_pools()',
    '    print(first["n"], second["n"])',
    'asyncio.run(main())',
  ].join('\n');
  const url = `redis://alpha:${pw.alpha}@127.0.0.1:${port}/2`;
  const ok = spawnSync(python, ['-c', layer, url, 'alpha:'], { encoding: 'utf8' });
  assert.equal(ok.stdout.trim(), '1 2', ok.stderr);
  const other = spawnSync(python, ['-c', layer, url, 'beta:'], { encoding: 'utf8' });
  assert.notEqual(other.status, 0);
  assert.match(other.stderr, /NoPermissionError|NOPERM|No permissions/);
});
