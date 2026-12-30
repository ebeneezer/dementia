# Dementia – Architektur

**Beschlossen.** Die Hauptsprachen sind **Rust und TypeScript**. Web, macOS, Android und später Linux teilen sich einen Anwendungskern, einen Rich-Text-Editor und eine Oberfläche. Damit gilt eine Korrektur am Listenverhalten beispielsweise für alle vier Clients.

Das [Bedienerlebnis von Apple Notizen](BEDIENKONZEPT.md#oberstes-projektziel) hat Vorrang. Die gemeinsame Oberfläche bietet eine Desktop- und eine Mobilansicht. Jede folgt ihrer eigenen Referenz.

## Aufgabenverteilung

| Bereich | Verantwortung |
|---|---|
| Rust | Gemeinsames Datenmodell, versioniertes Dokumentformat, Verschlüsselung, Synchronisation sowie Import und Export |
| TypeScript | Ein gemeinsamer Editor für Texteingabe, Auswahl, Formatierung, Listen, Tabellen und Rückgängig |
| React mit TypeScript | Ordner, Notizenliste, Navigation, Werkzeugleisten und kontextabhängige Menüs |
| Systemintegration | Zugriff auf lokale Dateien, Schlüsselspeicher, Biometrie und Kamera. Swift unter macOS und Kotlin unter Android nur dort, wo die Plattform es erfordert. |

Der Editor verarbeitet Tastatureingaben, Cursor und Auswahl direkt. Er übergibt inhaltliche Änderungen an den Rust-Kern. Alle Clients speichern und synchronisieren dieselbe Dokumentstruktur. Die Plattformanbindung enthält keine eigenen Regeln für das Notizformat oder den Abgleich.

## Einbindung je Plattform

- **Web** lädt die gemeinsame Oberfläche direkt im Browser. Der Rust-Kern läuft als WebAssembly. Für lokale Speicherung und Gerätezugriff nutzt die Web-App Browser-Schnittstellen.
- **macOS und Android** nutzen Tauri 2 für die gemeinsame Oberfläche und binden den Rust-Kern nativ ein. Für direkte Aufrufe aus Swift oder Kotlin kommt bei Bedarf UniFFI infrage.
- **Linux** übernimmt nach dem ersten Meilenstein dieselbe Architektur wie die macOS-App mit eigener Systemintegration.

## Zentraler Datenbestand

**Beschlossen.** Dementia nutzt die S3-Schnittstelle des Ceph Object Gateway (RADOS Gateway, RGW) im Oldfire DC. Verschlüsselte Ordner, Notizen und später Anhänge liegen als Objekte im gemeinsamen Ceph-Cluster. PostgreSQL und PostgREST entfallen.

Die Geräte bearbeiten ihre verschlüsselte Arbeitskopie auch offline und gleichen Änderungen über den Server ab. Notizinhalte, Anhänge und Vorschaubilder bleiben [Ende-zu-Ende-verschlüsselt](BEDIENKONZEPT.md#gerätewechsel-und-abgleich). Die Schlüssel zur Entschlüsselung bleiben bei den berechtigten Clients.

**Bei Ausfall des zentralen Speichers** bleiben bereits lokal gespeicherte Daten einschließlich der Originaldateien verfügbar. Dementia speichert Änderungen zuerst dauerhaft auf dem Gerät. Auch nach einem Neustart ohne Gateway lässt sich weiterarbeiten. Sobald der Dienst wieder erreichbar ist, überträgt der Client ausstehende Änderungen automatisch. Eine Bestätigung beendet den Versand und lässt die lokale Kopie bestehen. Eine fehlende oder leere Antwort des Servers löst keine lokale Löschung aus.

### Betrieb im Oldfire DC

**Ziel ist ein hochverfügbarer S3-Zugang.** Die RGW-Dienste auf den PVE-Knoten bedienen dieselbe Zone. Der vorhandene Zoraxy soll Anfragen an `https://dementia.mraus.de` auf die erreichbaren Instanzen verteilen. Aufbau, aktuellen Stand und Prüfschritte beschreibt der [Betriebsplan](RADOS-GATEWAY.md).

Die Objektdaten liegen auf Erasure Coding 4+2. Der Bucket-Index und die Verwaltungsdaten für mehrteilige Übertragungen nutzen dreifache Replikation. Die physische Trennung ist für die Clients unsichtbar.

Die Gateways bedienen die [Vorschau](referenzen/Tranche-2-Pruefstand.md). Die zehn privaten Plätze und die isolierten Laborbestände sind getrennt. Im LXC 109 laufen zwei Docker-Container. Der Vergabedienst erfasst die Nutzung, sperrt nach einem Kalendermonat Inaktivität den gesamten Bestand und stellt einen dauerhaften Auftrag aus. Der getrennte Wartungsdienst prüft die Zuordnung sowie alle Objekte und leert den Bucket. Erst nach bestätigter Leerung wird der Platz neu vergeben. Die lokalen Kopien überdauern die Löschung. Einzelheiten im [Betriebsplan](server/README.md#inaktivität).

### Abgleich und Freigabe in der ersten Vorschau

- Der [Rust-Kern](crates/core/src/merge.rs) verschlüsselt die Datensätze und führt Änderungen gegenüber dem gemeinsamen Stand zusammen. Die gemeinsame [TypeScript-Anbindung](src/sync.ts) steuert Netzabrufe, Wiederholungen und die Übergabe an den Editor. Browser und native Clients verwenden denselben Ablauf. Abweichend vom langfristigen Ziel liegt ein Teil der Abgleichlogik einschließlich Geräteverwaltung derzeit in TypeScript.
- Die [lokale Replik](src/replica.ts) speichert für jede UUID den ETag, die zuletzt bestätigte lokale Revision und die entschlüsselt vergleichbare Gegenfassung. Auf dem Datenträger sind diese Angaben wie die Zugangsdaten mit dem lokalen Schlüssel verschlüsselt. Ein Protokolleintrag vor dem Ersetzen eines Datensatzes ordnet einen Neustart zwischen Ersetzung und Bestätigung zu. Revisionsnummern gelten nur auf dem jeweiligen Gerät.
- Die [Geräteverwaltung](src/access.ts) verpackt die gemeinsamen Datenschlüssel mit AES-GCM für jeden Gerätecode separat. Das Verwaltungsgerät kann die Liste der Geräte und ihrer Freigaben mit dem Wiederherstellungscode öffnen. Jeder Code enthält einen eigenen zufälligen 256-Bit-Schlüssel. Die verschlüsselten Umschläge sind an den S3-Endpunkt, Bucket und Empfänger gebunden. Ein Wechsel der Adresse erfordert daher eine geplante Migration.
- Beim Widerruf entsteht ein neuer Datenschlüssel. Nur die verbleibenden Empfänger bekommen einen Umschlag dafür. Ältere Datenschlüssel bleiben für die noch unveränderten Objekte erforderlich. Beim vollständigen Zurücksetzen wechseln auch der Verwaltungscode und alle Freigaben. Der S3-Zugang jedes Geräts wird unabhängig davon verwaltet.
- Der Client prüft die Freigaben vor dem Versand. Während dieser Prüfung entstandene Änderungen warten auf den nächsten Durchgang. Die aktive App fragt die Objektliste nach jeweils 400 ms erneut ab, im Hintergrund nach 15 Sekunden. Lokale Änderungen stoßen nach 70 ms einen Durchgang an. Nach einem Fehler steigt das Intervall schrittweise auf bis zu 60 Sekunden. Eine Rückkehr ins Netz löst sofort einen neuen Versuch aus.

Ab Build 2001 bindet die [Speichervergabe](server/README.md) neue Profile automatisch an private Buckets. Der Dienst signiert zulässige Einzelanfragen. Der Client überträgt die verschlüsselten Datensätze direkt zu RGW. Bei Ausfall des Signierdienstes kann er lokal weiterarbeiten. Die [externe API](BEDIENKONZEPT.md#protokoll) und Push-Benachrichtigungen bleiben offen. Bei der Kopplung und für geänderte Datensätze laufen bis zu vier Abrufe gleichzeitig. Die Abfrage der vollständigen Objektliste ist für kleine Testbestände ausgelegt.

### Vorschlag zur Speicherung von Anhängen

Die Notiz verweist auf eine unveränderliche Anhangsversion. Der Client verschlüsselt die Datei blockweise und überträgt große Objekte per S3 Multipart Upload. Die verschlüsselte Notiz enthält die Zuordnung zum Objekt.

Erst nach Abschluss und Prüfung des Uploads veröffentlicht der Client die neue Referenz per bedingtem Schreiben der Notiz. Bei einem Konflikt bleibt der bisherige Verweis gültig. Eine spätere Bereinigung muss auch ältere Notizversionen und unterbrochene Übertragungen berücksichtigen. Unabhängige Textänderungen haben beim Abgleich Vorrang.

## Prüfung im ersten Meilenstein

Tiptap auf Basis von ProseMirror ist der erste Kandidat für den gemeinsamen Editor. Die Wahl der konkreten Editorbibliothek bleibt bis zum [Schreibtest](IMPLEMENTIERUNGSPLAN.md#alltagstest-auf-allen-drei-clients) offen.

- **D-03** vergleicht Eingabe, Autokorrektur, Auswahl und Rückgängig auf allen drei Clients mit den Aufnahmen aus D-00.
- **D-04** prüft mit derselben Testnotiz, ob der native Rust-Kern und die WebAssembly-Fassung Text, Formatierung und Häkchen nach dem erneuten Öffnen gleich wiedergeben.
- **D-09** prüft die Bearbeitung derselben Notiz über alle drei Clients hinweg.

Weicht ein Ablauf ab, halten wir die Schritte und den beobachteten Unterschied fest. Zuerst prüfen wir eine Korrektur im gemeinsamen Editor oder in der Systemintegration. Eine eigene native Oberfläche, etwa mit SwiftUI und AppKit, kommt erst infrage, wenn der Vergleich belegt, dass die gemeinsame Lösung das Bedienziel auf dieser Plattform verfehlt.
