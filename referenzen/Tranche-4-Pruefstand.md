# Tranche 4 · Schutz von Notizen und Ordnern

## 1. Januar 2027 · Verschieben ab Build 5006

Einträge übernehmen beim Verschieben die Sperren des Zielpfads. Die Sperre des Quellordners bleibt für den übrigen Inhalt bestehen. Eine eigene Notiz- oder Ordnersperre zieht mit. Ein geschlossener Zielordner verlangt einmalig eine Freigabe und bleibt danach geschlossen. Für ein geschlossenes Quellobjekt bleibt der verschlüsselte Inhalt unverändert. Beim Verschieben eines Ordners über eine Sperrgrenze hinweg werden auch die umgebenden Schichten der Nachkommen in einer lokalen Transaktion aktualisiert.

**Vor dem Verschieben geschlossener Einträge alle gekoppelten Clients aktualisieren.** Das optionale Feld `sealedParent` hält die ursprüngliche Ordnerkennung bis zum nächsten Speichern des geöffneten Inhalts fest. Die Null-UUID bezeichnet die oberste Ebene eines Ordners. Ältere Clients kennen dieses Feld nicht.

## 1. Januar 2027 · Namen gesperrter Einträge ab Build 5003

**Alle gekoppelten Clients vor der Nutzung der Sperren aktualisieren.** Build 5002 und ältere Versionen erkennen das optionale Titelfeld im Sperrdatensatz nicht. Das Feld liegt innerhalb der Bestandsverschlüsselung. Nur der Eintrag mit eigener Sperre trägt es. Ein geschlossener Elternordner gibt keine Titel seiner Kinder preis.

Der [Oberflächentest](../tests/protection.spec.ts) prüft in Chromium und WebKit mehrere gesperrte Notizen, Umbenennen, Auswahl, Titelsuche, verborgenen Text und Neustart. Der [Kopplungstest](../tests/protection-paired.mjs) nutzt zwei Rust-Dateispeicher und simuliert die Systemfreigaben für Mac, Android und iPad.

Der [Updatetest](../tests/upgrade-titles.mjs) öffnet einen Bestand aus Build 5002 in Chromium mit lokalem Rust-Speicher. Zwei verschachtelte Ordner und eine Notiz ergaben drei einmalige Schreibvorgänge nach erfolgreicher Freigabe. Ein falsches Passwort und erneutes Öffnen nach einem Neustart ergaben jeweils null. Für diesen Test zeigt `DEMENTIA_PREVIOUS_DIST` auf das entpackte Webpaket 5002 und `DEMENTIA_TEST_DIST` auf die aktuelle Testversion.

## 1. Januar 2027 · Ordnerauswahl beim Sperren eines Unterordners

Der [Regressionstest](../tests/protection.spec.ts) reproduzierte in Build 4016 den Sprung von „Belege“ zu „Notizen“. Ab Build 4017 bleibt „Archiv“ beim ersten und erneuten Sperren von „Belege“ geöffnet. Die Auswahl bleibt auf derselben Ordner-ID. Beim erneuten Öffnen von „Belege“ ist eine darin separat gesperrte Notiz weiterhin gesperrt.

Der [Kopplungstest](../tests/protection-paired.mjs) prüft auch den Empfang der Ordnersperre bei geöffnetem Editor und das erneute Sperren in der schmalen Ordneransicht. Die Systemfreigaben sind simuliert.

## 1. Januar 2027 · Ordnerauswahl beim Sperren einer Notiz

Im [Regressionstest](../tests/protection.spec.ts) wechselte die Markierung von „Belege“ zurück zu „Notizen“, sobald die App eine Notiz in „Archiv → Belege“ sperrte. Beide Ordner hatten eine eigene Sperre. Jetzt bleibt „Belege“ beim ersten und erneuten Sperren der Notiz ausgewählt. **Jetzt sperren** in den Listenoptionen schließt weiterhin alle Sperren.

Der [Kopplungstest](../tests/protection-paired.mjs) prüft die Auswahl auf beiden Seiten mit zwei lokalen Rust-Dateispeichern, einem S3-Testdienst und simulierten Systemfreigaben. Der Empfang der Sperre schließt den Editor der betroffenen Notiz. Zum erneuten Öffnen genügt eine Freigabe.

## 1. Januar 2027 · Touch ID in der Mac-App

Der [AppKit-Test](../tests/mac-touchid-prompt.m) auf macOS 26 maß für das Touch-ID-Symbol 128 × 128 Punkte in der bisher vorgegebenen Größe. Die App verwendet jetzt die [Standardgröße von Apple](https://developer.apple.com/documentation/localauthenticationembeddedui/laauthenticationview/init%28context%3Acontrolsize%3A%29). Sie betrug im selben Fenster 64 × 64 Punkte. Der Test vergleicht die Darstellung nach einer Größenänderung mit dem nativen Steuerelement. Zentrierung, Außenklick, Escape und eine verspätete Antwort nach Abbruch wurden geprüft.

### Offene Abnahme für T4

- **D-14** · Auf zwei gekoppelten Geräten eine separat gesperrte Notiz mit Bild in einem gesperrten Ordner prüfen. Nach Abgleich und Offline-Neustart müssen Suche, letzte Auswahl, Vorschauen und Papierkorb den Inhalt verbergen. Nach Freigabe des Ordners bleibt die Notiz gesperrt. App-Wechsel, Gerätesperre und Zeitablauf mit geöffneter Bildvorschau prüfen.
- **D-15** · Die Listenoption zeigt die Systemfreigabe auch auf Geräten ohne nutzbare Anmeldung als aktiv an. Verfügbarkeit und gespeicherte Auswahl getrennt behandeln. Touch ID in der Mac-App und im Browser, Windows Hello und Android-Biometrie auf den Zielgeräten prüfen. Nach einem Abbruch bleibt die Sperre bestehen. Nur bei ausgeschalteter Systemfreigabe darf die manuelle Eingabe erscheinen.
- Die unabhängige Sicherheitsprüfung steht aus.

## 1. Januar 2027 · Touch ID im Mac-Browser ab Web-Build 4014

Unter macOS startet der Browser beim Sperren und beim Öffnen einer gekoppelten Sperre direkt die Passkey-Abfrage. Eine frühere ausdrückliche Auswahl gilt weiter. Der Browser entscheidet über Dialog und Benutzerprüfung. Beim ersten Zugriff benötigt eine gekoppelte Sperre die Verbindung zum Bestand. Danach reicht der lokal gebundene Passkey auch offline.

Die App fordert einen Plattformauthentifikator mit Benutzerprüfung an. Sie prüft das Ergebnis der [WebAuthn-PRF-Erweiterung](https://developer.mozilla.org/en-US/docs/Web/API/Web_Authentication_API/WebAuthn_extensions) auch dann, wenn der Browser vorab keine Fähigkeiten meldet. Ohne dieses Ergebnis entsteht keine neue Sperre. Chromium mit virtuellem Plattformauthentifikator prüft die Kopplung, den Offline-Neustart und den Wechsel zur manuellen Eingabe. In WebKit und Chromium wird ein fehlendes PRF-Ergebnis simuliert. Die physische Sensorprüfung in Safari bleibt offen.

## 1. Januar 2027 · Systemfreigabe ohne Passwortdialog ab Build 4013

- Der Schalter in den Listenoptionen wählt die Eingabe für alle Notizen und Ordner auf diesem Gerät. Ist er eingeschaltet, öffnet die App auch bei einem Abbruch, einer fehlgeschlagenen Prüfung oder einem fehlenden Geräteschlüssel kein Passwortfeld. Ohne Geräteschlüssel bei einer älteren Sperre die Systemfreigabe zur manuellen Eingabe ausschalten. Das bisherige Passwort und vorhandene Sperrcodes bleiben erhalten.
- Auf dem Mac verwendet die App ab macOS 12 die eingebettete [LAAuthenticationView](https://developer.apple.com/documentation/localauthenticationembeddedui/laauthenticationview) mit dem Authentifizierungskontext für den späteren Schlüsselzugriff. Außenklick oder Escape bricht ab. Auf macOS 11 bleibt der Systemdialog.
- [AppKit-Test](../tests/mac-touchid-prompt.m) für Layout, Außenklick, Escape und verspätete Antwort. Der [Client-Test](../tests/protection-native.mjs) simuliert Touch ID, Windows Hello und Android-Biometrie an der nativen Schnittstelle. Der [Gerätetest mit zwei Profilen](../tests/protection-paired.mjs) prüft den Abbruch beim ersten Öffnen auf einem gekoppelten Client. Die Prüfung mit einem echten Touch-ID-Sensor bleibt offen.

## 1. Januar 2027 · Geräteübergreifende Systemfreigabe ab Build 4011

Vor der ersten Änderung einer Sperre alle gekoppelten Geräte aktualisieren. Ältere Clients können die erweiterten Sperrdaten nicht lesen.

- Die Systemfreigabe hat Vorrang. Beim Sperren entfällt die Bestätigung des Codes. Am Ursprungsgerät lässt er sich nach erneuter Systemfreigabe über **Sperrcode anzeigen** sichern. Ohne eingerichtete Systemfreigabe bleibt die manuelle Eingabe möglich.
- Bei einem verbundenen Bestand gilt jedes voll gekoppelte Gerät als berechtigt. Auch für eine neue Passwortsperre kann ein solches Gerät die eigene Systemfreigabe verwenden. Bei einer alten Sperre oder einer offline angelegten Sperre zunächst auf einem Gerät mit passendem Schlüssel online öffnen und die Systemfreigabe bestätigen. Ein vergessenes Passwort ohne vorhandenen Schlüssel ist nicht wiederherstellbar.
- Ein langer Druck oder Rechtsklick auf eine geschlossene Notiz bietet Verschieben und Papierkorb an. Die Systemfreigabe erlaubt Löschen und Wiederherstellen ohne Öffnen des Inhalts. Endgültiges Löschen braucht zusätzlich eine Bestätigung.

### Vertrauensgrenze und Prüfung

Der vollständige Bestandszugang berechtigt zur Schlüsselübernahme. Der Client verlangt vor der Übernahme die lokale Systemfreigabe. Wer die kryptografischen Bestandsschlüssel außerhalb des Clients besitzt, kann ebenfalls auf die übertragenen Sperrschlüssel zugreifen. Nur eigene Geräte koppeln. Eine einzelne Notizfreigabe gibt keinen Bestandszugang. Beim Widerruf bleiben bereits übernommene Offline-Kopien erhalten.

Die [Schlüsselübergabe](../src/lockKeys.ts) bindet den einzelnen Sperrschlüssel an Bestand, Wurzel und Salt. Das zweite Gerät braucht bei der ersten Übernahme eine aktive Verbindung. Es sichert den Schlüssel für spätere Offline-Starts unter seinem eigenen Geräteschlüssel. Die [Formatprüfung](../tests/protection-envelope.mjs) prüft auch getrennte Schlüsselbereiche, Schlüsselwechsel und fehlerhafte Hüllen.

Der [Kopplungstest](../tests/protection-paired.mjs) verwendet zwei echte Rust-Dateispeicher, einen lokalen S3-Testdienst und simulierte Systemdialoge. Der [Gerätetest](../tests/protection-native.mjs) prüft außerdem verlorene Schlüssel, Abbruch, Papierkorb, Wiederherstellen und endgültiges Löschen. Die Sensorprüfung an echter Hardware bleibt offen.

Vergleich 4010 und 4011 mit Chromium auf Linux, simuliertem Touch ID, Rust-Dateispeicher und lokalem S3-Testdienst. Eine Notiz mit zwölf Zeichen, je fünf Öffnungen. Vom Klick bis zum Editor betrug der Median 362 bzw. 361 ms ohne Sensorwartezeit. Beide Fassungen brauchten je Öffnung eine Systemabfrage. Das Sperren kostete jeweils eine LIST- und eine PUT-Anfrage mit 912 bzw. 1.005 Byte Nutzlast. In 6,1 Sekunden Leerlauf gab es jeweils zwei LIST-Anfragen. Bei fünf Öffnungen kam jeweils eine LIST-Anfrage hinzu. Es gab in beiden Phasen keine GET- oder PUT-Anfragen. Der lokale Test nutzte keinen Signaturdienst.

## 1. Januar 2027 · App-weite Freigabe in Build 4009

Die Option unter **Notizen → … (Listenoptionen)** gilt auf dem jeweiligen Gerät für alle Notizen und Ordner. Der Sperrdialog enthält keine Einstellung mehr. Die installierten Apps bevorzugen die Systemfreigabe. Der Webclient übernimmt vorhandene Passkeys. In einem neuen Browserprofil bleibt die Verwendung von Passkeys eine bewusste Auswahl.

Die Einstellung wird direkt beim Klick lokal gespeichert. Beim Ausschalten bleiben die Zuordnungen für die spätere Verwendung erhalten. **Sperre entfernen …** löscht weiterhin die zugehörige lokale Freigabe und lässt den gemeinsamen Geräteschlüssel anderer Sperren bestehen. Ein bereits geöffneter Inhalt bleibt geöffnet, bis er wieder gesperrt wird.

- Der [Test der nativen Schnittstelle](../tests/protection-native.mjs) prüft in simulierten Android-, Windows- und Mac-Profilen das Ausschalten, den Neustart und das Wiedereinschalten. Bei ausgeschalteter Freigabe erfolgen beim Öffnen einer Notiz, beim Aufruf von „Sperre entfernen …“ und beim Aufruf von „Ordner sperren“ keine Anfragen an den Systemdienst.
- Der [Browsertest](../tests/protection.spec.ts) prüft die Migration eines bisherigen Passkey-Profils, Abbruch, Passwortdialog und sofortiges Neuladen. Zusätzlich wurden Notizen und Ordner in Chromium mit einem virtuellen WebAuthn-Authentifikator samt PRF nach einem Offline-Neustart geöffnet.
- Am echten Gerät mit eingerichtetem Sensor die Option einmal ein- und ausschalten und den Ablauf mit einer gesperrten Notiz und einem gesperrten Ordner prüfen. Beim Wechsel der Einstellung dürfen weder Sperren noch gespeicherte Freigaben verloren gehen.

## 1. Januar 2027 · Touch ID und Dialoge in Build 4007

Die Meldung „Die Systemfreigabe konnte nicht geändert werden“ stammt aus dem Schritt nach der Passwortprüfung. Der bisherige Mac-Client gab den Fehlercode des Schlüsselbunds nicht weiter. Fehlende Zugriffsrechte der Ad-hoc-Version sind eine mögliche Ursache. Der genaue Fehler auf dem gemeldeten Gerät ist unbekannt.

- Neue Freigaben verwenden einen gerätegebundenen Schlüssel der Secure Enclave. Die App speichert die verschlüsselte Freigabe und die zur Wiederverwendung des Geräteschlüssels benötigten Daten lokal. Sie liest die Freigabe zur Kontrolle mit Touch ID zurück. Bei einem Fehler entfernt sie den gerade angelegten Eintrag. Ein korrektes Passwort öffnet die Notiz auch dann.
- Ein Klick oder Tipp außerhalb eines Dialogs wirkt wie Escape. Wer innerhalb des Dialogs beginnt und nach außen zieht, schließt ihn nicht. Während eines Speichervorgangs bleibt der bisherige Schutz vor Abbruch bestehen. In der bildschirmfüllenden Kamera und Dateivorschau bleibt die Textaktion zum Verlassen erhalten.
- Auf Apple Silicon gelangen beide App-Starts mit unverändertem Datenbestand. Der [Swift-Test](../tests/mac-touchid.swift) prüft das Speicherformat mit einem Testschlüssel. Der [Client-Test](../tests/protection-native.mjs) simuliert die Systemabfrage und prüft auch den Abbruch beim ersten Zurücklesen. Im Android-15-Emulator gelangen Update von 4006, zwei Starts und Sperren sowie Öffnen über den nativen Dialog ohne Passwortfeld im WebView.

Für die Geräteprüfung „Touch ID auf diesem Gerät“ in den Listenoptionen einschalten, eine bereits gesperrte Testnotiz mit dem bisherigen Passwort oder Code öffnen und die erste Abfrage bestätigen. Nach „Jetzt sperren“ und nach einem Neustart muss Touch ID unmittelbar erscheinen. Beim Abbruch muss das Passwort weiter funktionieren. Mit einem gesperrten Ordner wiederholen.

## Historischer Prüfstand

31. Dezember 2026 · [Vorschau **4000 (0.4.0)**](https://github.com/ebeneezer/dementia/releases/tag/build-4000) · D-14 und D-15 in **Doing**

Die [Web-App](https://dev.ts.mraus.de:4174/) und die vier [GitHub-Downloads](https://github.com/ebeneezer/dementia/releases/tag/build-4000) sind veröffentlicht. Alle vier Pakete stimmten byteweise mit den geprüften Dateien und den [SHA-256-Prüfsummen](https://github.com/ebeneezer/dementia/releases/download/build-4000/SHA256SUMS) überein. Auf Dev wurden die Startseite, alle 23 Webdateien und beide App-Downloads über HTTPS geprüft. Die Protokolle liegen lokal in `artifacts/Tranche-4-Build-4000/`.

Beim Web-Update von 3010 auf 4000 blieb die Testnotiz auf Dev nach dem Offline-Neustart erhalten. Sie ließ sich anschließend offline sperren, war nach einem erneuten Start verborgen und ließ sich wieder öffnen. Auch nach dem Entfernen der Sperre und einem weiteren Neustart war der Text vollständig.

**Ausschließlich mit einem getrennten Testbestand prüfen.** Vor der ersten Sperre alle beteiligten Clients aktualisieren. Build 4000 liest die bisherigen Einträge. Build 3010 kann Einträge der Version 4 weder öffnen noch zuverlässig abgleichen. Auch bei einer Rückkehr zur alten App gilt diese Grenze.

## Bedienung und Schutzumfang

- **Notiz sperren** bzw. **Ordner sperren** vergibt je Sperre ein Passwort ab zwölf Zeichen. Weder der Gerätecode noch die Wiederherstellung des Bestands ersetzt das Passwort. Es lässt sich nicht zurücksetzen.
- Die Ordnersperre umfasst Unterordner, Notizen und Anhänge. Eine zusätzliche Notizsperre bleibt nach dem Öffnen des Ordners bestehen. Gesperrte Einträge erscheinen ohne Namen, Text und Dateivorschau. Die Suche und die Rückkehr zum letzten Editor zeigen keinen geschützten Inhalt.
- **Jetzt sperren** schließt alle auf diesem Gerät geöffneten Sperren. Die App schließt sie außerdem nach fünf Minuten ohne Eingabe sowie bei `pagehide` oder einer vom System als verborgen gemeldeten Seite. Ob eine native WebView beim App-Wechsel rechtzeitig reagiert, gehört zur Geräteprüfung.
- Das Öffnen gilt lokal. **Sperre entfernen …** erfordert das Passwort und wird abgeglichen. Der Abgleich überträgt den Ordner und seine Kinder einzeln. Auf einem getrennten Gerät wirken Änderungen erst bei Empfang.
- Vor dem Sperren bestehende Freigaben beenden und fehlende Originale herunterladen. Geschützte Inhalte sind von der Zusammenarbeit ausgeschlossen. Vor einem Wechsel über die Ordnergrenze die betroffene Sperre entfernen. Einzelne Markdown- und PDF-Exporte aus einer geöffneten Notiz sind ungeschützt. Die verschlüsselte Bestandssicherung erhält die Sperren.

## Automatische Prüfungen

| Prüfgebiet | Ergebnis |
|---|---|
| Web | Produktionsbuild einschließlich TypeScript und WASM erfolgreich. Chromium 112 von 112 Tests im Gesamtlauf und ein ergänzender Test zur automatischen Sperre im Papierkorb bestanden. |
| WebKit | 61 Tests mit dem entpackten Web-ZIP bestanden, darunter neun Sperrtests. Fünf Aufnahmetests und die Passkey-Simulation liefen nur in Chromium. Zusätzlich bestanden drei Tests zum Schließen des Tabs. |
| Zeitablauf | Mit simulierter Uhr in beiden Browsern geprüft. Ein Klick nach vier Minuten verlängert die Sitzung. Nach weiteren fünf Minuten ohne Eingabe verschwindet auch die Vorschau im Papierkorb. Beim Wiederherstellen bleibt die Sperre erhalten. |
| Zwei Browserprofile mit lokalem S3-Testdienst | Empfang schließt den offenen Editor. Keine Schlüsselübernahme. Offline entstandene Notiz, Konflikt nach Neustart und zwei gleichzeitig vergebene Passwörter geprüft. |
| Anhänge und Sicherung | Verschachtelte Sperren, Dateivorschau, Rücksicherung im getrennten Profil und bytegleicher Bildinhalt nach Entsperren geprüft. |
| Rust | 21 Tests bestanden. Zusätzlich Schreibfehler bei vollem Datenträger auf isoliertem tmpfs geprüft. Rust und WASM lesen die Dokumentversionen 1 bis 3 gegenseitig. Version 4 über den nativen Testspeicher geprüft. |
| Freigaben und Dienste | 31 Diensttests und Freigabeabläufe mit drei Profilen bestanden. |
| [Android](https://github.com/ebeneezer/dementia/actions/runs/52986246441) | Die ARM64-APK hat die gleiche Signatur wie 3010. Im Android-15-Emulator blieb die lokale Testnotiz beim Update und bei zwei Kaltstarts erhalten. Galerie, Kameraneustart und OCR mit vier Sprachen einschließlich Offline-Neustart bestanden. Der Robolectric-Test prüfte die Konstruktion der Activity. |
| [macOS](https://github.com/ebeneezer/dementia/actions/runs/52986152563) | Auf Apple Silicon gebaut und ad hoc signiert. Beim ersten Start entstand der Schlüsselbundeintrag, beim zweiten Start blieb die verschlüsselte Ordnerdatei unverändert. 24 WebKit-Tests bestanden, drei übersprungen. Die App ist nicht notarisiert. |
| [Windows](https://github.com/ebeneezer/dementia/actions/runs/52986192379) | x64-Installer mit WebView2 geprüft. Installation und Update über eine Testversion, Schlüsselverlust, Bedienung, Dateidialoge, Dateiablage am Cursor und Offline-OCR bestanden. Der unsignierte Installer entspricht der geprüften Windows-Vorschau. |
| Systemfreigabe | Windows Hello und Touch ID an der IPC-Grenze simuliert. Echter Rust-Dateispeicher, Abbruch, Passwort, Neustart und erneutes Sperren geprüft. Die Abnahme mit echten Systemdialogen bleibt offen. |

Die [Browserprüfungen](../tests/protection.spec.ts) und [nativen Simulationen](../tests/protection-native.mjs) lassen sich in einem getrennten Build-Verzeichnis wiederholen.

```sh
npm run build
npx playwright test tests/protection.spec.ts tests/notes.spec.ts -g 'D-14|D-15|R-03|letzten Taste'
cargo test --locked -p dementia-core
cargo build --locked -p dementia-core --example device
node tests/protection-native.mjs
```

### Letzte Zeile im Browser

Für R-03 schreibt der [Webspeicher](../src/browser.ts) die bereits geräteverschlüsselte Notiz bis zum Abschluss der IndexedDB-Transaktion zusätzlich in den lokalen Browserspeicher. Beim Neustart übernimmt er sie nur bei passendem Vorgänger und vorhandenem Zielordner. Der sofortige Tab-Schluss, ein erzwungener Transaktionsabbruch ohne Rückmeldung und der reguläre Abschluss bestanden in Chromium je zwölfmal und in WebKit je einmal. Bei blockiertem oder vollem Zusatzspeicher bleibt nur die IndexedDB-Transaktion. Ein kompletter Rechnerausfall war kein Teil der Prüfung.

## Schlüssel und Grenzen

Die [zusätzliche Verschlüsselung](../ARCHITEKTUR.md#notiz--und-ordnersperren-ab-tranche-4) nutzt für jede Sperre einen eigenen Salt. Die Zahl der PBKDF2-HMAC-SHA256-Durchläufe orientiert sich an [OWASP](https://cheatsheetseries.owasp.org/cheatsheets/Password_Storage_Cheat_Sheet.html). Beim Öffnen mit Passwort kann der Benutzer die Systemfreigabe je Sperre auf diesem Gerät ein- oder ausschalten.

| System | Verfahren und offene Prüfung |
|---|---|
| Web | [WebAuthn mit PRF](https://developer.mozilla.org/en-US/docs/Web/API/Web_Authentication_API/WebAuthn_extensions), Plattformauthentifikator und erforderliche Benutzerprüfung. Ohne gemeldete Unterstützung bleibt die Passworteingabe. |
| Android ab 11 | [BiometricPrompt](https://developer.android.com/identity/sign-in/biometric-auth) mit starker Biometrie und Android Keystore. Authentifizierung pro Verwendung auf einem Gerät mit eingerichteter Biometrie prüfen. |
| macOS | Ab 4007 legt die App neue Touch-ID-Freigaben über die [Secure Enclave](https://developer.apple.com/documentation/cryptokit/secureenclave/p256/keyagreement/privatekey) mit [biometryCurrentSet](https://developer.apple.com/documentation/security/secaccesscontrolcreateflags/biometrycurrentset) an. Frühere Schlüsselbundeinträge bleiben lesbar, soweit macOS den Zugriff erlaubt. Die Prüfung mit einem echten Sensor steht aus. |
| Windows | [Windows Hello am App-Fenster](https://learn.microsoft.com/en-us/windows/win32/api/userconsentverifierinterop/nf-userconsentverifierinterop-iuserconsentverifierinterop-requestverificationforwindowasync). Die App prüft die Zustimmung vor der Freigabe. Der lokale Schlüssel liegt als generischer Eintrag in der Windows-Anmeldeinformationsverwaltung. Andere Prozesse desselben Benutzers können darauf zugreifen. Wer diese Grenze ausschließen will, lässt Windows Hello für die Sperre deaktiviert. |

Ältere Kopien, Backups, bereits übergebene Dateien und bisherige Offline-Stände bleiben erhalten. Trifft eine Sperre auf ungesendete Änderungen, bleibt die alte Fassung im geräteverschlüsselten Konfliktprotokoll bis zur Entscheidung erhalten. Der Dialog zeigt sie erst nach Freigabe. Für geschützte Konflikte ist eine der beiden Fassungen zu wählen. Eine unabhängige Sicherheitsprüfung steht aus.

## Abnahme auf den Geräten

1. Eine Notiz mit eindeutigem Suchwort und Bild in einem Unterordner anlegen. Notiz und darüberliegenden Ordner mit verschiedenen Passwörtern sperren. Auf dem zweiten Gerät den Empfang bei offenem Editor beobachten.
2. Beide Geräte offline neu starten. Suche, Vorschau, Papierkorb und letzte Auswahl prüfen. Erst den Ordner öffnen, dann die Notiz. Bild und Text bearbeiten, erneut sperren und abgleichen.
3. Systemfreigabe auf einem Gerät einschalten, abbrechen, mit Passwort öffnen und erneut sperren. Systemfreigabe nach Neustart verwenden und wieder ausschalten. Am zweiten Gerät und ohne eingerichtete Systemanmeldung bleibt das Passwort erforderlich.
4. App wechseln, zum Sperrbildschirm gehen und zurückkehren. Vorschau im App-Umschalter, erneute Freigabe, Ablauf nach fünf Minuten und **Jetzt sperren** mit geöffneter Bildvorschau prüfen.
5. Auf einem Android-Telefon eine bestehende Installation aktualisieren und die Testnotiz nach zwei Neustarts prüfen. Unter Windows und macOS den Schlüsselzugriff mit aktivierter und deaktivierter Systemfreigabe prüfen.
