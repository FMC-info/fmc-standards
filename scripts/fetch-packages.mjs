#!/usr/bin/env node
// Downloads the shared packages of an FMC project from their GitHub releases (fmc-standards X59, K04).
// Self-contained (no imports from the plugin) because projects keep a copy in .claude/standards/
// for their CI. It needs Node 20 or newer and nothing else.
//
// The project pins a version by naming the built file of the release:
//   django/requirements.txt     ./vendor/fmc_django-X.Y.Z-py3-none-any.whl
//   angular/package.json        "@fmc/ui": "file:vendor/fmc-ui-X.Y.Z.tgz"
// The script reads those two lines, downloads each file and the SHA256SUMS of its release through
// the GitHub API, checks the SHA-256 and writes the file in django/vendor/ or angular/vendor/ (never
// committed). pip and npm then install from the file, with no network access to GitHub: the Docker
// build needs no token, it only copies vendor/.
//
// The repositories are treated as private even while they are public: a token is always required.
//   - In CI (CI or GITHUB_ACTIONS set): only FMC_PACKAGES_TOKEN, a token that can read the two package
//     repositories. The token of the workflow (GITHUB_TOKEN, GH_TOKEN) is never used: it cannot read
//     another private repository, and using it would hide the problem while the packages are public.
//   - On a PC: FMC_PACKAGES_TOKEN, or else the login of gh ("gh auth token"), or else the credential
//     git already has for github.com (Git Credential Manager on Windows).
//
// A file already in vendor/ whose SHA-256 is the one recorded at its download is kept: no network,
// no token. Older versions of the same package are removed from vendor/.
//
// Usage (from the project root, or with --root):
//   node fetch-packages.mjs [--only django|angular] [--force] [--json] [--root <dir>]
// Exit codes: 0 every pinned package is in vendor/ (or the project pins none), 1 a package could
// not be fetched or the project still uses the old release URL, 2 wrong usage.

import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, readdirSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import path from 'node:path';

const OWNER = 'FMC-info';
const API = (process.env.FMC_PACKAGES_API || 'https://api.github.com').replace(/\/+$/, '');
const VERSION = String.raw`(\d+\.\d+\.\d+)`;

const PACKAGES = [
  {
    side: 'django',
    name: 'fmc-django',
    repo: 'fmc-django',
    pinFile: 'django/requirements.txt',
    form: './vendor/fmc_django-X.Y.Z-py3-none-any.whl',
    fileRe: new RegExp(`^fmc_django-${VERSION}-py3-none-any\\.whl$`),
    /** The pinned file name, or '' when the requirements do not pin the package from vendor/. */
    pin(text) {
      for (const raw of text.split(/\r?\n/)) {
        const line = raw.replace(/\s+#.*$/, '').trim();
        const m = /^(?:\.\/)?vendor\/(fmc_django-\d+\.\d+\.\d+-py3-none-any\.whl)$/.exec(line);
        if (m) return m[1];
      }
      return '';
    },
    oldForm: (text) => /^\s*fmc-django\s*@\s*https?:\/\//m.test(text),
  },
  {
    side: 'angular',
    name: '@fmc/ui',
    repo: 'fmc-ui',
    pinFile: 'angular/package.json',
    form: '"@fmc/ui": "file:vendor/fmc-ui-X.Y.Z.tgz"',
    fileRe: new RegExp(`^fmc-ui-${VERSION}\\.tgz$`),
    pin(text) {
      const m = /^file:(?:\.\/)?vendor\/(fmc-ui-\d+\.\d+\.\d+\.tgz)$/.exec(this.declared(text));
      return m ? m[1] : '';
    },
    declared(text) {
      try {
        const pkg = JSON.parse(text);
        return String(pkg.dependencies?.['@fmc/ui'] ?? pkg.devDependencies?.['@fmc/ui'] ?? '');
      } catch {
        return '';
      }
    },
    oldForm(text) {
      return /^https?:\/\//.test(this.declared(text));
    },
  },
];

const args = process.argv.slice(2);
const usage = 'usage: node fetch-packages.mjs [--only django|angular] [--force] [--json] [--root <dir>]';
const options = { only: '', force: false, json: false, root: process.cwd() };
for (let i = 0; i < args.length; i += 1) {
  const arg = args[i];
  if (arg === '--force') options.force = true;
  else if (arg === '--json') options.json = true;
  else if (arg === '--only' && ['django', 'angular'].includes(args[i + 1])) options.only = args[(i += 1)];
  else if (arg === '--root' && args[i + 1]) options.root = path.resolve(args[(i += 1)]);
  else {
    process.stderr.write(`${usage}\n`);
    process.exit(2);
  }
}

const sha256 = (buffer) => createHash('sha256').update(buffer).digest('hex');
const inCi = Boolean(process.env.CI || process.env.GITHUB_ACTIONS);

/** Output of a command, or '' when it is missing or fails. Never prompts. */
function quiet(command, commandArgs, input) {
  const result = spawnSync(command, commandArgs, {
    input,
    encoding: 'utf8',
    env: { ...process.env, GIT_TERMINAL_PROMPT: '0', GCM_INTERACTIVE: 'never' },
    stdio: ['pipe', 'pipe', 'ignore'],
    shell: false,
    timeout: 20000,
  });
  return result.status === 0 ? String(result.stdout || '') : '';
}

let cachedToken;
/** { token, source } or { token: '', hint } when there is none. */
function findToken() {
  if (cachedToken) return cachedToken;
  const own = (process.env.FMC_PACKAGES_TOKEN || '').trim();
  if (own) cachedToken = { token: own, source: 'FMC_PACKAGES_TOKEN' };
  else if (inCi) {
    cachedToken = {
      token: '',
      hint: 'FMC_PACKAGES_TOKEN is not set: add it as a secret of this repository (a token that can read the contents of fmc-django and fmc-ui) and pass it in the env: of the step. The token of the workflow is never used (K04).',
    };
  } else {
    const gh = quiet('gh', ['auth', 'token']).trim();
    if (gh) cachedToken = { token: gh, source: 'gh auth token' };
    else {
      const filled = quiet('git', ['credential', 'fill'], 'protocol=https\nhost=github.com\n\n');
      const password = /^password=(.+)$/m.exec(filled)?.[1]?.trim() || '';
      cachedToken = password
        ? { token: password, source: 'git credential' }
        : { token: '', hint: 'no GitHub login found: run "gh auth login", or set FMC_PACKAGES_TOKEN to a token that can read fmc-django and fmc-ui (K04).' };
    }
  }
  return cachedToken;
}

async function api(url, token, accept) {
  let response;
  try {
    response = await fetch(url, {
      headers: { Authorization: `Bearer ${token}`, Accept: accept, 'User-Agent': 'fmc-fetch-packages', 'X-GitHub-Api-Version': '2022-11-28' },
      redirect: 'follow',
    });
  } catch (error) {
    throw new Error(`cannot reach ${new URL(url).host}: ${error.cause?.code || error.message}`);
  }
  if (response.ok) return response;
  if (response.status === 401) throw new Error('GitHub refused the token (401): it is wrong or expired.');
  if (response.status === 403 || response.status === 404) {
    throw new Error(`GitHub answered ${response.status}: the release does not exist, or the token cannot read this repository (a private repository answers 404 to a token without access).`);
  }
  throw new Error(`GitHub answered ${response.status} for ${url}`);
}

async function download(pkg, file, token) {
  const version = pkg.fileRe.exec(file)[1];
  const release = await (await api(`${API}/repos/${OWNER}/${pkg.repo}/releases/tags/v${version}`, token, 'application/vnd.github+json')).json();
  const asset = (name) => (release.assets || []).find((a) => a.name === name);
  const wanted = asset(file);
  const sums = asset('SHA256SUMS');
  if (!wanted) throw new Error(`release v${version} of ${pkg.repo} has no file ${file}`);
  if (!sums) throw new Error(`release v${version} of ${pkg.repo} has no SHA256SUMS: the file cannot be checked`);
  const binary = (a) => api(`${API}/repos/${OWNER}/${pkg.repo}/releases/assets/${a.id}`, token, 'application/octet-stream');
  const sumsText = await (await binary(sums)).text();
  const expected = sumsText.split(/\r?\n/).map((line) => /^([0-9a-f]{64})\s+\*?(.+)$/.exec(line.trim())).find((m) => m && path.basename(m[2]) === file)?.[1];
  if (!expected) throw new Error(`SHA256SUMS of v${version} does not list ${file}`);
  const content = Buffer.from(await (await binary(wanted)).arrayBuffer());
  const actual = sha256(content);
  if (actual !== expected) throw new Error(`SHA-256 of ${file} is ${actual}, SHA256SUMS says ${expected}: nothing written`);
  return { content, hash: actual };
}

async function handle(pkg) {
  const result = { package: pkg.name, side: pkg.side, file: '', status: '', detail: '' };
  const pinPath = path.join(options.root, pkg.pinFile);
  if (!existsSync(pinPath)) return { ...result, status: 'skipped', detail: `no ${pkg.pinFile}` };
  const text = readFileSync(pinPath, 'utf8');
  const file = pkg.pin(text);
  if (!file) {
    if (pkg.oldForm(text)) {
      return { ...result, status: 'error', detail: `${pkg.pinFile} still installs ${pkg.name} from a release URL: pin the file instead, ${pkg.form} (K04)` };
    }
    return { ...result, status: 'skipped', detail: `${pkg.pinFile} does not pin ${pkg.name} from vendor/` };
  }
  result.file = `${pkg.side}/vendor/${file}`;
  const vendor = path.join(options.root, pkg.side, 'vendor');
  const target = path.join(vendor, file);
  const stamp = `${target}.sha256`;

  const clean = () => {
    for (const other of readdirSync(vendor)) {
      const base = other.replace(/\.sha256$/, '');
      if (base !== file && pkg.fileRe.test(base)) rmSync(path.join(vendor, other), { force: true });
    }
  };

  if (!options.force && existsSync(target) && existsSync(stamp) && readFileSync(stamp, 'utf8').trim() === sha256(readFileSync(target))) {
    clean();
    return { ...result, status: 'present', detail: 'already in vendor/, SHA-256 unchanged since its download' };
  }

  const { token, source, hint } = findToken();
  if (!token) return { ...result, status: 'error', detail: hint };
  try {
    const { content, hash } = await download(pkg, file, token);
    mkdirSync(vendor, { recursive: true });
    writeFileSync(`${target}.part`, content);
    renameSync(`${target}.part`, target);
    writeFileSync(stamp, `${hash}\n`);
    clean();
    return { ...result, status: 'downloaded', detail: `${content.length} bytes, SHA-256 checked against the release (token from ${source})` };
  } catch (error) {
    rmSync(`${target}.part`, { force: true });
    return { ...result, status: 'error', detail: error.message };
  }
}

const results = [];
for (const pkg of PACKAGES.filter((p) => !options.only || p.side === options.only)) results.push(await handle(pkg));

const failed = results.some((r) => r.status === 'error');
if (options.json) process.stdout.write(`${JSON.stringify(results, null, 2)}\n`);
else {
  for (const r of results) process.stdout.write(`${r.status.padEnd(10)} ${r.package}${r.file ? ` -> ${r.file}` : ''}: ${r.detail}\n`);
  process.stdout.write(`fetch-packages: ${failed ? 'FAILED' : 'ok'}\n`);
}
process.exit(failed ? 1 : 0);
