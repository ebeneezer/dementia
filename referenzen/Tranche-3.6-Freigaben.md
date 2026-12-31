# Tranche 3.6 · D-30 · Freigaben für Originale

## Ausgangspunkt

Build 3008 enthält die Geräteverbindung für den gesamten eigenen Bestand. Eine Einladung zu einer Notiz oder einem Ordner braucht eine getrennte Berechtigung. Der bisherige Gerätecode und der Bestandsschlüssel dürfen dabei das Gerät des Eigentümers nicht verlassen.

## Erster Schritt im gemeinsamen Kern

Für jede Freigabe den Umfang aus dem aktuellen Bestand des Eigentümers ableiten. Die Berechnung liefert ausschließlich Kennungen. Sie kopiert weder Inhalte noch Dateischlüssel.

- Eine einzelne Notiz umfasst nur diese Notiz und die darin verwendeten Originale. Auch Anhänge in Tabellen zählen. Übergeordnete Ordner und benachbarte Notizen bleiben privat.
- Ein Ordner umfasst den gewählten Ordner, seine aktiven Unterordner, deren Notizen und die verknüpften Originale. Nach dem Verschieben oder Anlegen einer Notiz den Umfang neu berechnen. Vor einer Erweiterung des Empfängerkreises den Eigentümer darauf hinweisen.
- Den Papierkorb und endgültig gelöschte Inhalte ausschließen. Gesperrte Inhalte blockieren die betroffene Freigabe. Bei mehrdeutigen Kennungen, unvollständiger Abstammung oder Zyklen keine Rechte ableiten.

## Testvorschau für Build 3009

Build 3009 aktiviert Freigaben für alle vier Vorschau-Clients. Der [erweiterte Vergabedienst](../server/README.md) läuft in Oldfire. Verwenden Sie für die Erprobung separate Testbestände. Die Geräteabnahme steht noch aus.

### Bedienung

1. Der Empfänger öffnet **Mit mir geteilt** und gibt **Mein Kontaktcode** an den Eigentümer weiter. Gekoppelte Geräte teilen eine Identität. Zum Selbsttest eignet sich ein zweites Browserprofil mit eigenem Cloud-Bestand. Ein Kontaktcode beginnt mit `D3.` und enthält die Kennung des Bestands und einen Fingerabdruck des öffentlichen Schlüssels. Ein Gerätecode wird hier abgewiesen.
2. Der Eigentümer öffnet **Notiz teilen** oder **Ordner teilen**, wählt **Person einladen** und gibt den Kontaktcode ein. Voreinstellung ist **Nur ansehen**. Das Recht **Bearbeiten** erlaubt Änderungen an Text und Formatierung. Die Verwaltung von Dateien und Ordnerstruktur bleibt beim Eigentümer.
3. Der Empfänger nimmt die Einladung unter **Mit mir geteilt** an. Erst dann erhält er Zugriff. Ein geteilter Ordner besitzt eine eigene Suche. Über **Freigabe verlassen** kann der Empfänger selbst austreten.
4. Über das Teilen-Symbol verwaltet der Eigentümer Rollen und offene Einladungen. **Zugriff entziehen** betrifft eine Person, **Nicht mehr teilen** beendet alle direkten Freigaben dieses Originals. Ein unabhängiger Zugriff über einen Ordner bleibt bestehen. **Geteilt über** führt zur Verwaltung dieses Ordners.
5. **Kopie senden (PDF)** erzeugt einen festen Stand. Wo keine Systemfreigabe für Dateien verfügbar ist, wird die PDF-Datei zum Sichern angeboten. Bereits übergebene Kopien bleiben beim Empfänger.

### Technische Umsetzung

- Der [Rust-Kern](../crates/core/src/sharing.rs) ermittelt die Auswahl. Der [Client](../src/shareScope.ts) entfernt Verweise auf private Elternordner, lokale Revisionszähler und Anheftungen. Beim Empfang prüft er den vollständigen Umfang erneut.
- [Schlüsselverteilung](../src/shareKeys.ts) mit Web Crypto. Jeder Bestand erhält ein P-256-Schlüsselpaar, jede Einladung einen eigenen zufälligen Schlüssel. Für den Empfänger wird dieser über ECDH und HKDF in einen AES-GCM-Umschlag verpackt. Der Eigentümer erhält einen eigenen Umschlag. Der private Schlüssel liegt beim Dienst nur in verschlüsselter Form. Der Dienst kennt die beteiligten Kennungen, den Umfang, die Rollen und Versionen.
- [Freigaben](../src/sharing.ts) werden getrennt von den privaten Notizen des Empfängers zwischengespeichert. Lokal liegen Notizen und ausstehende Textänderungen im verschlüsselten Gerätespeicher. Anhänge werden bei Bedarf über den aktuellen Zugang geladen. Jede Datei besitzt bereits einen eigenen Schlüssel.
- Nach einer bestätigten Aufhebung verwirft der Client die Freigabe und ausstehende Änderungen. Ein Netzausfall allein löst keine Löschung aus. Bei der Wiederverbindung prüft der Client die Liste und den Rechtezähler vor dem Senden. Der Dienst prüft Rollen und Versionen nochmals beim Schreiben und bei jedem Zugriff auf einen Anhang.
- Für den Dreiwegeabgleich hält der Dienst den letzten Stand des Eigentümers getrennt von späteren Bearbeitungen vor. Ein verbundener Client des Eigentümers übernimmt freigegebene Änderungen ins Original und verteilt sie an weitere Empfänger. Sind alle Geräte des Eigentümers offline, wartet diese Weitergabe.

### Tests und offene Abnahme

`npm run test:sharing` baut die Testoberfläche in einem temporären Verzeichnis und startet den [Dreiertest](../tests/sharing-client.mjs) in Chromium. Mit `WEBKIT=1` läuft derselbe Test in WebKit. Der Test nutzt den echten lokalen HTTP-Dienst und simuliert S3. Er verwendet ausschließlich Testbestände. Für einen lokalen Build ohne die Freigabeoberfläche kann `VITE_SHARING=0` gesetzt werden.

Mit drei getrennten Browserprofilen in Chromium und WebKit geprüft wurden die Einladung, die Annahme, die Rollen, der direkte Zugriff auf einen Bildanhang, parallele Änderungen in verschiedenen Absätzen, der Entzug bei einem getrennten Bearbeiter, Wiederverbindung, Neustart, der fortbestehende Zugang des Lesers und die Beendigung für alle. Geprüft wurden auch spätere Ergänzungen in Unterordnern, Suche, Verschieben in beide Richtungen mit Abbruch, der Verweis auf den zuständigen Ordner, Rollenwechsel, Widerruf einer Einladung und Austritt.

Der Empfänger im Dreiertest benutzt ein 360 × 720 Pixel großes Fenster. Das deckt einen Fehler ab, bei dem die mobile Navigation auch Einladungen im Dialog ausblendete. In einem weiteren Versuch mit zwei schmalen Fenstern konnte der Eigentümer einladen und den Zugriff wieder entziehen.

Im Oldfire-Labor liefen die beiden Bestände in getrennten Test-Buckets. Der Vergabedienst lief lokal mit demselben Code wie auf Oldfire. Eine Notiz mit Bild wurde in WebKit mit Rust geteilt, im schmalen Chromium-Fenster mit Rust bearbeitet und anschließend wieder entzogen. Der öffentliche Dienst wurde getrennt geprüft. Die vier erlaubten Client-Ursprünge erhielten die erwartete Antwort. Der Dienst wies einen unberechtigten Listenabruf und eine unberechtigte Medienübertragung zurück.

Offen bleiben die Abnahme auf den installierten Clients und der Vergleich aller vier Plattformen. Windows muss einmal freigeben und im zweiten Durchgang beim Entzug offline sein. Vor einem regulären Betrieb bleiben überlappende Textkonflikte, Speicherkontingent und Lastverhalten zu prüfen. Die verschlüsselten Freigabedaten liegen derzeit lokal bei einer einzigen schreibenden Dienstinstanz. Die spätere Sperrfunktion aus Tranche 4 muss die Liste der gesperrten Einträge liefern. Der Kern testet die Sperre bereits mit vorgegebenen Kennungen.
