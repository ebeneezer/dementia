# Dementia – verbindliche Projektvorgaben

## Builds bereitstellen und melden

Für Android, macOS, Windows und Web gilt dauerhaft dieselbe Downloadadresse.

https://ebeneezer.github.io/dementia/

- Den neuesten geprüften Build jeder Plattform über die [bestehende Veröffentlichung](README.de.md#einzelne-geprüfte-builds-bereitstellen) auf dieser Seite bereitstellen. Einzelne Plattformen können unabhängig voneinander erscheinen.
- Vor der Meldung die öffentliche Seite aufrufen und den Download der betreffenden Plattform prüfen. Die angezeigte Buildnummer, der Dateiname und die SHA-256-Prüfsumme müssen zum geprüften Paket passen. Dafür steht `node tests/downloads.mjs` bereit.
- Bei jeder Buildmeldung die Plattform, die geprüfte Buildnummer und ausschließlich die obige URL nennen. Die Adresse bleibt unverändert, auch bei Einzelbuilds und Fehlerkorrekturen.
- Keine alternativen Downloadwege anbieten oder ausprobieren. Das gilt auch für direkte GitHub-Links, CI-Artefakte, Chat-Anhänge, Tailscale und temporäre Server. Bei Problemen die bestehende Bereitstellung reparieren und den Build erst nach erfolgreicher Prüfung als verfügbar melden.
