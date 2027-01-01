# Dementia – Implementierungsplan

**Oberstes Projektziel ist die 1:1-Nachbildung des Bedienerlebnisses von Apple Notizen.** Die [Referenz je Plattform](BEDIENKONZEPT.md#oberstes-projektziel) gilt für jede Tranche.

Die [Clientarchitektur](ARCHITEKTUR.md) legt Rust für den gemeinsamen Kern und TypeScript für den gemeinsamen Editor und die React-Oberfläche fest. Das [Kanban](dementia.kanban) zeigt den Arbeitsstand. Der [Vergleich mit Apple Notizen](APPLE-NOTIZEN-VERGLEICH.md) ordnet die Beobachtungen den Karten zu und nennt offene Prüfpunkte.

## Wie wir auswählen

Der Backlog sammelt Wünsche und mögliche Lösungen. Eine Karte darf dort bleiben oder entfallen. Codex legt in der Regel Umfang und Reihenfolge der Tranchen fest. Maßgeblich sind der tägliche Nutzen, technische Abhängigkeiten und die Ergebnisse des letzten Praxistests.

**To Do** enthält die nächste Tranche. **Doing** zeigt laufende Arbeiten, **Regression / Errors** reproduzierbare Fehler. Datenverlust, ungewollte Offenlegung und Abweichungen von der Bedienreferenz haben Vorrang vor neuen Funktionen.

## Abnahme jeder Tranche

1. Vor der Umsetzung jeden betroffenen Ablauf in Apple Notizen mit Testdaten durchspielen. Betriebssystemversion, Ausgangszustand, Handgriffe und sichtbare Reaktionen festhalten. Bildschirmaufnahmen zeigen auch den zeitlichen Ablauf.
2. Dieselbe Aufgabe in Dementia aus derselben Ausgangslage ausführen. Für den [Direktvergleich mit Skydive](APPLE-NOTIZEN-VERGLEICH.md#direktvergleich-mit-skydive) beide Läufe getrennt protokollieren und anschließend jeden Zwischenschritt vergleichen. Gesten am Gerät und Übergänge anhand von Aufnahmen prüfen. Bei eigenen Funktionen prüfen, ob die vertrauten Abläufe unverändert bleiben.
3. Eine Abweichung bleibt als Fehler offen, auch wenn am Ende derselbe Text in der Notiz steht. Erzwingt das Betriebssystem einen Unterschied, dokumentieren wir ihn und prüfen die nächstliegende Bedienung. Die Wahl eines Frameworks rechtfertigt keine Abweichung.
4. Eine Karte wandert erst nach bestandenem Praxistest und Vergleich der betroffenen Bedienabläufe mit einem kurzen Prüfergebnis nach **Done**.

## Meilenstein 1 – Web, macOS und Android

Die Web-App, die eigenständige macOS-Desktop-App und die Android-App durchlaufen denselben Alltagstest. Zum Abschluss lässt sich eine Notiz auf allen drei Clients nahtlos weiterbearbeiten. Die Linux-Desktop-App folgt später (D-36).

### Tranche 1 – Eine Notiz aus dem Stand

Wer Apple Notizen kennt, soll in Dementia **ohne Einweisung eine Einkaufsliste schreiben, korrigieren und später über ein Wort im Text wiederfinden**. Dafür braucht man weder Konto noch Einrichtung. Nach der Installation der Apps beziehungsweise dem ersten vollständigen Laden der Web-App funktioniert der ganze Ablauf ohne Netz.

Jeder Client arbeitet mit seinem eigenen lokalen Bestand. Gerätefreigabe und Abgleich folgen in Tranche 2. Die erste Tranche umfasst Titel, Fließtext, einfache Listen und Checklisten. Formatierung und Tabellen folgen in Tranche 1.5, Anhänge in Tranche 3.

Der [Prüfstand von Build 1012](referenzen/Tranche-1-Pruefstand.md) dokumentiert die lokale Fassung einschließlich Tranche 1.5 und die offenen Gerätevergleiche. Jede Tranche erhält einen eigenen Chat.

**Vorgeschlagene Reihenfolge**

1. Mit D-00 die Vergleichsläufe auf Mac und iPhone aufnehmen.
2. Auf allen drei Clients zunächst eine Notiz anlegen, eine Zeile schreiben und nach einem Neustart wieder öffnen. Dafür die Ordneransicht (D-05), den Editor (D-01 und D-03) und die lokale Speicherung (D-04) verbinden. So werden Probleme mit Bildschirmtastatur, Fokus oder Offline-Start früh sichtbar.
3. Die Listen aus D-02 ergänzen und mit D-03 das Bearbeiten in der Liste prüfen. Danach über die Editorbibliothek entscheiden.
4. Suche, Fehlerfälle und Navigation aus D-04 und D-05 vervollständigen. Den [Alltagstest](#alltagstest-auf-allen-drei-clients) auf jedem Client von vorn durchführen.

#### D-00 – Den Ablauf in Apple Notizen erfassen

Der [bisherige Mac-Bericht](APPLE-NOTIZEN-VERGLEICH.md) deckt einzelne Handgriffe ab. Der zusammenhängende Lauf „Einkauf Samstag“, die Übergänge und der iPhone-Vergleich stehen noch aus.

- Auf dem Mac den [Skydive-Auftrag](APPLE-NOTIZEN-VERGLEICH.md#direktvergleich-mit-skydive) ausführen. Auf dem iPhone dieselbe Aufgabe mit den dort üblichen Gesten lösen. Je Lauf Gerät, Betriebssystem, App-Version, Fenstergröße, Darstellung, Tastatur, Anfangsstil und Sortierung erledigter Einträge festhalten.
- Nach jedem Handgriff Fokus, Cursor, Auswahl, sichtbare Werkzeuge, Tastatur und Reihenfolge der Einträge protokollieren. In der Aufnahme die Stelle markieren, an der die App auf die Eingabe reagiert. Beim Rückweg auch den zuvor sichtbaren Listenausschnitt erfassen.
- Die Zusatzversuche aus D-01 bis D-05 getrennt aufnehmen. Dazu gehören die leere Notiz, das Ändern des Titels, das Einfügen eines Absatzes, die Autokorrektur, die Rückkehr in eine lange Liste und die Offline-Suche nach dem Neustart. Für die Suche ausschließlich einen Testbestand verwenden.

Für die **Abnahme von D-00** muss sich jeder zu vergleichende Bedienschritt auf beiden Plattformen im Protokoll und in der Aufnahme wiederfinden. Unbeobachtete Reaktionen bleiben offen. Die Speicherfehler aus D-04 prüfen wir separat in Dementia.

#### D-01 – Direkt losschreiben

Beim ersten Start steht ein lokaler Ordner bereit. **Neue Notiz** öffnet im ausgewählten Ordner mit einem Handgriff einen leeren Editor. Die erste Eingabe landet sofort in der Notiz. Auf dem Telefon prüfen wir dabei, wann die Bildschirmtastatur erscheint.

Die erste Zeile „Einkauf Samstag“ ist zugleich der Titel. Die Eingabetaste wechselt zum Fließtext. Titel und Textvorschau in der Liste folgen der Eingabe. Ein separates Titelfeld, ein Formatdialog und ein Speicherbefehl entfallen.

Für die **Abnahme** im leeren Ordner den Zähler, die Auswahl und die erste Einfügeposition prüfen. Nach dem ersten Textabsatz im Titel „Samstag“ in „Sonntag“ ändern. Dieselbe Notiz zeigt den neuen Titel in der Liste, der Text bleibt erhalten und der Zähler steigt kein zweites Mal. In einem eigenen Versuch eine neue Notiz ohne Eingabe verlassen und das Ergebnis mit D-00 vergleichen.

#### D-02 – Listen und Checklisten beim Schreiben

| Handgriff | Erwartetes Verhalten |
|---|---|
| Am Anfang des Textabsatzes `-` und ein Leerzeichen tippen, dann „Kaffee“ schreiben. | Der Absatz wird zum ersten Listeneintrag. Listenzeichen, Einzug und Cursor entsprechen der Referenz. Ein Bindestrich mitten im Wort löst keine Liste aus. |
| Nach „Kaffee“ die Eingabetaste drücken, „Milch“ schreiben und erneut die Eingabetaste drücken. | Die Liste enthält zwei ausgefüllte Einträge und einen leeren dritten mit Cursor. |
| Im leeren Eintrag nochmals die Eingabetaste drücken. | Der Cursor steht in einem normalen Absatz am linken Rand. Es bleibt kein leerer Listenpunkt zurück. |
| **Checkliste** einmal wählen, „Brot“ schreiben, die Eingabetaste drücken und „Butter“ schreiben. | Beide Einträge haben je einen eigenen leeren Kreis. |
| Den Kreis bei „Brot“ anklicken oder antippen. | Nur „Brot“ ist erledigt. Reihenfolge bei gleicher Sortiereinstellung, Cursor, Fokus und Bildschirmtastatur stimmen mit D-00 überein. |

Im bisherigen Mac-Versuch rückte der erledigte Eintrag unter den offenen. Die aktive Sortieroption wurde dabei nicht erfasst. Deshalb prüfen wir die Reihenfolge erst nach dem Abgleich der Einstellungen.

#### D-03 – Text auf allen drei Clients bearbeiten

Der gemeinsame TypeScript-Editor verarbeitet Auswahl, Tastatureingaben und Rückgängig direkt. Er übergibt die inhaltlichen Änderungen an den Rust-Kern. Eine aktualisierte Vorschau oder eine abgeschlossene Speicherung darf die laufende Eingabe nicht unterbrechen.

1. Nur das Wort „Kaffee“ markieren und durch „Tee“ ersetzen. Der erste Listenpunkt bleibt bestehen. „Milch“ bleibt unverändert.
2. Einmal **Rückgängig** ausführen. „Kaffee“ steht wieder im ersten Eintrag. Auswahl und Cursor mit D-00 vergleichen.
3. Nur den Text „Milch“ kopieren, am Ende des zweiten Eintrags die Eingabetaste drücken und den Text einfügen. Die beiden gleichlautenden Einträge müssen sich unabhängig bearbeiten lassen. In einem eigenen Versuch einen ganzen Absatz einfügen.
4. In einem separaten Absatz eine Tastaturkorrektur annehmen und sofort weiterschreiben. Ausgangswort und Korrektur protokollieren. Kein Zeichen darf fehlen, doppelt erscheinen oder an einer anderen Stelle landen.

Für die **Abnahme** die Schritte mit den Eingabegeräten aus dem Alltagstest wiederholen. Auch die Auswahlgriffe auf dem Touchscreen und die Tastatur nach dem Einfügen prüfen. Nach dem [Schreibtest](referenzen/Tranche-1-Pruefstand.md) verwenden wir vorerst Tiptap auf Basis von ProseMirror. Maßgeblich für die endgültige Entscheidung bleibt die [Geräteprüfung](ARCHITEKTUR.md#prüfung-im-ersten-meilenstein).

#### D-04 – Offline sichern und wiederfinden

Der Rust-Kern verwaltet stabile Kennungen für Ordner und Notizen. Das versionierte Dokumentformat hält für jeden Absatz Text, Stil und Position fest, bei Listen auch die Zugehörigkeit zur Liste und bei Checklisten den Zustand jedes Häkchens.

Die Apps speichern Änderungen automatisch und lokal verschlüsselt. Der Zugriff auf den Schlüssel muss auch beim Offline-Start ohne Anmeldung funktionieren. Mit einem eindeutigen Testwort prüfen wir, ob Notiztext, Titel, Vorschau oder gespeicherte Suchdaten im Klartext in der lokalen Ablage auftauchen.

| Versuch mit Testdaten | Abnahmekriterium |
|---|---|
| Nach Installation oder erstem Laden das Netz trennen. Die App starten, die Einkaufsliste schreiben und direkt nach dem Abhaken schließen. Im Web auch den Tab schließen und die Adresse neu öffnen. | Die App startet offline. „Milch“ findet die Notiz über den Inhalt. Titel, alle drei Listeneinträge und beide Checklistenpunkte samt Häkchen sind erhalten. |
| Offline „Äpfel“ ergänzen, schließen und erneut öffnen. | „Äpfel“ findet dieselbe Notiz. Die Ergänzung steht genau einmal darin. |
| Mit einem gemeinsamen Testschlüssel dieselbe Notiz im nativen Rust-Kern speichern und mit der WebAssembly-Fassung lesen. Den Versuch in Gegenrichtung wiederholen. | Nach dem Entschlüsseln stimmen Kennungen, Dokumentversion, Text, Formatierung, Reihenfolge und Häkchen überein. |
| Die App in zwei Versuchen abbrechen, einmal während des Schreibens und einmal direkt nachdem der lokale Speicher den Schreibvorgang bestätigt hat. | Beim Öffnen liegt ein vollständiger Stand vor. Keine bereits bestätigte Änderung fehlt. Den letzten bestätigten und den wiederhergestellten Stand protokollieren. |
| In einer Testumgebung den Speicherplatz oder das Browserkontingent erschöpfen. Anschließend wieder Platz schaffen. | Die App meldet die ausstehende Sicherung, hält die Eingabe im Editor und bewahrt den letzten gespeicherten Stand. Nach erfolgreichem Wiederholen ist die Eingabe auch nach einem Neustart genau einmal vorhanden. |

**Als Vorbereitung für D-08** die Einkaufsliste vor dem Abhaken zweimal kopieren. In Kopie A „Kaffee“ durch „Tee“ ersetzen, in Kopie B „Brot“ abhaken. Beide Änderungen lokal zusammenführen. Im Ergebnis müssen „Tee“ und das Häkchen bei „Brot“ erhalten bleiben. Festhalten, ob das Dokumentformat dafür ausreicht. Der Netzabgleich gehört zu Tranche 2.

#### D-05 – Zwischen Ordner, Liste und Notiz wechseln

**Am Desktop** stehen Ordner, Notizenliste und Editor nebeneinander. Im leeren Ordner sind Bearbeitungswerkzeuge deaktiviert. Beim Wechsel von der Liste in den Editor bleibt dieselbe Notiz ausgewählt. Die Mac-Referenz zeigt die Auswahl bei Listenfokus blau und bei Editorfokus grau.

**Auf dem Telefon** vom Ordner aus die Liste öffnen, zu einer Notiz scrollen und sie antippen. Beim Zurückgehen die Reaktion der Bildschirmtastatur und den Übergang zur Liste getrennt beobachten. Die zuvor sichtbare Stelle der Liste bleibt erhalten.

Für die **Abnahme** zusätzlich zum leeren Ordner eine Liste mit mehr Notizen als sichtbaren Zeilen vorbereiten. In der Mitte eine Notiz öffnen und ohne Änderung zurückkehren. Ausgewählte Notiz, oberste sichtbare Zeile und deren Position vor und nach dem Wechsel vergleichen. Den Versuch mit einer Bearbeitung wiederholen und eine eventuelle Umsortierung bei gleicher Einstellung mit D-00 abgleichen.

#### Alltagstest auf allen drei Clients

Für den ersten Versuch erhält jemand, der Apple Notizen kennt, nur die Aufgabe. Die Handgriffe aus D-00 bis D-05 bleiben währenddessen verborgen.

> Legen Sie die Notiz „Einkauf Samstag“ an. Schreiben Sie „Kaffee“ und „Milch“ als Liste. Ersetzen Sie „Kaffee“ durch „Tee“ und machen Sie die Änderung rückgängig. Kopieren Sie „Milch“ als dritten Eintrag.
>
> Fügen Sie darunter eine Checkliste mit „Brot“ und „Butter“ ein. Haken Sie „Brot“ ab. Gehen Sie zur Notizenliste und öffnen Sie die Notiz erneut.
>
> Schließen Sie die App. Öffnen Sie sie ohne Netz, suchen Sie nach „Milch“ und ergänzen Sie „Äpfel“. Schließen Sie die App erneut und finden Sie die Notiz über „Äpfel“ wieder.

| Lauf | Bedienung | Referenz |
|---|---|---|
| macOS-App | Tastatur und Maus oder Trackpad | Mac |
| Web-App im breiten Fenster | Tastatur und Maus oder Trackpad | Mac |
| Web-App auf schmalem Touchscreen | Gesten und Bildschirmtastatur | iPhone |
| Android-App mit Gboard | Echtes Gerät, Gesten und Bildschirmtastatur | iPhone |
| Android-App mit Samsung-Tastatur | Echtes Gerät, Gesten und Bildschirmtastatur | iPhone |

**Am Ende jedes Laufs** steht im gewählten Ordner genau eine neue Notiz „Einkauf Samstag“. Die erste Liste enthält „Kaffee“, „Milch“, „Milch“. „Brot“ ist abgehakt, „Butter“ offen, „Äpfel“ einmal vorhanden. Die Notiz lässt sich weiterbearbeiten.

**Zum Abschluss der Tranche** für jeden Lauf die zusätzlichen Handgriffe und Fehlversuche festhalten. Den Skydive-Auftrag in der macOS-App und im Desktop-Browser getrennt wiederholen. Die Aufnahmen und Protokolle mit D-00 vergleichen. Je Karte das Ergebnis mit Client, Version und Beleg ins Kanban eintragen. Bestätigte Abweichungen unter **Regression / Errors** erfassen und nach der Korrektur den betroffenen Schritt und den gesamten Ablauf erneut prüfen.

### Tranche 1.5 – Lokale Arbeitsnotizen

Für D-10 und D-11 sowie die lokalen Teile von D-22 die Arbeitsnotiz „Projekt“ anlegen. Eine Überschrift mit Unterabschnitt schreiben, einen Satz markieren, einfärben und fett setzen. Den Abschnitt einklappen, nach einem enthaltenen Wort suchen und die Suche schließen. Eine nummerierte Liste mit Unterpunkten anlegen.

Eine 2×2-Tabelle füllen, Zeilen und Spalten über die Griffe ergänzen, verschieben und entfernen. Unter der Tabelle weiterschreiben. Am Telefon die Palette über **Aa** öffnen und schließen. Dabei müssen Auswahl und Schreibposition erhalten bleiben. Die Werkzeugleiste muss bei geöffneter Tastatur sichtbar bleiben.

Einen Unterordner anlegen, umbenennen und verschieben. Die Notiz anheften, duplizieren und die Kopie in den Unterordner legen. Den Ordner über den Papierkorb wiederherstellen und offline erneut öffnen. Die Kopie muss unabhängig vom Original bleiben. Geräteübergreifende Wiederherstellung und frühere Fassungen bleiben offen.

### Tranche 2 – Dieselbe Notiz auf allen drei Clients

**Tranche 2 ist mit Build 2006 (0.2.6) abgeschlossen.** Der Git-Tag `T2-fertig` kennzeichnet diesen Stand. D-06 bis D-09 stehen im [Kanban](dementia.kanban) unter **Done**. Der Dreifachabgleich wurde im Praxistest bestätigt. Der [Prüfstand](referenzen/Tranche-2-Pruefstand.md) dokumentiert die Ergebnisse mit Oldfire, zwei nativen Rust-Speichern und einem Webprofil.

Die offene Geräteabnahme wird unter **To Do** separat geführt. Für den Vergleich auf den Zielgeräten die Einkaufsliste auf Android beginnen, in der macOS-App ergänzen und im Browser einen Eintrag abhaken. Das Häkchen muss auf Android und dem Mac ohne manuelles Aktualisieren erscheinen. Der Abgleich ist von Anfang an Ende-zu-Ende-verschlüsselt.

Bei guter Verbindung erscheint neuer Text in den beiden anderen aktiven Apps innerhalb einer Sekunde. Nach getrennten Offline-Änderungen bleiben beide Ergänzungen erhalten. Gerätefreigabe, Abmeldung im Browser und Wiederherstellung mit Testdaten prüfen.

## Tranche 3 – Anhänge, Medien, Export und Wiederherstellung

**Die Geräteprüfung wird mit Build 3008 (0.3.8) aus Tranche 3.5 fortgesetzt.** D-12, D-13 und D-37 bleiben bis zur Abnahme in **Doing**. Die automatisierten Ergebnisse und die offenen Geräteschritte stehen im [Prüfstand](referenzen/Tranche-3-Pruefstand.md).

- **D-12** · Dieselbe formatierte Arbeitsnotiz mit Tabelle, Foto und PDF auf allen drei Clients öffnen. Eine größere Datei anhängen, ihre Übertragung unterbrechen und weiterschreiben. Nach Wiederverbindung das Original auf den anderen Geräten öffnen und vergleichen. Teilen über Android und die Bedienung mit der Apple-Referenz prüfen.
- **D-12 · Dateiablage am Desktop.** Cursor in eine Tabellenzelle setzen. Zwei Dateien aus dem Finder oder Explorer auf das Datum der Notiz ziehen. Schreibposition, Reihenfolge, Öffnen beider Anhänge und gemeinsames Rückgängigmachen prüfen. Dieselbe Datei auf Mac, Windows und im Browser wieder sichern und die Bytes vergleichen.
- **D-13** · Eine Einzelnotiz als Markdown und PDF ausgeben. Die Sicherung des Bestands ist nur bei **Abgeglichen** aktiv. Auch bei einer Unterbrechung im geöffneten Dialog müssen die Schaltflächen dem Status folgen. Die verschlüsselte Kopie in einem getrennten, leeren Bestand öffnen und Inhalte, Papierkorb und Originaldateien vergleichen.
- **D-37** · Dieselbe Notiz bei verschiedenen [System- und Browsersprachen](BEDIENKONZEPT.md#sprache-der-oberfläche) öffnen. Nur die Browservorgabe ändern und die Web-App offline neu laden. Sprache und regionale Formate prüfen. Die installierten Apps und der Notizinhalt bleiben unverändert.

## Tranche 3.5 – Kamera, Scanner und Texterkennung

**D-39 · Geräteprüfung auf dem Mac.** Die kompakte Vorschau an der Büroklammer verwendet ab Build 3007 ausschließlich die eingebaute Kamera. Bei der Prüfung des Kameramoduls mit parallel aktiver USB-Kamera blieb die FaceTime-Kamera ausgewählt. In der installierten App noch eine weitere USB-Kamera anschließen und abziehen, die Aufnahme abbrechen und in einer Tabellenzelle wiederholen. Auf einem Rechner ohne interne Kamera müssen vorhandene Dateien weiterhin auswählbar sein.

## Tranche 3.6 – Notizen und Ordner teilen und Zugriff entziehen

**D-30 ist direkt nach [Tranche 3.5](referenzen/Tranche-3-Pruefstand.md#tranche-35--build-3007) vor Tranche 4 eingeplant.** Die Umsetzung folgt dem [Bedienkonzept](BEDIENKONZEPT.md#notizen-und-ordner-teilen) und dem [Vergleich mit Apple Notizen](APPLE-NOTIZEN-VERGLEICH.md#zusammenarbeit-und-systemfunktionen) auf Mac, Android und im Web. Build 3007 gehört zur Geräteprüfung von 3.5.

- Eine Person zum Lesen oder Bearbeiten des Originals einer Notiz oder eines Ordners einladen. Für einzelne Notizen zusätzlich eine Kopie versenden. Freigaben nur für den gewählten Inhalt einschließlich zugehöriger Anhänge erteilen. Der Gerätecode für den Gesamtbestand bleibt davon getrennt.
- In der Freigabeverwaltung eine offene Einladung widerrufen, das Recht einer einzelnen Person ändern, **Zugriff entziehen** oder mit **Nicht mehr teilen** die Freigabe für alle beenden. Bei geerbtem Zugriff den zuständigen Ordner anzeigen.
- Zur Abnahme mit drei getrennten Beständen prüfen, dass nach einem Entzug weder neue Lese- noch Schreibzugriffe über das entzogene Recht möglich sind. Eine Person beim Widerruf offline lassen und später erneut verbinden. Original, parallele Änderungen, verbleibende Freigaben, Unterordner, Vorschauen, Suche und Anhänge auf allen drei Plattformen prüfen.

## Tranche 4 – Schutz von Notizen und Ordnern

**[Build 4000 (0.4.0)](https://github.com/ebeneezer/dementia/releases/tag/build-4000)** · [Prüfstand und Geräteabnahme](referenzen/Tranche-4-Pruefstand.md). D-14 und D-15 stehen unter **Doing**. Die Vorschau ist für Web, macOS, Windows und Android veröffentlicht. Build 3010 kann geschützte Einträge nicht lesen. Vor dem Test alle beteiligten Clients auf das neue Format aktualisieren und einen getrennten Testbestand verwenden.

- **D-14** · Notiz mit Anhang zusätzlich zu ihrem Ordner sperren. Nach Abgleich und Neustart Suche, Vorschauen, Papierkorb, Konflikte und Sicherung prüfen. Nach dem Öffnen des Ordners muss die Notiz geschlossen bleiben.
- **D-15** · Systemfreigabe pro Gerät aktivieren und deaktivieren. Windows Hello, Touch ID, Android-Biometrie und Passkey im Web jeweils mit Abbruch, Passwortausweichweg, erneutem Sperren und Gerätewechsel prüfen.

## Tranche 5 – Microsoft OneNote importieren

D-16 und D-17 stehen unter **Doing**. Der [Prüfstand](referenzen/Tranche-5-Pruefstand.md) trennt lokale Dateien, simulierte Microsoft-Antworten und die Abnahme mit einem Microsoft-Konto.

- **D-16** · Auf macOS, Android, iPhone, iPad, Windows und im Web mehrere Abschnitte gemeinsam in einen eigenen, frei benennbaren Hauptordner importieren. Auch einen vorhandenen privaten Ordner und die oberste Ebene als Ziel prüfen. Die Hierarchie der Quelle bleibt unter dem Ziel erhalten.
- **D-17** · Vorschau und fehlende Anhänge prüfen, abbrechen und fortsetzen. Am zweiten Gerät eine Tabelle bearbeiten und danach beim erneuten Import ein anderes Ziel wählen. Nur neue Seiten dürfen dort erscheinen. Bestehende und gelöschte Kopien bleiben unverändert.

## Vorgeschlagene Reihenfolge nach Meilenstein 1

| Tranche | Ziel und Abnahme | Karten |
|---|---|---|
| 5 | **OneNote schrittweise verlassen.** Einen ausgewählten Abschnitt als Kopie übernehmen, am zweiten Gerät bearbeiten und den Import wiederholen. Fehlende Inhalte müssen erkennbar sein. Es dürfen keine Dubletten entstehen. | D-16 bis D-17 |
| Abschluss | **[Restliche Klärungen](#restliche-klärungen).** Kostenlose Cloud-Nutzung, Veröffentlichung in den App-Stores und eine mögliche Windows-Version klären. | D-18, D-41 bis D-43 |

**Praxistest für den Umstieg.** Zwei Wochen lang neue Alltagsnotizen in Dementia führen. Bei jeder Rückkehr zu OneNote den konkreten Anlass festhalten. Wiederkehrende Hindernisse bestimmen die nächste Tranche. Die Originale bleiben unangetastet.

### Restliche Klärungen

**D-18 · Cloud-Angebot und Kosten.** In der letzten Tranche entscheiden, welche Leistungen kostenlos bleiben und wie lange die Cloud-Kopie aufbewahrt wird. In der Vorschau wird sie nach 30 Tagen ohne Lese- oder Schreibzugriff eines verbundenen Geräts gelöscht. Lokale Kopien bleiben erhalten.

- Die aktuelle Regelung mit zwei Vorschlägen vergleichen. Beim ersten entfällt die Inaktivitätsfrist gegen einen kleinen Beitrag. Beim zweiten erhält jeder Bestand ein kostenloses S3-Kontingent ohne diese Frist. Zusätzlicher Speicher könnte kostenpflichtig sein. **100 MB sind ein Rechenbeispiel.**
- Anhand von Textnotizen, Bildern, Scans und Videos die Kosten für Speicher, Übertragung und Sicherungen abschätzen. Festlegen, welche Daten zum Kontingent zählen und wie sich ein volles Kontingent oder ein Tarifwechsel auf den Abgleich auswirkt.
- Die Entscheidung mit den Folgen für bestehende Bestände, lokale Nutzung, Export und Wiederherstellung festhalten. Bis dahin bleiben Preis, Kontingent und Änderungen der Frist offen.

**D-41 · Google Play.** Den Weg zur Veröffentlichung der Android-App im Google Play Store klären. Kontovoraussetzungen, Signierung, Testphase, Kosten und Updates bestehender Installationen prüfen.

**D-42 · Apple App Store.** Die Zielplattformen und den Weg in den App Store klären. Entwicklerkonto, Signierung, benötigte App-Rechte, Prüfung und Kosten mit dem bisherigen Mac-Direktdownload vergleichen.

**D-43 · Windows-Version.** Entscheiden, ob Dementia für Windows erscheinen soll. Bedarf, Nutzen gegenüber der Web-App und Aufwand für Entwicklung, Schlüsselspeicher, Tests, Updates und laufende Pflege bewerten.

## Leitplanken

- Die Grundfunktionen sollen kostenfrei nutzbar sein. Vor einem öffentlichen Cloud-Angebot sind Speicher, Übertragung und Sicherungen für typische Multimedia-Nutzung zu kalkulieren. Preise und Kontingente bleiben offen.
- Beim ersten Abgleich über ein Netz gilt bereits Ende-zu-Ende-Verschlüsselung. Die Geräte sollen automatisch synchronisieren. Das Zeitversprechen gilt für aktive Apps.
- Die installierten Apps verwenden Tauri 2. Swift und Kotlin sind für die Systemintegration vorgesehen. Über die gemeinsame Editorbibliothek entscheidet der Schreibtest nach den [Kriterien für Meilenstein 1](ARCHITEKTUR.md#prüfung-im-ersten-meilenstein).
- Scans, Handschrifterkennung, Apple-Import, API und weitere Wünsche bleiben im Backlog. Sie bekommen eine eigene Tranche, wenn der konkrete Bedarf und die Voraussetzungen klar sind.
