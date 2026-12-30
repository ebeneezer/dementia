# Tranche 1 und 1.5 – Prüfstand bis 0.1.12

## Übergabe am 30. Dezember 2026

Build 1012 ist die letzte lokale Vorschau dieses Chats. [Web](https://dev.ts.mraus.de:4174/), [Android ARM64](https://dev.ts.mraus.de:4174/Dementia.apk) und [Mac Apple Silicon](https://dev.ts.mraus.de:4174/Dementia-Mac.zip) bleiben unter ihren festen Adressen erreichbar. Jeder Client hat weiterhin seinen eigenen lokalen Bestand. Tranche 2 wurde hier nicht begonnen.

Der [Programmstand](https://github.com/ebeneezer/dementia/commit/721b4628c1ca523dac61258181c627210482735a) liegt auf `ci/macos-tranche-1-5`. Der bestehende Arbeitsbaum auf Dev enthält daneben lokale Änderungen. Der GitHub-Zweig `main` enthält die App noch nicht.

### Funktionsprüfung

40 Chromium-Tests bestanden. 17 ausgewählte WebKit-Tests bestanden in zwei Durchgängen. Acht reguläre Rust-Tests, der separate Test mit vollem Dateisystem und der Austausch beider Dokumentversionen zwischen Rust und WebAssembly bestanden. Die Aufzeichnungen liegen auf Dev unter `artifacts/Tranche-1-Build-1012/`. Playwright hat die Abläufe mit künstlichen Pausen aufgenommen. Die Zeiten sind keine Messung der Reaktionsgeschwindigkeit.

| Karte | Ergebnis in Build 1012 |
|---|---|
| D-00 | Gegenprobe im Testordner „Dementia UX“ mit Chromium 161.0.8219.4, Deutsch, Dunkelmodus, Titel als Anfangsstil und automatischer Checklisten-Sortierung. Desktop 1180 × 760 und Touchsimulation 390 × 844. Die Zwischenstände stehen in `Desktop.json` und `Touch.json`. [Vergleich mit der Mac-Referenz](../APPLE-NOTIZEN-VERGLEICH.md#nachprüfung-am-30-dezember-2026). |
| D-01 | Eingabe sofort in Zeile 1. Nach „Einkauf Samstag“ steht der Cursor an Position 15, nach Eingabe in Zeile 2 an Position 0. Titeländerung, Zähler und Verlassen einer leeren Notiz separat geprüft. |
| D-02 | Nach Listenende normaler Absatz an Position 0. „Brot“ rückt unter „Butter“. Der Cursor bleibt hinter „Butter“. |
| D-03 | Rückgängig stellt „Kaffee“ einschließlich Wortauswahl wieder her. Die Kopie von „Milch“ lässt sich unabhängig bearbeiten. Mehrzeiliges Einfügen und simulierte Korrektur von „Apfel“ zu „Äpfel“ mit sofortiger Fortsetzung „ und Birnen“ bestanden. |
| D-04 | „Einkauf Samstag“ in beiden Ansichten nach zwei Offline-Starts über „Milch“ und „Äpfel“ gefunden. Eine Notiz, drei Listeneinträge, ein gesetztes Häkchen, eine Ergänzung. Auf der HTTPS-Vorschau blieben beim Wechsel von 1009 auf 1012 Farbe und Marker erhalten. Schriftart, Größe und ausgeblendete Datumsgruppen blieben nach Offline-Neustart erhalten. |
| D-05 | Bei Listenfokus blaue, bei Editorfokus graue Auswahl. Rückweg in langer Liste geprüft. Vier verschiedene Zeitabschnitte über die Zeitumstellung hinweg getestet. Ausblenden der Gruppen lässt Reihenfolge und einzelne Datumsangaben unverändert. |
| D-10 | Standard, Serif und Mono sowie vier relative Schriftgrößen. „Projekt“ mit zwei Überschriftenebenen, fettem blauem Satz, einklappbarem Abschnitt, Suchtreffer im Abschnitt und nummerierter Unterliste. Auswahl und Weiterschreiben in einer Tabellenzelle bei 320 Pixel Breite geprüft. |
| D-11 | Im selben Ablauf die 2×2-Tabelle gefüllt, Zeilen und Spalten ergänzt, bewegt und gelöscht. Unter der Tabelle weitergeschrieben. Desktop mit Auswahl vor Menü, Touch mit einem Tippen. |
| D-22 lokal | Unterordner in der Seitenleiste angelegt, umbenannt und verschoben. Kopie der angehefteten Notiz im Unterordner bearbeitet und per Papierkorb wiederhergestellt. Offline nur in der Kopie „Unterschrift der Kopie“. Titelanfang nach Duplizieren und Verschieben per Ziehen separat geprüft. |

**Editorentscheidung für die lokale Fassung**

Tiptap und ProseMirror bleiben im Einsatz. Auswahl, Rückgängig, Tabellen, der Wechsel zur Formatpalette und die Eingabe während der Sicherung funktionierten in den geprüften Abläufen. Echte Tastaturkorrekturen und die Auswahlgriffe auf den Geräten bleiben für die endgültige Entscheidung offen.

**Speicherfehler**

Ein privates Linux-Dateisystem mit 1 MiB meldete tatsächlich „Speicher voll“. Nach dem fehlgeschlagenen Schreibversuch war Revision 1 vollständig lesbar. Nach Freigabe und Wiederholung enthielt Revision 2 die zusätzliche Zeile „Zitronen“ genau einmal. Im [Chromium-Test](../tests/notes.spec.ts) wurde das echte Kontingent eines isolierten Profils vor dem erneuten Öffnen auf ein Byte begrenzt. Die Eingabe blieb neben der Warnung im Editor. Ein zweiter Tab zeigte weiterhin den letzten gesicherten Stand. Nach Freigabe, erneutem Speichern und Neuladen war die Ergänzung genau einmal vorhanden.

### Geräte und offene Abnahme

Der [Mac-Lauf mit Xcode 26.6](https://github.com/ebeneezer/dementia/actions/runs/52650582864) bestätigte den Start, Schlüsselbundzugriff, erste Ordnerdatei und einen zweiten Start mit unveränderter Datei. Das heruntergeladene ZIP stimmt mit dem Artefakt überein. Developer ID und Notarisierung bleiben zurückgestellt. Bei der APK wurden Kennung, Buildnummer, ARM64, dieselbe Signatur wie in Build 1009 und die ausgelieferten Programmdateien geprüft.

Die bisherigen positiven Rückmeldungen zu Web, Offlinebetrieb, Android und Mac bleiben dokumentiert. Die formale Abnahme erfordert noch den zusammenhängenden Apple-Vergleich auf Mac und iPhone sowie die vollständigen Läufe ohne Einweisung, einschließlich Gboard und Samsung-Tastatur. Es war kein Mobilgerät angeschlossen. Die Browserläufe mit WebKit ersetzen keinen Test der nativen Mac-Bedienung. Die Karten bleiben bis zur jeweiligen Abnahme offen.

## Frühere Prüfungen

Am 29. Dezember 2026 liefen die Prüfungen auf dem Linux-Entwicklungshost mit Rust 1.100.1, Node.js 20.19.2, Playwright 1.66.1 und Chromium 161.0.8219.4. Der [Alltagstest](../IMPLEMENTIERUNGSPLAN.md#alltagstest-auf-allen-drei-clients) ist technisch im Browser durchspielbar. Die Abnahme mit der [Apple-Referenz](../APPLE-NOTIZEN-VERGLEICH.md) steht aus.

## Mac-Symbol mit dunkelgrauem Verlauf – 0.1.10

Build 1010 ändert die Darstellung des Mac-Symbols. Die Web- und Android-Vorschau bleiben bei Build 1009. Das Originalbild ist bytegenau erhalten. Im [Icon-Composer-Dokument](../src-tauri/icons/Dementia.icon/icon.json) liegt es über einem neutralen, zum Rand hin dunkler werdenden Verlauf. Die sichtbaren 742 Pixel der 1024-Pixel-Vorlage werden um den Faktor 1,104043 skaliert und zentriert. Damit belegt der Zettel rechnerisch 80 % der Kachelhöhe.

Der [Mac-Lauf mit Xcode 26.6](https://github.com/ebeneezer/dementia/actions/runs/52605139565) hat das Symbol der gebauten App über AppKit und beide Vorschauen von Icon Composer [vermessen](../scripts/check-macos-icon.swift). Die Messung bezieht sich auf die undurchsichtige Kachel ohne äußeren transparenten Rand.

| Ansicht | Zettel / Kachel | Anteil | Mittlerer Grauwert (Median) |
|---|---:|---:|---:|
| Finder über AppKit | 164 / 206 px | 79,6 % | 52 von 255 |
| Icon Composer, Standard | 204 / 256 px | 79,7 % | 53 von 255 |
| Icon Composer, Dunkel | 204 / 256 px | 79,7 % | 53 von 255 |

Die Signatur, der App-Start, der Schlüsselbund-Eintrag und die erste Ordnerdatei wurden erfolgreich geprüft. Das ZIP von der Vorschau stimmt bytegenau mit dem Mac-Artefakt überein. Das Paket enthält den neuen Symbolkatalog und das bisherige Symbol für ältere Systeme. Der optische Vergleich im Dock auf dem Testgerät steht noch aus.

## Schriftfarbe und Listen – 0.1.9

Build 1009 enthält die Schriftfarben aus Build 1008 und die drei ausgeschriebenen Listenarten unter **Aa**. Die Schriftfarbe gilt für den Text im Editor einschließlich der Titelzeile und der Tabellenzellen. Die Listenansicht bleibt unverändert.

- Alle 32 Chromium- und acht Rust-Tests bestanden. Rust und WebAssembly konnten die Testdaten beider Dokumentversionen gegenseitig lesen.
- Bei einem Test in der schmalen WebKit-Ansicht landete die erste Eingabe nach dem Schließen der Formatpalette unter der leeren nummerierten Zeile. Der Editor stellt die Auswahl jetzt sofort wieder her. Anschließend bestanden sieben WebKit-Tests dreimal hintereinander. Die Prüfung der Mac-Kürzel im Browser verwendet eine simulierte Mac-Tastaturbelegung.
- In der HTTPS-Vorschau blieb beim Wechsel von Build 1007 auf 1009 der vorhandene Marker erhalten. Alle sieben Schriftfarben ließen sich wechseln. Eine offline begonnene nummerierte Liste behielt beim erneuten Öffnen Nummerierung, Schriftfarbe und Marker.
- Die vom Vorschau-Server geladene Android-APK trägt den Versionscode 1009 und dieselbe Signatur wie Build 1007. Die eingebetteten Dateien des Editors stimmen anhand ihrer Dateinamen mit der Web-Vorschau überein. Der Gerätetest steht aus.
- Der [Mac-Lauf mit Xcode 26.6](https://github.com/ebeneezer/dementia/actions/runs/52602047727) bestätigte Signatur, Start, Schlüsselbund und die erste Ordnerdatei. Das über die Vorschau geladene ZIP für Apple Silicon entsprach bytegenau dem geprüften Artefakt. Die Bedienung mit einer echten Mac-Tastatur bleibt zu prüfen.

### Mac-Symbol im Dock – Befund zu Build 1009

Auf dem Mac ließ sich die App öffnen. Die Dock-Aufnahme zeigt hinter dem Notizzettel eine hellgraue Kachel mit Verlauf. Bei Skydive sieht die Fläche ähnlich aus. Dessen App-Paket wurde nicht untersucht.

Die Datei `Dementia.app/Contents/Resources/icon.icns` im ausgelieferten ZIP stimmt bytegenau mit `src-tauri/icons/icon.icns` überein. Alle zehn Größenvarianten enthalten Transparenz. Bei 1024 × 1024 Pixeln sind 70,1 % der Pixel vollständig transparent. Das Motiv belegt ab halber Deckkraft 72,5 % der Bildhöhe, im Dock nur etwa 60 % der Kachelhöhe. Die graue Fläche fehlt im Original und im App-Paket. Dieses enthält nur das klassische Symbol. [Apple beschreibt die automatische Aufteilung von Bitmap-Symbolen und die Maskierung](https://developer.apple.com/design/human-interface-guidelines/app-icons).

**Gestaltung für den Mac** – Auf dem hellgrauen Hintergrund ist der cremefarbene Zettel im Dock kaum zu erkennen. Der Kontrast hat Vorrang. Schon in der bisherigen Größe soll die gesamte Kontur einschließlich der oberen Papierschlaufe klar erkennbar sein. Ziel ist ein möglichst frei stehender Notizzettel. Falls macOS eine Kachel zeigt, soll der Hintergrund neutral dunkelgrau sein, in der Mitte etwas heller und zum Rand hin sanft dunkler. Anschließend das Originalmotiv proportional vergrößern und optisch zentrieren. Form und Farben bleiben erhalten.

**Prüfung** – Das Motiv als eigene Ebene in [Icon Composer](https://developer.apple.com/icon-composer/) einsetzen. Der sichtbare Zettel soll 80 % der Kachelhöhe im Dock einnehmen, gemessen von der oberen Papierschlaufe bis zur unteren Spitze. Das entspricht einer Vergrößerung um rund ein Drittel gegenüber der Aufnahme. Bei gleicher Dock-Größe mit den Nachbarsymbolen vergleichen und darauf achten, dass die Kontur vollständig sichtbar bleibt. Standard- und Dunkelvariante auch im Finder und in Spotlight prüfen. Eine völlig freie Silhouette lässt sich über die Transparenz des Bildes allein nicht sicherstellen.

## Buildanzeige – 0.1.7

Die Notizenübersicht zeigt links unten die gemeinsame Buildnummer. Alle 26 Chromium- und sieben Rust-Tests bestanden. Die HTTPS-Vorschau zeigte auch nach einem Offline-Neustart bei 320, 390 und 1180 Pixeln Breite „Build 1007“. Der [Test der schmalen Ansicht](../tests/notes.spec.ts) prüft den Abstand zu Notizzähler und Schaltfläche. Die heruntergeladene Android-APK trägt den Versionscode 1007 und dieselbe Signatur wie Build 1006.

Der [Mac-Lauf mit Xcode 26.6](https://github.com/ebeneezer/dementia/actions/runs/52598991253) bestätigte den Start der Apple-Silicon-App, ihre Signatur, den Schlüsselbund-Eintrag und die erste Ordnerdatei. Das über die Vorschau heruntergeladene ZIP stimmte bytegenau mit dem GitHub-Artefakt überein. Die manuelle Prüfung der Buildanzeige auf Android und macOS steht noch aus.

### Offener Praxistest auf dem Mac

1. Die Mac-App öffnen und die Buildnummer in der Notizenliste prüfen. Einen Satz markieren und über **Aa** formatieren. Beim Schließen der Palette die Auswahl kontrollieren.
2. In einer 2×2-Tabelle mit Tab von Zelle zu Zelle springen. Eine Spalte verschieben, eine Zeile ergänzen und unter der Tabelle weiterschreiben.
3. Die Notiz duplizieren und nur die Kopie ändern. Die Kopie in einem Unterordner über den Papierkorb wiederherstellen. Mit ⌘Q beenden, offline neu starten und beide Fassungen prüfen.

## Papierkorb auf Android und im Web – 0.1.6

D-22. In der mobilen Ansicht von 0.1.5 blieb ein gelöschter leerer Ordner beim Neustart erhalten. Der Zähler zeigte trotzdem 0 und die Suche im Papierkorb blendete ihn aus. In 0.1.6 bleibt die Ordnerübersicht nach dem Löschen geöffnet. Die Anzahl entspricht den sichtbaren Ordner- und Notizeinträgen, die Suche berücksichtigt Ordnernamen.

Der [Touchtest](../tests/library.spec.ts) prüft langes Drücken, Offline-Neustart, Suche und Wiederherstellung. Alle 25 Chromium- und sieben Rust-Tests bestanden. Auch der Wechsel von 0.1.5 zu 0.1.6 mit einem bereits gelöschten Ordner gelang im Browser. Der HTTPS-Download der ARM64-APK (Build 1006) entspricht der gebauten Datei und hat dieselbe Signatur wie Build 1005.

**Android-Gerätetest bestanden.** Nach der Korrektur des Papierkorbs bestätigte der Anwender, dass alle von ihm getesteten Funktionen unter Android mit Version 0.1.6 funktionieren.

## Tranche 1.5 – Vorschau 0.1.5

Am 29. Dezember 2026 waren die ersten Webtests einschließlich Offline-Betrieb bestätigt. Der Android-Gerätetest mit 0.1.1 zeigte die Werkzeugleiste bei geöffneter Tastatur vollständig. Der Anwender bestätigte auch die Darstellung und Bedienung der Tabellen in 0.1.5. Der manuelle Test der Mac-App steht noch aus.

| Bereich | Ergebnis |
|---|---|
| Web | Alle 24 Chromium-Tests bestanden. Sieben der neuen [Tests](../tests/library.spec.ts) liefen zusätzlich in WebKit auf Linux. Der Touchtest mit langem Druck und Formatpalette nutzt das Chromium-Protokoll. |
| D-10 | Markierte Textstelle fett, kursiv, unterstrichen, durchgestrichen und farbig hervorgehoben. Einklappen und Suche nach Offline-Neustart, verschachtelte Nummerierung und Listentypen geprüft. |
| D-11 | 2×2-Tabelle ausgefüllt, Zeilen und Spalten hinzugefügt, verschoben und entfernt, unter der Tabelle weitergeschrieben. Auf der HTTPS-Vorschau blieb eine fett formatierte Zelle nach dem Offline-Neuladen erhalten. |
| D-22, lokal | Umbenennen, Anheften, Duplizieren, Verschieben, Papierkorb, Wiederherstellen und bestätigtes Löschen geprüft. Gegenläufige Verschiebevorgänge aus zwei Tabs erzeugten keinen Zyklus. Versionsverlauf und Wiederherstellung auf einem anderen Gerät sind offen. |
| Datenformat | Sieben Rust-Tests und Austausch Rust ↔ WebAssembly mit Dokumentformat 1 und 2 bestanden. Eine mit der alten Web-App gespeicherte Checkliste blieb beim Öffnen unverändert. Nach dem Formatieren wurde nur diese Notiz neu geschrieben. Häkchen und Fettdruck blieben beim erneuten Öffnen erhalten. |
| Android | ARM64-Debug-Build 1005. Der HTTPS-Download unter dem festen Pfad `/Dementia.apk` stimmte bytegenau mit der gebauten APK überein. Paketkennung und Signatur entsprechen Build 1001. |

## Mac-Build 0.1.5

Der [GitHub-Lauf mit Xcode 26.6](https://github.com/ebeneezer/dementia/actions/runs/52531486974) hat auf einem Apple-Silicon-Runner den Rust-Kern getestet, die App gebaut, ihre Architektur und Ad-hoc-Signatur geprüft und die App gestartet. Der Starttest hat den Schlüsselbund-Eintrag und die erste Ordnerdatei im leeren Profil nachgewiesen. Das auf dem Vorschau-Server bereitgestellte ZIP stimmt mit dem SHA-256-Wert des Runners überein. Offen sind das manuelle Bearbeiten im nativen Fenster, die erneute Verwendung des Schlüsselbunds nach einem Update und die Abnahme auf einem persönlichen Mac. Der Testbuild ist nicht notarisiert.

## Tranche 1 – Ergebnisse aus dem Testbestand

| Karte | Geprüft | Noch offen |
|---|---|---|
| D-00 | Vorhandenen [Mac-Bericht](Apple-Notizen-UX-Analyse.md) ausgewertet. Für Dementia liegen zwei lokale Aufnahmen der automatisierten Browserläufe vor. | Den Skydive-Lauf auf dem Mac mit Version, Anfangsstil und Sortierung vervollständigen. Der iPhone-Lauf ist mangels Gerät zurückgestellt. |
| D-01 | Erster Start, leere Liste, Ordner anlegen, neue Notiz mit Fokus, Titel ändern, Zähler und Vorschau. Eine neue Notiz ohne Eingabe verschwindet beim Zurückgehen. | Verhalten leerer Notizen, Bildschirmtastatur und erster Fokus am Gerät vergleichen. |
| D-02 | Listenstart mit Bindestrich und Leerzeichen, Fortsetzen und Beenden, zwei Checklistenpunkte, manuelle und automatische Sortierung. Rückgängig stellt das Häkchen zurück. | Die automatische Sortierung ist vorläufig voreingestellt. Reihenfolge und Cursor mit gleicher Einstellung prüfen. |
| D-03 | „Kaffee“ durch „Tee“ ersetzt, einmal rückgängig gemacht, „Milch“ als dritten Eintrag kopiert. Mehrzeiliges Einfügen und simulierte Texteingabe über einen Eingabemethoden-Editor bestanden. | Autokorrektur und Auswahlgriffe auf echten Geräten prüfen. Tiptap bleibt bis dahin Kandidat. |
| D-04 | Zwei Offline-Starts mit Suche nach „Milch“ und „Äpfel“, Schließen direkt nach dem Abhaken und nach der letzten Taste, parallele Tabs, simuliertes Speicherlimit, Neustart nach Abbruch eines nativen Schreibvorgangs und Austausch Rust ↔ WebAssembly. | Echten Speichermangel und Systemschlüsselspeicher auf Mac und Android prüfen. |
| D-05 | Bei 15 Notizen blieb die Liste im schmalen Fenster nach Öffnen und Ändern auf dem vorherigen Bildausschnitt. Die Auswahl folgte der geänderten Notiz beim Umsortieren. Auch den Rückweg zur Ordneransicht geprüft. | Übergänge, Gesten und Alltagstest ohne Einweisung am Gerät. |

## Nachweise und Grenzen

### Nachtest der Android-Vorschau 0.1.1

Die beiden zusätzlichen Touchtests prüfen die Position der Werkzeugleiste bei wechselnder Tastaturhöhe und bei verschobenem sichtbarem Browserbereich. In Chromium bestanden alle 16 Tests. Beim Verkleinern der Ansicht blieb die Schreibposition in einer langen Notiz sichtbar, nach dem Antippen der Checkliste ließ sich an derselben Stelle weiterschreiben. Die Tastatur wurde durch Größenänderungen simuliert.

Die per QR-Code heruntergeladene ARM64-APK (Build 1001) stimmt mit dem lokalen Build überein. Signatur und Paketkennung stimmen mit 0.1.0 überein. Alle zehn normalen und runden Symbolvarianten in der APK haben transparente Ränder. Auf dem Gerät bleiben die Darstellung im Launcher und die Position der Leiste direkt über der Wortvorschlagszeile bei ein- und ausgeblendeter Tastatur zu prüfen.

### Erste Vorschau 0.1.0

- **Web** – Vierzehn [Browserprüfungen](../tests/notes.spec.ts) in Chromium bestanden. Die lokale Aufnahme `Desktop.webm` zeigt den Ablauf bei 1180 × 760 im Dunkelmodus. `Touch.webm` verwendet 390 × 844 mit Touch-Emulation. Die Eingaben sind skriptgesteuert. Die Aufnahmen liegen im lokalen Verzeichnis `artifacts/`.
- **HTTPS über Tailscale** – In Chromium auf dem Entwicklungshost blockierte ein unbekanntes Testzertifikat die Registrierung des Service Workers. Nach dem Schließen des Hinweises ließ sich eine Notiz speichern und bei bestehender Verbindung erneut öffnen. In einem separaten Profil mit explizitem Vertrauen für das Serverzertifikat gelangen der Offline-Start in einem neuen Tab und die Suche nach „Milch“. Die Prüfung auf dem Mac steht aus.
- **Abbruch** – Beim sofortigen Schließen fehlte zunächst in sechs von sechs Browserläufen das letzte Häkchen. Die Web-App übergibt die verschlüsselte Änderung jetzt noch im Eingabeereignis an IndexedDB. Der Austausch des alten Datensatzes und das Einfügen des neuen laufen in einer Transaktion. Schließen nach dem Abhaken und Schließen nach dem letzten Zeichen bestanden anschließend jeweils vier Wiederholungen und den Gesamtlauf. Der Test für fehlenden Speicher löst gezielt einen `QuotaExceededError` aus.
- **Rust** – Fünf Tests bestanden. Beim [Abbruch im Kindprozess](../crates/core/src/disk.rs) blieb vor dem Ersetzen der Datei Revision 1 erhalten. Nach dem bestätigten Speichern war Revision 2 lesbar. Die [Testnotiz](../crates/core/tests/einkauf.json) ließ sich mit demselben Testschlüssel in [beiden Richtungen](../tests/interop.mjs) öffnen.
- **D-08** – Der [lokale Versuch](../crates/core/tests/records.rs) kombiniert „Tee“ und das Häkchen bei „Brot“ bei unveränderter Zeilenfolge. Für verschobene, gelöschte oder neu eingefügte Zeilen reicht die Zuordnung über die Position allein nicht aus. Vor der Synchronisation sind stabile Zeilenidentitäten oder eine gleichwertige Zuordnung zu prüfen.
- **Android** – Debug-APK für ARM64 mit SDK 36, NDK r30 und JDK 21 gebaut. Signatur und Paketinhalt geprüft. Für Gboard und Samsung-Tastatur war kein Android-Gerät über ADB verbunden.
- **macOS** – Rust-Code für `aarch64-apple-darwin` auf Linux mit Cargo und Clippy geprüft. Build, Start und Schlüsselbundzugriff auf dem Mac stehen aus.
