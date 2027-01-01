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

Für Android, macOS, Windows und Web gilt dauerhaft dieselbe Downloadadresse.

https://ebeneezer.github.io/dementia/

- Den neuesten geprüften Build jeder Plattform über die [bestehende Veröffentlichung](README.de.md#einzelne-geprüfte-builds-bereitstellen) auf dieser Seite bereitstellen. Einzelne Plattformen können unabhängig voneinander erscheinen.
- Android-Vorschauen wie im [Android-Baubefehl](README.de.md) mit `CARGO_PROFILE_DEV_DEBUG=0` bauen. Vor dem Hochladen prüfen, dass `libdementia_app.so` keine `.debug_info`-Sektion enthält. Die Debug-Signatur für Updates beibehalten.
- Vor der Meldung die öffentliche Seite aufrufen und den Download der betreffenden Plattform prüfen. Die angezeigte Buildnummer, der Dateiname und die SHA-256-Prüfsumme müssen zum geprüften Paket passen. Dafür steht `node tests/downloads.mjs` bereit.
- Bei jeder Buildmeldung die Plattform, die geprüfte Buildnummer und ausschließlich die obige URL nennen. Die Adresse bleibt unverändert, auch bei Einzelbuilds und Fehlerkorrekturen.
- Keine alternativen Downloadwege anbieten oder ausprobieren. Das gilt auch für direkte GitHub-Links, CI-Artefakte, Chat-Anhänge, Tailscale und temporäre Server. Bei Problemen die bestehende Bereitstellung reparieren und den Build erst nach erfolgreicher Prüfung als verfügbar melden.
