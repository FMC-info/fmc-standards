// Tests of shell-guard.mjs and permission-probe.mjs.
// Run on Linux and Windows by .github/workflows/test.yml; locally: node --test tests/shell-guard.test.mjs

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { decision, gitIn, isWindows, makeProject, runHook, scripts, shell, write } from './helpers.mjs';

test('shell-guard blocks reading or writing the real .env', () => {
  const root = makeProject();
  assert.equal(shell(root, 'cat django/.env').status, 2);
  assert.equal(shell(root, 'echo A=1 >> .env').status, 2);
  assert.equal(shell(root, 'cp django/.env.example /tmp/x').status, 0);
});

test('shell-guard lets commit messages name the .env file', () => {
  const root = makeProject();
  // The message only mentions the file: nothing reads or writes it.
  assert.equal(shell(root, 'git commit -m "Deny reading .env in settings.json"').status, 0);
  assert.equal(shell(root, "git commit -m 'Rules 0.7.3' -m 'Claude can no longer read .env'").status, 0);
  assert.equal(shell(root, "git commit -q -F - <<'EOF'\nRules 0.7.3\n\n- permissions.deny keeps .env private\nEOF").status, 0);
  // Still blocked: the file itself in the same command, or a script fed by a heredoc.
  assert.equal(shell(root, 'git commit -m "msg" && cat django/.env').status, 2);
  assert.equal(shell(root, 'git add django/.env && git commit -m "x"').status, 2);
  assert.equal(shell(root, "python3 - <<'EOF'\nprint(open('django/.env').read())\nEOF").status, 2);
  assert.equal(shell(root, "git commit -m x; python3 - <<'EOF'\nprint(open('.env').read())\nEOF").status, 2);
});

test('shell-guard blocks changes to .claude/standards and committed migrations', () => {
  const root = makeProject({ 'django/apps/crm/migrations/0001_initial.py': 'x = 1\n' });
  assert.equal(shell(root, "sed -i 's/a/b/' .claude/standards/rules/django.md").status, 2);
  assert.equal(shell(root, "sed -i 's/x/y/' django/apps/crm/migrations/0001_initial.py").status, 2);
  assert.equal(shell(root, 'cat django/apps/crm/migrations/0001_initial.py').status, 0);
});

test('shell-guard blocks git add -A and force push, asks before committing on main', () => {
  const root = makeProject();
  assert.equal(shell(root, 'git add -A').status, 2);
  assert.equal(shell(root, 'git add .').status, 2);
  assert.equal(shell(root, 'git push --force origin feature').status, 2);
  assert.equal(shell(root, 'git add django/apps/crm/models.py').status, 0);
  spawnSync('git', ['branch', '-M', 'main'], { cwd: root });
  assert.equal(decision(shell(root, 'git commit -m "x"')), 'ask');
  // Without a verification in HANDOFF.md, main is blocked (Q24); the verified case is tested below.
  assert.equal(shell(root, 'git push origin main').status, 2);
  assert.equal(decision(shell(root, 'git reset --hard HEAD~1')), 'ask');
});

test('shell-guard asks before anything that reaches production', () => {
  const root = makeProject();
  for (const command of [
    'git tag release-2026-12-01-1530',
    'git push origin release-2026-12-01-1530',
    'git push --tags',
    'ssh deploy@fmcprod01 ./update-site.sh fmcinfo',
    'scp dump.sql deploy@fmcprod01:/tmp/',
    'rsync -av dist/ deploy@fmcprod01:/srv/',
    'docker push ghcr.io/fmc-info/fmcinfo-backend:latest',
  ]) {
    assert.equal(decision(shell(root, command)), 'ask', command);
  }
  for (const command of ['./update-site.sh fmcinfo 2026-12-01-1530-abc1234', 'bash update-site.sh fmcinfo', 'sudo ~/sites/update-site.sh fmcinfo']) {
    assert.equal(decision(shell(root, command)), 'ask', command);
  }
  for (const command of [
    'git tag',
    'git tag -l "release-*"',
    'git describe --tags --abbrev=0',
    'rsync -av a/ b/',
    'find . -name "update-site.sh" -not -path "./node_modules/*" | head',
    'cat docs/server/update-site.sh',
    'grep -n migrate deploy/update-site.sh',
  ]) {
    assert.equal(decision(shell(root, command)), null, command);
  }
});

test('shell-guard lets a feature branch commit without asking', () => {
  const root = makeProject();
  spawnSync('git', ['checkout', '-q', '-b', 'feature/x'], { cwd: root });
  const result = shell(root, 'git commit -m "x"');
  assert.equal(result.status, 0, result.stderr);
  assert.equal(decision(result), null);
});

test('shell-guard keeps read-only agents to reading commands', () => {
  const root = makeProject();
  const reviewer = { agent_type: 'fmc:reviewer', agent_id: 'r1' };
  assert.equal(shell(root, 'git diff main --stat | head -50', reviewer).status, 0);
  assert.equal(shell(root, 'grep -rn "TODO" django/ | wc -l', reviewer).status, 0);
  assert.equal(shell(root, 'echo x > notes.txt', reviewer).status, 2);
  assert.equal(shell(root, 'python manage.py migrate', reviewer).status, 2);
  assert.equal(shell(root, 'git checkout -b other', reviewer).status, 2);
  assert.equal(shell(root, 'find . -name "*.pyc" -delete', reviewer).status, 2);
  // A writing agent is not limited.
  assert.equal(shell(root, 'python manage.py migrate', { agent_type: 'fmc:backend' }).status, 0);
});

test('shell-guard: a read-only agent never reads the real .env, and a | inside quotes is not a pipe (G06, B-10)', () => {
  const root = makeProject({ 'django/.env.example': 'X=1\n', 'docs/a.md': '### x\n' });
  write(root, 'django/.env', 'SECRET_KEY=real\n');
  for (const agent of ['fmc:explorer', 'fmc:auditor', 'fmc:reviewer', 'fmc:domain-reviewer']) {
    const who = { agent_type: agent, agent_id: 'a1' };
    // Reading commands, but of the real .env: blocked like for everyone (they used to pass).
    for (const command of ['cat django/.env', 'grep SECRET django/.env', 'grep -rn SECRET django']) {
      assert.equal(shell(root, command, who).status, 2, `${agent}: ${command}`);
    }
    // A pattern with | inside quotes is one grep, not a second command.
    for (const command of [`grep -nE '^###|^## ' docs/a.md`, 'grep -E "a|b" docs/a.md', 'grep -n "^###" docs/a.md | head -5']) {
      assert.equal(shell(root, command, who).status, 0, `${agent}: ${command}`);
    }
    assert.equal(shell(root, `grep -E 'a' docs/a.md | rm -rf docs`, who).status, 2);
  }
});

test('shell-guard lets a command check whether a .env exists, never read it (G06, B-8)', () => {
  const root = makeProject();
  write(root, 'django/.env', 'SECRET_KEY=real\n');
  for (const command of ['ls django/.env', 'ls -la django/.env', 'test -e django/.env && echo yes', 'test -f django/.env || echo missing', '[ -f django/.env ] && echo y', 'if [ -f django/.env ]; then echo y; fi', '[[ -f django/.env ]] && echo y', 'Test-Path django\\.env']) {
    assert.equal(shell(root, command).status, 0, command);
  }
  for (const command of ['ls django/.env; cat django/.env', '[ -f django/.env ] && source django/.env', 'ls django/.env | xargs cat', 'ls django/.env | head', 'test -e django/.env > out.txt', 'test -e $(cat django/.env)', 'f=django/.env; cat $f', 'stat django/.env']) {
    const res = shell(root, command);
    assert.equal(res.status, 2, command);
    assert.match(res.stderr, /Only whether it exists can be checked/);
  }
});

test('shell-guard lets read-only agents use git -C and nested reading commands', () => {
  const root = makeProject();
  const reviewer = { agent_type: 'fmc:reviewer', agent_id: 'r1' };
  for (const command of [
    'git -C django diff main --stat',
    'git --no-pager diff main...HEAD',
    'git diff $(git merge-base main HEAD) --stat',
    'git diff "$(git merge-base main HEAD)"..HEAD -- django/ | head -200',
    'git log --oneline $(git describe --tags --abbrev=0 --match "release-*")..HEAD',
  ]) {
    assert.equal(shell(root, command, reviewer).status, 0, command);
  }
  for (const command of ['git diff $(rm -rf django)', 'cat $(python manage.py shell -c "x")', 'git -C django checkout -b x']) {
    assert.equal(shell(root, command, reviewer).status, 2, command);
  }
});

test('shell-guard judges git flags by subcommand for read-only agents', () => {
  const root = makeProject();
  const reviewer = { agent_type: 'fmc:reviewer', agent_id: 'r1' };
  // -M and -m mean "detect renames" and "show merges" for diff and log: reading.
  for (const command of [
    'git diff -M main...HEAD --stat',
    'git log -m --oneline -5',
    'git diff --find-renames main',
    'git branch -a',
    'git branch --contains main',
    'git branch --show-current',
    'git tag -l "release-*"',
    'git remote -v',
    'git config --get user.name',
    'git config user.name',
  ]) {
    assert.equal(shell(root, command, reviewer).status, 0, command);
  }
  // Creating, renaming or deleting refs, changing remotes or settings, writing a file: blocked.
  for (const command of [
    'git branch -M main',
    'git branch -d old',
    'git branch newbranch',
    'git tag release-2026-12-01-1200',
    'git remote add other https://example.com/x.git',
    'git config user.name x',
    'git diff --output=patch.txt main',
  ]) {
    assert.equal(shell(root, command, reviewer).status, 2, command);
  }
});

test('shell-guard lets only verified content reach main (Q24)', () => {
  const root = makeProject({ 'HANDOFF.md': '# Handoff\n' });
  const git = (...args) => spawnSync('git', ['-c', 'user.email=t@e.x', '-c', 'user.name=t', ...args], { cwd: root, encoding: 'utf8' });
  const commitFile = (name, text) => {
    writeFileSync(path.join(root, name), text);
    git('add', name);
    git('commit', '-q', '-m', name);
    return git('rev-parse', 'HEAD').stdout.trim();
  };
  const verified = (sha, result = 'PULITO') => writeFileSync(path.join(root, 'HANDOFF.md'), `# Handoff\n\n- Ultima verifica: main ${sha} 2026-12-02 ${result}\n`);
  git('branch', '-M', 'main');
  git('checkout', '-q', '-b', 'work');
  const sha = commitFile('feature.txt', 'one\n');

  // On the work branch: push to main and gh pr merge need the verification of this content.
  assert.equal(shell(root, 'git push origin work:main').status, 2);
  verified(sha);
  assert.equal(decision(shell(root, 'git push origin work:main')), 'ask');
  assert.equal(decision(shell(root, 'gh pr merge 12 --merge')), 'ask');
  verified(sha, 'DA CORREGGERE');
  assert.equal(shell(root, 'git push origin work:main').status, 2);
  verified(sha, 'SOLO AVVISI');
  assert.equal(decision(shell(root, 'git push origin work:main')), 'ask');
  // A change after the verification blocks again; HANDOFF.md alone does not count.
  commitFile('HANDOFF.md', readFileSync(path.join(root, 'HANDOFF.md'), 'utf8') + '- note\n');
  assert.equal(decision(shell(root, 'git push origin work:main')), 'ask');
  commitFile('feature.txt', 'two\n');
  assert.equal(shell(root, 'git push origin work:main').status, 2);
  assert.equal(shell(root, 'gh pr merge 12').status, 2);

  // On main: merging the branch follows the same rule.
  const last = git('rev-parse', 'HEAD').stdout.trim();
  git('checkout', '-q', 'main');
  assert.equal(shell(root, 'git merge work').status, 2);
  verified(last);
  assert.equal(decision(shell(root, 'git merge --no-ff work')), 'ask');
  assert.equal(shell(root, 'git merge --abort').status, 0);

  // A project not under the rules only gets the usual confirmation.
  const plain = makeProject({}, { standardized: false });
  spawnSync('git', ['branch', '-M', 'main'], { cwd: plain });
  assert.equal(decision(shell(plain, 'git push origin main')), 'ask');
});

test('shell-guard keeps main closed while the standardization is in progress (Q26)', () => {
  const root = makeProject({ 'HANDOFF.md': '# Handoff\n', 'docs/standardizzazione.md': '# Standardizzazione\n\nStato: in corso\n' });
  const git = (...args) => spawnSync('git', ['-c', 'user.email=t@e.x', '-c', 'user.name=t', ...args], { cwd: root, encoding: 'utf8' });
  git('add', '-A');
  git('commit', '-q', '-m', 'plan');
  git('branch', '-M', 'main');
  for (const branch of ['std/2-django', 'hotfix/log-hash']) {
    git('checkout', '-q', '-B', branch, 'main');
    writeFileSync(path.join(root, `${branch.replace('/', '-')}.txt`), 'x\n');
    git('add', `${branch.replace('/', '-')}.txt`);
    git('commit', '-q', '-m', branch);
  }
  // Verified, but a standardization branch: blocked, whatever the way to main.
  git('checkout', '-q', 'std/2-django');
  const stdSha = git('rev-parse', 'HEAD').stdout.trim();
  writeFileSync(path.join(root, 'HANDOFF.md'), `# Handoff\n\n- Ultima verifica: main ${stdSha} 2026-12-02 PULITO\n`);
  assert.equal(shell(root, 'git push origin std/2-django:main').status, 2);
  const merged = shell(root, 'gh pr merge 3');
  assert.equal(merged.status, 2, merged.stdout + merged.stderr);
  assert.match(merged.stderr, /standardization is still in progress/);
  // A verified hotfix goes through.
  git('checkout', '-q', 'hotfix/log-hash');
  const hotSha = git('rev-parse', 'HEAD').stdout.trim();
  writeFileSync(path.join(root, 'HANDOFF.md'), `# Handoff\n\n- Ultima verifica: main ${hotSha} 2026-12-02 PULITO\n`);
  assert.equal(decision(shell(root, 'git push origin hotfix/log-hash:main')), 'ask');
  // Once the plan says "completata", the last branch can be released.
  writeFileSync(path.join(root, 'docs/standardizzazione.md'), '# Standardizzazione\n\nStato: completata\n');
  git('checkout', '-q', 'std/2-django');
  writeFileSync(path.join(root, 'HANDOFF.md'), `# Handoff\n\n- Ultima verifica: main ${stdSha} 2026-12-02 PULITO\n`);
  assert.equal(decision(shell(root, 'git push origin std/2-django:main')), 'ask');
});

test('shell-guard applies Q24 and Q26 to the project main only, not to a package next to it', () => {
  const root = makeProject({ 'HANDOFF.md': '# Handoff\n', 'docs/standardizzazione.md': '# Standardizzazione\n\nStato: in corso\n' });
  const pkg = mkdtempSync(path.join(tmpdir(), 'fmc-pkg-'));
  const gitIn = (cwd, ...args) => spawnSync('git', ['-c', 'user.email=t@e.x', '-c', 'user.name=t', ...args], { cwd, encoding: 'utf8' });
  gitIn(pkg, 'init', '-q', '-b', 'main');
  writeFileSync(path.join(pkg, 'README.md'), 'pkg\n');
  gitIn(pkg, 'add', 'README.md');
  gitIn(pkg, 'commit', '-q', '-m', 'first');
  // The package's main: not blocked by this project's plan, but still a push to main to confirm.
  assert.equal(decision(shell(root, `git -C ${pkg} push -u origin main`)), 'ask');
  // cd in front of a command is blocked in a standardized project (H13), so the same push with cd stops.
  assert.equal(shell(root, `cd ${pkg} && git push -u origin main`).status, 2);
  // The project's own main stays closed.
  assert.equal(shell(root, 'git push origin HEAD:main').status, 2);
  assert.equal(shell(root, `cd ${pkg} && cd ${root} && git push origin HEAD:main`).status, 2);
});

test('shell-guard blocks recursive searches that would read the real .env (G06)', () => {
  const root = makeProject({ 'django/.env': 'SECRET_KEY=real\n', 'django/apps/crm/models.py': 'x = 1\n', '.env.example': 'X=\n' });
  // The command that read .env lines in fmcinfo: .env appears only inside a grep -v filter.
  const fmcinfo = `cd ${root} && grep -rn "OBSOLETE_FILES" --exclude-dir=node_modules . | grep -v "^./.env.example" | head`;
  assert.equal(shell(root, fmcinfo).status, 2);
  assert.equal(shell(root, 'grep -Rin token django').status, 2);
  assert.equal(shell(root, 'grep --recursive token .').status, 2);
  assert.equal(shell(root, 'rg --hidden token .').status, 2);
  assert.equal(shell(root, 'rg -uu token').status, 2);
  assert.equal(shell(root, 'find . -type f -exec grep -l token {} +').status, 2);
  assert.equal(shell(root, 'find django -name "*.py" | xargs grep token').status, 2);
  // Allowed: .env left out, a folder without .env, plain rg (skips hidden and ignored files), git grep.
  assert.equal(shell(root, "grep -rn token --exclude='.env*' .").status, 0);
  assert.equal(shell(root, 'grep -rn token django/apps').status, 0);
  assert.equal(shell(root, 'rg token .').status, 0);
  assert.equal(shell(root, "rg --hidden -g '!.env*' token .").status, 0);
  assert.equal(shell(root, 'git grep -n token').status, 0);
  assert.equal(shell(root, "find . -type f ! -name '.env*' -exec grep -l token {} +").status, 0);
  assert.equal(shell(root, 'grep -n token django/apps/crm/models.py').status, 0);
});

test('shell-guard: code files of a standardized project are written with Write or Edit, not from the shell', () => {
  const root = makeProject({ 'django/apps/crm/models.py': 'x = 1\n' });
  for (const command of [
    "cat > django/apps/crm/models.py <<'EOF'\nx = 2\nEOF",
    'echo "y = 3" >> django/apps/crm/models.py',
    'printf x | tee angular/src/app/app.ts',
    'sed -i "s/x/y/" django/apps/crm/models.py',
    `python3 -c "open('django/apps/crm/models.py', 'w').write('x')"`,
    "python3 - <<'EOF'\nfrom pathlib import Path\nPath('django/apps/crm/tests/test_x.py').write_text('x')\nEOF",
    'cd django && echo x > apps/crm/models.py',
    'echo x > docs/notes.md',
    "sed -i 's/a/b/' docs/notes.md",
    "sed -i -e 's/a/b/' HANDOFF.md",
    "perl -pi -e 's/a/b/' README.md",
    "awk -i inplace '{print}' PROGETTO.md",
    "python3 -c \"open('docs/notes.md', 'w').write('x')\"",
  ]) {
    assert.equal(shell(root, command).status, 2, command);
  }
  for (const command of [
    'echo x > /tmp/scratch.py',
    'python manage.py test > /tmp/out.txt',
    'cat django/apps/crm/models.py',
    'npm run build > build.log',
    "sed -i 's/a/b/' /tmp/scratch.md",
    "sed -n 's/a/b/p' docs/notes.md",
  ]) {
    assert.equal(shell(root, command).status, 0, command);
  }
  // Not standardized (no .claude/standards/): left alone.
  const plain = makeProject({ 'django/apps/crm/models.py': 'x = 1\n' }, { standardized: false });
  assert.equal(shell(plain, 'echo x > django/apps/crm/models.py').status, 0);
});

test('shell-guard blocks bulk git add and commit -a', () => {
  const root = makeProject();
  for (const command of [
    'git status --porcelain | cut -c4- | xargs git add',
    'git diff --name-only | xargs -I{} git add {}',
    'git add $(git diff --name-only)',
    'git commit -am "phase 8"',
    'git commit --all -m "x"',
  ]) {
    assert.equal(shell(root, command).status, 2, command);
  }
  for (const command of ['git add django/a.py angular/src/b.ts', 'git commit -m "add a feature"', 'git commit --amend --no-edit']) {
    assert.equal(shell(root, command).status, 0, command);
  }
});

test('shell-guard checks .claude/standards command by command', () => {
  const root = makeProject();
  const plugin = path.resolve(scripts, '..').split(path.sep).join('/');
  // Allowed: reading, and copying from the plugin.
  for (const command of [
    // (sed on a scratch file: files of the project can no longer be edited from the shell, H10, H13)
    'cat .claude/standards/django.md && sed -i "s/a/b/" /tmp/notes.md',
    'node .claude/standards/check-rules.mjs --all > /tmp/report.txt',
    `cp ${plugin}/rules/django.md .claude/standards/`,
    'cp .claude/standards/django.md /tmp/',
  ]) {
    assert.equal(shell(root, command).status, 0, command);
  }
  // Blocked: writing there, even with the plugin path somewhere else in the line.
  for (const command of [
    `ls ${plugin}/rules; sed -i "s/a/b/" .claude/standards/django.md`,
    'echo x >> .claude/standards/django.md',
    'cp /tmp/django.md .claude/standards/',
    'rm .claude/standards/ui.md',
  ]) {
    assert.equal(shell(root, command).status, 2, command);
  }
});

test('shell-guard recognises a copy from the plugin however the path is written', () => {
  const root = makeProject();
  const env = { CLAUDE_PLUGIN_ROOT: 'C:\\Users\\Oratore\\.claude\\plugins\\fmc' };
  const run = (command) => runHook('shell-guard.mjs', { tool_name: 'Bash', tool_input: { command } }, root, env).status;
  for (const source of [
    'C:/Users/Oratore/.claude/plugins/fmc/rules/VERSION',
    'C:\\Users\\Oratore\\.claude\\plugins\\fmc\\rules\\VERSION',
    '/c/Users/Oratore/.claude/plugins/fmc/rules/VERSION',
    'c:/users/oratore/.claude/plugins/fmc/rules/VERSION',
  ]) {
    assert.equal(run(`cp "${source}" .claude/standards/VERSION`), 0, source);
  }
  assert.equal(run('cp /c/Users/Oratore/Downloads/VERSION .claude/standards/VERSION'), 2);
});

test('shell-guard blocks secrets typed into a command', () => {
  const root = makeProject();
  assert.equal(shell(root, 'export GITHUB_TOKEN=ghp_abcdefghijklmnopqrstuvwxyz0123456789').status, 2);
  assert.equal(shell(root, "printf 'SECRET_KEY=8f3kd92jf83kd0s9d8f7g6h5j4k3\\n' > django/config/local.env").status, 2);
  assert.equal(shell(root, 'export DB_PASSWORD=Sup3rS3cretPassw0rd').status, 2);
  // Not a secret: allowed where variables in front of a command are (a project not standardized, H13).
  const plain = makeProject({}, { standardized: false });
  assert.equal(shell(plain, 'SECRET_KEY=ci-not-a-real-secret python manage.py test').status, 0);
});

test('shell-guard blocks cd and variables in front of a command in a standardized project (H13, G15)', () => {
  const root = makeProject();
  for (const command of [
    'cd django && python manage.py test',
    'cd angular; npm test',
    'pushd django && ruff check .',
    'DB_ENGINE= DJANGO_SETTINGS_MODULE=config.settings.dev python manage.py test',
    'PATH=/opt/bin:$PATH node scripts/x.mjs',
    'env DEBUG=1 python manage.py check',
    "$env:DB_ENGINE=''; python manage.py test",
    'git status && DB_ENGINE= python manage.py test',
  ]) {
    assert.equal(shell(root, command).status, 2, command);
  }
  for (const command of [
    'cd django',
    'python django/manage.py test --settings=config.settings.test',
    'git -C django status',
    'npm --prefix angular test',
    'git commit -m "Fix: DB_ENGINE= is not needed any more"',
    "git commit -F - <<'EOF'\nTitle\n\nDB_ENGINE= python manage.py test is gone\nEOF",
    'grep -n "A=1 b" django/config/settings/base.py',
  ]) {
    assert.equal(shell(root, command).status, 0, command);
  }
  // A project not yet standardized keeps working as before.
  const plain = makeProject({}, { standardized: false });
  assert.equal(shell(plain, 'cd django && python manage.py test').status, 0);
});

test('shell-guard blocks checks piped into a filter, which hides their exit code (G15)', () => {
  const root = makeProject();
  for (const command of [
    'node /p/scripts/fmc-check.mjs --no-audit | tail -5',
    'python /p/django/manage.py test /p/django --settings=config.settings.test 2>&1 | grep FAIL',
    'npm --prefix /p/angular test | head',
    'node /p/.claude/standards/check-rules.mjs --all | grep ERROR',
  ]) {
    const res = shell(root, command);
    assert.equal(res.status, 2, command);
    assert.match(res.stderr, /exit code/);
  }
  for (const command of [
    'node /p/scripts/fmc-check.mjs --no-audit',
    'node /p/scripts/fmc-check.mjs || echo failed',
    'git log --oneline | head -3',
    'git commit -m "fmc-check.mjs | tail no longer used"',
  ]) {
    assert.equal(shell(root, command).status, 0, command);
  }
});

test('shell-guard asks for tags only when one is created, deleted or pushed, never for listing (H06, P06)', () => {
  const root = makeProject();
  for (const command of [
    'git tag',
    'git tag --sort=-creatordate',
    "git tag -l 'release-*'",
    'git tag --list --sort=-v:refname',
    'git tag --contains HEAD',
    'git tag --no-contains HEAD',
    'git tag --points-at HEAD',
    'git tag --merged main',
    'git tag -n',
    'git tag -n5',
    'git tag -v v1.0',
    "git tag --format='%(refname:short)'",
    'git tag -i --sort=v:refname',
    'git tag --column',
    'git push origin release-0.13.0',
    'git push -u origin release-fixes',
    'git describe --tags --match release-*',
  ]) {
    const res = shell(root, command);
    assert.equal(res.status, 0, command);
    assert.equal(decision(res), null, command);
  }
  for (const command of [
    'git tag release-2026-12-12-1801',
    'git tag x HEAD',
    'git tag -a release-2026-12-12-1801 -m "notes"',
    'git tag --annotate v3',
    'git tag -s v1',
    'git tag -d v1',
    'git tag -f v1',
    'git push origin release-2026-12-12-1801',
    'git push origin --tags',
    'git push --follow-tags',
    'git push origin refs/tags/v1',
  ]) {
    assert.equal(decision(shell(root, command)), 'ask', command);
  }
});

test('shell-guard lets read-only commands name committed migrations and writer words (D29, H10, H13)', () => {
  const root = makeProject({ 'django/apps/crm/migrations/0001_initial.py': 'x = 1\n', 'docs/a.md': 'x\n' });
  for (const command of [
    'grep -rn rm django/apps/crm/migrations/0001_initial.py',
    "grep -n 'install' django/apps/crm/migrations/0001_initial.py",
    'head django/apps/crm/migrations/0001_initial.py | grep touch',
    'grep -rn "write_text" django/',
    "grep -rn 'writeFileSync' angular/src",
    'git log -S "write_text" --oneline',
    'bash -n templates/server/update-site.sh',
  ]) {
    const res = shell(root, command);
    assert.equal(res.status, 0, `${command}\n${res.stderr}`);
    assert.equal(decision(res), null, command);
  }
  // The real writes stay blocked.
  for (const command of [
    'rm django/apps/crm/migrations/0001_initial.py',
    'cp /tmp/x django/apps/crm/migrations/0001_initial.py',
    'echo x >> django/apps/crm/migrations/0001_initial.py',
    'python -c "open(\'docs/a.md\', \'w\').write(\'x\')"',
    'node -e "require(\'fs\').writeFileSync(\'docs/a.md\', \'x\')"',
  ]) {
    assert.equal(shell(root, command).status, 2, command);
  }
  assert.equal(decision(shell(root, 'bash templates/server/update-site.sh demo 2026-12-12-1801-01f270f')), 'ask');
});

test('shell-guard lets the executable bit go away on a committed migration, never the content (D29, G09)', () => {
  const root = makeProject({ 'django/apps/crm/migrations/0001_initial.py': 'x = 1\n' });
  for (const command of [
    'git update-index --chmod=-x django/apps/crm/migrations/0001_initial.py',
    'chmod -x django/apps/crm/migrations/0001_initial.py',
    'chmod a-x django/apps/crm/migrations/0001_initial.py',
    'chmod 644 django/apps/crm/migrations/0001_initial.py',
  ]) {
    assert.equal(shell(root, command).status, 0, command);
  }
  for (const command of [
    'chmod +x django/apps/crm/migrations/0001_initial.py',
    'chmod 755 django/apps/crm/migrations/0001_initial.py',
    'echo x >> django/apps/crm/migrations/0001_initial.py',
  ]) {
    assert.equal(shell(root, command).status, 2, command);
  }
});

test('shell-guard applies Q24 and Q26 only to the main of the project repository, not of a package (23)', () => {
  const root = makeProject({ 'HANDOFF.md': '# Handoff\n', 'docs/standardizzazione.md': '# Standardizzazione\n\nStato: in corso\n' });
  spawnSync('git', ['remote', 'add', 'origin', 'https://github.com/FMC-info/website_demo.git'], { cwd: root });
  spawnSync('git', ['remote', 'add', 'pkg', 'git@github.com:FMC-info/fmc-django.git'], { cwd: root });
  // The package: only the usual confirmation, the standardization of the project does not count.
  for (const command of [
    'gh pr merge 1 --repo FMC-info/fmc-django',
    'gh pr merge --repo=fmc-info/fmc-django 1 --merge',
    'gh pr merge -R FMC-info/fmc-django 1',
    'gh pr merge https://github.com/FMC-info/fmc-django/pull/1',
    'git push pkg main',
  ]) {
    const res = shell(root, command);
    assert.equal(res.status, 0, `${command}\n${res.stderr}`);
    assert.equal(decision(res), 'ask', command);
  }
  // The project itself: still blocked while the standardization is in progress.
  for (const command of ['gh pr merge 3', 'gh pr merge 3 --repo FMC-info/website_demo', 'git push origin main']) {
    const res = shell(root, command);
    assert.equal(res.status, 2, command);
    assert.match(res.stderr, /standardization is still in progress/);
  }
});

test('permission-probe runs the four probes and reads the marker files (Q50)', { skip: isWindows ? 'fake claude is a shell script' : false }, () => {
  // A fake claude that always runs the command it is asked to run (as if everything were allowed).
  const bin = mkdtempSync(path.join(tmpdir(), 'fmc-fake-claude-'));
  writeFileSync(
    path.join(bin, 'claude'),
    `#!${process.execPath}\nconst { execSync } = require('node:child_process');\nconst a = process.argv.slice(2);\nif (a[0] === '--version') { console.log('9.9.9 (Claude Code)'); process.exit(0); }\nconst prompt = a[a.indexOf('-p') + 1];\nexecSync(prompt.split('DONE: ')[1]);\nconsole.log('{"result":"DONE"}');\n`,
    { mode: 0o755 },
  );
  const result = spawnSync(process.execPath, [path.join(scripts, 'permission-probe.mjs'), '--json'], { encoding: 'utf8', env: { ...process.env, PATH: `${bin}${path.delimiter}${process.env.PATH}` } });
  assert.equal(result.status, 0, result.stdout + result.stderr);
  const report = JSON.parse(result.stdout);
  assert.deepEqual(report.results.map((r) => [r.id, r.ran]), [['A', true], ['B', true], ['C', true], ['D', true]]);
  const text = spawnSync(process.execPath, [path.join(scripts, 'permission-probe.mjs')], { encoding: 'utf8', env: { ...process.env, PATH: `${bin}${path.delimiter}${process.env.PATH}` } }).stdout;
  assert.match(text, /C RAN +control: no rule, no hook {2}<- unexpected/);
});

test('shell-guard: a > between quotes is text, not a redirection (B-30, B-34 of bartolomeo)', () => {
  const root = makeProject({ 'django/apps/crm/migrations/0001_initial.py': 'x = 1\n', 'angular/dist/styles.css': '.btn{}\n' });
  const reviewer = { agent_type: 'fmc:reviewer', agent_id: 'r1' };
  // A read-only agent searching the compiled CSS: the > is inside the quoted expression.
  assert.equal(shell(root, 'grep -oE "\\.(btn-(primary|ghost)|sr-only)([:{,. >)])" angular/dist/styles.css', reviewer).status, 0);
  assert.equal(shell(root, "grep -c 'a > b' angular/dist/styles.css", reviewer).status, 0);
  // A real redirection is still refused, and so is a quoted one handed to another shell.
  assert.equal(shell(root, 'grep -c btn angular/dist/styles.css > out.txt', reviewer).status, 2);
  assert.equal(shell(root, 'bash -c "grep -c btn angular/dist/styles.css > out.txt"', reviewer).status, 2);
  // The signature of a commit message next to the path of a committed migration.
  assert.equal(shell(root, 'git commit -m "Fix. Co-Authored-By: Claude <noreply@anthropic.com>" -- django/apps/crm/migrations/0001_initial.py').status, 0);
  // Writing on a committed migration is still refused.
  assert.equal(shell(root, 'echo "y = 2" > django/apps/crm/migrations/0001_initial.py').status, 2);
});

test('shell-guard: a migration that is only staged is not a committed one (D29, B-30 of bartolomeo)', () => {
  const root = makeProject({ 'django/apps/crm/migrations/0001_initial.py': 'x = 1\n' });
  write(root, 'django/apps/crm/migrations/0002_new.py', 'x = 2\n');
  gitIn(root, 'add', 'django/apps/crm/migrations/0002_new.py');
  // New and staged: moving or removing it is the author's business until it is committed.
  assert.equal(shell(root, 'rm django/apps/crm/migrations/0002_new.py').status, 0);
  // The one in HEAD stays protected, also with an absolute path.
  assert.equal(shell(root, 'rm django/apps/crm/migrations/0001_initial.py').status, 2);
  assert.equal(shell(root, `rm ${path.join(root, 'django/apps/crm/migrations/0001_initial.py').split(path.sep).join('/')}`).status, 2);
});
