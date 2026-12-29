'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const W = require('../js/word.js');

const zelle = (t, span, fill) => `<w:tc><w:tcPr><w:tcW w:w="${span * 100}" w:type="dxa"/>${span > 1 ? `<w:gridSpan w:val="${span}"/>` : ''}${fill ? `<w:shd w:val="clear" w:color="auto" w:fill="${fill}"/>` : ''}</w:tcPr><w:p>${t ? `<w:r><w:t>${t}</w:t></w:r>` : ''}</w:p></w:tc>`;
const zeile = (...z) => `<w:tr>${z.join('')}</w:tr>`;
const stueck = (n) => zeile(zelle(n, 4, 'C6D9F1'), zelle('3', 6, 'C6D9F1')) + zeile(zelle('Trommel', 4), zelle('Text', 6)) + zeile(...Array(10).fill(zelle('', 1)));
const ueber = (t) => zeile(zelle(t, 10, 'D9D9D9'));
const tab = (...z) => `<w:tbl><w:tblPr><w:tblW w:w="1000" w:type="dxa"/><w:tblLook w:val="0"/></w:tblPr><w:tblGrid>${'<w:gridCol w:w="100"/>'.repeat(10)}</w:tblGrid>${z.join('')}</w:tbl>`;
const DOK = `<w:body><w:p>Kopf</w:p>${tab(ueber('Programm'), stueck('Eins'), ueber('Übergang: Solo zwei'), stueck('Zwei'), ueber('Übergang: Solo drei'))}<w:p>SEITE</w:p>${tab(stueck('Drei'), ueber('Zugabe'), stueck('Vier'))}<w:p>Ende</w:p></w:body>`;
const leute = (n) => Array.from({ length: n }, (_, i) => ({ name: `P${i}`, blau: i % 2 === 0 }));
const s = (name, n = 4) => ({ name, reihe: leute(n), legende: ['x', 'y'] });
const folge = (d) => [...d.matchAll(/<w:t(?: [^>]*)?>([^<]*)/g)].map((x) => x[1]).filter((x) => /^(Programm|Eins|Zwei|Drei|Vier|Neu|Übergang.*|Zugabe)$/.test(x)).join('|');

test('Word: gleiche Reihenfolge lässt die Vorlage stehen, Stimme A blau', () => {
  const { dok, neu, weg } = W.fuelleDokument(DOK, [s('eins'), s('Zwei'), s('Drei')], ['Eins', 'Zwei', 'Drei']);
  assert.equal(folge(dok), 'Programm|Eins|Übergang: Solo zwei|Zwei|Übergang: Solo drei|Drei');
  assert.deepEqual([neu, weg], [[], ['Vier']]);
  assert.ok(dok.startsWith('<w:body><w:p>Kopf</w:p>') && dok.endsWith('<w:p>Ende</w:p></w:body>') && dok.includes('SEITE'));
  assert.equal((dok.match(/<w:noWrap\/>/g) || []).length, 12); // 3 Stücke zu 4 Leuten
  const farbe = (n) => new RegExp(`<w:rPr><w:b/>(<w:color w:val="1F5FBF"/>)?<w:sz w:val="(\\d+)"/>(?:(?!<w:t>).)*<w:t>${n}<`).exec(dok);
  assert.ok(farbe('P0')[1] && !farbe('P1')[1]);
  assert.doesNotMatch(dok, /w:fill="1F5FBF"/);
});
test('Word: umstellen, weglassen, wiederholen, ergänzen', () => {
  const alle = ['Eins', 'Zwei', 'Drei', 'Vier', 'Neu'];
  assert.equal(folge(W.fuelleDokument(DOK, [s('Zwei'), s('Neu'), s('Eins'), s('Zwei')], alle).dok), 'Programm|Zwei|Neu|Eins|Zwei');
  const kurz = W.fuelleDokument(DOK, [s('Eins')], alle).dok;
  assert.ok(!kurz.includes('SEITE'), 'keine leere Seite');
  assert.throws(() => W.fuelleDokument('<w:body/>', [], []), W.VorlageFehler);
});
test('Word: mehr Leute als Kästchen, Raster bleibt stimmig', () => {
  const { dok } = W.fuelleDokument(DOK, [s('Eins', 13), s('Zwei', 10), s('Drei', 0)], ['Eins', 'Zwei', 'Drei', 'Vier']);
  for (const t of dok.match(/<w:tbl>[\s\S]*?<\/w:tbl>/g)) {
    const g = [...t.matchAll(/<w:gridCol w:w="(\d+)"/g)].map((x) => Number(x[1]));
    assert.equal(g.reduce((a, b) => a + b), 1000);
    for (const z of t.match(/<w:tr>[\s\S]*?<\/w:tr>/g)) {
      const n = z.match(/<w:tc>[\s\S]*?<\/w:tc>/g).reduce((a, c) => a + Number((/gridSpan w:val="(\d+)"/.exec(c) || [0, 1])[1]), 0);
      assert.equal(n, g.length);
    }
  }
  for (let i = 0; i < 13; i++) assert.ok(dok.includes(`>P${i}<`));
});
test('Word: ZIP hin und zurück, Sonderzeichen', async () => {
  const roh = new TextEncoder().encode(DOK);
  const zip = W.schreibZip([{ name: 'word/document.xml', art: 0, crc: W.crc32(roh), roh: roh.length, daten: roh }]);
  const { bytes } = await W.erstelle(zip, [{ name: 'Eins', reihe: [{ name: 'A<&', blau: true }], legende: null }], ['Eins']);
  assert.ok(new TextDecoder().decode(W.liesZip(bytes)[0].daten).includes('A&lt;&amp;'));
  await assert.rejects(W.erstelle(new Uint8Array(50), [], []), W.VorlageFehler);
});
test('Word: roter Punkt genau unter den Leuten in der Mitte', () => {
  const { istMitte } = require('../js/logik.js');
  for (const [n, soll] of [[7, ['P3']], [8, ['P3', 'P4']], [1, ['P0']], [13, ['P6']]]) {
    const reihe = leute(n).map((x, i) => ({ ...x, mitte: istMitte(i, n) }));
    const { dok } = W.fuelleDokument(DOK, [{ name: 'Eins', reihe, legende: null }], ['Eins']);
    const mit = dok.match(/<w:tc>[\s\S]*?<\/w:tc>/g).filter((c) => c.includes('●')).map((c) => />(P\d+)</.exec(c)[1]);
    assert.deepEqual(mit, soll);
  }
});
test('Word: eingebaute Vorlage ohne Kontaktangaben, Fusszeile kommt aus den Daten', async () => {
  const fs = require('node:fs');
  const js = fs.readFileSync(require('node:path').join(__dirname, '../vorlage.js'), 'utf8');
  const v = new Uint8Array(Buffer.from(/'([A-Za-z0-9+/=]+)'/.exec(js)[1], 'base64'));
  const teil = async (b, n) => new TextDecoder().decode(await W.entpacke(W.liesZip(b).find((x) => x.name === n)));
  for (const d of W.liesZip(v).filter((x) => /\.(xml|rels)$/.test(x.name))) assert.doesNotMatch(await teil(v, d.name), /[\w.]+@[\w-]+\.\w|file:\/\/\//, d.name);
  const text = async (f) => (await teil((await W.erstelle(v, [s('Daschi')], ['Daschi'], { fuss: f })).bytes, 'word/footer1.xml')).replace(/<[^>]*>/g, '');
  assert.match(await text('Max & Co ∙ Ort\n000 ∙ x'), /CLIFFHANGERS ∙ Max &amp; Co ∙ Ort000 ∙ x$/);
  assert.match(await text(undefined), /CLIFFHANGERSwww\.cliffhangers\.ch$/);
});
test('Word: gleiche Schriftgrösse in allen Stücken', () => {
  const { dok } = W.fuelleDokument(DOK, [s('Eins', 3), s('Zwei', 9), s('Drei', 7)], ['Eins', 'Zwei', 'Drei']);
  assert.equal(new Set([...dok.matchAll(/<w:sz w:val="(\d+)"\/><w:szCs[^>]*><w:lang[^>]*><\/w:rPr><w:t>P/g)].map((x) => x[1])).size, 1);
});
test('Word: Teilnehmende auf der ersten Seite, spaltenweise, mit Total', () => {
  const kopf = `<w:tbl>${zeile(zelle('Teilnehmende', 4))}${zeile(...Array(4).fill(zelle('', 1))).repeat(4)}${zeile(zelle('Total', 1), zelle('', 3))}${zeile(zelle('Danach', 4))}</w:tbl>`;
  for (const n of [1, 10, 16, 34, 48, 70]) {
    const namen = Array.from({ length: n }, (_, i) => `T${i}`);
    const { dok } = W.fuelleDokument(kopf + DOK, [s('Eins')], ['Eins'], namen);
    const zeilen = dok.slice(0, dok.indexOf('</w:tbl>')).match(/<w:tr>[\s\S]*?<\/w:tr>/g).map((z) => z.match(/<w:tc>[\s\S]*?<\/w:tc>/g).map((c) => c.replace(/<[^>]*>/g, '')));
    const mitte = zeilen.slice(1, -2);
    assert.ok(mitte.length >= 4 && mitte.length <= 12);
    assert.deepEqual([0, 1, 2, 3].flatMap((x) => mitte.map((z) => z[x])).filter(Boolean).join(', ').split(', '), namen);
    assert.deepEqual(zeilen.slice(-2), [['Total', String(n)], ['Danach']]);
  }
});
