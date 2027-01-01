# iPhone und iPad · 0.4.16

Die iOS-App nutzt den Editor, das Datenformat, die Zugriffsprüfung und den Rust-Speicher von Build 4016. Für App-Sperren verwendet sie den iOS-Schlüsselbund mit Face ID oder Touch ID. Der lokale Hauptschlüssel bleibt davon getrennt. Die Mindestversion ist iOS bzw. iPadOS 18.

## Reproduzierbare Prüfungen

- [Gerätepaket und Simulator](../.github/workflows/ios.yml) auf Apple Silicon mit Xcode 26. Der Gerätelauf baut die ARM64-IPA. Der [Starttest](../scripts/test-ios.sh) auf einem eigenen simulierten iPhone 16 Pro verwendet einen leeren, lokalen Bestand. Er schreibt eine Notiz über den Editor, beendet die App und liest sie nach dem Neustart wieder ein. Beide verschlüsselten Dateien müssen unverändert sein. Das Testprogramm ist nur im Simulator enthalten.
- [WebKit und Rust](../scripts/check-ios.sh) auf Linux x86-64 mit simulierten iOS-Systemdialogen. Die iPhone-Ansicht und die iPad-Ansicht mit Mac-Browserkennung verwenden die deutsche App-Sprache bei englischer Browsersprache. Der letzte Menüpunkt zum Anhängen war auf dem iPad durch die Kopfzeile verdeckt. Der [Regressionstest](../tests/ios.mjs) prüft seine Erreichbarkeit vor dem Antippen.
- [Sperren](../tests/protection-native.mjs) mit simulierter Gerätefreigabe. Geprüft sind Abbruch bei der Einrichtung, erneutes Sperren, Passwort, verlorener Geräteschlüssel und Wiederherstellung per Sperrcode. Der [Abgleichstest](../tests/protection-paired.mjs) verwendet zwei echte Rust-Dateispeicher, simulierte Mac- und iPad-Dialoge und einen lokalen S3-Testdienst. Nach dem Sperren einer Notiz bleiben beide übergeordneten Ordner offen. Die Notiz lässt sich auch nach einem Offline-Neustart wieder öffnen.
- [Veröffentlichung](../scripts/publish_downloads.py) nach erfolgreichem Geräte- und Simulatorlauf desselben Commits. Die Prüfung kontrolliert die Bundle-ID, beide Versionsfelder, Gerätefamilien, den Mach-O-Plattformwert und den SHA-256-Wert. Ein Simulatorpaket oder ein Paket mit persönlichem Provisioning-Profil ist ausgeschlossen.

## Ressourcen

Je ein leerer, rein lokaler Testbestand in beiden WebKit-Ansichten. Beim Start eine Abfrage des Biometrietyps je Ansicht, kein Entsperrversuch. In den anschließenden drei Sekunden Leerlauf je Ansicht kein weiterer nativer Aufruf. Kein Cloud-Bestand in diesem Test.

Ein Anhang mit 826.209 Byte wurde nach erneutem Öffnen in drei Teilen an die simulierte Dateiausgabe übergeben. Nach Abbruch im zweiten Teil gelang die Wiederholung. Speichern und Teilen lieferten bytegleiche Originale. Die App wartet für jeden Teil von maximal 393.216 Byte auf die Schreibbestätigung. Auf dem Gerät liegt während der Systemauswahl eine temporäre Kopie im privaten App-Speicher.

## Offene Geräteabnahme

Die Vorschau benötigt eine eigene Signierung. Offen sind Installation und Update auf physischen Geräten, Face ID und Touch ID einschließlich geänderter Registrierung, Kamera und Mikrofon, QR-Kopplung, Dateianbieter und Teilen, Bildschirmtastatur, VoiceOver und Speicherverbrauch bei großen Videos.
