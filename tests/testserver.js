/*
 * Lokaler Testserver: führt das echte backend/Code.gs gegen ein nachgebautes Sheet aus.
 *   node tests/testserver.js
 *   http://localhost:8123 und http://127.0.0.1:8123  → zwei «Geräte», gemeinsame Daten, Teamcode: testcode1
 *   http://localhost:8124                            → ohne Backend, nur auf dem Gerät
 */
'use strict';
const http = require('node:http');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const WURZEL = path.join(__dirname, '..');
const TYPEN = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css' };

function ladeBackend(teamcode = 'testcode1') {
  let zellen = null; // Zeilen × 3
  const blatt = {
    getLastRow: () => { let n = zellen.length; while (n && zellen[n - 1].every((x) => x === '')) n--; return n; },
    setFrozenRows() {},
    getRange(z, s, n, m) {
      const bereich = {
        setNumberFormat: () => bereich,
        getValues: () => Array.from({ length: n }, (_, i) => Array.from({ length: m }, (_, j) => (zellen[z - 1 + i] || [])[s - 1 + j] ?? '')),
        setValues(w) {
          if (w.length !== n || w.some((r) => r.length !== m)) throw new Error('Grösse des Bereichs stimmt nicht');
          w.forEach((r, i) => { zellen[z - 1 + i] = r.map(String); });
          return bereich;
        },
        clearContent() { for (let i = 0; i < n; i++) zellen[z - 1 + i] = ['', '', '']; return bereich; },
      };
      return bereich;
    },
  };
  const umgebung = {
    SpreadsheetApp: { getActiveSpreadsheet: () => ({ getSheetByName: () => (zellen ? blatt : null), insertSheet: () => { zellen = []; return blatt; } }), flush() {} },
    LockService: { getScriptLock: () => ({ waitLock() {}, releaseLock() {} }) },
    Utilities: { sleep() {} },
    ContentService: { MimeType: { JSON: 'json' }, createTextOutput: (t) => ({ setMimeType: () => t }) },
  };
  const code = fs.readFileSync(path.join(WURZEL, 'backend/Code.gs'), 'utf8').replace(/const TEAMCODE = '[^']*'/, `const TEAMCODE = '${teamcode}'`);
  vm.runInNewContext(code, umgebung);
  return { post: (o) => JSON.parse(umgebung.doPost({ postData: { contents: JSON.stringify(o) } })), zellen: () => zellen };
}
module.exports = { ladeBackend };

if (require.main === module) {
  const backend = ladeBackend();
  const diene = (api) => (req, res) => {
    const p = decodeURIComponent(req.url.split('?')[0]);
    if (req.method === 'POST' && p === '/exec') {
      let t = '';
      req.on('data', (d) => { t += d; }).on('end', () => setTimeout(() => {
        res.setHeader('Content-Type', 'application/json');
        res.end(JSON.stringify(backend.post(JSON.parse(t))));
      }, 300));
      return;
    }
    res.setHeader('Cache-Control', 'no-store');
    if (p === '/config.js') { res.setHeader('Content-Type', 'text/javascript'); res.end(`window.API_URL='${api}';`); return; }
    const datei = path.join(WURZEL, p === '/' ? 'index.html' : p);
    if (!datei.startsWith(WURZEL + path.sep) || !fs.existsSync(datei) || !fs.statSync(datei).isFile()) { res.statusCode = 404; res.end(); return; }
    res.setHeader('Content-Type', TYPEN[path.extname(datei)] || 'application/octet-stream');
    res.end(fs.readFileSync(datei));
  };
  http.createServer(diene('/exec')).listen(8123, '127.0.0.1');
  http.createServer(diene('')).listen(8124, '127.0.0.1');
  console.log('Test: http://localhost:8123 (gemeinsam) und http://localhost:8124 (nur Gerät)');
}
