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

import { mkdirSync, rmSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { Cdp, findBrowser as findBrowserAt, launch } from './chrome.mjs';

const findBrowser = () => findBrowserAt(args.chrome);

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
