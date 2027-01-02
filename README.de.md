# Dementia

[English overview and contribution guide](README.md)

Eine offline nutzbare Notiz-App für Web, macOS, Windows, iOS und Android mit optionalem verschlüsseltem Abgleich. Die Vorschau erweitert den [Einkaufstest](IMPLEMENTIERUNGSPLAN.md#alltagstest-auf-allen-drei-clients) um Formatierung, Tabellen und Ordnerverwaltung. Die [Bedienreferenz](APPLE-NOTIZEN-VERGLEICH.md) und die [Architektur](ARCHITEKTUR.md) beschreiben das Ziel.

**Tranche 2 abgeschlossen · Build 2006 (0.2.6) · Git-Tag `T2-fertig`.** Der [Prüfstand](referenzen/Tranche-2-Pruefstand.md) dokumentiert den verschlüsselten Abgleich, die Gerätefreigabe und die noch offenen Prüfungen auf den Zielgeräten. Die Ergebnisse der [lokalen Vorschau](referenzen/Tranche-1-Pruefstand.md) bleiben separat dokumentiert.

## [Dementia herunterladen](https://ebeneezer.github.io/dementia/)

Speichern Sie diese Seite einmal im normalen Browser. Für Android, iOS, Mac, Windows und Web bleibt es dieselbe Adresse. Die Buildnummer steht direkt am Download und im Dateinamen. Die Seite aktualisiert sich beim Zurückkehren und alle 30 Sekunden, solange sie sichtbar ist. Die Dateien kommen direkt von GitHub. Eine Anmeldung ist nicht erforderlich.

**iPhone und iPad ab iOS bzw. iPadOS 18** erhalten eine unsignierte ARM64-IPA. Für die Installation ist eine [Apple-Signierung mit passendem Geräteprofil](https://developer.apple.com/documentation/xcode/distributing-apps-to-your-development-devices) erforderlich. Beim Aktualisieren dieselbe App-ID und dasselbe Team verwenden.

Installieren Sie die Vorschau als Update und behalten Sie Ihre App-Daten und Schlüssel. Verwenden Sie Testdaten. Die [Web-App](https://dev.ts.mraus.de:4174/) behält ihre bisherige Adresse und damit den Zugriff auf den lokalen Bestand. Das Web-ZIP ist für einen HTTPS-Server bestimmt. Das unsignierte Windows-Setup benötigt WebView2.

Die Plattformen können vorübergehend unterschiedliche Buildnummern haben. Die gemeinsame Veröffentlichung folgt nach allen Plattformprüfungen. Vor der ersten Sperre alle gekoppelten Geräte aktualisieren. [Hinweise zu Sperren ab Build 4003](referenzen/Sperren-4003.md)

## Eine Notiz oder einen Ordner sperren

**Aktualisieren Sie vor dem Sperren oder Entsperren alle gekoppelten Geräte auf mindestens Build 5003.** Ältere Clients können Einträge mit dem neuen Titelfeld nicht lesen. Verwenden Sie einen getrennten Testbestand. [Prüfstand und Einschränkungen](referenzen/Tranche-4-Pruefstand.md)

Ordnernamen und die erste Textzeile einer Notiz bleiben bei gesperrten Einträgen sichtbar, jeweils bis zu 256 Zeichen. Notiztitel lassen sich auch gesperrt suchen. Verwenden Sie für vertrauliche Angaben den Text unter dem Titel. Ein gesperrter Ordner verbirgt seine Einträge einschließlich ihrer Titel. Bei älteren Sperren erscheint der Name nach dem ersten erfolgreichen Entsperren.

Unter **Notizen → … (Listenoptionen)** stellen Sie die Freigabe für alle Notizen und Ordner auf diesem Gerät ein. Auf iPhone und iPad heißt die Option je nach Gerät **Face ID auf diesem Gerät** oder **Touch ID auf diesem Gerät**, auf dem Mac **Touch ID auf diesem Gerät**, unter Windows **Windows Hello auf diesem Gerät**, unter Android **Biometrie auf diesem Gerät**. In der App ist sie standardmäßig aktiv. Im Mac-Browser ist **Touch ID auf diesem Gerät** ab Web-Build 4014 bei vorhandener WebAuthn-Schnittstelle voreingestellt. Ein ausdrücklich gesetztes Aus bleibt erhalten. Der Browser verwaltet den Passkey und bestimmt den Systemdialog. In anderen Browsern können Sie **Passkey auf diesem Gerät** einschalten. Die Einstellung bleibt lokal.

Ist die Systemfreigabe eingeschaltet, bleibt die Passworteingabe ausgeschaltet. Auf dem Mac schließen Sie die Touch-ID-Abfrage ab macOS 12 per Außenklick oder Escape. Bei Abbruch oder fehlgeschlagener Prüfung bleibt der Eintrag gesperrt. Zum Öffnen mit einem alten Passwort oder Sperrcode schalten Sie die Systemfreigabe in den Listenoptionen aus. Ihre gespeicherten Geräteschlüssel bleiben erhalten.

1. Wählen Sie **Notiz sperren** im Menü der Notiz oder **Ordner sperren** in den Listenoptionen. Im Kontextmenü heißt der Befehl **Sperren**. Beenden Sie bestehende Freigaben vorher.
2. Bei aktiver Systemfreigabe bestätigen Sie die Sperre am Gerät. Über **Sperrcode anzeigen** können Sie am Ursprungsgerät den Code sichern. Er gilt für die mit demselben Geräteschlüssel eingerichteten Sperren. Bei ausgeschalteter Systemfreigabe vergeben Sie ein Passwort mit mindestens zwölf Zeichen.
3. Tippen Sie zum Öffnen auf den gesperrten Eintrag. Neue Sperren im verbundenen Bestand lassen sich auch mit der eigenen Systemfreigabe eines gekoppelten Geräts öffnen. Eine separat gesperrte Notiz im Ordner braucht ihre eigene Freigabe. Alte Sperren ohne verfügbaren Schlüssel erfordern weiterhin das ursprüngliche Passwort oder den Sperrcode. **Beides lässt sich nicht zurücksetzen.**
4. **Jetzt sperren** im Kontextmenü sperrt die gewählte Notiz oder den gewählten Ordner samt Inhalt. Wenn Sie einen Unterordner sperren, bleibt er ausgewählt. Die übergeordneten Ordner bleiben geöffnet.
5. **Jetzt sperren** in den Listenoptionen schließt alle geöffneten Sperren auf diesem Gerät. **Sperre entfernen …** erfordert eine erneute Freigabe und wirkt nach dem Abgleich auf allen Geräten.

Bereits vorhandene Kopien bleiben lesbar. Ein Export als Markdown oder PDF aus einer geöffneten Notiz übernimmt die Sperre nicht.

## Microsoft OneNote importieren

Öffnen Sie auf dem Mac, iPhone, iPad, unter Android, Windows oder im Web eine Notizliste. Wählen Sie **Listenoptionen (…) → Notizen importieren … → Dateien öffnen …**.

Wenn der OneDrive-Export als ZIP vorliegt, entpacken Sie ihn zuerst. Markieren Sie die gewünschten Abschnittsdateien (`.one`) gemeinsam. Mit **⌘A** auf dem Mac oder **Strg+A** unter Windows wählen Sie alle Dateien im aktuellen Ordner. Das Inhaltsverzeichnis (`.onetoc2`) überspringt Dementia. In der gemeinsamen Vorschau gelangen Sie mit **Zurück** zur Abschnittsauswahl. Ein Notizbuchpaket (`.onepkg`) können Sie direkt öffnen.

Wählen Sie für alle Abschnitte einen **Zielordner**. Mit **Neuer Hauptordner** bleibt der Import getrennt. Ersetzen Sie bei Bedarf den vorgeschlagenen Namen **OneNote** durch den Namen des Notizbuchs. Alternativ wählen Sie einen vorhandenen privaten Ordner oder **Oberste Ebene**. Prüfen Sie die Hinweise zu Handschrift, freier Anordnung und fehlenden Inhalten. Erst **Importieren** legt Kopien an.

Bereits importierte Seiten bleiben bei einem erneuten Import unverändert, auch nach einem Zielwechsel. **Erneut versuchen** holt fehlende Anhänge nach. Nach einem Neustart öffnen Sie dieselbe Quelle erneut. Die Vorschau verarbeitet Pakete bis 256 MB (auch entpackt) und einzelne Anhänge bis 128 MB. Für einzelne Abschnitte gilt unter Android, iOS und im Web ebenfalls die Grenze von 256 MB.

Unter Windows und macOS gibt es zusätzlich **Bei Microsoft anmelden**. Dafür benötigt Dementia die öffentliche Anwendungs-ID einer eigenen [Desktop-App in Microsoft Entra](https://learn.microsoft.com/de-de/entra/identity-platform/scenario-desktop-app-configuration). Registrieren Sie `http://localhost` als Umleitungs-URI für mobile und Desktopanwendungen und aktivieren Sie die delegierte [Graph-Berechtigung Notes.Read](https://learn.microsoft.com/de-de/graph/api/page-get?view=graph-rest-1.0). Die ID kann beim Bauen über `VITE_ONENOTE_CLIENT_ID` gesetzt werden. Die Anmeldung erfolgt im Systembrowser. Für lokale Dateien entfällt dieser Schritt.

**Nur Webzugang zu OneNote** · Für eine bereits lesbare `.one`-Datei genügt **Dateien öffnen …**. Bei einem kennwortgeschützten Abschnitt können Sie in [OneNote für das Web](https://support.microsoft.com/de-de/onenote/onenote-for-web-help-and-learning/unlock-password-protected-sections-in-onenote-for-the-web) auf den Sperrhinweis klicken und dort das Kennwort eingeben. Das entsperrt die Ansicht vorübergehend. Dementia kann verschlüsselte Abschnitte derzeit nicht direkt importieren. Kopieren Sie den sichtbaren Inhalt bei Bedarf seitenweise in neue Notizen. [Anhänge](https://learn.microsoft.com/de-de/office365/servicedescriptions/office-online-service-description/onenote-online) laden Sie einzeln herunter und fügen sie separat ein. Prüfen Sie die Formatierung und sperren Sie die Kopien in Dementia.

**Kennwortgeschützte Abschnitte** brauchen einen Export ohne Abschnittskennwort. Das bloße Entsperren in OneNote genügt dafür nicht. Auf dem Mac wählen Sie nach dem Entsperren [Ctrl-Klick auf den Abschnitt → Kennwortschutz → Kennwort entfernen](https://support.microsoft.com/de-de/onenote/onenote-for-mac-help-and-learning/protect-notes-with-a-password-in-onenote-for-mac). Dabei entfällt auch in OneDrive der Abschnittsschutz. Prüfen Sie vorher, wer Zugriff auf das Notizbuch hat. Warten Sie die Synchronisierung ab, laden Sie den Export neu herunter und richten Sie den Schutz in OneNote wieder ein. Nach dem Import können Sie den Ordner in Dementia über **Sperren** schützen. Löschen Sie anschließend die ungeschützten Exportdateien einschließlich des ZIP-Archivs.

Soll der ursprüngliche Abschnitt geschützt bleiben, können Sie ihn entsperren und die gewünschten [Seiten zusammen in einen privaten, vorübergehenden Abschnitt kopieren](https://support.microsoft.com/de-de/onenote/onenote-for-mac-help-and-learning/move-or-copy-notes-in-onenote-for-mac). Die Kopien werden ohne Abschnittsschutz synchronisiert. Entfernen Sie den temporären Abschnitt und den Export anschließend.

Dementia nutzt [onenote_parser 2.1.1 samt Makros](https://github.com/msiemens/onenote.rs/tree/10dc1644ebfb12d057bbe8a47513e0757cf05e8b) mit einer [Anpassung für fehlende Zeitangaben](public/onenote-source.txt) unter [MPL 2.0](https://www.mozilla.org/MPL/2.0/).

## Apple Notizen, Obsidian und andere Quellen

Unter **Listenoptionen (…) → Notizen importieren … → Quelle** wählen Sie das Ausgangsformat. Der [Obsidian Importer](https://github.com/obsidianmd/obsidian-importer) ist integriert. Sie benötigen weder Obsidian noch ein Obsidian-Konto.

- **Apple Notizen** steht in der Mac-App bereit. Lassen Sie iCloud-Notizen und Anhänge zuerst auf den Mac laden. Wählen Sie **Apple Notizen öffnen …** und bestätigen Sie den vorgeschlagenen Ordner `group.com.apple.notes`. Dementia liest die lokalen Daten und überspringt gesperrte Notizen. Eine Apple-Datenkopie ist dafür nicht erforderlich.
- **Obsidian / Markdown** öffnet einen Ordner mit Notizen und Anhängen oder einzelne Dateien. Auf Geräten ohne Ordnerauswahl können Sie das Archiv als ZIP wählen.
- **Evernote** liest ENEX-Dateien. Weitere Quellen sind Google Keep, Notion, Bear, Apple Journal, Samsung Notes, Logseq, Roam Research, TextBundle, Tomboy/Gnote, CSV und HTML.

Prüfen Sie die Vorschau, wählen Sie den Zielordner und bestätigen Sie mit **Importieren**. Die Dateikonverter arbeiten lokal. Für eine Auswahl gelten insgesamt 256 MB, auch nach dem Entpacken, und 10 000 Dateien. Bewahren Sie die Originale auf, bis Sie die Kopien samt Anhängen geprüft haben.

Mit der Maus ziehen Sie Notizen und Ordner auf den Zielordner. Halten Sie den Zeiger kurz über einen eingeklappten Ordner, um ihn zu öffnen. Ein Unterordner lässt sich auf **Oberste Ebene** zurückziehen.

## Eine Notiz oder einen Ordner teilen

Für den Test brauchen Sie zwei getrennte Bestände in der Dementia Cloud. Ein zweites Browserprofil genügt. Gekoppelte Geräte gehören zum selben Bestand. Bestehende Geräte können verbunden bleiben.

1. Der Empfänger öffnet in der Ordnerliste **Mit mir geteilt** und kopiert **Mein Kontaktcode**. Er beginnt mit `D3.`. Geräte- und Wiederherstellungscodes bleiben privat.
2. Der Eigentümer wählt **Notiz teilen** oder **Ordner teilen**, dann **Person einladen** und fügt den Kontaktcode ein. Voreingestellt ist **Nur ansehen**. **Bearbeiten** erlaubt Änderungen an Text und Formatierung. Ein geteilter Ordner umfasst auch Unterordner und neu hinzugefügte Notizen.
3. Der Empfänger nimmt die Einladung unter **Mit mir geteilt** an. Lassen Sie ein Gerät des Eigentümers online, damit es Änderungen ins Original übernimmt und an weitere Empfänger verteilt.

Über das Teilen-Symbol können Sie einer Person **Zugriff entziehen** oder mit **Nicht mehr teilen** alle direkten Freigaben beenden. Geerbte Rechte verwalten Sie am freigegebenen Ordner. Ein getrenntes Gerät übernimmt den Entzug beim nächsten Abgleich. Bereits gesicherte Kopien bleiben erhalten. [Details und Testumfang](referenzen/Tranche-3.6-Freigaben.md)

## Kamera und Scanner

Öffnen Sie auf dem Telefon dieselbe Notiz wie am Rechner. Tippen Sie an die gewünschte Stelle und dann auf die **Büroklammer**. Die verbundenen Geräte übernehmen die Änderung beim Abgleich. Große Videos können länger brauchen. Sie können auch direkt in einer Tabellenzelle aufnehmen.

**In der Mac-App** öffnet sich die Vorschau an der Büroklammer. Die gelbe Marke zeigt die Einfügestelle. Mit dem Kamerasymbol können Sie die Aufnahme wiederholen. Escape oder ein Klick außerhalb der Vorschau bricht ab. Die App verwendet ausschließlich die eingebaute Kamera, auch bei angeschlossenen USB-Kameras. Ohne eingebaute Kamera können Sie vorhandene Bilder und Videos auswählen, zum Scannen ein Bild öffnen und beim Verbinden einen Gerätecode eingeben. Im Browser gilt die Kameraauswahl des Browsers.

- **Foto aufnehmen** oder **Video aufnehmen** öffnet die Kamera des aktuellen Geräts. Für Video ist auch der Mikrofonzugriff nötig. Prüfen Sie die Vorschau und tippen Sie auf **Einfügen**. Ein Video endet in der Vorschau bei etwa 100 MB automatisch. Über **Foto oder Video auswählen** lassen sich vorhandene Dateien anhängen.
- **Dokument scannen** öffnet die Kamera. Über das Bildsymbol können Sie auch eine Bilddatei auswählen. Prüfen Sie die vier gelben Eckpunkte und verschieben Sie sie bei Bedarf. Das Seitensymbol mit Plus übernimmt die Seite und öffnet die nächste Aufnahme. **Sichern** fügt alle Seiten als ein PDF ein.
- **Text scannen** nimmt ein Bild auf oder öffnet eine Bilddatei. Tippen Sie auf **Text erkennen**, korrigieren Sie das Ergebnis und wählen Sie **Einfügen**. Nur der bestätigte Text kommt in die Notiz. Das Kreuz bricht den Vorgang ab.

Wenn die Kamera beim Öffnen 15 Sekunden lang nicht antwortet, wählen Sie **Erneut versuchen**. Auf dem Mac beim ersten Aufruf den Kamerazugriff erlauben. Für eine Videoaufnahme mit Ton zusätzlich das Mikrofon freigeben. Die [Aufnahmerechte](https://developer.apple.com/documentation/bundleresources/requesting-authorization-for-media-capture-on-macos) lassen sich in den Systemeinstellungen unter **Datenschutz & Sicherheit** prüfen.

Beim ersten Erkennen lädt die App etwa 9 MB Sprachdaten von GitHub für Deutsch, Englisch, Französisch und Spanisch. Danach funktioniert die Erkennung offline, solange die Sprachdaten auf dem Gerät gespeichert sind. Bild und Text werden lokal verarbeitet. Für diese Vorschau verwenden wir Tesseract Fast für Drucktext. Prüfen Sie insbesondere Seriennummern. [Hinweise zu den Bibliotheken](public/ocr-licenses.html)

## Anhänge und Export

- Über die Büroklammer Fotos, Videos oder Dateien auswählen oder Audio aufnehmen. Bilder lassen sich auch aus der Zwischenablage einfügen. Unter Android bei einer geteilten Datei das Ziel bestätigen. Bei einem vorübergehenden Lesefehler versucht die App einmal, den betroffenen Dateiteil erneut zu lesen.
- **Mit Maus oder Trackpad** den Cursor in die Notiz oder in eine Tabellenzelle setzen. Eine oder mehrere Dateien aus dem Finder oder Explorer auf die geöffnete Notiz ziehen. Innerhalb des gelben Rahmens können Sie überall loslassen, auch über dem Datum oder am Rand. Die Dateien erscheinen an der Schreibposition. **Rückgängig** entfernt die Gruppe in einem Schritt.
- Abspielbare Videos zeigen das erste Bild in der Notiz und in der Liste, sofern der Videodecoder es bereitstellt.
- In der Notizenliste unter **… → Anhänge** zwischen **Klein** und **Groß** wählen. Die Einstellung gilt für Bilder und PDF in allen Notizen auf diesem Gerät. Sie bleibt nach einem Neustart erhalten. Bis zur ersten Auswahl gelten die bisherigen Größen.
- Audioanhänge zeigen in der Notiz und der Notizenliste ein Wiedergabesymbol.
- Wählen Sie einen Anhang aus. Am gelben Rahmen erscheint eine senkrechte Symbolleiste. Der Stift öffnet das Namensfeld. Beim Papierkorb bestätigen Sie das Entfernen mit dem Haken. Ein Klick in den Text oder die Escape-Taste beendet die Auswahl.
- Die diagonalen Pfeile schalten ein Bild, eine PDF-Seite oder ein Videostandbild direkt in der Notiz zwischen klein und groß um. Beim erneuten Öffnen der Notiz gilt wieder die Voreinstellung. Das Auge öffnet die Detailansicht.
- Der Drehpfeil dreht Bilder und PDFs in der Notiz um 90 Grad. Aktualisieren Sie vor der ersten Drehung alle verbundenen Geräte auf Build 5010 oder neuer. Ältere Versionen können Notizen mit gespeicherter Drehung nicht lesen.
- **Vorschau** öffnet die große Ansicht zum Lesen, Zoomen und Abspielen. Der Download-Pfeil sichert das unveränderte Original. Wo das System das Teilen von Dateien unterstützt, öffnet das Teilen-Symbol direkt die Systemauswahl. Unter Android und iOS liegt dafür vorübergehend eine lesbare Kopie im privaten App-Speicher.
- Über **Notizoptionen → Als Markdown exportieren** oder **Als PDF exportieren** geben Sie eine einzelne Notiz unverschlüsselt aus. Markdown enthält eingebettete Originale als Daten-URLs. Manche Programme blenden solche Links aus. Das PDF gibt die Ansicht mit Bildern, der ersten PDF-Seite und Dateinamen wieder.

## Den gesamten Bestand sichern

1. Prüfen Sie zuerst, ob auch die anderen Geräte ihre Änderungen übertragen haben. Auf dem sichernden Gerät muss der Status **Abgeglichen** lauten. Anderenfalls bleiben **Sicherung erstellen …** und **Sichern** ausgegraut. Das gilt auch offline und bei ausschließlich lokalen Beständen.
2. Öffnen Sie oben in der **Notizenliste** die drei Punkte und wählen Sie **Sicherung erstellen …**. Geben Sie zweimal ein Passwort mit mindestens zwölf Zeichen ein. Wählen Sie **Sichern** und bewahren Sie die Datei mit der Endung `.dementia` getrennt vom Passwort auf.
3. Die verschlüsselte Datei enthält alle lokalen Ordner, Notizen, Originalanhänge und den Papierkorb. Fehlende oder beschädigte Originale verhindern die Ausgabe. Änderungen, die ausschließlich auf einem anderen Gerät liegen, können fehlen. Gerätefreigaben, Zugangsdaten und endgültig gelöschte Notizen sind ausgeschlossen.
4. Zum Wiederherstellen in einem leeren, unverbundenen Profil **Listenoptionen → Sicherung wiederherstellen …** wählen. Datei und Passwort angeben, **Prüfen** wählen, die Anzahl der Ordner, Notizen und Originale kontrollieren und mit **Wiederherstellen** bestätigen. Die Kopie bleibt zunächst lokal.

Das Passwort ist für diese Datei unverzichtbar. Der Wiederherstellungscode der Dementia Cloud öffnet einen noch vorhandenen Cloud-Bestand. Er ersetzt das Passwort der Datei nicht.

## Dementia Cloud ab Build 2002

Ein leeres Profil zeigt online **Bereit**. Erst die erste Notiz, eine Ordneränderung oder eine Gerätefreigabe aktiviert den eigenen Cloud-Speicher. Ein zusätzliches Gerät nutzt den vorhandenen Bestand. Für die Anzahl und Größe der Bestände gilt keine feste Obergrenze. Ohne Netz können Sie lokal schreiben. Vorhandene lokale Daten werden erst mit Ihrer Zustimmung einbezogen. Eigene S3-Zugänge bleiben bestehen.

**Geräte verbinden ab Build 2004**

Eine Gerätefreigabe gilt für den gesamten Bestand. Verbinden Sie ausschließlich eigene Geräte. Das [Teilen einzelner Notizen und Ordner mit anderen Personen](BEDIENKONZEPT.md#notizen-und-ordner-teilen) ist separat geplant.

Öffnen Sie auf beiden Geräten den Abgleich über die Wolke im Ordnerbereich. Auf einem neuen Gerät können Sie direkt **Gerät verbinden** wählen.

1. Auf dem Gerät mit Ihren Notizen **Gerät hinzufügen** wählen. Der QR-Code erscheint.
2. Auf dem neuen Gerät **Code scannen** wählen und die Kamera auf den QR-Code richten.
3. Am bisherigen Gerät **Zugriff erlauben** bestätigen. Geben Sie nur eigene Geräte frei.

Für die umgekehrte Richtung sind die Schritte dieselben. Haben beide Geräte noch keine Notizen, beginnen Sie auf dem Gerät, das die Freigaben verwalten soll. Die Kamera wird ausschließlich auf dem scannenden Gerät benötigt.

**Ohne Kamera** wählen Sie unter **Gerät hinzufügen → Ohne Kamera → Code erstellen**. Auf dem anderen Gerät **Code scannen → Code eingeben** wählen. Ein QR-Code ist einmal für höchstens drei Minuten gültig. Der manuelle Gerätecode gilt bis zum Widerruf. Verwenden Sie für jedes Gerät eine eigene Freigabe und behandeln Sie alle Codes vertraulich.

**Bereits vorhandene Notizen** werden erst nach ausdrücklicher Zustimmung einschließlich Papierkorb übernommen. Gleichnamige Hauptordner bleiben getrennt. Der bisherige Cloud-Bestand bleibt erhalten. Sichern Sie vor dem Wechsel den bisherigen Code. Eine ungenutzte Reservierung wird nach dem Abgleich wieder frei.

**Zum Trennen** wählen Sie am Hauptgerät unter **Freigegebene Geräte** den Papierkorb am gewünschten Gerät und bestätigen **Freigabe entziehen**. Die lokale Kopie bleibt lesbar. Für den erneuten Beitritt auf dem getrennten Gerät **Code scannen** wählen. Jedes freigegebene Gerät kann weitere Geräte hinzufügen. Kontrollieren Sie bei einem Verlust auch die übrigen Freigaben.

**Wiederherstellung** finden Sie nach Aktivierung des Bestands am Hauptgerät im Abgleich. Sichern Sie den Wiederherstellungscode separat. Bei Verlust aller Geräte und des Codes ist keine Entschlüsselung mehr möglich. **Abmelden** entfernt nach abgeschlossenem Abgleich die Browserkopie und verhindert eine erneute automatische Anmeldung.

**Aufbewahrung in der Vorschau**

Wenn 30 Tage lang kein verbundenes Gerät einen Lese- oder Schreibzugriff meldet, löscht der Dienst den gesamten Cloud-Bestand einschließlich Anhängen, Papierkorb und Freigaben. Automatische Abfragen verlängern die Frist nicht. Die lokalen Kopien bleiben erhalten. Offline-Nutzung zählt erst, wenn das Gerät die Aktivität an den Dienst meldet. Der Wiederherstellungscode allein kann gelöschte Daten nicht zurückholen.

Wenn der Zugang erloschen ist, wählen Sie auf dem Gerät mit der vollständigsten Kopie im Abgleich **Lokale Kopie als neuen Bestand sichern …**. Erst nach Bestätigung entsteht ein getrennter Bestand. Sichern Sie den neuen Wiederherstellungscode und verbinden Sie die übrigen Geräte neu. Wurde nur eine einzelne Freigabe entzogen, können Sie das Gerät erneut mit dem bisherigen Bestand koppeln. Melden Sie sich im Browser nur ab, wenn Sie eine weitere Kopie haben.

## Abgleich in Build 2000

Für den [manuellen Betrieb](referenzen/Tranche-2-Pruefstand.md) im unverbundenen Profil ab Build 2001 zunächst **Eigener S3-Speicher** aufklappen.

1. Im Ordnerbereich unten auf **Abgleich einrichten** klicken. Beim ersten Gerät **Neuen Speicher einrichten** wählen. HTTPS-Adresse, leeren privaten Bucket, Region und den S3-Zugang für dieses Gerät eintragen. Den Wiederherstellungscode getrennt von den S3-Zugangsdaten sichern. Der gesamte lokale Bestand einschließlich Papierkorb wird einbezogen.
2. Am Hauptgerät unter **Abgleich** einen Gerätenamen eintragen und **Gerät freigeben** wählen. Den Gerätecode vertraulich übertragen. Auf dem neuen Gerät **Gerät verbinden oder wiederherstellen** wählen und den eigenen S3-Zugang sowie den Gerätecode eintragen. Der Code bleibt bis zum Widerruf gültig. Für eine Wiederherstellung mit Verwaltungsrechten den Wiederherstellungscode verwenden.
3. **Konflikt prüfen** zeigt bei widersprüchlichen Änderungen beide Fassungen. Zwei Notizen lassen sich auch getrennt behalten. Bei einer Löschung gegen eine Bearbeitung ausdrücklich entscheiden, welche Fassung gelten soll.
4. Bei Geräteverlust die Freigabe am Hauptgerät entziehen und den zugehörigen S3-Zugang sperren. Bei Verlust des Hauptgeräts mit dem Wiederherstellungscode verbinden, unter **Wiederherstellung** alle Freigaben zurücksetzen und die übrigen Geräte neu freigeben. Bereits lesbare Kopien bleiben auf dem verlorenen Gerät.
5. **Abmelden** entfernt nach abgeschlossenem Abgleich die lokalen Daten und Schlüssel aus dem Browserprofil. Ausstehende Änderungen oder ein fehlgeschlagener Abgleich verhindern die Löschung. Ein verbundenes Browserprofil kann jeweils in einem Dementia-Tab arbeiten. Vor der Ersteinrichtung weitere Tabs schließen und neu laden.

Die [Gateway-Anleitung](RADOS-GATEWAY.md) beschreibt die erforderlichen Berechtigungen und Tests. Der Wechsel auf Build 2000 erweitert IndexedDB auf Version 2. Zum Ausprobieren ein getrenntes Browserprofil verwenden. Ein Downgrade auf Build 1012 kann diese Datenbank nicht öffnen.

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

**Neue Notiz** setzt die Einfügemarke in die Titelzeile. Nach der Eingabetaste beginnt der Text. Ein Bindestrich mit Leerzeichen startet eine Liste. Eine leere Listenzeile mit der Eingabetaste verlassen. Die Checkliste ist über die Werkzeugleiste erreichbar. Das Menü über der Notizenliste steuert, ob erledigte Punkte nach unten rücken.

## Ordner durchsuchen

Im breiten Browserfenster führt der **Pfeil links über der Notizenliste** zu den Ordnern. **Alle Notizen** zeigt die Notizen aller aktiven Ordner mit ihrer Herkunft. Unten links legen Sie einen **neuen Ordner** an. Die Lupe unten öffnet die Ordnersuche. Mit **Ordnerleiste fixieren** daneben bleiben Ordner und Notizenliste gleichzeitig sichtbar. Der Browser merkt sich diese Wahl.

Auf dem Telefon öffnet sich die Ordnerübersicht beim Start. In den Desktop-Apps steht sie links neben der Notizenliste. Geben Sie in der Ordnersuche einen Suchbegriff ein. Die Liste zeigt nur Hauptordner mit passenden Notizen. Die Trefferzahl schließt Unterordner ein. Der Papierkorb bleibt während der Ordnersuche ausgeblendet.

Öffnen Sie einen Hauptordner, um seine Treffer und die seiner Unterordner zu sehen. Bei jeder Notiz steht der Ordnerpfad. Beim Zurückgehen bleibt der Filter erhalten. Leeren Sie das Suchfeld oder wählen Sie **×**, um die vollständige Ordnerliste und alle direkten Notizen des geöffneten Ordners wieder anzuzeigen. Die separate Notizensuche durchsucht ohne Ordnerfilter alle aktiven Ordner. Beide Suchen funktionieren offline.

## Arbeiten mit der Vorschau

Die Buildnummer steht am unteren Rand der Notizenliste. Alle Oberflächen verwenden dafür die aus der Tauri-Konfiguration ermittelte Android-Buildnummer. Sie ist auch offline sichtbar.

- **… → Nach Datum gruppieren → Aus** blendet die Datumsüberschriften im aktuellen Ordner aus. **Standard** übernimmt wieder die Einstellung „Alle Ordner gruppieren“. Ordner mit eigener Wahl behalten sie. Angeheftete Notizen bleiben oben. Bei Titelsortierung pausiert die Gruppierung. Die App merkt sich beides auf dem Gerät.
- **Unterordner am Desktop** direkt in der Seitenleiste benennen und mit der Eingabetaste bestätigen. Esc bricht ab. Eine Notiz lässt sich aus der Liste auf den Zielordner ziehen. Nach dem Duplizieren steht die Einfügemarke am Titelanfang der Kopie.
- **Aa** formatiert den markierten Text oder den aktuellen Absatz. Verfügbar sind Titel, zwei Überschriftenebenen, Text, Festbreite, Zitat, Fett, Kursiv, Unterstreichen, Durchstreichen und fünf Markerfarben. Auf schmalen Bildschirmen nimmt die Palette den Platz der Tastatur ein. Das Schließen bringt die Einfügemarke zurück.
- **Aa → T** bietet Standard, Serif und Mono für einzelne Textstellen sowie vier Schriftgrößen relativ zum Absatzstil. Die zweite Größe entspricht dem Absatzstandard.
- **Schriftfarbe** über das unterstrichene **A** wählen. Die sieben Farben gelten auch für die Titelzeile im Editor und Text in Tabellen. **Automatisch** stellt die Standardfarbe wieder her. Der Textmarker bleibt dabei erhalten.
- **Abschnitte** über den Pfeil neben der Überschrift einklappen. Während einer Suche bleiben Treffer in eingeklappten Abschnitten sichtbar.
- **Listen** beginnen mit `- `, `* ` oder `1. `. Unter **Aa** können auch mehrere markierte Absätze gleichzeitig in eine Aufzählungsliste, Spiegelstrichliste oder nummerierte Liste umgewandelt werden. Am Mac gelten dafür ⇧⌘7, ⇧⌘8 und ⇧⌘9. Mit Tab und Umschalt+Tab den Einzug ändern. Auf dem Telefon liegen die beiden Einzugstasten unter **Aa**.
- **Tabelle** fügt zwei Zeilen und zwei Spalten ein. Ein Klick auf den linken oder oberen Griff wählt die Zeile oder Spalte aus. Der zweite Klick öffnet das Menü. Auf dem Touchscreen genügt ein Tippen. Tab springt zur nächsten Zelle. Unter der Tabelle kann man direkt weiterschreiben.
- **Rechtsklick oder langes Drücken** auf eine Notiz oder einen Ordner öffnet die Aktionen. Notizen lassen sich auch anheften und duplizieren. Ein Ordner nimmt beim Verschieben in den Papierkorb seine Unterordner und Notizen mit. Den Ordner im Papierkorb antippen, um den ganzen Zweig zurückzuholen.
- **Papierkorb → Leeren** zeigt die Anzahl der Notizen und Ordner einschließlich Unterordner. **Endgültig löschen** bestätigt die Löschung. Gesperrte Einträge und ihre übergeordneten Ordner bleiben erhalten. Während einer Suche zuerst das Suchfeld leeren.

Mit Strg, auf dem Mac mit ⌘, funktionieren B, I und U für Zeichenformate, F für die Suche, D für ein Duplikat und N für eine neue Notiz. Umschalt+N mit derselben Zusatztaste legt einen Ordner an. F2 benennt die Auswahl um. Manche Browser reservieren einzelne Tastenkürzel.

**Beim Update** die bisherigen Daten und Schlüssel behalten. Im Browser die Seite online neu laden, alle Dementia-Tabs schließen und wieder öffnen. Alte Notizen werden erst beim Bearbeiten im neuen Format gespeichert. Für Notizen mit Schriftfarbe ist mindestens 0.1.8 erforderlich, für neue Schriftarten oder Größen mindestens 0.1.11. Nach Nutzung der neuen Formate keine ältere App auf denselben Bestand ansetzen.

## Native Apps

Der gemeinsame Tauri-Client liegt in `src-tauri/`. Die vorläufige App-Kennung lautet `io.github.ebeneezer.dementia`. Die Plattformen verwenden dieselbe Oberfläche und den nativen Rust-Kern.

- **Windows x64** mit MSVC, Windows SDK und WebView2. Nach der gemeinsamen Einrichtung erzeugt `npm run tauri -- build --ci --bundles nsis -- --locked` das Setup in `target/release/bundle/nsis/`. Den [Installationstest](scripts/test-windows.ps1) nur im isolierten Profil des [Windows-Workflows](.github/workflows/windows.yml) ausführen. Er entfernt dort gezielt den Testschlüssel.
- **macOS** mit Xcode und dem Rust-Ziel für den jeweiligen Mac. `npm run tauri -- dev` startet die App, `npm run tauri -- build --bundles app` erstellt das App-Paket.
- **Android ARM64** mit JDK 21, SDK 36, Build-Tools 36.0.0 und NDK. `JAVA_HOME`, `ANDROID_HOME` und `NDK_HOME` auf die jeweiligen Installationen setzen. Das Gradle-Projekt ist bereits enthalten.

```sh
rustup target add aarch64-linux-android
CARGO_PROFILE_DEV_DEBUG=0 npm run tauri -- android build --debug --apk --target aarch64 --split-per-abi --ci
```

**In einem getrennten Build-Verzeichnis bauen.** Gradle ersetzt nach jedem erfolgreichen ARM64-Debug-Build `artifacts/Dementia.apk`. Im laufenden Vorschauverzeichnis würde die ungeprüfte Datei sofort unter `/Dementia.apk` erscheinen. Build 3003 stürzt auf Android beim Start ab. Build 3004 behebt den Fehler. Als Update über die vorhandene App installieren. Die Debug-Signatur ist seit 2006 unverändert. Damit die lokalen Notizen erhalten bleiben, die App installiert lassen und ihre Daten behalten.

Das normale und das runde Android-Symbol verwenden den Graphitverlauf der Mac-App.

### Android-Start und Update vor der Freigabe prüfen

Beim ARM64-Build prüft [Robolectric](src-tauri/gen/android/app/src/test/java/io/github/ebeneezer/dementia/MainActivityTest.kt) den Aufbau der Activity vor dem ersten Zugriff auf den Android-Kontext. Anschließend das fertige APK auf einem getrennten Android-Telefonemulator mit ARM64-Unterstützung, aktueller WebView, Flugmodus und ausgeschaltetem WLAN testen. `adb` muss im Suchpfad stehen. `ANDROID_HOME` zeigt auf das SDK und `ANDROID_SERIAL` auf den Testemulator. Ein persönliches Gerät ist für diesen Test ungeeignet.

```sh
# Einmalig auf einem leeren Testemulator mit einem startfähigen Vorgänger
node tests/android-start.mjs "$VORGAENGER_APK" --seed
# Für jede neue Version auf demselben Testbestand
node tests/android-start.mjs "$NEUES_APK"
```

Der [Starttest](tests/android-start.mjs) legt beim ersten Aufruf eine lokale Testnotiz an. Danach installiert er das neue APK als Update, startet die App zweimal aus beendetem Zustand und prüft jedes Mal Ordneransicht, Buildnummer, Notiztext und nativen Speicher. Ab 3005 prüft er zusätzlich den [Textscan](tests/android-scan.mjs) in der paketierten WebView. Der Testrechner lädt die vier Sprachmodelle und übergibt sie dem offline laufenden Emulator. Nach dem Neustart muss die Erkennung ohne erneuten Abruf funktionieren. Ab 3006 simuliert der Test einen hängenden Kamerastart. Beim erneuten Versuch muss die Emulatorkamera eine Fotovorschau liefern. Der [Galerietest](tests/android-attachments.mjs) wählt ein erzeugtes Testbild über den Android-Systemdialog, fügt eine zweite Datei mit einem vorübergehenden Lesefehler ein und prüft beide Anhänge nach dem Neustart. Erst danach schreibt der Test `android-start.json` neben das geprüfte Paket. Die Veröffentlichung verlangt diesen Nachweis mit der passenden SHA-256-Prüfsumme. Bei einer nicht startfähigen Vorversion prüft `node tests/android-start.mjs "$NEUES_APK" --recover` das Update, legt die Testnotiz nach dem ersten erfolgreichen Start an und prüft sie nach dem Neustart. Der Erhalt bereits vorhandener Notizen beim Wechsel ist in diesem Sonderfall gesondert zu prüfen.

Für die Prüfung mit Hardwarebeschleunigung gibt es den [Android-Lauf](.github/workflows/android-start.yml) auf dem öffentlichen CI-Zweig. Die kurzzeitig verfügbaren Testpakete können noch Fehler enthalten. Für die Installation die oben verlinkte, geprüfte Vorschau verwenden. Den unveröffentlichten GitHub-Entwurf `build-<Nummer>` auf dem Commit des Mac-Builds anlegen und die Kandidatendatei als `Dementia.apk` hochladen. Für `previous` die letzte startfähige Vorschau und für `candidate` den Entwurf wählen. Nur bei einem Startabsturz wie in 3003 die betroffene Zwischenversion zusätzlich als `intermediate` angeben. Dann muss diese Version mit der Testnotiz auf dem Gerät abstürzen, bevor das Update getestet wird. Den Eintrag für spätere reguläre Updates wieder entfernen. Jeweils die GitHub-Datei-ID und die lokal berechnete SHA-256-Prüfsumme ohne Präfix in [.github/android-test.json](.github/android-test.json) eintragen und auf `ci/macos-tranche-1-5` übertragen. Nur der getrennte Downloadjob benötigt Schreibrechte, um den Entwurf zu lesen. Der eigentliche Test läuft mit Leserechten.

Nach dem erfolgreichen Lauf `gh run download <Laufnummer> -n android-start -D artifacts/Tranche-3-Build-<Nummer>` ausführen. Die Freigabe ergänzt die übrigen Pakete im selben Entwurf. Die bisherigen GitHub-Links unter `releases/latest/download` wechseln erst mit der gemeinsamen Veröffentlichung.

### iPhone und iPad

Auf einem Apple-Silicon-Mac mit Xcode 26, XcodeGen und den [Web-Bauvoraussetzungen](#start-im-browser) im Projektverzeichnis ausführen.

```sh
rustup target add aarch64-apple-ios aarch64-apple-ios-sim
bash scripts/build-ios.sh simulator
bash scripts/build-ios.sh device
```

Der [iOS-Bau](scripts/build-ios.sh) bindet den Rust-Kern und dieselbe Oberfläche wie auf den übrigen Geräten ein. Das erzeugte Projekt `src-tauri/ios/Dementia.xcodeproj` lässt sich mit dem eigenen Entwicklungsteam in Xcode signieren. Nach Änderungen am Rust- oder Web-Code das Skript für das Ziel erneut ausführen. Die Geräte-IPA der Vorschau enthält kein persönliches Provisioning-Profil.

Der [iOS-Workflow](.github/workflows/ios.yml) prüft Gerätepaket und Simulator getrennt. Der [Starttest](scripts/test-ios.sh) schreibt eine lokale Notiz in einem neuen Simulator, beendet die App und prüft beim Neustart den Text und die beiden unveränderten verschlüsselten Dateien. `bash scripts/check-ios.sh` ergänzt die WebKit- und Abgleichstests mit simulierten Systemdialogen. Die [Geräteabnahme](referenzen/iOS-Pruefstand.md) auf einem echten iPhone und iPad steht aus.

### Aufnahmerechte auf dem Mac

Die [Mac-Konfiguration](src-tauri/tauri.macos.conf.json) bindet die [Aufnahmerechte](src-tauri/Entitlements.plist) in die Signatur ein. Die [Info.plist](src-tauri/Info.plist) enthält die Texte der Systemabfragen. Der [Mac-Test](scripts/test-macos.sh) prüft beide Texte und liest mit `codesign` die Kamera- und Audioeingangsrechte direkt aus der signierten App. Der [native Auswahltest](tests/mac-camera.m) prüft sechs Reihenfolgen mit einer internen und zwei simulierten USB-Kameras. Die [Oberflächentests](tests/mac-camera.spec.ts) prüfen Einfügen, Wiederholen, Abbrechen und den Fehlerfall ohne eingebaute Kamera. Die endgültige Prüfung der installierten App mit Bild und Ton bleibt Teil der Geräteprüfung.

### Einzelne geprüfte Builds bereitstellen

Ein Buildauftrag umfasst Android, iOS, macOS, Windows und Web mit derselben Buildnummer, sofern der Auftrag nicht ausdrücklich einzelne Plattformen vorgibt. Geprüfte Pakete können nacheinander erscheinen. Zum Abschluss alle fünf Downloads und die laufende Web-App mit `node tests/downloads.mjs <Buildnummer>` prüfen. Bei jeder Buildmeldung ausschließlich die [feste Downloadseite](AGENTS.md) verlinken und die dort geprüfte Buildnummer je Plattform angeben.

Für freigegebene Testpakete die [feste Downloadseite](https://ebeneezer.github.io/dementia/) verwenden. Das Werkzeug [publish_downloads.py](scripts/publish_downloads.py) übernimmt Android nach dem Update-Test im Emulator, iOS nach der Prüfung von ARM64-IPA und Simulator, Mac nach dem erfolgreichen App-Test und Windows aus der geprüften Windows-Vorschau. Beim Webpaket prüft es die Offline-Dateiliste und den Wechsel vom letzten gemeinsamen Build mit einer lokalen Testnotiz. Die Browserprüfungen des neuen Builds vorab ausführen. Die folgenden Aufrufe sind unabhängig voneinander möglich.

```sh
source .android.local
python3 -B scripts/publish_downloads.py --android-run "$ANDROID_RUN" "$BUILD_DIR/Dementia.apk"
python3 -B scripts/publish_downloads.py --ios-run "$IOS_RUN"
python3 -B scripts/publish_downloads.py --mac-run "$MAC_RUN"
python3 -B scripts/publish_downloads.py --windows
python3 -B scripts/publish_downloads.py --web "$BUILD_DIR"
```

Der Web-Befehl aktualisiert auf Dev auch die laufende Web-App aus dem geprüften ZIP. Er behält ältere Module für geöffnete Tabs, prüft die Startseite und alle Webdateien über HTTPS und öffnet die App in einem getrennten Chromium-Profil. Dabei müssen die angezeigte Buildnummer und eine lokale Testnotiz auch nach einem Offline-Neustart stimmen. Bei einem Fehler wird der Austausch der Webdateien zurückgenommen. Die Abschlussprüfung mit `node tests/downloads.mjs` vergleicht auf Dev die laufende App erneut mit dem Web-Build der Downloadseite. Bei unterschiedlichen Plattformständen entfällt das Argument für die gemeinsame Buildnummer.

Zur Übernahme im bereits geöffneten Browser die Web-App online neu laden, auf **Update bereit** warten und alle Dementia-Tabs sowie installierten Web-App-Fenster schließen. Die App über die bisherige Adresse im selben Browserprofil erneut öffnen. Die Websitedaten enthalten die lokalen Notizen und Schlüssel und müssen erhalten bleiben.

Die Nummern stammen aus den jeweiligen GitHub-Actions-Läufen. Für Android ab 4002 muss der Test auch den nativen Sperrdialog nachweisen. Der Veröffentlichungsbefehl lädt jedes Paket unter einem neuen Namen in den separaten GitHub-Bereich `builds` und vergleicht den öffentlichen Download byteweise mit der geprüften Datei. Erst dann aktualisiert er `builds.json` im Zweig `gh-pages`. Ein älterer Lauf kann einen neueren Stand nicht zurücksetzen. Bei abweichendem Inhalt derselben Nummer wird die Veröffentlichung abgebrochen. Auf der Seite muss die erwartete Nummer sichtbar sein, bevor ein Build gemeldet wird. Bei verzögerter Bereitstellung lässt sich derselbe Aufruf wiederholen. Die [Seitenvorlage](downloads/index.html) wird nur bei Änderungen an der Oberfläche als `index.html` nach `gh-pages` übernommen. Beim Austausch der Vorlage die aktuelle Buildliste behalten.

### Gemeinsame Veröffentlichung auf GitHub und Dev

Die gemeinsame Freigabe aktualisiert auch die feste Downloadseite. In einem getrennten Build-Verzeichnis bauen, da die laufende Vorschau aus `dist/` und `artifacts/` liest. Für den geprüften Programmstand alle Pakete, das entpackte Webpaket in `web/` und das Protokoll des passenden Mac-Laufs in `mac-build.log` zusammen ablegen. Die Versionsnummern von Tauri, npm und Cargo müssen übereinstimmen.

Für eine gemeinsame GitHub-Veröffentlichung den geprüften Windows-Installer in `windows/Dementia-Windows-x64.exe` unterhalb des Build-Verzeichnisses ablegen. Mit `--windows` prüft das Werkzeug Version, abgeschlossenen Installationstest, gemeinsamen Quellstand und Prüfsumme gegen die separate Windows-Vorschau.

Nach der Abnahme mit gesetztem `ANDROID_HOME` und angemeldeter GitHub-CLI (`gh`) auf Dev beispielsweise `python3 scripts/publish-preview.py artifacts/T36-Build-3009 --windows` aufrufen. Das Werkzeug prüft die Pakete vor dem Austausch, gleicht danach die Startseite, alle Webdateien und beide Downloads per HTTPS ab und stellt bei einer Abweichung die vorherigen Dateien wieder her. Zum Schluss das Update im bestehenden Browserprofil mit einer Testnotiz und einem Offline-Start prüfen. Die installierten Apps per Update ersetzen.

[Die GitHub-Veröffentlichung](scripts/github_preview.py) lädt die Pakete unter gleichbleibenden Namen mit SHA-256-Prüfsummen in einen Entwurf für `build-<Nummer>`. Die Commit-ID stammt aus dem Mac-Protokoll. Erst nach der Prüfung aller Dateien und der Dev-Vorschau wird der Release als „Latest“ veröffentlicht. Der Titel kennzeichnet die Vorschau. Die [festen GitHub-Links](https://docs.github.com/en/repositories/releasing-projects-on-github/linking-to-releases) folgen diesem Release. Der nächste Build benötigt eine höhere Nummer.

### Mac-Vorschau installieren

Auf einem Mac mit Apple Silicon auf der [festen Downloadseite](https://ebeneezer.github.io/dementia/) **Mac** wählen und das ZIP entpacken. Die Buildnummer steht auf der Seite und im Dateinamen. Eine offene Vorversion beenden, `Dementia.app` nach „Programme“ ziehen und dort öffnen. Xcode wird nur zum Bauen benötigt. Für die nicht notarisierte Vorschau kann beim ersten Öffnen eine Bestätigung erforderlich sein. Hierzu die [Hinweise von Apple](https://support.apple.com/de-de/102445) beachten.

Für das Mac-Symbol verwendet [die macOS-Konfiguration](src-tauri/tauri.macos.conf.json) ab Build 1010 zusätzlich ein [Icon-Composer-Dokument](src-tauri/icons/Dementia.icon/icon.json). Die Papiergrafik ist eine unveränderte Kopie der 1024-Pixel-Vorlage aus `assets/`. Xcode 26 kompiliert die Ebenen in `Assets.car`. Das klassische `icon.icns` bleibt für ältere Systeme im Paket.

### macOS über GitHub Actions

Der [Workflow](.github/workflows/macos.yml) baut für Apple Silicon auf einem macOS-Runner mit Xcode. Änderungen am Programm auf `ci/macos-tranche-1-5` lösen den Lauf aus. Der Runner prüft den Rust-Kern und die Signatur, startet die App mit einem leeren Profil und prüft, ob der Schlüsselbund-Eintrag und die erste verschlüsselte Ordnerdatei angelegt werden. Beim zweiten Start prüft er, ob die App den lokalen Bestand erneut öffnet und die Ordnerdatei unverändert bleibt. Der Runner prüft außerdem den Scanner und die Texterkennung im WebKit-Browser. Das Artefakt enthält `Dementia-Mac.zip` mit der fertigen App. Der Testbuild ist ad hoc signiert und hat keine Apple-Notarisierung.

### Developer ID und Notarisierung für den Direktdownload

Für den Direktdownload als ZIP ist ein gültiges Zertifikat **Developer ID Application** mit privatem Schlüssel erforderlich. Die aktuelle [Generation G2](https://developer.apple.com/help/account/certificates/replace-developer-id-certificates) hat eine Laufzeit von einem Jahr. Die [Zertifikatsanforderung](https://developer.apple.com/help/account/certificates/create-a-certificate-signing-request/) wird dort erzeugt, wo der neue private Schlüssel verbleiben soll. Nur die Anforderung wird bei [Apple](https://developer.apple.com/help/account/certificates/create-developer-id-certificates/) eingereicht. Der private Schlüssel und die Zugangsdaten gehören weder in das Repository noch in ein Downloadpaket.

Das [Signierskript](scripts/sign-macos.sh) benötigt auf dem Mac mit Xcode eine gültige Identität im Schlüsselbund und ein Profil für [Apples Notarisierungsdienst](https://developer.apple.com/documentation/security/customizing-the-notarization-workflow/). Das Profil mit `xcrun notarytool store-credentials Dementia` interaktiv anlegen. Bei Anmeldung mit dem Apple Account ein [app-spezifisches Passwort](https://support.apple.com/de-de/102654) verwenden. Team-ID und Profilname werden beim Aufruf übergeben.

```sh
mkdir -p artifacts/signed
APPLE_TEAM_ID=TEAMID1234 NOTARY_PROFILE=Dementia bash scripts/sign-macos.sh \
  target/release/bundle/macos/Dementia.app artifacts/signed
```

`TEAMID1234` durch die eigene Team-ID ersetzen. Der Aufruf signiert eine Kopie der geprüften App mit Zeitstempel und Hardened Runtime und sendet sie an Apple. Erst nach Annahme, Anheften und Prüfen des Tickets sowie erfolgreicher Gatekeeper-Prüfung ersetzt das Skript `artifacts/signed/Dementia-Mac.zip`. Die installierte App und der lokale Notizbestand bleiben unberührt.

## Prüfungen

```sh
npx playwright install chromium
npm test
```

Auf Dev die [gemeinsame Veröffentlichung](#gemeinsame-veröffentlichung-auf-dev) beachten und den Testlauf in einem getrennten Build-Verzeichnis starten.

Der Lauf prüft den Rust-Kern, baut die Web-App, tauscht eine verschlüsselte Testnotiz zwischen nativem Rust und WebAssembly aus und testet die Oberfläche in Chromium. `cargo test` im Projektstamm führt nur die Tests des Kerns aus.

Unter Linux mit unprivilegierten Benutzernamensräumen führt `bash scripts/test-disk-full.sh` zusätzlich den Speicherplatztest auf einem eigenen temporären 1-MiB-Dateisystem aus.

## Lokale Daten

Der [Rust-Kern](crates/core/src/lib.rs) verschlüsselt Ordner und Notizen einzeln mit AES-256-GCM. Der sichtbare Titel liegt im verschlüsselten Bestand außerhalb der zusätzlichen Sperre des Eintrags. Vorschau und Volltextsuche setzen das Entsperren voraus. Notiz- und Ordnerkennungen sind UUIDs. Aufeinanderfolgende Zeilen derselben Listenart bilden eine Liste.

Im Web liegen verschlüsselte Datensätze, der eingepackte Datenschlüssel und ein nicht exportierbarer Web-Crypto-Schlüssel im selben Browserprofil. Code, der unter derselben Herkunft ausgeführt wird, kann die Daten über dieses Profil öffnen. Die native App verwendet den Systemschlüsselspeicher und schreibt die verschlüsselten Dateien im lokalen App-Verzeichnis. Geräte-, Ordner- und Notizsperren sind eigene Schutzmechanismen.
