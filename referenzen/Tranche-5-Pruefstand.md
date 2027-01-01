# Tranche 5 · Microsoft OneNote importieren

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
