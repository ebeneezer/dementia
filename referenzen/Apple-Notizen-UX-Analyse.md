# Apple Notizen – UX-Referenz für Dementia

Stand: 29. Dezember 2026. Apple Notizen 4.13 (3146.141.6), deutsche Oberfläche, Dark Mode, iCloud-Konto, Fensteransicht auf macOS. Die macOS-Version wurde nicht geprüft.

## Methode und Grenzen

Alle Schreibversuche erfolgten in dem neu angelegten iCloud-Ordner „Dementia UX“ und dessen Unterordner. Bestehende Notizen wurden nicht verändert. Testobjekte: „UX-Testnotiz“, eine Duplikat-Kopie und ein selbst erstellter PNG-Ausschnitt der Testnotiz. Der Ordner bleibt zur Nachprüfung erhalten.

**B** = direkt beobachtetes Verhalten in dieser Sitzung. **V** = Vermutung bzw. Umsetzungsidee, keine verifizierte Apple-Spezifikation. Die Darstellung wurde anhand einzelner Bildschirmzustände beobachtet; Dauer, Easing, Tastaturzugänglichkeit, Offline-Verhalten und plattformübergreifende Übereinstimmung wurden nicht gemessen.

## 1. Fenster und Navigation

**B:** In der Listenansicht stehen drei Bereiche nebeneinander: Ordnerseitenleiste, nach Datum gruppierte Notizenliste und Editor. Die Seitenleiste zeigt Ordnernamen, Symbole, Zähler und bei verschachtelten Ordnern ein Dreieck. Die Liste zeigt Titel, Uhrzeit, Textvorschau und bei einem Bild einen Thumbnail. Eine aktive Listenwahl ist blau; bei Fokus im Editor erscheint die Notizwahl grau. Der Editor zeigt oben einen Zeitstempel.

**B:** Der Seitenleisten-Umschalter blendet den Ordnerbereich aus. Liste und Editor rücken nach links und gewinnen Platz; ein Zwischenbild zeigte seitliches Einschieben beim erneuten Einblenden. Werkzeugpositionen verschieben sich mit dem Layout. Die ursprüngliche Ansicht wurde wiederhergestellt.

**B:** Die Ellipse über der Liste öffnet „Als Galerie anzeigen“, Sortierung, Datumsgruppierung und „Anhänge anzeigen“. Galerie ersetzt Liste und Editor durch Kacheln mit Vorschau, Titel und Zeit; die gewählte Kachel ist blau umrandet. Im dortigen Ellipsenmenü führt „Als Liste anzeigen“ zurück.

**V:** Bereiche und Fokuszustände als getrennte Zustandsmaschinen modellieren; Animation nicht als Voraussetzung für die Datenänderung behandeln. Exakte Übergangszeit und Größenverhalten bei weiteren Fensterbreiten offen.

## 2. Ordner und Notizen anlegen

**B – Stammordner:** Ordner-plus in der Toolbar öffnet den modalen Dialog „Neuer Ordner“. Der Standardname ist markiert; es gibt ein Namensfeld, die Option „In intelligenten Ordner konvertieren“ sowie Abbrechen und OK. Nach Eingabe von „Dementia UX“ und OK wurde der neue Ordner ausgewählt; Zähler 0, mittig „Keine Notizen“, leerer Editor und deaktivierte Bearbeitungswerkzeuge.

**B – Unterordner:** Rechtsklick auf den Testordner öffnet ein Menü mit Umbenennen, Löschen, Neuer Ordner, Teilen, Sortieren, Datumsgruppierung und Konvertieren. „Neuer Ordner“ erzeugte hier direkt ein eingerücktes Kind mit markiertem Inline-Namensfeld, nicht denselben modalen Dialog. Der Elternordner erhielt ein Aufklappdreieck.

**B – Neue Notiz:** Klick auf das Stiftquadrat im leeren Ordner erhöhte den Zähler; der Editor war zunächst leer, zeigte Zeitstempel und Einfügemarke links oben. Die erste Zeile wurde größer und fett als Titel dargestellt. Enter setzte den Cursor in normalen Fließtext. Die Listenvorschau aktualisierte sich während der Eingabe ohne separaten Speichern-Knopf.

**B – Duplizieren und verschieben:** Das Kontextmenü der Testnotiz bot u. a. im neuen Fenster öffnen, Anpinnen, Sperren, Neue Notiz, Duplizieren, Teilen, Tags, Bewegen in und Löschen. Duplizieren erzeugte eine zweite gleichnamige Notiz einschließlich Bild und fokussierte den Titelanfang. Nach Titeländerung rückte die Kopie in der Liste nach oben. Drag der Kopie auf den Unterordner färbte die Zielzeile blau; nach Loslassen zeigte der Elternordner eine Notiz und das Kind eine. Die verbleibende Notiz wurde ausgewählt.

**V:** Das unmittelbare Aktualisieren von Titel, Vorschau, Zählern und Position deutet auf eine eng gekoppelte, aber asynchron sichtbare Aktualisierung hin. Speicher- und Synchronisationsgarantien wurden nicht untersucht.

## 3. Texteingabe und Formatierung

**B:** Der Einfügecursor ist eine schmale blaue Marke. Der erste Absatz wurde als Titel, der nächste nach Enter als Text dargestellt. Aa öffnet ein Popover mit B, I, U, Durchstreichen und Markieren/Farbe sowie Titel, Überschrift, Unterüberschrift, Text, Proportional, drei Listenarten und Zitatblock. Ein Häkchen kennzeichnet den aktuellen Absatzstil.

**B – Absatzstil:** Mit Cursor am Ende eines bestehenden Textabsatzes und ohne Bereichswahl wurde „Überschrift“ gewählt. Das Popover schloss sich, der gesamte Absatz wurde fett/größer, der Cursor blieb am Ende. Enter erzeugte danach wieder einen normalen Textabsatz.

**B – Gliederung:** Beim Hover am linken Rand der Überschrift erschien ein kleines Dreieck. Ein Klick verbarg die nachfolgenden Listen, Tabelle und das Bild; erneuter Klick blendete sie wieder ein. Die Inhalte wurden nicht gelöscht.

**B – Kontextmenü:** Rechtsklick auf ein Wort selektierte dieses und zeigte u. a. Link, Nachschlagen/Übersetzen/Suche, Ausschneiden/Kopieren/Einsetzen, Absatzstile, Checkliste, Tabelle, Einsetzen und Stil anpassen, Schrift, Schreibtools, Rechtschreibung und Sprache. Kontextabhängig waren Einträge wie „Als erledigt markieren“ deaktiviert.

**V:** Inline-Attribute und Absatzstile separat halten; Cursor/Selektion nach Menüaktionen explizit bewahren. Verhalten bei Mehrfachauswahl, IME, Undo/Redo und Tastaturfokus wurde nicht geprüft.

## 4. Listen und Checklisten

**B – Aufzählung:** Aa → Aufzählung fügte am aktuellen Absatz einen Punkt und Einzug ein. Text eingeben → Enter erzeugte den nächsten Aufzählungspunkt; Enter auf einem leeren Punkt beendete die Liste und bewegte den Cursor zurück an den linken Absatzrand.

**B – Checkliste:** Der Toolbar-Button erzeugte einen leeren Kreis mit Einfügemarke rechts. Eingabe → Enter erzeugte einen weiteren Kreis. Ein Klick auf den Kreis des ersten Eintrags markierte ihn blau und verschob den erledigten Eintrag unter den noch offenen. Der Cursor blieb anschließend im Editor. Diese beobachtete Reihenfolge kann von Einstellungen oder Version abhängen; das wurde nicht geprüft.

**V:** Liste und Checkliste benötigen unterschiedliche Zustandsmodelle: Absatzart und Einzug einerseits, Erledigt-Status und gegebenenfalls Sortierung andererseits. Leere-Punkt-Abbruch und Cursorposition sind wichtige Akzeptanzfälle. Nummerierte und Spiegelstrichlisten wurden nur im Menü gesehen, nicht durchgespielt.

## 5. Tabellen

**B – Einfügen und Navigation:** Der Tabellenbutton fügte am Cursor ein 2×2-Gitter ein; die erste Zelle erhielt die Einfügemarke. Tab bewegte sie zeilenweise in die nächste Zelle. Text blieb jeweils in der aktiven Zelle.

**B – Kontextgriffe:** Über der aktiven Spalte und links der aktiven Zeile erschienen kleine Griffe. Ein Klick markierte die ganze Spalte bzw. Zeile blau; ein weiterer Klick/Pfeil öffnete ein Menü. Spalten: links/rechts hinzufügen oder löschen. Zeilen: oberhalb/unterhalb hinzufügen oder löschen. „Rechts hinzufügen“ erweiterte das Gitter und fokussierte die obere Zelle der neuen Spalte.

**V:** Zellfokus, Bereichsselektion und strukturelle Tabellenaktionen als getrennte Zustände modellieren. Verhalten am letzten Tab, bei Löschen, Größenänderung und Tastaturzugänglichkeit wurde nicht untersucht.

## 6. Anhänge

**B – Auswahl:** Die Büroklammer öffnete ein Popover mit „Foto oder Video auswählen“, „Audio aufnehmen“ und „Datei anhängen“. „Foto aufnehmen“, „Dokumente scannen“ und „Zeichnung hinzufügen“ waren in dieser Umgebung ausgegraut. „Datei anhängen“ öffnete nach kurzer Verzögerung einen nativen Dateidialog mit Orten, Liste, Suche, Abbrechen und Anhang.

**B – Einfügen:** Ein selbst erzeugter Screenshot der Testnotiz wurde im Dialog ausgewählt und mit „Anhang“ eingefügt. Zuerst erschien kurz ein grauer Platzhalter, danach das Bild inline; eine blaue vertikale Einfügemarke stand rechts davon. Die Notizenliste zeigte eine Miniatur.

**B – Bildmenü:** Rechtsklick selektierte das Bild mit blauer Überlagerung und öffnete Ausschneiden, Kopieren, Einsetzen, Teilen, Anzeigen als, Anhang umbenennen, Übersicht des Anhangs und Anhang öffnen. „Anzeigen als → Klein“ verkleinerte die Inline-Vorschau; der Auswahlrahmen blieb sichtbar.

**V:** Platzhalter, Laden, fertige Vorschau und ausgewählter Anhang sind separate UI-Zustände. Fehler-, Offline-, Großdatei- und Audioabläufe wurden nicht geprüft.

## 7. Suche

**B:** Klick in das leere Suchfeld zeigte Vorschläge für geteilte/gesperrte Notizen, Checklisten, Tags, Zeichnungen, gescannte Dokumente und Anhänge. Eingabe wechselte auf „Alle iCloud“; zunächst waren „Keine Treffer“ bzw. ein Ladeindikator sichtbar. Nach Verzögerung erschien „Toptreffer“ mit Ordnerangabe und markiertem Suchtext im Editor. Beim Ändern des Suchtexts blieb der vorherige Treffer kurz stehen, bevor neue Resultate erschienen. Ein weiterer Suchlauf zeigte Toptreffer sowie weitere Notizen und Anhänge.

**V:** Suchergebnisse und Ladezustand unabhängig von der laufenden Eingabe behandeln; alte Treffer können kurz sichtbar bleiben. Aus der Verzögerung lassen sich keine Indexierungs-, Offline- oder Rankingregeln ableiten. **B:** Die Suche zeigte auch bestehende Notizen; deren Inhalte wurden nicht verändert oder im Bericht übernommen.

## 8. Entwicklerhinweise und Grenzen

- Drei Ebenen explizit modellieren: Navigation/Ordner, Notizenliste und Editor; Auswahl und Kontext bestimmen verfügbare Aktionen.
- Sichtbare Zwischenzustände berücksichtigen: leerer Ordner, markiertes Namensfeld, Drag-Ziel, Popover, Ladeplatzhalter, Such-Ladezustand und selektierte Tabellenbereiche.
- Fokus und Einfügemarke nach jedem Strukturwechsel prüfen; Hover-Griffe und Gliederungsdreieck nicht mit dauerhaft sichtbaren Elementen verwechseln.
- Änderungen an Titel, Vorschau und Zähler ohne expliziten Speicherknopf beobachtet; keine Aussage über Persistenz, Konfliktlösung oder Synchronisationsgarantien.
- Animation nur qualitativ beobachtet: seitliches Einschieben/Neuverteilen beim Wiedereinblenden der Seitenleiste. Dauer und Easing nicht gemessen; andere Übergänge nicht zuverlässig charakterisiert.
- Befunde gelten für die getestete deutsche Dark-Mode-Umgebung und diese konkreten Abläufe. Kein Anspruch auf vollständige Erfassung aller Sonderfälle oder Plattformen. Tastaturbedienbarkeit, VoiceOver, dynamische Schriftgrößen, IME, Undo/Redo, Sync-Konflikte und Fehlerpfade bleiben offen.
- Die Untersuchung verwendete ausschließlich den separaten Ordner „Dementia UX“, dessen Testnotiz, Kopie, Unterordner und eigenen Screenshot. Bestehende Notizen wurden nicht verändert.

## 9. Werkzeugleiste im Überblick

**B:** In der getesteten Listenansicht liegen über der Seitenleiste Ordner-plus und Seitenleisten-Umschalter, über der Liste eine Ellipse für Ansichtsoptionen. Rechts folgen Neue Notiz, Aa, Checkliste, Tabelle, Büroklammer, ein weiteres Symbol, Teilen, eine weitere Ellipse und das Suchfeld. Die Werkzeuggruppe verändert ihre Position, wenn die Seitenleiste ein- oder ausgeblendet wird.

**B:** Beim Verweilen über Aa erschien ein Tooltip „Stil auswählen, der auf den Text angewendet werden soll“. Klick öffnet das in Abschnitt 3 beschriebene Popover; Klick auf Checkliste bzw. Tabelle fügt die Struktur an der Einfügeposition ein. Im leeren Testordner waren Bearbeitungswerkzeuge deaktiviert. Das andere Symbol, Teilen und die editorseitige Ellipse wurden nicht durchgespielt; aus ihrem Aussehen wird keine Funktion abgeleitet.

**V:** Navigations-, Listen- und Editoraktionen visuell gruppieren und Verfügbarkeit an Auswahl und Fokus koppeln. Tooltip und deaktivierte Zustände sollten auch ohne genaue Kenntnis der Icons verständlich sein; alternative Zugangswege wurden hier nicht geprüft.
