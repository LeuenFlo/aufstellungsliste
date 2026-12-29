/* Oberfläche der Aufstellungsliste */
(function () {
  'use strict';
  const S = window.Speicher;
  const L = window.Logik;
  const W = window.Word;
  const $ = (id) => document.getElementById(id);

  let reiter = 'aufstellung';
  let stueckOffen = null;
  let karten = null;       // {signatur, teile: Map<ablaufId, Elemente>}
  let modell = null;
  let letzterPlan = {};

  // ------------------------------------------------------------------ Helfer

  function el(tag, attr, ...kinder) {
    const e = document.createElement(tag);
    for (const [k, v] of Object.entries(attr || {})) {
      if (v === null || v === undefined || v === false) continue;
      if (k.startsWith('on')) e.addEventListener(k.slice(2), v);
      else if (k === 'value') e.value = v;
      else e.setAttribute(k, v === true ? '' : v);
    }
    e.append(...kinder.flat(3).filter((x) => x !== null && x !== undefined && x !== false));
    return e;
  }
  const knopf = (text, onclick, attr) => el('button', { type: 'button', onclick, ...attr }, text);
  const neueId = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 6);
  const vergleiche = (x, y) => x.localeCompare(y, 'de-CH');

  let toastTimer;
  function toast(text, rueckgaengig) {
    $('toast').replaceChildren(text, ...(rueckgaengig ? [knopf('Rückgängig', () => { toast(''); rueckgaengig(); })] : []));
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => $('toast').replaceChildren(), rueckgaengig ? 10000 : 4500);
  }

  /** Ändern mit der Möglichkeit, genau diese Einträge wiederherzustellen. */
  function aendere(o, text) {
    const vorher = Object.fromEntries(Object.keys(o).map((k) => [k, S.daten.has(k) ? S.daten.get(k) : null]));
    S.setze(o);
    toast(text, () => S.setze(vorher));
  }

  /**
   * Dialog; löst mit dem value des gedrückten Knopfs auf ('' = abgebrochen, auch mit Esc oder Klick daneben).
   * pruefe() darf eine Fehlermeldung liefern; dann bleibt der Dialog mitsamt Eingabe offen.
   */
  function dialog(titel, inhalt, knoepfe, pruefe) {
    return new Promise((fertig) => {
      const fehler = el('p', { class: 'gefahr', role: 'alert' });
      const d = el('dialog', { 'aria-labelledby': 'dialog-titel' });
      const form = el('form', { method: 'dialog', novalidate: true, onsubmit: (ev) => {
        const f = pruefe && ev.submitter && ev.submitter.value === 'ja' ? pruefe() : null;
        fehler.textContent = f || '';
        if (f) { ev.preventDefault(); const i = form.querySelector('input'); if (i) i.focus(); }
      } }, el('h2', { id: 'dialog-titel' }, titel), inhalt, fehler,
      el('div', { class: 'zeile' }, knoepfe.map(([text, wert, klasse]) => el('button', { value: wert, class: klasse }, text))));
      d.append(form);
      let daneben = false;
      d.onpointerdown = (ev) => { daneben = ev.target === d; };
      d.onclick = (ev) => { if (daneben && ev.target === d) d.close(''); };
      d.onclose = () => { d.remove(); fertig(d.returnValue); };
      document.body.append(d);
      d.showModal();
    });
  }
  const frage = async (titel, text, ja, loescht) => (await dialog(titel, el('p', {}, text), [[ja, 'ja', loescht ? 'haupt loeschen' : 'haupt'], ['Abbrechen', '']])) === 'ja';
  const feldMit = (titel, feld) => el('label', { class: 'feld' }, titel, feld);

  const BEREICHE = ['aufstellung', 'stuecke', 'personen'];
  /** Bereich wechseln; steht in der Adresse, damit die Zurück-Taste funktioniert. */
  function geheZu(id) {
    reiter = id;
    karten = null;
    if (location.hash !== `#${id}`) location.hash = id;
    zeige();
    window.scrollTo(0, 0);
  }

  const groesseAus = (roh) => { const n = Math.round(Number(String(roh).replace(',', '.'))); return n >= 80 && n <= 230 ? n : null; };
  const groesseFalsch = (roh) => (String(roh).trim() && !groesseAus(roh) ? 'Bitte eine Grösse zwischen 80 und 230 cm eingeben oder leer lassen.' : null);

  function putzeName(roh) {
    return String(roh).replace(/[/,;:=()<>!.&\n]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 40);
  }
  /** Prüft einen neuen Namen; liefert eine Fehlermeldung oder null. */
  function nameUngueltig(name, ausser) {
    if (!name) return 'Bitte einen Namen eingeben.';
    if (name.split(' ').some(L.istStichwort) || /^[-+]/.test(name)) return `«${name}» geht nicht als Name, weil es bei den Änderungen eine Bedeutung hat.`;
    const gibts = [...modell.personen.keys()].find((n) => n !== ausser && n.toLowerCase() === name.toLowerCase());
    return gibts ? `${gibts} gibt es schon.` : null;
  }

  // ------------------------------------------------------------------ Daten → Modell

  function ausStartdaten() {
    const d = window.STARTDATEN;
    const o = {};
    if (!d) return o;
    for (const [n, h] of Object.entries(d.personen)) o[`person/${n}`] = { h };
    for (const s of d.stuecke) {
      o[`stueck/${s.id}`] = { name: s.name, art: s.art, la: s.la, lb: s.lb };
      for (const v of ['a', 'b']) for (const n of s[v].split(' ').filter(Boolean)) o[`stimme/${s.id}/${n}`] = v;
    }
    d.ablauf.forEach((s, i) => { o[`ablauf/start${i + 1}`] = { s, pos: i + 1 }; });
    return o;
  }

  function berechne() {
    const personen = new Map();
    const stuecke = new Map();
    const ablauf = [];
    const da = new Map();
    const stimmen = [];
    for (const [k, v] of S.daten) {
      const [typ, id, ...rest] = k.split('/');
      if (typ === 'person') personen.set(id, v && Number(v.h) > 0 ? Number(v.h) : null);
      else if (typ === 'da') da.set(id, v === true);
      else if (typ === 'stueck' && v) stuecke.set(id, { id, name: String(v.name || 'Ohne Namen'), art: ['bloecke', 'ohne'].includes(v.art) ? v.art : 'wechsel', la: String(v.la || ''), lb: String(v.lb || ''), stamm: new Map() });
      else if (typ === 'ablauf' && v) ablauf.push({ id, s: v.s, pos: Number(v.pos) || 0 });
      else if (typ === 'stimme' && (v === 'a' || v === 'b')) stimmen.push([id, rest.join('/'), v]);
    }
    for (const [sid, name, v] of stimmen) stuecke.get(sid)?.stamm.set(name, v);
    const istDa = (n) => da.get(n) === true;
    const liste = ablauf.filter((e) => stuecke.has(e.s)).sort((x, y) => x.pos - y.pos || (x.id < y.id ? -1 : 1));
    const g = S.daten.get('opt/gewicht');
    const gewicht = typeof g === 'number' ? g : 25;
    for (const e of liste) {
      e.stueck = stuecke.get(e.s);
      e.text = String(S.daten.get(`aend/${e.id}`) || '');
      e.bes = L.besetzung(e.stueck.stamm, personen, istDa, e.text, e.stueck.art === 'ohne');
    }
    // Nur neu rechnen, wenn sich etwas geändert hat, das die Aufstellung betrifft.
    const schluessel = JSON.stringify([gewicht, liste.map((e) => [e.stueck.art, ...[e.bes.a, e.bes.b].map((v) => v.map((n) => [n, e.bes.groessen.get(n)]))])]);
    if (letzterPlan.schluessel !== schluessel) {
      letzterPlan = { schluessel, plan: L.optimiere(liste.map((e) => ({ a: e.bes.a, b: e.bes.b, groessen: e.bes.groessen, art: e.stueck.art })), gewicht) };
    }
    const { plan } = letzterPlan;
    liste.forEach((e, i) => { e.plan = plan[i]; });
    const namen = [...personen.keys()].sort(vergleiche);
    modell = { personen, namen, stuecke, ablauf: liste, istDa, gewicht };
  }

  // ------------------------------------------------------------------ Aktionen

  /** Überall «alt» durch «neu» ersetzen (Umbenennen, Tippfehler in Besetzungen). */
  function ersetzePerson(alt, neu) {
    const o = {};
    for (const [k, v] of S.daten) {
      const t = k.split('/');
      if (t[0] === 'stimme' && t.slice(2).join('/') === alt) {
        o[k] = null;
        if (!S.daten.has(`stimme/${t[1]}/${neu}`)) o[`stimme/${t[1]}/${neu}`] = v;
      }
      if (t[0] === 'aend' && String(v).includes(alt)) {
        const muster = alt.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
        o[k] = String(v).replace(new RegExp(`(^|[\\s,;+-])${muster}(?=$|[\\s,;:.])`, 'g'), (_, vor) => vor + neu);
      }
    }
    return o;
  }

  /** Klick auf eine Person schreibt die Änderung ins Textfeld des Stücks. */
  function schreibeAenderung(e, name, wahl, text) {
    const allein = (t) => {
      const r = L.leseAenderungen(t, [...modell.namen, ...e.stueck.stamm.keys(), name]);
      return r.aktionen.length === 1 && !r.fehler.length && r.aktionen[0].name === name && ['a', 'b', 'raus', 'wechsel', 'dabei'].includes(r.aktionen[0].art);
    };
    const teile = e.text.split(/[,;\n]/).map((t) => t.trim()).filter(Boolean).filter((t) => !allein(t));
    if (wahl !== 'normal') {
      const h = !modell.personen.has(name) && e.bes.groessen.get(name);
      teile.push(`${name} ${wahl}${h ? ' ' + h : ''}`);
    }
    const o = { [`aend/${e.id}`]: teile.join(', ') || null };
    if (text) aendere(o, text); else S.setze(o);
  }

  /** Geht es mit den Stimmen nicht auf: antippen, wer aussetzt. */
  function baueAussetzen(e) {
    const v = L.ueberzaehlig(e.stueck.art, e.bes.a.length, e.bes.b.length);
    if (!v && !e.plan.problem) return null;
    const zuViele = e.stueck.art === 'bloecke' ? Math.abs(e.bes.a.length - e.bes.b.length) : 1;
    const namen = e.plan.reihe.filter((x) => x.stimme === v).map((x) => x.name);
    return el('div', { class: 'meldung keindruck' },
      el('p', {}, e.plan.problem || `${e.bes.a.length} A und ${e.bes.b.length} B: Das geht nicht ganz symmetrisch auf. Setzt jemand aus ${v.toUpperCase()} aus, stimmt es.`),
      v ? [el('p', { class: 'aussetzen-titel' }, zuViele > 1 ? `Oder ${zuViele} Personen aus Stimme ${v.toUpperCase()} aussetzen lassen. Wer?` : `Wer aus Stimme ${v.toUpperCase()} setzt aus?`),
        el('div', { class: 'bank' }, namen.map((n) => knopf(n, () => {
          const frisch = modell.ablauf.find((x) => x.id === e.id);
          if (frisch) schreibeAenderung(frisch, n, 'raus', `${n} setzt bei ${e.stueck.name} aus.`);
        }, { 'aria-label': `${n} setzt bei ${e.stueck.name} aus`, 'data-fokus': `aus-${e.id}-${n}` })))] : null);
  }

  async function personDialog(e, name) {
    const aktuell = e.bes.a.includes(name) ? 'a' : e.bes.b.includes(name) ? 'b' : 'raus';
    const wahl = await dialog(`${name} in ${e.stueck.name}`,
      el('p', {}, `${aktuell === 'raus' ? 'Spielt hier nicht.' : e.stueck.art === 'ohne' ? 'Spielt mit.' : `Spielt Stimme ${aktuell.toUpperCase()}.`} Eine Änderung gilt nur für diesen Auftritt und dieses Stück.`),
      [...(e.stueck.art === 'ohne' ? [['Spielt mit', 'a']] : [['Stimme A', 'a'], ['Stimme B', 'b']]), ['Setzt aus', 'raus']].filter((x) => x[1] !== aktuell)
        .concat(e.bes.betroffen.has(name) ? [['Wie gewohnt', 'normal']] : [], [['Abbrechen', '']]));
    const frisch = modell.ablauf.find((x) => x.id === e.id);
    if (wahl && frisch) schreibeAenderung(frisch, name, wahl);
  }

  async function dauerhaft(e) {
    if (!await frage('Dauerhaft übernehmen?', `Die Änderungen werden zur normalen Besetzung von ${e.stueck.name}, auch für künftige Auftritte.`, 'Übernehmen')) return;
    const o = { [`aend/${e.id}`]: null };
    for (const name of e.bes.betroffen) {
      const v = e.bes.a.includes(name) ? 'a' : e.bes.b.includes(name) ? 'b' : null;
      o[`stimme/${e.s}/${name}`] = v;
      if (v && !modell.personen.has(name)) o[`person/${name}`] = { h: e.bes.groessen.get(name) || null };
    }
    aendere(o, `${e.stueck.name}: normale Besetzung angepasst.`);
  }

  function verschiebe(i, richtung) {
    // Alle Positionen neu durchzählen, damit doppelte Positionen (gleichzeitiges Einfügen) nicht blockieren.
    const l = modell.ablauf.slice();
    [l[i], l[i + richtung]] = [l[i + richtung], l[i]];
    S.setze(Object.fromEntries(l.map((e, n) => [`ablauf/${e.id}`, { s: e.s, pos: n + 1 }])));
  }
  const naechstePos = () => Math.max(0, ...modell.ablauf.map((e) => e.pos)) + 1;

  /** Initialen aus dem Feld «Wer ist dabei?»; Komma, Zeilenumbruch oder Leerschlag trennen. */
  function leseTeilnehmende(text) {
    const finde = (n) => (modell.personen.has(n) ? n : modell.namen.find((x) => x.toLowerCase() === n.toLowerCase()));
    const dabei = new Set();
    const fremd = new Set();
    for (const teil of text.split(/[,;\n]/).map(putzeName).filter(Boolean)) {
      if (finde(teil)) { dabei.add(finde(teil)); continue; }
      const woerter = teil.split(' ');
      for (let a = 0; a < woerter.length;) {
        let b = woerter.length;
        while (b > a && !finde(woerter.slice(a, b).join(' '))) b--;
        if (b > a) { dabei.add(finde(woerter.slice(a, b).join(' '))); a = b; } else fremd.add(woerter[a++]);
      }
    }
    return { dabei, fremd: [...fremd] };
  }

  async function neuerAuftritt() {
    if (!await frage('Neuer Auftritt?', 'Die Initialen und alle Änderungen bei den Stücken werden für alle gelöscht. Stücke, Reihenfolge und Stimmen bleiben.', 'Neu beginnen', true)) return;
    werFremd = [];
    if (karten) karten.wer.feld.value = '';
    aendere(Object.fromEntries([...S.daten.keys()].filter((k) => /^(aend|da)\//.test(k)).map((k) => [k, null])), 'Neuer Auftritt begonnen.');
    window.scrollTo(0, 0);
  }

  async function kopieren() {
    const text = modell.ablauf.map((e, i) => {
      const r = e.plan.reihe;
      let zeile;
      if (e.plan.bloecke) {
        let p = 0;
        const b = e.plan.bloecke.map((n) => { const t = r.slice(p, p + n); p += n; return `${t[0].stimme.toUpperCase()}[${t.map((x) => x.name).join(' ')}]`; });
        zeile = b.map((x, n) => x + (n % 2 && n < b.length - 1 ? '  |' : '')).join(' ');
      } else zeile = r.map((x) => (e.stueck.art === 'ohne' ? x.name : `${x.name} (${x.stimme})`)).join(', ');
      return `${i + 1}. ${e.stueck.name}\n${zeile || '(noch keine Stimmen)'}`;
    }).join('\n\n');
    try { await navigator.clipboard.writeText(text); toast('Aufstellung kopiert.'); }
    catch { dialog('Zum Kopieren', el('textarea', { rows: 12, readonly: true, value: text }), [['Schliessen', '']]); }
  }

  const FUSSZEILE = 'opt/fusszeile';
  const ausBase64 = (t) => Uint8Array.from(atob(t), (c) => c.charCodeAt(0));

  /** Die Vorlage gehört zur Webseite und wird erst beim Export geladen. */
  function ladeVorlage() {
    if (window.WORD_VORLAGE) return Promise.resolve(ausBase64(window.WORD_VORLAGE));
    return new Promise((fertig, fehler) => {
      const s = el('script', { src: 'vorlage.js?v=9' });
      s.onload = () => (window.WORD_VORLAGE ? fertig(ausBase64(window.WORD_VORLAGE)) : fehler(new Error('Vorlage leer')));
      s.onerror = () => { s.remove(); fehler(new Error('Vorlage nicht geladen')); };
      document.head.append(s);
    });
  }

  /** Früher lag die ganze Vorlage im Browser. Daraus die Kontaktzeile einmal für alle übernehmen. */
  let uebernommen = false;
  async function uebernimmFusszeile() {
    if (uebernommen || !['ok', 'lokal'].includes(S.status)) return;
    uebernommen = true;
    if (S.daten.has(FUSSZEILE)) return;
    try {
      const alt = JSON.parse(localStorage.getItem('aufstellungsliste.vorlage'));
      const text = alt && await W.liesFuss(ausBase64(alt.daten));
      if (text && !S.daten.has(FUSSZEILE)) S.setze({ [FUSSZEILE]: text.slice(0, 500) });
    } catch { /* keine alte Vorlage */ }
  }

  async function fusszeileBearbeiten() {
    const feld = el('textarea', { rows: 3, maxlength: 500, value: S.daten.get(FUSSZEILE) || '', placeholder: 'Name ∙ Strasse ∙ Ort\nTelefon ∙ E-Mail ∙ Webseite' });
    const r = await dialog('Kontakt in der Word-Fusszeile', el('div', {}, feldMit('Erste Zeile: Name und Adresse, zweite Zeile: Telefon, E-Mail, Webseite', feld),
      el('p', { class: 'leise', style: 'margin-top:.5rem' }, 'Gilt für alle und ist nur mit Teamcode sichtbar.')), [['Speichern', 'ja', 'haupt'], ['Abbrechen', '']]);
    if (r === 'ja') S.setze({ [FUSSZEILE]: feld.value.trim() || null });
  }

  async function wordErstellen() {
    let v;
    try { v = await ladeVorlage(); } catch { toast('Die Word-Vorlage konnte nicht geladen werden. Bist du online?'); return; }
    // Alle vom Eingabefeld, dazu Gäste, die nur bei einem Stück eingetragen sind.
    const teilnehmende = [...new Set([...modell.namen.filter(modell.istDa), ...modell.ablauf.flatMap((e) => e.plan.reihe.map((x) => x.name))])].sort(vergleiche);
    const programm = modell.ablauf.map((e) => {
      const ohne = e.stueck.art === 'ohne';
      const paarStart = new Set();
      if (e.plan.bloecke) e.plan.bloecke.reduce((p, n, i) => { if (i && i % 2 === 0) paarStart.add(p); return p + n; }, 0);
      return {
        name: e.stueck.name,
        reihe: e.plan.reihe.map((x, i) => ({ name: x.name, blau: !ohne && x.stimme === 'a', neuesPaar: paarStart.has(i), mitte: L.istMitte(i, e.plan.reihe.length) })),
        legende: ohne ? null : [e.stueck.la || 'Stimme A', e.stueck.lb || 'Stimme B'],
      };
    });
    try {
      const r = await W.erstelle(v, programm, [...modell.stuecke.values()].map((s) => s.name), { fuss: S.daten.get(FUSSZEILE), teilnehmende });
      const a = el('a', { href: URL.createObjectURL(new Blob([r.bytes], { type: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document' })), download: `Showinfo_${new Date().toLocaleDateString('sv-SE')}.docx` });
      a.click();
      setTimeout(() => URL.revokeObjectURL(a.href), 10000);
      const ohneLeute = programm.filter((s) => !s.reihe.length).map((s) => s.name);
      const hinweise = [
        r.weg.length ? `${r.weg.join(', ')} gibt es auf der Webseite nicht und fehlt darum im Dokument. Lege es als Stück an, wenn ihr es spielt.` : '',
        r.neu.length ? `${r.neu.join(', ')} fehlt in der Vorlage. Ich habe es ergänzt, Dauer und Schlegel musst du eintragen.` : '',
        S.daten.get(FUSSZEILE) ? '' : 'In der Fusszeile fehlt noch der Kontakt. Eintragen kannst du ihn unter «Word-Fusszeile».',
        ohneLeute.length ? `${[...new Set(ohneLeute)].join(', ')} hat noch keine Aufstellung.` : '',
      ].filter(Boolean);
      if (hinweise.length) dialog('Word-Dokument erstellt', el('div', {}, hinweise.map((t) => el('p', { style: 'margin-bottom:.5rem' }, t))), [['Verstanden', '', 'haupt']]);
      else toast('Word-Dokument erstellt.');
    } catch (x) {
      dialog('Das hat nicht geklappt', el('p', {}, x instanceof W.VorlageFehler ? x.message : 'Das Word-Dokument konnte nicht erstellt werden. Lade die Seite neu und versuche es nochmals.'), [['Verstanden', '', 'haupt']]);
    }
  }

  function sicherung() {
    const a = el('a', { href: URL.createObjectURL(new Blob([JSON.stringify(Object.fromEntries(S.daten), null, 1)], { type: 'application/json' })), download: `aufstellung-sicherung-${new Date().toISOString().slice(0, 10)}.json` });
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 1000);
  }
  function wiederherstellen() {
    const f = el('input', { type: 'file', accept: '.json,application/json' });
    f.onchange = async () => {
      try {
        const o = JSON.parse(await f.files[0].text());
        const k = Object.keys(o);
        if (!k.length || !k.every((x) => /^(person|da|stueck|stimme|ablauf|aend|opt)\/./.test(x))) throw 0;
        if (await frage('Sicherung laden?', 'Alle jetzigen Daten werden durch die Sicherung ersetzt, für alle.', 'Ersetzen', true)) S.ersetze(o);
      } catch { toast('Diese Datei ist keine gültige Sicherung.'); }
    };
    f.click();
  }

  // ------------------------------------------------------------------ Kopf

  const ZEICHEN = {
    aufstellung: '<path d="M3 19h18M5 15V8M9.7 15V6M14.3 15V8M19 15V6"/>',
    stuecke: '<path d="M9 18V5l11-2v13"/><circle cx="6" cy="18" r="3"/><circle cx="17" cy="16" r="3"/>',
    personen: '<circle cx="9" cy="8" r="3.5"/><path d="M2.5 20c.5-4 3-6 6.5-6s6 2 6.5 6M16 5a3.5 3.5 0 0 1 0 6.5M18 14.5c2 .8 3.200 2.600 3.500 5.500"/>',
  };
  function zeichen(id) {
    const s = el('span', { 'aria-hidden': 'true', style: 'display:flex' });
    s.innerHTML = `<svg viewBox="0 0 24 24">${ZEICHEN[id]}</svg>`;
    return s;
  }

  function zeigeKopf() {
    $('reiter').replaceChildren(...[['aufstellung', 'Aufstellung'], ['stuecke', 'Stücke & Stimmen'], ['personen', 'Personen']].map(([id, t]) =>
      knopf([zeichen(id), t], () => geheZu(id), { 'aria-current': reiter === id ? 'page' : null, 'data-fokus': `reiter-${id}` })));
    const st = S.status;
    const s = $('status');
    s.className = st;
    s.textContent = {
      lokal: 'Nur auf diesem Gerät', code: 'Nicht angemeldet', laden: 'Wird gespeichert …', ok: 'Synchron',
      wartet: S.offen ? 'Keine Verbindung – Änderungen warten' : 'Keine Verbindung', leer: 'Google Sheet ist leer', einrichtung: 'Backend nicht fertig',
    }[st];
    const h = $('hinweis');
    if (st === 'leer') {
      h.replaceChildren(el('div', { class: 'zeile' }, 'Das Google Sheet ist verbunden, aber noch leer.',
        knopf('Daten dieses Geräts hochladen', S.hochladen, { class: 'haupt', disabled: !S.daten.size })));
    } else if (st === 'einrichtung') {
      h.replaceChildren(el('div', {}, 'Im Apps Script ist noch kein TEAMCODE eingetragen (mindestens 8 Zeichen). Danach die Bereitstellung als neue Version veröffentlichen.'));
    } else h.replaceChildren();
  }

  function zeigeAnmeldung() {
    if ($('inhalt').querySelector('.anmeldung')) {
      $('codefehler').textContent = S.codeFalsch ? 'Dieser Teamcode stimmt nicht.' : '';
      return;
    }
    const feld = el('input', { type: 'password', id: 'teamcode', autocomplete: 'current-password', required: true });
    $('inhalt').replaceChildren(el('form', { class: 'karte anmeldung', onsubmit: (ev) => { ev.preventDefault(); S.anmelden(feld.value); } },
      el('h2', {}, 'Teamcode eingeben'), el('label', { for: 'teamcode' }, 'Den Code hat dir die Person gegeben, die die Liste betreut.'), feld,
      el('label', { class: 'zeile' }, el('input', { type: 'checkbox', onchange: (ev) => { feld.type = ev.target.checked ? 'text' : 'password'; } }), 'Code anzeigen'),
      el('p', { id: 'codefehler', class: 'gefahr', role: 'alert' }, S.codeFalsch ? 'Dieser Teamcode stimmt nicht.' : ''),
      el('div', {}, el('button', { class: 'haupt' }, 'Öffnen'))));
  }

  // ------------------------------------------------------------------ Reiter «Aufstellung»

  function baueKarte(e) {
    const t = { id: e.id };
    let warte;
    const speichere = () => { clearTimeout(warte); warte = null; delete t.feld.dataset.tippt; S.setze({ [`aend/${e.id}`]: t.feld.value.trim() ? t.feld.value : null }); };
    t.feld = el('textarea', { id: `aend-${e.id}`, 'data-fokus': `aend-${e.id}`, rows: 1, value: e.text, placeholder: 'Leer lassen = alles bleibt, wie es ist',
      oninput: () => { t.feld.dataset.tippt = '1'; clearTimeout(warte); warte = setTimeout(speichere, 500); },
      onblur: () => { if (warte) speichere(); } });
    t.kopf = el('header');
    t.meldungen = el('ul', { 'aria-live': 'polite' });
    t.ergebnis = el('div', { class: 'ergebnis' });
    t.wurzel = el('section', { class: 'karte' }, t.kopf,
      el('div', { class: 'aend' }, el('label', { for: `aend-${e.id}` }, 'Gibt es eine Änderung?'), t.feld, t.meldungen), t.ergebnis);
    return t;
  }

  function chip(e, x, nr) {
    // Eine Person in der Mitte, bei gerader Anzahl die beiden daneben.
    const mitte = L.istMitte(nr - 1, e.plan.reihe.length);
    const weit = x.weg !== null && Math.abs(x.weg) > L.TOLERANZ + 1e-9;
    const n = weit ? Math.round(Math.abs(x.weg)) : 0;
    const zeichen = weit ? (x.weg < 0 ? `←${n}` : `${n}→`) : '';
    return el('li', {}, knopf([el('small', {}, String(nr)), el('b', {}, x.name), el('span', { class: 'unten' }, mitte ? el('i', { class: 'mitte' }) : null, el('small', { class: 'weg' }, zeichen))], () => personDialog(e, x.name), {
      class: `chip ${e.stueck.art === 'ohne' ? 'ohne' : x.stimme}${e.bes.betroffen.has(x.name) ? ' geaendert' : ''}`, 'data-fokus': `chip-${e.id}-${x.name}`,
      'aria-label': `Platz ${nr}: ${x.name}${e.stueck.art === 'ohne' ? '' : `, Stimme ${x.stimme.toUpperCase()}`}${weit ? `, ${n} Plätze nach ${x.weg < 0 ? 'links' : 'rechts'}` : ''}${mitte ? ', Mitte' : ''}`,
    }));
  }

  function fuelleKarte(t, e, i) {
    const p = e.plan;
    const st = e.stueck;
    t.kopf.replaceChildren(el('span', { class: 'nr' }, String(i + 1)), el('div', { class: 'titel' }, el('h2', {}, st.name),
      el('span', { class: 'leise' }, st.art === 'ohne' ? `${e.bes.a.length} ${e.bes.a.length === 1 ? 'Person' : 'Personen'}, keine Stimmen` : `${e.bes.a.length} A, ${e.bes.b.length} B`)),
      el('span', { class: 'zeile schub' },
        knopf('↑', () => verschiebe(i, -1), { class: 'still', title: 'Nach oben', disabled: i === 0, 'aria-label': `${st.name} nach oben`, 'data-fokus': `hoch-${e.id}` }),
        knopf('↓', () => verschiebe(i, 1), { class: 'still', title: 'Nach unten', disabled: i === modell.ablauf.length - 1, 'aria-label': `${st.name} nach unten`, 'data-fokus': `runter-${e.id}` }),
        knopf('✕', () => aendere({ [`ablauf/${e.id}`]: null, [`aend/${e.id}`]: null }, `${st.name} aus dem Ablauf entfernt.`), { class: 'still', title: 'Aus dem Ablauf entfernen', 'aria-label': `${st.name} aus dem Ablauf entfernen` })));
    if (!t.feld.dataset.tippt && t.feld.value.trim() !== e.text.trim()) t.feld.value = e.text;
    t.meldungen.replaceChildren(...e.bes.meldungen.map((m) => el('li', { class: m.ok ? null : 'nein' }, m.text)));

    const r = p.reihe;
    const spielt = new Set(r.map((x) => x.name));
    const bank = modell.namen.filter((n) => !spielt.has(n) && modell.istDa(n));
    let reihe;
    if (p.bloecke) {
      let k = 0;
      const bloecke = p.bloecke.map((n) => el('ol', {}, r.slice(k, (k += n)).map((x, j) => chip(e, x, k - n + j + 1))));
      const paare = [];
      for (let j = 0; j < bloecke.length; j += 2) paare.push(el('div', { class: 'paar' }, bloecke.slice(j, j + 2)));
      reihe = el('div', { class: 'reihe' }, paare);
    } else reihe = el('ol', { class: `reihe${r.length <= 30 && r.every((x) => x.name.length <= 4) ? ' einzeilig' : ''}` }, r.map((x, j) => chip(e, x, j + 1)));

    t.ergebnis.replaceChildren(...[
      r.length ? el('div', { class: 'buehne' }, reihe, el('div', { class: 'enden' }, el('span', {}, '← links, gross'), el('span', {}, 'klein, rechts →')))
        : el('div', { class: 'meldung' }, st.stamm.size ? 'Von dieser Besetzung ist niemand anwesend. ' : 'Hier sind noch keine Stimmen eingetragen. ',
          knopf('Stimmen eintragen', () => { stueckOffen = st.id; geheZu('stuecke'); }, { class: 'textknopf' })),
      r.length ? baueAussetzen(e) : null,
      e.bes.unbekannt.length ? el('p', { class: 'meldung' }, `${e.bes.unbekannt.join(', ')} steht in der Besetzung, fehlt aber in der Personenliste und wird nicht aufgestellt. `,
        knopf('Klären', () => geheZu('personen'), { class: 'textknopf' })) : null,
      el('div', { class: 'fuss leise' },
        r.length && st.art !== 'ohne' ? [el('span', {}, el('i', { class: 'muster a' }), `A${st.la ? `: ${st.la}` : ''}`), el('span', {}, el('i', { class: 'muster b' }), `B${st.lb ? `: ${st.lb}` : ''}`)] : null,
        r.length ? el('span', {}, el('i', { class: 'mitte' }), 'Mitte') : null,
        p.gemeinsam ? el('span', {}, p.umgestellt ? `${p.umgestellt} von ${p.gemeinsam} stellen um` : 'Niemand muss umstellen') : null,
        e.bes.betroffen.size ? knopf('Dauerhaft übernehmen', () => dauerhaft(e), { class: 'textknopf keindruck' }) : null,
        e.text.trim() ? knopf('Änderungen löschen', () => aendere({ [`aend/${e.id}`]: null }, `${st.name}: Änderungen gelöscht.`), { class: 'textknopf keindruck' }) : null),
      bank.length ? el('details', { class: 'bank-box keindruck', open: t.bankOffen || null, ontoggle: (ev) => { t.bankOffen = ev.target.open; } }, el('summary', { class: 'leise' }, `Anwesend, spielt hier nicht (${bank.length})`),
        el('div', { class: 'bank', style: 'margin-top:.5rem' }, bank.map((n) => knopf(n, () => personDialog(e, n), { 'data-fokus': `bank-${e.id}-${n}` })))) : null,
    ].filter(Boolean));
  }

  let anwesendOffen = false;
  let hilfeOffen = false;

  // Unbekannte Eingaben bleiben im Feld stehen, auch wenn es neu aufgebaut wird; sonst gingen sie unbemerkt verloren.
  let werFremd = [];

  function baueWer() {
    const t = {};
    let warte;
    const speichere = () => {
      clearTimeout(warte); warte = null; delete t.feld.dataset.tippt;
      const { dabei, fremd } = leseTeilnehmende(t.feld.value);
      werFremd = fremd;
      S.setze(Object.fromEntries(modell.namen.map((n) => [`da/${n}`, dabei.has(n) ? true : null])));
      if (karten && karten.wer === t) fuelleWer(t);
    };
    t.feld = el('textarea', { id: 'wer-feld', 'data-fokus': 'wer-feld', rows: 2, value: werFremd.join(', '), placeholder: 'Initialen eingeben, z. B. SBe, MZw, JBi', autocapitalize: 'off', autocorrect: 'off', spellcheck: 'false',
      oninput: () => { t.feld.dataset.tippt = '1'; clearTimeout(warte); warte = setTimeout(speichere, 500); },
      onblur: () => { if (warte) speichere(); } });
    t.rest = el('div', { class: 'wer-rest' });
    t.wurzel = el('section', { class: 'karte keindruck wer' }, el('label', { for: 'wer-feld' }, 'Wer ist am Auftritt dabei?'), t.feld, t.rest);
    return t;
  }

  async function personErfassen(name) {
    const f = nameUngueltig(name);
    if (f) { toast(f); return; }
    const h = el('input', { type: 'text', inputmode: 'numeric', placeholder: 'z. B. 175' });
    if (await dialog(`${name} neu erfassen`, feldMit('Grösse in cm (darf leer bleiben)', h), [['Erfassen', 'ja', 'haupt'], ['Abbrechen', '']], () => groesseFalsch(h.value)) !== 'ja') return;
    S.setze({ [`person/${name}`]: { h: groesseAus(h.value) }, [`da/${name}`]: true });
    toast(`${name} ist dabei. Jetzt fehlen noch die Stimmen.`);
  }

  function fuelleWer(t) {
    const m = modell;
    const dabei = m.namen.filter(m.istDa);
    // Feld nur neu schreiben, wenn sich die Anwesenden anderswo geändert haben (Antippen, andere Geräte).
    if (!t.feld.dataset.tippt) {
      const imFeld = leseTeilnehmende(t.feld.value).dabei;
      if (imFeld.size !== dabei.length || dabei.some((n) => !imFeld.has(n))) t.feld.value = [...dabei, ...werFremd.filter((n) => !m.personen.has(n))].join(', ');
    }
    const { fremd } = leseTeilnehmende(t.feld.value);
    t.rest.replaceChildren(...[
      el('p', { class: dabei.length ? null : 'leise', role: 'status' }, dabei.length ? [el('strong', {}, String(dabei.length)), dabei.length === 1 ? ' Person dabei' : ' Personen dabei'] : 'Sobald du Initialen eingibst, erscheint die Aufstellung.'),
      fremd.length ? el('div', { class: 'meldung' }, `Kenne ich nicht: ${fremd.join(', ')}. Stimmt die Schreibweise? Sonst neu erfassen:`,
        el('div', { class: 'zeile', style: 'margin-top:.5rem' }, fremd.slice(0, 8).map((n) => knopf(`+ ${n}`, () => personErfassen(n), { 'aria-label': `${n} neu erfassen` })))) : null,
      el('details', { open: anwesendOffen || null, ontoggle: (ev) => { anwesendOffen = ev.target.open; } },
        el('summary', { 'data-fokus': 'anwesend' }, 'Oder aus der Liste antippen'),
        el('div', { class: 'wahl', style: 'margin:.8rem 0' }, m.namen.map((n) => knopf(n, () => S.setze({ [`da/${n}`]: m.istDa(n) ? null : true }), { 'aria-pressed': String(m.istDa(n)), 'data-fokus': `da-${n}` }))),
        el('div', { class: 'zeile' },
          knopf('Alle', () => aendere(Object.fromEntries(m.namen.map((n) => [`da/${n}`, true])), 'Alle sind dabei.')),
          knopf('Niemand', () => aendere(Object.fromEntries(m.namen.map((n) => [`da/${n}`, null])), 'Auswahl geleert.')))),
    ].filter(Boolean));
  }

  function zeigeAufstellung() {
    const m = modell;
    const signatur = m.ablauf.map((e) => `${e.id}:${e.s}`).join();
    if (!karten || karten.signatur !== signatur || !$('oben')) {
      karten = { signatur, wer: baueWer(), teile: m.ablauf.map(baueKarte) };
      $('inhalt').replaceChildren(karten.wer.wurzel, el('div', { id: 'oben', class: 'keindruck karte' }), ...karten.teile.map((t) => t.wurzel), el('div', { id: 'unten', class: 'keindruck zeile' }));
    }
    const dabei = m.namen.filter(m.istDa);
    fuelleWer(karten.wer);
    // Ohne Anwesende gibt es nichts aufzustellen: nur nach den Initialen fragen.
    const leer = m.namen.length > 0 && m.ablauf.length > 0 && !dabei.length;
    $('oben').hidden = leer;
    $('unten').hidden = leer;
    karten.teile.forEach((t) => { t.wurzel.hidden = leer; });
    const ohneGroesse = dabei.filter((n) => !m.personen.get(n));
    const nirgends = dabei.filter((n) => !m.ablauf.some((e) => e.bes.a.includes(n) || e.bes.b.includes(n)));
    const regler = el('input', { type: 'range', min: 0, max: 100, step: 5, value: m.gewicht, 'aria-label': 'Gewichtung: wenig umstellen bis nach Grösse', 'data-fokus': 'regler',
      onchange: (ev) => S.setze({ 'opt/gewicht': Number(ev.target.value) }) });
    $('oben').replaceChildren(
      el('div', { class: 'werkzeug' },
        el('div', { class: 'regler' }, el('span', {}, 'Wenig umstellen'), el('span', {}, 'Nach Grösse'), regler),
        el('div', { class: 'zeile' }, knopf('Word-Dokument erstellen', wordErstellen, { class: 'haupt' }), knopf('Drucken', () => window.print()), knopf('Als Text kopieren', kopieren), knopf('Neuer Auftritt …', neuerAuftritt))),
      ohneGroesse.length ? el('p', { class: 'leise' }, `Ohne Grösse, darum frei eingeteilt: ${ohneGroesse.join(', ')}. `, knopf('Grössen eintragen', () => geheZu('personen'), { class: 'textknopf' })) : '',
      nirgends.length ? el('p', { class: 'leise' }, `Dabei, aber in keinem Stück eingeteilt: ${nirgends.join(', ')}. `, knopf('Stimmen eintragen', () => geheZu('stuecke'), { class: 'textknopf' })) : '',
      el('details', { class: 'hilfe', open: hilfeOffen || null, ontoggle: (ev) => { hilfeOffen = ev.target.open; } },
        el('summary', { 'data-fokus': 'hilfe' }, 'So schreibst du Änderungen'),
        el('dl', {}, [['SBe b', 'spielt hier Stimme B'], ['MZw raus', 'setzt aus'], ['SBe tauscht mit MZw', 'Stimmen tauschen'], ['XYz statt SBe', 'springt ein'], ['XYz a 175', 'neu dabei, Stimme A, 175 cm']].map(([x, y]) => [el('dt', {}, x), el('dd', {}, y)])),
        el('p', { class: 'leise' }, 'Mehrere mit Komma trennen. Oder tippe eine Person in der Reihe an. ←3 heisst: 3 Plätze weiter links als im Stück davor.')),
      el('p', { class: 'leise' }, `Word-Fusszeile: ${(S.daten.get(FUSSZEILE) || 'noch kein Kontakt').split('\n')[0]} `, knopf(S.daten.get(FUSSZEILE) ? 'Ändern' : 'Kontakt eintragen', fusszeileBearbeiten, { class: 'textknopf', 'data-fokus': 'fusszeile' })));

    m.ablauf.forEach((e, i) => fuelleKarte(karten.teile[i], e, i));

    const wahl = el('select', { 'aria-label': 'Stück', 'data-fokus': 'stueckwahl' }, [...m.stuecke.values()].sort((x, y) => vergleiche(x.name, y.name)).map((s) => el('option', { value: s.id }, s.name)));
    $('unten').replaceChildren(...(m.ablauf.length ? [] : [el('p', { style: 'width:100%' }, 'Der Ablauf ist noch leer. Erfasse zuerst unter «Personen», wer mitspielt, und lege dann ein Stück an.')]), ...(m.stuecke.size ? [wahl, knopf('Zum Ablauf hinzufügen', () => aendere({ [`ablauf/${neueId()}`]: { s: wahl.value, pos: naechstePos() } }, `${m.stuecke.get(wahl.value).name} am Schluss angefügt.`))] : []),
      knopf('Neues Stück …', neuesStueck));
  }

  // ------------------------------------------------------------------ Reiter «Stücke & Stimmen»

  const artWahl = (art, attr) => {
    const w = el('select', attr || {}, [['wechsel', 'Abwechselnd a b a b'], ['bloecke', 'Blöcke zu 2–4, paarweise gleich gross'], ['ohne', 'Keine Stimmen, nur nach Grösse']].map(([v, t]) => el('option', { value: v }, t)));
    w.value = art;
    return w;
  };
  const stueckNameFalsch = (name, ausser) => (!name ? 'Bitte einen Namen eingeben.'
    : [...modell.stuecke.values()].some((x) => x.id !== ausser && x.name.toLowerCase() === name.toLowerCase()) ? `${name} gibt es schon.` : null);

  async function neuesStueck() {
    const name = el('input', { type: 'text', maxlength: 80, placeholder: 'z. B. Powerplay' });
    const art = artWahl('wechsel');
    const r = await dialog('Neues Stück', el('div', { class: 'felder' }, feldMit('Name', name), feldMit('Aufstellung', art)),
      [['Anlegen', 'ja', 'haupt'], ['Abbrechen', '']], () => stueckNameFalsch(name.value.trim()));
    if (r !== 'ja') return;
    const id = neueId();
    stueckOffen = id;
    S.setze({ [`stueck/${id}`]: { name: name.value.trim(), art: art.value, la: '', lb: '' }, [`ablauf/${id}`]: { s: id, pos: naechstePos() } });
    geheZu('stuecke');
    toast(`${name.value.trim()} angelegt und am Schluss angefügt. Trag jetzt ein, wer mitspielt.`);
  }

  function zeigeStuecke() {
    const m = modell;
    const alle = [...m.stuecke.values()].sort((x, y) => vergleiche(x.name, y.name));
    const s = m.stuecke.get(stueckOffen) || (m.ablauf[0] && m.ablauf[0].stueck) || alle[0];
    stueckOffen = s ? s.id : null;
    const auswahl = el('div', { class: 'wahl' }, alle.map((x) => knopf(x.name, () => { stueckOffen = x.id; zeige(); }, { 'aria-pressed': String(x === s), 'data-fokus': `stueck-${x.id}` })), knopf('+ Neues Stück', neuesStueck));
    if (!s) { $('inhalt').replaceChildren(auswahl, el('p', { class: 'leise' }, 'Noch keine Stücke. Lege das erste an.')); return; }

    const setzeFeld = (feld) => (ev) => {
      const wert = ev.target.value.trim();
      const f = feld === 'name' ? stueckNameFalsch(wert, s.id) : null;
      if (f) { toast(f); ev.target.value = s.name; return; }
      S.setze({ [`stueck/${s.id}`]: { name: s.name, art: s.art, la: s.la, lb: s.lb, [feld]: wert } });
    };
    const text = (titel, feld, platzhalter) => el('label', {}, titel, el('input', { type: 'text', value: s[feld], placeholder: platzhalter, maxlength: 80, onchange: setzeFeld(feld), 'data-fokus': `feld-${feld}` }));
    const art = artWahl(s.art, { onchange: setzeFeld('art'), 'data-fokus': 'feld-art' });
    const andere = alle.filter((x) => x !== s && x.stamm.size);
    const vorlage = el('select', { 'aria-label': 'Besetzung kopieren von', 'data-fokus': 'vorlage' }, andere.map((x) => el('option', { value: x.id }, x.name)));
    const zahl = (v) => [...s.stamm].filter(([n, x]) => x === v && m.personen.has(n)).length;

    $('inhalt').replaceChildren(auswahl, el('section', { class: 'karte' },
      el('div', { class: 'felder' }, text('Name', 'name'), el('label', {}, 'Aufstellung', art), text('Notiz zu Stimme A', 'la', 'z. B. zuerst rüber'), text('Notiz zu Stimme B', 'lb', 'z. B. danach rüber')),
      el('p', {}, el('b', {}, 'Normale Besetzung: '), s.art === 'ohne' ? `${zahl('a') + zahl('b')} Personen` : `${zahl('a')} A, ${zahl('b')} B`),
      el('p', { class: 'leise' }, 'Gilt für alle Auftritte. Änderungen nur für einen Auftritt gehören zum Stück unter «Aufstellung».'),
      m.namen.length ? null : el('p', { class: 'meldung' }, 'Erfasse zuerst unter «Personen», wer mitspielt.'),
      el('div', { class: 'stimmen' }, m.namen.map((n) => {
        const v = s.stamm.get(n) || null;
        const seg = (wert, zeichen, titel) => knopf(zeichen, () => S.setze({ [`stimme/${s.id}/${n}`]: wert }), { class: wert, 'aria-pressed': String(v === wert), 'aria-label': `${n}: ${titel}`, 'data-fokus': `seg-${n}-${wert}` });
        return el('div', {}, el('span', {}, n), el('span', { class: 'seg' },
          ...(s.art === 'ohne' ? [seg(v || 'a', 'spielt', 'spielt mit')] : [seg('a', 'A', 'Stimme A'), seg('b', 'B', 'Stimme B')]), seg(null, '–', 'spielt nicht')));
      })),
      el('div', { class: 'zeile' },
        andere.length ? [vorlage, knopf('Besetzung kopieren', async () => {
          const q = m.stuecke.get(vorlage.value);
          if (s.stamm.size && !await frage('Besetzung ersetzen?', `Die Stimmen von ${s.name} werden durch jene von ${q.name} ersetzt.`, 'Ersetzen', true)) return;
          const o = {};
          for (const n of s.stamm.keys()) o[`stimme/${s.id}/${n}`] = null;
          for (const [n, v] of q.stamm) o[`stimme/${s.id}/${n}`] = v;
          aendere(o, `Besetzung von ${q.name} kopiert.`);
        })] : null,
        knopf('Stück löschen', async () => {
          if (!await frage('Stück löschen?', `${s.name} wird mitsamt Besetzung für alle gelöscht. Soll es nur heute nicht vorkommen, entferne es unter «Aufstellung» aus dem Ablauf.`, 'Löschen', true)) return;
          const weg = m.ablauf.filter((e) => e.s === s.id).flatMap((e) => [`ablauf/${e.id}`, `aend/${e.id}`]);
          aendere(Object.fromEntries([`stueck/${s.id}`, ...weg, ...[...S.daten.keys()].filter((k) => k.startsWith(`stimme/${s.id}/`))].map((k) => [k, null])), `${s.name} gelöscht.`);
        }, { class: 'gefahr schub' }))));
  }

  // ------------------------------------------------------------------ Reiter «Personen»

  function zeigePersonen() {
    const m = modell;
    const unbekannt = new Map();
    for (const s of m.stuecke.values()) for (const n of s.stamm.keys()) if (!m.personen.has(n)) unbekannt.set(n, [...(unbekannt.get(n) || []), s.name]);

    const name = el('input', { type: 'text', placeholder: 'Name oder Kürzel', 'aria-label': 'Name', autocapitalize: 'off', autocorrect: 'off', spellcheck: 'false', maxlength: 40, 'data-fokus': 'neu-person' });
    const h = el('input', { type: 'text', inputmode: 'numeric', placeholder: 'cm', 'aria-label': 'Grösse in cm', style: 'width:6rem', 'data-fokus': 'neu-groesse' });
    const anlegen = (ev) => {
      ev.preventDefault();
      const n = putzeName(name.value);
      const f = nameUngueltig(n) || groesseFalsch(h.value);
      if (f) { toast(f); return; }
      const wert = groesseAus(h.value);
      name.value = '';
      h.value = '';
      S.setze({ [`person/${n}`]: { h: wert } });
      const feld = document.querySelector('[data-fokus="neu-person"]');
      if (feld) feld.focus(); // gleich die nächste Person eingeben
      toast(`${n} erfasst. Stimmen unter «Stücke & Stimmen» eintragen.`);
    };
    const bearbeite = async (n) => {
      const nameFeld = el('input', { type: 'text', value: n, maxlength: 40 });
      const hFeld = el('input', { type: 'text', inputmode: 'numeric', value: m.personen.get(n) || '', placeholder: 'z. B. 175' });
      const wahl = await dialog(`${n} bearbeiten`, el('div', { class: 'felder' }, feldMit('Name oder Kürzel', nameFeld), feldMit('Grösse in cm', hFeld)),
        [['Speichern', 'ja', 'haupt'], ['Abbrechen', ''], ['Löschen', 'weg', 'gefahr schub']],
        () => (putzeName(nameFeld.value) === n ? null : nameUngueltig(putzeName(nameFeld.value), n)) || groesseFalsch(hFeld.value));
      if (wahl === 'weg') {
        if (!await frage(`${n} löschen?`, 'Die Person verschwindet für alle aus allen Stücken. Fehlt sie nur heute, lass sie unter «Aufstellung» einfach weg.', 'Löschen', true)) return;
        aendere(Object.fromEntries([`person/${n}`, `da/${n}`, ...[...modell.stuecke.keys()].map((id) => `stimme/${id}/${n}`)].map((k) => [k, null])), `${n} gelöscht.`);
      } else if (wahl === 'ja') {
        const neu = putzeName(nameFeld.value);
        const wert = { h: groesseAus(hFeld.value) };
        if (neu === n) S.setze({ [`person/${n}`]: wert });
        else aendere({ ...ersetzePerson(n, neu), [`person/${n}`]: null, [`person/${neu}`]: wert, [`da/${n}`]: null, [`da/${neu}`]: modell.istDa(n) ? true : null }, `${n} heisst jetzt ${neu}.`);
      }
    };

    $('inhalt').replaceChildren(
      ...[...unbekannt].map(([n, wo]) => {
        const ziel = el('select', { 'aria-label': `${n} ersetzen durch`, 'data-fokus': `ziel-${n}` }, m.namen.map((x) => el('option', { value: x }, x)));
        return el('div', { class: 'meldung zeile' }, `${n} spielt laut Besetzung in ${wo.join(', ')}, ist aber nicht in der Personenliste.`,
          knopf(`${n} anlegen`, () => S.setze({ [`person/${n}`]: { h: null } })), 'oder ist ein Tippfehler für', ziel, knopf('Ersetzen', () => aendere(ersetzePerson(n, ziel.value), `${n} durch ${ziel.value} ersetzt.`)));
      }),
      el('section', { class: 'karte' },
        el('form', { class: 'zeile', onsubmit: anlegen }, name, h, el('button', { class: 'haupt' }, 'Person hinzufügen')),
        el('div', { class: 'personen' }, m.namen.map((n) => el('div', {}, el('strong', {}, n),
          el('input', { type: 'text', inputmode: 'numeric', value: m.personen.get(n) || '', placeholder: 'cm?', class: m.personen.get(n) ? null : 'fehlt', 'aria-label': `Grösse von ${n} in cm`, 'data-fokus': `h-${n}`,
            onchange: (ev) => {
              const f = groesseFalsch(ev.target.value);
              if (f) { toast(f); ev.target.value = m.personen.get(n) || ''; return; }
              S.setze({ [`person/${n}`]: { h: groesseAus(ev.target.value) } });
            } }),
          knopf('Bearbeiten', () => bearbeite(n), { 'aria-label': `${n} bearbeiten`, 'data-fokus': `person-${n}` }))))),
      el('div', { class: 'zeile' }, knopf('Sicherung herunterladen', sicherung), knopf('Sicherung laden …', wiederherstellen)));
  }

  // ------------------------------------------------------------------ Anzeigen

  function zeige() {
    // Wer gerade tippt, behält Fokus und Eingabe, auch wenn Änderungen von anderen eintreffen.
    const aktiv = document.activeElement;
    const schluessel = aktiv && aktiv.dataset ? aktiv.dataset.fokus : null;
    const wert = schluessel && (/^(INPUT|SELECT)$/.test(aktiv.tagName) || aktiv.dataset.tippt) ? aktiv.value : null;
    const cursor = aktiv && aktiv.tagName === 'TEXTAREA' ? aktiv.selectionStart : null;

    zeigeKopf();
    if (S.status === 'code') { karten = null; zeigeAnmeldung(); return; }
    berechne();
    if (!S.daten.size && ['laden', 'wartet'].includes(S.status)) {
      karten = null;
      $('inhalt').replaceChildren(el('div', { class: 'karte laedt', role: 'status' }, S.status === 'laden' ? 'Daten werden geladen …' : 'Keine Verbindung. Sobald du wieder online bist, geht es von selbst weiter.'));
      return;
    }
    if (reiter === 'aufstellung') zeigeAufstellung();
    else { karten = null; (reiter === 'stuecke' ? zeigeStuecke : zeigePersonen)(); }

    if (schluessel && !document.contains(aktiv)) {
      const neu = document.querySelector(`[data-fokus="${CSS.escape(schluessel)}"]`);
      if (neu) {
        neu.focus({ preventScroll: true });
        if (wert !== null && neu.value !== wert) {
          // Halb Getipptes übernehmen; der Browser meldet dafür von sich aus kein «change» mehr.
          neu.value = wert;
          if (neu.tagName === 'TEXTAREA') neu.dispatchEvent(new Event('input'));
          else neu.addEventListener('blur', () => neu.dispatchEvent(new Event('change')), { once: true });
        }
        if (cursor !== null) neu.setSelectionRange(cursor, cursor);
      }
    }
  }

  const ausAdresse = () => (BEREICHE.includes(location.hash.slice(1)) ? location.hash.slice(1) : 'aufstellung');
  reiter = ausAdresse();
  window.addEventListener('hashchange', () => {
    if (location.hash === '#inhalt' || ausAdresse() === reiter) return;
    reiter = ausAdresse();
    karten = null;
    zeige();
    window.scrollTo(0, 0);
  });

  S.start((datenAnders) => {
    const anmeldung = !!document.querySelector('.anmeldung');
    if (datenAnders || S.status === 'code' || anmeldung || document.querySelector('.laedt')) zeige();
    else zeigeKopf();
    uebernimmFusszeile();
  }, ausStartdaten());
  zeige();
  uebernimmFusszeile();
})();
