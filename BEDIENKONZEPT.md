# Dementia – Bedienkonzept

## Oberstes Projektziel

**Dementia soll das Bedienerlebnis von Apple Notizen 1:1 nachbilden.** Wer Apple Notizen kennt, soll Dementia aus dem Gedächtnis bedienen können. Dieses Ziel hat Vorrang vor zusätzlichen Funktionen, der Wiederverwendung von Code und der Wahl von Sprache und Framework.

| Dementia | Verbindliche Referenz | Geplant für |
|---|---|---|
| Web-App | Je nach Fensterbreite und Eingabegerät die Mac- oder iPhone-Ansicht | Meilenstein 1 |
| macOS-Desktop-App | Apple Notizen auf dem Mac | Meilenstein 1 |
| Android-App | Apple Notizen auf dem iPhone | Meilenstein 1 |
| Linux-Desktop-App | Apple Notizen auf dem Mac | Später |

Der Vergleich umfasst die Anordnung und Größe der Bedienelemente, Typografie, Abstände und den Zeitpunkt, zu dem Werkzeuge erscheinen oder verschwinden. Ebenso wichtig sind Gesten, Tastenkürzel, Übergänge, Reaktionszeiten und der Zustand nach jedem Schritt. Wo steht der Cursor? Was bleibt markiert? Wohin führt „Zurück“?

Eigene Funktionen müssen sich in diese Abläufe einfügen. Sie dürfen weder einen zusätzlichen Handgriff erzwingen noch vertraute Bedienelemente verdrängen. Widerspricht eine Beschreibung in diesem Dokument dem beobachteten Verhalten von Apple Notizen, gilt für den gemeinsamen Funktionsumfang die Referenz.

Die [Clientarchitektur](ARCHITEKTUR.md) beschreibt den gemeinsamen Editor und die Anbindung an die Plattformen. Die Reihenfolge der Umsetzung steht im [Implementierungsplan](IMPLEMENTIERUNGSPLAN.md). Das [Kanban](dementia.kanban) enthält auch Ideen, über deren Umsetzung später entschieden wird.

## Sprache der Oberfläche

Die installierten Apps folgen der Sprachvorgabe des Betriebssystems für Dementia. Die Web-App verwendet die Sprachreihenfolge des Browsers. Ohne Einrichtungsdialog wählt jeder Client die erste verfügbare Übersetzung, möglichst in der passenden regionalen Variante. Ist keine der bevorzugten Sprachen verfügbar, ist Englisch als Ersatz vorgesehen.

Nach einer Änderung gilt die neue Vorgabe spätestens beim nächsten Öffnen. Menüs, Hinweise, Fehlermeldungen, Datumsgruppen und Beschriftungen für die Sprachausgabe folgen der gewählten Sprache. Datum, Uhrzeit und Zahlen berücksichtigen die regionalen Vorgaben. Die Sprachwahl bleibt lokal. Notiztexte, selbst vergebene Namen und Anhänge bleiben unverändert.

## Öffnen und schreiben

Auf dem Desktop stehen Ordner, Notizenliste und geöffnete Notiz nebeneinander. Wechselt der Fokus von der Liste in den Editor, bleibt die Notiz ausgewählt. In der [Mac-Referenz](APPLE-NOTIZEN-VERGLEICH.md) wechselt die Markierung dabei von Blau zu Grau. Im leeren Ordner sind die Bearbeitungswerkzeuge deaktiviert.

Auf dem Telefon startet Dementia in der obersten Ordnerübersicht. Von dort führt der Weg über die Notizenliste zur Notiz. Beim Zurückgehen bleibt die Position in der Liste erhalten.

Ab Build 3002 grenzt das Suchfeld in der Ordnerübersicht die Liste auf Hauptordner mit passenden Notizen ein. Die Trefferzahl umfasst Unterordner. Erst beim Öffnen eines Hauptordners erscheinen die passenden Notizen des gesamten Zweigs mit ihrem Ordnerpfad. Beim Zurückgehen bleibt die Suche aktiv. Leeren des Suchfelds stellt die normale Ordneransicht und die ungefilterte Notizenliste wieder her. Zuvor eingeklappte Ordner bleiben eingeklappt.

Eine neue Notiz öffnet sich im aktuellen Ordner mit aktivem Cursor. Die erste Zeile dient als Titel. Nach der Eingabetaste folgt Fließtext. Titel und Vorschau in der Liste aktualisieren sich beim Schreiben. Dementia speichert automatisch. Die Werkzeugleiste bietet direkten Zugriff auf Format, Checkliste, Tabelle und Anhänge. Weitere Optionen erscheinen dort, wo sie gebraucht werden.

## Anhangsvorschau

**Listenoptionen → Anhänge → Klein / Groß** gilt ab Build 3003 für alle Notizen des jeweiligen Geräts. Die Wahl verändert weder die Notiz noch das Original. Ein großes Bild oder PDF passt in die verfügbare Fläche. Beim Drehen des Telefons bleibt der Editor einspaltig.

Die geöffnete Vorschau zeigt oben Dateinamen und Größe. Erst der Stift öffnet die Tastatur. Unten stehen gelbe Symbole für Teilen oder Sichern und für Entfernen. Bei mehrseitigen PDF befinden sich die Seitenpfeile dazwischen. Unter Android bietet **Teilen** die beiden Wege **Mit anderer App teilen** und **Auf Gerät sichern**. Das Entfernen muss bestätigt werden.

Zwei Finger vergrößern und verkleinern die Ansicht. Mit einem Finger verschiebt man den Ausschnitt. Beim Drehen bleibt die Vergrößerung relativ zur eingepassten Seite erhalten. Das Rahmensymbol zeigt wieder die ganze Seite.

## Text bearbeiten

| Aktion | Erwartetes Verhalten |
|---|---|
| **Aa** öffnen | Am Desktop öffnet sich ein kompaktes Menü, am Telefon die Formatleiste bei der Tastatur. Die aktuelle Auswahl bleibt bestehen. |
| Absatz gestalten | Titel, Überschrift, Unterüberschrift, Fließtext, Festbreitenschrift und Zitat stehen zur Wahl. Abschnitte unter Überschriften lassen sich ein- und ausklappen. |
| Schrift ändern | Fett, kursiv, unterstrichen und durchgestrichen sind direkt erreichbar und kombinierbar. Unter **Schrift** stehen Schriftart, Größe und Textfarbe zur Wahl. |
| Text hervorheben | Text auswählen und den Textmarker antippen. Der Farbkreis daneben öffnet die Farbauswahl. Das Entfernen der Hervorhebung lässt die übrige Formatierung bestehen. |
| Liste beginnen | Punkte, Striche, Nummerierung oder Checkliste wählen. Am Absatzanfang starten auch `*`, `-` oder `1.` mit anschließendem Leerzeichen eine Liste. |
| Liste fortsetzen | Eingabe erzeugt den nächsten Eintrag. Eingabe im leeren Eintrag beendet die Liste. Tab und Umschalt+Tab ändern die Ebene. Auf dem Telefon gibt es dafür Einzugstasten. |
| Tabelle einfügen | Die Tabelle erscheint mit zwei Zeilen und zwei Spalten an der Cursorposition. Tab und Pfeiltasten wechseln die Zelle. |
| Tabelle bearbeiten | Nur in der aktiven Tabelle erscheinen Griffe links und oben. Darüber lassen sich Zeilen und Spalten ergänzen, verschieben und löschen. |

## Papier pro Notiz

Über **… → Papier** lassen sich Papierfarbe und Lineatur für die geöffnete Notiz unabhängig voneinander wählen. Kleine Papiermuster zeigen die Kombination vorab. Die Wahl gilt nur für diese Notiz und bleibt beim Gerätewechsel erhalten.

Für die erste Auswahl sind folgende Varianten vorgeschlagen.

- **Papierfarbe** – Systemstandard, Weiß, Creme, Hellgelb, Hellblau, Hellgrün und Rosa.
- **Lineatur** – blanko, liniert, kariert oder gepunktet. Nur bei einer Lineatur erscheint die Auswahl für den Abstand.

**Zurücksetzen** stellt das Standardpapier wieder her. Beim Papierwechsel bleiben Inhalt, Position der Handschrift, Originaldateien und die Farbmarkierung in der Notizenliste erhalten. Text und Lineatur müssen auch im Dunkelmodus gut lesbar sein.

## Ordner, Farben und Sperren

Ordner können Unterordner enthalten. Ein Rechtsklick oder langes Drücken öffnet das Kontextmenü einer Notiz oder eines Ordners.

- **Farbe** markiert die Notiz oder den Ordner in der Liste. Die Markierung ist unabhängig von Papierfarbe, Textfarbe und Textmarker im Editor.
- **Sperren** schützt eine Notiz oder einen Ordner einschließlich aller Unterordner und Anhänge. Im Menü der Notiz steht **Notiz sperren** unter **Anheften**. Die Listenoptionen enthalten **Ordner sperren**.
- **Entsperren** öffnet den Eintrag mit seinem Passwort. Bei der Eingabe lässt sich die Systemfreigabe für diese Sperre auf diesem Gerät aktivieren oder deaktivieren. Bei Abbruch bleibt die Passworteingabe verfügbar. Eine separat gesperrte Notiz bleibt beim Öffnen ihres Ordners geschlossen.
- **Jetzt sperren** schließt alle geöffneten Sperren auf diesem Gerät. In [Build 4000](referenzen/Tranche-4-Pruefstand.md) geschieht das auch beim Ausblenden der Seite und nach fünf Minuten ohne Eingabe. Titel, Dateivorschauen, Suchtreffer und der zuletzt bearbeitete Inhalt bleiben verborgen.
- **Sperre entfernen …** erfordert das Passwort. Die Änderung erreicht die übrigen Geräte beim nächsten Abgleich.

## Sicherung des gesamten Bestands

**Listenoptionen → Sicherung erstellen …** ist ausschließlich bei **Abgeglichen** verfügbar. Bei einem anderen Status sind der Menüeintrag und im geöffneten Dialog **Sichern** ausgegraut. Nach erneutem vollständigem Abgleich werden sie wieder aktiv. Die mit einem eigenen Passwort geschützte Kopie enthält Ordner, Notizen, Originaldateien und den Papierkorb. **Sicherung wiederherstellen …** prüft die Kopie vor der Bestätigung und benötigt einen leeren, unverbundenen Bestand.

Eine einzelne geöffnete Notiz lässt sich über **Notizoptionen** auch offline als Markdown oder PDF exportieren. Diese Dateien sind unverschlüsselt.

## Dateien und Scans

Jede Datei lässt sich in eine Notiz einfügen. Für unterstützte Formate erscheinen Vorschauen direkt im Text. Alle weiteren Formate erhalten eine Dateikarte mit Name, Größe und einer Möglichkeit zum Öffnen oder Speichern. Das Original bleibt erhalten.

**Mit Maus oder Trackpad.** Ab Build 3008 markiert ein gelber Rahmen die gesamte geöffnete Notiz als Ablageziel. Die Schreibposition bleibt beim Wechsel in den Finder oder Explorer erhalten. Eine oder mehrere Dateien lassen sich über dem Datum, am Rand, im Text oder auf einer freien Fläche ablegen. Die Originale erscheinen in der übergebenen Reihenfolge an der Schreibposition, auch in einer Tabellenzelle. Einmal **Rückgängig** entfernt die Gruppe. Im Papierkorb ist die Ablage gesperrt. Textauswahl und das Verschieben von Notizen und Ordnern bleiben unverändert.

**Mac-App.** Nach der Wahl einer Aufnahmefunktion öffnet sich die Vorschau an der Büroklammer. Die Notiz bleibt ohne Abdunklung sichtbar. Der gelbe Strich markiert die Einfügestelle. Nur die eingebaute Kamera liefert das Bild, auch bei angeschlossenen USB-Kameras. **Einfügen** übernimmt die geprüfte Aufnahme. Escape oder ein Klick außerhalb der Vorschau bricht ab und bringt den Fokus zurück in die Notiz. Vorhandene Bilder und Dateien können Sie auch ohne eingebaute Kamera anhängen.

Auf dem Telefon öffnet **Anhängen → Dokument scannen** die Kamera. Dementia erkennt die Seitenränder und korrigiert die Perspektive. Nach weiteren Aufnahmen fügt **Sichern** alle Seiten als ein Dokument an der Cursorposition ein.

Die Texterkennung für Druck- und Handschrift läuft lokal im Hintergrund. Sie soll auch gemischte Sprachen ohne manuelle Auswahl erkennen. Erkannter Text lässt sich im Scan markieren, kopieren und über die Notizsuche finden. Die Erkennungsqualität ist je Schrift und Sprache an echten Aufnahmen zu prüfen.

### Vom Smartphone einfügen

Öffnen Sie auf dem verbundenen Telefon dieselbe Notiz, tippen Sie an die gewünschte Stelle und fügen Sie die Aufnahme dort ein. Die anderen Geräte erhalten die Änderung beim Abgleich.

**Option D-26 im Backlog.** Der folgende Entwurf würde die Einfügestelle bereits am Rechner festlegen. Die Mac-App in Build 3007 steuert keine Kamera eines anderen Geräts.

1. In der Desktop- oder Web-App öffnet **Vom Smartphone einfügen** im Kontextmenü oder unter **Anhängen** die Auswahl. Zur Wahl stehen **Dokument scannen**, **Foto aufnehmen**, **Video aufnehmen**, **Sprache aufnehmen** und **Unterschreiben**.
2. Dementia merkt sich die Notiz und die Einfügestelle. Nur wenn mehrere autorisierte Smartphones verfügbar sind, erscheint eine Geräteauswahl.
3. Ein Tipp auf die Benachrichtigung öffnet auf Android die passende Funktion. Die Benachrichtigung enthält weder Titel noch Inhalt der Notiz. Bei deaktivierten Benachrichtigungen erscheint die Anfrage beim Öffnen von Dementia.
4. **Einfügen** am Smartphone bestätigt die Aufnahme. Sie erscheint an der vorgemerkten Stelle, auch wenn inzwischen an anderer Stelle weitergeschrieben wurde oder eine andere Notiz geöffnet ist. Der aktuelle Cursor bleibt an seinem Platz.

Die Übertragung läuft Ende-zu-Ende-verschlüsselt über die Dementia Cloud. Beide Geräte müssen für dasselbe Konto autorisiert sein. Sie können unterschiedliche Netze nutzen und brauchen keine Bluetooth-Kopplung.

Bei Abbruch bleibt die Notiz unverändert. Ist die Einfügestelle inzwischen entfallen, bietet Dementia die Wahl einer neuen Stelle an. Eine gesperrte Zielnotiz muss vor dem Einfügen wieder entsperrt werden.

## Notizen importieren

Über **Notizen importieren** öffnet sich die Auswahl **Apple Notizen** oder **Microsoft OneNote**. Dementia zeigt nur die Schritte für die gewählte Quelle. Der Import ist eine einmalige Kopie. Die Originale bleiben unverändert.

### Apple Notizen

**Datenkopie öffnen** funktioniert ohne Mac. Wer noch keine Kopie hat, gelangt über **Bei Apple anfordern** zu [Daten und Datenschutz](https://privacy.apple.com/). Dort lässt sich eine [Kopie der iCloud-Notizen](https://support.apple.com/de-de/102208) anfordern, sofern die Kontoeinstellungen es zulassen. Sobald Apple die Daten bereitstellt, wählt der Benutzer das heruntergeladene Archiv in Dementia aus.

Bei deaktiviertem Webzugriff fehlen die iCloud-Notizen in der [Datenkopie](https://support.apple.com/de-de/102630). Bei erweitertem Datenschutz kann Apple auch mit Webzugriff keine Kopie der Ende-zu-Ende-verschlüsselten Notizen bereitstellen. Als Alternative ist ein lokaler Importhelfer für den Mac vorgesehen, auch für ausschließlich dort gespeicherte Notizen. Einzelne [Markdown-Exporte](https://support.apple.com/de-de/guide/notes/not201900c07/mac) lassen sich als bearbeitbare Notizen öffnen.

Ein direkter Import aus einer angemeldeten Sitzung auf iCloud.com bleibt eine Prüfoption. [Apple bietet dafür keine öffentliche Notizen-Schnittstelle](https://developer.apple.com/forums/thread/813810). Dementia fragt weder das Apple-Passwort noch Bestätigungscodes ab und verlangt keine Abschaltung des erweiterten Datenschutzes.

### Microsoft OneNote

**Bei Microsoft anmelden** öffnet die Anmeldung bei Microsoft. Dementia fordert [Lesezugriff](https://learn.microsoft.com/en-us/graph/api/page-get?view=graph-rest-1.0) an. Anschließend lassen sich alle verfügbaren Notizbücher oder einzelne Abschnitte auswählen. Bei Firmen- und Schulkonten kann eine Freigabe durch die Organisation erforderlich sein.

In der Vorschau ist beim ersten Import ein neuer Hauptordner **OneNote** vorgesehen. Sein Name ist frei wählbar. Als **Zielordner** lässt sich auch ein vorhandener privater Ordner oder ausdrücklich die **Oberste Ebene** auswählen. Geteilte, gesperrte und gelöschte Ordner sind als Ziel ausgeschlossen.

Unter dem gewählten Ziel legt Dementia die Notizbücher, Abschnittsgruppen und Abschnitte als Ordner an. Die Seiten werden zu bearbeitbaren Notizen mit [Bildern und eingebetteten Dateien](https://learn.microsoft.com/en-us/graph/onenote-get-content). **Dateien öffnen …** liest lokale Abschnitte (`.one`) und Notizbücher (`.onepkg`) ohne Microsoft-Anmeldung. Mehrere Dateien erscheinen zusammen in einer Vorschau mit einem gemeinsamen Zielordner. Über **Zurück** lassen sich einzelne Abschnitte abwählen. Die Inhaltsverzeichnisse (`.onetoc2`) werden übersprungen. Eine unlesbare Datei wird mit Namen angezeigt und blockiert die übrigen Abschnitte nicht.

Beim erneuten Import schlägt Dementia ein bereits verwendetes Ziel vor, sofern die Ordnerstruktur noch erkennbar ist. Ein anderes Ziel gilt nur für neue Seiten. Bereits importierte Kopien bleiben an ihrem aktuellen Ort und behalten ihre Änderungen. Gelöschte Kopien werden übersprungen.

### Vorschau und Ergebnis

Vor **Importieren** zeigt Dementia die gefundene Ordnerstruktur, die Anzahl der Notizen und eine Vorschau. Formatierungen, Tabellen, Checklisten, Anhänge, Zeitangaben und interne Links sollen erhalten bleiben, soweit die Quelle sie liefert. Besonders zu prüfen sind Handschrift und frei platzierte Inhalte auf OneNote-Seiten.

Die Verarbeitung erfolgt auf dem Gerät. Vor der Synchronisation verschlüsselt Dementia die importierten Inhalte. Unterbrochene Importe lassen sich fortsetzen. Bereits übernommene, unveränderte Notizen werden übersprungen. Erkannte Lücken, gesperrte Inhalte und fehlende Anhänge erscheinen im Ergebnis mit der Option **Erneut versuchen**. Was die Quelle vollständig ausblendet, kann Dementia nicht zählen.

### Technische Grundlage

Der [Obsidian Importer](https://github.com/obsidianmd/obsidian-importer) ist als Grundlage für den Importassistenten eingeplant. Wir übernehmen geeignete Teile der Importlogik für Apple Notizen auf dem Mac und für Microsoft OneNote und passen sie an das Dokumentformat von Dementia an. Der Import soll ohne installierte Obsidian-App funktionieren.

Der Import der Apple-Datenkopie ohne Mac bleibt ein eigener Entwicklungsweg. Für jeden Importweg prüfen wir anhand von Beispieldaten, ob Ordnerstruktur, Anhänge und Formatierungen erhalten bleiben und ob ein zweiter Import Duplikate erzeugt.

## Gerätewechsel und Abgleich

Die Dementia Cloud synchronisiert Änderungen zentral und Ende-zu-Ende-verschlüsselt. Das gilt auch für Anhänge, erkannte Texte, Farbmarkierungen und geschützte Inhalte. Die Geräte können lokal verfügbare Notizen offline bearbeiten. Sobald die Verbindung zurückkehrt, läuft der Abgleich automatisch weiter.

Textänderungen haben Vorrang vor großen Anhängen. Bei aktiven Apps und guter Verbindung soll neuer Text binnen einer Sekunde auf dem anderen Gerät erscheinen. Eingehende Änderungen dürfen die laufende Eingabe, Auswahl und Leseposition nicht unterbrechen.

## Notizen und Ordner teilen

**D-30 · Tranche 3.6 auf Mac, Android und im Web.** Die Notiz erhält ein gelbes Teilen-Symbol in der Werkzeugleiste. In der Notizenliste und in der Ordneransicht führen Rechtsklick oder langes Drücken zu **Notiz teilen** bzw. **Ordner teilen**. Die Ordneroptionen bieten denselben Zugang. Die [Bedienreferenz](APPLE-NOTIZEN-VERGLEICH.md#zusammenarbeit-und-systemfunktionen) beschreibt die Unterschiede zur Kopie.

- **Person einladen** öffnet das Original einschließlich der zugehörigen Anhänge. Vorgeschlagene Voreinstellung ist **Nur ansehen**. **Bearbeiten** wird gesondert erlaubt. Auch mit Leserecht sind spätere Änderungen sichtbar. Eine Einladung gilt nur für den gewählten Inhalt. Eine Gerätefreigabe würde dagegen den gesamten eigenen Bestand öffnen.
- **Kopie senden** gibt bei einer einzelnen Notiz einen festen Stand weiter. Wer eine Kopie erhält, bekommt keine späteren Änderungen. Bereits übergebene Kopien können nicht zurückgerufen werden.
- **Ordner teilen** umfasst Unterordner sowie vorhandene und später hinzugefügte Notizen. Vor dem Verschieben in einen geteilten Ordner auf den erweiterten Empfängerkreis hinweisen. Gesperrte Notizen und Ordner mit gesperrten Inhalten von der Zusammenarbeit ausschließen.
- **Geteilte Notiz verwalten** bzw. **Geteilten Ordner verwalten** zeigt den Eigentümer, offene Einladungen und die Rechte jeder Person. Dort lassen sich **Einladung widerrufen**, **Zugriff entziehen** und **Nicht mehr teilen** unterscheiden. Bei geerbten Rechten führt der Befehl zum freigegebenen Hauptordner. Der Eigentümer behält sein Original. Eingeladene Personen können die Freigabe selbst verlassen.

**Prüffall für den Widerruf.** Eine Person liest, eine zweite bearbeitet. Der Eigentümer entzieht der ersten Person den Zugriff, während eines ihrer Geräte offline ist. Ab bestätigtem Entzug muss der Dienst neue Zugriffe über diese Freigabe ablehnen. Beim Wiederverbinden darf der Client keine ausstehenden Änderungen mehr übertragen. Nach bestätigtem Entzug entfernt er den geteilten Inhalt aus Editor, Ordnerliste, Suche, Vorschauen und lokalem Speicher, soweit keine weiteren Rechte bestehen. Ein Netzausfall allein ist kein Entzug. Die zweite Person behält ihren Zugriff. Nach Beendigung für alle bleibt das Original beim Eigentümer. Eine sofortige Löschung auf getrennten Geräten lässt sich nicht zusichern.

## Anbindung externer Anwendungen

Dementia erhält eine öffentlich dokumentierte, versionierte API für Anwendungen, Skripte und Automatisierungen. Sie ist unabhängig von Programmiersprache und Betriebssystem. Die Dokumentation soll Aufrufe, Datenformate, Berechtigungen und Fehlerfälle mit Beispielen beschreiben.

Jede Anwendung beginnt ohne Zugriff. Der Benutzer gibt gezielt Notizen, Ordner und Anhänge frei und vergibt Lese- und Schreibrechte getrennt. Er kann jede Freigabe jederzeit widerrufen. Die API muss Sperren respektieren und die Ende-zu-Ende-Verschlüsselung erhalten.

### Protokoll

- Die REST-API beginnt unter `/api/v1/` und verwendet HTTPS. Strukturierte Anfragen, Antworten und Fehler verwenden JSON in UTF-8. OpenAPI beschreibt die Schnittstelle maschinenlesbar.
- Dateien und Multimedia werden separat als verschlüsselte Binärdaten übertragen. Änderungen meldet Dementia über sichere WebSockets (WSS), ohne Notizinhalte offenzulegen.
- Für die Autorisierung ist OAuth 2.0 mit Authorization Code und PKCE vorgesehen. Die Freigabe der benötigten Schlüssel erfolgt getrennt davon. Erst der berechtigte Client entschlüsselt Titel, Inhalte und Anhänge.

### Beispiel für eine Anbindung

Das geplante Desktop-Utility in MR wird in MRMAC geschrieben und nutzt dieselbe API und dieselben Berechtigungen wie jede andere Anwendung. Dafür sind allgemeine asynchrone HTTP-Befehle über VM und Coprozessor sowie native JSON-Befehle vorgesehen. MRMAC soll JSON-Objekte und Listen direkt als Hashes und Arrays einlesen und wieder als JSON ausgeben können.

## Referenzen für den Bedienvergleich

- Apple Notizen auf dem Mac – [Text und Textmarker](https://support.apple.com/de-de/guide/notes/apd1955d3b21/mac), [Listen](https://support.apple.com/de-de/guide/notes/apd93c815aa0/mac) und [Tabellen](https://support.apple.com/de-de/guide/notes/apd0a136b9cc/mac)
- Apple Notizen auf dem iPhone – [Schreiben und Formatieren](https://support.apple.com/de-de/guide/iphone/iph1ac0b3a2/ios) und [Ordner und Gesten](https://support.apple.com/de-de/guide/iphone/ipha61270292/ios)
- Apple Notizen auf dem iPhone – [Linien und Raster](https://support.apple.com/de-de/guide/iphone/iph65637affe/27/ios/27)
