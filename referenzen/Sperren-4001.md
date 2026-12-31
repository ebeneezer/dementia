# Sperren in Build 4001

[Build 4001](https://github.com/ebeneezer/dementia/releases/tag/build-4001) · 0.4.1 · 31. Dezember 2026

## Bedienung

1. Wählen Sie **Notiz sperren** oder **Ordner sperren**. In der installierten App startet bei geeigneter, eingerichteter Systemfreigabe sofort der Systemdialog. Die App öffnet davor weder Passwortfeld noch Bildschirmtastatur.
2. Beim ersten Einrichten erzeugt Dementia einen zufälligen Sperrcode. Bewahren Sie ihn außerhalb des Geräts auf. Bestätigen Sie mit dem Häkchen. Für weitere biometrische Sperren auf diesem Gerät genügt die Systemfreigabe. Mit **Eigenes Passwort verwenden** oder nach Abbruch des Systemdialogs lässt sich stattdessen eine unabhängige Sperre mit eigenem Passwort einrichten.
3. Tippen Sie zum Öffnen auf den gesperrten Eintrag. Ist die Freigabe auf diesem Gerät hinterlegt, startet sie direkt. Nach Abbruch können Sie Passwort oder Code eingeben. Auf einem neuen Gerät ist die Systemfreigabe bei der ersten Eingabe vorausgewählt, sofern sie verfügbar ist. Sie lässt sich an dieser Stelle ausschalten.
4. **Sperrcode anzeigen** steht bei geöffneten Einträgen mit geräteeigenem Code im Kontextmenü und erfordert eine neue Systemfreigabe. **Jetzt sperren** schließt alle offenen Sperren. **Sperre entfernen …** erfordert die Systemfreigabe oder das Passwort bzw. den Code.

**Ein Sperrcode gilt für die damit auf diesem Gerät eingerichteten Sperren.** Wer ihn kennt und Zugriff auf den Bestand hat, kann diese Sperren öffnen. Eine separat gesperrte Notiz bleibt beim Öffnen ihres Ordners geschlossen. Für ein unabhängiges Geheimnis verwenden Sie ein eigenes Passwort. Der Wiederherstellungscode des Cloud-Bestands ist davon getrennt. Es gibt keine Rücksetzung.

Im Browser bleiben neue Sperren passwortbasiert. Bereits eingerichtete Passkeys starten direkt. Die [Plattformgrenzen von 4000](Tranche-4-Pruefstand.md#schlüssel-und-grenzen) gelten weiterhin, insbesondere für den lokalen Anmeldeinformationsspeicher unter Windows.

## Fehlerursachen und Änderung

Build 4000 kennzeichnete die Felder mit `new-password` und `current-password`. Ein [Passwortmanager](https://developer.mozilla.org/en-US/docs/Web/HTML/Reference/Attributes/autocomplete) konnte so die interne WebView-Herkunft `tauri.localhost` wie eine Website-Anmeldung behandeln. Build 4001 schließt die Android-WebView samt Unterelementen vom [Android-Autofill-Dienst](https://developer.android.com/identity/autofill/autofill-optimize) aus. Das betrifft auch andere Eingabefelder der App. Die Sperre verwendet kein Anmeldeformular mehr. Android-Tastaturen und Browser-Erweiterungen anderer Anbieter können eigene Vorschläge anzeigen.

Zudem verwarf Build 4000 beim Abbruch der optionalen Systemeinrichtung den bereits geprüften Schlüssel. Build 4001 behandelt das Ergebnis der Einrichtung getrennt von der Passwortprüfung. Alte Einträge bleiben unverändert. Auch die neuen Sperren verwenden Version 4 mit einem eigenen Salt je Sperre. Nur die Zuordnung zum nativen Schlüsselplatz liegt im lokalen WebView-Speicher. Der zufällige Sperrcode mit 128 Bit wird aus einem nativ geschützten Geheimnis erzeugt.

## Nachweise

- [Versionswechsel](../tests/upgrade-lock.mjs) mit der veröffentlichten Oberfläche von 4000 und demselben Rust-Testspeicher. Abgebrochene Einrichtung nach richtigem Passwort reproduziert. In 4001 öffnet dasselbe Passwort den Eintrag. Eine bereits eingerichtete Freigabe startet ohne Zwischenschritt.
- [Native Tests](../tests/protection-native.mjs) mit simulierten Android-, Windows-Hello- und Touch-ID-Dialogen. Passwort mit Unicode, Abbruch, keine Passworteingabe während des Systemdialogs, Ersteinrichtung, erneutes Sperren, Anzeigen des Codes und Wiederherstellung nach Verlust der lokalen Zuordnung bestanden.
- 113 Chromium-Tests bestanden. Neun Sperrtests in WebKit bestanden. Die Passkey-Simulation lief nur in Chromium. Das Web-Update von 4000 auf 4001 erhielt die Testnotiz beim Offline-Neustart.
- Android-ARM64-APK gebaut. Version, Signaturgleichheit zu 4000 und eingebettete Webdateien geprüft. Zwei Robolectric-Tests bestanden, darunter der Ausschluss der WebView vom Autofill-Dienst.
- [Android 15 im Emulator](https://github.com/ebeneezer/dementia/actions/runs/53043223037) hat das veröffentlichte APK offline über Build 4000 installiert. Die Testnotiz blieb nach zwei Kaltstarts erhalten. Galerie, Kameraneustart und Texterkennung bestanden. Das ohne Anmeldung von GitHub geladene Paket stimmte byteweise mit dem getesteten APK überein.
- [Windows x64](https://github.com/ebeneezer/dementia/actions/runs/53043142441) hat Installation, Update, Wiederherstellung und Medienprüfung bestanden.
- [macOS](https://github.com/ebeneezer/dementia/actions/runs/53043117323) hat beide Starts mit demselben Bestand bestanden. 24 WebKit-Tests bestanden, drei übersprungen.
- Alle vier Pakete am festen GitHub-Download stimmten byteweise mit den geprüften Dateien überein. Auf Dev blieb die Testnotiz von 4000 beim Update auf 4001 erhalten. Offline ließen sich die Notiz sperren, nach einem Neustart öffnen und die Sperre wieder entfernen. Die Protokolle liegen in `artifacts/Tranche-4-Build-4001/`.
- Auf einem Telefon mit Google-Passwortmanager und eingerichteter Biometrie bleiben der sichtbare Systemdialog, der Tastaturwechsel und das Verhalten bei Abbruch praktisch zu prüfen.
