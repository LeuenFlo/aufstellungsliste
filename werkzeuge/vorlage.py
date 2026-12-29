#!/usr/bin/env python3
"""Baut aus der Showinfo-Vorlage (.docx) die Datei vorlage.js für die Webseite.

    python3 -I werkzeuge/vorlage.py Pfad/zur/Vorlage.docx

Die Webseite ist öffentlich. Darum werden die Kontaktangaben der Fusszeile durch Platzhalter ersetzt
(sie stehen im Google Sheet unter opt/fusszeile) und Autorennamen sowie Dateipfade entfernt.
"""
import base64, io, pathlib, re, sys, zipfile

quelle = zipfile.ZipFile(sys.argv[1])
teile = {n: quelle.read(n) for n in quelle.namelist() if not n.endswith('/')}
text = lambda s: ''.join(re.findall(r'<w:t(?: [^>]*)?>([^<]*)</w:t>', s))


def aendere(name, funktion):
    if name in teile:
        teile[name] = funktion(teile[name].decode('utf-8')).encode('utf-8')


def fuss(s):
    nr = 0

    def absatz(m):
        nonlocal nr
        p = m.group(0)
        if not text(p).strip():
            return p
        nr += 1
        ppr = (re.search(r'<w:pPr>.*?</w:pPr>', p, re.S) or [''])[0]
        rpr = '<w:rPr><w:rFonts w:cstheme="minorHAnsi"/>%s<w:lang w:val="de-CH"/></w:rPr>'
        lauf = lambda t, fett='': f'<w:r>{rpr % fett}<w:t xml:space="preserve">{t}</w:t></w:r>'
        return '<w:p>' + ppr + (lauf('CLIFFHANGERS', '<w:b/>') if nr == 1 else '') + lauf('{{KONTAKT%d}}' % nr) + '</w:p>'

    s = re.sub(r'<w:p[ >].*?</w:p>', absatz, s, flags=re.S)
    assert nr == 2, f'Fusszeile hat {nr} statt 2 Zeilen'
    return s


aendere('word/footer1.xml', fuss)
aendere('docProps/core.xml', lambda s: re.sub(r'(<(dc:creator|cp:lastModifiedBy|dc:title)>)[^<]*', r'\1', s))
aendere('word/settings.xml', lambda s: re.sub(r'<w:attachedTemplate [^>]*/>', '', s))
aendere('word/_rels/settings.xml.rels', lambda s: re.sub(r'<Relationship [^>]*attachedTemplate[^>]*/>', '', s))

for name, inhalt in teile.items():
    if name.endswith(('.xml', '.rels')):
        s = inhalt.decode('utf-8')
        sichtbar = text(s)
        if re.search(r'[\w.]+@[\w-]+\.\w', s) or re.search(r'\b0\d\d \d{3} \d\d \d\d\b', sichtbar) or 'file:///' in s:
            sys.exit(f'Abbruch: In {name} stehen noch Kontaktangaben oder Dateipfade.')

aus = io.BytesIO()
with zipfile.ZipFile(aus, 'w', zipfile.ZIP_DEFLATED) as z:
    for name, inhalt in teile.items():
        z.writestr(zipfile.ZipInfo(name, (1980, 1, 1, 0, 0, 0)), inhalt, zipfile.ZIP_DEFLATED)
ziel = pathlib.Path(__file__).resolve().parent.parent / 'vorlage.js'
ziel.write_text("// Erzeugt mit werkzeuge/vorlage.py, nicht von Hand ändern.\nwindow.WORD_VORLAGE = '" + base64.b64encode(aus.getvalue()).decode() + "';\n")
print(ziel, ziel.stat().st_size)
