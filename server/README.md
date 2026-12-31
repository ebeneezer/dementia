# Automatische Speichervergabe ab Build 2001

**Betriebsstand vom 30. Dezember 2026.** Die öffentliche Vergabe über Zoraxy ist aktiv. Im Oldfire DC sind zehn private Bestände vorbereitet. Der Dienst läuft im isolierten Docker-Netz. Die bisherigen drei Entwicklungs- und Testbuckets bleiben getrennt. Der [Prüfstand](../referenzen/Tranche-2-Pruefstand.md) dokumentiert den gemeinsamen Test mit Chromium und WebKit.

## Bedienung und Grenzen

Ein neues, leeres Profil verbindet sich beim Start ohne Anmeldung. Wiederholungen derselben Vergabe belegen einen einzigen Platz. Bestehende eigene S3-Zugänge bleiben bestehen. Zuvor ausschließlich lokale Notizen werden erst auf ausdrücklichen Wunsch über **Dementia Cloud verbinden** einbezogen. Nach Abmeldung im Web bleibt das neue Profil lokal, bis ein Code eingegeben oder die Cloud erneut aktiviert wird.

Die zehn Plätze sind der gewählte Startwert für die öffentliche Vorschau. Die Zahl entspricht der Länge der Liste privater Buckets in der Dienstkonfiguration. Weder Bytes noch Objektzahl sind pro Bestand limitiert. Die verfügbare Clusterkapazität begrenzt den Speicher. Auch bei voller Vergabe kann ein Gerät einen vorhandenen Bestand per Code öffnen. Ab Build 2002 wird die ungenutzte Reservierung nach erfolgreichem Beitritt freigegeben. Ein Beitritt lässt einen bereits aktivierten Bestand bis zum Ablauf der regulären Monatsfrist bestehen. Bei einem Netzfehler versucht die App die Einrichtung erneut. Bei erschöpften Plätzen bleibt sie lokal und bietet eine erneute Verbindung an.

Die Vergabe ist anonym. Jeder kann Plätze belegen, auch mehrfach mit neuen Profilen. Der Dienst begrenzt die Vergabe auf drei neue Bestände pro Quelladresse und Minute und verarbeitet insgesamt bis zu 6.000 Anfragen pro Minute. Die Adresse beruht auf dem letzten von der vorgeschalteten Proxykette gesetzten Eintrag. Der feste Bucket-Vorrat ist die maßgebliche Grenze. Ein einzelner aktiver Bestand kann den verfügbaren Speicher erschöpfen. Freien Platz und Wachstum des gemeinsam genutzten Pools überwachen.

## Geräte hinzufügen ab Build 2004

Die Benutzer wählen auf jedem Gerät explizit **Gerät hinzufügen** oder **Code scannen**. Die Anzeige registriert mit `offer` nur eine zeitlich begrenzte Anfrage. Auch eine vorläufige Reservierung kann eine solche Anfrage stellen. Sie kann weder Daten lesen noch eine Freigabe ausliefern. Beim Scannen bindet `scan` die Anfrage an einen privaten Abholbeleg. Der angezeigte Gerätetyp dient nur als Hinweis. Erst nach Bestätigung am bisherigen Gerät und Aktivierung des Bestands erzeugt der Client die Freigabe. Der Dienst prüft die Identität des Ausstellers und vermittelt den verschlüsselten Gerätecode nur an den ersten Scanner. Die älteren QR-Formate aus Build 2002 bleiben lesbar. Vor einem erneuten Koppeln beide Geräte aktualisieren.

## Beitritt ab Build 2002

- `reserve` ordnet einen freien Platz dauerhaft einem Prüfwert in `state/activity.json.reservations` zu. Die Reservierung gibt keine S3-Rechte und erzeugt keine Objekte. Beim nächsten Vergabevorgang wird eine seit einem Kalendermonat nicht erneuerte leere Reservierung freigegeben. `claim` aktiviert den Platz beim ersten Schreiben oder Freigeben. Bei einem Neustart hat ein vorhandener S3-Anspruch Vorrang.
- Vor einem Wechsel liest und entschlüsselt der Client den Zielbestand und prüft die Ordnerstruktur. Bei vorhandenen Daten verlangt er die Zustimmung zur Übernahme. Bei Abbruch bleibt die bisherige Verbindung erhalten. Für die spätere Freigabe speichert er den bisherigen Zugangsbeleg verschlüsselt zusammen mit der neuen Verbindung. Erst nach vollständigem Abgleich sendet er `release` mit beiden Belegen. Der Dienst entfernt ausschließlich die zugehörige leere Reservierung. Ein verlorener Antwortversuch darf wiederholt werden. Es gibt keinen S3-Löschvorgang.
- `qr` vermittelt einen verschlüsselten Gerätecode im Arbeitsspeicher. Bis zu 256 Übertragungen sind gleichzeitig möglich. Einmaliger Abruf, Abbruch, drei Minuten Frist oder Dienstneustart beenden die Gültigkeit. Ein zufälliger Schlüssel im QR-Code schützt den Gerätecode. Der Browser behält bei einer Beitrittsanfrage zusätzlich einen eigenen geheimen Abholbeleg. Der Dienst erhält keine Kamerabilder. Die Abholung bestätigt keine abgeschlossene Synchronisation. Die erteilte Gerätefreigabe bleibt auch nach Ablauf der Anzeige bestehen. Ungenutzte Freigaben am Hauptgerät entziehen.
- `delegate` erlaubt einem bereits freigegebenen Gerät, eine einzelne weitere Freigabe anzuhängen. Der Dienst prüft den bisherigen ETag und die Kennung des freigebenden Geräts. Das Hauptgerät liest den neuen Eintrag über eine zusätzliche verschlüsselte Nachricht und übernimmt ihn bei der nächsten eigenen Veröffentlichung. Ein Widerruf betrifft jeweils die ausgewählte Freigabe. Bei Verlust eines Geräts auch die übrigen Freigaben prüfen. Build 2001 kennt diese zusätzlichen Einträge nicht und kann sie beim Ändern der Geräteliste verwerfen.

## Datenweg

- Der Client erzeugt den Wiederherstellungscode lokal. Vor dem ersten Netzaufruf speichert er ihn verschlüsselt im Profil. Bei einem Abbruch nach der ersten Veröffentlichung öffnet er den bestehenden Bestand mit diesem Code.
- Der Client sendet über HTTPS einen vom zufälligen Gerätecode abgeleiteten Zugangsbeleg. Der Dienst speichert dessen SHA-256-Prüfwert. Der Beleg ist vertraulich. Anfragen und Antworten dürfen weder in Zugriffsprotokollen noch im Cache landen. Notizschlüssel und Gerätecodes bleiben auf den Clients.
- `POST https://dementia.mraus.de/.dementia/v1/storage` unterstützt neben den Beitrittsfunktionen `claim`, `open`, `sign`, `publish` und `active`. Der Dienst ordnet die vorbereiteten Buckets über `dementia/v1/claim` zu. Die erste Zuteilung verwendet `If-None-Match: *`. Nur der Besitzer kann die verschlüsselten Freigaben und Zugangsprüfwerte in `dementia/v1/access` bedingt ersetzen. Entzogene Geräte erhalten keine weiteren Signaturen. Bereits ausgestellte Signaturen können bis zum Ende ihrer Gültigkeit nutzbar bleiben.
- Für LIST, GET und bedingtes PUT signiert der Dienst die konkrete Anfrage. Der Client überträgt die verschlüsselten Datensätze direkt zu RGW. Der Dienst signiert weder Löschungen noch frei wählbare Pfade oder Bucket-Einstellungen. Bei Ausfall des Dienstes bleibt die lokale Kopie verfügbar. Die nächste Netzsynchronisation benötigt den Dienst.
- Der Dienst läuft als Einzelinstanz. Er lädt die Freigaben beim Start aus S3. Vor einem Wechsel der Instanz die alte Instanz anhalten. Parallelbetrieb mit unabhängigen Freigabe-Caches ist nicht vorgesehen.
- Die angezeigte Belegung summiert die in der S3-Liste gemeldeten Objektgrößen, einzeln auf 4.096 Byte aufgerundet. Zehn separate Objekte zu je 20.000 Byte belegten im Testbucket 200.000 Byte logisch und 204.800 Byte nach Rundung. Zehn GET-Anfragen änderten beide Werte nicht. Der physische Aufwand für EC, Metadaten und Index wird nicht als Kontingent angezeigt.

## Medien ab Tranche 3

Der Dienst signiert für `dementia/v1/media/<UUID>/<Blocknummer>` ausschließlich GET und erstmalige PUTs mit Prüfsumme und `If-None-Match: *`. Für reparaturbedürftige oder unvollständige Übertragungen bleibt der Textabgleich verfügbar. Der Wartungsdienst akzeptiert nur den bekannten Pfad mit einer Blocknummer von 0 bis 1.048.575. Die bisherige Monatsfrist gilt unverändert.

Für bestehende T2-Buckets ergänzt `node server/prepare-retention.mjs lab` beziehungsweise `preview` die Löschregel des Wartungsbenutzers um `media/*`. Das Werkzeug vergleicht zuvor die vorhandenen Regeln, bewahrt andere Einträge und liest die geänderte Richtlinie zurück. Der Vergabedienst erhält keine Löschrechte. Erst die Regeln und beide Module aktualisieren, dann die drei Clients veröffentlichen. Bei einer Rückkehr zu T2 wären Bestände mit Medien für die alte Wartung unbekannt.

## Betrieb in Oldfire

Einrichtung über [prepare.mjs](prepare.mjs) auf Dev als `idoc` mit privatem Konfigurationsverzeichnis außerhalb des Projekts. Das Werkzeug benötigt den administrativen Zugang zum PVE-Knoten ausschließlich für die Ersteinrichtung. Der laufende Dienst erhält nur `issuer.json`. Die Datei `setup.json` mit den Angaben des Bucket-Eigentümers bleibt unter `~/.config/dementia/issuer-preview/` auf Dev. Beide Dateien vor Verlust schützen und nie in Pakete aufnehmen.

Auf dem Docker-Host im LXC 109 (Debian 13, bei der Inbetriebnahme auf Hedwig) liegen [compose.yaml](compose.yaml), die beiden privaten Konfigurationen, der Quelltext in `app/` und `state/` unter `/opt/dementia-issuer`. Die beiden Container verwenden Alpine Linux 3.25 und Node.js 24.24.0. Beide arbeiten unprivilegiert mit schreibgeschützter Konfiguration, ohne SSH, Docker-Socket oder veröffentlichten Host-Port.

Im internen Netz `zoraxy-dementia` mit Subnetz `172.31.253.0/29` ist Zoraxy unter `172.31.253.2` erreichbar, der Vergabedienst unter `172.31.253.3:8080`. Der Wartungsdienst hat `172.31.253.4` und keinen Netzwerkdienst. Bei Neuerstellung des Proxycontainers dessen Netzwerkzuordnung mit `docker network connect --gw-priority -1 --ip 172.31.253.2 zoraxy-dementia zoraxy` wiederherstellen und die Standardroute kontrollieren. Für den Dienst verweist `dementia.mraus.de` auf Zoraxy im privaten Netz. Das öffentliche TLS-Zertifikat wird geprüft.

Die virtuelle Route auf dem bestehenden Host `dementia.mraus.de` leitet ausschließlich das Präfix `/.dementia/` an `172.31.253.3:8080` weiter. Der Dienst erwartet nach Entfernen des Präfixes `/v1/storage`. Die vier S3-Ziele bleiben unverändert. Für einen Rückbau nur die virtuelle Route entfernen. Keine Benutzer oder Buckets löschen. Für die Funktionsprüfung ohne Platzverbrauch OPTIONS mit einem zulässigen Ursprung und POST mit `op=open` und einem ungültigen Beleg prüfen. Die erwarteten Antworten sind 204 und 403.

## Inaktivität

Der Client erzeugt eine UUID für den verschlüsselten Bestand. Der Dienst erkennt ihn am zugeteilten Bucket. Das Hauptgerät verwendet die Kennung `owner`. Jede zusätzliche Freigabe erhält eine UUID. Mehrere Installationen mit demselben Code teilen sich eine Freigabe. Ein Widerruf erfasst alle Kopien dieses Codes. Der Dienst erfasst die Aktivität gemeinsam für den Bucket. Er kann derzeit keine einzelne inaktive Installation erkennen oder deren Offline-Kopie entfernen.

**Seit 30. Dezember 2026 für alle zehn Vorschauplätze aktiv.** Die Frist gilt gemeinsam für alle Geräte eines Bestands. [Ein Kalendermonat in UTC](inactivity.mjs) endet am selben Tag des Folgemonats, ersatzweise an dessen letztem Tag. Der Dienst fasst Aktivitätsmeldungen bis zu einer Minute zusammen und rechnet diese Minute zugunsten des Benutzers dazu. Beide Dienste prüfen einmal pro Minute.

- Einrichtung, Änderungen der Freigaben, Signaturen für den Abruf und Versand von Datensätzen sowie die gemeldete Nutzung einer geöffneten Notiz zählen. Auch eine danach fehlgeschlagene Übertragung kann die Frist verlängern. Bloßes Auflisten und regelmäßiges Abfragen der Freigaben verlängern sie nicht. Offline-Nutzung kann der Dienst erst bei einer erneuten Meldung berücksichtigen.
- [dementia-issuer](issuer.mjs) speichert die Zeiten in `state/activity.json`. Fehlende oder unplausible Werte lösen keine Löschung aus. Der Dienst sperrt fällige Bestände innerhalb derselben Warteschlange wie die Vergabe. [Aufträge](retention.mjs) in `state/activity.json.retiring` bleiben über Neustarts wirksam. Ab dann sind Abruf, Schreibzugriff und Wiedervergabe gesperrt. Der Vergabedienst hat keine Löschrechte.
- [dementia-prune](prune.mjs) liest Zeit und Auftrag schreibgeschützt. Vor der ersten Löschung prüft er zusätzlich Uhrzeit des Gateways, ausgeschaltete Versionierung, alle Seiten der Objektliste, Alter, Anspruch und Kennung der Freigabedatei. Unbekannte Objekte oder neuere Änderungen verhindern die Löschung. Der Dienst entfernt erst die Datensätze, dann die Freigaben und zuletzt den Anspruch. Er kann keinen Bucket löschen oder anlegen und keine Notiz lesen.
- Die Quittung unter `state/receipts/` erlaubt die Wiederaufnahme nach einem Abbruch. Der Platz wird erst nach leerer Objektliste und unabhängiger Kontrolle von Anspruch und Freigabe wieder frei. Die alten Geräte erhalten keinen Zugang zum nächsten Bestand. Lokale Kopien können ausdrücklich in einem neuen Bestand gesichert werden. Ein abgelaufener Wiederherstellungscode stellt keine gelöschten Daten wieder her.

### Einrichtung und Kontrolle

`npm ci --prefix server --ignore-scripts` installiert die festgelegten Abhängigkeiten. Auf Dev richtet `node server/prepare-retention.mjs lab` beziehungsweise `preview` einen eigenen RGW-Benutzer mit Lese- und Löschrechten ein. Nur die Regeln für die ausgewählten Buckets werden ergänzt. Die private `prune.json` des jeweiligen Bestands getrennt vom Vergabezugang behandeln. Für den laufenden Dienst in Oldfire ist die Datei `issuer-enabled.json` mit `retention: true` als `issuer.json` installiert. Der Laborzugang bleibt auf Dev. In den Ordner `app/` gehören für diesen Quellstand `issuer.mjs`, `sharing.mjs`, `validation.mjs`, `start.mjs`, `inactivity.mjs`, `retention.mjs`, `prune.mjs` und `server/node_modules/`. Der Benutzer 1000 benötigt Schreibzugriff auf `state/` im Vergabedienst sowie auf `state/receipts/` im Wartungsdienst.

Zur Kontrolle im Containerhost `docker compose ps`, `docker compose logs --tail 30 issuer prune` und `docker exec dementia-issuer node /app/inactivity.mjs /run/issuer.json` verwenden. Der letzte Befehl zeigt die rechnerische Frist vor der zusätzlichen Sicherheitsminute. Ein freier Platz ohne Zeitstempel erscheint als `unknown`. Bei Fehlern den Wartungsdienst anhalten, den betroffenen Auftrag und die Objektliste prüfen. Sperren und Quittungen bei einem Versionswechsel beibehalten. Bei noch offenen Aufträgen keine ältere Vergabe ohne Sperrprüfung starten.

## D-30 – Freigaben für Originale ab Vorschau 3009

[Der Freigabedienst](sharing.mjs) nutzt den vorhandenen POST-Endpunkt `/v1/storage`. Jede Anfrage enthält `op: "share"`, `action`, `bucket` und `proof` des **eigenen** Bestands. Die Vergabe prüft die aktive Geräteberechtigung nach vollständigem Empfang in derselben Warteschlange wie Geräteentzug, Rechteänderungen und Stilllegung. Reservierungen und Bestände ohne veröffentlichten Zugang genügen nicht. Weder Einladung noch Annahme verleihen S3-Rechte am fremden Bestand.

Die folgenden Aktionen verwenden UUIDs für Personen, Freigaben, Datensätze und Anhänge. `Share` enthält `id`, `owner`, `recipient`, `root`, `kind` (`note` oder `folder`), `status` (`pending` oder `accepted`), `role` (`view` oder `edit`), `version` und `rights`. Eigentümer und angenommene Empfänger erhalten außerdem `scope` mit den sortierten UUID-Listen `records` und `attachments`. Bei einer einzelnen Notiz darf nur die gewählte Notiz in `records` stehen. Der Server prüft die eindeutigen Kennungen und die Zugehörigkeit zur freigegebenen Menge. Die Baumstruktur und die tatsächlichen Verweise im verschlüsselten Dokument prüfen die Clients.

| Aktion | Weitere Felder | Ergebnis |
|---|---|---|
| `identity` | optional zusammen `publicKey`, `privateBox` | Eigene `person` und gegebenenfalls das bereits hinterlegte Paar. Bei gleichzeitiger Einrichtung gilt das erste Paar. |
| `lookup` | `person` | Nur `person` und `publicKey`. |
| `list` | – | Eigene `person` und `shares` mit selbst erteilten und selbst empfangenen Freigaben. Keine Inhalte oder Schlüssel. |
| `invite` | neue `id`, `recipient`, `root`, `kind`, optional `role`, `scope`, `box`, `ownerBox`, `recipientBox` | Offene `Share`, standardmäßig `view`. Jede Person erhält eine eigene Freigabe mit getrennten Schlüsselumschlägen. |
| `accept` | `id` | Angenommene `Share`. Nur der benannte Empfänger darf annehmen. |
| `role` | `id`, `role` | Aktualisierte `Share`. Nur der Eigentümer darf die Rolle ändern. |
| `read` | `id` | `Share`, `box` und eigener Umschlag `envelope`. Nach einer Bearbeitung durch den Empfänger erhält ausschließlich der Eigentümer zusätzlich `baseBox`. |
| `write` | `id`, `base`, `scope`, `box` | Aktualisierte `Share`. Nur der Eigentümer darf den Umfang ändern. Bearbeiter benötigen ein angenommenes Recht `edit`. |
| `put` | `id`, `base`, `attachment`, `index`, `box` | Nur der Eigentümer legt einen unveränderlichen Block ab. Identische Wiederholung möglich. |
| `get` | `id`, `base`, `attachment`, `index` | `box` des Blocks. HTTP 404 kennzeichnet bei dieser Aktion einen erlaubten, noch fehlenden Block. |
| `revoke` / `leave` | `id` | Der Eigentümer widerruft oder der Empfänger verlässt die Freigabe. |
| `stop` | `root` | Beendet alle direkten Freigaben des Eigentümers für dieses Original einschließlich offener Einladungen. Ein Recht über einen anderen Hauptordner bleibt erkennbar und unabhängig widerrufbar. |

`base` muss der aktuellen `version` entsprechen. Die Zähler `version` und `rights` beginnen bei 1. Die Annahme, jede tatsächliche Rollenänderung und jedes `write` erhöhen `version`. Nur Rollenänderungen erhöhen auch `rights`. Vor dem Nachsenden eines Entwurfs Freigabe-ID, Rolle und `rights` mit dem gespeicherten Stand vergleichen. Nach Entzug oder zwischenzeitlicher Herabstufung keinen alten Entwurf senden. Bei HTTP 409 den aktuellen Stand erneut lesen. HTTP 403 verweigert den Zugriff. Ein Netzausfall beweist keinen Entzug.

Der Dienst hält für den Dreiwegeabgleich den letzten vom Eigentümer geschriebenen Stand fest. Weitere Änderungen des Empfängers ersetzen nur die aktuelle Fassung. Erst ein erfolgreicher Schreibvorgang des Eigentümers entfernt die bisherige Basis. Ein vom Bearbeiter eingereichtes `baseBox` hat keinen Einfluss.

Öffentliche Schlüssel liegen als Base64url-kodiertes P-256-SPKI vor. Alle Umschläge und Inhalte verwenden `IV.Chiffretext` in Base64url ohne Füllzeichen. Jeder Umschlag darf bis zu 8.192 Zeichen enthalten, ein Dokument bis zu 8.388.608 und ein Medienblock bis zu 1.500.000. Die Blocknummer liegt zwischen 0 und 1.048.575. Für eine neue Datei zuerst die neue UUID ins Dokument aufnehmen, dann die Blöcke übertragen. Entfernte UUIDs verlieren sofort den Zugriff auf ältere Blöcke. Große Anfragen bis 9 MiB sind nur für `invite`, `write` und `put` zugelassen.

Der Dienst benötigt `activityPath` und genau eine schreibende Instanz. Im privaten Verzeichnis `<activityPath>.shares/` liegen die Zuordnungen, Rechte, verschlüsselten Umschläge, Dokumentstände und Medienblöcke. Die Freigabedaten liegen damit vorerst auf dem Datenträger des Dienstes. Der atomar ersetzte Index entscheidet über die Berechtigung. Stilllegung eines Bestands entfernt beide Richtungen der Zusammenarbeit vor der Wiedervergabe. Zurückgezogene Freigabe-UUIDs bleiben gesperrt. Die lokale Prüfung ersetzt keinen Lasttest oder die Abnahme auf den vier Endgeräten. Der öffentliche Vorschaudienst auf Oldfire unterstützt Freigaben seit Build 3009. Zum Aktualisieren gehören neben `issuer.mjs` auch `sharing.mjs` und `validation.mjs` in das Verzeichnis `app/`.

## Tests

`node --test tests/issuer.mjs tests/retention.mjs tests/sharing-service.mjs` prüft die Vergabe, die Bindung der Signatur an den Bestand, den Widerruf, Neustarts, die Frist und den Abbruch einer Löschung. Der [lokale Prüfstand](../tests/sharing-service-fixture.mjs) startet den HTTP-Dienst mit drei unabhängigen Beständen und simuliert ausschließlich den S3-Transport. Mit `sharingFixture(undefined,0)` bleiben alle drei Plätze zunächst frei. Die Playwright-Standardprofile sind von der automatischen Vergabe ausgenommen.

Die folgenden Tests benötigen die beiden leeren privaten Laborbuckets und `prune.json` aus der Laboreinrichtung. Die Vergabe läuft lokal, die verschlüsselten Daten gehen per HTTPS direkt an Oldfire. [Die Laborprüfung](../tests/lab.mjs) verwirft den Lauf bei belegten Buckets. Nach dem Test springt die Uhr ausschließlich im Testprozess vor. Der Wartungsdienst löscht die Testobjekte und kontrolliert beide Buckets. Die Läufe nacheinander starten.

```sh
export DEMENTIA_TEST_DIST=artifacts/Tranche-3-Build-3001/web
export DEMENTIA_CLOUD_TEST="$HOME/.config/dementia/issuer-lab/issuer.json"
cargo build --locked -p dementia-core --example device
node tests/triple.mjs
node tests/cloud.mjs
DEMENTIA_PAIR_FRESH=1 node tests/cloud.mjs
DEMENTIA_PAIR_TIMING=1 node tests/cloud.mjs
```
