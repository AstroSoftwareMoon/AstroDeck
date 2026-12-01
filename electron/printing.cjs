// Impresión remota: imprime en una impresora de ESTE equipo un documento recibido por AstroDeck.
const { BrowserWindow } = require('electron');
const { execFile } = require('node:child_process');
const path = require('node:path');
const fs = require('node:fs');
const { pathToFileURL } = require('node:url');

const IMAGE = new Set(['.png', '.jpg', '.jpeg', '.gif', '.webp', '.bmp', '.svg', '.avif']);
const TEXT = new Set(['.txt', '.md', '.csv', '.log', '.json', '.xml', '.ini', '.yml', '.yaml']);
const HTML = new Set(['.html', '.htm']);
// Solo estos documentos se entregan al sistema de impresión (nunca ejecutables ni scripts).
const DOCS = new Set(['.pdf', '.ps', '.doc', '.docx', '.odt', '.rtf', '.xls', '.xlsx', '.ods', '.ppt', '.pptx', '.odp']);
const PRINTABLE = new Set([...IMAGE, ...TEXT, ...HTML, ...DOCS]);

/** Lista de impresoras: [{ name, label, isDefault }]. */
async function listPrinters(webContents) {
  try {
    const list = await webContents.getPrintersAsync();
    return list.map((p) => ({
      name: p.name,
      label: p.displayName || p.name,
      isDefault: !!(p.isDefault || p.options?.['printer-is-default'] === 'true' || p.options?.isDefault === 'true'),
    }));
  } catch {
    return [];
  }
}

function run(cmd, args) {
  return new Promise((resolve, reject) => {
    execFile(cmd, args, { timeout: 60000, windowsHide: true }, (err, _out, stderr) => (err ? reject(new Error(String(stderr || err.message).trim())) : resolve(true)));
  });
}

const escHtml = (s) => String(s).replace(/[&<>]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;' }[c]));

/** Imprime con el motor de Chromium (imágenes, texto y HTML): funciona igual en los tres sistemas. */
async function printWithChromium(file, ext, printer, copies) {
  const win = new BrowserWindow({ show: false, webPreferences: { sandbox: true, contextIsolation: true, javascript: false } });
  try {
    if (HTML.has(ext)) {
      await win.loadURL(pathToFileURL(file).href);
    } else {
      let body;
      if (IMAGE.has(ext)) {
        body = `<img src="${pathToFileURL(file).href}" style="max-width:100%;max-height:100vh;object-fit:contain;display:block;margin:auto">`;
      } else {
        const text = await fs.promises.readFile(file, 'utf8');
        body = `<pre style="white-space:pre-wrap;font:11pt/1.45 ui-monospace,Menlo,Consolas,monospace;margin:0">${escHtml(text)}</pre>`;
      }
      const html = `<!doctype html><meta charset="utf-8"><style>@page{margin:12mm}body{margin:0}</style>${body}`;
      const tmp = path.join(path.dirname(file), `.astrodeck-print-${Date.now()}.html`);
      await fs.promises.writeFile(tmp, html);
      try { await win.loadURL(pathToFileURL(tmp).href); } finally { setTimeout(() => fs.rm(tmp, { force: true }, () => {}), 30000); }
    }
    await new Promise((resolve, reject) => {
      win.webContents.print({ silent: true, printBackground: true, deviceName: printer || undefined, copies: copies || 1 }, (ok, reason) => (ok ? resolve() : reject(new Error(reason || 'print failed'))));
    });
  } finally {
    setTimeout(() => { if (!win.isDestroyed()) win.close(); }, 1500);
  }
}

/** PDF y otros documentos: se los damos al sistema de impresión del sistema operativo. */
async function printWithSystem(file, printer, copies) {
  if (process.platform === 'win32') {
    const q = (s) => `'${String(s).replace(/'/g, "''")}'`;
    const cmd = printer
      ? `Start-Process -FilePath ${q(file)} -Verb PrintTo -ArgumentList ${q(`"${printer}"`)} -WindowStyle Hidden`
      : `Start-Process -FilePath ${q(file)} -Verb Print -WindowStyle Hidden`;
    for (let i = 0; i < (copies || 1); i++) await run('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command', cmd]);
    return;
  }
  const args = [];
  if (printer) args.push('-d', printer);
  if (copies > 1) args.push('-n', String(copies));
  args.push(file);
  await run('lp', args);
}

async function printFile(file, { printer = '', copies = 1 } = {}) {
  if (!file || !fs.existsSync(file)) throw new Error('archivo no encontrado');
  const ext = path.extname(file).toLowerCase();
  copies = Math.min(20, Math.max(1, Number(copies) || 1));
  if (!PRINTABLE.has(ext)) throw new Error(`tipo no imprimible: ${ext || '?'}`);
  if (IMAGE.has(ext) || TEXT.has(ext) || HTML.has(ext)) return printWithChromium(file, ext, printer, copies);
  return printWithSystem(file, printer, copies);
}

module.exports = { listPrinters, printFile, PRINTABLE };
