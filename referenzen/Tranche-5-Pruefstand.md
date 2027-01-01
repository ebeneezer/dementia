# Tranche 5 · OneNote und weitere Notizbestände importieren

## 1. Januar 2027 · Importkorrektur, weitere Quellen und Drag-and-drop

**[Build 5002 für Web, macOS, Android, iPhone/iPad und Windows](https://ebeneezer.github.io/dementia/)** · `node tests/downloads.mjs 5002` bestätigte die angezeigte Version, Dateinamen, Größen und SHA-256-Prüfsummen aller fünf Downloads sowie den Online- und Offline-Start der laufenden Web-App. Die Gegenprobe mit der erwarteten Version 4016 schlug bei der sichtbaren 5002 wie vorgesehen fehl.

### OneNote

Der Praxistest mit Build 5001 bestätigte den Import mehrerer Abschnitte. Bei einem weiteren Abschnitt brach der Leser wegen einer fehlenden Änderungszeit an einem Textbereich ab. Auch ein neutraler Dateiname führte zum selben Fehler. Die Meldung „gesperrt“ ließ fälschlich auf einen Kennwortschutz schließen.

- Die [Anpassung an onenote_parser](../public/onenote-source.txt) erlaubt genau diese fehlende Eigenschaft. Das Änderungsdatum der Seite bleibt erhalten. Der native Dateizugriff verwendet direkt den gewählten Betriebssystempfad. Leerzeichen, Pluszeichen, Umlaute und `#` bleiben im Namen erhalten.
- Die [Rust-Prüfung](../crates/onenote/tests/export.rs) und der [Test mit WebAssembly](../tests/onenote-portable.mjs) erzeugen den Sonderfall aus einer öffentlichen Beispieldatei. Dieselbe Datei scheiterte mit 5001 und gelang mit 5002. Der Test vergleicht Seiten, Anhänge und die Erkennung beim erneuten Import. Private Quelldateien sind weder Testdaten im Repository noch Teil der CI.
- Das [Paket aus 15 Abschnitten](../tests/onenote-batch.mjs) ergab in allen sechs Oberflächen 15 Ordner mit 22 Notizen. Die Wiederholung legte keine Kopien an. Debian 13 mit Chromium und WebKit, Geräte und native Dialoge simuliert.
- Beim direkten Web-Update mit dem abgewandelten Beispiel unter 15 Dateien blieben die 14 bereits übernommenen Ordner mit 21 Seiten erhalten. In zwei getrennten Durchgängen wurde entweder die fehlende Datei mit dem bisherigen Ziel oder die gesamte Auswahl mit dem vorgeschlagenen Ziel importiert. Nach dem Offline-Neustart lagen jeweils alle 22 Seiten in 15 Ordnern unter demselben Hauptordner. Die nächste Auswahl übersprang alle 22 Seiten.
- Die Dateiauswahl unterstützt keine Eingabe des OneNote-Kennworts. Für einen geschützten Abschnitt ist eine Kopie ohne Abschnittskennwort erforderlich. Den Zielordner nach dem Import bei Bedarf in Dementia sperren.

### Apple Notizen und Obsidian Importer

Die [Mac-App](../src-tauri/src/apple_notes.rs) liest Apple Notizen über die vom Obsidian Importer abgeleitete [Rust-Implementierung](../crates/apple-notes/src/lib.rs). Der Benutzer bestätigt den lokalen Gruppenordner. Die App öffnet eine private Momentaufnahme der Datenbank samt Schreibprotokoll schreibgeschützt. Auf APFS versucht sie zuerst, die Dateien zu klonen. Anhänge werden erst bei der Übernahme gelesen. Gesperrte Notizen bleiben außen vor. Eine Apple-Datenkopie aus dem Datenschutzportal ist ein eigener, noch offener Importweg.

Die übrigen [Dateikonverter](../src/importer/worker.js) nutzen den auf einen festen Quellstand gesetzten Obsidian Importer. Der Worker startet nur für diese Quellen. Er arbeitet im Speicher und endet nach der Konvertierung. Die Vorschau bleibt offline nutzbar. Für das Web stieg der Umfang aller Dateien im Offline-Speicher von 11,17 auf 13,41 MB. Bei einzeln mit gzip komprimierten Dateien stieg die Gesamtgröße von 4,02 auf 4,73 MB. Der HTML-Konverter benötigt mit seiner Bibliothek Defuddle rund 1,10 der 2,24 MB des Workers. Eine spätere Aufteilung nach Quellen könnte die beim Öffnen einer einzelnen Quelle auszuwertende JavaScript-Menge reduzieren. Die Offline-Kopie benötigt weiterhin alle Teile.

Der [Importtest](../tests/obsidian.mjs) prüfte die gemeinsame Vorschau mit Obsidian-Ordnern, Bildern, Aufgaben, Tabellen, ENEX, HTML, CSV, Google Keep, Notion, Bear, TextBundle, Apple Journal, Samsung Notes, Roam, Tomboy und Logseq. In den mobilen Simulationen liefen ENEX mit Wiederholung sowie Markdown mit einem Bild. Für Apple Notizen wurden eine synthetische Datenbank, ein gesperrter Eintrag, ein PDF und der erneute Import in WebKit geprüft. Der Test verzeichnete keine externen Seitenanfragen. Offen sind die Abnahme mit einer echten Apple-Bibliothek und die Systemdialoge auf physischen Geräten.

Im ersten macOS-Lauf scheiterten sechs synthetische Datenbanken beim Öffnen, während die Datenbank mit aktivem WAL lesbar war. Die Mac-App und die Tests unter Linux verwenden jetzt dieselbe SQLite-Version. Der Leser unterscheidet leere Journal-Kopfzeilen nach einem Commit von ausstehenden Wiederherstellungen. Ein zusätzlicher Test prüft beide Fälle und vergleicht den Inhalt des Originaljournals.

### Ordner und Notizen mit der Maus verschieben

Die [Tests](../tests/drag-drop.spec.ts) behandeln Unterbäume, die oberste Ebene, ausgeblendete Leisten, Aufklappen nach 550 ms, Suche, Sperren, Abbruch, fremde Daten und Touchbedienung. Alle sechs Fälle bestanden in Chromium und WebKit. Zusätzlich wurden mit dem nativen Rust-Speicher lokale Verschiebungen und mit simuliertem S3 der Abbruch und die Bestätigung einer Freigabe geprüft.

Die Hervorhebung wechselt nur am aktuellen Ziel. In Chromium unter Debian 13 mit simulierter Windows-Oberfläche, 500 sichtbaren Notizen und 100 Ordnern sank die Browser-Arbeitszeit für das Ziehen über 16 Ordner mit anschließendem Abbruch von 1 028–1 161 auf 287–317 ms. Je zwei Durchgänge mit 1,43–1,56 s und 1,11–1,14 s Gesamtdauer. Im separaten Leerlauf waren es jeweils 1 ms in einer Sekunde. Es gab keine HTTP-Anfrage und keinen Schreibzugriff.

### Plattformprüfungen mit Build 5002

- **Web** · 134 Playwright-Tests bestanden. Die Testnotiz blieb beim direkten Update von 5001 auf 5002 und von 4017 auf 5002 jeweils nach dem Offline-Neustart erhalten. Der lokale Testserver liefert auch die neue Textdatei mit dem Quellhinweis aus.
- **Android** · Lauf `53122304504` prüfte das Update im Android-15-Emulator. Die bestehende Notiz blieb erhalten. Im Flugmodus bestanden zwei Abschnitte mit Leerzeichen, Umlauten, Pluszeichen und Raute im Dateinamen sowie Tabellen, Bild, Handschrift und Word-Anhang. Die ARM64-APK verwendet dieselbe Signatur. `libdementia_app.so` enthält keine `.debug_info`-Sektion.
- **Windows** · Lauf `53121959829` prüfte Installer, Update, Schlüsselverlust, Bedienung und Medien in der installierten App.
- **macOS** · Im korrigierten Lauf `53122744546` bestanden alle zehn Apple-Notizen-Tests auf Apple Silicon und die 25 WebKit-Tests. Der zweite App-Start verwendete denselben Schlüsselbund und die unveränderte Ordnerdatei.
- **iPhone und iPad** · Lauf `53121957322` prüfte die ARM64-IPA und das erneute Öffnen der verschlüsselten Notiz im Simulator. Das Gerätepaket benötigt eine Signierung.

### Laufende Web-App

Bei der ersten Einzelveröffentlichung enthielt das Downloadpaket die Korrektur. Der Webserver lieferte noch 4017 aus, ein bestehendes Profil zeigte 4016. Der Web-Befehl installiert jetzt dasselbe geprüfte Archiv auch auf dem Webserver. Der [Browser-Test](../tests/web-live.mjs) prüft die tatsächlich sichtbare Buildnummer, eine neue lokale Testnotiz und den Offline-Neustart. Die [Abschlussprüfung](../tests/downloads.mjs) vergleicht die laufende App erneut mit der auf der Downloadseite genannten Version. [Regressionstests](../tests/test_downloads.py) decken veraltete Freigaben, alte Module für noch geöffnete Tabs und die Rücknahme bei einer abweichenden Worker-Datei oder einem fehlgeschlagenen Browsertest ab.

Der Wechsel von 4016 auf 5002 gelang lokal mit den archivierten Webdateien. Auf dem laufenden Server wechselte ein eigenes Chromium-Testprofil nach der Update-Meldung von 4017 auf 5002. Die Notiz war nach dem Schließen des Tabs, Wiederöffnen und Offline-Neustart vorhanden. Der Offline-Import der Beispieldatei mit Pluszeichen und fehlender Zeitangabe gelang im aktualisierten und in einem neuen Profil. Die HTTPS-Prüfung bestätigte die Startseite und alle 37 Dateien.

## 1. Januar 2027 · D-16 und D-17

**[Build 5001 für macOS, Web, Android, iPhone/iPad und Windows](https://ebeneezer.github.io/dementia/)** · Die öffentliche Downloadprüfung mit `node tests/downloads.mjs 5001` bestätigte bei allen fünf Paketen die angezeigte Nummer, den Dateinamen, die Größe und die SHA-256-Prüfsumme.

Über **Listenoptionen (…) → Notizen importieren … → Dateien öffnen …** lassen sich mehrere `.one`-Dateien aus demselben Ordner gemeinsam auswählen. Die Vorschau fasst alle Abschnitte zusammen. **Zurück** öffnet die Abschnittsauswahl. Einzeln geöffnete Pakete mit mehreren Abschnitten beginnen mit der Abschnittsauswahl. Erst **Importieren** legt Kopien an. Die OneNote-Quelle bleibt unverändert.

### Mehrfachauswahl

Der [Test mit 15 Abschnitten](../tests/onenote-batch.mjs) importierte 22 Seiten aus 15 verschiedenen öffentlichen Beispieldateien (2,45 MB). Unter „Gemeinsamer Import“ entstanden 15 Unterordner. Die eingebettete Datei `testing.docx` hatte 14 660 Byte und gehörte trotz gleicher Anhangnummer in anderen Dateien zum richtigen Abschnitt. Beim zweiten Durchgang schlug die Vorschau denselben Ordner vor und übersprang alle 22 Seiten. Nach dem Abwählen aller Abschnitte und erneuten Auswählen eines einzelnen Abschnitts blieb genau eine bekannte Seite übrig.

Geprüft mit dem Webpaket offline in Chromium und mit simulierten Oberflächen für Mac, iPhone und iPad in WebKit sowie für Android und Windows in Chromium, jeweils unter Debian 13 x64. Die Simulationen verwendeten getrennte lokale Rust-Speicher. Ein weiterer Webtest kombinierte eine defekte Datei, ein Inhaltsverzeichnis (`.onetoc2`) und eine lesbare Datei. Die Vorschau meldete die defekte Datei mit Namen und erkannte die lesbare Seite. Das Inhaltsverzeichnis wurde übersprungen.

### Ziel und Wiederholung

- Beim ersten Import ist der neue Hauptordner **OneNote** voreingestellt. Der Name ist frei wählbar. Ist der vorgeschlagene Name bereits vergeben, erhält der Vorschlag eine Nummer. Ein manuell angelegter gleichnamiger Ordner dient nie allein wegen seines Namens als Ziel.
- Alternativ einen vorhandenen privaten **Zielordner** oder ausdrücklich die **Oberste Ebene** wählen. Die Vorschau zeigt den Pfad innerhalb der Quelle. Notizbuch, Abschnittsgruppen und Abschnitte werden darunter angelegt, soweit sie in der Quelle enthalten sind. Bei einem einzelnen Abschnitt entfällt das Notizbuch.
- Die Seitenkennung bestimmt die Identität der Kopie unabhängig vom Ziel, Namen und Änderungsdatum. Die Ordnerkennung berücksichtigt dagegen das gewählte Ziel. Ist ein früheres Ziel anhand der Ordnerstruktur erkennbar, schlägt Dementia es erneut vor. Nach einem Zielwechsel kommen nur neue Seiten dorthin. Ein erneuter Import aktualisiert vorhandene Kopien auch bei Änderungen in OneNote nicht.
- Gelöschte Kopien bleiben gelöscht, solange der Bestand die Löschinformation enthält. Bei verschiedenen Exportwegen hängt die Erkennung davon ab, ob beide dieselbe Seitenkennung liefern. Die Erkennung zwischen einem Microsoft-Konto und einem lokalen Export ist noch zu prüfen.
- Fehlt ein Anhang, bleibt die betroffene Seite offen. **Erneut versuchen** nutzt bereits geladene Anhänge der Vorschau weiter. Nach Abbruch oder Neustart dieselbe Quelle erneut öffnen. Die Verarbeitung setzt bei den fehlenden Seiten an.

### Quellen und Grenzen

**Lokal** · Der [Rust-Leser](../crates/onenote/src/lib.rs) verwendet [onenote_parser 2.1.1](https://docs.rs/onenote_parser/2.1.1/onenote_parser/). Für `.onepkg` gelten jeweils 256 MB für das Paket und den entpackten Inhalt. Die Grenze je Originalanhang beträgt 128 MB. Gesperrte und nicht lesbare Dateien können Lücken verursachen.

**Android, iPhone, iPad und Web** · Die Grenze von 256 MB gilt pro Datei. Der [WebAssembly-Leser](../crates/onenote/src/portable.rs) verarbeitet alle ausgewählten Dateien nacheinander in einem Worker. Beim Wechsel gibt er die zuvor entpackte Datei frei. Für Anhänge früherer Abschnitte öffnet er die zugehörige Datei bei Bedarf erneut. Die Seitenvorschau bleibt für die gesamte Auswahl im Speicher. Beim Schließen der Quelle endet der Worker.

**Microsoft** · Die Anmeldung steht im Windows- und Mac-Dialog zur Verfügung. Dafür wird die öffentliche Anwendungs-ID einer eigenen [Desktop-App in Microsoft Entra](https://learn.microsoft.com/de-de/entra/identity-platform/scenario-desktop-app-configuration) benötigt. Sie kann beim Bauen über `VITE_ONENOTE_CLIENT_ID` oder im Dialog angegeben werden. Die [Anmeldung](../crates/onenote/src/auth.rs) verwendet den Systembrowser, [PKCE](https://learn.microsoft.com/en-us/entra/identity-platform/v2-oauth2-auth-code-flow) und eine lokale Rückleitung über `http://localhost`. Dementia fordert die delegierte Berechtigung [Notes.Read](https://learn.microsoft.com/en-us/graph/api/page-get?view=graph-rest-1.0) an. Es speichert kein Zugriffstoken. Die Vorschau lädt den Seiteninhalt neuer Seiten bis 16 MB je Antwort. Originalanhänge folgen beim Import.

**Konvertierung** · Die [OneNote-Umsetzung im Obsidian Importer](https://github.com/obsidianmd/obsidian-importer/blob/master/src/formats/onenote.ts) diente als Referenz für Aufgaben, Bildquellen und Handschrift. Der [Konverter](../src/onenote/convert.ts) erzeugt direkt editierbare Dementia-Blöcke. Obsidian wird nicht benötigt. Der Import übernimmt Änderungszeiten und vereinfacht frei platzierte Inhalte. Handschrift wird als Bild abgelegt, mitgeliefertes InkML zusätzlich als Datei. Interne Links werden noch nicht auf die neuen Kopien umgebogen. In der Vorschau erscheinen Hinweise auf erkannte Verluste. Von der Quelle vollständig ausgeblendete Elemente bleiben ungezählt.

### Automatische Prüfungen der Mehrfachauswahl

- **macOS** · Lauf `53118941572` prüfte das Apple-Silicon-Paket, die Signatur mit Kamera- und Mikrofonrechten und zwei Starts mit derselben lokalen Ordnerdatei. In WebKit bestanden 25 Tests, drei wurden übersprungen. Die Mehrfachauswahl auf der Mac-Oberfläche wurde unter Debian mit WebKit und einem simulierten Dateidialog geprüft.
- **iPhone und iPad** · Lauf `53118941790` erzeugte das ARM64-Gerätepaket. Im Simulator blieb eine verschlüsselte Notiz nach dem Neustart lesbar und die beiden lokalen Datensätze unverändert. Die IPA muss vor einer Geräteinstallation signiert werden.
- **Windows** · Lauf `53119019373` öffnete im nativen Windows-Dialog zwei Abschnitte gemeinsam und prüfte beide Quellen auf unveränderte Prüfsummen. Getrennte Unterordner, Word-Dokument, Tabellen, Foto, Aufgaben, Handschrift und die lokale Änderung nach dem erneuten Öffnen bestanden die Prüfung.
- **Android** · Lauf `53119221247` installierte die neue ARM64-APK über den Vorgänger im Android-15-Emulator. Die bestehende Notiz blieb nach zwei Starts lesbar. Im Flugmodus prüfte der [Starttest](../tests/android-start.mjs) zwei Dateien, zwei Unterordner im selben Ziel, Tabellen, Foto, Handschrift und das eingebettete Word-Dokument. Die Dateiauswahl war simuliert. Die Debug-Signatur blieb gleich, die Bibliothek enthält keine `.debug_info`-Sektion.
- **Web** · Die lokale Testnotiz blieb beim direkten Update von 5000 auf 5001 und beim Wechsel von 4017 auf 5001 jeweils nach einem Offline-Neustart erhalten. Alle 128 Playwright-Tests bestanden. Auch die Rust-Tests des Kerns samt vollem Datenträger, die drei OneNote-Tests und der Austausch zwischen Rust und WebAssembly für Dokumentversionen 1 bis 3 bestanden.

### Frühere Prüfungen mit Build 5000

- **Installierte Android-App** · Lauf `53115509348` aktualisierte im Android-15-Emulator die ARM64-App von 4017 auf 5000. Die vorherige Notiz blieb nach zwei Starts lesbar. Im Flugmodus prüfte der [Starttest](../tests/android-start.mjs) den Import von `New Section 1.one` in „OneNote Android“ mit zwei Tabellen, Foto und Handschrift im nativen Speicher. Die Auswahl der Datei wurde simuliert. Die Debug-Signatur blieb gleich, die Bibliothek enthält keine `.debug_info`-Sektion.
- **macOS** · Lauf `53115142824` prüfte das Apple-Silicon-Paket, die Signatur mit Kamera- und Mikrofonrechten und zwei Starts mit derselben lokalen Ordnerdatei. Die zusätzliche WebKit-Prüfung bestand mit 25 Tests und drei übersprungenen Fällen. Die Auswahl einer OneNote-Datei im nativen Mac-Dialog bleibt offen.
- **iOS und iPadOS** · Lauf `53115142738` erzeugte ein ARM64-Gerätepaket für iPhone und iPad. Im Simulator blieb eine verschlüsselte Notiz nach dem Neustart lesbar und die beiden lokalen Datensätze unverändert. Die IPA muss vor einer Geräteinstallation signiert werden. Der OneNote-Import wurde mit WebKit und simulierten mobilen Oberflächen geprüft.
- **Web-Update** · Beim Austausch der Offline-Dateien von 4017 auf 5000 blieb die Testnotiz nach dem Offline-Neustart erhalten.
- **Web und mobile Oberflächen** · Der [Dateitest](../tests/onenote-portable.mjs) lief mit dem endgültigen Webpaket in Chromium unter Debian 13, auch nach Abschalten des Netzes. Der Wechsel vom synthetischen Paket `Projekt.onepkg` zur Einzeldatei ergab genau eine Kopie. Weitere Durchläufe mit lokalen Rust-Speichern simulierten Android in Chromium sowie iPhone und iPad in WebKit. Die Auswahl der Datei war automatisiert. Geprüft wurden auch eine unlesbare Quelle, die Ordnerwahl, Tabellen, Bilder, Neustart und Wiederholungsimport.
- **Installierte Windows-App** · Lauf `53112055617` auf Windows Server 2025 x64 mit WebView2 158.0.4370.61. Der native Öffnen-Dialog wählte `New Section 1.one`. Im neuen Hauptordner „Windows-Import“ erschienen zwei Tabellen, zwei Aufgaben, Handschrift und Foto. Nach Bearbeitung einer Tabellenzelle und Neuladen erkannte die Vorschau den Zielordner und die geänderte Kopie. Die Notiz blieb einmal vorhanden, die Prüfsumme der Quelldatei unverändert. Der Test prüfte außerdem Installation, Update einer Testversion, Offline-Neustart und Schlüsselverlust. Der Installer ist unsigniert.
- **Lokale Quellen** · Sechs [öffentliche Beispieldateien](https://github.com/msiemens/onenote.rs/tree/10dc1644ebfb12d057bbe8a47513e0757cf05e8b/crates/parser/tests/samples) mit insgesamt zwölf Seiten wurden in getrennte Rust-Speicher importiert. Nach Neustart wurden alle zwölf übersprungen. Der [Pakettest](../crates/onenote/tests/export.rs) erzeugt aus `Open Notebook.onetoc2` und `New Section 1.one` ein CAB-Paket und vergleicht Abschnitt, Seiten und Bilddaten mit der Einzeldatei. Defekte Eingabedateien werden abgewiesen.
- **Ordnerwahl** · Das Testpaket ergab in der simulierten Oberfläche den Pfad „Neuer Bereich › Projekt › New Section 1“. Der anschließende Import des einzelnen Abschnitts erkannte die bereits vorhandene Seite. Für eine andere Quelle mit bereits belegtem Hauptordner „OneNote“ erschien der Vorschlag „OneNote 2“. Die ausdrückliche Auswahl des vorhandenen Unterordners „OneNote › New Section 1“ legte dort die neue Quellstruktur an. Der vorgeschlagene Hauptordner blieb unangelegt.
- **Zwei Geräte** · Der [Integrationstest](../tests/onenote.mjs) verwendet getrennte verschlüsselte Rust-Speicher, Chromium unter Debian 13 x64, simulierte Windows- und Mac-Oberflächen sowie lokale Antworten für Microsoft Graph und S3. Ein zweites Gerät ändert die Tabellenzelle „Berlin“ zu „Berlin West“. Der Wiederholungsimport erhält diese Änderung. Nur die nachträglich ergänzte Seite C landet im anderen Zielordner.
- **Fehlerfälle** · Die Prüfung umfasst doppelte Seitenkennungen, ungültige Folgelinks, eingebetteten aktiven Inhalt, fehlende Anhänge, Abbruch beim Laden, Neustart, belegte Ordnernamen, einen gesperrten Ordner und eine endgültig gelöschte Notiz. Ein abschließender Tabellenblock darf beim ersten Öffnen das Änderungsdatum nicht verändern.
- **Regression** · Alle 128 Playwright-Tests bestanden mit den lokalen OCR-Sprachdaten. Die Rust-Tests des Kerns einschließlich vollem Datenträger, die drei OneNote-Tests und der Austausch zwischen Rust und WebAssembly für Dokumentversionen 1 bis 3 bestanden ebenfalls.

Für den lokalen Nachtest nach dem [Web-Build](../README.de.md) die beiden öffentlichen Dateien `New Section 1.one` und `Open Notebook.onetoc2` in das Verzeichnis `ONENOTE_SAMPLES` legen. Für die Mehrfachauswahl zusätzlich `ONENOTE_BATCH` auf das Verzeichnis mit den [15 Testdateien](../tests/onenote-batch.mjs) setzen. Den Mac-Durchlauf aktiviert `WEBKIT_EXECUTABLE` mit dem Pfad zu Playwright-WebKit. Der Integrationstest ohne Dateiparameter und ohne `ONENOTE_BATCH` prüft nur die simulierte Microsoft-Quelle.

```sh
cargo test --locked -p dementia-onenote -- --include-ignored
cargo build --locked -p dementia-core --example device
cargo build --locked -p dementia-onenote --example inspect
node tests/onenote.mjs "$ONENOTE_SAMPLES/New Section 1.one"
node tests/onenote-portable.mjs "$ONENOTE_SAMPLES/New Section 1.one"
```

### Ressourcen

Für dieselben 15 Dateien und denselben Zielordner dauerte der Import im Web von den Listenoptionen bis **Fertig** im Median 5,923 s bei 15 Einzeldialogen und 1,497 s mit Mehrfachauswahl. Der WebAssembly-Leser startete einmal statt 15-mal. Je drei Durchläufe mit frischem Profil in Chromium 161 unter Debian 13 x64, offline nach Laden der App, mit automatisierter Bedienung. Die gemessenen Zeiten enthalten die Auswahl des gemeinsamen Zielordners und das lokale Speichern aller 22 Seiten. Sie enthalten keine menschliche Reaktionszeit.

Der zusätzliche WebAssembly-Leser belegt 1,59 MB im Offline-Speicher. Er wird erst nach Auswahl einer Datei ausgeführt. Zwischen 4017 und 5000 wuchs das Webarchiv von 3,58 auf 4,02 MB und das Android-Paket von 35,43 auf 35,85 MB. Die Desktop-Builds verwenden den nativen Leser und benötigen das zweite WebAssembly-Modul nicht.

Im Zwei-Geräte-Test waren beide simulierten Clients aktiv. Die Testdaten umfassten zwei Seiten, eine Tabelle, ein Bild mit 26 209 Byte, einen kleinen PDF-Testanhang und einen Handschriftzug. Der lokale S3-Testdienst benötigt keinen Signaturdienst. Die Zählung umfasst beide Clients nach der Kopplung, ohne OPTIONS-Anfragen.

| Vorgang | Dauer | Graph GET | S3 LIST | S3 GET | S3 PUT |
|---|---:|---:|---:|---:|---:|
| Leerlauf nach 9 Sekunden Einlaufzeit | 6,1 s | 0 | 5 | 0 | 0 |
| Erstimport mit einem fehlgeschlagenen PDF-Abruf und Wiederholung bis zum Empfang der Notizen am zweiten Gerät | 2,589 s | 10 | 4 | 10 | 11 |
| Wiederholung nach Bearbeitung und Neustart | 0,664 s | 5 | 4 | 0 | 0 |

Beim ersten Import waren die Kopien nach 0,660 Sekunden lokal gespeichert. Beim erneuten Import genügten die Verzeichnis- und Seitenlisten. Es wurden weder Seiteninhalte noch Anhänge erneut angefordert. Die Zeiten enthalten die automatisierte Bedienung und lassen keine Aussage über die Latenz von Microsoft zu.

Beim Vergleich mit `onenote_desktop.one` (34 904 Byte, drei Seiten) auf demselben Linux-Testrechner mit Chromium und simuliertem Dateidialog sank die Zeit für die PNG-Ausgabe der Handschrift von 6 715 auf 38 ms. Beide Bilder hatten 198 228 Byte. Der gesamte Testschritt einschließlich Dialog und lokaler Speicherung dauerte 8,01 bzw. 1,40 Sekunden. Ein kurzlebiger Worker übernimmt die PNG-Kodierung. Bei fehlender Unterstützung bleibt die Ausgabe über das normale Canvas verfügbar. Die Messung gilt für diese Probe und Testumgebung.

### Offene Abnahme

1. Mit einer freigegebenen eigenen Anwendungs-ID und einem Microsoft-Testkonto die Anmeldung, ein mehrseitiges Notizbuch mit Abschnittsgruppen, Berechtigungsfehler und den Ablauf der Anmeldung prüfen. Das Projekt hat aktuell keine vorkonfigurierte ID.
2. Ein direkt in OneNote exportiertes `.onepkg` mit mehreren Abschnitten, echten Dateianhängen und handschriftlichen Seiten gegen die Originale vergleichen. Große Bestände auf Speicherbedarf und Dauer der Vorschau prüfen. Falls der Speicher knapp wird, zuerst die Zahl gleichzeitig vorgehaltener Seiten begrenzen. Das kann bei erneuter Auswahl zusätzliche Abrufe erfordern.
3. Auf dem Mac mehrere Dateien im nativen Dialog auswählen, am zweiten physischen Gerät bearbeiten und nach dem Abgleich mit geändertem Ziel erneut importieren. Auf macOS, iPhone, iPad, Android, Windows und im Web auch leere Zielordner, gesperrte und freigegebene Bestände sowie den Offline-Neustart prüfen.
4. Den zweiwöchigen Praxistest aus dem [Implementierungsplan](../IMPLEMENTIERUNGSPLAN.md) durchführen. D-16 und D-17 bleiben bis zur Abnahme in Bearbeitung.
