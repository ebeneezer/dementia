# Tranche 2 – Storage und Sync

## Build 2006 vom 30. Dezember 2026

**Tranche 2 abgeschlossen.** Der Git-Tag `T2-fertig` markiert den Stand 0.2.6 einschließlich der Dienste und Tests. Die vier offenen Geräteprüfungen zu D-06 bis D-09 stehen gemeinsam unter **To Do** im [Kanban](../dementia.kanban).

**Praxistest.** Dr. Raus bestätigte den Dreifachabgleich zwischen Mac, Android und Web mit Build 2004. Das Koppeln auf Android dauerte auffallend lange. [Build 2005](https://github.com/ebeneezer/dementia/commit/ca95593fdc7ee29139f229c2352a4cee3f046140) enthält die Änderungen an Kopplung, Abgleich und Wiederanlauf. [Build 2006](https://github.com/ebeneezer/dementia/commit/396d69d030c231f9f973b82005603e6ef3786bb1) schließt zusätzlich die Korrektur der Eingabetaste nach Überschriften ein.

**Veröffentlichung.** [Web](https://dev.ts.mraus.de:4174/), [Mac](https://dev.ts.mraus.de:4174/Dementia-Mac.zip) und [Android](https://dev.ts.mraus.de:4174/Dementia.apk) gemeinsam auf Version 0.2.6 aktualisiert. Der [Mac-Lauf auf Apple Silicon](https://github.com/ebeneezer/dementia/actions/runs/52743281157) prüfte die Ad-hoc-Signatur, das Symbol, den Schlüsselbund und zwei lokale Starts. Die ARM64-APK enthält die geprüften Webdateien und hat dieselbe Debug-Signatur wie 2004. Die Startseite, alle 14 Webdateien und beide Downloads wurden nach dem Austausch über die festen HTTPS-Adressen mit den Paketen in `artifacts/Sync-Build-2006/` verglichen. Eine lokale Testnotiz blieb beim Wechsel von Build 2004 auf 2006 und beim Offline-Neustart erhalten. Ein noch offener Tab kann die alte Version halten.

### Ergebnisse für D-06 bis D-09

| Karte | Nachweis in Build 2006 |
|---|---|
| D-06 | QR-Beitritt in beiden Richtungen, manuelle Eingabe, Freigabe durch ein bereits verbundenes Gerät, wiederholter Widerruf, erneute Freigabe und Wiederherstellung per Code bestanden. Bei Entzug gab der Dienst dem betreffenden Gerät keine weiteren Signaturen. Nach einem Entzug ließ sich aus der lokalen Kopie ein getrennter Bestand erstellen. Der ursprüngliche Bestand blieb unverändert. |
| D-07 | Verschlüsselter Datenaustausch mit Oldfire. Drei Textänderungen waren nach 435, 512 und 433 ms auf beiden Empfängern sichtbar, einschließlich Zeilenauswahl. In Chromium und WebKit wartete eine fremde Änderung während einer simulierten Texteingabe auf den Abschluss der Zeichenkomposition. Text, Einfügemarke, Fokus, Auswahl, Bildlauf und lokales Rückgängig in den geprüften Abläufen erhalten. |
| D-08 | Getrennte Offline-Änderungen an Text und Häkchen zusammengeführt. Bei einer Unterbrechung nach dem Schreiben auf die native Festplatte und vor der Empfangsbestätigung blieb genau eine Notiz erhalten. Ein Konflikt zwischen endgültigem Löschen und Offline-Bearbeitung blieb nach Neustart sichtbar. Nach Auswahl der bearbeiteten Fassung erschien die Notiz wieder in allen drei Profilen. |
| D-09 | Einkaufsliste mit einem Rust-Profil begonnen, in einem zweiten ergänzt und im Web abgehakt. Der Abgleich erfolgte automatisch. Abmelden nach Widerruf und Neustart des Browsers hinterließen keine sichtbaren Notizen. Bei unbestätigten lokalen Änderungen bleibt die Abmeldung gesperrt. Wiederanmeldung mit gesichertem Code bestanden. |

**Messaufbau.** Der [Dreifachtest](../tests/triple.mjs) verwendet zwei getrennte native Rust-Prozesse auf Dev mit jeweils eigenem Schlüssel und Dateispeicher sowie ein Browserprofil mit WebAssembly und IndexedDB. Chromium und WebKit übernehmen die Darstellung. Die [Testbrücke](../tests/native.mjs) ersetzt das Betriebssystemfenster und den Schlüsselbund. Die Signaturen kommen von einer getrennten Instanz der Vergabe auf Dev. Die verschlüsselten Objekte gehen per HTTPS direkt an die Laborbuckets in Oldfire. Die Zeitwerte sind Labormessungen. Sie belegen keine garantierte Laufzeit auf Smartphones.

**Kopplung.** Vom Bestätigen der Freigabe bis zur Anzeige „Abgeglichen“ mit 16 Notizen und einem Ordner im [Chromium-Test](../tests/cloud.mjs) mit simulierter Kamera. Je drei abwechselnde Durchläufe. 2004 benötigte 1.821, 1.827 und 1.819 ms. 2006 benötigte 1.320, 1.326 und 812 ms. Der Median sank um rund 28 Prozent. Ein vierter neuer Bestand derselben Adresse binnen einer Minute wurde im Dreifachtest zunächst begrenzt und anschließend automatisch eingerichtet. Für den Beitritt zu einem bestehenden Bestand gilt diese Vergabegrenze nicht.

**Aufbewahrung.** Der [Wartungsdienst](../server/README.md#inaktivität) läuft für alle zehn Vorschauplätze. Bei der Inbetriebnahme war ein Bestand aktiv. Keiner war zur Löschung fällig. Die Tests haben die Zeit nur im Labor vorgestellt. Sie prüften echte Objektlöschungen in den zwei getrennten Laborbuckets, spätes Lesen, Monatsende im Schaltjahr, eine unterbrochene Löschung, Neustart, Sperre und Wiedervergabe. Beide Laborbuckets wurden anschließend leer vorgefunden.

**Automatisierte Prüfung.** Bestanden sind 53 Chromium-Tests, neun WebKit-Abgleichtests, 13 Diensttests, zwölf Rust-Tests, der separate Test mit vollem Dateisystem und der Austausch beider Dokumentversionen zwischen Rust und WebAssembly. Die [Aktualisierungsprüfung](../tests/upgrade.mjs) schließt den alten Tab erst, wenn die neue Version vollständig zwischengespeichert ist. Aktualisierungen von 2004 und 2005 auf 2006 bestanden einschließlich Offline-Start. In einem ersten Versuch blieb beim sofortigen Wiederöffnen noch Build 2004 sichtbar. Nach dem Schließen des Testbrowsers startete dasselbe Profil unter 2006.

**Abnahmegrenzen.** Die native Android-Kamera, Eingabe über die Bildschirmtastatur, Zeitmessung und gezielte Abbrüche auf den physischen Geräten sowie der direkte Vergleich mit Apple Notizen bleiben offen. Der [Mac-Bericht](Apple-Notizen-UX-Analyse.md) enthält keine Messung des Netzabgleichs. Die technischen Prüfungen ersetzen keine unabhängige Sicherheitsprüfung. Die nachfolgenden historischen Angaben zu lokalen Vorschauen, manueller Vergabe und ausgeschalteter Löschung gehören zum jeweiligen früheren Build.

## Entwicklungsstand 0.2.4, Build 2004 vom 30. Dezember 2026

[Clientstand](https://github.com/ebeneezer/dementia/commit/1b5d9852a348f2ffbe00a61178408553dfdbf577) mit den zwei Aktionen **Gerät hinzufügen** und **Code scannen**. Die manuelle Übertragung steht unter **Ohne Kamera** und **Code eingeben** zur Verfügung. Beim Anzeigen eines QR-Codes entstehen weder eine Gerätefreigabe noch ein neuer aktiver Datenbestand. Die Bestätigung erfolgt erst nach dem Scan. Der Dienst in Oldfire unterstützt das neue und das bisherige Verfahren.

- Der QR-Renderer setzte in Build 2002 eine feste Breite von 410 Pixeln. Im WebKit-Test ragte die Anzeige 30 Pixel über den Dialog hinaus. In Build 2004 blieb der QR-Code bei 1180, 375 und 320 Pixel Fensterbreite quadratisch, horizontal zentriert und vollständig im Dialog. Die Tests dekodieren das Bildschirmbild des QR-Codes.
- Beim erneuten Beitritt lief die Rückmeldung in einer Vorversion gelegentlich ins Leere. Die App prüft die aktuell laufende Aktion jetzt unmittelbar bei Ankunft der Freigabe. Die Laborprüfung entzieht die Freigabe des Telefons dreimal nacheinander und koppelt es jeweils neu. Anschließend wiederholt sie den Vorgang in der Gegenrichtung. Die Kameras der Browserprofile sind simuliert.
- Die Android-App verwendet die bestehende Notizgrafik mit dem Graphitverlauf des Mac-Symbols. Der Test der APK prüft die Verweise auf das normale und runde Symbol, die Farben beider Android-Varianten und die bisherige Debug-Signatur. Eine Sichtprüfung auf einem realen Android-Startbildschirm und die native Kameraabnahme stehen aus.
- In Chromium und WebKit bestanden die Laborläufe mit zwei leeren Geräten, anschließend mit vorhandenen Daten einschließlich der Wiederholungen nach Widerruf in beiden Richtungen. Die Laborobjekte wurden entfernt. Hinzu kommen 48 Chromium-Tests, acht WebKit-Tests, zehn Diensttests, zwölf Rust-Tests und beide Rust/WASM-Austauschprüfungen.
- Der [Mac-Lauf](https://github.com/ebeneezer/dementia/actions/runs/52726275109) prüfte auf Apple Silicon die Ad-hoc-Signatur, zwei lokale Starts und den Schlüsselbund. [Mac-ZIP](https://dev.ts.mraus.de:4174/Dementia-Mac.zip) und [Android-APK](https://dev.ts.mraus.de:4174/Dementia.apk) wurden nach dem Austausch über die festen HTTPS-Adressen abgerufen. Die Versionsangaben und SHA-256-Werte stimmten mit den geprüften Paketen in `artifacts/Tranche-2-Build-2004/` überein.
- Die [Webvorschau](https://dev.ts.mraus.de:4174/) wurde von Build 1012 auf 2004 aktualisiert. Alle 14 per HTTPS abgerufenen Dateien stimmten mit dem Webpaket überein. In einem getrennten Chromium-Profil blieb eine unter Build 1012 angelegte Testnotiz nach dem Wechsel auf 2004 und beim anschließenden Offline-Start lesbar. Im Abgleich waren „Gerät hinzufügen“ und „Code scannen“ sichtbar.

## Entwicklungsstand 0.2.2, Build 2002 vom 30. Dezember 2026

[Client und Dienst](https://github.com/ebeneezer/dementia/commit/e9b30cff0b53e29be2ba382fa3fa128dceb6e846) unterstützen den [Beitritt per QR-Code](../README.de.md#dementia-cloud-ab-build-2002). [Betriebsdetails](../server/README.md#beitritt-ab-build-2002) und Pakete mit Prüfsummen in `artifacts/Tranche-2-Build-2002/`. Die laufende Webvorschau 1012 blieb unverändert.

- Im Oldfire-Labor liefen beide QR-Richtungen mit zwei privaten RGW-Buckets und lokalem Vergabedienst. Chromium verwendete einen Videostream aus einem Canvas, WebKit ein simuliertes Videobild. Beide dekodierten die angezeigten Codes. Die Tests prüften den Abbruch beim ersten Abruf, die Wiederholung nach verlorener Freigabeantwort, die Wiedervergabe des leeren Platzes und den Beitritt bei ausgeschöpfter Vergabe. Testobjekte anschließend entfernt.
- Ein verbundenes Gerät gab den Browser nach Bestätigung frei. Am Hauptgerät ließen sich Telefon und Browser einzeln sperren. Der Test prüfte die manuelle Eingabe bei abgelehnter Kameranutzung, den Wechsel nach ausdrücklicher Übernahme und die erneute Öffnung des ursprünglichen unveränderten Bestands in einem weiteren Profil.
- Auf dem Docker-Host wurde nur der Vergabedienst aktualisiert. Der öffentliche QR-Test prüfte Anmeldung einer Anfrage, Status, Abholung mit einem falschen und dem richtigen Beleg, Abbruch und erneuten Abruf nach Abbruch. Dabei wurde kein öffentlicher Speicherplatz verwendet. Automatische Löschung aktiver oder früher aktivierter Datenbestände ist weiterhin aus.
- 47 Chromium-Tests, sieben WebKit-Synchronisationstests, acht Diensttests und zwölf Rust-Tests bestanden. Rust/WASM-Austausch in beiden Dokumentversionen und Apple-Silicon-Kompilierprüfung bestanden.
- Der [Mac-Lauf](https://github.com/ebeneezer/dementia/actions/runs/52717891890) prüfte die Ad-hoc-Signatur, zwei lokale Starts und den Schlüsselbund. Das Mac-Paket enthält den Kamerahinweis. Die Android-APK für ARM64 hat Versionscode 2002, dieselbe Debug-Signatur wie 2001 und die neun Assetnamen des geprüften Webpakets. Die Paketprüfung fand keine lokalen S3-Zugangsdaten. Die native Kopplung mit einer echten Kamera steht aus.

## Entwicklungsstand 0.2.1, Build 2001 vom 30. Dezember 2026

Der [Clientstand](https://github.com/ebeneezer/dementia/commit/6cd8bf62cca712d18eff4b92e19610de7f87674a) verbindet neue Profile automatisch. Den Betriebsstand, die Trennung von Test- und Vorschauzugängen und die Prüfung auf Inaktivität beschreibt der [Vergabedienst](../server/README.md). Pakete, SHA-256-Werte und Protokolle liegen auf Dev in `artifacts/Tranche-2-Build-2001/`. Die laufende Vorschau 1012 blieb unverändert.

- Chromium und WebKit haben mit zwei eigenen Oldfire-Laborbuckets und einer lokalen Instanz des Vergabedienstes die Ersteinrichtung ohne Eingabe, den Neustart nach verlorener Antwort, getrennte Bestände, die Vergabegrenze, lokales Schreiben, Kopplung per Code und den Widerruf geprüft. Die Testobjekte wurden entfernt. Der öffentliche Vergabepfad war nicht Teil dieses Tests.
- Der anschließende Test auf Dev lief mit Build 2001 über `https://dementia.mraus.de/.dementia/v1/storage` ohne Umleitung im Browser. Chromium erhielt automatisch einen Bestand. Ein abgemeldetes WebKit-Profil verband sich per Code. Beide Geräte empfingen die Änderung des jeweils anderen. Der Neustart in Chromium belegte keinen weiteren Platz. Nach Widerruf erhielt WebKit keine neuen Signaturen. Nach Entfernen der vier eigenen Testobjekte und des Testzeitstempels waren alle zehn Plätze frei. Zum Leeren des Caches wurde nur der Vergabedienst neu gestartet. Zoraxy lief ohne Unterbrechung und behielt alle vier S3-Ziele. Der Test erfolgte aus dem iDoc-Netz.
- Der Container auf dem Docker-Host lief ohne veröffentlichten Port. Die Dienstprüfung ergab 204 für erlaubte CORS-Ursprünge und 403 für einen fremden Ursprung sowie einen ungültigen Beleg. Das Gateway erlaubte die CORS-Vorabfragen von Web-Vorschau, Mac und Android und stellte den ETag bereit. Der erste Monatsprüflauf meldete zehn unbekannte Zeitwerte und keinen Löschkandidaten.
- Vier Diensttests, zwölf Rust-Tests, Rust/WASM-Austausch beider Dokumentversionen und sieben WebKit-Synchronisationstests bestanden. In einem Chromium-Gesamtlauf fehlte nach sofortigem Schließen die zweite Zeile „Buttersuppe“. Alle 16 direkten Wiederholungen und der abschließende Gesamtlauf mit 47 Tests bestanden. Die Ursache des einmaligen Fehlers ist offen.
- Der [Mac-Lauf](https://github.com/ebeneezer/dementia/actions/runs/52707247402) bestätigte ARM64, Ad-hoc-Signatur, App-Symbol, Schlüsselbund und zwei Starts mit unverändertem ersten Ordner. Der CI-Test verwendete ein lokales Profil. Die APK hat Versionscode 2001, dieselbe Debug-Signatur wie 1012 und alle sechs Vite-Dateien des Webpakets. Die Cloud-Verbindung wurde auf den nativen Geräten noch nicht geprüft.

## Entwicklungsstand 0.2.0, Build 2000 vom 30. Dezember 2026

Ausgangspunkt war der [lokale Stand 1012](Tranche-1-Pruefstand.md) einschließlich der auf Dev vorhandenen S3-Versuche. Die laufende Vorschau 1012 blieb unverändert. Die Dateien für Build 2000 liegen auf Dev unter `artifacts/Tranche-2-Build-2000/`. Einrichtung und Wiederherstellung beschreibt die [Anleitung](../README.de.md#abgleich-in-build-2000).

**Testdaten verwenden.** Die Gerätefreigabe in dieser Vorschau setzt einen eigenen, privaten S3-Bucket voraus. Für diese Prüfung wurden ausschließlich temporäre Dienste auf dem Entwicklungshost gestartet. Kein Zugriff auf produktive Buckets. Die [Prüfung der Gateways in Oldfire](../RADOS-GATEWAY.md#nachweise-und-grenzen) erfolgte separat.

## Was geprüft wurde

| Bereich | Ergebnis |
|---|---|
| D-06 | Hauptgerät eingerichtet, zwei Gerätecodes vergeben, einen entzogen, Verbleib des alten lokalen Stands und Empfang neuer Daten auf dem anderen Gerät geprüft. Mit dem Wiederherstellungscode neu verbunden. Nach Wechsel des Verwaltungscodes blieb das alte Hauptgerät vom weiteren Abgleich ausgeschlossen. |
| D-07 | Direkte Übernahme in die offene Notiz. Auswahl, Editorfokus und Leseposition blieben in den Testfällen erhalten. Rückgängig nahm die lokale Eingabe zurück und ließ die empfangene Änderung stehen. |
| D-08 | Nach Offline-Neustart und getrennter Bearbeitung enthielt die Einkaufsliste „Tee“ und das Häkchen bei „Brot“. Zwei konkurrierende Textersetzungen ließen sich als getrennte Notizen sichern. Endgültiges Löschen gegen Bearbeiten blieb nach Neustart als Konflikt sichtbar. Die Wahl der bearbeiteten Fassung stellte sie am anderen Gerät wieder her. |
| D-09 | Einkaufsliste in einem Profil begonnen, im zweiten ergänzt, im dritten abgehakt. Beide übrigen Profile zeigten die Änderung automatisch. Eine Abmeldung bei ausstehendem Versand wurde blockiert. Nach erfolgreicher Abmeldung und Neustart war der Browserbestand leer. Ein weiterer Tab bekam bei aktivem Abgleich keinen Zugriff. |

### Lauf gegen Ceph RGW

Ein Monitor, ein dateibasiertes BlueStore-OSD und ein RGW der PVE-Paketversion 20.2.5 liefen als Benutzer `idoc` auf Dev. Alle Endpunkte waren an Loopback gebunden. Die Objekte lagen im temporären Testbestand mit einer Kopie. Die [älteren Laborversuche mit drei Gateways und EC 4+2](../RADOS-GATEWAY.md#nachweise-und-grenzen) sind davon getrennt.

Der [vollständige App-Test](../tests/sync.spec.ts) verwendete für jeden Durchgang einen leeren Bucket, je drei getrennte Browserprofile, eigene Gerätecodes und einen gemeinsamen S3-Testzugang. Gemessen wurde die Zeit ab Beginn der Zeilenauswahl im zweiten Profil bis zur sichtbaren Textänderung in den Editoren beider Empfänger. Anschließend erfolgte der Offline-Abgleich mit einer getrennten Textänderung und einem Häkchen.

| Browser auf Dev | Messungen der abschließenden Läufe |
|---|---|
| Chromium | 455 ms, 459 ms, 473 ms |
| WebKit | 406 ms |

Die Ergebnisse gelten für einen kleinen Testbestand über HTTP auf Loopback. Messungen mit TLS, realen Netzlaufzeiten, mehreren Geräten und großen Beständen stehen aus. Der [Transporttest](../tests/rgw.mjs) hat zusätzlich bedingte Schreibzugriffe mit Konkurrenz, Wiederholung, falsche Schlüssel, Seitenwechsel, Offline-Neustart und einen simulierten HTTP-503-Ausfall gegen den lokalen RGW geprüft.

### Weitere Prüfungen

- 47 Chromium-Tests einschließlich der bisherigen 40 Bedienprüfungen und sieben Synchronisationstests. Dieselben sieben Synchronisationstests bestanden auch in WebKit. Für gezielte Ausfälle verwendeten sie einen eigenen lokalen HTTP-Testserver. Ein leerer Index löste keine lokale Löschung aus. Bei einer verlorenen Schreibantwort entstand keine Dublette.
- 12 reguläre Rust-Tests und der separate Test mit vollem Dateisystem bestanden. Der Rust-Kern und die WebAssembly-Fassung konnten beide Dokumentversionen gegenseitig öffnen. Zusätzliche Tests decken Unicode, verschobene Absätze, gleichzeitig eingefügte Zeilen, Tabellenzellen und die verschlüsselte native Ablage des Abgleichstands ab.
- Die Web-App aktualisierte sich im isolierten Chromium-Profil über den Service Worker von 1012 auf 2000. Der Übergang von IndexedDB 1 auf 2 ließ den verschlüsselten Ordner und die Testnotiz bytegenau unverändert. Beide ließen sich offline wieder öffnen.
- Das Android-ARM64-Debug-Paket hat Versionscode 2000, dieselbe App-Kennung und dieselbe Signatur wie Build 1012. Die Dateien der Weboberfläche im Android-Build stimmen mit denen des Web-Builds überein. Kein Android-Gerät war angeschlossen.
- Nach dem Cross-Check auf Linux baute der [Mac-Lauf mit Xcode 26.6](https://github.com/ebeneezer/dementia/actions/runs/52658813350) den [Programmstand e79c7bd](https://github.com/ebeneezer/dementia/commit/e79c7bd4a0fd4cdd7c5c7cf0d8b34cf6282c3fa8) für Apple Silicon. Alle zwölf Rust-Tests sowie die Prüfungen der Signatur und des App-Symbols bestanden. Beim ersten Start legte die App den Schlüssel im Schlüsselbund und die erste Ordnerdatei auf der Festplatte an. Beim zweiten Start öffnete sie den Bestand mit unveränderter Ordnerdatei. Der SHA-256-Wert von `Dementia-0.2.0-Mac.zip` auf Dev stimmt mit dem Wert des Runners überein. Die App ist ad hoc signiert und nicht notarisiert. Der Geräteabgleich in der nativen Mac-App steht noch aus.

## Grenzen des damaligen Builds 2000

1. Einen separaten Testzugang je Gerät mit den [vorgesehenen S3-Rechten](../RADOS-GATEWAY.md#s3-berechtigungen-für-build-2000) und CORS für die tatsächlichen App-Ursprünge prüfen. Zugänge und Codes werden derzeit manuell vergeben. Ein Gerätecode kann auf mehreren Geräten verwendet werden. Sein Widerruf erfasst alle Kopien dieses Codes. Die S3-Berechtigung muss separat gesperrt werden.
2. Die verschlüsselten Freigaben, den Schlüsselwechsel, den Schutz gegen das Zurückspielen alter Daten und die Browserabmeldung vor dem Einsatz mit vertraulichen Daten unabhängig prüfen. Der Server sieht Objektkennungen, Empfängerkennungen, Zeitpunkte und Größen. Ein verlorener Bucket erfordert einen eigenen Wiederaufbau. Lokale Bearbeitung bleibt möglich.
3. Den gesamten Einkaufstest auf Android, in der nativen macOS-App und im Web wiederholen. Auswahl, laufende Tastatureingabe, Rückgängig, Bildlauf und Übergänge mit der [Bedienreferenz](../APPLE-NOTIZEN-VERGLEICH.md) vergleichen. Bei Build 2000 standen D-06 bis D-09 noch in **Doing**.
