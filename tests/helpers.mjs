// Helpers shared by the test files of this folder: throwaway projects, hook runner, fake tools.
// Each test file is about one script (or one group of scripts); run them all with: node tests/run.mjs (it keeps the output in tests/output/)

import { spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import os, { tmpdir } from 'node:os';
import path from 'node:path';

export const scripts = path.resolve(import.meta.dirname, '..', 'scripts');

export const isWindows = process.platform === 'win32';

export const today = new Date().toISOString().slice(0, 10);

export const modelFile = (...parts) => readFileSync(path.resolve(import.meta.dirname, '..', 'templates', ...parts), 'utf8');

export function makeProject(files = {}, { standardized = true } = {}) {
  const root = mkdtempSync(path.join(tmpdir(), 'fmc-hooks-'));
  const all = { ...files };
  if (standardized) all['.claude/standards/VERSION'] = '0.0.0\n';
  // The linter configurations of the plugin's models, as in a real project (check-rules X54).
  if ('django/manage.py' in all && !('django/ruff.toml' in all)) all['django/ruff.toml'] = modelFile('django', 'ruff.toml');
  if ('angular/angular.json' in all && !('angular/eslint.config.js' in all)) all['angular/eslint.config.js'] = modelFile('angular', 'eslint.config.js');
  for (const [name, content] of Object.entries(all)) {
    const file = path.join(root, name);
    mkdirSync(path.dirname(file), { recursive: true });
    writeFileSync(file, content);
  }
  const git = (...args) => spawnSync('git', args, { cwd: root, encoding: 'utf8' });
  git('init', '-q');
  git('add', '-A');
  git('-c', 'user.email=test@example.com', '-c', 'user.name=test', 'commit', '-q', '-m', 'init');
  return root;
}

/** Run a hook script with a payload; the plugin data folder is pre-stamped so no skills update runs. */
export function runHook(script, payload, root, extraEnv = {}) {
  const data = mkdtempSync(path.join(tmpdir(), 'fmc-data-'));
  writeFileSync(path.join(data, 'skills-update.json'), JSON.stringify({ day: today }));
  return spawnSync(process.execPath, [path.join(scripts, script)], {
    input: JSON.stringify(payload),
    encoding: 'utf8',
    env: { ...process.env, CLAUDE_PROJECT_DIR: root, CLAUDE_PLUGIN_DATA: data, CLAUDE_PLUGIN_ROOT: path.dirname(scripts), ...extraEnv },
  });
}

export const write = (root, name, content) => {
  mkdirSync(path.dirname(path.join(root, name)), { recursive: true });
  writeFileSync(path.join(root, name), content);
};

export const shell = (root, command, extra = {}) => runHook('shell-guard.mjs', { tool_name: 'Bash', tool_input: { command }, ...extra }, root);

export const decision = (result) => (result.stdout ? JSON.parse(result.stdout).hookSpecificOutput.permissionDecision : null);

export const goodDockerfile = 'FROM python:3.14-slim AS build\nRUN pip wheel .\nFROM python:3.14-slim\nARG REVISION\nLABEL org.opencontainers.image.revision=$REVISION\nRUN useradd app\nUSER app\n';

export function checkRules(root, extraArgs = []) {
  const result = spawnSync(process.execPath, [path.join(scripts, 'check-rules.mjs'), '--json', ...extraArgs], { cwd: root, encoding: 'utf8' });
  return { status: result.status, report: JSON.parse(result.stdout || '{}'), stderr: result.stderr };
}

/** A Python with Django, DRF and python-decouple (the CI installs them), or '' to skip. */
export const djangoPython = (() => {
  // FMC_TEST_PYTHON: a virtualenv's python, to run these tests locally.
  for (const python of [process.env.FMC_TEST_PYTHON, ...(isWindows ? ['python', 'py'] : ['python3', 'python'])].filter(Boolean)) {
    const res = spawnSync(python, ['-c', 'import django, rest_framework, decouple'], { encoding: 'utf8' });
    if (res.status === 0) return python;
  }
  return '';
})();

/** Run a plugin script from the project root, like the commands do. */
export function runScript(script, args, root, extraEnv = {}) {
  return spawnSync(process.execPath, [path.join(scripts, script), ...args], {
    cwd: root,
    encoding: 'utf8',
    env: { ...process.env, ...extraEnv },
  });
}

export const gitIn = (root, ...args) => spawnSync('git', ['-c', 'user.email=test@example.com', '-c', 'user.name=test', ...args], { cwd: root, encoding: 'utf8' });

/** A Django project with an app "shop" on SQLite: models.py and the migrations given. */
export function commentsProject(models, migrations) {
  const files = {
    'django/manage.py': 'import os, sys\nos.environ.setdefault("DJANGO_SETTINGS_MODULE", "config.settings.test")\nfrom django.core.management import execute_from_command_line\nexecute_from_command_line(sys.argv)\n',
    'django/config/__init__.py': '',
    'django/config/settings/__init__.py': '',
    'django/config/settings/test.py': 'SECRET_KEY = "test-not-a-secret"\nINSTALLED_APPS = ["django.contrib.contenttypes", "apps.shop"]\nDEFAULT_AUTO_FIELD = "django.db.models.BigAutoField"\nDATABASES = {"default": {"ENGINE": "django.db.backends.sqlite3", "NAME": "db.sqlite3"}}\nSILENCED_SYSTEM_CHECKS = ["fields.W163", "models.W046", "fields.W346"]\n',
    'django/apps/__init__.py': '',
    'django/apps/shop/__init__.py': '',
    'django/apps/shop/apps.py': 'from django.apps import AppConfig\n\n\nclass ShopConfig(AppConfig):\n    name = "apps.shop"\n    label = "shop"\n',
    'django/apps/shop/models.py': models,
    'django/apps/shop/migrations/__init__.py': '',
  };
  for (const [name, text] of Object.entries(migrations)) files[`django/apps/shop/migrations/${name}.py`] = text;
  return makeProject(files);
}
