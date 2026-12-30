# Tranche 3 – Prüfstand vom 30. Dezember 2026

**Build 3001 (0.3.1)** ist auf [Dev](https://dev.ts.mraus.de:4174/) für Web, [Mac](https://dev.ts.mraus.de:4174/Dementia-Mac.zip) und [Android](https://dev.ts.mraus.de:4174/Dementia.apk) verfügbar. D-12, D-13 und D-37 stehen bis zum Praxistest in **Doing**. Die [Bedienhinweise](../README.md#anhänge-und-export) und die [Architektur](../ARCHITEKTUR.md#anhänge-ab-tranche-3) erläutern die neue Version.

## Stand und Veröffentlichung

- Ausgangspunkt ist Build 2006 mit dem Tag `T2-fertig`. Der erste interne Build 3000 enthält Anhänge, Export, Wiederherstellung und die Sprachwahl. Build 3001 (Programmstand `5791157`) ergänzt die Sperre für die Sicherung. Die Vorschau wechselte direkt von 2006 auf 3001.
- [Mac-Lauf für Apple Silicon](https://github.com/ebeneezer/dementia/actions/runs/52753190732) erfolgreich. Die Prüfung umfasst die lokale Signatur, das Symbol, zwei Starts, den Schlüsselbund und die unveränderte Ordnerdatei. Die App ist ad hoc signiert und nicht notarisiert. Die ARM64-APK verwendet dieselbe Debug-Signatur wie 2006.
- Die beiden Oldfire-Dienste wurden nach dem Labortest aktualisiert. Alle zehn Vorschau-Buckets erhielten die zusätzliche Regel für die Bereinigung abgelaufener Medien. Die Kontrolle bestätigte die Regeln erneut. Die beiden Dienste liefen nach dem Neustart. Die öffentliche Schnittstelle beantwortete OPTIONS mit 204 und verweigerte einen ungültigen Zugriff mit 403. Für diese Prüfung wurde kein Vorschauplatz angelegt.
- Das [Veröffentlichungswerkzeug](../scripts/publish-preview.py) prüfte die Startseite, alle 21 Webdateien und beide Downloads per HTTPS. Der PDF-Worker wird als JavaScript ausgeliefert. Im getrennten Browserprofil auf Dev blieben beim Wechsel von 2006 auf 3001 die Testnotiz und der Offline-Start erhalten. Die Sicherung war offline ausgegraut, das Menü zum Wiederherstellen zugänglich.

## Ergebnisse mit Testdaten

| Prüfung | Ergebnis |
|---|---|
| Chromium | Alle 61 Tests bestanden. |
| WebKit unter Linux | 16 Medien- und Abgleichtests bestanden. Der Test mit synthetischem Audiostream lief nur in Chromium. |
| Rust und WebAssembly | 14 Rust-Tests und der gesonderte Speicherplatztest bestanden. Verschlüsselte Dokumente der Versionen 1, 2 und 3 in beide Richtungen geöffnet. |
| Vergabe und Aufbewahrung | 15 Diensttests bestanden, darunter Pfadprüfung, bedingtes Schreiben und die Behandlung von Medien bei Ablauf des Bestands. |
| [Drei Profile über Oldfire](../tests/triple.mjs) | Zwei Prozesse mit nativem Rust-Speicher und ein Webprofil. Bei drei Textänderungen erreichten beide Empfänger den neuen Stand nach 418, 495 und 483 ms. Eigene Laborbuckets und lokale Vergabe. Nach Ablaufprüfung beide Laborbuckets wieder leer. |
| [Anhänge](../tests/media.spec.ts) | Einfügemarke, Miniatur, Ablage per Ziehen, Umbenennen, Entfernen, Rückgängig, Aufnahme, Offline-Anzeige, Markdown und PDF geprüft. Die PDF-Ausgabe ließ sich offline wieder als Anhang öffnen. |
| [Unterbrechung](../tests/sync.spec.ts) | Beim zweiten Block wurde die Übertragung unterbrochen. Der Text derselben Notiz erschien auf den anderen Geräten. Nach Neustart wurde der erste Teil nicht erneut hochgeladen. Die heruntergeladene Datei stimmte byteweise überein. Das gelang auch im Oldfire-Labor. |
| [Sicherung](../tests/native-media.mjs) | Browser → Rust → Browser mit getrennten lokalen Testservern. Fettformatierung, Tabellenzelle, Papierkorb und bytegleiche Bilddatei blieben erhalten. Falsches Passwort, beschädigter letzter Block und ein belegtes Ziel verhinderten die Wiederherstellung. |
| Sperre ab 3001 | Bei rein lokalem Bestand, ausstehendem Anhang und unterbrochenem Abgleich blieb der Menüeintrag deaktiviert. Bei Netzausfall im geöffneten Dialog wurde **Sichern** grau. Nach erfolgreichem Abgleich ließ sich die Datei wieder erzeugen. |
| Sprache und [Android-Nachrichten](../tests/android-media.mjs) | Deutsch und Englisch samt Regionswahl, englische Ersatzsprache und Offline-Wechsel im Browser geprüft. Der simulierte Android-Kanal bevorzugte die Systemvorgabe gegenüber der Browsersprache und verarbeitete zwei geteilte Dateien samt Originalausgabe. |

## Abnahme auf den Geräten

1. Alle Clients aktualisieren. Vor dem ersten Anhang überall **Build 3001** kontrollieren. Notizen mit Anhängen verwenden Dokumentversion 3, die Build 2006 nicht öffnen kann.
2. Auf dem Mac Bild, mehrseitiges PDF und eine größere Datei in eine formatierte Testnotiz mit Tabelle einfügen. Auf Android eine Datei über **Teilen** an Dementia senden. Mikrofon, Speicherziel, Anzeigegröße und Originale auf beiden Geräten prüfen. Den Ablauf mit der [Bedienreferenz](../APPLE-NOTIZEN-VERGLEICH.md#tranche-3--anhänge) vergleichen.
3. Übertragung unterbrechen, weiterschreiben, erneut verbinden und die Notiz mit Anhängen auf allen drei Geräten vergleichen. Die Sicherung erst bei **Abgeglichen** erstellen. Änderungen auf getrennten anderen Geräten können erst nach deren Rückkehr enthalten sein.
4. Eine Sicherungsdatei in einem eigenen, leeren und unverbundenen Testprofil prüfen und wiederherstellen. Dafür keine Bestandsdaten löschen. Die Gerätecodes getrennt verwahren. Prüfen, ob sich die Originale öffnen lassen und Ordner, Notizen und Papierkorb übereinstimmen.
5. System- und Browsersprache unterschiedlich einstellen. Beim Neustart ohne Netz Menüs, Datumsgruppen, Formatierung von Zahlen und Sprachausgabe prüfen. Eigene Namen und Texte müssen erhalten bleiben.

Die realen Geräteprüfungen stehen aus. Insbesondere fehlen der direkte Vergleich der Gesten und des Anhangsmenüs, der Android-Systemdialog, die Mac-Dateiausgabe sowie große Sammlungen unter Speicherdruck. Vorschauen und Export können bei großen Dateien viel Arbeitsspeicher benötigen. Nicht mehr referenzierte Dateiblöcke werden innerhalb eines aktiven Bestands noch nicht automatisch entfernt.
