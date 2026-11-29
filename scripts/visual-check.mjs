#!/usr/bin/env node
// Visual comparison of the reference HTML (design/reference/) and the project's site,
// using headless Chrome/Edge through the DevTools Protocol. Node built-ins only (>= 22).
//
// Usage:
//   node visual-check.mjs --ref <url|path> --site <url> --out <folder>
//        [--widths 390,768,1440] [--chrome <exe path>] [--wait 1500] [--allow host1,host2]
//
// - Full-page screenshot for each width: <out>/ref-<w>.png and <out>/site-<w>.png
// - Reports horizontal scrolling (scrollWidth > clientWidth) and blocked requests.
// - Blocks every request to hosts other than 127.0.0.1 / localhost / file: / data: / blob:
//   (never production, CDNs or trackers). --allow adds explicitly allowed hosts.
// - Exit code 0 when the site has no horizontal scrolling, 1 otherwise, 2 on errors.

import { spawn } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';

const args = Object.fromEntries(
  process.argv.slice(2).reduce((acc, cur, i, all) => {
    if (cur.startsWith('--')) acc.push([cur.slice(2), all[i + 1] && !all[i + 1].startsWith('--') ? all[i + 1] : 'true']);
    return acc;
  }, []),
);

if (!args.ref && !args.site) {
  console.error('Usage: node visual-check.mjs --ref <url|file> --site <url> --out <dir> [--widths 390,768,1440]');
  process.exit(2);
}

const widths = (args.widths ?? '390,768,1440').split(',').map(Number);
const waitMs = Number(args.wait ?? 1500);
const outDir = resolve(args.out ?? 'visual-check');
const allowedHosts = new Set(['127.0.0.1', 'localhost', ...(args.allow ? args.allow.split(',') : [])]);
mkdirSync(outDir, { recursive: true });

const toUrl = (value) => (/^[a-z]+:\/\//i.test(value) ? value : pathToFileURL(resolve(value)).href);

function findBrowser() {
  if (args.chrome) return args.chrome;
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

function launch(exe) {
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

class Cdp {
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

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

function isAllowed(url) {
  if (/^(file|data|blob|about|chrome|devtools):/i.test(url)) return true;
  try { return allowedHosts.has(new URL(url).hostname); } catch { return false; }
}

async function capture(cdp, label, url) {
  const { targetId } = await cdp.send('Target.createTarget', { url: 'about:blank' });
  const { sessionId } = await cdp.send('Target.attachToTarget', { targetId, flatten: true });
  const blocked = new Set();
  cdp.on((msg) => {
    if (msg.sessionId !== sessionId || msg.method !== 'Fetch.requestPaused') return;
    const { requestId, request } = msg.params;
    if (isAllowed(request.url)) {
      cdp.send('Fetch.continueRequest', { requestId }, sessionId).catch(() => {});
    } else {
      blocked.add(new URL(request.url).host);
      cdp.send('Fetch.failRequest', { requestId, errorReason: 'BlockedByClient' }, sessionId).catch(() => {});
    }
  });
  await cdp.send('Page.enable', {}, sessionId);
  await cdp.send('Runtime.enable', {}, sessionId);
  await cdp.send('Fetch.enable', { patterns: [{ urlPattern: '*' }] }, sessionId);

  const results = [];
  for (const width of widths) {
    await cdp.send('Emulation.setDeviceMetricsOverride',
      { width, height: 900, deviceScaleFactor: 1, mobile: width < 768 }, sessionId);
    const loaded = cdp.waitFor('Page.loadEventFired', sessionId);
    await cdp.send('Page.navigate', { url }, sessionId);
    await loaded;
    await sleep(waitMs);
    const { result } = await cdp.send('Runtime.evaluate', {
      expression: `JSON.stringify({ scrollWidth: document.documentElement.scrollWidth,
        clientWidth: document.documentElement.clientWidth,
        height: Math.max(document.documentElement.scrollHeight, document.body ? document.body.scrollHeight : 0),
        h1: document.querySelectorAll('h1').length,
        imgNoAlt: [...document.images].filter(i => !i.hasAttribute('alt')).length })`,
      returnByValue: true,
    }, sessionId);
    const info = JSON.parse(result.value);
    const height = Math.min(info.height || 900, 16000);
    await cdp.send('Emulation.setDeviceMetricsOverride',
      { width, height, deviceScaleFactor: 1, mobile: width < 768 }, sessionId);
    await sleep(300);
    const shot = await cdp.send('Page.captureScreenshot', { format: 'png', captureBeyondViewport: true }, sessionId);
    const file = join(outDir, `${label}-${width}.png`);
    writeFileSync(file, Buffer.from(shot.data, 'base64'));
    results.push({ label, width, file, horizontalScroll: info.scrollWidth > info.clientWidth, ...info });
  }
  await cdp.send('Target.closeTarget', { targetId });
  return { results, blocked: [...blocked] };
}

let browser;
try {
  browser = await launch(findBrowser());
  const cdp = await Cdp.connect(browser.wsUrl);
  const report = {};
  if (args.ref) report.ref = await capture(cdp, 'ref', toUrl(args.ref));
  if (args.site) report.site = await capture(cdp, 'site', toUrl(args.site));
  writeFileSync(join(outDir, 'report.json'), JSON.stringify(report, null, 2));
  for (const [kind, data] of Object.entries(report)) {
    for (const r of data.results) {
      console.log(`${kind} ${r.width}px: height ${r.height}px, h1=${r.h1}, img without alt=${r.imgNoAlt}, ` +
        `horizontal scroll=${r.horizontalScroll ? 'YES' : 'no'} -> ${r.file}`);
    }
    if (data.blocked.length) console.log(`${kind}: blocked external hosts: ${data.blocked.join(', ')}`);
  }
  cdp.ws.close();
  process.exitCode = report.site?.results.some((r) => r.horizontalScroll) ? 1 : 0;
} catch (err) {
  console.error(err.message);
  process.exitCode = 2;
} finally {
  if (browser) {
    browser.proc.kill();
    await sleep(500);
    try { rmSync(browser.profile, { recursive: true, force: true }); } catch { /* profile still locked: the OS cleans it up */ }
  }
}
