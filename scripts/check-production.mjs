#!/usr/bin/env node
// Production configuration check (fmc-standards X18): reads the files that go to the server and
// runs Django's deploy checks, without AI and without the real .env. Self-contained (no imports
// from the plugin) because projects keep a copy in .claude/standards/ for their CI.
//
// What it checks:
//   P14  NGINX.CONF: X-Forwarded-For never from $proxy_add_x_forwarded_for (the client could choose
//        its own IP), log_format without $request, $request_uri, $args, $query_string, $http_referer.
//   P02  django/Dockerfile: the last stage runs as a non-root USER.
//   P07  django/.dockerignore and angular/.dockerignore exclude .env.
//   P05  both Dockerfiles label the image with its commit (org.opencontainers.image.revision); no
//        "latest" tag in the workflows and compose files of the repository.
//   P03  the frontend image empties /output before copying its files.
//   A23  angular/src/index.html has no inline script nor on...= attribute (the CSP blocks them), and the
//        production build of angular/angular.json does not inline the critical CSS (it loads it with onload).
//   D08  manage.py check --deploy --fail-level WARNING with the production settings and a fake
//        .env built from django/.env.example (the real .env is never read). The secrets of the fake
//        .env are generated here, never taken from .env.example: SECRET_KEY random, every other
//        secret a valid Fernet key (32 random bytes, url-safe base64), so an encryption key works.
//   E02  django/.env.example holds no value that looks like a real secret (a long random string
//        with digits and letters): copied to a server, the site would start with a public key.
//        Secrets are the keys ending in SECRET, SECRET_KEY, PASSWORD, PASSWD, TOKEN, API_KEY,
//        PRIVATE_KEY, ENCRYPTION_KEY, SIGNING_KEY, ACCESS_KEY, FERNET_KEY(S), SALT, plus the names in
//        "checkProduction": {"secretKeys": [...]} of .claude/fmc.json.
//
// Usage (from the project root, or with --root):
//   node check-production.mjs [--json] [--no-deploy-check] [--root <dir>]
// The production settings module is config.settings.prod, or "productionSettings" in .claude/fmc.json.
// Exit codes: 0 no errors, 1 errors found.

import { spawnSync } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import { existsSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';

const args = process.argv.slice(2);
const json = args.includes('--json');
const root = path.resolve(args.includes('--root') ? args[args.indexOf('--root') + 1] : process.cwd());
const isWindows = process.platform === 'win32';
const findings = [];
const notes = [];
const report = (file, line, rule, level, message) => findings.push({ file, line, rule, level, message });

const readText = (file) => (existsSync(file) ? readFileSync(file, 'utf8') : null);
const lineOf = (text, index) => text.slice(0, index).split('\n').length;
let fmcSettings = {};
try {
  fmcSettings = JSON.parse(readText(path.join(root, '.claude', 'fmc.json')) || '{}');
} catch {
  fmcSettings = {};
}

// --- P14: nginx --------------------------------------------------------------------------------
/** Comments become spaces, so positions and line numbers stay the same. */
function stripNginxComments(text) {
  return text.replace(/(^|[\s;{}])#[^\n]*/g, (m, lead) => lead + ' '.repeat(m.length - lead.length));
}

function checkNginx() {
  const name = readdirSync(root).find((f) => f.toLowerCase() === 'nginx.conf');
  if (!name) return notes.push('no NGINX.CONF in the project root: nginx not checked');
  const text = stripNginxComments(readText(path.join(root, name)));
  for (const m of text.matchAll(/\$proxy_add_x_forwarded_for\b/g)) {
    report(name, lineOf(text, m.index), 'P14', 'error', 'X-Forwarded-For from $proxy_add_x_forwarded_for: the visitor can add a fake IP. Use $remote_addr.');
  }
  for (const m of text.matchAll(/\blog_format\s+\S+([^;]*);/g)) {
    const forbidden = [...m[1].matchAll(/\$(request|request_uri|args|query_string|http_referer)\b(?!_)/g)].map((v) => v[0]);
    for (const variable of new Set(forbidden)) {
      report(name, lineOf(text, m.index), 'P14', 'error', `log_format writes ${variable}: query strings and referers may carry tokens, never log them.`);
    }
  }
}

// --- P02: backend image user -------------------------------------------------------------------
function checkDockerfile() {
  const file = path.join('django', 'Dockerfile');
  const text = readText(path.join(root, file));
  if (text === null) return notes.push('no django/Dockerfile: image user not checked');
  const shown = file.split(path.sep).join('/');
  const lines = text.split(/\r?\n/);
  const lastFrom = lines.findLastIndex((l) => /^\s*FROM\s/i.test(l));
  const users = lines.map((l, i) => ({ i, m: l.match(/^\s*USER\s+(\S+)/i) })).filter((u) => u.m && u.i > lastFrom);
  const last = users.at(-1);
  if (!last) {
    report(shown, lastFrom + 1, 'P02', 'error', 'The last stage has no USER: the backend would run as root.');
  } else if (/^(root|0)(:.*)?$/.test(last.m[1])) {
    report(shown, last.i + 1, 'P02', 'error', `The last stage runs as ${last.m[1]}: use a non-root user.`);
  }
}

// --- P05: commit label, no "latest" -------------------------------------------------------------
/** The lines of the last stage of a Dockerfile, with their line numbers. */
function lastStage(text) {
  const lines = text.split(/\r?\n/);
  const start = lines.findLastIndex((l) => /^\s*FROM\s/i.test(l));
  return lines.map((l, i) => ({ l, n: i + 1 })).slice(Math.max(start, 0));
}

function checkRevisionLabel() {
  for (const side of ['django', 'angular']) {
    const text = readText(path.join(root, side, 'Dockerfile'));
    if (text === null) continue;
    const stage = lastStage(text);
    if (!stage.some(({ l }) => /^\s*LABEL\s.*org\.opencontainers\.image\.revision\s*=/i.test(l))) {
      report(`${side}/Dockerfile`, stage[0]?.n || 1, 'P05', 'error', 'The last stage has no LABEL org.opencontainers.image.revision=$REVISION: the image would not say which commit it comes from (ARG REVISION, passed by the release workflow).');
    }
  }
}

/** Workflows and compose files of the repository: images only by their own tag. */
function checkNoLatest() {
  const files = [];
  const workflows = path.join(root, '.github', 'workflows');
  if (existsSync(workflows)) for (const f of readdirSync(workflows)) if (/\.ya?ml$/i.test(f)) files.push(path.join('.github', 'workflows', f));
  const walkCompose = (dir, depth) => {
    if (depth > 3 || !existsSync(path.join(root, dir))) return;
    for (const entry of readdirSync(path.join(root, dir), { withFileTypes: true })) {
      if (entry.isDirectory() && !['node_modules', '.git', '.venv', 'venv', 'dist', '.angular'].includes(entry.name)) walkCompose(path.join(dir, entry.name), depth + 1);
      else if (entry.isFile() && /^(docker-)?compose[^/]*\.ya?ml$/i.test(entry.name)) files.push(path.join(dir, entry.name));
    }
  };
  walkCompose('.', 0);
  for (const file of files) {
    const text = readText(path.join(root, file));
    const shown = file.split(path.sep).join('/').replace(/^\.\//, '');
    for (const m of text.matchAll(/^[^#\n]*?[\w./-]+:latest\b/gm)) {
      // runs-on: ubuntu-latest is a runner, not an image.
      if (/runs-on\s*:/.test(m[0])) continue;
      report(shown, lineOf(text, m.index), 'P05', 'error', 'Image with the "latest" tag: images are built, published and used only by their own tag (YYYY-MM-DD-HHMM-<hash>).');
    }
  }
}

// --- P03: frontend copy without leftovers ---------------------------------------------------------
function checkFrontendCopy() {
  const text = readText(path.join(root, 'angular', 'Dockerfile'));
  if (text === null) return;
  const stage = lastStage(text);
  const cmd = stage.filter(({ l }) => /^\s*(CMD|ENTRYPOINT)\s/i.test(l)).at(-1);
  if (!cmd || !/\/output/.test(cmd.l)) return;
  if (!/(find\s+\/output\b[^"\]]*-delete|rm\s+-r?f?r?\s+\/output\/)/.test(cmd.l)) {
    report('angular/Dockerfile', cmd.n, 'P03', 'error', 'The frontend copies into /output without emptying it first: files of another version stay there. Start the command with "find /output -mindepth 1 -delete &&".');
  }
}

// --- P07: .env out of the images ---------------------------------------------------------------
/** Docker ignore pattern to a regular expression (enough for the patterns used for .env). */
// --- A23: what the CSP blocks in the frontend ---------------------------------------------------
function checkCspBuild() {
  const index = readText(path.join(root, 'angular', 'src', 'index.html'));
  if (index !== null) {
    const html = index.replace(/<!--[\s\S]*?-->/g, (m) => m.replace(/[^\n]/g, ' '));
    for (const m of html.matchAll(/<script\b(?![^>]*\bsrc=)[^>]*>\s*\S/gi)) {
      report('angular/src/index.html', lineOf(html, m.index), 'A23', 'error', 'Inline script: the Content-Security-Policy blocks it (P15). Move it into the application code.');
    }
    for (const m of html.matchAll(/<[a-z][^>]*\son[a-z]+\s*=/gi)) {
      report('angular/src/index.html', lineOf(html, m.index), 'A23', 'error', 'on...= attribute: the Content-Security-Policy blocks inline handlers (P15).');
    }
  }
  const angularJson = readText(path.join(root, 'angular', 'angular.json'));
  if (angularJson === null) return;
  let config;
  try {
    config = JSON.parse(angularJson);
  } catch {
    return;
  }
  for (const [name, project] of Object.entries(config.projects || {})) {
    const build = project?.architect?.build;
    if (!build) continue;
    const production = build.configurations?.production || {};
    const optimization = 'optimization' in production ? production.optimization : (build.options?.optimization ?? true);
    const styles = optimization === true ? true : optimization === false ? false : optimization?.styles ?? true;
    const inlines = styles === true || (typeof styles === 'object' && styles.inlineCritical !== false);
    if (inlines) {
      const at = angularJson.indexOf('"production"');
      report('angular/angular.json', at >= 0 ? lineOf(angularJson, at) : 1, 'A23', 'error', `Project "${name}": the production build inlines the critical CSS and loads the rest with onload, which the Content-Security-Policy blocks. Set "optimization": { "scripts": true, "styles": { "minify": true, "inlineCritical": false }, "fonts": true } in configurations.production.`);
    }
  }
}

function ignoreRegex(pattern) {
  let p = pattern.replace(/^\/+/, '').replace(/\/+$/, '');
  let out = '';
  for (let i = 0; i < p.length; i++) {
    if (p.startsWith('**/', i)) {
      out += '(?:.*/)?';
      i += 2;
    } else if (p.startsWith('**', i)) {
      out += '.*';
      i += 1;
    } else if (p[i] === '*') out += '[^/]*';
    else if (p[i] === '?') out += '[^/]';
    else out += p[i].replace(/[.+^${}()|[\]\\]/g, '\\$&');
  }
  return new RegExp(`^${out}$`);
}

/** True when the .dockerignore leaves out a file at the given path; the last matching line wins. */
function ignores(text, file) {
  let ignored = false;
  for (const raw of text.split(/\r?\n/)) {
    const line = raw.trim();
    if (!line || line.startsWith('#')) continue;
    const negated = line.startsWith('!');
    if (ignoreRegex(negated ? line.slice(1).trim() : line).test(file)) ignored = !negated;
  }
  return ignored;
}

function checkDockerignore() {
  for (const side of ['django', 'angular']) {
    if (!existsSync(path.join(root, side, 'Dockerfile'))) continue;
    const shown = `${side}/.dockerignore`;
    const text = readText(path.join(root, side, '.dockerignore'));
    if (text === null) report(shown, 1, 'P07', 'error', 'Missing: without it the .env enters the image.');
    else if (!ignores(text, '.env')) report(shown, 1, 'P07', 'error', 'It does not exclude .env: add a line ".env" (or "**/.env*").');
  }
}

// --- D08: Django deploy checks -----------------------------------------------------------------
// The project's settings read python-decouple's `config`: the bootstrap replaces it with one that
// reads only the fake file, so the real django/.env stays closed. manage.py runs unchanged.
const BOOTSTRAP = [
  'import os, runpy, sys',
  'try:',
  '    import decouple',
  'except ImportError:',
  '    print("FMC_NO_DECOUPLE"); sys.exit(3)',
  'decouple.config = decouple.Config(decouple.RepositoryEnv(sys.argv[1]))',
  'sys.argv = ["manage.py", "check", "--deploy", "--fail-level", "WARNING"]',
  'sys.path.insert(0, os.getcwd())',
  'runpy.run_path("manage.py", run_name="__main__")',
].join('\n');

function findPython() {
  const exe = isWindows ? path.join('Scripts', 'python.exe') : path.join('bin', 'python');
  const dirs = [path.join(root, 'django'), root, path.dirname(root)].flatMap((d) => [path.join(d, '.venv'), path.join(d, 'venv')]);
  return dirs.map((d) => path.join(d, exe)).find((p) => existsSync(p)) || (isWindows ? 'python' : 'python3');
}

// --- E02: secrets in .env.example --------------------------------------------------------------
const SECRET_NAME = /(^|_)(SECRET|SECRET_KEY|PASSWORD|PASSWD|TOKEN|API_KEY|PRIVATE_KEY|ENCRYPTION_KEY|SIGNING_KEY|ACCESS_KEY|FERNET_KEYS?|SALT)$/;
const extraSecrets = new Set(((fmcSettings.checkProduction || {}).secretKeys || []).map(String));
const isSecret = (name) => SECRET_NAME.test(name) || extraSecrets.has(name);

/** Placeholder words that show a value is not a real secret. */
const PLACEHOLDER = /change|cambia|genera|generate|example|esempio|placeholder|dummy|fake|finto|replace|sostituisci|your|tuo|xxx|<[^>]*>/i;

/** True when a value looks like a real secret: long, no spaces, digits and letters, varied characters. */
function looksReal(value) {
  const v = value.replace(/^(['"])(.*)\1$/, '$2');
  if (v.length < 20 || /\s/.test(v) || PLACEHOLDER.test(v) || !/\d/.test(v) || !/[A-Za-z]/.test(v)) return false;
  const counts = {};
  for (const ch of v) counts[ch] = (counts[ch] || 0) + 1;
  const entropy = -Object.values(counts).reduce((sum, n) => sum + (n / v.length) * Math.log2(n / v.length), 0);
  return entropy >= 3.5;
}

/** A test value for a secret: SECRET_KEY long and random (security.W009), the others a valid Fernet key. */
const fakeSecret = (name) =>
  name === 'SECRET_KEY' ? randomBytes(48).toString('base64url') : randomBytes(32).toString('base64').replace(/\+/g, '-').replace(/\//g, '_');

const parseEnv = (text) =>
  text.split(/\r?\n/).map((line, i) => {
    const m = line.match(/^\s*(?:export\s+)?([A-Za-z_][A-Za-z0-9_]*)\s*=(.*)$/);
    return m ? { name: m[1], value: m[2].trim(), line: i + 1 } : null;
  }).filter(Boolean);

function checkEnvExample() {
  const example = readText(path.join(root, 'django', '.env.example'));
  if (example === null) return;
  for (const { name, value, line } of parseEnv(example)) {
    if (isSecret(name) && looksReal(value)) {
      report('django/.env.example', line, 'E02', 'error', `${name} looks like a real secret: leave it empty or write a placeholder (e.g. change-me). Copied to a server, the site would start with a public key; check-production generates its own test value.`);
    }
  }
}

/** The keys of .env.example with their fake values, plus the ones that must look like production. */
function fakeEnv(example) {
  const values = {};
  for (const { name, value } of parseEnv(example)) values[name] = isSecret(name) ? fakeSecret(name) : value;
  // SECRET_KEY always (security.W009); DB_ENGINE empty: no database driver needed, the deploy checks
  // do not connect.
  Object.assign(values, { SECRET_KEY: fakeSecret('SECRET_KEY'), DEBUG: 'False', DB_ENGINE: '' });
  return Object.entries(values);
}

function checkDeploy() {
  if (args.includes('--no-deploy-check')) return;
  const django = path.join(root, 'django');
  if (!existsSync(path.join(django, 'manage.py'))) return;
  const example = readText(path.join(django, '.env.example'));
  if (example === null) return report('django/.env.example', 1, 'D08', 'error', 'Missing: the deploy check builds its fake .env from it.');
  const dir = mkdtempSync(path.join(tmpdir(), 'fmc-deploy-'));
  const envFile = path.join(dir, 'fake.env');
  const fake = fakeEnv(example);
  writeFileSync(envFile, fake.map(([k, v]) => `${k}=${v}`).join('\n'));
  const env = { ...process.env, DJANGO_SETTINGS_MODULE: fmcSettings.productionSettings || 'config.settings.prod', PYTHONIOENCODING: 'utf-8' };
  // Values of the fake file win over anything the shell exported (decouple reads os.environ first).
  for (const [key] of fake) delete env[key];
  const res = spawnSync(findPython(), ['-c', BOOTSTRAP, envFile], { cwd: django, env, encoding: 'utf8', timeout: 300000 });
  rmSync(dir, { recursive: true, force: true });
  const output = `${res.stdout || ''}${res.stderr || ''}`;
  if (res.error) return notes.push(`deploy check skipped: ${res.error.code === 'ENOENT' ? 'Python not found' : res.error.message}`);
  if (/FMC_NO_DECOUPLE|Couldn't import Django|No module named '?django'?/.test(output)) {
    return notes.push('deploy check skipped: Django or python-decouple not installed for this Python');
  }
  if (res.status === 0) return;
  const missing = output.match(/UndefinedValueError: (\w+) not found/);
  if (missing) return report('django/.env.example', 1, 'D08', 'error', `${missing[1]} is required by the settings but missing from .env.example.`);
  const issues = output.split(/\r?\n/).filter((l) => /\([a-z_]+\.[EW]\d+\)/.test(l));
  const lines = issues.length ? issues : output.trim().split(/\r?\n/).slice(-8);
  for (const l of lines) report('django', 1, 'D08', 'error', `check --deploy: ${l.trim()}`);
}

checkNginx();
checkDockerfile();
checkDockerignore();
checkRevisionLabel();
checkNoLatest();
checkFrontendCopy();
checkCspBuild();
checkEnvExample();
checkDeploy();

const errors = findings.filter((f) => f.level === 'error').length;
if (json) {
  process.stdout.write(JSON.stringify({ errors, findings, notes }, null, 2) + '\n');
} else {
  for (const f of findings) process.stdout.write(`ERROR ${f.file}:${f.line} [${f.rule}] ${f.message}\n`);
  for (const n of notes) process.stdout.write(`note  ${n}\n`);
  process.stdout.write(`check-production: ${errors} errors${notes.length ? `, ${notes.length} notes` : ''}\n`);
}
// A write to a pipe is asynchronous on Linux and macOS: exiting right away cuts a large --json
// output at 64 KB. This script is copied alone into .claude/standards/, so no import from lib.mjs.
await new Promise((resolve) => process.stdout.write('', resolve));
process.exit(errors ? 1 : 0);
