// PostToolUse formatter (rules H01, H02): fixes style on the file just edited and
// reports to Claude only what cannot be fixed automatically.
// Tools that are not installed are skipped silently.

import path from 'node:path';
import { existsSync } from 'node:fs';
import { feedback, firstExisting, isStandardized, isWindows, projectDir, readPayload, run, tail, toPosix } from './lib.mjs';

const payload = readPayload();
const rawFile = payload.tool_input?.file_path;
if (!rawFile || !existsSync(rawFile)) process.exit(0);

const file = toPosix(rawFile);
const root = projectDir(payload);
if (!isStandardized(root)) process.exit(0);
const problems = [];

if (file.endsWith('.py')) {
  const django = path.join(root, 'django');
  const cwd = existsSync(django) ? django : root;
  const exe = isWindows ? 'ruff.exe' : 'ruff';
  const ruff =
    firstExisting([
      path.join(django, '.venv', isWindows ? 'Scripts' : 'bin', exe),
      path.join(root, '.venv', isWindows ? 'Scripts' : 'bin', exe),
    ]) || 'ruff';

  const check = run(ruff, ['check', '--fix', '--quiet', rawFile], { cwd });
  if (!check.missing) {
    run(ruff, ['format', '--quiet', rawFile], { cwd });
    if (!check.ok && check.output) problems.push(`ruff:\n${tail(check.output, 40)}`);
  }
}

if (/\/angular\/.*\.(ts|html)$/.test(file)) {
  const angular = path.join(root, 'angular');
  const eslint = firstExisting([path.join(angular, 'node_modules', '.bin', isWindows ? 'eslint.cmd' : 'eslint')]);
  if (eslint) {
    const lint = run(eslint, ['--fix', rawFile], { cwd: angular });
    if (!lint.ok && lint.output) problems.push(`eslint:\n${tail(lint.output, 40)}`);
  }
}

if (problems.length) {
  feedback(`Style problems left in ${path.basename(file)} after the automatic fixes. Fix them:\n\n${problems.join('\n\n')}`);
}
process.exit(0);
