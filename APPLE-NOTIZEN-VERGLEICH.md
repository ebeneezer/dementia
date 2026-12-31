# Apple Notizen und Dementia im Vergleich

Bildschirmfotos von Apple Notizen dienen der Planung späterer Tranchen. Für jede Aufnahme halten wir Plattform, sichtbaren Zustand und Bezug zur jeweiligen Funktion fest. Rückmeldungen aus einem Praxistest ergänzen die Bildbeobachtung. Bei der Planung einer Tranche gleichen wir die passenden Referenzen mit Dementia ab. Ein Bildschirmfoto allein löst keine Änderung am laufenden Build aus.

## D-00 – Stand der Bedienreferenz

**Mac teilweise erfasst, iPhone offen.** Der [Skydive-Bericht vom 29. Dezember 2026](referenzen/Apple-Notizen-UX-Analyse.md) beschreibt Apple Notizen 4.13 (3146.141.6) auf Deutsch im Dunkelmodus mit iCloud. Die macOS-Version fehlt. Die Tabelle wertet die im Bericht mit **B** gekennzeichneten Beobachtungen aus. Die mit **V** markierten Vermutungen bleiben offen.

| Karte | Beobachtung auf dem Mac | Noch zu prüfen |
|---|---|---|
| D-01 · Neue Notiz | Im leeren Ordner steigt der Zähler. Die Einfügemarke steht links oben. Die erste Zeile erscheint groß und fett. Nach Drücken der Eingabetaste folgt Fließtext. Titel und Vorschau ändern sich beim Tippen (§ 2). | Stil der Anfangszeile festhalten. Beim Wechsel in die Liste prüfen, was mit einer leeren Notiz geschieht. |
| D-02 · Listen | Über **Aa** erscheint eine eingerückte Aufzählung. Eingabe im leeren Punkt setzt die Einfügemarke an den linken Absatzrand. Beim Abhaken rückte der erste Eintrag unter den noch offenen zweiten. Der Fokus blieb im Editor (§ 4). | Liste mit Bindestrich und Leerzeichen beginnen. Beim Abhaken die genaue Einfügeposition und die aktive Sortieroption erfassen. |
| D-03 · Textbearbeitung | Rechtsklick auf ein Wort wählt es aus. Der Wechsel zur Überschrift am Absatzende formatiert den ganzen Absatz und lässt den Cursor am Ende (§ 3). | Auswahl beim Ersetzen, Rückgängig, Einfügen und Autokorrektur nach jedem Schritt festhalten. |
| D-04 · Suche | Das leere Suchfeld zeigt Vorschläge. Der Toptreffer nennt den Ordner. Der Suchtext ist im Editor markiert (§ 7). | Nach erneutem Öffnen offline suchen. Aus der sichtbaren Vorschau lässt sich keine Aussage über dauerhafte Speicherung oder Sync ableiten. |
| D-05 · Navigation | Die ausgewählte Notiz ist bei Listenfokus blau, bei Editorfokus grau. Im leeren Ordner sind Bearbeitungswerkzeuge deaktiviert. Ein Unterordner lässt sich direkt in der Seitenleiste benennen, ein Hauptordner im Dialog (§§ 1, 2, 9). | Fokus, Auswahl und Scrollposition beim Rückweg vergleichen. Für die Übergänge fehlen Aufnahmen. |

Apple dokumentiert den [Listenstart per Tastatur](https://support.apple.com/de-de/guide/notes/apd93c815aa0/mac). [Anfangsstil, Datumsgruppen und automatische Sortierung erledigter Einträge](https://support.apple.com/de-de/guide/notes/apd97da26aed/mac) sind am Mac einstellbar. Für den Vergleich halten wir die jeweilige Einstellung fest. Die beobachtete Reihenfolge gilt für diesen Testfall.

### Nachprüfung am 30. Dezember 2026

Der Vergleich stützt sich auf den Mac-Bericht, die Aufnahmen und die Rückmeldung zur Datumsgruppierung. Die Gegenprobe lief in der Desktop-Webansicht mit Chromium und WebKit unter Linux. [Prüfstand und Geräteabnahme](referenzen/Tranche-1-Pruefstand.md) sind getrennt dokumentiert.

| Ablauf | Dementia 1011 | Gegenprobe mit 1012 |
|---|---|---|
| Nach Datum gruppieren | Bei Datumssortierung immer aktiv | Standard für alle Ordner und eigene Wahl pro Ordner. Bei Titelsortierung wie in der [Mac-Referenz](https://support.apple.com/de-de/guide/notes/apd000074a4e/mac) deaktiviert. |
| Unterordner anlegen | Modaler Dialog | Name direkt in der Seitenleiste ausgewählt. Eingabetaste bestätigt, Esc bricht ab. |
| Duplizieren | Fokus auf dem Dokumentfenster | Die erste Eingabe landet vor dem Titel der Kopie. |
| Notiz in Unterordner ziehen | Beide Notizen bleiben im Ausgangsordner | Genau eine Notiz wechselt den Ordner. Das Original bleibt ausgewählt. |
| Auf den Spaltengriff klicken | Auswahl und Menü gleichzeitig | Erster Klick wählt beide Zellen aus, zweiter öffnet das Menü. Die Touchbedienung bleibt bei einem Tippen. |

Offen sind die Vorschläge und Toptreffer der Suche sowie das Textkontextmenü mit Absatzstilen und Schrift. Bei simulierter Mac-Tastatur lösten ⇧⌘H und ⌥⌘T im Web weder Überschrift noch Tabelle aus. Die drei Listenkürzel funktionieren. Diese Prüfungen erlauben keine Aussage über native Systemmenüs. Die Galerie und weitere in den Aufnahmen sichtbare Funktionen bleiben Referenz für spätere Tranchen.

### D-06 bis D-09 · Gerätewechsel und Abgleich

Der Mac-Bericht belegt, dass sich Titel, Vorschau und Zähler ohne ausdrückliches Speichern ändern. Auch in Dementia 2006 laufen Bearbeitung und Empfang ohne manuellen Speicherschritt. Im [Einkaufstest](referenzen/Tranche-2-Pruefstand.md) erschien das Häkchen selbstständig auf den anderen Geräten. Auswahl, Einfügemarke, Leseposition und lokale Rückgängig-Schritte wurden im Browser separat geprüft. Der Apple-Bericht enthält keine Zeitmessung für den Datenaustausch und keine Prüfung konkurrierender Offline-Änderungen. Für diese Punkte lässt sich aus dem Bericht kein Gleichstand ableiten.

### Direktvergleich mit Skydive

Für D-00 führen wir den folgenden Auftrag auf dem Mac in Apple Notizen aus. Sobald die erste Dementia-Fassung vorliegt, wiederholen wir ihn in der macOS-App und im Desktop-Browser. Pro Durchlauf setzen wir für **[App]** genau einen Client ein. Die Ergebnisse des ersten Laufs bleiben Skydive beim zweiten verborgen.

> Arbeite in **[App]** ausschließlich mit einer neuen Testnotiz im Ordner „Dementia UX“. Halte Betriebssystem, App-Version, Fenstergröße, Darstellung sowie die sichtbaren Einstellungen für Anfangsstil und Checklisten fest. Ändere keine Einstellungen. Lass private Inhalte aus dem Protokoll heraus.
>
> 1. Schreibe „Einkauf Samstag“ und drücke die Eingabetaste.
> 2. Beginne mit Bindestrich und Leerzeichen eine Liste mit „Kaffee“ und „Milch“.
> 3. Ersetze „Kaffee“ durch „Tee“, mache die Änderung rückgängig und füge eine Kopie von „Milch“ als dritten Eintrag ein.
> 4. Beende die Liste im leeren Eintrag. Erstelle eine Checkliste mit „Brot“ und „Butter“. Hake „Brot“ ab.
> 5. Wechsle zur Notizenliste und zurück in die Testnotiz.
>
> Protokolliere für jeden Schritt die tatsächlich benutzten Tasten oder Klicks, Fokus, Einfügemarke, Auswahl, Reihenfolge und sichtbaren Werkzeuge. Nenne auch zusätzliche Handgriffe und Fehlversuche. Kennzeichne alles, was du nicht beobachten konntest, als „offen“.

### Auswertung

Wir vergleichen die Protokolle Schritt für Schritt bei gleicher Ausgangslage. Bei einem Unterschied prüfen wir zuerst die Einstellungen und wiederholen die konkrete Eingabe. So lässt sich unterscheiden, ob Skydive einen anderen Weg gewählt hat oder Dementia anders reagiert.

| Prüfmittel | Aufgabe |
|---|---|
| Skydive am Mac | Handgriffe und Zwischenzustände in beiden Apps protokollieren. |
| Bildschirmaufnahmen | Übergänge ab derselben sichtbaren Aktion vergleichen. Denkpausen von Skydive zählen nicht zur Reaktionszeit der App. |
| Echte Geräte | Gesten, Bildschirmtastatur und Rückweg auf dem iPhone mit Android und der mobilen Web-App vergleichen. |
| Automatisierte Tests | Reproduzierbare Unterschiede bei Listen, Auswahl, Rückgängig und Fokus nach der Korrektur bei jedem weiteren Stand prüfen. |

Je Abweichung halten wir Karte, Client und Version, Schritt, Referenz, tatsächliches Ergebnis und Beleg fest. Bestätigte Abweichungen kommen in **Regression / Errors**. Nach der Korrektur wiederholen wir denselben Schritt und den gesamten Ablauf.

Für den [Alltagstest](IMPLEMENTIERUNGSPLAN.md#alltagstest-auf-allen-drei-clients) fehlen zusätzlich die Offline-Suche nach dem erneuten Öffnen und der vollständige Ablauf auf dem iPhone. Die Offline-Suche prüfen wir getrennt mit einem reinen Testbestand.

### Beobachtungen für spätere Tranchen

- **D-10** · Am linken Rand der Überschrift erscheint beim Überfahren ein Dreieck. Einklappen verbirgt auch Tabellen und Bilder (§ 3).
- **D-11** · Der erste Klick auf den Tabellengriff wählt die Zeile oder Spalte aus. Nach „Rechts hinzufügen“ steht die Einfügemarke in der obersten Zelle der neuen Spalte (§ 5).
- **D-12** · Beim Einfügen eines PNG folgten auf den grauen Platzhalter das Bild im Text und die Miniatur in der Liste. Die Einfügemarke stand rechts vom Bild (§ 6).

## Schrift und Kontextmenü auf dem Mac

Der erste Bildschirmabzug vom 30. Dezember 2026 zeigt das Kontextmenü für ein markiertes Wort. Die Untermenüs „Absatzstile“ und „Schrift“ sind getrennt. Checkliste (⇧⌘L) und Tabelle (⌥⌘T) stehen direkt im Menü. „Als erledigt markieren“ (⇧⌘U) ist für den ausgewählten Text deaktiviert. Zu den weiteren Einträgen gehören das Anpassen des Stils beim Einsetzen, Schreibtools, Rechtschreibung, Ersetzungen, Transformationen, Sprachausgabe und die Anzeige der Notiz mit hellem Hintergrund.

Die zweite Aufnahme zeigt das geöffnete Untermenü **Absatzstile**. Der Haken steht bei „Titel“. Darunter folgen „Überschrift“, „Unterüberschrift“, „Text“, „Proportional“, „Aufzählungsliste“ (⇧⌘7), „Spiegelstrichliste“ (⇧⌘8), „Nummerierte Liste“ (⇧⌘9) und „Zitatblock“. Dementia bietet die drei Listenarten unter **Aa** mit denselben Mac-Kürzeln an.

Für den Farbvergleich unterscheiden wir drei Stellen.

- **Titel in der geöffneten Notiz** – Apple verwendet die [erste Zeile als Titel](https://support.apple.com/de-de/guide/notes/not9474646a9/mac). Im Editor gibt es [Schriftfarbe und Hervorhebung](https://support.apple.com/de-de/guide/notes/apd1955d3b21/mac) als getrennte Formatierungen.
- **Titel in der Notizliste** – Der Praxistest auf dem Mac vom 30. Dezember 2026 bestätigt, dass sich einzelne [Listentitel](https://support.apple.com/de-de/guide/notes/apd000074a4e/mac) nicht einfärben lassen.
- **Ordner in der Seitenleiste** – Im selben Test ließen sich auch [Ordnernamen](https://support.apple.com/de-de/guide/notes/apd558a85438/mac) nicht einfärben. Das Blau in der Aufnahme kennzeichnet den ausgewählten Ordner.

In Dementia gehört die Schriftfarbe im Editor zu D-10. Die unabhängige Farbmarkierung einer Notiz oder eines Ordners in der Liste ist als eigene Erweiterung unter D-20 geplant.

## Aktionen für die geöffnete Notiz auf dem Mac

Die dritte Aufnahme vom 30. Dezember 2026 zeigt das **…**-Menü rechts neben „Teilen“. Die Titelzeile bleibt im Editor markiert. Die vier Untermenüs sind geschlossen.

| Reihenfolge bei Apple Notizen | Stand in Dementia 0.1.9 |
|---|---|
| Notiz anpinnen | Anheften und Loslösen |
| Notiz sperren | Für D-14 vorgemerkt |
| In Notiz suchen | Offen. Die bisherige Suche umfasst alle Notizen. |
| Bewegen in › | „Verschieben …“ öffnet die Ordnerauswahl. |
| Neueste Notizen › | Offen |
| Mathematische Ergebnisse › | Offen |
| Anhangsdarstellung › | Seit Build 3003 in den Listenoptionen für alle Notizen auf diesem Gerät zwischen Klein und Groß wechseln. |
| Notiz löschen | In den Papierkorb |

Nach „Notiz sperren“ trennt eine Linie die ersten beiden Aktionen von den übrigen. Dementia bietet hier zusätzlich „Umbenennen …“ und „Duplizieren“ an. Die Aufnahmen dokumentieren die Bedienung. Die offenen Einträge sind Vergleichspunkte für die weitere Planung.

## Tranche 3 – Anhänge

Der [Mac-Bericht, Abschnitt 6](referenzen/Apple-Notizen-UX-Analyse.md#6-anhänge) beschreibt die Büroklammer, einen kurz sichtbaren Platzhalter und das eingelegte Bild. In der [Webprüfung](referenzen/Tranche-3-Pruefstand.md) von Build 3001 standen Foto oder Video, Audioaufnahme und Datei in derselben Reihenfolge zur Auswahl. Auf das Bild folgte der nächste getippte Text rechts davon. Die Liste zeigte eine Miniatur.

Antippen oder Rechtsklick öffnet die Vorschau mit Zoom, Umbenennen, Entfernen und Sichern. Auf Android führt das Teilen-Symbol zur App-Auswahl oder zum Sichern auf dem Gerät. Das Apple-Kontextmenü mit Ausschneiden, Kopieren, Einsetzen, Übersicht und externem Öffnen ist noch nicht nachgebildet. Animationen, Timing, Auswahlrahmen und mobile Gesten sind erst mit Aufnahmen auf den Zielgeräten vergleichbar.

## Weitere Ideen aus den Apple-Handbüchern

Die folgenden Vorschläge ergänzen das [Bedienkonzept](BEDIENKONZEPT.md). Die Links führen zur jeweiligen Apple-Dokumentation.

### Besonders nützlich für Dementia

| Funktion | Was bei Apple möglich ist | Bedeutung für Dementia |
|---|---|---|
| [Schnellnotizen](https://support.apple.com/de-de/guide/notes/apdf028f7034/mac) | Aus einer anderen App heraus sofort schreiben. Bei einer Safari-Textauswahl bleibt die Quelle verknüpft. Beim nächsten Besuch erscheint ein Hinweis auf die Notiz. | Globales Tastenkürzel am Desktop und ein [Schnellzugriff am Telefon](https://support.apple.com/de-de/guide/iphone/iph5084c0387/ios). |
| [Zentrale Anhangsübersicht](https://support.apple.com/de-de/guide/notes/apd9953dabf9/mac) | Alle zugänglichen Anhänge nach Art durchblättern und vom Fundstück in die zugehörige Notiz springen. | Ein gesuchter Scan lässt sich auch ohne Dateinamen oder Notiztitel finden. Gesperrte Inhalte bleiben verborgen. |
| [Aufnahmen mit Transkript](https://support.apple.com/de-de/guide/notes/apdb5106e334/mac) | Während der Aufnahme mitschreiben, das Transkript durchsuchen und durch Antippen einer Textstelle die Aufnahme dort abspielen. | Die vorhandene Idee der Audioaufnahme um eine Navigation nach gesprochenen Wörtern erweitern. |
| [Import und Export](https://support.apple.com/de-de/guide/notes/not201900c07/mac) | Evernote-Exporte einschließlich Tags, Markdown, HTML und Textdateien importieren. Bei Ordnerimporten lässt sich die Struktur erhalten. Einzelne Notizen als PDF oder Markdown exportieren, als Markdown kopieren oder drucken. | Beim Umstieg entstehen bearbeitbare Notizen, die sich sofort durchsuchen und weiterverwenden lassen. |

### Im Alltag

- **[Text direkt von der Kamera](https://support.apple.com/de-de/guide/iphone/iph653f28965/ios)** – Einen Ausschnitt im Kamerabild markieren und als bearbeitbaren Text an der Schreibposition einfügen. So lässt sich etwa eine Seriennummer übernehmen, ohne den Scan abzulegen.
- **[Suche nach Motiven und Zeiträumen](https://support.apple.com/de-de/guide/notes/not18ab658ed/mac)** – Ein Bild über ein abgebildetes Objekt finden oder per Eingabe wie „im April bearbeitet“ nach einem Zeitraum suchen.
- **[Galerie und Datumsgruppen](https://support.apple.com/de-de/guide/notes/apd000074a4e/mac)** – Notizen als Vorschaubilder anzeigen, nach Datum gruppieren und die [Sortierung pro Ordner](https://support.apple.com/de-de/guide/notes/apdb54e469b6/mac) festlegen.
- **[Links auf Abschnitte](https://support.apple.com/de-de/guide/notes/apde615d29c2/mac)** – Mit `>>` eine Notiz und mit `/` eine Überschrift darin auswählen. Übernommene Linktitel folgen einer Umbenennung automatisch.
- **[Checklisten](https://support.apple.com/de-de/guide/notes/apd97da26aed/mac)** – Abgehakte Einträge auf Wunsch automatisch ans Ende verschieben.
- **[Editor](https://support.apple.com/de-de/guide/notes/apd46c25187e/mac)** – Trennlinien einfügen und Listeneinträge per Tastatur umsortieren. Eine ganze [Notiz duplizieren](https://support.apple.com/de-de/guide/notes/not9474646a9/mac).
- **[Widgets](https://support.apple.com/de-de/guide/notes/apdc28344070/mac)** – Eine bestimmte Notiz oder einen Ordner direkt auf der Arbeitsfläche anzeigen. Am iPhone lässt sich auch [vom Sperrbildschirm aus eine Notiz beginnen](https://support.apple.com/de-de/guide/iphone/iph92579feda/ios).
- **[Webseiten und Orte](https://support.apple.com/de-de/guide/notes/not95edd2813/mac)** – Aus dem Browser oder der Karten-App eine Vorschau in eine neue oder vorhandene Notiz übernehmen.

### Dokumente, Handschrift und Berechnungen

- **[PDF und Scan bearbeiten](https://support.apple.com/de-de/guide/iphone/iph8958dd125/ios)** – Direkt in der Notiz kommentieren und zeichnen, einzelne Seiten drehen, leere Seiten einfügen und Scans zuschneiden. Ein gescanntes Dokument lässt sich auch [unterschreiben](https://support.apple.com/de-de/108963).
- **[Digitale Handschrift bearbeiten](https://support.apple.com/de-de/guide/iphone/iphd939f0a1c/ios)** – Geschriebene Wörter mit dem Lasso auswählen, verschieben oder als getippten Text kopieren. Die erste handgeschriebene Zeile kann den Titel liefern.
- **[Mathematische Notizen](https://support.apple.com/de-de/guide/notes/apda85974595/mac)** – Nach dem Gleichheitszeichen Ergebnisse vorschlagen und Variablen verwenden. Auf dem iPhone lassen sich auch [Funktionsgraphen einfügen](https://support.apple.com/de-de/guide/iphone/iphb9c2b948f/ios).

### Zusammenarbeit und Systemfunktionen

**D-30 · [Notizen und Ordner teilen](BEDIENKONZEPT.md#notizen-und-ordner-teilen).** Apples [Mac-Handbuch zum Teilen](https://support.apple.com/de-de/guide/notes/apd4e6e2c9a6/mac) unterscheidet eine einmalige Kopie einer einzelnen Notiz von einem fortlaufend aktualisierten Original. Für Notizen und Ordner sind Einladungen mit Lese- oder Bearbeitungsrecht möglich. Apple beschreibt ferner einen Zugang über einen Link. Ein individuell widerrufbares Leserecht wird in Dementia als persönliche Einladung geplant.

Im [Mac-Handbuch zur Verwaltung](https://support.apple.com/de-de/guide/notes/apd881ec5518/mac) liegen die Rechte im Kontextmenü des geteilten Objekts. Der Eigentümer kann eine offene Einladung widerrufen, einzelne Personen entfernen, Rechte ändern oder die gesamte Freigabe beenden. Bei geerbter Freigabe können Änderungen am übergeordneten Ordner erforderlich sein. Das [iPhone-Handbuch](https://support.apple.com/de-de/guide/iphone/iphe4d04f674/26/ios/26) beschreibt die Entfernung von den Geräten der anderen Personen beim Beenden. Die Handbücher legen weder eine Löschfrist für getrennte Geräte noch die interne technische Umsetzung fest. Diese Angaben stammen aus der Dokumentation. Ein eigener Abgleich mit zwei Apple-Accounts steht aus.

- **[Gemeinsame Notizen](https://support.apple.com/de-de/guide/notes/apd4e6e2c9a6/mac)** – Personen mit `@` ansprechen, Änderungen je Person farblich anzeigen und Aktivitäten seit dem letzten Öffnen zusammenfassen. Dazu kommen [Zugriffsrechte](https://support.apple.com/de-de/guide/notes/apd881ec5518/mac) und [Mitteilungen pro Notiz](https://support.apple.com/de-de/guide/notes/apd6a9ea5f6a/mac).
- **[Mehrere Konten](https://support.apple.com/de-de/guide/notes/not85d6f7b58/mac)** – Notizen verschiedener Anbieter in einer Seitenleiste verwalten. Die verfügbaren Funktionen hängen vom Anbieter ab.
- **[Schreibwerkzeuge](https://support.apple.com/de-de/guide/notes/not9474646a9/mac)** – Ausgewählten Text mit Apple Intelligence korrigieren, kürzen oder umformulieren. Auch [Audiozusammenfassungen](https://support.apple.com/de-de/guide/notes/apdb5106e334/mac) und [Bilder aus Skizzen](https://support.apple.com/de-de/guide/iphone/iphd939f0a1c/ios) sind möglich.
- **Weitere Apple-Integrationen** – Notizen [per Siri erstellen](https://support.apple.com/de-de/guide/iphone/iph92579feda/ios), [auf der Uhr öffnen](https://support.apple.com/de-de/guide/watch/apdc6fb0a03f/27/watchos/27) und [aufgezeichnete Telefonate in Notizen ablegen](https://support.apple.com/de-de/guide/iphone/iph57c6590e9/ios). Verfügbarkeit und Umfang hängen von Gerät, Sprache und Region ab.

## Bereits berücksichtigt

Für den [Import aus Apple Notizen und Microsoft OneNote](BEDIENKONZEPT.md#notizen-importieren) ist der Obsidian Importer als [technische Grundlage](BEDIENKONZEPT.md#technische-grundlage) eingeplant. Sein [Apple-Import](https://github.com/obsidianmd/obsidian-help/blob/master/en/Import%20notes/Import%20from%20Apple%20Notes.md) setzt macOS voraus. Für den Import der Apple-Datenkopie ohne Mac müssen Ordner, Anhänge und Zeitangaben an echten Exporten geprüft werden.

Der [Scan vom Computer aus](https://support.apple.com/de-de/guide/notes/not95edd2813/mac) ist unter [Vom Smartphone einfügen](BEDIENKONZEPT.md#vom-smartphone-einfügen) für die Desktop- und Web-App mit Android vorgesehen.

Unter anderem sind Tags, intelligente Ordner, Anheften, Papierkorb, interne Notizlinks, Zeichnen, Audioaufnahmen, mobile Dokumentenscans, Texterkennung und gemeinsame Notizen bereits besprochen. Oben stehen deshalb jeweils nur die weitergehenden Möglichkeiten. Papierfarbe und Lineatur pro Notiz sind im Bedienkonzept enthalten.
