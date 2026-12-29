'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { ladeBackend } = require('./testserver.js');
const flach = (x) => JSON.parse(JSON.stringify(x));

test('Backend: Teamcode, schreiben, löschen, zwei Leute ohne Überschreiben', () => {
  const b = ladeBackend('geheim123');
  const post = (ops, code = 'geheim123') => flach(b.post({ code, ops }));
  assert.deepEqual(post([], 'falsch'), { ok: false, fehler: 'code' });
  assert.deepEqual(post([]), { ok: true, daten: {} });
  post([{ k: 'person/AA', v: { h: 170 } }, { k: 'da/AA', v: false }, { k: 'aend/x', v: '=1+1' }, { k: 'opt/gewicht', v: 30 }]);
  post([{ k: 'person/BB', v: { h: null } }]);
  post([{ k: 'da/AA', v: null }, { k: 'boese', v: 1 }]);
  assert.deepEqual(post([]).daten, { 'person/AA': { h: 170 }, 'aend/x': '=1+1', 'opt/gewicht': 30, 'person/BB': { h: null } });
  assert.ok(b.zellen().every((z) => !z[1].startsWith('=')), 'nie als Formel gespeichert');
});
test('Backend verweigert ohne eigenen Teamcode', () => {
  const c = 'HIER-EIGENEN-CODE-EINTRAGEN';
  assert.equal(ladeBackend(c).post({ code: c, ops: [] }).fehler, 'einrichtung');
});
