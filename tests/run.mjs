// Runs the plugin tests and always keeps their full output in a file, so a test that fails once
// (a flaky one) can be named afterwards. Same command on Linux and Windows:
//   node tests/run.mjs                      all the test files, one at a time
//   node tests/run.mjs tests/guard.test.mjs only the files given
// The output goes to the terminal as usual and to tests/output/<date>_<time>.log; the last ten
// runs are kept. The folder is not committed.

import { spawn } from 'node:child_process';
import { createWriteStream, mkdirSync, readdirSync, rmSync } from 'node:fs';
import path from 'node:path';

const KEEP = 10;
const testsDir = import.meta.dirname;
const outputDir = path.join(testsDir, 'output');
mkdirSync(outputDir, { recursive: true });

// 2026-12-23T14:05:09.123Z -> 2026-12-23_14-05-09 (UTC): no character that Windows refuses in a name.
const stamp = new Date().toISOString().slice(0, 19).replace('T', '_').replaceAll(':', '-');
const logFile = path.join(outputDir, `${stamp}.log`);
const log = createWriteStream(logFile);

// The pattern is the one the CI always used, with forward slashes and from the repository root: a
// pattern built with path.join would have backslashes on Windows. Files given by hand keep their path.
const root = path.dirname(testsDir);
const requested = process.argv.slice(2).map((file) => path.resolve(file));
const files = requested.length ? requested : ['tests/*.test.mjs'];
// One file at a time: the tests start servers and containers on fixed resources.
const child = spawn(process.execPath, ['--test', '--test-concurrency=1', ...files], { cwd: root, stdio: ['ignore', 'pipe', 'pipe'] });

let text = '';
for (const [stream, target] of [[child.stdout, process.stdout], [child.stderr, process.stderr]]) {
  stream.on('data', (chunk) => {
    target.write(chunk);
    log.write(chunk);
    text += chunk;
  });
}

child.on('close', (code) => {
  // The names of the failed tests, repeated at the end and in the file: the part that gets lost.
  const failed = [...new Set([...text.matchAll(/^\s*(?:not ok \d+ - |✖ )(.+?)(?: \(\d[\d.]*ms\))?$/gm)].map((m) => m[1].trim()))];
  const summary = [
    '',
    failed.length ? `Failed tests (${failed.length}):` : 'No failed test.',
    ...failed.map((name) => `  - ${name}`),
    `Full output: ${path.relative(process.cwd(), logFile)}`,
    '',
  ].join('\n');
  process.stdout.write(summary);
  log.end(summary, () => {
    const old = readdirSync(outputDir).filter((name) => name.endsWith('.log')).sort().slice(0, -KEEP);
    for (const name of old) rmSync(path.join(outputDir, name), { force: true });
    process.exit(code ?? 1);
  });
});
