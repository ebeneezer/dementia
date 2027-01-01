# Dementia – verbindliche Projektvorgaben

## Bedienoberfläche

- Offensichtliches nicht erklären. Was aus dem Kontext, einem Symbol oder einem Systemdialog hervorgeht, im sichtbaren Text weglassen. Zugängliche Beschriftungen für Screenreader beibehalten.

## Leistung und Ressourcenverbrauch

- Bei jeder relevanten Änderung und vor der Freigabe eigenständig auf unnötige Arbeit achten. Auffälligkeiten auch ohne Nachfrage untersuchen.
- Dr. Raus konkrete Verbesserungen von sich aus vorschlagen, sobald die betroffene Funktion, Architektur oder Betriebsfrage zur Entscheidung steht. Entscheidungsrelevante Hinweise vor der Festlegung geben. Später relevante Vorschläge beim betroffenen Arbeitspaket festhalten und bei dessen Bearbeitung wieder aufgreifen. Die wichtigsten Vorschläge nach Nutzen ordnen und knapp mit Messwerten, Aufwand, Nachteilen und Risiken begründen. Routineberichte entfallen.
- Insbesondere Leerlauf, Start, Tippen, Löschen, Geräteabgleich und große Anhänge im Blick behalten. Je nach Änderung HTTP-Anfragen, übertragene Daten, Reaktionszeiten, CPU, Arbeitsspeicher, lokalen Speicher und Energiebedarf prüfen. Wiederholte Abfragen, doppelte Arbeit und vermeidbare Wartezeiten gezielt untersuchen.
- Bei Optimierungen vorher und nachher dieselben Aktionen unter vergleichbaren Bedingungen messen. Für den Abgleich den Leerlauf getrennt erfassen und Anfragen an den Signaturdienst, S3-Lesezugriffe und Schreibzugriffe unterscheiden. Messdauer, Datenmenge, Plattform und Testumgebung angeben. Simulationen und Messungen auf Geräten kenntlich machen.
- Web, Android, macOS und Windows berücksichtigen. Bei Änderungen am Abgleich auch mehrere aktive Geräte, Offline-Neustart, unterbrochene Übertragungen und Wiederanlauf prüfen. Sofortige lokale Speicherung, Verschlüsselung, Berechtigungsprüfung und Konfliktschutz erhalten. Erkannte Leistungsprobleme nach Möglichkeit mit einem Regressionstest absichern.

## Builds bereitstellen und melden

Jeder Buildauftrag umfasst **Android, iOS, macOS, Windows und Web** mit derselben Buildnummer und demselben gemeinsamen Quellstand. Das gilt auch bei Fehlerkorrekturen und bei Rückmeldungen zu nur einer Plattform. Nur auf ausdrücklichen Wunsch von Dr. Raus den Auftrag auf einzelne Plattformen beschränken.

Für alle fünf Plattformen gilt dauerhaft dieselbe Downloadadresse.

https://ebeneezer.github.io/dementia/

- Alle fünf Builds erstellen, plattformspezifisch testen und über die [bestehende Veröffentlichung](README.de.md#einzelne-geprüfte-builds-bereitstellen) bereitstellen. Bereits geprüfte Pakete dürfen vorab erscheinen. Die übrigen Plattformen bis zur Freigabe weiterverfolgen. Die laufende Web-App auf Dev ebenfalls aktualisieren.
- Android-Vorschauen wie im [Android-Baubefehl](README.de.md) mit `CARGO_PROFILE_DEV_DEBUG=0` bauen. Vor dem Hochladen prüfen, dass `libdementia_app.so` keine `.debug_info`-Sektion enthält. Die Debug-Signatur für Updates beibehalten.
- Vor der Meldung die öffentliche Seite aufrufen und die Downloads prüfen. Die angezeigte Buildnummer, der Dateiname und die SHA-256-Prüfsumme müssen zum geprüften Paket passen. Für Zwischenstände `node tests/downloads.mjs` verwenden. Den Build erst nach erfolgreicher Abschlussprüfung mit `node tests/downloads.mjs <Buildnummer>` für alle fünf Plattformen als fertig melden. Bei einer Blockade die fehlenden Plattformen und den Grund nennen.
- Bei jeder Buildmeldung die Plattform, die geprüfte Buildnummer und ausschließlich die obige URL nennen. Die Adresse bleibt unverändert, auch bei Einzelbuilds und Fehlerkorrekturen.
- Keine alternativen Downloadwege anbieten oder ausprobieren. Das gilt auch für direkte GitHub-Links, CI-Artefakte, Chat-Anhänge, Tailscale und temporäre Server. Bei Problemen die bestehende Bereitstellung reparieren und den Build erst nach erfolgreicher Prüfung als verfügbar melden.
