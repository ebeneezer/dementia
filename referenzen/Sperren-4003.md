# Notiz- und Ordnersperren ab Build 4003

[Downloadseite](https://ebeneezer.github.io/dementia/) · 0.4.3 · 31. Dezember 2026

Ein Tipp auf eine gesperrte Notiz oder einen gesperrten Ordner startet die Freigabe. Der zusätzliche Schalter „Entsperren“ auf der gesperrten Seite entfällt. Auf einem schmalen Bildschirm bleibt nach dem Abbruch die Liste zugänglich. Beim erneuten Sperren kehrt die App zur Liste zurück. Das Schlosssymbol öffnet sich erst nach erfolgreicher Freigabe. Bei reduzierter Bewegung wechselt es ohne Animation.

Die [Einrichtung, Sperrcodes und vorhandenen Passwörter](Sperren-4001.md) bleiben erhalten. Für einen Eintrag ohne hinterlegte Gerätefreigabe wird zunächst das Passwort oder der Sperrcode benötigt. Das gilt auch für ein neu gekoppeltes Gerät.

## Android

Ein Gerät zeigte trotz ausgeschaltetem Android-Autofill in der WebView den Google-Passwortmanager für die interne Webadresse an. Seit 4002 nutzt die Sperre ein natives Eingabefenster über die Android-Schnittstelle der App. Die WebView enthält dafür kein Passwortfeld. Die Änderung betrifft die Sperren von Notizen und Ordnern. Sie entfernt keine gespeicherten Passwörter. Die App speichert die Eingabe nicht im Fensterzustand. Beim Bestätigen geht die Eingabe über die lokale Schnittstelle zur bisherigen Schlüsselableitung.

- Der [Android-Test von 4002](https://github.com/ebeneezer/dementia/actions/runs/53045625626) installierte das Update über 4001. Der [Lauf für 4003](https://github.com/ebeneezer/dementia/actions/runs/53046434014) aktualisierte 4002, prüfte die erhaltene Testnotiz nach zwei Kaltstarts und öffnete die Sperre direkt aus der Liste.
- [Der Test der installierten App](../tests/android-lock.mjs) untersucht auf Android 15 die nativen Passwortfelder, die Zuordnung zur App und die WebView während des gesamten Vorgangs. Er tippt ein Testpasswort ein, sperrt eine Notiz und öffnet sie wieder. Weitere Tests decken Abbruch, falsche Eingaben, Unicode, verspätete Antworten und erneutes Öffnen ab.
- Die Biometrie und die Situation mit einem bereits im Google-Passwortmanager gespeicherten Eintrag müssen auf einem Telefon geprüft werden. Der Emulator besaß kein solches Benutzerkonto.

## Browser und Desktop

Die [Oberflächentests](../tests/protection.spec.ts) prüfen Notizen und Ordner, den Abbruch und die reduzierte Bewegung in Chromium und WebKit. Ein zusätzlicher Test für Passkeys läuft in Chromium. Die Desktop-Tests der Systemfreigaben simulieren die Antworten von Touch ID und Windows Hello. Der [Web-Update-Test](../tests/upgrade.mjs) übernimmt eine Testnotiz aus 4001 und prüft sie nach einem Offline-Neustart in 4003.

Der [Mac-Test](https://github.com/ebeneezer/dementia/actions/runs/53046383061) startete die App zweimal mit demselben lokalen Bestand. Der [Windows-Test](https://github.com/ebeneezer/dementia/actions/runs/53046386518) prüfte Installation und Update. Der [Downloadtest](../tests/downloads.mjs) lud alle vier Pakete von der öffentlichen Seite in Chromium herunter. Dateinamen, Größen und SHA-256-Prüfsummen stimmten mit Build 4003 überein.
