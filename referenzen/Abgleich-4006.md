# Abgleich von Notizen und Anhängen in Build 4006

## Messaufbau

Der [Vergleichstest](../tests/requests.mjs) lässt dieselben Aktionen nacheinander in den gebauten Oberflächen von 4005 und 4006 laufen. Jedes Profil beginnt mit einem frischen Bestand und einer synchronisierten Notiz. Der Signaturdienst läuft lokal mit der Laborkonfiguration. Die verschlüsselten Objekte gehen per HTTPS über Zoraxy an die beiden getrennten Oldfire-Laborbuckets. Der Test prüft leere Buckets vor und nach jedem Vergleich.

Web läuft mit Chromium, IndexedDB und WebAssembly. Für Android und Windows verwendet der Test Chromium, für macOS WebKit. Diese drei Profile nutzen jeweils einen eigenen Rust-Prozess über die [Testbrücke](../tests/native.mjs). Die Brücke benötigt Zeit für die Übergabe großer Dateien. Die Werte lassen sich innerhalb eines Profils vergleichen. Sie messen keine Geschwindigkeit auf physischen Geräten.

Gezählt werden die HTTP-Anfragen der App an den Signatur- und Freigabedienst sowie an S3. Der Seitenaufbau, CORS-Vorabfragen und interne Aufrufe des Dienstes bleiben außen vor. Die Spalten enthalten jeweils einen Lauf einschließlich Hintergrundverkehr. Dessen Anteil schwankt je nach Zeitpunkt der letzten Prüfung. Der Leerlauf dient als Vergleichswert.

- Jeweils fünf Sekunden ab Beginn der Aktion. Beim Anhang läuft die Zählung mindestens fünf Sekunden und bis zur Anzeige „Abgeglichen“.
- Entwurf direkt verwerfen. Für die gespeicherte leere Notiz erst ein Zeichen eingeben, synchronisieren, das Zeichen entfernen und erneut synchronisieren. Löschen im Web per Schaltfläche, in den übrigen Profilen per Kontextmenü.
- In einer neuen Notiz `Testnotiz 12345` mit 125 ms Abstand eingeben. Danach eine Datei mit 10.000.000 Bytes über die Web-Dateiauswahl oder per Dateiablage in den nativen Profilen anhängen.

## HTTP-Anfragen pro Aktion

Die [Einzelmessungen](Abgleich-4006.csv) enthalten pro Aktion Messdauer, Anfragen je Dienst und Operation sowie die Zeiten für den Anhang.

| Aktion | Web | Android | macOS | Windows |
|---|---:|---:|---:|---:|
| Leerlauf | 26 → 5 | 27 → 5 | 27 → 5 | 27 → 5 |
| Unberührten Entwurf verwerfen | 26 → 5 | 31 → 4 | 31 → 5 | 28 → 5 |
| Gespeicherte leere Notiz löschen | 29 → 7 | 29 → 7 | 31 → 7 | 31 → 7 |
| 15 Zeichen tippen | 76 → 5 | 54 → 5 | 64 → 5 | 54 → 5 |
| 10 MB anhängen | 40 → 28 | 94 → 33 | 87 → 33 | 92 → 33 |

Die Werte zeigen 4005 → 4006. Ein unberührter Entwurf erzeugt in 4006 keinen Schreibzugriff. Beim Löschen einer gespeicherten Notiz bleiben genau ein Notiz-PUT und dessen Signaturanfrage für das Schreiben erforderlich. Die übrigen Anfragen prüfen Bestand und Freigaben. Die Tippfolge benötigt in allen Profilen einen einzigen Notiz-PUT.

| 10 MB | Gesamtdauer in ms | Blockübertragung in ms | Gleichzeitige Block-PUTs |
|---|---:|---:|---:|
| Web | 4959 → 3945 | 2219 → 1081 | 1 → 3 |
| Android | 15281 → 10643 | 7440 → 2935 | 1 → 2 |
| macOS | 12435 → 9485 | 5411 → 3031 | 1 → 2 |
| Windows | 15090 → 10674 | 7305 → 3051 | 1 → 2 |

Der Anhang benötigt weiterhin zehn Block-PUTs, einen Notiz-PUT und die elf dazugehörigen Signaturaufrufe. Die niedrigere Gesamtzahl kommt durch weniger Bestands- und Freigabeabfragen zustande. Parallelität verkürzt die Übertragung.

## Verhalten bei Änderungen

Die App speichert Eingaben sofort lokal. Sie bündelt den automatischen Versand nach 500 ms Schreibpause und sendet bei fortlaufender Eingabe nach etwa fünf Sekunden einen Zwischenstand. Im Vordergrund kann die erste fremde Änderung nach einer Ruhephase bis zum nächsten Abruf drei Sekunden warten. Nach dem Empfang verkürzt sich das Intervall zunächst auf 350 ms. Bei einzelnen und mehreren Dateien laufen insgesamt höchstens vier Blockübertragungen gleichzeitig.

Der [Vier-Profil-Test](../tests/four.mjs) prüfte die Änderungen auch bei aktivem Abgleich. Eine Änderung vom Mac-Profil erreichte Android in 997 ms, Web in 603 ms und Windows in 885 ms. Nach Offline-Neustart und Zusammenführung blieb jede Änderung genau einmal erhalten. Nach unterbrochener Übertragung stimmte das Original bytegenau überein. PDF, Widerruf und erneute Kopplung funktionierten ebenfalls.

Die drei neuen [Regressionstests](../tests/sync.spec.ts) liefen in Chromium und WebKit mit lokalem S3-Testdienst. Sie prüfen den Leerlauf, das Verwerfen ohne Schreibzugriff, eine kurze Tippfolge und den Wiederanlauf eines einzelnen fehlerhaften Blocks. Bei 48 Zeichen mit 125 ms Abstand erhielten beide Durchläufe genau einen Zwischenstand und den letzten Stand.

## Empfehlungen für die nächsten Änderungen

- **D-09, Widerruf.** Im Vier-Profil-Test lehnte der Dienst fünf Aktivitätsmeldungen des gesperrten Windows-Profils ab. Nach erkanntem Widerruf die Meldungen bis zur erneuten Freigabe aussetzen. Der Eingriff in `Sync.noteRead` ist klein. Erneute Berechtigungsprüfungen müssen weiterlaufen und nach Wiederverbindung muss die erste gültige Aktivität wieder zählen.
- **D-12, Anhänge.** Bei der nächsten Änderung am Signaturdienst bis zu vier Blocksignaturen gemeinsam anfordern. Für zehn Blöcke wären im Idealfall drei statt zehn Signaturanfragen nötig. Die zehn S3-Schreibzugriffe bleiben. Dies erfordert Änderungen in Dienst und Clients. Pro Block bleiben die Prüfung der Berechtigung, des Pfads, der Prüfsumme und der Schreibbedingung erforderlich. Vor einer Einführung mit großen Dateien und Widerruf während des Uploads prüfen, ob sich die zusätzliche Wartezeit auf die Gruppe lohnt.

## Wiederholen

Wie beim Vier-Profil-Test werden die private Laborkonfiguration in `DEMENTIA_CLOUD_TEST`, eine freie lokale Vorschau auf Port 4173, installierte Abhängigkeiten einschließlich der Browser und der Rust-Testprozess benötigt. Die Profile nacheinander ausführen, damit die Labordaten getrennt bleiben.

```sh
cargo build -p dementia-core --example device
for profile in web android macos windows
do
  node tests/requests.mjs "$profile" artifacts/Tranche-4-Build-4005/web artifacts/Tranche-4-Build-4006/web || exit 1
done
```

Jede Messzeile enthält die Anzahlen je Operation und die Dauer in Millisekunden. `readyMs` misst den Ablauf bis einschließlich der Kontrolle des Abgleichstatus. `mediaMs` reicht vom ersten Block-PUT bis zur letzten Blockantwort. `peak` gibt die höchste Zahl gleichzeitig ausstehender Block-PUTs an.
