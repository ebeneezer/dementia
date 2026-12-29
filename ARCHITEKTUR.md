# Dementia – Clientarchitektur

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

## Prüfung im ersten Meilenstein

Tiptap auf Basis von ProseMirror ist der erste Kandidat für den gemeinsamen Editor. Die Wahl der konkreten Editorbibliothek bleibt bis zum [Schreibtest](IMPLEMENTIERUNGSPLAN.md#alltagstest-auf-allen-drei-clients) offen.

- **D-03** vergleicht Eingabe, Autokorrektur, Auswahl und Rückgängig auf allen drei Clients mit den Aufnahmen aus D-00.
- **D-04** prüft mit derselben Testnotiz, ob der native Rust-Kern und die WebAssembly-Fassung Text, Formatierung und Häkchen nach dem erneuten Öffnen gleich wiedergeben.
- **D-09** prüft die Bearbeitung derselben Notiz über alle drei Clients hinweg.

Weicht ein Ablauf ab, halten wir die Schritte und den beobachteten Unterschied fest. Zuerst prüfen wir eine Korrektur im gemeinsamen Editor oder in der Systemintegration. Eine eigene native Oberfläche, etwa mit SwiftUI und AppKit, kommt erst infrage, wenn der Vergleich belegt, dass die gemeinsame Lösung das Bedienziel auf dieser Plattform verfehlt.
