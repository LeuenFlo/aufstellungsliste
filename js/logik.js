/*
 * Aufstellungslogik – ohne Oberfläche und ohne Speicher, damit sie testbar bleibt.
 *
 *  1. leseAenderungen()  versteht, was bei einem Stück hingeschrieben wurde
 *  2. besetzung()        macht aus Stammbesetzung + Anwesenheit + Änderungen die Stimmen
 *  3. optimiere()        stellt alle Stücke gemeinsam auf (wenig umstellen, dann Grösse)
 */
(function (global) {
  'use strict';

  // ---------------------------------------------------------------- Änderungen lesen

  const RAUS = new Set(['raus', 'weg', 'nicht', 'fehlt', 'fehlen', 'pausiert', 'pause', 'aus', 'draussen',
    'ohne', 'krank', 'abwesend', 'kein', 'keine']);
  const WECHSEL = new Set(['wechselt', 'wechseln', 'wechsel', 'tauscht', 'tauschen', 'tausch']);
  const ERSATZ = new Set(['statt', 'anstatt', 'anstelle', 'ersetzt', 'für']);
  const DABEI = new Set(['dabei', 'dazu', 'neu', 'neue', 'neuer', 'mit', 'kommt', 'spielt']);
  const FUELL = new Set(['auf', 'zu', 'zur', 'in', 'von', 'stimme', 'trommelstimme', 'ist', 'geht', 'heute', 'die',
    'der', 'das', 'jetzt', 'noch', 'cm', 'm', 'steht', 'wieder', 'als', 'im', 'hier', 'mehr', 'fällt', 'macht',
    'setzt', 'person', 'gross', 'grösse', 'und']);

  const klein = (s) => s.toLocaleLowerCase('de-CH');

  function stimmeAusWort(wort) {
    const t = /^(?:stimme-?)?([ab])(?:-?stimme)?$/i.exec(wort);
    return t ? t[1].toLowerCase() : null;
  }

  function groesseAusWort(wort) {
    let t = /^(\d{3})(?:cm)?$/i.exec(wort);
    let cm = t ? Number(t[1]) : null;
    t = /^([12])\.(\d{2})m?$/i.exec(wort);
    if (t) cm = Number(t[1]) * 100 + Number(t[2]);
    return cm !== null && cm >= 80 && cm <= 230 ? cm : null;
  }

  function findeName(woerter, start, bekannte, exakt) {
    let bester = null;
    for (const name of bekannte) {
      const teile = name.split(/\s+/);
      if (start + teile.length > woerter.length) continue;
      const passt = teile.every((teil, i) => exakt
        ? teil === woerter[start + i]
        : klein(teil) === klein(woerter[start + i]));
      if (passt && (!bester || teile.length > bester.laenge)) bester = { name, laenge: teile.length };
    }
    return bester;
  }

  function istStichwort(wort) {
    const w = klein(wort);
    return RAUS.has(w) || WECHSEL.has(w) || ERSATZ.has(w) || DABEI.has(w) || FUELL.has(w)
      || stimmeAusWort(wort) !== null || groesseAusWort(wort) !== null;
  }

  /**
   * Beispiele: "SBe b" · "MZw raus" · "SBe und MZw tauschen" · "XYz a 175" · "XYz statt SBe"
   * @returns {{aktionen: Array, fehler: string[]}}
   */
  function leseAenderungen(text, bekannte) {
    const aktionen = [];
    const fehler = [];
    const sauber = String(text || '')
      .replace(/<-+>|<=+>|↔|⇄/g, ' tauscht mit ')
      .replace(/-+>|=+>|→|[:=()]/g, ' ')
      .replace(/(\S{2})[.!](?=\s|$)/g, '$1,');
    const teile = sauber.split(/[,;\n]|\s(?:und|&)\s/i).map((t) => t.trim()).filter(Boolean);

    let wartend = []; // Namen ohne eigene Angabe: "SBe, MZw raus" gilt für beide
    const melde = (aktion) => {
      if (['a', 'b', 'raus', 'wechsel', 'dabei'].includes(aktion.art)) {
        for (const w of wartend) aktionen.push({ name: w.name, neu: w.neu, h: w.h, art: aktion.art });
      } else {
        for (const w of wartend) fehler.push(`Was ist mit ${w.name}?`);
      }
      wartend = [];
      aktionen.push(aktion);
    };

    for (const teil of teile) {
      const woerter = teil.split(/\s+/).flatMap((w) => {
        const t = /^([-+])(.+)$/.exec(w);
        if (!t) return [w];
        return t[1] === '-' ? ['ohne', t[2]] : [t[2]];
      });

      let s = null;
      const neuesSegment = () => {
        s = { namen: [], neu: [], stimme: null, raus: false, wechsel: false, ersatz: false, dabei: false, h: null, neuZu: false };
      };
      const abschliessen = () => {
        const namen = s.namen.slice();
        if (s.neu.length) {
          const n = { name: s.neu.join(' '), neu: true };
          if (s.neuVorne) namen.unshift(n); else namen.push(n);
        }
        if (!namen.length) { fehler.push(`Bei «${teil}» fehlt der Name.`); return; }
        const [p, q] = namen;
        const basis = { name: p.name, neu: !!p.neu, h: s.h };
        if (q) {
          if (s.ersatz) melde({ ...basis, art: 'ersatz', mit: q.name, mitNeu: !!q.neu });
          else if (s.wechsel) melde({ ...basis, art: 'tausch', mit: q.name, mitNeu: !!q.neu });
          else fehler.push(`«${teil}» ist unklar – bitte Personen mit Komma trennen.`);
          return;
        }
        if (s.raus && s.stimme) { fehler.push(`«${teil}» ist unklar – raus oder Stimme ${s.stimme.toUpperCase()}?`); return; }
        if (s.raus) melde({ ...basis, art: 'raus' });
        else if (s.stimme) melde({ ...basis, art: s.stimme });
        else if (s.wechsel) melde({ ...basis, art: 'wechsel' });
        else if (s.dabei) melde({ ...basis, art: 'dabei' });
        else wartend.push(basis);
      };

      neuesSegment();
      for (let i = 0; i < woerter.length; i++) {
        const wort = woerter[i];
        const w = klein(wort);
        let treffer = findeName(woerter, i, bekannte, true);
        if (!treffer && !istStichwort(wort)) treffer = findeName(woerter, i, bekannte, false);
        if (treffer) {
          const fertig = s.namen.length + (s.neu.length ? 1 : 0) >= 1 && (s.stimme || s.raus) && !s.ersatz;
          if (fertig) { abschliessen(); neuesSegment(); } // "SBe b MZw a" ohne Komma
          s.namen.push({ name: treffer.name });
          i += treffer.laenge - 1;
          continue;
        }
        const stimme = stimmeAusWort(wort);
        const h = groesseAusWort(wort);
        if (stimme) s.stimme = stimme; // bei "von a auf b" gilt das letzte
        else if (h !== null) s.h = h;
        else if (ERSATZ.has(w)) s.ersatz = true;
        else if (RAUS.has(w)) s.raus = true;
        else if (WECHSEL.has(w)) s.wechsel = true;
        else if (DABEI.has(w)) s.dabei = true;
        else if (FUELL.has(w)) { /* überlesen */ }
        else {
          if (s.neu.length && s.neuZu !== i - 1) { fehler.push(`«${wort}» verstehe ich nicht.`); continue; }
          if (!s.neu.length) s.neuVorne = s.namen.length === 0;
          s.neu.push(wort.replace(/\//g, ''));
          s.neuZu = i;
        }
      }
      abschliessen();
    }
    for (const w of wartend) fehler.push(`Was ist mit ${w.name}? (a, b oder raus)`);
    return { aktionen, fehler };
  }

  // ---------------------------------------------------------------- Besetzung

  /**
   * @param {Map<string,string>} stamm      Name → 'a' | 'b'
   * @param {Map<string,number|null>} personen Name → Grösse in cm (null = unbekannt)
   * @param {(name:string)=>boolean} istDa
   * @param {string} text                   Änderungen für dieses Stück
   * @param {boolean} [ohneStimmen]         Stück ohne Stimmen: alle gleich
   */
  function besetzung(stammRoh, personen, istDa, text, ohneStimmen) {
    // Ohne Stimmen gilt intern für alle «a».
    const stamm = ohneStimmen ? new Map([...stammRoh.keys()].map((n) => [n, 'a'])) : stammRoh;
    const stimmen = new Map();
    const unbekannt = [];
    for (const [name, v] of stamm) {
      if (!personen.has(name)) unbekannt.push(name);
      else if (istDa(name)) stimmen.set(name, v);
    }
    const groessen = new Map(personen);
    const meldungen = [];
    const betroffen = new Set();
    const ok = (t) => meldungen.push({ ok: true, text: t });
    const nein = (t) => meldungen.push({ ok: false, text: t });
    const { aktionen, fehler } = leseAenderungen(text, [...new Set([...personen.keys(), ...stamm.keys()])]);
    const gross = (v) => (ohneStimmen ? 'mit' : v.toUpperCase());

    for (const x of aktionen) {
      const { name } = x;
      if (ohneStimmen && x.art === 'b') x.art = 'a';
      const alt = stimmen.get(name);
      const gast = x.neu && !personen.has(name) ? ' (neu, nicht in der Personenliste)' : '';
      const setze = (n, v) => {
        stimmen.set(n, v);
        betroffen.add(n);
        if (!groessen.has(n)) groessen.set(n, null);
      };
      const entferne = (n) => { stimmen.delete(n); betroffen.add(n); };

      if (x.art === 'a' || x.art === 'b') {
        setze(name, x.art);
        ok(alt === x.art ? `${name} spielt schon ${gross(x.art)}` : `${name} ${alt ? 'wechselt auf' : 'spielt'} ${gross(x.art)}${gast}`);
      } else if (x.art === 'raus') {
        if (x.neu) { nein(`${name} kenne ich nicht.`); continue; }
        entferne(name);
        ok(alt ? `${name} setzt aus` : `${name} spielt hier ohnehin nicht`);
      } else if (x.art === 'dabei') {
        const v = alt || stamm.get(name) || (ohneStimmen && 'a');
        if (!v) { nein(`Welche Stimme spielt ${name}? (a oder b)`); continue; }
        setze(name, v);
        ok(`${name} spielt ${gross(v)}`);
      } else if (ohneStimmen && (x.art === 'wechsel' || (x.art === 'tausch' && alt && stimmen.get(x.mit)))) {
        nein('In diesem Stück gibt es keine Stimmen zu wechseln.');
      } else if (x.art === 'wechsel') {
        if (!alt) { nein(`${name} spielt hier nicht – welche Stimme?`); continue; }
        setze(name, alt === 'a' ? 'b' : 'a');
        ok(`${name} wechselt auf ${gross(stimmen.get(name))}`);
      } else if (x.art === 'tausch') {
        const andere = stimmen.get(x.mit);
        if (alt === andere) {
          nein(alt ? `${name} und ${x.mit} spielen beide ${gross(alt)} – nichts zu tauschen.` : `${name} und ${x.mit} spielen hier beide nicht.`);
          continue;
        }
        if (andere) setze(name, andere); else entferne(name);
        if (alt) setze(x.mit, alt); else entferne(x.mit);
        ok(`${name} und ${x.mit} tauschen`);
      } else if (x.art === 'ersatz') {
        const v = stimmen.get(x.mit) || stamm.get(x.mit);
        if (!v) { nein(`${x.mit} spielt hier nicht und kann nicht ersetzt werden.`); continue; }
        entferne(x.mit);
        setze(name, v);
        ok(`${name} spielt ${gross(v)} statt ${x.mit}${gast}`);
      }
      if (x.h && stimmen.has(name)) groessen.set(name, x.h);
    }
    fehler.forEach(nein);

    const a = [];
    const b = [];
    for (const [name, v] of stimmen) (v === 'a' ? a : b).push(name);
    a.sort();
    b.sort();
    return { a, b, groessen, meldungen, unbekannt, betroffen };
  }

  // ---------------------------------------------------------------- Muster

  function kombinationen(n, k, limit) {
    const ergebnis = [];
    const lauf = (start, wahl) => {
      if (ergebnis.length >= limit) return;
      if (wahl.length === k) { ergebnis.push(wahl.slice()); return; }
      for (let i = start; i <= n - (k - wahl.length); i++) {
        wahl.push(i);
        lauf(i + 1, wahl);
        wahl.pop();
      }
    };
    lauf(0, []);
    return ergebnis;
  }

  /** Abwechselnd; geht es nicht auf, werden die Überzähligen symmetrisch verteilt. */
  function musterWechsel(nA, nB) {
    if (nA === nB) return ['ab'.repeat(nA), 'ba'.repeat(nA)];
    const [M, m, gross, wenig] = nA > nB ? [nA, nB, 'a', 'b'] : [nB, nA, 'b', 'a'];
    const luecken = m + 1;
    const basis = Math.floor(M / luecken);
    const rest = M % luecken;
    const paare = Math.floor(rest / 2);
    const mitte = rest % 2 === 1;
    // Freie Lücken links der Mitte; die Mitte selbst ist für die einzelne überzählige Person reserviert.
    const halb = luecken % 2 === 1 ? (luecken - 1) / 2 : (mitte ? luecken / 2 - 1 : luecken / 2);
    const mitteIdx = luecken % 2 === 1 ? (luecken - 1) / 2 : luecken / 2 - 1;

    const gleichmaessig = Array.from({ length: paare }, (_, i) => Math.floor(((i + 0.5) * halb) / paare));
    const muster = new Set();
    for (const wahl of [gleichmaessig, ...kombinationen(halb, paare, 120)]) {
      const zahl = new Array(luecken).fill(basis);
      for (const i of wahl) { zahl[i]++; zahl[luecken - 1 - i]++; }
      if (mitte) zahl[mitteIdx]++;
      const s = zahl.map((z) => gross.repeat(z)).join(wenig);
      muster.add(s);
      muster.add([...s].reverse().join(''));
    }
    return [...muster];
  }

  /**
   * Aus welcher Stimme jemand aussetzen müsste, damit die Reihe aufgeht; null, wenn sie aufgeht.
   * Abwechselnd: Nur mit zwei ungeraden, ungleichen Stimmen gibt es keine Spiegelachse.
   */
  function ueberzaehlig(art, nA, nB) {
    if (nA === nB || !nA || !nB || art === 'ohne') return null;
    if (art !== 'bloecke' && !(nA % 2 && nB % 2)) return null;
    return nA > nB ? 'a' : 'b';
  }

  /** Platz i (ab 0) von n: genau in der Mitte, bei gerader Anzahl die beiden daneben. */
  const istMitte = (i, n) => Math.abs(i - (n - 1) / 2) < 1;

  /** Knightfire: Paare gleich grosser Blöcke zu 2, 3 oder 4 Personen. */
  function musterBloecke(nA, nB) {
    const d = nA - nB;
    const min = Math.min(nA, nB);
    const max = Math.max(nA, nB);
    const machbar = (x, y) => (x === 0 && y === 0) || (Math.min(x, y) >= 2 && Math.max(x, y) <= 4 * Math.floor(Math.min(x, y) / 2));
    let listen = [];
    let problem = null;

    if (machbar(nA, nB)) {
      for (let erlaubt = Math.ceil(Math.abs(d) / 2); !listen.length && erlaubt <= max; erlaubt++) {
        const lauf = (x, y, ungleich, liste) => {
          if (listen.length >= 3000) return;
          if (x === 0 && y === 0) { listen.push(liste.slice()); return; }
          for (let p = 2; p <= 4; p++) {
            for (let q = 2; q <= 4; q++) {
              if (p !== q && (Math.sign(p - q) !== Math.sign(d) || ungleich >= erlaubt)) continue;
              if (p > x || q > y || !machbar(x - p, y - q)) continue;
              liste.push([p, q]);
              lauf(x - p, y - q, ungleich + (p !== q ? 1 : 0), liste);
              liste.pop();
            }
          }
        };
        lauf(nA, nB, 0, []);
      }
    }
    if (!listen.length && max > 0) {
      const p = Math.max(1, Math.floor(min / 2));
      const teile = (n) => Array.from({ length: p }, (_, i) => Math.floor(((i + 1) * n) / p) - Math.floor((i * n) / p));
      const tA = teile(nA);
      const tB = teile(nB);
      listen = [tA.map((x, i) => [x, tB[i]])];
      problem = 'Mit dieser Besetzung sind keine Blöcke zu 2–4 Personen möglich.';
    }
    if (d !== 0) {
      const mehr = d > 0 ? 'A' : 'B';
      const weniger = d > 0 ? 'B' : 'A';
      const n = Math.abs(d);
      const rat = n % 2 === 0
        ? `Damit es aufgeht: ${n / 2} ${n === 2 ? 'Person' : 'Personen'} von ${mehr} auf ${weniger} wechseln.`
        : `Damit es aufgeht: ${n === 1 ? '1 Person' : `${n} Personen`} aus ${mehr} aussetzen lassen oder ${weniger} ergänzen.`;
      problem = `${problem ? problem + ' ' : ''}Stimme ${mehr} hat ${n} mehr als ${weniger}, darum sind nicht alle Blockpaare gleich gross. ${rat}`;
    }
    const schief = (l) => l.reduce((s, x, i) => {
      const y = l[l.length - 1 - i];
      return s + Math.abs(x[0] - y[0]) + Math.abs(x[1] - y[1]);
    }, 0);
    const bewertet = listen.map((l) => [schief(l), l]).sort((x, y) => x[0] - y[0]);
    // Geht es mit den Stimmen nicht auf, kommen nur die symmetrischsten Blockfolgen in Frage.
    listen = bewertet.filter((x) => d === 0 || x[0] === bewertet[0][0]).slice(0, 150).map((x) => x[1]);

    const muster = [];
    for (const l of listen) {
      muster.push({ slots: l.map(([p, q]) => 'a'.repeat(p) + 'b'.repeat(q)).join(''), bloecke: l.flat().filter(Boolean) });
      muster.push({ slots: l.map(([p, q]) => 'b'.repeat(q) + 'a'.repeat(p)).join(''), bloecke: l.flatMap(([p, q]) => [q, p]).filter(Boolean) });
    }
    return { muster, problem };
  }

  // ---------------------------------------------------------------- Zuordnung (ungarische Methode)

  /** kosten[i][j]: Person i auf Platz j → Platz je Person mit minimaler Summe */
  function zuordnung(kosten) {
    const n = kosten.length;
    const u = new Float64Array(n + 1);
    const v = new Float64Array(n + 1);
    const p = new Int32Array(n + 1);
    const weg = new Int32Array(n + 1);
    for (let i = 1; i <= n; i++) {
      p[0] = i;
      let j0 = 0;
      const minv = new Float64Array(n + 1).fill(Infinity);
      const benutzt = new Uint8Array(n + 1);
      do {
        benutzt[j0] = 1;
        const i0 = p[j0];
        let delta = Infinity;
        let j1 = 0;
        for (let j = 1; j <= n; j++) {
          if (benutzt[j]) continue;
          const c = kosten[i0 - 1][j - 1] - u[i0] - v[j];
          if (c < minv[j]) { minv[j] = c; weg[j] = j0; }
          if (minv[j] < delta) { delta = minv[j]; j1 = j; }
        }
        for (let j = 0; j <= n; j++) {
          if (benutzt[j]) { u[p[j]] += delta; v[j] -= delta; } else minv[j] -= delta;
        }
        j0 = j1;
      } while (p[j0] !== 0);
      do { const j1 = weg[j0]; p[j0] = p[j1]; j0 = j1; } while (j0);
    }
    const platz = new Array(n);
    for (let j = 1; j <= n; j++) platz[p[j] - 1] = j - 1;
    return platz;
  }

  // ---------------------------------------------------------------- Optimierung über das ganze Konzert

  // Bis zu einem Platz ist Aufrücken, kein Umstellen; darüber zählt zusätzlich ein fester Zuschlag.
  const TOLERANZ = 1;
  const ZUSCHLAG = 2;
  const wegKosten = (d) => (d > TOLERANZ + 1e-9 ? d + ZUSCHLAG : d);

  /**
   * @param {Array<{a:string[], b:string[], groessen:Map, art:'wechsel'|'bloecke'}>} stuecke
   * @param {number} anteilGroesse 0 = nur wenig umstellen … 100 = nur nach Grösse
   * @returns {Array<{reihe:Array<{name,stimme,weg}>, bloecke:number[]|null, problem:string|null, umgestellt:number, gemeinsam:number}>}
   */
  function optimiere(stuecke, anteilGroesse) {
    const g = Math.min(99, Math.max(1, Number.isFinite(anteilGroesse) ? anteilGroesse : 25)) / 100;
    let wH = g;
    let wW = 1 - g;

    const st = stuecke.map((s, index) => {
      const n = s.a.length + s.b.length;
      let muster;
      let problem = null;
      if (s.art === 'bloecke') ({ muster, problem } = musterBloecke(s.a.length, s.b.length));
      else muster = musterWechsel(s.a.length, s.b.length).map((slots) => ({ slots, bloecke: null }));

      const bekannt = [...s.a, ...s.b].map((x) => s.groessen.get(x)).filter((x) => x);
      const mittel = bekannt.length ? bekannt.reduce((x, y) => x + y, 0) / bekannt.length : 170;
      const spanne = bekannt.length ? Math.max(...bekannt) - Math.min(...bekannt) : 0;
      const cmProPlatz = Math.max(spanne / Math.max(1, n - 1), 0.5);
      const h = (x) => s.groessen.get(x) || mittel;
      const sortiert = (namen) => namen.slice().sort((x, y) => h(y) - h(x) || (x < y ? -1 : 1));
      const a = sortiert(s.a);
      const b = sortiert(s.b);
      // Kosten Person × k-ter Platz ihrer Stimme: Abweichung vom Grössenprofil, in Plätzen.
      // Der quadratische Teil verhindert, dass jemand ganz Grosses zwischen den Kleinsten landet.
      const strafe = (d) => d + (d * d) / 4;
      // Hauptsächlich zählt die Reihenfolge innerhalb der Stimme, ein kleiner Teil die ganze Reihe:
      // Sonst wäre egal, ob links die grössere oder die kleinere Stimme beginnt.
      const alle = sortiert([...a, ...b]);
      const kosten = (x, ziel) => (s.groessen.get(x) ? strafe(Math.abs(h(x) - h(ziel)) / cmProPlatz) : 0);
      const fertig = muster.map((m) => {
        const plaetze = { a: [], b: [] };
        const hoehe = {};
        [...m.slots].forEach((c, i) => plaetze[c].push(i - (n - 1) / 2));
        for (const [v, namen] of [['a', a], ['b', b]]) {
          hoehe[v] = namen.map((x) => namen.map((y, k) =>
            0.8 * kosten(x, y) + 0.2 * kosten(x, alle[Math.round(plaetze[v][k] + (n - 1) / 2)])));
        }
        return { ...m, plaetze, hoehe };
      });
      return { index, n, muster: fertig, problem, namen: { a, b } };
    });
    const aktiv = st.filter((s) => s.n > 0);

    const loese = (s, nachbarn) => {
      let best = null;
      for (const m of s.muster) {
        let kosten = 0;
        const pos = new Map();
        for (const v of ['a', 'b']) {
          const namen = s.namen[v];
          if (!namen.length) continue;
          const plaetze = m.plaetze[v];
          const matrix = namen.map((name, i) => plaetze.map((x, k) => {
            let c = wH * m.hoehe[v][i][k];
            for (const nb of nachbarn) {
              const y = nb.get(name);
              if (y !== undefined) c += wW * wegKosten(Math.abs(x - y));
            }
            return c;
          }));
          zuordnung(matrix).forEach((k, i) => { kosten += matrix[i][k]; pos.set(namen[i], plaetze[k]); });
        }
        if (!best || kosten < best.kosten - 1e-9) best = { kosten, pos, muster: m };
      }
      return best;
    };

    const eigen = (s, l) => {
      let c = 0;
      for (const v of ['a', 'b']) {
        s.namen[v].forEach((name, i) => { c += l.muster.hoehe[v][i][l.muster.plaetze[v].indexOf(l.pos.get(name))]; });
      }
      return c * wH;
    };
    const uebergang = (p, q) => {
      let c = 0;
      for (const [name, x] of q) if (p.has(name)) c += wegKosten(Math.abs(x - p.get(name)));
      return c * wW;
    };
    const gesamt = (ls) => ls.reduce((sum, l, i) => sum + eigen(aktiv[i], l) + (i ? uebergang(ls[i - 1].pos, l.pos) : 0), 0);

    const verbessere = (start) => {
      const ls = start.slice();
      let wert = gesamt(ls);
      for (let runde = 0; runde < 30; runde++) {
        const reihenfolge = aktiv.map((_, i) => (runde % 2 ? aktiv.length - 1 - i : i));
        for (const i of reihenfolge) {
          const nb = [ls[i - 1], ls[i + 1]].filter(Boolean).map((l) => l.pos);
          ls[i] = loese(aktiv[i], nb);
        }
        const neu = gesamt(ls);
        if (neu >= wert - 1e-9) break;
        wert = neu;
      }
      return { ls, wert };
    };

    // Mehrere feste Startpunkte: gleiche Eingabe ergibt auf jedem Gerät dieselbe Aufstellung.
    const starts = [aktiv.map((s) => loese(s, []))];
    for (let anker = 0; anker < aktiv.length; anker++) {
      const ls = new Array(aktiv.length);
      ls[anker] = starts[0][anker];
      for (let i = anker + 1; i < aktiv.length; i++) ls[i] = loese(aktiv[i], [ls[i - 1].pos]);
      for (let i = anker - 1; i >= 0; i--) ls[i] = loese(aktiv[i], [ls[i + 1].pos]);
      starts.push(ls);
    }
    // Lösungen für andere Gewichtungen sind gute, verschiedenartige Startpunkte.
    for (const anders of [0.05, 0.15, 0.35, 0.5, 0.7]) {
      wH = anders;
      wW = 1 - anders;
      starts.push(verbessere(starts[0]).ls, verbessere(starts[Math.ceil(aktiv.length / 2)]).ls);
    }
    wH = g;
    wW = 1 - g;
    let best = null;
    for (const s of starts) {
      const e = verbessere(s);
      if (!best || e.wert < best.wert - 1e-9) best = e;
    }

    const ergebnis = st.map((s) => ({ reihe: [], bloecke: null, problem: s.problem, umgestellt: 0, gemeinsam: 0 }));
    aktiv.forEach((s, i) => {
      const l = best.ls[i];
      const vor = i ? best.ls[i - 1].pos : null;
      const e = ergebnis[s.index];
      e.bloecke = l.muster.bloecke;
      e.reihe = [...l.pos].sort((x, y) => x[1] - y[1]).map(([name, x]) => {
        const weg = vor && vor.has(name) ? x - vor.get(name) : null;
        if (weg !== null) {
          e.gemeinsam++;
          if (Math.abs(weg) > TOLERANZ + 1e-9) e.umgestellt++;
        }
        return { name, stimme: s.namen.a.includes(name) ? 'a' : 'b', weg };
      });
    });
    Object.defineProperty(ergebnis, 'kosten', { value: best ? best.wert : 0 });
    return ergebnis;
  }

  const Logik = { istStichwort, leseAenderungen, besetzung, musterWechsel, ueberzaehlig, istMitte, musterBloecke, zuordnung, optimiere, TOLERANZ };
  if (typeof module !== 'undefined' && module.exports) module.exports = Logik;
  else global.Logik = Logik;
})(typeof globalThis !== 'undefined' ? globalThis : this);
