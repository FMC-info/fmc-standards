// PostToolUse formatter (rules H01, H02): formats the file just edited and reports only real
// syntax errors. Everything that depends on work still in progress (unused or not-yet-imported
// names, import order) is checked once at the end of the reply by stop-tests.mjs, so an import
// written before its use is not removed and a use written before its import is not flagged.
// Only files in the project's django/ and angular/ folders are touched; missing tools are skipped.

import path from 'node:path';
import { existsSync } from 'node:fs';
import { feedback, firstExisting, isInside, isStandardized, isWindows, projectDir, readPayload, runRetry, tail, venvExecutable } from './lib.mjs';

const payload = readPayload();
const rawFile = payload.tool_input?.file_path;
if (!rawFile || !existsSync(rawFile)) process.exit(0);

const root = projectDir(payload);
if (!isStandardized(root)) process.exit(0);
const file = path.resolve(rawFile);
const problems = [];

// Migrations are left alone (D29); --force-exclude makes ruff honour the project's exclude list
// for a file named on the command line.
if (file.endsWith('.py') && isInside(root, file, ['django']) && !file.split(path.sep).includes('migrations')) {
  const cwd = path.join(root, 'django');
  const ruff = venvExecutable(root, 'ruff') || 'ruff';
  const format = runRetry(ruff, ['format', '--force-exclude', '--quiet', file], { cwd });
  if (!format.missing) {
    // E9: the file does not parse. Nothing else here: see the comment at the top.
    const syntax = runRetry(ruff, ['check', '--no-fix', '--force-exclude', '--quiet', '--select', 'E9', file], { cwd });
    if (!syntax.ok && syntax.output) problems.push(`ruff (syntax):\n${tail(syntax.output, 40)}`);
  }
}

if (/\.(ts|html)$/.test(file) && isInside(root, file, ['angular/src'])) {
  const angular = path.join(root, 'angular');
  const eslint = firstExisting([path.join(angular, 'node_modules', '.bin', isWindows ? 'eslint.cmd' : 'eslint')]);
  if (eslint) {
    // Fix what can be fixed; report only files that do not parse. Unused imports and the other
    // rules are checked at the end of the reply (stop-tests.mjs), when the work is complete.
    const lint = runRetry(eslint, ['--fix', file], { cwd: angular });
    if (!lint.ok && /Parsing error|SyntaxError|Fatal/i.test(lint.output)) problems.push(`eslint (syntax):\n${tail(lint.output, 40)}`);
  }
}

if (problems.length) {
  feedback(`Problems left in ${path.basename(file)} after formatting. Fix them:\n\n${problems.join('\n\n')}`);
}
process.exit(0);
