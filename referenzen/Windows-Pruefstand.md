# Windows-Prüfstand für Tranche 3.5

Stand 31. Dezember 2026 · Dementia 0.3.7 · Build 3007 · D-43, D-44 und D-45 in **Doing**

[Aktueller Windows-Installer](https://github.com/ebeneezer/dementia/releases/download/windows-preview/Dementia-Windows-x64.exe) · [Aktuelle SHA-256](https://github.com/ebeneezer/dementia/releases/download/windows-preview/SHA256SUMS)

Diese Links folgen dem jeweils letzten erfolgreichen Windows-Lauf. Die Angaben unten beziehen sich auf das archivierte Testpaket dieses Prüfstands.

## Paket und Belege

| Merkmal | Ergebnis |
|---|---|
| Quellstand | [b12310a](https://github.com/ebeneezer/dementia/commit/b12310ac3d043c2aa5eb8fed39f076530b53916c) auf `ci/windows-tranche-3-5`, ausgehend von `c4994e1` |
| Build und Installation | [GitHub Actions, Lauf 52938106333](https://github.com/ebeneezer/dementia/actions/runs/52938106333) mit separaten frischen Windows-Profilen für Build und Test |
| Testsystem | Microsoft Windows Server 2025 Datacenter, 10.0.26100, x64, MSVC, WebView2 158.0.4370.61 |
| Testpaket | Artefakt `Dementia-Windows-x64`, NSIS pro Windows-Benutzer, 4.860.181 Byte |
| Lokaler Pfad im Projekt | `artifacts/Windows-3007/Dementia_0.3.7_x64-setup.exe` mit `SHA256SUMS` |
| SHA-256 | `6ab8c7ebbfe6c227bd900f547d1902a9a4d57a271d489adf0de0a06fe0068a5d` |
| Authenticode | Setup und installierte App unsigniert (`NotSigned`) |
| Bedienprotokoll | CI-Artefakt `Windows-Editor`, lokal unter `artifacts/Windows-3007/Editor/` mit Bildschirmfotos und Auswahlprotokollen aus der Testnotiz |

Die Quellverweise beziehen sich auf den [Windows-Testzweig](https://github.com/ebeneezer/dementia/tree/ci/windows-tranche-3-5). Die veröffentlichten Downloads für Web, Mac und Android bleiben unverändert. Die Änderung am [Vergabedienst](../server/issuer.mjs) wurde im Labor getestet. Für die Anzeige von „Windows“ in der laufenden Cloud muss dieser Stand noch in den Dienst übernommen werden.

### Installation und Wiederholung

1. Im [Windows-Lauf](https://github.com/ebeneezer/dementia/actions/runs/52938106333) das Artefakt `Dementia-Windows-x64` herunterladen und entpacken. Der [Workflow](../.github/workflows/windows.yml) hält das Setup und die Editorbelege sieben Tage vor. Die separate Testversion 0.0.1 dient nur der Update-Prüfung und steht einen Tag bereit.
2. In PowerShell im entpackten Ordner `Get-FileHash .\Dementia_0.3.7_x64-setup.exe` ausführen und mit dem Wert oben vergleichen. WebView2 muss für eine vollständig netzlose Installation bereits vorhanden sein.
3. Das Setup in einem eigenen Windows-Testkonto ausführen. Für einen rein lokalen Start in PowerShell `$env:DEMENTIA_LOCAL_ONLY='1'` setzen und die installierte `dementia.exe` aus derselben Sitzung starten. Der Schalter unterbindet die automatische Cloud-Einrichtung. Er trennt keine bestehende Verbindung. Für einen echten Offlineversuch das Netz abschalten.
4. Zum Nachbauen unter Windows nach der gemeinsamen [Einrichtung](../README.de.md) `npm run tauri -- build --ci --bundles nsis -- --locked` ausführen. Das Paket liegt in `target/release/bundle/nsis/`. [Konfiguration und Symbol](../src-tauri/tauri.windows.conf.json) gelten nur für Windows.

## D-43 · Automatisierte Windows-Prüfung

- Der [Installationstest](../scripts/test-windows.ps1) startet die installierte App mit `DEMENTIA_LOCAL_ONLY=1`. Für die Steuerung über Playwright setzt nur der isolierte Runner eine auf `dementia.exe` begrenzte WebView2-Richtlinie. Sie sperrt die externe Namensauflösung der WebView und aktiviert vorübergehend die Testverbindung. Der Test entfernt den Eintrag am Ende. Auf dem [Runner mit erhöhten Rechten](https://learn.microsoft.com/en-us/microsoft-edge/webview2/concepts/security#for-an-elevated-host-app-use-appropriate-override-flags) reichten Umgebungsvariablen im Vorversuch nicht aus. Der Installer setzt keine solche Richtlinie.
- Der Update-Test installiert zuerst ein Paket aus denselben Quellen mit der niedrigeren Versionsnummer 0.0.1. Das ist eine eigens gebaute Testversion, da es noch keine frühere Windows-Auslieferung gibt. Die Testnotiz „Einkauf Samstag“ mit „Kaffee und Milch“ überstand den Prozessneustart und das Update auf 0.3.7. Der Test prüft die Versionsnummern und den PE-Maschinentyp x64 der installierten App. Der NSIS-Starter selbst ist ein 32-Bit-Programm. Die ICO-Datei enthält sechs Größen.
- Der lokale Schlüssel liegt als [Windows-Anmeldeinformation](../src-tauri/src/windows.rs) im aktuellen Benutzerkonto und bleibt auf diesem Rechner. Die verschlüsselten Daten liegen in `%LOCALAPPDATA%\io.github.ebeneezer.dementia\records`. Nach dem Entfernen **nur des Testschlüssels** erschien eine Fehlermeldung. Kein neuer Schlüssel wurde angelegt. Dateinamen und SHA-256 aller Bestandsdateien blieben nach Neustart, Update und Schlüsselverlust identisch.
- [Rust-Kern](../crates/core/src/disk.rs) mit 15 bestandenen Tests unter Windows. Ein Kindprozess endet nach dem Schreiben der temporären Datei und in einem zweiten Lauf direkt nach der Bestätigung. Beim Öffnen erscheint jeweils die letzte bestätigte Revision. Windows nutzt nach dem Leeren des Dateipuffers [MoveFileExW](https://learn.microsoft.com/en-us/windows/win32/api/winbase/nf-winbase-movefileexw) mit Ersetzen und Durchschreiben im selben Verzeichnis. Das Wiederherstellungsjournal bleibt bis zum Abschluss der Änderungen erhalten. Der Test simuliert Prozessabbrüche. Ein Stromausfall wurde nicht nachgestellt.
- Dokumentversionen 1, 2 und 3 in beiden Richtungen zwischen Rust und WebAssembly geprüft. Unter Linux zusätzlich das volle Dateisystem mit erneutem Speichern in einem isolierten Dateisystem geprüft.

## D-44 · Bedienung am installierten Client

[Einkauf Samstag und Projekt](../tests/desktop.ts) liefen mit Playwright in der installierten App. Die [Mac-Referenz](Apple-Notizen-UX-Analyse.md) zeigt Apple Notizen 4.13 im Dunkelmodus. Das Windows-Testfenster hatte 1.028 × 749 CSS-Pixel bei 100 % Skalierung in heller Darstellung. Für den Einkauf wurde ein leerer Ordner „Dementia UX“ angelegt. Die Standardoptionen blieben unverändert. Sichtbar waren neue Notiz, Aa, Checkliste, Strichliste, Anhängen, Tabelle, Rückgängig, Wiederholen, Notizoptionen und Suche.

| Schritt und Eingabe | Beobachtung im Windows-Fenster |
|---|---|
| Neue Notiz, „Einkauf Samstag“, Eingabetaste | Editor fokussiert, Titel groß und fett. Einfügemarke erst nach Zeichen 15, dann am Anfang der zweiten Zeile im Textstil. |
| `- `, „Kaffee“, Eingabetaste, „Milch“ | Zwei Strichlisteneinträge, Einfügemarke hinter „Milch“. |
| Pfeil hoch, Pos1, Umschalt+Ende, „Tee“, Strg+Z | „Kaffee“ von Zeichen 0 bis 6 markiert, nach Ersetzen Position 3. Rückgängig stellt Wort und Auswahl wieder her. |
| Strg+Ende, Umschalt+Pos1, Strg+C, Ende, Eingabetaste, Strg+V | Dritter Eintrag „Milch“, Einfügemarke nach Zeichen 5. Zweimal Eingabetaste beendet die Liste im leeren Absatz. |
| Checkliste anklicken, „Brot“, Eingabetaste, „Butter“, „Brot“ abhaken | „Butter“ offen, „Brot“ abgehakt darunter. Fokus im Editor am Ende von „Butter“. |
| Klick auf Listenzeile, Klick in die Notiz | Zeile erhält Fokus. Beim Klick in den Editor liegt die Einfügemarke hinter „Brot“. Notiz und Reihenfolge bleiben erhalten. |
| Zwei Offline-Starts mit Suche nach „Milch“ und „Äpfel“ | Zwei markierte Treffer für „Milch“. Die Ergänzung „Äpfel 🍏“ blieb in derselben Notiz, ebenso Strichliste und Häkchen. |

Titel, Folgetext, Sortierung erledigter Einträge und Editorfokus stimmen mit den dokumentierten Mac-Beobachtungen überein. Das Einleiten der Liste per Bindestrich und die exakten Auswahlpositionen sind für Apple Notizen noch unvollständig erfasst. Keine zusätzlichen Dialoge oder Wiederholungen im erfolgreichen Ablauf. Der manuelle Vergleich von Rechtsklick auf ein Wort, Autokorrektur und Bediengefühl bleibt offen.

„Projekt“ prüft zwei Überschriftenebenen, fetten blauen Text, Suche im eingeklappten Abschnitt, nummerierte Unterliste und eine Tabelle. Geprüft wurden Tab, Auswahl, Verschieben, Einfügen und Löschen von Zeilen und Spalten sowie Weiterschreiben darunter. Über Rechtsklick wurden Ordner angelegt und verschoben, die Notiz angeheftet und dupliziert. Nach Papierkorb, Wiederherstellung und Offline-Neuladen enthielt nur die Kopie „Unterschrift der Kopie“.

### Abgleich und Freigabe

Der [Windows-Test](../tests/windows-pairing.mjs) speiste QR-Pixel als Kamerabild in WebView2 ein. Der isolierte Vergabedienst erkannte „Windows“. Abbrechen entfernte die Anfrage. Ohne Kamera blieb das manuelle Codefeld erreichbar. Die vollständige Freigabe mit anschließendem Entzug und erneutem Beitritt lief im folgenden Vierfachtest.

[Labortest](../tests/four.mjs) mit `node tests/triple.mjs --windows` gegen die separaten Oldfire-Testbestände. Die privaten Zugangsdaten blieben auf dem Entwicklungshost. Android, Mac und Windows nutzten je einen eigenen nativen Rust-Prozess mit simuliertem Geräteprofil. Die Oberfläche lief für Mac in WebKit und für Android und Windows in Chromium. Das Webprofil verwendete WebAssembly. Für den Offline-Neustart wurde die Oberfläche mit dem weiter bestehenden Rust-Speicher neu geladen. Die vollständigen Windows-Prozessneustarts sind separat in D-43 und im Einkaufstest belegt.

- Die Android-Rolle legte die Liste an. Die Windows-Rolle brach den ersten QR-Beitritt ab und trat nach Freigabe bei. Beim Ergänzen von „Butter“ am Mac blieben Auswahl und Fokus auf „Kaffee“ unter Windows erhalten. Das Webprofil hakte „Brot“ ab. Windows ergänzte „Äpfel“ offline und startete die Oberfläche neu. Android hakte parallel „Butter“ ab. Nach dem Wiederverbinden enthielten alle vier Profile genau eine Notiz mit beiden Häkchen und genau einer Zeile „Äpfel“.
- Zeit von der Eingabe am Mac bis zum sichtbaren Text im aktiven Zielprofil. Die Messung umfasst die Eingabe und das Warten auf die Anzeige im Editor. Ziel höchstens 1.000 ms.

| Lauf | Android | Web | Windows |
|---|---:|---:|---:|
| 1 | 555 ms | 539 ms | 305 ms |
| 2 | 399 ms | 450 ms | 234 ms |
| 3 | 432 ms | 499 ms | 232 ms |

- Nach Entzug verweigerte der Dienst weitere Zugriffe mit HTTP 403. Die lokale Kopie blieb lesbar. Ein neuer Gerätecode ohne Kamera übernahm die zwischenzeitliche Änderung ohne Duplikat. Die Laborbestände wurden anschließend wieder als leer geprüft.

## D-45 · Medien, Export und Sprache

Die [Medientests](../tests/windows-media.mjs) liefen im installierten WebView2-Client.

- D-12 und D-13. Bild über die Dateiauswahl im Editor eingefügt und gespeichertes Original per automatisiertem Drag & Drop abgelegt. Das native Windows-Fenster „Speichern unter“ wurde zunächst abgebrochen. Der Fokus kehrte in den Editor zurück. Dann wurden Markdown mit eingebettetem Bild und PDF offline gespeichert. Der Titel „Test: Reise?“ blieb in der Notiz erhalten. Nur die Dateivorschläge wurden Windows-tauglich bereinigt.
- Sicherung vor der Verbindung und bei getrennter Verbindung gesperrt. Nach „Abgeglichen“ mit einem lokalen S3-Testserver ließ sich eine passwortgeschützte Datei erzeugen. Das Einlesen in einen leeren unverbundenen Bestand stellte zwei Notizen einschließlich Papierkorb und ein bytegleiches Original wieder her.
- D-37. Die erste Windows-Abfrage lieferte nur die installierte Anzeigesprache. Die App verwendet jetzt die [bevorzugten Benutzersprachen](https://learn.microsoft.com/en-us/uwp/api/windows.system.userprofile.globalizationpreferences.languages?view=winrt-26100). Nach Wechsel von Englisch auf die Reihenfolge Französisch, Deutsch erschien die erste unterstützte Sprache Deutsch. Das Regionalformat blieb separat auf Österreich eingestellt. Nach Offline-Neustart wurden das angezeigte Datum und die zugänglichen Namen von „Neue Notiz“ und „Notiz“ geprüft. Der Notizinhalt blieb unverändert.
- D-39. Simulierte Zugriffsverweigerung, Abbruch, Rückkehr zur Tabelle sowie Foto, Video mit Ton und separate Audioaufnahme mit synthetischen Signalen geprüft. Das Foto stand zwischen „Links“ und „Rechts“ in derselben Zelle.
- D-40. Bei fehlender Kamera wurde ein Testbild ausgewählt. Die gemeinsame lokale Texterkennung las „Berlin Hamburg“. Nach Korrektur zu „Berlin 42“ stand der Text am Cursor. Beim ersten Durchlauf lud der Test vier Sprachmodelle über einen kontrollierten Netzwerkpfad. Nach Prozessneustart erkannte die App denselben Text bei gesperrtem Modellabruf. Abbrechen ließ den korrigierten Text unverändert. Kein Bildanhang entstand.

Im Vierfachlabor brach die Übertragung einer 3.145.857 Byte großen Datei im zweiten von vier Blöcken ab. Eine Textänderung gelangte währenddessen zu den drei anderen Profilen. Nach dem Neuladen setzte der Client die Übertragung fort, ohne den ersten Block erneut hochzuladen. Das im Web gesicherte Original war bytegleich. Das Android-Testprofil erstellte einen zweiseitigen PDF-Scan aus zwei Testbildern. Alle Profile zeigten zwei Seiten. Im Windows-Profil ließen sich Seite 2 und das PDF-Original öffnen.

## Ergänzende Prüfungen auf dem Entwicklungshost

Die lokalen Testprotokolle liegen unter `artifacts/Windows-3007/Tests/`. Auf dem Linux-Entwicklungshost bestanden alle 83 Chromium-Tests im sequenziellen Gesamtlauf und elf Tests des Vergabedienstes. Der Archivtest Web → Rust → Web erhielt Formatierung, Tabelle, Papierkorb und Originaldatei. Beim Test für verschachtelte Listen lud Playwright zeitweise vor der Speicherbestätigung neu. Der Test wartet jetzt auf die Freigabe durch den vorhandenen Schutz gegen ungesicherte Änderungen.

Beim Videotest auf dem Linux-Host antwortete der lokale PulseAudio-Dienst zeitweise nicht. In einem Vergleich mit derselben WebM-Aufnahme blieb die Decodierung dann bei null Bildern stehen. Mit einem isolierten Audiopfad decodierte Chromium das Bild einschließlich des farbigen Testmusters. Der unveränderte gemeinsame Videocode wurde mit `PULSE_SERVER=unix:$PWD/target/no-audio` im betroffenen Testprozess geprüft. Weder der Audiodienst des Hosts noch die Benutzerkonfiguration wurden verändert.

In einem parallelen **Chromium-Durchlauf** fehlte bei `page.close()` unmittelbar nach dem letzten Tastenanschlag einmal „Buttersuppe“. Playwright schließt hier ohne den normalen Schließdialog und wartet nicht auf die Speicherbestätigung. Zehn direkte Wiederholungen bestanden. Das Webprofil verwendet IndexedDB. Der installierte Windows-Client verwendet den nativen Rust-Speicher. Die Ursache für diesen einzelnen Ausfall beim sofortigen Schließen im Browser ist offen.

## Noch offene Praxisabnahme

| Karte | Am Gerät prüfen |
|---|---|
| D-43 | Setup und Aktualisierung mit einem normalen Benutzer auf einem Windows-PC, Startmenü und Symbol, WebView2-Erstinstallation, Windows-Neustart bei abgeschaltetem Netzwerk. Signierung für eine spätere Verteilung klären. |
| D-44 | Einkauf und Projekt mit echter Tastatur und Maus oder Touchpad, verschiedenen Skalierungen, Kontextmenü, IME und Autokorrektur mit der Mac-Aufnahme vergleichen. QR per Kamera und manuellen Gerätecode an physischen Geräten testen. Vier Geräte mit einem eigenen Testbestand parallel abgleichen und die Latenzen unter Alltagsbedingungen messen. |
| D-45 | Explorer-Drop und Dateiauswahl von Hand, mehrseitigen Scan vom Telefon und großes Video über einen echten Netzabbruch prüfen. Kamera, Mikrofon, Windows-Berechtigungsdialoge, Aufnahmequalität, Wiedergabe und Rückkehr in die Tabelle testen. OCR mit realen Vorlagen sowie Sprachwechsel, Regionalformate und Sprachausgabe mit Narrator prüfen. |

Die automatisierten Belege decken die genannten Testumgebungen ab. Eine Abnahme am Arbeitsplatz steht aus.
