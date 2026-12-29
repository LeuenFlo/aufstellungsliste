'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const L = require('../js/logik.js');

const zahl = (s, c) => [...s].filter((x) => x === c).length;
const schiefe = (s) => [...s].filter((c, i) => c !== s[s.length - 1 - i]).length;

test('Wechselmuster: Anzahl stimmt, minimal viele Gleiche nebeneinander, maximal symmetrisch', () => {
  for (let a = 0; a <= 16; a++) for (let b = 0; b <= 16; b++) {
    if (a + b === 0) continue;
    for (const m of L.musterWechsel(a, b)) {
      assert.equal(zahl(m, 'a'), a); assert.equal(zahl(m, 'b'), b);
      const gleiche = [...m].filter((c, i) => i && c === m[i - 1]).length;
      assert.equal(gleiche, Math.max(0, Math.abs(a - b) - 1), `${a}/${b} ${m}`);
      if (a !== b) assert.equal(schiefe(m), a % 2 && b % 2 ? 2 : 0, `${a}/${b} ${m}`);
    }
  }
});

test('Blöcke: bei gleicher Anzahl immer gleich grosse Paare zu 2–4', () => {
  for (let n = 2; n <= 25; n++) {
    const { muster, problem } = L.musterBloecke(n, n);
    assert.equal(problem, null); assert.ok(muster.length);
    for (const m of muster) {
      const l = m.slots.match(/a+|b+/g).map((x) => x.length);
      assert.deepEqual(l, m.bloecke);
      for (let i = 0; i < l.length; i += 2) assert.equal(l[i], l[i + 1]);
      assert.ok(l.every((x) => x >= 2 && x <= 4));
      assert.equal(zahl(m.slots, 'a'), n);
    }
  }
});

test('Blöcke: ungleiche Anzahl wird gemeldet, niemand geht verloren', () => {
  for (let a = 0; a <= 14; a++) for (let b = 0; b <= 14; b++) {
    if (a === b) continue;
    const { muster, problem } = L.musterBloecke(a, b);
    assert.ok(problem);
    for (const m of muster) {
      assert.equal(zahl(m.slots, 'a'), a); assert.equal(zahl(m.slots, 'b'), b);
      assert.equal(m.bloecke.reduce((x, y) => x + y, 0), a + b);
    }
  }
  const { muster } = L.musterBloecke(7, 6);
  for (const m of muster) assert.ok(m.bloecke.every((x) => x >= 2 && x <= 4));
});

test('Zuordnung ist optimal (Vergleich mit Ausprobieren)', () => {
  let seed = 7; const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
  const perms = (l) => (l.length < 2 ? [l] : l.flatMap((x, i) => perms([...l.slice(0, i), ...l.slice(i + 1)]).map((r) => [x, ...r])));
  for (let k = 0; k < 40; k++) {
    const c = Array.from({ length: 6 }, () => Array.from({ length: 6 }, () => Math.floor(rnd() * 20)));
    const summe = (p) => p.reduce((s, j, i) => s + c[i][j], 0);
    assert.equal(summe(L.zuordnung(c)), Math.min(...perms([0, 1, 2, 3, 4, 5]).map(summe)));
  }
});

const kennt = ['SBe', 'MZw', 'MaR', 'MuR', 'Anna B'];
const lies = (t) => {
  const r = L.leseAenderungen(t, kennt);
  return [...r.aktionen.map((x) => [x.name, x.art, x.mit, x.h].filter((y) => y != null).join(' ')), ...r.fehler.map(() => 'FEHLER')].join(' | ');
};
test('Änderungstext', () => {
  const faelle = {
    '': '', '  ': '', 'SBe b': 'SBe b', 'sbe B': 'SBe b', 'SBe -> b': 'SBe b', 'SBe wechselt auf Stimme b': 'SBe b',
    'SBe von a auf b': 'SBe b', 'SBe: b; MZw raus': 'SBe b | MZw raus', 'SBe b MZw a': 'SBe b | MZw a',
    'SBe, MZw raus': 'SBe raus | MZw raus', 'SBe und MZw raus': 'SBe raus | MZw raus', 'ohne SBe': 'SBe raus', '-SBe': 'SBe raus',
    'SBe spielt nicht': 'SBe raus', 'SBe spielt nicht mit': 'SBe raus', 'SBe setzt aus': 'SBe raus', 'SBe fällt aus.': 'SBe raus',
    'SBe raus. MZw b': 'SBe raus | MZw b', 'SBe wechselt': 'SBe wechsel', 'SBe tauscht mit MZw': 'SBe tausch MZw', 'SBe <-> MZw': 'SBe tausch MZw',
    'SBe und MZw tauschen': 'SBe wechsel | MZw wechsel', 'XYz a 175': 'XYz a 175', 'neu XYz a 1.75m': 'XYz a 175', '+XYz b': 'XYz b',
    'XYz statt SBe': 'XYz ersatz SBe', 'MZw statt SBe': 'MZw ersatz SBe', 'Anna B raus': 'Anna B raus', 'Anna B b': 'Anna B b',
    'Max Muster b': 'Max Muster b', 'SBe': 'FEHLER', 'SBe raus b': 'FEHLER', 'SBe dazu': 'SBe dabei', 'b': 'FEHLER', 'SBe\nMZw a': 'SBe a | MZw a',
  };
  for (const [ein, aus] of Object.entries(faelle)) assert.equal(lies(ein), aus, JSON.stringify(ein));
});

test('Besetzung: leer lässt alles wie es ist, Änderungen greifen', () => {
  const personen = new Map([['P', 180], ['Q', 170], ['R', null], ['S', 160]]);
  const stamm = new Map([['P', 'a'], ['Q', 'b'], ['R', 'a'], ['Weg', 'a']]);
  const b = (t, da = () => true) => { const r = L.besetzung(stamm, personen, da, t); return `${r.a}/${r.b}`; };
  assert.equal(b(''), 'P,R/Q');
  assert.equal(b('', (x) => x !== 'P'), 'R/Q');
  assert.equal(b('P b'), 'R/P,Q');
  assert.equal(b('S b'), 'P,R/Q,S');
  assert.equal(b('Neu1 b 166'), 'P,R/Neu1,Q');
  assert.equal(b('P tauscht mit Q'), 'Q,R/P');
  assert.equal(b('S statt Q'), 'P,R/S');
  assert.equal(b('S statt Q', (x) => x !== 'Q'), 'P,R/S');
  assert.equal(b('S dazu'), 'P,R/Q');
  assert.deepEqual(L.besetzung(stamm, personen, () => true, '').unbekannt, ['Weg']);
  assert.equal(L.besetzung(stamm, personen, () => true, 'Neu1 b 166').groessen.get('Neu1'), 166);
});

test('Optimierung: erstes Stück nach Grösse, gleiches Stück zweimal ohne Umstellen, deterministisch', () => {
  const groessen = new Map(Array.from({ length: 12 }, (_, i) => [`P${i}`, 190 - i * 3]));
  const n = [...groessen.keys()];
  const s = { a: n.filter((_, i) => i % 2 === 0), b: n.filter((_, i) => i % 2), groessen, art: 'wechsel' };
  const r = L.optimiere([s, s], 25);
  assert.deepEqual(r[0].reihe.map((x) => x.name), n);
  assert.equal(r[1].umgestellt, 0);
  const t = { a: n.slice(0, 6), b: n.slice(6), groessen, art: 'bloecke' };
  const leer = { a: [], b: [], groessen, art: 'bloecke' };
  assert.deepEqual(L.optimiere([s, leer, t, s], 25), L.optimiere([s, leer, t, s], 25));
  assert.deepEqual(L.optimiere([], 25), []);
  const wenig = L.optimiere([s, t], 5)[1].umgestellt;
  const hoch = L.optimiere([s, t], 95)[1].umgestellt;
  assert.ok(wenig <= hoch);
});

test('Bei gleich vielen A und B beginnt links die grössere Stimme', () => {
  const groessen = new Map([['Anna', 170], ['Ben', 180]]);
  for (const [a, b] of [[['Anna'], ['Ben']], [['Ben'], ['Anna']]]) {
    assert.deepEqual(L.optimiere([{ a, b, groessen, art: 'wechsel' }], 25)[0].reihe.map((x) => x.name), ['Ben', 'Anna']);
  }
});

test('Stück ohne Stimmen', () => {
  const personen = new Map([['P', 180], ['Q', 170], ['S', 190]]);
  const stamm = new Map([['P', 'a'], ['Q', 'b']]);
  const b = (t) => { const r = L.besetzung(stamm, personen, () => true, t, true); return `${r.a}/${r.b}/${r.meldungen.map((m) => m.ok)}`; };
  assert.equal(b(''), 'P,Q//');
  assert.equal(b('S dazu, P raus'), 'Q,S//true,true');
  assert.equal(b('S b'), 'P,Q,S//true');
  assert.equal(b('P tauscht mit Q'), 'P,Q//false');
  assert.equal(b('S tauscht mit Q'), 'P,S//true');
});

test('Ungleiche Stimmen: die fertige Reihe ist so symmetrisch wie möglich', () => {
  const namen = Array.from({ length: 26 }, (_, i) => `P${i}`);
  const groessen = new Map(namen.map((n, i) => [n, 190 - ((i * 7) % 26)]));
  const stueck = (a, b, art, ab) => {
    const r = namen.slice(ab).concat(namen.slice(0, ab));
    return { a: r.slice(0, a), b: r.slice(a, a + b), groessen, art };
  };
  const paare = [[12, 10], [13, 10], [11, 9], [8, 13], [10, 8], [9, 8], [11, 8], [7, 9]];
  for (const art of ['wechsel', 'bloecke']) {
    const stuecke = paare.map(([a, b], i) => stueck(a, b, art, i * 3));
    L.optimiere(stuecke, 25).forEach((e, i) => {
      const [a, b] = paare[i];
      if (art === 'wechsel') {
        const s = e.reihe.map((x) => x.stimme);
        const falsch = s.slice(0, s.length >> 1).filter((v, k) => v !== s[s.length - 1 - k]).length;
        // Sind beide Stimmen ungerade, geht es rechnerisch nicht ganz auf.
        assert.equal(falsch, a % 2 && b % 2 ? 1 : 0, `${a}/${b} ${s.join('')}`);
      } else {
        const schief = (m) => { const p = []; let k = 0;
          for (let j = 0; j < m.bloecke.length; j += 2) {
            const t = m.slots.slice(k, k += m.bloecke[j] + m.bloecke[j + 1]);
            const nA = [...t].filter((c) => c === 'a').length; p.push([nA, t.length - nA]);
          }
          return p.reduce((n, x, j) => n + Math.abs(x[0] - p[p.length - 1 - j][0]) + Math.abs(x[1] - p[p.length - 1 - j][1]), 0); };
        const beste = Math.min(...L.musterBloecke(a, b).muster.map(schief));
        assert.equal(schief({ slots: e.reihe.map((x) => x.stimme).join(''), bloecke: e.bloecke }), beste, `${a}/${b}`);
        if ([[12, 10], [10, 8], [9, 8]].some((x) => x[0] === a && x[1] === b)) assert.equal(beste, 0);
      }
    });
  }
});

test('Aussetzen: eine Person weniger macht die abwechselnde Reihe exakt gespiegelt', () => {
  const gespiegelt = (m) => m === [...m].reverse().join('');
  for (let a = 1; a <= 16; a++) for (let b = 1; b <= 16; b++) {
    const v = L.ueberzaehlig('wechsel', a, b);
    if (a === b) { assert.equal(v, null); continue; }
    const [x, y] = v ? [a - (v === 'a'), b - (v === 'b')] : [a, b];
    if (x === y) continue; // geht dann streng abwechselnd auf
    assert.ok(L.musterWechsel(x, y).every(gespiegelt), `${a}/${b}`);
  }
  assert.equal(L.ueberzaehlig('wechsel', 7, 3), 'a');
  assert.equal(L.ueberzaehlig('bloecke', 8, 9), 'b');
  assert.equal(L.ueberzaehlig('ohne', 7, 0), null);
});
