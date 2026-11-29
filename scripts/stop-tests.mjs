// Stop hook (rule H05): when Claude finishes a reply that changed files, runs the
// tests of the Django apps and of the Angular project that were touched.
// On failure Claude receives the error and keeps working; the same state is never
// tested twice, and a reply that is already fixing a failure is not re-tested.

import path from 'node:path';
import { existsSync, statSync } from 'node:fs';
import { dataDir, feedback, findPython, hash, isStandardized, isWindows, projectDir, projectSettings, readJson, readPayload, run, tail, toPosix, writeJson } from './lib.mjs';

const payload = readPayload();
if (payload.stop_hook_active) process.exit(0);

const root = projectDir(payload);
if (!isStandardized(root)) process.exit(0);
const status = run('git', ['status', '--porcelain', '--untracked-files=all'], { cwd: root });
if (!status.ok || !status.stdout.trim()) process.exit(0);

// Porcelain lines are 'XY path': the first column can be a space, so never trim them.
const changed = status.stdout
  .split(/\r?\n/)
  .filter((line) => line.length > 3)
  .map((line) => toPosix(line.slice(3).split(' -> ').pop().replace(/^"|"$/g, '')))
  .filter(Boolean);

// Skip if this exact state was already tested successfully.
const diff = run('git', ['diff', 'HEAD'], { cwd: root }).output;
const mtimes = changed.map((f) => {
  try {
    return `${f}:${statSync(path.join(root, f)).mtimeMs}`;
  } catch {
    return f;
  }
});
const signature = hash(diff + mtimes.join('|'));
const stateFile = path.join(dataDir(), `tests-${hash(root).slice(0, 12)}.json`);
if (readJson(stateFile, {}).passed === signature) process.exit(0);

const settings = projectSettings(root);
const failures = [];

// Django: test the apps that contain the changed files, or everything when
// shared code (common/, config/) changed.
const djangoFiles = changed.filter((f) => f.startsWith('django/'));
if (djangoFiles.length && existsSync(path.join(root, 'django', 'manage.py'))) {
  const runAll = djangoFiles.some((f) => /^django\/(common|config)\//.test(f));
  const labels = new Set();
  for (const f of djangoFiles) {
    let dir = path.posix.dirname(f);
    while (dir.startsWith('django/apps/')) {
      if (existsSync(path.join(root, dir, 'apps.py'))) {
        labels.add(dir.slice('django/'.length).replaceAll('/', '.'));
        break;
      }
      dir = path.posix.dirname(dir);
    }
  }
  if (runAll || labels.size) {
    const args = ['manage.py', 'test', '--noinput', ...(runAll ? [] : [...labels])];
    const env = { ...process.env, ...(settings.djangoTestEnv || {}) };
    const result = run(findPython(root), args, { cwd: path.join(root, 'django'), env });
    if (!result.ok && !result.missing) failures.push(`Django tests (${runAll ? 'all apps' : [...labels].join(', ')}):\n${tail(result.output)}`);
  }
}

// Angular: run the unit tests once if anything under angular/src changed.
const angularTests = settings.angularTests !== false;
if (angularTests && changed.some((f) => f.startsWith('angular/src/')) && existsSync(path.join(root, 'angular', 'node_modules'))) {
  const result = run(isWindows ? 'npm.cmd' : 'npm', ['test', '--', '--watch=false'], { cwd: path.join(root, 'angular') });
  if (!result.ok && !result.missing) failures.push(`Angular tests:\n${tail(result.output)}`);
}

if (failures.length) {
  feedback(`Tests fail after your changes. Fix them before finishing, or tell the user why they fail:\n\n${failures.join('\n\n')}`);
}

writeJson(stateFile, { passed: signature });
process.exit(0);
