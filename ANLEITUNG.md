# Varroa-Kalibrierung - Einrichtung und Bedienung

Die App sammelt geprüfte Windelfotos und misst, ob die automatische Milbenzählung mit mehr Daten besser wird. Sie läuft als PWA (Web-App, die man wie eine App auf dem Handy installieren kann) auf GitHub Pages:
https://steph770.github.io/VarroaKalibrierung/

**Wo liegen die Daten?** Nur im Browser des jeweiligen Geräts (IndexedDB, eine kleine Datenbank im Browser). Es gibt keinen Server und kein Konto. Mitwirkende tauschen ihre Fotos und Prüfungen über Export-Dateien aus, z. B. in einem freigegebenen pCloud-Ordner. Beim Import werden die Daten **zusammengeführt**, nicht überschrieben.

---

## 1. Installieren (jede Person, einmalig)

1. Den Link oben am Handy öffnen.
2. **iPhone (Safari):** Teilen → „Zum Home-Bildschirm“. Die App danach **immer über das Symbol auf dem Home-Bildschirm** öffnen. Wichtig: Im normalen Safari-Tab löscht Apple die gespeicherten Daten, wenn die Seite 7 Tage nicht benutzt wurde. Die installierte App ist davon ausgenommen.
3. **Android (Chrome):** Menü ⋮ → „App installieren“ bzw. „Zum Startbildschirm hinzufügen“.
4. Beim ersten Start ein **Kürzel** eintragen (z. B. ST, WO). Es erscheint bei den eigenen Prüfungen, nach dem Austausch auch bei den anderen.

## 2. Austausch über pCloud

Einmalig: Stephan legt in pCloud einen Ordner an (z. B. „Varroa-Austausch“) und teilt ihn mit Wolfgang (Ordner → Teilen → „Zum Ordner einladen“, Bearbeitungsrecht). Wolfgang braucht dafür ein kostenloses pCloud-Konto.

**Exportieren** (Mehr → Austausch mit anderen):
- **Änderungen exportieren:** nur Bilder, die seit dem eigenen letzten Export neu sind oder geändert wurden (mit Fotos). Für den Alltag.
- **Alles exportieren:** alle Bilder, Prüfungen und Modellversionen. Für den Anfang und im Zweifel.
- Am iPhone öffnet sich das Teilen-Menü: „In Dateien sichern“ → pCloud → Austausch-Ordner. Am Android-Handy landet die Datei unter „Downloads“; von dort in der pCloud-App in den Ordner hochladen.
- Dateiname: `varroa_<Kürzel>_<Datum>_<Uhrzeit>.zip`. Die Fotos sind enthalten, daher ca. 3-4 MB pro Bild.

**Importieren:** Die Dateien der anderen Person aus dem pCloud-Ordner wählen (mehrere auf einmal gehen). Danach zeigt die App einen Bericht:
- **neue Bilder** kommen dazu
- bei einem Bild, das es auf beiden Geräten gibt, gilt die **zuletzt geänderte Fassung**
- **gelöschte** Bilder werden auch auf dem anderen Gerät gelöscht
- Modellversionen und Kürzel werden ergänzt
- eine Datei zweimal zu importieren schadet nicht
- wurden geprüfte Bilder übernommen, rechnet die App das Zählmodell mit allen geprüften Bildern neu

Am einfachsten: nicht gleichzeitig dasselbe Bild prüfen. Wer ein Foto hochlädt, prüft es auch, und exportiert danach.

## 3. So läuft ein Run

1. **Hochladen:** Die App schätzt sofort mit dem aktuellen Modell, wie viele Milben auf der Windel liegen.
2. **Ausschnitte prüfen:** Die App zeigt große Ausschnitte (7 × 7 mm) mit einem Kreis in Milbengröße, sortiert nach ihrer **Konfidenz** (wie sicher sie ist, dass dort eine Milbe liegt). Unter jedem Ausschnitt: **✓ Milbe**, **✗ Keine** oder **Offen** (wenn du unsicher bist). Liegt die Milbe nicht genau im Kreis, tipp im Bild auf die Milbe, dann wandert der Kreis dorthin. Über **▾** kannst du optional angeben, was es sonst ist (Pollen, Wachs, Propolis, Bienenteil, Sonstiges).
   - **Abfragegrenze:** Abgefragt wird alles oberhalb einer Konfidenz, unter der bisher höchstens 5 % der bestätigten Milben lagen. Am Anfang fragt die App deshalb viel, mit besserem Modell immer weniger.
   - **Stichprobe:** Am Ende kommen 20 zufällige Kacheln unterhalb der Grenze. Sie zeigen, ob dort noch Milben versteckt sind.
3. **Nachtragen (optional):** Milben antippen, die nicht abgefragt wurden.
4. **Abschluss:** Optional „Ich habe alle Milben markiert“ ankreuzen (nur dann wird der Zählfehler berechnet) und abschließen.

Danach lernt das Modell aus dem Run und schätzt das nächste Foto mit der neuen Version. Jedes Bild ist also **zuerst Test, dann Training**. Die Statistik vergleicht jede Schätzung mit dem, was beim Prüfen sicher markiert wurde.

## 4. Gute Fotos und Maßstab

- Kamera auf **4:3**, höchste Auflösung, JPEG, kein Digitalzoom (beim iPhone im 16:9-Format gehen Pixel verloren)
- ein **Maßband oder Lineal** flach und gerade auf die Windel legen, waagrecht oder senkrecht im Bild, möglichst über die ganze Bildbreite
- Bildausschnitt etwa **15 cm breit**, senkrecht von oben, gleichmäßiges Licht ohne harte Schatten

Beim Hochladen ist „Maßband im Bild (automatisch erkennen)“ voreingestellt. Die App sucht die Striche des Maßbands und misst ihren Abstand in Pixeln (über eine Frequenzanalyse, die FFT: sie findet das sich regelmäßig wiederholende Muster der Striche, ähnlich wie ein Stimmgerät die Tonhöhe findet).
- **Abstand der feinsten Striche** wählen: 1 mm oder 0,5 mm. Neben jeder Wahl steht, wie groß das Foto dann wäre; das hilft beim Entscheiden. Die Wahl wird für das nächste Foto gemerkt.
- **Kontrollbalken prüfen:** Der grüne Balken ist 5 cm lang (bei kurzen Maßbändern weniger). Hineinzoomen: Die grünen Striche müssen auf den Strichen des Maßbands liegen, und der Balken muss so lang sein wie angegeben. Wenn nicht, den anderen Strichabstand wählen.
- **Rot schraffiert** ist das Maßband selbst. Dort sucht die App keine Milben.
- Findet die App kein Maßband: „Maßband im Bild (zwei Marken antippen)“ oder „Fotobreite“ wählen.

Die App rechnet daraus die Auflösung in px/mm. Unter der **Mindestauflösung von 15 px/mm** (einstellbar in `config.js`) warnt sie und lädt nur nach ausdrücklichem „trotzdem“ hoch.

## 5. Gut zu wissen

- **Datensicherung:** Die Export-Dateien in pCloud sind zugleich die Sicherung. Geht ein Handy verloren, die App neu installieren, dasselbe Kürzel eintragen und alle Dateien aus dem Ordner importieren.
- **Speicherplatz:** Mehr → „Belegt“ zeigt, wie viel die App auf dem Gerät belegt (pro Foto ca. 3-4 MB).
- **Rechte:** Jede Person kann auf ihrem Gerät alles: prüfen, zurücksetzen, löschen. Gelöschte Bilder verschwinden beim nächsten Austausch auch beim anderen.
- **Datenschutz:** Gespeichert werden nur Kürzel, keine Namen oder E-Mail-Adressen. Die Fotos verlassen das Gerät nur über die Export-Datei. Die Ortsdaten (GPS) in den Fotos werden derzeit **nicht** entfernt; das spielt keine Rolle, solange nur ihr beide die Dateien seht.
- **Supabase:** Die frühere gemeinsame Datenbank wird nicht mehr genutzt. Die App kann sie weiterhin verwenden, wenn in `config.js` Adresse und Schlüssel eingetragen werden (Einrichtung siehe `supabase/setup.sql`).

## Aufbau (für später)

| Datei | Zweck |
|---|---|
| `js/detect.js` | Kandidatensuche (dunkle, kompakte Flecken in Milbengröße) und 15 Merkmale je Fleck |
| `js/model.js` | Klassifikator (logistische Regression), Abgleich mit den Prüfungen, Kennzahlen |
| `js/ruler.js` | automatische Maßband-Erkennung (FFT der Strichabstände) |
| `js/sync.js`, `js/zip.js` | Export und Import mit Zusammenführen, ZIP-Format |
| `js/review.js` | Prüfablauf: Kacheln, Nachtragen, Abschluss |
| `js/stats.js` | Statistikseite |
| `js/store-local.js`, `js/store-supabase.js` | Speicher auf dem Gerät bzw. (optional) gemeinsam |
| `seed/` | Startdaten für die ersten Fotos und Startregel v0 |
