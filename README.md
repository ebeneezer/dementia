# Dementia

Eine lokale Notiz-App für Web, macOS und Android. Die Vorschau erweitert den [Einkaufstest](IMPLEMENTIERUNGSPLAN.md#alltagstest-auf-allen-drei-clients) um Formatierung, Tabellen und Ordnerverwaltung. Die [Bedienreferenz](APPLE-NOTIZEN-VERGLEICH.md) und die [Architektur](ARCHITEKTUR.md) beschreiben das Ziel. Der [Prüfstand](referenzen/Tranche-1-Pruefstand.md) trennt automatisierte Tests von der ausstehenden Abnahme am Gerät.

**Für die Vorschau bitte Testdaten verwenden.** Jeder Client hat einen eigenen lokalen Bestand. Es gibt noch keinen Abgleich, Export oder Wiederherstellungsweg. Beim Löschen der Website- oder App-Daten können Notizen und Schlüssel verloren gehen.

## Start im Browser

Vorausgesetzt sind Node.js ab 20.19 in der 20er-Reihe oder ab 22.12, npm und ein aktuelles stabiles Rust mit Cargo. Im Projektverzeichnis ausführen.

```sh
rustup target add wasm32-unknown-unknown
cargo install wasm-bindgen-cli --version 0.2.131 --locked
npm ci
npm run build
npm run preview
```

Die angezeigte localhost-Adresse in einem normalen Browserprofil öffnen. Für den Offline-Test die Seite einmal vollständig laden, dann das Netz trennen und dieselbe Adresse erneut öffnen. Die Dateien in `dist/` gehören ins Stammverzeichnis eines HTTPS-Servers oder auf localhost. Der Entwicklungsserver `npm run dev` dient der Arbeit am Editor und registriert keinen Offline-Cache.

Beim Zugriff über eine Tailscale-IP muss der Browser dem HTTPS-Zertifikat für diese IP vertrauen. Wer die Zertifikatswarnung nur überspringt, kann unter Umständen Notizen bearbeiten, während der Browser den Service Worker für den Offline-Start blockiert. Nach der Zertifikatsprüfung im selben Browserprofil dieselbe Adresse einschließlich Port erneut öffnen. Website-Daten und Schlüssel beibehalten.

**Neue Notiz** setzt die Einfügemarke in die Titelzeile. Nach der Eingabetaste beginnt der Text. Ein Bindestrich mit Leerzeichen startet eine Liste. Eine leere Listenzeile mit der Eingabetaste verlassen. Die Checkliste ist über die Werkzeugleiste erreichbar. Das Menü über der Notizenliste steuert, ob erledigte Punkte nach unten rücken. Die Suche umfasst alle lokalen Ordner.

## Arbeiten mit der Vorschau

Die Notizenübersicht zeigt die Buildnummer links unten an. Alle drei Oberflächen verwenden dafür die aus der Tauri-Konfiguration ermittelte Android-Buildnummer. Sie ist auch offline sichtbar.

- **… → Nach Datum gruppieren → Aus** blendet die Datumsüberschriften im aktuellen Ordner aus. **Standard** übernimmt wieder die Einstellung „Alle Ordner gruppieren“. Ordner mit eigener Wahl behalten sie. Angeheftete Notizen bleiben oben. Bei Titelsortierung pausiert die Gruppierung. Die App merkt sich beides auf dem Gerät.
- **Unterordner am Desktop** direkt in der Seitenleiste benennen und mit der Eingabetaste bestätigen. Esc bricht ab. Eine Notiz lässt sich aus der Liste auf den Zielordner ziehen. Nach dem Duplizieren steht die Einfügemarke am Titelanfang der Kopie.
- **Aa** formatiert den markierten Text oder den aktuellen Absatz. Verfügbar sind Titel, zwei Überschriftenebenen, Text, Festbreite, Zitat, Fett, Kursiv, Unterstreichen, Durchstreichen und fünf Markerfarben. Auf schmalen Bildschirmen nimmt die Palette den Platz der Tastatur ein. Das Schließen bringt die Einfügemarke zurück.
- **Aa → T** bietet Standard, Serif und Mono für einzelne Textstellen sowie vier Schriftgrößen relativ zum Absatzstil. Die zweite Größe entspricht dem Absatzstandard.
- **Schriftfarbe** über das unterstrichene **A** wählen. Die sieben Farben gelten auch für die Titelzeile im Editor und Text in Tabellen. **Automatisch** stellt die Standardfarbe wieder her. Der Textmarker bleibt dabei erhalten.
- **Abschnitte** über den Pfeil neben der Überschrift einklappen. Während einer Suche bleiben Treffer in eingeklappten Abschnitten sichtbar.
- **Listen** beginnen mit `- `, `* ` oder `1. `. Unter **Aa** können auch mehrere markierte Absätze gleichzeitig in eine Aufzählungsliste, Spiegelstrichliste oder nummerierte Liste umgewandelt werden. Am Mac gelten dafür ⇧⌘7, ⇧⌘8 und ⇧⌘9. Mit Tab und Umschalt+Tab den Einzug ändern. Auf dem Telefon liegen die beiden Einzugstasten unter **Aa**.
- **Tabelle** fügt zwei Zeilen und zwei Spalten ein. Ein Klick auf den linken oder oberen Griff wählt die Zeile oder Spalte aus. Der zweite Klick öffnet das Menü. Auf dem Touchscreen genügt ein Tippen. Tab springt zur nächsten Zelle. Unter der Tabelle kann man direkt weiterschreiben.
- **Rechtsklick oder langes Drücken** auf eine Notiz oder einen Ordner öffnet die Aktionen. Notizen lassen sich auch anheften und duplizieren. Ein Ordner nimmt beim Verschieben in den Papierkorb seine Unterordner und Notizen mit. Der Papierkorb zählt auch leere Ordner und durchsucht ihre Namen. Den Ordner antippen, um den ganzen Zweig zurückzuholen. Endgültiges Löschen braucht eine weitere Bestätigung und ist nur für direkt gelöschte Notizen und leere Ordner verfügbar.

Mit Strg, auf dem Mac mit ⌘, funktionieren B, I und U für Zeichenformate, F für die Suche, D für ein Duplikat und N für eine neue Notiz. Umschalt+N mit derselben Zusatztaste legt einen Ordner an. F2 benennt die Auswahl um. Manche Browser reservieren einzelne Tastenkürzel.

**Beim Update** die bisherigen Daten und Schlüssel behalten. Im Browser die Seite online neu laden, alle Dementia-Tabs schließen und wieder öffnen. Alte Notizen werden erst beim Bearbeiten im neuen Format gespeichert. Für Notizen mit Schriftfarbe ist mindestens 0.1.8 erforderlich, für neue Schriftarten oder Größen mindestens 0.1.11. Nach Nutzung der neuen Formate keine ältere App auf denselben Bestand ansetzen.

## Native Apps

Der gemeinsame Tauri-Client liegt in `src-tauri/`. Die vorläufige App-Kennung lautet `io.github.ebeneezer.dementia`. Die Plattformen verwenden dieselbe Oberfläche und den nativen Rust-Kern.

- **macOS** mit Xcode und dem Rust-Ziel für den jeweiligen Mac. `npm run tauri -- dev` startet die App, `npm run tauri -- build --bundles app` erstellt das App-Paket.
- **Android ARM64** mit JDK 21, SDK 36, Build-Tools 36.0.0 und NDK. `JAVA_HOME`, `ANDROID_HOME` und `NDK_HOME` auf die jeweiligen Installationen setzen. Das Gradle-Projekt ist bereits enthalten.

```sh
rustup target add aarch64-linux-android
CARGO_PROFILE_DEV_DEBUG=0 npm run tauri -- android build --debug --apk --target aarch64 --split-per-abi --ci
```

Nach jedem erfolgreichen ARM64-Debug-Build ersetzt Gradle `artifacts/Dementia.apk` in einem Schritt. Der Vorschau-Server liefert diese Datei unter dem festen Pfad `/Dementia.apk` ohne Versionszusatz aus. Die Android-Vorschau 0.1.12 (Build 1012) verwendet dieselbe Debug-Signatur wie 0.1.7 auf diesem Entwicklungshost. Als Update installieren, damit die lokalen Testnotizen erhalten bleiben.

Android verwendet die transparenten PNGs für das normale und das runde App-Symbol. Beim erneuten Erzeugen der Symbole darauf achten, dass kein adaptives Symbol mit weißem Hintergrund die PNGs ab Android 8 überlagert.

### Mac-Vorschau installieren

Auf einem Mac mit Apple Silicon das ZIP vom Vorschau-Server unter `/Dementia-Mac.zip` laden und entpacken. Eine offene Vorversion beenden, `Dementia.app` nach „Programme“ ziehen und dort öffnen. Xcode wird nur zum Bauen benötigt. Für die nicht notarisierte Vorschau kann beim ersten Öffnen eine Bestätigung erforderlich sein. Hierzu die [Hinweise von Apple](https://support.apple.com/de-de/102445) beachten.

Für das Mac-Symbol verwendet [die macOS-Konfiguration](src-tauri/tauri.macos.conf.json) ab Build 1010 zusätzlich ein [Icon-Composer-Dokument](src-tauri/icons/Dementia.icon/icon.json). Die Papiergrafik ist eine unveränderte Kopie der 1024-Pixel-Vorlage aus `assets/`. Xcode 26 kompiliert die Ebenen in `Assets.car`. Das klassische `icon.icns` bleibt für ältere Systeme im Paket.

### macOS über GitHub Actions

Der [Workflow](.github/workflows/macos.yml) baut für Apple Silicon auf einem macOS-Runner mit Xcode. Änderungen am Programm auf `ci/macos-tranche-1-5` lösen den Lauf aus. Der Runner prüft den Rust-Kern und die Signatur, startet die App mit einem leeren Profil und prüft, ob der Schlüsselbund-Eintrag und die erste verschlüsselte Ordnerdatei angelegt werden. Beim zweiten Start prüft er, ob die App den lokalen Bestand erneut öffnet und die Ordnerdatei unverändert bleibt. Das Artefakt enthält `Dementia-Mac.zip` mit der fertigen App. Der Testbuild ist ad hoc signiert und hat keine Apple-Notarisierung.

## Prüfungen

```sh
npx playwright install chromium
npm test
```

Der Lauf prüft den Rust-Kern, baut die Web-App, tauscht eine verschlüsselte Testnotiz zwischen nativem Rust und WebAssembly aus und testet die Oberfläche in Chromium. `cargo test` im Projektstamm führt nur die Tests des Kerns aus.

Unter Linux mit unprivilegierten Benutzernamensräumen führt `bash scripts/test-disk-full.sh` zusätzlich den Speicherplatztest auf einem eigenen temporären 1-MiB-Dateisystem aus.

## Lokale Daten

Der [Rust-Kern](crates/core/src/lib.rs) verschlüsselt Ordner und Notizen einzeln mit AES-256-GCM. Titel, Vorschau und Suchergebnisse werden aus den geöffneten Notizen abgeleitet. Notiz- und Ordnerkennungen sind UUIDs. Aufeinanderfolgende Zeilen derselben Listenart bilden eine Liste.

Im Web liegen verschlüsselte Datensätze, der eingepackte Datenschlüssel und ein nicht exportierbarer Web-Crypto-Schlüssel im selben Browserprofil. Code, der unter derselben Herkunft ausgeführt wird, kann die Daten über dieses Profil öffnen. Die native App verwendet den Systemschlüsselspeicher und schreibt die verschlüsselten Dateien im lokalen App-Verzeichnis. Die Gerätesperre und die später geplanten Notizsperren sind eigene Schutzmechanismen.
