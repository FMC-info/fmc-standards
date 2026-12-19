// Headless Chrome or Edge through the DevTools Protocol, shared by visual-check.mjs and
// code-docs.mjs. Node built-ins only (>= 22, global WebSocket).

import { spawn } from 'node:child_process';
import { existsSync, mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

/** Path of Chrome or Edge: the explicit one, else the usual places on Windows, Linux and macOS. */
export function findBrowser(explicit) {
  if (explicit) return explicit;
  const env = process.env;
  const candidates = [
    join(env['PROGRAMFILES'] ?? '', 'Google/Chrome/Application/chrome.exe'),
    join(env['PROGRAMFILES(X86)'] ?? '', 'Google/Chrome/Application/chrome.exe'),
    join(env['LOCALAPPDATA'] ?? '', 'Google/Chrome/Application/chrome.exe'),
    join(env['PROGRAMFILES(X86)'] ?? '', 'Microsoft/Edge/Application/msedge.exe'),
    join(env['PROGRAMFILES'] ?? '', 'Microsoft/Edge/Application/msedge.exe'),
    '/usr/bin/google-chrome', '/usr/bin/chromium', '/usr/bin/chromium-browser',
    '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
  ];
  const found = candidates.find((p) => p && existsSync(p));
  if (!found) throw new Error('Chrome/Edge not found: pass --chrome <path>');
  return found;
}

export function launch(exe) {
  const profile = mkdtempSync(join(tmpdir(), 'visual-check-'));
  // Chrome refuses to start as root on Linux (containers, CI) unless the sandbox is off.
  const rootOnLinux = process.platform === 'linux' && process.getuid?.() === 0;
  const proc = spawn(exe, [
    ...(rootOnLinux ? ['--no-sandbox'] : []),
    '--headless=new', '--remote-debugging-port=0', `--user-data-dir=${profile}`,
    '--no-first-run', '--no-default-browser-check', '--disable-extensions',
    '--hide-scrollbars', '--force-device-scale-factor=1', 'about:blank',
  ], { stdio: ['ignore', 'ignore', 'pipe'] });
  return new Promise((ok, ko) => {
    const timer = setTimeout(() => ko(new Error('Browser start timed out')), 20000);
    let buffer = '';
    proc.stderr.on('data', (chunk) => {
      buffer += chunk;
      const match = buffer.match(/DevTools listening on (ws:\/\/\S+)/);
      if (match) { clearTimeout(timer); ok({ proc, profile, wsUrl: match[1] }); }
    });
    proc.on('exit', (code) => { clearTimeout(timer); ko(new Error(`Browser exited (${code})`)); });
  });
}

export class Cdp {
  constructor(ws) {
    this.ws = ws; this.id = 0; this.pending = new Map(); this.handlers = [];
    ws.addEventListener('message', (event) => {
      const msg = JSON.parse(event.data);
      if (msg.id && this.pending.has(msg.id)) {
        const { ok, ko } = this.pending.get(msg.id);
        this.pending.delete(msg.id);
        msg.error ? ko(new Error(msg.error.message)) : ok(msg.result);
      } else if (msg.method) {
        this.handlers.forEach((h) => h(msg));
      }
    });
  }
  static connect(url) {
    return new Promise((ok, ko) => {
      const ws = new WebSocket(url);
      ws.addEventListener('open', () => ok(new Cdp(ws)));
      ws.addEventListener('error', () => ko(new Error('CDP connection failed')));
    });
  }
  send(method, params = {}, sessionId) {
    const id = ++this.id;
    this.ws.send(JSON.stringify({ id, method, params, ...(sessionId ? { sessionId } : {}) }));
    return new Promise((ok, ko) => this.pending.set(id, { ok, ko }));
  }
  on(handler) { this.handlers.push(handler); }
  waitFor(method, sessionId, timeout = 30000) {
    return new Promise((ok) => {
      const timer = setTimeout(() => ok(null), timeout);
      const handler = (msg) => {
        if (msg.method === method && msg.sessionId === sessionId) {
          clearTimeout(timer);
          this.handlers = this.handlers.filter((h) => h !== handler);
          ok(msg.params);
        }
      };
      this.on(handler);
    });
  }
}
