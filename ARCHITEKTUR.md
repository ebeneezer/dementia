# Dementia – Architektur

**Beschlossen.** Die Hauptsprachen sind **Rust und TypeScript**. Web, macOS, Android und später Linux teilen sich einen Anwendungskern, einen Rich-Text-Editor und eine Oberfläche. Damit gilt eine Korrektur am Listenverhalten beispielsweise für alle vier Clients.

Das [Bedienerlebnis von Apple Notizen](BEDIENKONZEPT.md#oberstes-projektziel) hat Vorrang. Die gemeinsame Oberfläche bietet eine Desktop- und eine Mobilansicht. Jede folgt ihrer eigenen Referenz.

## Aufgabenverteilung

| Bereich | Verantwortung |
|---|---|
| Rust | Gemeinsames Datenmodell, versioniertes Dokumentformat, Validierung, Verschlüsselung der Datensätze, Zusammenführung und nativer Speicher |
| TypeScript | Ein gemeinsamer Editor für Texteingabe, Auswahl, Formatierung, Listen, Tabellen und Rückgängig. Abgleich, Medien und Export für alle Clients |
| React mit TypeScript | Ordner, Notizenliste, Navigation, Werkzeugleisten und kontextabhängige Menüs |
| Systemintegration | Zugriff auf lokale Dateien, Schlüsselspeicher, Biometrie und Kamera. Objective-C oder Swift unter macOS und Kotlin unter Android nur dort, wo die Plattform es erfordert. |

Der Editor verarbeitet Tastatureingaben, Cursor und Auswahl direkt. Er übergibt inhaltliche Änderungen an den Rust-Kern. Alle Clients speichern und synchronisieren dieselbe Dokumentstruktur. Die Plattformanbindung enthält keine eigenen Regeln für das Notizformat oder den Abgleich.

## Einbindung je Plattform

- **Web** lädt die gemeinsame Oberfläche direkt im Browser. Der Rust-Kern läuft als WebAssembly. Für lokale Speicherung und Gerätezugriff nutzt die Web-App Browser-Schnittstellen.
- **macOS und Android** nutzen Tauri 2 für die gemeinsame Oberfläche und binden den Rust-Kern nativ ein. Für direkte Aufrufe aus Swift oder Kotlin kommt bei Bedarf UniFFI infrage.
- **Linux** übernimmt nach dem ersten Meilenstein dieselbe Architektur wie die macOS-App mit eigener Systemintegration.

## Zentraler Datenbestand

**Beschlossen.** Dementia nutzt die S3-Schnittstelle des Ceph Object Gateway (RADOS Gateway, RGW) im Oldfire DC. Verschlüsselte Ordner, Notizen und Anhänge liegen als Objekte im gemeinsamen Ceph-Cluster. PostgreSQL und PostgREST entfallen.

Die Geräte bearbeiten ihre verschlüsselte Arbeitskopie auch offline und gleichen Änderungen über den Server ab. Notizinhalte, Anhänge und Vorschaubilder bleiben [Ende-zu-Ende-verschlüsselt](BEDIENKONZEPT.md#gerätewechsel-und-abgleich). Die Schlüssel zur Entschlüsselung bleiben bei den berechtigten Clients.

**Bei Ausfall des zentralen Speichers** bleiben bereits lokal gespeicherte Daten einschließlich der Originaldateien verfügbar. Dementia speichert Änderungen zuerst dauerhaft auf dem Gerät. Auch nach einem Neustart ohne Gateway lässt sich weiterarbeiten. Sobald der Dienst wieder erreichbar ist, überträgt der Client ausstehende Änderungen automatisch. Eine Bestätigung beendet den Versand und lässt die lokale Kopie bestehen. Eine fehlende oder leere Antwort des Servers löst keine lokale Löschung aus.

### Betrieb im Oldfire DC

**Ziel ist ein hochverfügbarer S3-Zugang.** Die RGW-Dienste auf den PVE-Knoten bedienen dieselbe Zone. Der vorhandene Zoraxy soll Anfragen an `https://dementia.mraus.de` auf die erreichbaren Instanzen verteilen. Aufbau, aktuellen Stand und Prüfschritte beschreibt der [Betriebsplan](RADOS-GATEWAY.md).

Die Objektdaten liegen auf Erasure Coding 4+2. Der Bucket-Index und die Verwaltungsdaten für mehrteilige Übertragungen nutzen dreifache Replikation. Die physische Trennung ist für die Clients unsichtbar.

Die [Vorschau](referenzen/Tranche-3-Pruefstand.md) nutzt getrennte Labor- und Vorschauzugänge. Im LXC 109 laufen zwei Container. Der Vergabedienst ordnet einem neuen Bestand bei Aktivierung einen geprüften freien Bucket zu oder lässt vom Wartungsdienst einen neuen anlegen. Nach 30 Tagen ohne gemeldete Nutzung sperrt die Vergabe den Bestand. Der Wartungsdienst prüft und löscht die Objekte und den Bucket. Lokale Kopien bleiben erhalten. Einzelheiten im [Betriebsplan](server/README.md#inaktivität).

### Abgleich und Freigabe in der ersten Vorschau

- Der [Rust-Kern](crates/core/src/merge.rs) verschlüsselt die Datensätze und führt Änderungen gegenüber dem gemeinsamen Stand zusammen. Die gemeinsame [TypeScript-Anbindung](src/sync.ts) steuert Netzabrufe, Wiederholungen und die Übergabe an den Editor. Browser und native Clients verwenden denselben Ablauf. Abweichend vom langfristigen Ziel liegt ein Teil der Abgleichlogik einschließlich Geräteverwaltung derzeit in TypeScript.
- Die [lokale Replik](src/replica.ts) speichert für jede UUID den ETag, die zuletzt bestätigte lokale Revision und die entschlüsselt vergleichbare Gegenfassung. Auf dem Datenträger sind diese Angaben wie die Zugangsdaten mit dem lokalen Schlüssel verschlüsselt. Ein Protokolleintrag vor dem Ersetzen eines Datensatzes ordnet einen Neustart zwischen Ersetzung und Bestätigung zu. Revisionsnummern gelten nur auf dem jeweiligen Gerät.
- Die [Geräteverwaltung](src/access.ts) verpackt die gemeinsamen Datenschlüssel mit AES-GCM für jeden Gerätecode separat. Das Verwaltungsgerät kann die Liste der Geräte und ihrer Freigaben mit dem Wiederherstellungscode öffnen. Jeder Code enthält einen eigenen zufälligen 256-Bit-Schlüssel. Die verschlüsselten Umschläge sind an den S3-Endpunkt, Bucket und Empfänger gebunden. Ein Wechsel der Adresse erfordert daher eine geplante Migration.
- Beim Widerruf entsteht ein neuer Datenschlüssel. Nur die verbleibenden Empfänger bekommen einen Umschlag dafür. Ältere Datenschlüssel bleiben für die noch unveränderten Objekte erforderlich. Beim vollständigen Zurücksetzen wechseln auch der Verwaltungscode und alle Freigaben. Der S3-Zugang jedes Geräts wird unabhängig davon verwaltet.
- Ab Build 3002 liest der Client beim Start die lokalen Empfangsbestätigungen in Gruppen von bis zu 24 Einträgen. Er ruft Gerätefreigabe und Objektliste gleichzeitig ab. Weicht der ETag der Freigabe vom Eintrag in der Liste ab, liest er die Freigabe vor dem Datenaustausch erneut. Bei der Kopplung bleibt die zweite Bestandsprüfung erhalten.
- Vor dem Versand prüft der Client die Freigabe. Änderungen während dieser Prüfung warten auf den nächsten Durchgang. Der Editor speichert jede Eingabe sofort lokal. Automatisch sendet er nach 500 ms Schreibpause, bei durchgehender Eingabe spätestens nach etwa fünf Sekunden. Andere lokale Änderungen stoßen nach 70 ms einen Abgleich an. Ein unberührter Entwurf wird beim Verwerfen auch über das Kontextmenü nur lokal entfernt.
- Nach empfangenen Änderungen oder geänderten Gerätefreigaben mit weiteren Geräten fragt die App vier Sekunden lang alle 350 ms nach. Danach verdoppelt sich die Pause bis auf drei Sekunden. Ein einzeln genutztes Konto startet mit 1,5 Sekunden. Geteilte Inhalte prüft die App alle zwei Sekunden, ohne Freigaben alle sechs Sekunden. Im Hintergrund beträgt die Pause jeweils 15 Sekunden. Die Replik verlängert bei Fehlern auf bis zu 60 Sekunden. Bei Wiederverbindung und Sichtbarkeitswechsel stößt sie einen Abgleich an.

Ab Build 2001 bindet die [Speichervergabe](server/README.md) neue Profile automatisch an private Buckets. Der Dienst signiert zulässige Einzelanfragen. Der Client überträgt die verschlüsselten Datensätze direkt zu RGW. Bei Ausfall des Signierdienstes kann er lokal weiterarbeiten. Die [externe API](BEDIENKONZEPT.md#protokoll) und Push-Benachrichtigungen bleiben offen. Bei der Kopplung und für geänderte Datensätze laufen bis zu vier Abrufe gleichzeitig. Die Abfrage der vollständigen Objektliste ist für kleine Testbestände ausgelegt.

### Notiz- und Ordnersperren ab Tranche 4

Der [Client](src/protection.ts) erzeugt für jede Sperre einen zufälligen Salt und leitet mit PBKDF2-HMAC-SHA256 und 600.000 Durchläufen einen 256-Bit-Schlüssel ab. Der bestehende Rust-Kern verschlüsselt den vollständigen Eintrag mit AES-GCM und bindet ihn an seine UUID. Die äußere Geräte- und Bestandsverschlüsselung bleibt erhalten. Nur geschützte Einträge verwenden Version 4. Eine Ordnersperre umschließt die bestehenden Sperren ihrer Kinder.

Innerhalb der äußeren Verschlüsselung bleiben Kennungen, Zuordnung, Änderungszeit, Papierkorbstatus und die Transportdaten der Anhänge lesbar. Dateiname, Dateischlüssel und Inhalt liegen unter der zusätzlichen Sperre. Der [Medientransport](src/media.ts) prüft verschlüsselte Dateiteile über SHA-256. So können auch geschlossene Einträge abgeglichen und gesichert werden.

Lokal ändert der Client den gesamten betroffenen Teilbaum in einer IndexedDB-Transaktion oder über das Wiederanlaufprotokoll des nativen Speichers. Der Abgleich überträgt die Einträge einzeln. Trifft eine Sperre auf eine ungesendete Änderung, hält die [Replik](src/replica.ts) die lokale Fassung im geräteverschlüsselten Konfliktprotokoll. Die Oberfläche verlangt vor dem Vergleich die Freigabe. Frühere Kopien lassen sich nicht nachträglich schützen.

Die [Systemfreigabe](src/biometry.ts) ist freiwillig und gilt je Gerät und Sperre. Der [Prüfstand](referenzen/Tranche-4-Pruefstand.md) beschreibt Schlüsselspeicher, Grenzen und ausstehende Plattformprüfungen.

### Anhänge ab Tranche 3

[Dokumentversion 3](crates/core/src/document.rs) ergänzt den Absatz um eine atomare Dateireferenz. Sie enthält eine zufällige UUID, den Dateischlüssel, Dateiname, MIME-Typ, Größe und Anzeigeoption. Die Versionen 1 und 2 bleiben lesbar. Ein neuer Anhang wird erst nach dem lokalen Speichern aller Teile eingefügt. Miniaturen entstehen auf dem Gerät.

Ab Build 3003 gilt die lokale Einstellung `attachmentSize` für alle Bild- und PDF-Vorschauen. Ohne explizite Wahl gilt weiter das vorhandene Feld `small`. Eine Änderung der Anzeige erzeugt keine neue Dokumentrevision. Die [Vorschau](src/previewZoom.ts) berechnet die Einpassung anhand der verfügbaren Fläche neu, wenn das Fenster seine Größe ändert.

Die [Mac-App](src/macCamera.ts) bezieht das Bild über [AVFoundation](src-tauri/src/camera.m). Bei einer Aufnahme öffnet sie ausschließlich eine verbundene, verfügbare eingebaute Weitwinkelkamera. Die Sitzung bleibt an dieses Gerät gebunden. Die WebView fordert bei Video nur das Mikrofon an. Die Vorschau holt jeweils ein Bild ab, ein Foto übernimmt die volle Auflösung der laufenden Sitzung. Ein Sitzungskennzeichen trennt einen erneuten Versuch von verspäteten Antworten. Die App schließt die Kamera beim Verlassen der Vorschau oder nach ausbleibenden Bildabrufen.

Bei **Foto oder Video auswählen** liest Android die ausgewählten Inhalts-URIs mit dem `ContentResolver` im bestehenden Dateikanal. Die WebView fordert jeweils den nächsten Teil an. Ein Abbruch der Auswahl lässt die Notiz unverändert. Browser und Mac verwenden weiterhin die normale Dateiauswahl.

Android überträgt das entschlüsselte Original erst nach Auswahl des Ziels über den bestehenden lokalen Dateikanal. **Auf Gerät sichern** schreibt über `ACTION_CREATE_DOCUMENT` direkt zum gewählten Ziel. **Mit anderer App teilen** erzeugt im privaten Cache unter `outgoing/` eine lesbare Kopie mit zufälligem Namen. Der [Android-Dateikanal](src-tauri/gen/android/app/src/main/java/io/github/ebeneezer/dementia/SharedFiles.kt) prüft die Länge und übergibt eine schreibgeschützte Inhalts-URI über `ACTION_SEND` an die Systemauswahl. Er plant die Löschung der Kopie nach 15 Minuten ein. Endet der Prozess vorher, setzt der nächste Start die Bereinigung fort. Bereits weitergegebene Kopien in anderen Apps bleiben davon unberührt.

[Medien](src/media.ts) werden je Datei mit einem eigenen zufälligen 256-Bit-Schlüssel in Blöcken zu 1.048.576 Byte verschlüsselt. Jeder Block enthält einen zufälligen 12-Byte-IV und ein 16-Byte-Authentifizierungstag. AES-GCM bindet Dateikennung, Gesamtgröße und Blocknummer an den Inhalt. Die Anhangsdaten liegen als Chiffretext im IndexedDB-Speicher `sync` oder nativ in einzelnen `.media`-Dateien.

RGW erhält pro Block ein unveränderliches Objekt unter `dementia/v1/media/<UUID>/<Nummer>`. Ein bedingtes PUT mit `If-None-Match: *` genügt. Die vorhandene Signaturprüfung und die Objektliste erlauben das Fortsetzen ohne zusätzliche S3-Multipart-Berechtigungen. Bei Wiederaufnahme prüft der Client bereits übertragene Teile einer noch unveröffentlichten Datei. Der Server sieht Objektkennungen, Größen und Zugriffszeiten.

Die Warteschlange verwendet eine gemeinsame Objektliste und überträgt bis zu vier Blöcke gleichzeitig, auch innerhalb einer einzigen Datei. Die Blocknummer bestimmt die Reihenfolge im Original. Bei einem Fehler wiederholt der laufende Client nur die fehlgeschlagenen Blöcke. Nach einem Neustart prüft er den Bestand erneut. Eine erfolgreiche lokale Prüfung oder ein Download löst keine zusätzliche Bestandsabfrage pro Datei aus. Nach Abschluss der Warteschlange zieht der Client den nächsten Durchgang bei ausstehenden Veröffentlichungen oder einer noch freizugebenden Reservierung vor.

[Die Replik](src/replica.ts) veröffentlicht Text während des Uploads ohne die noch unbestätigten Verweise. Die lokale Revision bleibt offen. Erst nach vollständiger Übertragung erscheint der neue Verweis auf den anderen Geräten. Diese laden die Originale automatisch. Nicht mehr referenzierte Teile bleiben vorerst erhalten, damit Rückgängig, Duplikate oder zeitweise getrennte Geräte ihre Daten behalten. Die [Aufbewahrungsfrist](server/README.md#inaktivität) gilt weiterhin für den gesamten Cloud-Bestand.

### Sicherung und Wiederherstellung

[Das Archiv](src/archive.ts) enthält die Kennung `DMNT0001`, 16 Byte Salt, 12 Byte IV, vier Byte Manifestlänge in Big-Endian, das verschlüsselte Manifest und die verschlüsselten Originalblöcke in der Reihenfolge des ersten Vorkommens. PBKDF2 mit SHA-256 und 600.000 Durchläufen leitet aus dem Passwort den AES-256-GCM-Schlüssel ab. Der Header wird authentifiziert. Das Manifest enthält die Dokumente einschließlich der Dateischlüssel. Es ist auf 128 MiB begrenzt. Doppelte Verweise benötigen nur eine Kopie der Datei.

Ab Build 3001 verwenden Menü, Dialog und [Status](src/sync.ts) dieselbe Bedingung für **Abgeglichen**. Vor dem Verpacken wird erneut synchronisiert. Vor der Ausgabe prüft der Client den Status und ob der lokale Bestand unverändert ist. Ein getrennter Client kann noch unveröffentlichte Änderungen besitzen.

Die Wiederherstellung überprüft erst Passwort, Baum, Länge und jeden Block. Nach Bestätigung prüft sie die Blöcke beim Schreiben erneut. Nur ein unverbundener Bestand mit unverändertem Standardordner ist ein zulässiges Ziel. Im Browser ersetzt eine strikte IndexedDB-Transaktion die Datensätze. Der native [Speicher](crates/core/src/disk.rs) legt ein verschlüsseltes Journal an und schließt einen unterbrochenen Vorgang vor der nächsten Anzeige ab. Gerätezugänge und Abgleichsbestätigungen werden nicht kopiert.

### Sprache

[Die Oberfläche](src/language.ts) wählt beim Start aus den Sprachvorgaben von macOS, Android oder Browser die erste unterstützte Sprache (Deutsch oder Englisch) und übernimmt deren regionale Variante. Ersatzsprache ist Englisch. Diese Auswahl wird nicht synchronisiert.

## Prüfung im ersten Meilenstein

Tiptap auf Basis von ProseMirror ist der erste Kandidat für den gemeinsamen Editor. Die Wahl der konkreten Editorbibliothek bleibt bis zum [Schreibtest](IMPLEMENTIERUNGSPLAN.md#alltagstest-auf-allen-drei-clients) offen.

- **D-03** vergleicht Eingabe, Autokorrektur, Auswahl und Rückgängig auf allen drei Clients mit den Aufnahmen aus D-00.
- **D-04** prüft mit derselben Testnotiz, ob der native Rust-Kern und die WebAssembly-Fassung Text, Formatierung und Häkchen nach dem erneuten Öffnen gleich wiedergeben.
- **D-09** prüft die Bearbeitung derselben Notiz über alle drei Clients hinweg.

Weicht ein Ablauf ab, halten wir die Schritte und den beobachteten Unterschied fest. Zuerst prüfen wir eine Korrektur im gemeinsamen Editor oder in der Systemintegration. Eine eigene native Oberfläche, etwa mit SwiftUI und AppKit, kommt erst infrage, wenn der Vergleich belegt, dass die gemeinsame Lösung das Bedienziel auf dieser Plattform verfehlt.
