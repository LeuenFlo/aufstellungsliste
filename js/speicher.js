/*
 * Speicher: eine flache Tabelle Schlüssel → Wert, im Browser zwischengespeichert und
 * (wenn config.js eine Adresse enthält) mit dem Google Sheet abgeglichen.
 *
 * Jede Änderung schickt nur ihre eigenen Schlüssel. Zwei Leute, die an verschiedenen
 * Stellen arbeiten, überschreiben sich deshalb nie; an derselben Stelle gilt die letzte Eingabe.
 *
 *   person/<Name>            {h: cm | null}
 *   da/<Name>                true = am Auftritt dabei (fehlt = nicht dabei)
 *   stueck/<id>              {name, art: 'wechsel' | 'bloecke' | 'ohne', la, lb}
 *   stimme/<stueck>/<Name>   'a' | 'b'
 *   ablauf/<id>              {s: stueckId, pos: Zahl}
 *   aend/<ablaufId>          Änderungstext für dieses Stück
 *   opt/<...>                Einstellungen
 */
(function (global) {
  'use strict';
  const PRAEFIX = 'aufstellungsliste.';
  const TAKT = 6000;

  let daten = new Map();
  let offen = [];          // noch nicht bestätigte Änderungen
  let code = '';
  let unterwegs = false;
  let nochmal = false;
  let verbunden = false;   // mindestens einmal erfolgreich gelesen
  let status = 'lokal';    // lokal | code | laden | ok | wartet | leer | einrichtung
  let codeFalsch = false;
  let melden = () => {};

  const hole = (k) => { try { return JSON.parse(localStorage.getItem(PRAEFIX + k)); } catch { return null; } };
  const lege = (k, v) => { try { localStorage.setItem(PRAEFIX + k, JSON.stringify(v)); } catch { /* voll oder gesperrt */ } };
  const merke = () => { lege('daten', Object.fromEntries(daten)); lege('offen', offen); };
  const gemeinsam = () => !!global.API_URL;

  function anwenden(ziel, ops) {
    for (const { k, v } of ops) if (v === null) ziel.delete(k); else ziel.set(k, v);
    return ziel;
  }
  const gleich = (a, b) => a.size === b.size && [...a].every(([k, v]) => b.has(k) && JSON.stringify(b.get(k)) === JSON.stringify(v));

  function setzeStatus(s) {
    if (s === status) return;
    status = s;
    melden(false);
  }

  /** aenderungen: {schluessel: wert | null} */
  function setze(aenderungen) {
    const ops = Object.entries(aenderungen)
      .map(([k, v]) => ({ k, v: v === undefined ? null : v }))
      .filter(({ k, v }) => JSON.stringify(daten.has(k) ? daten.get(k) : null) !== JSON.stringify(v));
    if (!ops.length) return;
    anwenden(daten, ops);
    if (gemeinsam() && status !== 'leer') offen.push(...ops);
    merke();
    melden(true);
    if (gemeinsam() && offen.length) abgleichen();
  }

  async function abgleichen() {
    if (!gemeinsam() || status === 'code') return;
    if (unterwegs) { nochmal = true; return; }
    unterwegs = true;
    // Der allererste Kontakt liest nur: Ist das Sheet noch leer, darf keine Einzeländerung es halb füllen.
    const senden = verbunden && status !== 'leer' ? offen.slice() : [];
    try {
      const steuerung = new AbortController();
      const abbruch = setTimeout(() => steuerung.abort(), 30000);
      let r;
      try {
        // text/plain vermeidet die CORS-Voranfrage, die Apps Script nicht beantworten kann.
        const res = await fetch(global.API_URL, {
          method: 'POST',
          headers: { 'Content-Type': 'text/plain;charset=utf-8' },
          body: JSON.stringify({ code, ops: [...new Map(senden.map((o) => [o.k, o])).values()] }),
          signal: steuerung.signal,
        });
        r = await res.json();
      } finally { clearTimeout(abbruch); }

      if (!r.ok) {
        if (r.fehler === 'code') { codeFalsch = !!code; code = ''; lege('code', ''); setzeStatus('code'); }
        else setzeStatus(r.fehler === 'einrichtung' ? 'einrichtung' : 'wartet');
        return;
      }
      codeFalsch = false;
      const server = new Map(Object.entries(r.daten));
      if (!server.size && !senden.length) {
        verbunden = true;
        offen = [];
        merke();
        setzeStatus('leer');
        return;
      }
      offen = offen.slice(senden.length);
      if (!verbunden || status === 'leer') nochmal = nochmal || offen.length > 0;
      verbunden = true;
      const neu = anwenden(server, offen);
      const anders = !gleich(neu, daten);
      daten = neu;
      merke();
      status = offen.length ? 'laden' : 'ok';
      melden(anders);
    } catch {
      setzeStatus('wartet');
    } finally {
      unterwegs = false;
      if (nochmal) { nochmal = false; setTimeout(abgleichen, 50); }
    }
  }

  function start(rueckruf, startwerte) {
    melden = rueckruf;
    const alt = hole('daten');
    daten = new Map(Object.entries(alt && Object.keys(alt).length ? alt : startwerte));
    offen = Array.isArray(hole('offen')) && gemeinsam() ? hole('offen') : [];
    code = hole('code') || '';
    if (!gemeinsam()) {
      global.addEventListener('storage', (e) => {
        if (e.key !== PRAEFIX + 'daten' || !e.newValue) return;
        daten = new Map(Object.entries(JSON.parse(e.newValue)));
        melden(true);
      });
      return;
    }
    status = code ? 'laden' : 'code';
    abgleichen();
    setInterval(() => { if (!document.hidden) abgleichen(); }, TAKT);
    document.addEventListener('visibilitychange', () => { if (!document.hidden) abgleichen(); });
    global.addEventListener('online', abgleichen);
  }

  function anmelden(neuerCode) {
    code = neuerCode.trim();
    lege('code', code);
    status = 'laden';
    melden(false);
    abgleichen();
  }

  /** Leeres Sheet mit den Daten dieses Geräts füllen. */
  function hochladen() {
    if (status !== 'leer') return;
    offen = [...daten].map(([k, v]) => ({ k, v }));
    status = 'laden';
    merke();
    melden(false);
    abgleichen();
  }

  /** Alles durch eine Sicherung ersetzen. */
  function ersetze(objekt) {
    const neu = Object.fromEntries([...daten.keys()].map((k) => [k, null]));
    setze({ ...neu, ...objekt });
  }

  global.Speicher = {
    start, setze, ersetze, anmelden, hochladen,
    get daten() { return daten; },
    get status() { return status; },
    get offen() { return offen.length; },
    get codeFalsch() { return codeFalsch; },
  };
})(window);
