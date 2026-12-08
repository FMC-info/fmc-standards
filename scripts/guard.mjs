// PreToolUse guard (rule H03): blocks edits that the FMC rules never allow,
// so they do not depend on Claude remembering the rules.

import path from 'node:path';
import { feedback, fmcPackageOf, mayChangePackages, projectDir, readPayload, run, toPosix } from './lib.mjs';
import { findSecret, SECRET_PATTERNS, TEST_FILE } from './secrets.mjs';

const payload = readPayload();
const input = payload.tool_input || {};
const file = toPosix(input.file_path || input.notebook_path || '');
if (!file) process.exit(0);

const name = path.posix.basename(file);
const root = projectDir(payload);

// 1. Real .env files hold secrets: only the user edits them. .env.example is allowed.
if (/^\.env(\..+)?$/.test(name) && name !== '.env.example') {
  feedback(`Blocked: ${name} holds real secrets and only the user edits it. Add new variables to .env.example with a comment and tell the user which values to set.`);
}

// 2. Rules copied into the project change only through /fmc:aggiorna-standard.
if (/(^|\/)\.claude\/standards\//.test(file)) {
  feedback('Blocked: .claude/standards/ is a copy of fmc-standards. Change the rule in the fmc-standards repository, or record an exception in PROGETTO.md.');
}

// 3. Committed migrations are never edited by hand (D29). A migration that is not
//    committed yet (e.g. a new data migration created with --empty) can be edited.
if (/\/migrations\/\d{4}_[^/]+\.py$/.test(file)) {
  const tracked = run('git', ['ls-files', '--error-unmatch', file], { cwd: root });
  if (tracked.ok) {
    feedback('Blocked: this migration is already committed and must not be edited by hand. Create a new migration with makemigrations instead.');
  }
}

// 3b. Shared packages (K05): written only from the projects that develop them.
const pkg = fmcPackageOf(path.resolve(root, file));
if (pkg && !mayChangePackages(root)) {
  feedback(`Blocked: ${file} is part of the shared package ${pkg}: it changes only in its own repository, from the projects that develop it (\"developsPackages\": true in .claude/fmc.json, K05). Tell the user what should change and why; the user changes the package.`);
}

// 4. Secrets written into code. Token-shaped secrets are blocked everywhere; a password or key
//    assigned in code is allowed only in test files, factories and fixtures (fake credentials, D34).
const texts = [input.content, input.new_string, input.new_source, ...(input.edits || []).map((e) => e.new_string)].filter(Boolean);
for (const text of texts) {
  const tokenLabel = SECRET_PATTERNS.find(([pattern]) => pattern.test(text))?.[1];
  const label = tokenLabel || (TEST_FILE.test(file) ? null : findSecret(text));
  if (label) {
    feedback(`Blocked: the change contains what looks like a ${label}. Secrets go only in .env and are read through config/settings/ (rule G06). Fake credentials for tests belong in tests/, testing.py, factories.py or fixtures/.`);
  }
}

process.exit(0);
