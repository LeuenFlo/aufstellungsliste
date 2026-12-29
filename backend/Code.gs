/**
 * Backend der Aufstellungsliste: speichert alles im Google Sheet, zu dem dieses Skript gehört.
 * Einrichtung: siehe README.md
 */

// Hier euren eigenen Teamcode eintragen (mindestens 8 Zeichen).
// Nur in Apps Script ändern, nicht in GitHub!
const TEAMCODE = 'HIER-EIGENEN-CODE-EINTRAGEN';

const BLATT = 'Daten';
const SCHLUESSEL = /^(person|da|stueck|stimme|ablauf|aend|opt)\/[^\n]{1,200}$/;

function doGet() {
  return antwort_({ ok: true, info: 'Das Backend der Aufstellungsliste läuft.' });
}

/** Anfrage: {code, ops: [{k, v}]} – v = null löscht. Antwort: immer der ganze aktuelle Stand. */
function doPost(e) {
  try {
    const anfrage = JSON.parse(e.postData.contents);
    if (TEAMCODE === 'HIER-EIGENEN-CODE-EINTRAGEN' || TEAMCODE.length < 8) {
      return antwort_({ ok: false, fehler: 'einrichtung' });
    }
    if (String(anfrage.code) !== TEAMCODE) {
      Utilities.sleep(1000); // bremst Ausprobieren
      return antwort_({ ok: false, fehler: 'code' });
    }
    const ops = Array.isArray(anfrage.ops) ? anfrage.ops : [];
    if (!ops.length) return antwort_({ ok: true, daten: lies_(blatt_()) });

    // Nur eine Person schreibt gleichzeitig; jede Änderung betrifft nur ihre eigene Zeile.
    const sperre = LockService.getScriptLock();
    sperre.waitLock(20000);
    try {
      const blatt = blatt_();
      const daten = schreibe_(blatt, ops);
      SpreadsheetApp.flush();
      return antwort_({ ok: true, daten: daten });
    } finally {
      sperre.releaseLock();
    }
  } catch (fehler) {
    return antwort_({ ok: false, fehler: 'server', info: String(fehler) });
  }
}

function blatt_() {
  const datei = SpreadsheetApp.getActiveSpreadsheet();
  let blatt = datei.getSheetByName(BLATT);
  if (!blatt) {
    blatt = datei.insertSheet(BLATT);
    blatt.getRange('A:C').setNumberFormat('@'); // alles als Text, nichts umdeuten
    blatt.getRange(1, 1, 1, 3).setValues([['Schlüssel', 'Wert', 'Geändert']]);
    blatt.setFrozenRows(1);
  }
  return blatt;
}

function zeilen_(blatt) {
  const letzte = blatt.getLastRow();
  return letzte < 2 ? [] : blatt.getRange(2, 1, letzte - 1, 3).getValues();
}

function alsObjekt_(zeilen) {
  const daten = {};
  zeilen.forEach(function (z) {
    if (!SCHLUESSEL.test(String(z[0]))) return;
    try {
      const roh = typeof z[1] === 'boolean' ? String(z[1]) : z[1];
      daten[String(z[0])] = JSON.parse(roh);
    } catch (x) { /* unlesbare Zeile überspringen */ }
  });
  return daten;
}

function lies_(blatt) {
  return alsObjekt_(zeilen_(blatt));
}

function schreibe_(blatt, ops) {
  const alt = zeilen_(blatt);
  const zeilen = new Map();
  alt.forEach(function (z) { if (String(z[0])) zeilen.set(String(z[0]), [String(z[0]), z[1], z[2]]); });
  const jetzt = new Date().toISOString();
  ops.slice(0, 5000).forEach(function (op) {
    if (!op || !SCHLUESSEL.test(String(op.k))) return;
    if (op.v === null || op.v === undefined) {
      zeilen.delete(String(op.k));
      return;
    }
    const wert = JSON.stringify(op.v);
    if (wert.length <= 5000) zeilen.set(String(op.k), [String(op.k), wert, jetzt]);
  });
  const neu = Array.from(zeilen.values());
  if (neu.length) {
    blatt.getRange(2, 1, neu.length, 3).setNumberFormat('@').setValues(neu);
  }
  if (alt.length > neu.length) {
    blatt.getRange(2 + neu.length, 1, alt.length - neu.length, 3).clearContent();
  }
  return alsObjekt_(neu);
}

function antwort_(objekt) {
  return ContentService.createTextOutput(JSON.stringify(objekt)).setMimeType(ContentService.MimeType.JSON);
}
