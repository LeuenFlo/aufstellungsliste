/*
 * Füllt die Aufstellungen in die Showinfo-Vorlage (.docx) ein. Alles andere bleibt, wie es ist.
 *
 * Erwartet wird je Stück in einer Tabelle: eine Titelzeile mit farbigen Zellen (Name, Dauer, Schlegel),
 * beliebige Zeilen (Drums, Trommel …) und eine leere Zeile mit mindestens 8 Kästchen für die Aufstellung.
 */
(function (global) {
  'use strict';
  const BLAU = '1F5FBF'; // Schriftfarbe der Stimme A; Stimme B ist schwarz
  // Zweite Zeile im Kästchen, für die Mitte mit rotem Punkt. Alle Kästchen haben sie, damit die Namen auf gleicher Höhe stehen.
  const zweiteZeile = (punkt) => '<w:p><w:pPr><w:spacing w:before="0" w:after="0" w:line="160" w:lineRule="exact"/><w:jc w:val="center"/></w:pPr>'
    + (punkt ? '<w:r><w:rPr><w:color w:val="D92020"/><w:sz w:val="18"/><w:szCs w:val="18"/><w:lang w:val="de-CH"/></w:rPr><w:t>●</w:t></w:r>' : '') + '</w:p>';
  const FUSS = 'word/footer1.xml';
  const DOKUMENT = 'word/document.xml';
  class VorlageFehler extends Error {}

  // ---------------------------------------------------------------- ZIP

  const CRC = Array.from({ length: 256 }, (_, n) => {
    let c = n;
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    return c >>> 0;
  });
  function crc32(bytes) {
    let c = 0xffffffff;
    for (const b of bytes) c = CRC[(c ^ b) & 255] ^ (c >>> 8);
    return (c ^ 0xffffffff) >>> 0;
  }

  function liesZip(bytes) {
    const v = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
    let ende = bytes.length - 22;
    while (ende >= 0 && v.getUint32(ende, true) !== 0x06054b50) ende--;
    if (ende < 0) throw new VorlageFehler('Das ist keine Word-Datei (.docx).');
    const dateien = [];
    let p = v.getUint32(ende + 16, true);
    for (let i = v.getUint16(ende + 10, true); i > 0; i--) {
      const n = v.getUint16(p + 28, true);
      const start = v.getUint32(p + 42, true);
      const groesse = v.getUint32(p + 20, true);
      const inhalt = start + 30 + v.getUint16(start + 26, true) + v.getUint16(start + 28, true);
      dateien.push({
        name: new TextDecoder().decode(bytes.subarray(p + 46, p + 46 + n)),
        art: v.getUint16(p + 10, true), crc: v.getUint32(p + 16, true), roh: v.getUint32(p + 24, true),
        daten: bytes.subarray(inhalt, inhalt + groesse),
      });
      p += 46 + n + v.getUint16(p + 30, true) + v.getUint16(p + 32, true);
    }
    return dateien.filter((d) => !d.name.endsWith('/'));
  }

  function schreibZip(dateien) {
    const teile = [];
    const verzeichnis = [];
    let pos = 0;
    for (const d of dateien) {
      const name = new TextEncoder().encode(d.name);
      const kopf = (zentral) => {
        const k = new Uint8Array((zentral ? 46 : 30) + name.length);
        const v = new DataView(k.buffer);
        v.setUint32(0, zentral ? 0x02014b50 : 0x04034b50, true);
        let o = 4;
        if (zentral) { v.setUint16(4, 20, true); o = 6; }
        v.setUint16(o, 20, true);
        v.setUint16(o + 2, 0x0800, true);
        v.setUint16(o + 4, d.art, true);
        v.setUint16(o + 8, 0x21, true); // 1.1.1980
        v.setUint32(o + 10, d.crc, true);
        v.setUint32(o + 14, d.daten.length, true);
        v.setUint32(o + 18, d.roh, true);
        v.setUint16(o + 22, name.length, true);
        if (zentral) v.setUint32(42, pos, true);
        k.set(name, zentral ? 46 : 30);
        return k;
      };
      verzeichnis.push(kopf(true));
      const lokal = kopf(false);
      teile.push(lokal, d.daten);
      pos += lokal.length + d.daten.length;
    }
    const laenge = verzeichnis.reduce((s, x) => s + x.length, 0);
    const ende = new Uint8Array(22);
    const v = new DataView(ende.buffer);
    v.setUint32(0, 0x06054b50, true);
    v.setUint16(8, dateien.length, true);
    v.setUint16(10, dateien.length, true);
    v.setUint32(12, laenge, true);
    v.setUint32(16, pos, true);
    const alles = [...teile, ...verzeichnis, ende];
    const aus = new Uint8Array(alles.reduce((s, x) => s + x.length, 0));
    let o = 0;
    for (const t of alles) { aus.set(t, o); o += t.length; }
    return aus;
  }

  async function entpacke(d) {
    if (d.art === 0) return d.daten;
    if (d.art !== 8) throw new VorlageFehler('Diese Word-Datei ist ungewöhnlich gepackt. Bitte in Word neu speichern.');
    const strom = new Blob([d.daten]).stream().pipeThrough(new DecompressionStream('deflate-raw'));
    return new Uint8Array(await new Response(strom).arrayBuffer());
  }

  // ---------------------------------------------------------------- Word-XML

  const xml = (s) => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f]/g, '');
  const textVon = (s) => [...s.matchAll(/<w:t(?: [^>]*)?>([^<]*)<\/w:t>/g)].map((t) => t[1]).join('')
    .replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&apos;/g, "'").replace(/&amp;/g, '&').trim();
  const norm = (s) => s.toLocaleLowerCase('de-CH').replace(/[^\p{L}\p{N}]/gu, '');
  const ohneIds = (s) => s.replace(/ w14:(paraId|textId)="[^"]*"/g, '');

  function liesZeile(roh) {
    const erste = roh.search(/<w:tc[ >]/);
    const letzte = roh.lastIndexOf('</w:tc>') + 7;
    let spalte = 0;
    const zellen = (roh.slice(erste, letzte).match(/<w:tc[ >][\s\S]*?<\/w:tc>/g) || []).map((x) => {
      const breite = Number((/<w:gridSpan w:val="(\d+)"/.exec(x) || [0, 1])[1]);
      const von = spalte;
      spalte += breite;
      const farbe = (/<w:tcPr>[\s\S]*?<w:shd [^>]*w:fill="([^"]+)"[\s\S]*?<\/w:tcPr>/.exec(x) || [])[1];
      return { xml: x, von, bis: spalte, farbig: !!farbe && !/^(auto|ffffff)$/i.test(farbe) };
    });
    const z = { vor: roh.slice(0, erste), nach: roh.slice(letzte), zellen };
    const farbig = zellen.length > 0 && zellen.every((c) => c.farbig);
    z.text = zellen.map((c) => textVon(c.xml)).join(' ').trim();
    z.art = zellen.length >= 8 && !z.text ? 'reihe'
      : farbig && zellen.length > 1 ? 'titel'
        : farbig ? (/^übergang/i.test(z.text) ? 'uebergang' : 'ueberschrift') : 'sonst';
    return z;
  }

  function mitText(zelle, text) {
    const rPr = (/<w:r[ >][\s\S]*?(<w:rPr>[\s\S]*?<\/w:rPr>)/.exec(zelle.xml) || [0, ''])[1];
    const pPr = (/<w:pPr>[\s\S]*?<\/w:pPr>/.exec(zelle.xml) || [''])[0];
    const tcPr = (/<w:tcPr>[\s\S]*?<\/w:tcPr>/.exec(zelle.xml) || [''])[0];
    return { ...zelle, xml: `<w:tc>${tcPr}<w:p>${pPr}${text ? `<w:r>${rPr}<w:t xml:space="preserve">${xml(text)}</w:t></w:r>` : ''}</w:p></w:tc>` };
  }

  /** Grösste Schrift (halbe Punkte), mit der ein Name sicher in ein Kästchen dieser Breite passt. */
  const passendeSchrift = (breite, laenge) => Math.max(10, Math.min(22, Math.floor(((breite / 20 - 2) / (0.8 * laenge)) * 2)));
  /** Eine Schriftgrösse für alle Stücke; nur ausgeschriebene Namen dürfen kleiner werden. */
  const gemeinsameSchrift = (programm, ganz) => Math.min(22, ...programm.flatMap((s) => s.reihe.map((x) => passendeSchrift(ganz / s.reihe.length, Math.min(4, x.name.length)))));

  /** Aufstellung als Tabellenzeile mit gleich breiten Kästchen; Positionen in Twips, die Spalten folgen in baueTabelle(). */
  function baueReihe(zeile, stueck, raster, schrift) {
    const n = stueck.reihe.length;
    if (!n) return zeile;
    const ganz = raster[raster.length - 1];
    const grenzen = Array.from({ length: n + 1 }, (_, i) => {
      const x = Math.round((i * ganz) / n);
      const nah = raster.find((r) => Math.abs(r - x) < 30);
      return nah === undefined ? x : nah;
    });
    const mitPunkt = stueck.reihe.some((x) => x.mitte);
    const zellen = stueck.reihe.map((x, i) => {
      const breite = grenzen[i + 1] - grenzen[i];
      const sz = x.name.length > 4 ? Math.min(schrift, passendeSchrift(breite, x.name.length)) : schrift;
      return {
        vonTwip: grenzen[i], bisTwip: grenzen[i + 1],
        xml: `<w:tc><w:tcPr><w:tcW w:w="${breite}" w:type="dxa"/>`
          + (x.neuesPaar ? '<w:tcBorders><w:left w:val="single" w:sz="24" w:space="0" w:color="000000"/></w:tcBorders>' : '')
          + '<w:noWrap/><w:tcMar><w:left w:w="0" w:type="dxa"/><w:right w:w="0" w:type="dxa"/></w:tcMar><w:vAlign w:val="center"/></w:tcPr>'
          + '<w:p><w:pPr><w:spacing w:before="40" w:after="0"/><w:jc w:val="center"/></w:pPr>'
          + `<w:r><w:rPr><w:b/>${x.blau ? `<w:color w:val="${BLAU}"/>` : ''}<w:sz w:val="${sz}"/><w:szCs w:val="${sz}"/><w:lang w:val="de-CH"/></w:rPr><w:t>${xml(x.name)}</w:t></w:r></w:p>`
          + (mitPunkt ? zweiteZeile(x.mitte) : '') + '</w:tc>',
      };
    });
    return { ...zeile, zellen };
  }

  /** Erste Seite: Teilnehmende spaltenweise eintragen, bei Bedarf mit zusätzlichen Zeilen, und das Total. */
  function mitTeilnehmenden(dok, namen) {
    if (!namen || !namen.length) return dok;
    const zeilen = [...dok.matchAll(/<w:tr[ >][\s\S]*?<\/w:tr>/g)].map((m) => ({ roh: m[0], von: m.index, text: textVon(m[0]) }));
    const titel = zeilen.findIndex((z) => /^Teilnehmende/i.test(z.text));
    const total = zeilen.findIndex((z, i) => i > titel && /^Total/i.test(z.text));
    if (titel < 0 || total <= titel + 1) return dok;
    const muster = liesZeile(zeilen[titel + 1].roh);
    const spalten = muster.zellen.length;
    const hoehe = Math.max(total - titel - 1, Math.min(12, Math.ceil(namen.length / spalten)));
    const je = Math.ceil(namen.length / (hoehe * spalten)); // nur bei sehr vielen Leuten mehrere pro Feld
    // Nur so viele Zeilen füllen wie nötig, damit alle Spalten etwa gleich lang sind.
    const voll = Math.ceil(namen.length / je / spalten);
    const neu = Array.from({ length: hoehe }, (_, y) => ohneIds(muster.vor) + muster.zellen.map((c, x) => {
      const i = (x * voll + y) * je;
      return mitText(muster.zellen[0], y < voll ? namen.slice(i, i + je).join(', ') : '').xml;
    }).join('') + muster.nach).join('');
    const t = liesZeile(zeilen[total].roh);
    const summe = t.vor + t.zellen.map((c, i) => (i === 1 ? mitText(c, String(namen.length)).xml : c.xml)).join('') + t.nach;
    return dok.slice(0, zeilen[titel + 1].von) + neu + summe + dok.slice(zeilen[total].von + zeilen[total].roh.length);
  }

  /** Farblegende hinter den bestehenden Text der Zeile über der Aufstellung setzen. */
  function mitLegende(zeile, stueck) {
    if (!stueck.legende || !stueck.reihe.length) return zeile;
    const zellen = zeile.zellen.slice();
    const c = zellen[zellen.length - 1];
    const lauf = (t, blau) => `<w:r><w:rPr>${blau ? `<w:b/><w:color w:val="${BLAU}"/>` : ''}<w:lang w:val="de-CH"/></w:rPr><w:t xml:space="preserve">${xml(t)}</w:t></w:r>`;
    const p = c.xml.lastIndexOf('</w:p>');
    const [a, b] = stueck.legende;
    zellen[zellen.length - 1] = { ...c, xml: c.xml.slice(0, p) + lauf(textVon(c.xml) ? '     ' : '') + lauf(`Blau: ${a}`, true) + lauf(`   Schwarz: ${b}`) + (stueck.reihe.some((x) => x.mitte) ? `${lauf('   ')}<w:r><w:rPr><w:color w:val="D92020"/><w:lang w:val="de-CH"/></w:rPr><w:t>●</w:t></w:r>${lauf(' Mitte')}` : '') + c.xml.slice(p) };
    return { ...zeile, zellen };
  }

  /** Zeile auf derselben Seite halten wie die nächste. */
  const mitNaechster = (z) => ({ ...z, zellen: z.zellen.map((c) => ({ ...c,
    xml: c.xml.includes('<w:keepNext') ? c.xml : c.xml.replace(/(<w:p(?: [^>]*[^/])?>)(<w:pPr>(?:<w:pStyle [^>]*\/>)?)?/g, (_, p, pPr) => (pPr ? `${p}${pPr}<w:keepNext/>` : `${p}<w:pPr><w:keepNext/></w:pPr>`)) })) });

  function baueTabelle(t, zeilen) {
    const twip = (z) => z.zellen.map((c) => (c.vonTwip === undefined ? { ...c, vonTwip: t.raster[c.von], bisTwip: t.raster[c.bis] } : c));
    const alle = zeilen.map((z) => ({ ...z, zellen: twip(z) }));
    // Mehr Kästchen als Spalten: Raster für die ganze Tabelle verfeinern, damit alles exakt ausgerichtet bleibt.
    const linien = [...new Set([...t.raster, ...alle.flatMap((z) => z.zellen.flatMap((c) => [c.vonTwip, c.bisTwip]))])].sort((x, y) => x - y);
    const index = new Map(linien.map((x, i) => [x, i]));
    const kopf = t.kopf.replace(/<w:tblGrid>[\s\S]*?<\/w:tblGrid>/, `<w:tblGrid>${linien.slice(1).map((x, i) => `<w:gridCol w:w="${x - linien[i]}"/>`).join('')}</w:tblGrid>`)
      .replace(/<w:tblLayout [^>]*\/>/, '').replace(/(<w:tblCellMar>|<w:tblLook |<\/w:tblPr>)/, '<w:tblLayout w:type="fixed"/>$1');
    return kopf + alle.map((z) => z.vor + z.zellen.map((c) => {
      const spannt = index.get(c.bisTwip) - index.get(c.vonTwip);
      const x = c.xml.replace(/<w:gridSpan [^>]*\/>/, '');
      return spannt > 1 ? x.replace(/(<w:tcW [^>]*\/>)/, `$1<w:gridSpan w:val="${spannt}"/>`) : x;
    }).join('') + z.nach).join('') + '</w:tbl>';
  }

  /**
   * @param {string} vorlage    word/document.xml
   * @param {Array} programm    [{name, reihe:[{name, blau, neuesPaar, mitte}], legende:[a,b]|null}] in Spielreihenfolge
   * @param {string[]} bekannt  alle Stücknamen der App; was nur in der Vorlage steht, fällt weg und wird gemeldet
   * @param {string[]} [teilnehmende]  für die erste Seite
   */
  function fuelleDokument(vorlage, programm, bekannt, teilnehmende) {
    const dok = mitTeilnehmenden(vorlage, teilnehmende);
    const stuecke = []; // Textteile und Programmtabellen im Wechsel
    let ende = 0;
    for (const m of dok.matchAll(/<w:tbl>[\s\S]*?<\/w:tbl>/g)) {
      const erste = m[0].search(/<w:tr[ >]/);
      const zeilen = (m[0].match(/<w:tr[ >][\s\S]*?<\/w:tr>/g) || []).map(liesZeile);
      if (!zeilen.some((z) => z.art === 'reihe') || !zeilen.some((z) => z.art === 'titel')) continue;
      if (m[0].indexOf('<w:tbl>', 5) > 0) throw new VorlageFehler('Im Programm der Vorlage steckt eine Tabelle in einer Tabelle, damit kann ich nicht umgehen.');
      const raster = [0];
      for (const g of m[0].slice(0, erste).matchAll(/<w:gridCol w:w="(\d+)"/g)) raster.push(raster[raster.length - 1] + Number(g[1]));
      stuecke.push({ text: dok.slice(ende, m.index) }, { kopf: m[0].slice(0, erste), zeilen, raster });
      ende = m.index + m[0].length;
    }
    const tabellen = stuecke.filter((x) => x.zeilen);
    if (!tabellen.length) throw new VorlageFehler('In dieser Vorlage finde ich kein Programm mit leeren Kästchen für die Aufstellung.');

    // In Blöcke zerlegen: Übergang und Überschrift gehören zum Stück danach.
    const anfang = [];
    const bloecke = [];
    let uebergang = [];
    let ueberschrift = [];
    tabellen.forEach((t) => { t.anzahl = 0; });
    for (const t of tabellen) for (const z of t.zeilen) {
      if (z.art === 'titel') {
        bloecke.push({ name: textVon(z.zellen[0].xml), uebergang, ueberschrift, zeilen: [z], raster: t.raster });
        uebergang = [];
        ueberschrift = [];
        t.anzahl++;
      } else if (z.art === 'uebergang') uebergang.push(z);
      else if (z.art === 'ueberschrift' && bloecke.length) ueberschrift.push(z);
      else if (!bloecke.length) anfang.push(z);
      else bloecke[bloecke.length - 1].zeilen.push(z);
    }
    const schluss = [...uebergang, ...ueberschrift];

    const muster = bloecke.find((b) => b.zeilen.some((z) => z.art === 'reihe'));
    const kopie = (z) => ({ ...z, vor: ohneIds(z.vor), zellen: z.zellen.map((c) => ({ ...c, xml: ohneIds(c.xml) })) });
    const neuerBlock = (name) => {
      const [titel] = muster.zeilen;
      const r = muster.zeilen.findIndex((z) => z.art === 'reihe');
      const zeilen = [{ ...titel, zellen: titel.zellen.map((c, i) => mitText(c, i ? '' : name)) }];
      if (r > 1) zeilen.push({ ...muster.zeilen[r - 1], zellen: muster.zeilen[r - 1].zellen.map((c, i) => mitText(c, i ? '' : 'Trommel')) });
      zeilen.push(muster.zeilen[r]);
      return { name, uebergang: [], ueberschrift: [], zeilen: zeilen.map(kopie), raster: muster.raster };
    };

    const benutzt = new Set();
    const neu = [];
    const plan = programm.map((s) => {
      const b = bloecke.find((x) => norm(x.name) === norm(s.name));
      if (!b) { neu.push(s.name); return { block: neuerBlock(s.name), stueck: s }; }
      if (benutzt.has(b)) return { block: { ...b, uebergang: [], ueberschrift: [], zeilen: b.zeilen.map(kopie) }, stueck: s };
      benutzt.add(b);
      return { block: b, stueck: s };
    });
    const kennt = new Set(bekannt.map(norm));
    const weg = bloecke.filter((b) => !benutzt.has(b) && !kennt.has(norm(b.name))).map((b) => b.name);

    const schrift = gemeinsameSchrift(programm, tabellen[0].raster[tabellen[0].raster.length - 1]);
    const zeilenVon = ({ block, stueck }) => {
      const i = block.zeilen.findIndex((z) => z.art === 'reihe');
      if (i < 0) return block.zeilen;
      return block.zeilen.map((z, j) => (j === i ? baueReihe(z, stueck, block.raster, schrift) : j === i - 1 ? mitLegende(z, stueck) : z));
    };
    // Auf die Tabellen (Seiten) der Vorlage verteilen; ein Übergang bleibt am Ende der vorherigen Seite.
    const jeTabelle = tabellen.map(() => []);
    jeTabelle[0].push(...anfang);
    let t = 0;
    let inTabelle = 0;
    plan.forEach((e, i) => {
      const neueSeite = inTabelle >= tabellen[t].anzahl && t < tabellen.length - 1;
      if (i || e.block === bloecke[0]) jeTabelle[t].push(...(neueSeite ? e.block.uebergang : e.block.uebergang.map(mitNaechster)));
      if (neueSeite) { t++; inTabelle = 0; }
      const zeilen = zeilenVon(e);
      const letzte = zeilen.length - 1;
      jeTabelle[t].push(...e.block.ueberschrift.map(mitNaechster), ...zeilen.map((z, j) => (j < letzte ? mitNaechster(z) : z)));
      inTabelle++;
    });
    jeTabelle[t].push(...schluss);

    let aus = '';
    let k = 0;
    for (let i = 1; i < stuecke.length; i += 2, k++) {
      if (jeTabelle[k].length) aus += stuecke[i - 1].text + baueTabelle(stuecke[i], jeTabelle[k]);
    }
    return { dok: aus + dok.slice(ende), neu, weg };
  }

  /** Kontaktzeilen der Fusszeile, ohne das fett gedruckte «CLIFFHANGERS». */
  async function liesFuss(vorlage) {
    const d = liesZip(vorlage).find((x) => x.name === FUSS);
    if (!d) return '';
    const s = new TextDecoder().decode(await entpacke(d));
    return (s.match(/<w:p[ >][\s\S]*?<\/w:p>/g) || []).map((p) => textVon(p).replace(/^CLIFFHANGERS\s*∙?\s*/, '')).filter((t) => t && !t.includes('{{')).join('\n');
  }

  async function erstelle(vorlage, programm, bekannt, { fuss, teilnehmende } = {}) {
    const dateien = liesZip(vorlage);
    const d = dateien.find((x) => x.name === DOKUMENT);
    if (!d) throw new VorlageFehler('Das ist keine Word-Datei (.docx).');
    const r = fuelleDokument(new TextDecoder().decode(await entpacke(d)), programm, bekannt, teilnehmende);
    const ersetze = (datei, text) => {
      const daten = new TextEncoder().encode(text);
      Object.assign(datei, { daten, art: 0, roh: daten.length, crc: crc32(daten) });
    };
    ersetze(d, r.dok);
    const f = dateien.find((x) => x.name === FUSS);
    if (f) {
      const [eins = '', ...rest] = String(fuss || '').split('\n').map((t) => t.trim()).filter(Boolean);
      ersetze(f, new TextDecoder().decode(await entpacke(f))
        .replace('{{KONTAKT1}}', () => (eins ? ` ∙ ${xml(eins)}` : ''))
        .replace('{{KONTAKT2}}', () => xml(rest.join(' ∙ ') || (eins ? '' : 'www.cliffhangers.ch'))));
    }
    return { bytes: schreibZip(dateien), neu: r.neu, weg: r.weg };
  }

  const Word = { erstelle, liesFuss, fuelleDokument, liesZip, schreibZip, entpacke, crc32, VorlageFehler };
  if (typeof module !== 'undefined' && module.exports) module.exports = Word;
  else global.Word = Word;
})(typeof globalThis !== 'undefined' ? globalThis : this);
