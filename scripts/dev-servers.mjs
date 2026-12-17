// Starts the development servers of an FMC project (/fmc:avvia-server, Strumenti C22): Django
// (runserver on 127.0.0.1 with the development settings) and Angular (npm start, A19). Only the
// servers that are not already answering are started, in the background, with their output in
// .claude/dev-servers/ (outside Git). It waits until they answer and prints the addresses.
//
// Usage (from the project root):
//   node dev-servers.mjs            start what is off
//   node dev-servers.mjs --lan      start what is off, reachable from the local network (a phone
//                                   on the same Wi-Fi): Django on 0.0.0.0, ng serve with --host
//                                   0.0.0.0; prints the addresses of this PC on the network
//   node dev-servers.mjs --status   which servers answer
//   node dev-servers.mjs --stop     stop the servers this script started (on Windows the whole
//                                   process tree, otherwise ng serve stays alive)
//   add --json for a machine-readable answer.
//
// Never runs migrate and never reads or changes .env: when django/.env is missing it says so and
// stops. Per-site steps go in "devServers" of .claude/fmc.json, for example:
//   "devServers": {
//     "backend":  { "port": 8000, "settings": "config.settings.dev",
//                   "before": [["python", "manage.py", "create_build_data"]] },
//     "frontend": { "port": 4200 },
//     "requires": [{ "name": "Photon tunnel", "port": 2322, "hint": "ssh -N -L 2322:127.0.0.1:2322 <server>" }]
//   }
// "before" commands run in django/ before the backend starts ("python" is the virtualenv's);
// "command" replaces the default command of a server (same "python" rule; "{port}" is the port,
// "{host}" 127.0.0.1, or 0.0.0.0 with --lan).
// "requires" are services the site needs but this script never starts (an SSH tunnel to a
// server): it only checks their port and prints the hint (Q54).
// Exit codes: 0 done, 1 a server did not start or a check failed, 2 configuration problem.

import path from 'node:path';
import net from 'node:net';
import os from 'node:os';
import { spawn, spawnSync } from 'node:child_process';
import { closeSync, existsSync, mkdirSync, openSync, readFileSync, writeFileSync } from 'node:fs';
import { isWindows, projectSettings, venvExecutable } from './lib.mjs';

const args = process.argv.slice(2);
const json = args.includes('--json');
const lan = args.includes('--lan');
const host = lan ? '0.0.0.0' : '127.0.0.1';
const root = process.cwd();
const stateDir = path.join(root, '.claude', 'dev-servers');
const stateFile = path.join(stateDir, 'state.json');
const lines = [];
const report = { servers: [], requires: [], messages: [] };
let code = 0;

const say = (text) => {
  lines.push(text);
  report.messages.push(text);
};

function finish() {
  if (json) process.stdout.write(`${JSON.stringify(report, null, 2)}\n`);
  else process.stdout.write(`${lines.join('\n')}\n`);
  process.exitCode = code;
}

/** IPv4 addresses of this PC on the local network (not loopback, not link-local). */
const lanAddresses = () =>
  Object.values(os.networkInterfaces())
    .flat()
    .filter((a) => a && a.family === 'IPv4' && !a.internal && !a.address.startsWith('169.254.'))
    .map((a) => a.address);

/** True when something accepts TCP connections on address:port (127.0.0.1 by default). */
function answers(port, timeoutMs = 700, address = '127.0.0.1') {
  return new Promise((resolve) => {
    const socket = net.connect({ host: address, port });
    const done = (ok) => {
      socket.destroy();
      resolve(ok);
    };
    socket.setTimeout(timeoutMs, () => done(false));
    socket.once('connect', () => done(true));
    socket.once('error', () => done(false));
  });
}

async function waitFor(port, seconds) {
  const end = Date.now() + seconds * 1000;
  while (Date.now() < end) {
    if (await answers(port)) return true;
    await new Promise((r) => setTimeout(r, 1000));
  }
  return false;
}

const readState = () => {
  try {
    return JSON.parse(readFileSync(stateFile, 'utf8'));
  } catch {
    return {};
  }
};

const settings = projectSettings(root).devServers || {};
const backendCfg = { port: 8000, settings: 'config.settings.dev', before: [], ...(settings.backend || {}) };
const frontendCfg = { port: 4200, ...(settings.frontend || {}) };
const requires = Array.isArray(settings.requires) ? settings.requires : [];
const hasBackend = existsSync(path.join(root, 'django', 'manage.py'));
const hasFrontend = existsSync(path.join(root, 'angular', 'package.json'));
const python = venvExecutable(root, 'python');

/** A configured command with "python" replaced by the virtualenv's and {port} by the port. */
const expand = (command, port) =>
  command.map((part, i) => (i === 0 && part === 'python' ? python : String(part).replace('{port}', String(port)).replace('{host}', host)));

/** The addresses to print for a port: always 127.0.0.1, with --lan also the network ones. */
const urls = (port) => [`http://127.0.0.1:${port}/`, ...(lan ? lanAddresses().map((a) => `http://${a}:${port}/`) : [])].join(' ');

function stop(pid) {
  if (!pid) return false;
  try {
    if (isWindows) {
      // /T: the whole tree (npm -> node -> ng serve); /F: without asking the window.
      return spawnSync('taskkill', ['/PID', String(pid), '/T', '/F'], { stdio: 'ignore', windowsHide: true }).status === 0;
    }
    // Started detached: the negative pid is the whole process group.
    process.kill(-pid, 'SIGTERM');
    return true;
  } catch {
    return false;
  }
}

if (args.includes('--stop')) {
  const state = readState();
  for (const [name, info] of Object.entries(state)) {
    const stopped = stop(info.pid);
    report.servers.push({ name, port: info.port, stopped });
    say(`${stopped ? 'stopped' : 'not running'} ${name} (port ${info.port})`);
  }
  if (!Object.keys(state).length) say('dev-servers: nothing started by this script');
  else writeFileSync(stateFile, '{}\n');
  finish();
} else if (args.includes('--status')) {
  for (const [name, cfg, present] of [['backend', backendCfg, hasBackend], ['frontend', frontendCfg, hasFrontend]]) {
    if (!present) continue;
    const on = await answers(cfg.port);
    report.servers.push({ name, port: cfg.port, on });
    say(`${on ? 'on ' : 'off'} ${name}: ${urls(cfg.port)}`);
  }
  for (const req of requires) {
    const on = await answers(req.port);
    report.requires.push({ name: req.name, port: req.port, on });
    say(`${on ? 'on ' : 'off'} ${req.name} (port ${req.port})`);
  }
  finish();
} else {
  // Checks that stop before anything starts.
  const forbidden = backendCfg.before.find((cmd) => Array.isArray(cmd) && cmd.some((p) => /^(migrate|flush|reset_db|sqlflush)$/.test(String(p))));
  if (hasBackend && !existsSync(path.join(root, 'django', '.env'))) {
    say('dev-servers: django/.env is missing. Create it from django/.env.example yourself (Claude never writes .env), then run this again.');
    code = 2;
  } else if (forbidden) {
    say(`dev-servers: "before" in .claude/fmc.json runs ${forbidden.join(' ')}: this script never migrates or deletes data. Remove it and run migrations yourself.`);
    code = 2;
  } else if (hasBackend && !python && !backendCfg.command) {
    say('dev-servers: no virtualenv found (.venv or venv in django/, the project or its parent folder).');
    code = 2;
  } else if (!hasBackend && !hasFrontend) {
    say('dev-servers: no django/manage.py and no angular/package.json here: run it from the project root.');
    code = 2;
  }
  if (code) finish();
  else {
    for (const req of requires) {
      const on = await answers(req.port);
      report.requires.push({ name: req.name, port: req.port, on });
      if (!on) say(`warn ${req.name} does not answer on port ${req.port}. Start it yourself: ${req.hint || '(no hint in .claude/fmc.json)'}`);
    }
    mkdirSync(stateDir, { recursive: true });
    const state = readState();
    const plan = [];
    if (hasBackend) {
      const command = backendCfg.command
        ? expand(backendCfg.command, backendCfg.port)
        : [python, 'manage.py', 'runserver', `${host}:${backendCfg.port}`, `--settings=${backendCfg.settings}`];
      plan.push({ name: 'backend', port: backendCfg.port, cwd: path.join(root, 'django'), command, wait: 90 });
    }
    if (hasFrontend) {
      const command = frontendCfg.command
        ? expand(frontendCfg.command, frontendCfg.port)
        : [isWindows ? 'npm.cmd' : 'npm', 'start', ...(lan ? ['--', '--host', '0.0.0.0'] : [])];
      plan.push({ name: 'frontend', port: frontendCfg.port, cwd: path.join(root, 'angular'), command, wait: 240 });
    }
    for (const server of plan) {
      if (await answers(server.port)) {
        // With --lan a server already running only on 127.0.0.1 is not reachable from the network.
        const address = lanAddresses()[0];
        const local = lan && address && !(await answers(server.port, 700, address));
        report.servers.push({ name: server.name, port: server.port, started: false, on: true, ...(local ? { lan: false } : {}) });
        if (local) {
          say(`warn ${server.name} is already running, but only on 127.0.0.1: stop it (/fmc:avvia-server stop) and start again with lan.`);
          code = 1;
        } else say(`on  ${server.name}: ${urls(server.port)} (already running)`);
        continue;
      }
      if (server.name === 'backend') {
        for (const cmd of backendCfg.before) {
          const [exe, ...rest] = expand(cmd, server.port);
          const result = spawnSync(exe, rest, { cwd: server.cwd, encoding: 'utf8', shell: isWindows && /\.(cmd|bat)$/i.test(exe), windowsHide: true });
          if (result.status !== 0) say(`warn ${cmd.join(' ')} failed: ${`${result.stdout || ''}${result.stderr || ''}`.trim().split('\n').slice(-1)[0]}`);
        }
      }
      const log = path.join(stateDir, `${server.name}.log`);
      const fd = openSync(log, 'w');
      const [exe, ...rest] = server.command;
      // .cmd files (npm.cmd) need a shell on Windows; a bare name stays unquoted.
      const child = spawn(exe, rest, {
        cwd: server.cwd,
        detached: true,
        stdio: ['ignore', fd, fd],
        shell: isWindows && /\.(cmd|bat)$/i.test(exe),
        windowsHide: true,
      });
      child.on('error', () => {});
      child.unref();
      closeSync(fd);
      state[server.name] = { pid: child.pid, port: server.port, log: path.relative(root, log) };
      writeFileSync(stateFile, `${JSON.stringify(state, null, 2)}\n`);
      const on = await waitFor(server.port, Number(process.env.FMC_DEV_WAIT || server.wait));
      report.servers.push({ name: server.name, port: server.port, started: true, on, log: path.relative(root, log) });
      if (on) say(`on  ${server.name}: ${urls(server.port)} (started, log in ${path.relative(root, log)})`);
      else {
        say(`FAIL ${server.name} does not answer on port ${server.port}: see ${path.relative(root, log)}`);
        code = 1;
      }
    }
    if (lan) {
      const addresses = lanAddresses();
      if (!addresses.length) say('warn no network address found on this PC: is it connected to the Wi-Fi or the cable?');
      else {
        say(`lan  open from a device on the same network: ${addresses.map((a) => `http://${a}:${frontendCfg.port}/`).join(' ')}`);
        say(`lan  Django answers a network address only if DJANGO_ALLOWED_HOSTS (and CSRF_TRUSTED_ORIGINS) in django/.env have it: ${addresses.join(', ')}. Change .env yourself; Claude never does.`);
        say(`lan  if the device cannot connect, open ports ${frontendCfg.port} and ${backendCfg.port} in the firewall of this PC (see "Avvio in sviluppo" in PROGETTO.md).`);
      }
    }
    finish();
  }
}
