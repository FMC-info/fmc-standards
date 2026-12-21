#!/usr/bin/env node
// PDF of the code documentation of a project (fmc-standards X48, rule G16): the chapters of
// docs/codice/*.md in file-name order, a table of contents, and the chapter of the database tables
// generated from db_table_comment and db_comment of the models (D62). Markdown to HTML here, HTML to
// PDF with headless Chrome or Edge through the DevTools Protocol (same as visual-check.mjs): no
// pandoc, no npm packages, the same on Windows and Linux.
//
// Usage (from the project root, or with --root):
//   node code-docs.mjs [--out <file.pdf>] [--tag <release tag>] [--html <file.html>] [--no-tables]
//                      [--settings <module>] [--chrome <exe path>] [--json]
// The PDF never goes inside the project folder (it is attached to the GitHub release, not
// committed): without --out it is written to <temp>/fmc-code-docs/<project>-<tag or date>.pdf.
// --html writes only the HTML (no browser), for a preview or the tests.
// Exit code: 0 done, 1 nothing to print or a step failed, 2 wrong usage.

import { existsSync, mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { Cdp, findBrowser, launch } from './chrome.mjs';
import { findPython, run } from './lib.mjs';

// --- Options ---------------------------------------------------------------------------------
const args = process.argv.slice(2);
const option = (name) => {
  const index = args.indexOf(name);
  return index === -1 ? null : args[index + 1] ?? null;
};
const root = path.resolve(option('--root') || process.cwd());
const tag = option('--tag');
const json = args.includes('--json');
const withTables = !args.includes('--no-tables');
const settingsModule = option('--settings');
const projectName = path.basename(root);
const today = new Date().toLocaleDateString('it-IT', { day: '2-digit', month: '2-digit', year: 'numeric' });

const report = { pdf: null, html: null, chapters: [], tables: 0, missingComments: [], warnings: [] };
const say = (line) => {
  if (!json) console.log(line);
};
function finish(code, error) {
  if (error) report.error = error;
  if (json) console.log(JSON.stringify(report, null, 2));
  else if (error) console.error(`ERROR ${error}`);
  process.exit(code);
}

/** The output must stay outside the project folder: the PDF is attached to the release, never committed. */
function outside(file, what) {
  const relative = path.relative(root, path.resolve(file));
  if (!relative.startsWith('..') && !path.isAbsolute(relative)) finish(2, `${what} ${file} is inside the project folder: write it outside (G16).`);
  return path.resolve(file);
}

// --- Markdown to HTML ------------------------------------------------------------------------
const escape = (text) => text.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
const slug = (text) =>
  text
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-|-$/g, '');

function inline(text) {
  const codes = [];
  let out = escape(text).replace(/`([^`]+)`/g, (_, code) => {
    codes.push(code);
    return `\u0000${codes.length - 1}\u0000`;
  });
  out = out
    .replace(/\*\*([^*]+)\*\*/g, '<strong>$1</strong>')
    .replace(/(^|[^*])\*([^*]+)\*/g, '$1<em>$2</em>')
    .replace(/\[([^\]]+)\]\(([^)\s]+)\)/g, '<a href="$2">$1</a>');
  return out.replace(/\u0000(\d+)\u0000/g, (_, i) => `<code>${codes[Number(i)]}</code>`);
}

/** Markdown to HTML: headings, paragraphs, lists, code blocks, tables, quotes. Headings collected for the index. */
function markdown(text, headings, prefix) {
  const lines = text.replace(/\r\n/g, '\n').split('\n');
  const html = [];
  let i = 0;
  const isTable = (line) => /^\s*\|.*\|\s*$/.test(line);
  const cells = (line) => line.trim().replace(/^\||\|$/g, '').split('|').map((c) => c.trim());
  while (i < lines.length) {
    const line = lines[i];
    if (!line.trim()) {
      i += 1;
      continue;
    }
    const fence = line.match(/^```/);
    if (fence) {
      const body = [];
      i += 1;
      while (i < lines.length && !/^```/.test(lines[i])) body.push(lines[i++]);
      i += 1;
      html.push(`<pre><code>${escape(body.join('\n'))}</code></pre>`);
      continue;
    }
    const heading = line.match(/^(#{1,4})\s+(.*)$/);
    if (heading) {
      const level = heading[1].length;
      const id = `${prefix}-${slug(heading[2]) || headings.length}`;
      if (level <= 2) headings.push({ level, text: heading[2].replace(/[`*]/g, ''), id });
      html.push(`<h${level} id="${id}">${inline(heading[2])}</h${level}>`);
      i += 1;
      continue;
    }
    if (isTable(line) && i + 1 < lines.length && /^\s*\|?\s*:?-{2,}/.test(lines[i + 1])) {
      const head = cells(line);
      i += 2;
      const rows = [];
      while (i < lines.length && isTable(lines[i])) rows.push(cells(lines[i++]));
      html.push(
        `<table><thead><tr>${head.map((c) => `<th>${inline(c)}</th>`).join('')}</tr></thead><tbody>` +
          rows.map((r) => `<tr>${r.map((c) => `<td>${inline(c)}</td>`).join('')}</tr>`).join('') +
          '</tbody></table>',
      );
      continue;
    }
    const item = line.match(/^(\s*)([-*]|\d+\.)\s+(.*)$/);
    if (item) {
      const ordered = /\d/.test(item[2]);
      const items = [];
      while (i < lines.length) {
        const m = lines[i].match(/^(\s*)([-*]|\d+\.)\s+(.*)$/);
        if (m) {
          items.push({ depth: Math.floor(m[1].length / 2), text: m[3] });
          i += 1;
        } else if (lines[i].trim() && /^\s{2,}/.test(lines[i]) && items.length) {
          items[items.length - 1].text += ` ${lines[i].trim()}`;
          i += 1;
        } else break;
      }
      const tagName = ordered ? 'ol' : 'ul';
      // One entry per open list: true when its last <li> is still open (a sublist goes inside it).
      const open = [];
      let out = '';
      for (const it of items) {
        while (open.length - 1 < it.depth) {
          out += `<${tagName}>`;
          open.push(false);
        }
        while (open.length - 1 > it.depth) {
          if (open.pop()) out += '</li>';
          out += `</${tagName}>`;
        }
        if (open[open.length - 1]) out += '</li>';
        out += `<li>${inline(it.text)}`;
        open[open.length - 1] = true;
      }
      while (open.length) {
        if (open.pop()) out += '</li>';
        out += `</${tagName}>`;
      }
      html.push(out);
      continue;
    }
    if (/^>\s?/.test(line)) {
      const body = [];
      while (i < lines.length && /^>\s?/.test(lines[i])) body.push(lines[i++].replace(/^>\s?/, ''));
      html.push(`<blockquote>${inline(body.join(' '))}</blockquote>`);
      continue;
    }
    const para = [];
    while (i < lines.length && lines[i].trim() && !/^(#{1,4}\s|```|>\s?|\s*([-*]|\d+\.)\s)/.test(lines[i]) && !isTable(lines[i])) para.push(lines[i++].trim());
    html.push(`<p>${inline(para.join(' '))}</p>`);
  }
  return html.join('\n');
}

// --- Chapters --------------------------------------------------------------------------------
const docsDir = path.join(root, 'docs', 'codice');
const chapterFiles = existsSync(docsDir)
  ? readdirSync(docsDir)
      .filter((f) => f.toLowerCase().endsWith('.md'))
      .sort((a, b) => a.localeCompare(b, 'en', { numeric: true }))
  : [];
if (!chapterFiles.length) finish(1, 'no chapter in docs/codice/: write the explanations there first (G16).');

const headings = [];
const chapters = chapterFiles.map((file, n) => {
  report.chapters.push(`docs/codice/${file}`);
  return `<section class="chapter">${markdown(readFileSync(path.join(docsDir, file), 'utf8'), headings, `c${n + 1}`)}</section>`;
});

// --- Tables from db_table_comment and db_comment (D62) --------------------------------------
// Read with the project's Python and Django, without touching the database: only the models.
const TABLES_CODE = [
  'import json, os',
  'from django.apps import apps',
  'base = os.path.realpath(os.getcwd())',
  '# Only the apps of the project: not Django, not the packages of a virtualenv inside django/.',
  'def own(path):',
  '    real = os.path.realpath(path)',
  '    return real.startswith(base) and "site-packages" not in real and "dist-packages" not in real',
  'out = []',
  'for model in apps.get_models():',
  '    meta = model._meta',
  '    if not own(apps.get_app_config(meta.app_label).path):',
  '        continue',
  '    fields = []',
  '    for f in list(meta.concrete_fields) + list(meta.local_many_to_many):',
  '        fields.append({"name": f.name, "column": getattr(f, "column", None) or f.name,',
  '                       "type": f.get_internal_type(), "null": bool(getattr(f, "null", False)),',
  '                       "comment": getattr(f, "db_comment", None) or "",',
  '                       "auto": bool(getattr(f, "primary_key", False) and f.get_internal_type().endswith("AutoField")),',
  '                       "related": f.related_model._meta.db_table if getattr(f, "related_model", None) and f.related_model != "self" else "",',
  '                       "m2m": bool(f.many_to_many),',
  '                       "through": f.remote_field.through._meta.db_table if f.many_to_many else "",',
  '                       "throughComment": (getattr(f.remote_field.through._meta, "db_table_comment", None) or "") if f.many_to_many else "",',
  '                       "throughAuto": bool(f.many_to_many and f.remote_field.through._meta.auto_created)})',
  '    out.append({"app": meta.app_label, "table": meta.db_table, "comment": getattr(meta, "db_table_comment", None) or "", "fields": fields})',
  'print("FMC-TABLES-JSON " + json.dumps(sorted(out, key=lambda t: t["table"])))',
].join('\n');

/** Description of a many-to-many field: its link table, with the comment of that table when there is one. */
function m2mText(f) {
  const table = `<code>${escape(f.through)}</code>`;
  if (f.throughComment) return `Molti-a-molti, tabella di collegamento ${table}: ${escape(f.throughComment)}`;
  return `Molti-a-molti, tabella di collegamento ${table}${f.throughAuto ? ' (creata da Django)' : ''}`;
}

function tablesChapter() {
  const django = path.join(root, 'django');
  if (!existsSync(path.join(django, 'manage.py'))) {
    report.warnings.push('no django/manage.py: chapter of the tables left out');
    return '';
  }
  const shellArgs = ['manage.py', 'shell', '-c', TABLES_CODE, ...(settingsModule ? [`--settings=${settingsModule}`] : [])];
  const result = run(findPython(root), shellArgs, { cwd: django });
  const line = (result.output || '').split(/\r?\n/).find((l) => l.startsWith('FMC-TABLES-JSON '));
  if (!line) {
    report.warnings.push(`the models could not be read (manage.py shell): chapter of the tables left out. ${(result.output || '').trim().split(/\r?\n/).slice(-3).join(' ')}`);
    return '';
  }
  const tables = JSON.parse(line.slice('FMC-TABLES-JSON '.length));
  report.tables = tables.length;
  const missing = '<em class="missing">manca (D62)</em>';
  const parts = [`<h1 id="tabelle">Tabelle del database</h1>`, '<p>Generato dai <code>db_table_comment</code> e <code>db_comment</code> dei modelli (D62).</p>'];
  headings.push({ level: 1, text: 'Tabelle del database', id: 'tabelle' });
  for (const t of tables) {
    if (!t.comment) report.missingComments.push(t.table);
    // The automatic primary key (id) needs no description.
    // A many-to-many field has no column: it is described by its link table, never a missing comment.
    for (const f of t.fields) if (!f.comment && !f.auto && !f.m2m) report.missingComments.push(`${t.table}.${f.column}`);
    parts.push(
      `<h3 id="t-${slug(t.table)}"><code>${escape(t.table)}</code></h3>`,
      `<p>${t.comment ? escape(t.comment) : missing}</p>`,
      '<table><thead><tr><th>Colonna</th><th>Tipo</th><th>Vuoto</th><th>Descrizione</th></tr></thead><tbody>' +
        t.fields
          .map(
            (f) =>
              `<tr><td><code>${escape(f.column)}</code></td><td>${escape(f.type)}${f.related ? ` → <code>${escape(f.related)}</code>` : ''}</td>` +
              `<td>${f.null ? 'sì' : 'no'}</td><td>${f.comment ? escape(f.comment) : f.auto ? 'Chiave primaria automatica' : f.m2m ? m2mText(f) : missing}</td></tr>`,
          )
          .join('') +
        '</tbody></table>',
    );
  }
  return `<section class="chapter">${parts.join('\n')}</section>`;
}
const tablesHtml = withTables ? tablesChapter() : '';

// --- Document --------------------------------------------------------------------------------
const title = (() => {
  const project = path.join(root, 'PROGETTO.md');
  const first = existsSync(project) ? readFileSync(project, 'utf8').match(/^#\s+(.+)$/m)?.[1] : null;
  return (first || projectName).replace(/:.*$/, '').trim();
})();
const index = headings
  .map((h) => `<li class="l${h.level}"><a href="#${h.id}">${inline(h.text)}</a></li>`)
  .join('\n');
const html = `<!DOCTYPE html>
<html lang="it"><head><meta charset="utf-8"><title>${escape(title)}: documentazione del codice</title>
<style>
  @page { size: A4; margin: 20mm 18mm 22mm; }
  body { font-family: "Segoe UI", "DejaVu Sans", Arial, sans-serif; font-size: 10.5pt; line-height: 1.5; color: #1a1a1a; }
  .cover { height: 230mm; display: flex; flex-direction: column; justify-content: center; }
  .cover h1 { font-size: 26pt; margin: 0 0 6mm; border: 0; }
  .chapter, .index { page-break-before: always; }
  h1 { font-size: 18pt; border-bottom: 1px solid #999; padding-bottom: 2mm; }
  h2 { font-size: 14pt; margin-top: 8mm; }
  h3 { font-size: 12pt; margin-top: 6mm; }
  table { border-collapse: collapse; width: 100%; margin: 3mm 0; font-size: 9.5pt; page-break-inside: auto; }
  th, td { border: 1px solid #bbb; padding: 1.5mm 2mm; text-align: left; vertical-align: top; }
  th { background: #eee; }
  tr { page-break-inside: avoid; }
  code { font-family: Consolas, "DejaVu Sans Mono", monospace; font-size: 9pt; }
  pre { background: #f4f4f4; padding: 3mm; white-space: pre-wrap; page-break-inside: avoid; }
  blockquote { border-left: 3px solid #999; margin-left: 0; padding-left: 4mm; color: #444; }
  .index ul { list-style: none; padding: 0; }
  .index li.l2 { padding-left: 6mm; }
  .missing { color: #a00; }
</style></head><body>
<section class="cover"><h1>${escape(title)}</h1><p>Documentazione del codice</p><p>${tag ? `Rilascio ${escape(tag)} · ` : ''}${today}</p></section>
<section class="index"><h1>Indice</h1><ul>${index}</ul></section>
${chapters.join('\n')}
${tablesHtml}
</body></html>
`;

const htmlOut = option('--html');
if (htmlOut) {
  writeFileSync(outside(htmlOut, 'HTML'), html);
  report.html = path.resolve(htmlOut);
  say(`HTML: ${report.html}`);
  for (const w of report.warnings) say(`WARN ${w}`);
  finish(0);
}

// --- PDF -------------------------------------------------------------------------------------
const pdfPath = option('--out')
  ? outside(option('--out'), 'PDF')
  : path.join(tmpdir(), 'fmc-code-docs', `${projectName}-${(tag || new Date().toISOString().slice(0, 10)).replace(/[^\w.-]+/g, '-')}.pdf`);
mkdirSync(path.dirname(pdfPath), { recursive: true });
const work = path.join(tmpdir(), `fmc-code-docs-${process.pid}`);
mkdirSync(work, { recursive: true });
const htmlFile = path.join(work, 'index.html');
writeFileSync(htmlFile, html);

let browser;
try {
  browser = await launch(findBrowser(option('--chrome')));
  const cdp = await Cdp.connect(browser.wsUrl);
  const { targetId } = await cdp.send('Target.createTarget', { url: 'about:blank' });
  const { sessionId } = await cdp.send('Target.attachToTarget', { targetId, flatten: true });
  await cdp.send('Page.enable', {}, sessionId);
  const loaded = cdp.waitFor('Page.loadEventFired', sessionId);
  await cdp.send('Page.navigate', { url: pathToFileURL(htmlFile).href }, sessionId);
  await loaded;
  const footer = `<div style="font-size:8pt;width:100%;text-align:center;color:#666">${escape(title)} · pagina <span class="pageNumber"></span> di <span class="totalPages"></span></div>`;
  const { data } = await cdp.send(
    'Page.printToPDF',
    { printBackground: true, preferCSSPageSize: true, displayHeaderFooter: true, headerTemplate: '<span></span>', footerTemplate: footer },
    sessionId,
  );
  writeFileSync(pdfPath, Buffer.from(data, 'base64'));
  report.pdf = pdfPath;
  say(`PDF: ${pdfPath}`);
  say(`chapters: ${report.chapters.length}, tables: ${report.tables}, missing db comments: ${report.missingComments.length}`);
  for (const w of report.warnings) say(`WARN ${w}`);
} catch (error) {
  report.failure = `PDF not generated: ${error.message}`;
} finally {
  browser?.proc.kill();
  try {
    rmSync(work, { recursive: true, force: true });
    if (browser) rmSync(browser.profile, { recursive: true, force: true });
  } catch {
    // A profile folder still locked by the browser on Windows: it stays in the temp folder.
  }
}
if (report.failure) {
  const failure = report.failure;
  delete report.failure;
  finish(1, failure);
}
finish(0);
