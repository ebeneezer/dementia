# Dementia im Oldfire DC

Die [automatische Speichervergabe ab Build 2001](server/README.md) ist über `https://dementia.mraus.de/.dementia/v1/storage` aktiv und nutzt eigene private Buckets. Die Größen- und Objektgrenzen der folgenden manuellen Entwicklungszugänge gelten ausschließlich für diese Zugänge.

## Zugang für die Implementierung

Der S3-Endpunkt ist [dementia.mraus.de](https://dementia.mraus.de/), die Signaturregion `us-east-1`. Das Gateway verwendet S3 mit Pfadadressierung. Das Feld `endpoint` enthält nur den HTTPS-Ursprung. Auf Dev liegen die Verbindungen als private JSON-Dateien unter `/home/idoc/.config/dementia/oldfire/`. Jede Datei entspricht `GatewayAccess` in [src/rgw.ts](src/rgw.ts). Die Anwendung übernimmt die Zugangsdaten über ihren Einrichtungsdialog.

| Datei auf Dev | Bucket | Zweck |
|---|---|---|
| `rgw.json` | `dementia-development` | Entwicklungsbestand einrichten und Geräte freigeben |
| `rgw-device.json` | `dementia-development` | Zweites Gerät mit eigenem S3-Schlüssel und Freigabecode verbinden |
| `rgw-test.json` | `dementia-test-integration` | `DEMENTIA_RGW_TEST` für den wiederholbaren Integrationstest |
| `rgw-sync-test.json` | `dementia-test-sync` | `DEMENTIA_RGW_SYNC_TEST` für den ersten Testlauf mit leerem Bucket |

Die Dateien gehören `idoc` und haben Modus 0600. Die Schlüssel sind gültig, bis sie gesperrt oder ersetzt werden. Nur Dateipfade weitergeben. Die Schlüssel weder ins Repository oder Chatprotokoll noch in Web-Builds oder Apps übernehmen. Für weitere Geräte eigene Zugänge einrichten. Die Dateien enthalten keine Schlüssel zur Entschlüsselung der Notizen. Für die spätere öffentliche App steht die automatische Ausgabe kurzlebiger Zugänge noch aus.

Das Entwicklungslimit beträgt rund 1 GB und 10.000 Objekte, je Testbucket rund 100 MB und 2.000 Objekte. CORS ist auf Loopback für Vite und Playwright (Ports 5173 und 4173) sowie die Tauri-Ursprünge beschränkt. Der Gerätezugang darf Datensätze schreiben und die Freigabe lesen. Nur der Einrichtungszugang darf die Freigabe ändern. Beide dürfen keine Objekte löschen. Der Eigentümer der Buckets, die Systemkennung des Dashboards und die vier App-Zugänge sind getrennt.

## Funktionsweise

Ein Bucket ist ein Behälter für S3-Objekte. Eine Notiz erhält den Objektnamen `dementia/v1/records/<UUID>`. Ihr Titel, Inhalt und die Zuordnung zum Ordner sind verschlüsselt. RGW nimmt signierte HTTP-Anfragen entgegen und spricht intern mit RADOS. Ein Client sieht weder die physischen Laufwerke noch die einzelnen Gateway-Prozesse.

```text
Web, macOS, Android
        │ HTTPS · dementia.mraus.de
        ▼
OPNsense → Zoraxy auf docker.oldfire.de
                ├── siegfried.oldfire.de:7480 ─┐
                ├── hubert.oldfire.de:7480    ─┤
                ├── hedwig.oldfire.de:7480    ─┼── gemeinsame Ceph-Zone
                └── hulda.oldfire.de:7480     ─┘
```

**Betriebsstand vom 30.12.2026.** Auf vier Knoten laufen jeweils ein S3-Gateway und ein interner RGW-Prozess für die Verwaltung. `ceph -s` meldet damit acht Daemons auf vier Hosts. Bertas Opteron 6168 unterstützt die vom PVE-Paket benötigte SSE4.1-Instruktion `pinsrq` nicht. Berta bleibt auf Wunsch für RGW ausgenommen. Das Ceph Dashboard läuft auf allen fünf Managern.

## Was beim Ausfall des zentralen Speichers passiert

Die verschlüsselte lokale Arbeitskopie bleibt auch nach dem Hochladen erhalten. Auf den nativen Clients liegt sie im App-Verzeichnis, im Browser in IndexedDB. Auch der Zugriff auf den lokalen Schlüssel muss offline funktionieren. Das Löschen der App-Daten oder des Browserprofils kann diese Kopie und ihren Schlüssel entfernen.

1. Zuerst speichert Dementia lokal. Erst nach der lokalen Bestätigung darf der Abgleich die Änderung versenden.
2. Zu jeder übertragenen UUID merkt sich der Client den vom Gateway bestätigten ETag und die dazugehörige lokale Revision. Bis zur Bestätigung bleibt die aktuelle lokale Fassung ausstehend. Die nächste Änderung darf schon gespeichert werden.
3. Nach einem Neustart vergleicht der Client die lokalen Revisionen mit den Bestätigungen. Bei Verbindungsfehlern wiederholt er den Versand mit wachsenden Abständen und beim nächsten Online-Ereignis. Die jeweils letzte lokal gespeicherte Fassung genügt.
4. Eine neue UUID wird mit `If-None-Match: *` angelegt. Eine bekannte UUID darf nur mit `If-Match` und dem bestätigten ETag ersetzt werden. Bei einem Konflikt liest der Client die Gegenfassung. Ein identischer bereits übertragener Datensatz gilt als bestätigt. Abweichende Fassungen bleiben erhalten.
5. Leere Listen, fehlende Objekte und Netzwerkfehler lösen keine lokale Löschung aus. Für eine Löschung dient ein ausdrücklich verschlüsselter Löschvermerk. Nach dem vollständigen Verlust eines Buckets muss ein eigener Wiederherstellungslauf die erhaltenen Kopien abgleichen, bevor sie erneut veröffentlicht werden.

Seit Tranche 3 bleiben lokal gespeicherte Originale auch nach bestätigter Übertragung erhalten. Die Arbeitskopie schützt nur die auf dem Gerät vorhandenen Daten. Der Client lädt Originale blockweise unter `dementia/v1/media/<UUID>/<Nummer>`. Die [Sicherung](README.de.md#den-gesamten-bestand-sichern) setzt einen abgeschlossenen Abgleich voraus und prüft alle Teile.

## Einrichtung im PVE-Cluster

PVE 9.3.1 und Ceph Tentacle 20.2.5 nutzen die PVE-Pakete ohne cephadm-Orchestrator. Vor Änderungen den aktuellen Stand prüfen.

```sh
pveversion
ceph -s
ceph versions
ceph osd pool ls detail
ceph osd crush rule dump ec42_host_pair
ceph osd crush rule dump ssd_host_resilient
apt-cache policy radosgw
apt-get -s install --no-install-recommends radosgw
```

### 1. Speicher festlegen

Ein Bucket hat ein Placement. Es ordnet seine Bestandteile getrennt zu. Die bestehenden Pools enthalten eigene RADOS-Namensräume für Dementia. Die Schreibweise ist `Pool:Namensraum`.

| Aufgabe | Ziel für Dementia |
|---|---|
| Verschlüsselte Objekte | `rbd_ec42_nocomp:dementia.data` |
| Bucket-Index | `rbd_rep_nocomp_ssd:dementia.index` |
| Verwaltung unvollständiger Multipart-Uploads | `rbd_rep_nocomp_ssd:dementia.extra` |

Die Anwendung `rbd` und die CRUSH-Regeln der PVE-Pools bleiben unverändert. `ec42_host_pair` verteilt sechs Fragmente auf drei Hosts mit je zwei OSDs. Der Pool arbeitet mit `min_size=4`. Der replizierte Pool verteilt drei Kopien über verschiedene SSD-Hosts. Ein HDD-Zwang besteht bei den regulären Pools im Oldfire-Cluster nicht.

Die neu eingerichteten Systempools `.rgw.root`, `default.rgw.control`, `default.rgw.meta` und `default.rgw.log` nutzen die vorhandene Regel `ssd_host_resilient` mit drei Kopien und `min_size=2`. Jedes Gateway hat Lesezugriff auf MON und MGR sowie OSD-Rechte auf diese vier Pools und die drei benannten Namensräume. Die Rechte bestehender RBD-Clients bleiben unverändert. Poolweite Rechte können auch weitere Namensräume erfassen.

### 2. Die gemeinsame Zone einrichten

Zone und Zonengruppe heißen jeweils `default`. Das Placement `dementia` wurde einmal im Cluster angelegt. Die folgenden Befehle dokumentieren die Einrichtung. Auf dem bestehenden Cluster zur Kontrolle `radosgw-admin zone placement get --rgw-zone default --placement-id dementia` verwenden.

```sh
radosgw-admin zonegroup placement add --rgw-zonegroup default --placement-id dementia
radosgw-admin zone placement add --rgw-zone default --placement-id dementia \
  --data-pool rbd_ec42_nocomp:dementia.data \
  --index-pool rbd_rep_nocomp_ssd:dementia.index \
  --data-extra-pool rbd_rep_nocomp_ssd:dementia.extra
```

Das Placement vor dem Anlegen des ersten Buckets dem vorgesehenen S3-Benutzer zuordnen. Gateway und S3-Benutzer verwenden unterschiedliche Schlüssel. Zugangsdaten bei der Benutzeranlage nur in geschützte Dateien schreiben. Für den ersten Versuch einen eigenen privaten Testbucket mit Größenbegrenzung verwenden. Mit `radosgw-admin bucket stats --bucket=<Name>` die Zuordnung prüfen.

### 3. Betrieb und Zugriff

Pro Knoten gibt es eine eigene CephX-Identität und einen lokalen Keyring im Dienstverzeichnis. Die gemeinsame PVE-Konfiguration blieb unverändert. Die jeweilige systemd-Unit setzt `CEPH_CONF` auf `/etc/ceph/rgw.dementia-<knoten>.conf`. Sie beschränkt den Netzwerkzugriff mit `IPAddressDeny` und `IPAddressAllow` auf Loopback, den Docker-Host und die Ceph-Adressen der Knoten. Beast bindet ausschließlich an die lokale Verwaltungsadresse auf TCP 7480. Für die Zoraxy-Ziele werden DNS-Namen verwendet.

```sh
knoten=$(hostname -s)
dienst="ceph-radosgw@rgw.dementia-$knoten.service"
systemctl status "$dienst"
systemctl cat "$dienst"
ceph -s
```

- Der CNAME `dementia.mraus.de` verweist auf `gw.oldfire.de`. Die vorhandenen OPNsense-Regeln für TCP 80 und 443 leiten an den Docker-Host weiter. Die Ports 7480 und 8443 sind keine öffentlichen Ziele dieser Regel.
- Intern gelten zwei zusätzliche IPv4-Regeln ausschließlich am Eingang `MDN_iDoc` für die Quelle `192.168.0.0/24`. OPNsense leitet TCP 80 und 443 zum DNS-Alias `Oldfire_Web_GW` (`gw.oldfire.de`) jeweils auf denselben Port des bestehenden Ziels `docker` (`docker.oldfire.de`) um. Die Regeln gelten für alle HTTPS- und HTTP-Namen auf dieser Zieladresse. Andere Zieladressen und Mandantennetze sind ausgenommen. Es gibt keine zusätzliche pauschale Firewall-Freigabe.
- Zoraxy 3.3.5 verwaltet das Zertifikat mit dem vorhandenen Let's-Encrypt-Konto und automatischer Erneuerung. Die vier aktiven Upstreams sind gleich gewichtet. Uptime Monitor und automatische Ausweichfunktion sind aktiv, Sitzungsbindung und Zugriffsprotokoll für diese Regel deaktiviert. Host, Pfad, Query und signierte Header müssen erhalten bleiben.
- TLS endet an Zoraxy. Der interne Weg zu den Gateways verwendet HTTP. Die Gateways bieten ausschließlich die S3-API an. Das öffentliche Routing enthält keinen Zugang zur RGW-Administration.
- Neue Buckets benötigen eine eigene Zugriffsregel und CORS für die tatsächlichen App-Ursprünge. Der Browser muss `ETag` lesen können. Der Testbucket ist kein dauerhafter Zugang für Clients.
- OPNsense und der Docker-Host werden von PVE-HA betreut. Die vier Gateways verteilen die Last hinter einer gemeinsamen Zoraxy-Instanz.

### 4. Ceph Dashboard über Tailscale

[Ceph Dashboard](https://ceph.oldfire.de/) ist das Lesezeichen für Brave. Dieser Name bestimmt die Zoraxy-Regel und steht im Let's-Encrypt-Zertifikat. Die öffentliche DNS-Antwort verweist für die automatische HTTP-01-Prüfung weiterhin auf `gw.oldfire.de`. Der Aufruf der Oberfläche auf diesem Weg liefert HTTP 403, auch aus dem iDoc-LAN.

**Split-DNS für den Wartungszugang**

1. Auf OPNsense beantwortet Unbound Anfragen aus dem Tailscale-Adressbereich für `ceph.oldfire.de` mit einem CNAME auf `docker.ts.oldfire.de` (derzeit `100.83.2.88`). Die [Unbound-Konfiguration](https://docs.opnsense.org/manual/unbound.html#advanced-configurations) liegt unter `/usr/local/etc/unbound.opnsense.d/oldfire-ceph-ts.conf`. Die Einstellung `view-first: yes` behält die bisherigen Antworten für die übrigen Zonen bei.
2. Unter [Tailscale DNS](https://login.tailscale.com/admin/dns) als benutzerdefinierten Nameserver `100.110.86.28` (`opnsense.ts.oldfire.de`) eintragen und mit **Restrict to domain** auf `ceph.oldfire.de` begrenzen. Globale DNS-Einstellungen bleiben unverändert. [Tailscale unterstützt diese Aufteilung auch ohne MagicDNS.](https://tailscale.com/docs/reference/dns-in-tailscale)
3. Der Wartungsrechner muss die DNS-Einstellungen von Tailscale verwenden. Brave kann mit seinem normalen Profil und der Systemauflösung auf den Dienst zugreifen. Ein fest konfigurierter externer DNS-Resolver im Browser kann die interne Antwort umgehen.

```text
Wartungsrechner → Tailscale → Zoraxy auf docker.ts.oldfire.de:443
                               └── ceph-mgr-proxy:8181 im Netz zoraxy-ceph
                                      └── aktiver Manager auf <knoten>.ts.oldfire.de:8443
```

Zoraxy prüft mit der Regel `Ceph Dashboard - Tailscale` die direkte IPv4-Quelladresse gegen `100.64.0.0/10`. Die Regel vertraut keinen vom Client gelieferten Proxy-Headern. Das einzige Ziel ist `ceph-mgr-proxy:8181`. Zoraxy verwaltet das öffentliche Zertifikat und seine Erneuerung. Die S3-Regel bleibt davon getrennt.

Der [Tailscale-Adressbereich](https://tailscale.com/docs/concepts/tailscale-ip-addresses) wird auch für Carrier-Grade NAT verwendet. Deshalb lädt `ceph-zoraxy-ingress.service` auf dem Docker-Host vor Docker die Datei `/opt/ceph-dashboard/ingress.nft`. Für den gesamten lokalen TCP-Port 443 verwirft diese Regel Pakete mit einer Quelladresse aus `100.64.0.0/10`, die außerhalb von `tailscale0` eintreffen. Alle anderen Quellbereiche bleiben unberührt.

HAProxy läuft auf dem DC-Docker im LXC 109. Unter `/opt/ceph-dashboard/` liegen `compose.yaml`, `haproxy.cfg` und das öffentliche Ceph-Zertifikat `ceph.crt`. Der Container veröffentlicht keinen Host-Port. Im dedizierten Docker-Netz `zoraxy-ceph` akzeptiert er ausschließlich Zoraxy als Absender. Er prüft zusätzlich den Hostnamen und genau eine von Zoraxy übermittelte Tailscale-Adresse. Bei einer **Neuanlage** des Zoraxy-Containers dessen feste Netzzuordnung wiederherstellen und die Standardroute kontrollieren.

```sh
docker network connect --gw-priority -1 --ip 172.31.254.2 zoraxy-ceph zoraxy
docker exec zoraxy ip route show
```

Die fünf Manager binden das Dashboard über `mgr/dashboard/<knoten>/server_addr` an `siegfried.ts.oldfire.de`, `hedwig.ts.oldfire.de`, `hulda.ts.oldfire.de`, `hubert.ts.oldfire.de` und `berta.ts.oldfire.de`. Für nicht konfigurierte Manager ist Loopback voreingestellt. Port 8443 verwendet das vorhandene interne Zertifikat mit dem Namen `ceph-dashboard`. HAProxy prüft es gegen `ceph.crt` und diesen Zertifikatsnamen. Bei einem Wechsel des Ceph-Zertifikats muss die Vertrauensdatei im Container aktualisiert werden.

Die [Ceph-Standbys](https://docs.ceph.com/en/tentacle/mgr/dashboard/#proxy-configuration) beantworten `GET /` mit HTTP 303. [Zoraxy 3.3.5](https://github.com/tobychui/zoraxy/blob/v3.3.5/src/mod/uptime/uptime.go#L346-L383) meldet auch antwortende Standbys als erreichbar. HAProxy prüft deshalb selbst auf HTTP 200 und das Merkmal `cdFavicon` der Anmeldeseite. Die Datei `/favicon.ico` allein liefern auch die Standbys. Nach Dashboard-Updates die Prüfung kontrollieren. Während der Managerwahl kann kurz HTTP 503 auftreten.

```sh
# Auf einem PVE-Knoten
ceph mgr services
ceph -s

# Vom Wartungsrechner mit aktivem Tailscale
dig +short @opnsense.ts.oldfire.de ceph.oldfire.de
tailscale dns status
curl -fsS -o /dev/null -w '%{remote_ip} %{http_code}\n' https://ceph.oldfire.de/
```

Brave unter Linux zeigte in einer isolierten Testumgebung mit OPNsense als DNS-Resolver die Anmeldung über Tailscale mit gültigem Zertifikat und HTTP 200. Der Test verwendete keine browserseitigen Änderungen der Namensauflösung. Die Tailscale-Regel für `ceph.oldfire.de` wurde auf dem Docker-Host, Hedwig und Hulda bestätigt. Hedwig und Hulda erreichten über die normale Systemauflösung `100.83.2.88` mit gültigem Zertifikat und HTTP 200. Die API verlangte eine Anmeldung (HTTP 401). Über die öffentliche Zieladresse aus dem iDoc-Netz und über die Docker-LAN-Adresse lieferten Oberfläche und API jeweils HTTP 403. Ein direkter Verbindungsversuch vom Docker-Host zu HAProxy wurde abgewiesen.

Bei HTTP 403 auf dem Mac zuerst die Zieladresse im obigen `curl`-Test ablesen. `188.65.204.81` ist der öffentliche Weg. Die [macOS-Systemauflösung](https://tailscale.com/docs/reference/dns-in-tailscale) lässt sich mit `dscacheutil -q host -a name ceph.oldfire.de` prüfen. Erreicht der Mac über `curl` die Anmeldung, während Brave die Zugriffssperre anzeigt, zuerst Brave vollständig beenden und neu öffnen. Danach bei Bedarf die Wahl des DNS-Anbieters in Brave prüfen.

Für den Umschalttest vertauschte eine isolierte HAProxy-Instanz dreimal die Verbindungen zum aktiven Manager und zu einem Standby. Sie wählte jeweils automatisch den aktiven Manager. Bei einer Abfrage pro Sekunde traten während des Wechsels ein bis drei Antworten mit HTTP 503 auf. Die zusätzliche Zeit für die Wahl eines neuen Ceph-Managers wurde bei diesem Test nicht gemessen.

### 5. Object Gateway im Ceph Dashboard

Über das Dashboard sind [Gateways](https://ceph.oldfire.de/#/rgw/daemon), [Benutzer](https://ceph.oldfire.de/#/rgw/user) und [Buckets](https://ceph.oldfire.de/#/rgw/bucket) erreichbar. Für neue Dementia-Buckets die Zonengruppe `default` und das Placement `dementia` wählen. Vor der ersten Nutzung die Zuordnung mit `radosgw-admin bucket stats --bucket=<Name>` prüfen. Bucket-Richtlinie, Quota und CORS gehören zur Einrichtung.

Die öffentlichen Dienste `dementia-<knoten>` bedienen ausschließlich S3. Auf Siegfried, Hubert, Hedwig und Hulda läuft je ein zusätzlicher Dienst `ceph-radosgw@rgw.portal-<knoten>` mit eigener CephX-Kennung und denselben Poolgrenzen. Diese Dienste binden TCP 7480 nur auf der jeweiligen Tailscale-Adresse. Die systemd-Regeln erlauben die fünf Manager-Adressen, Loopback und die nötigen Ceph-Verbindungen. Die interne Schnittstelle benötigt S3 und Admin Ops. Die Verschlüsselung des internen Wegs übernimmt Tailscale. Die Zoraxy-Regel für den öffentlichen S3-Verkehr enthält keine Portalziele.

`ceph dashboard get-rgw-hostname-per-daemon` ordnet beide Dienste eines Knotens seinem internen Namen `<knoten>.ts.oldfire.de` zu. Bei einem Wechsel der Tailscale-Adresse auch die Bindung in `/etc/ceph/rgw.portal-<knoten>.conf` und die systemd-Adresslisten der vier Portalprozesse prüfen. Das RGW-Systemkonto `dashboard` verwendet eigene Zugangsschlüssel. Es bleibt der [Dashboard-Integration](https://docs.ceph.com/en/tentacle/mgr/dashboard/#enabling-the-object-gateway-management-frontend) vorbehalten.

Auf allen fünf Managern ist `ceph-mgr-cephadm` in der PVE-Version des Managers installiert. Das Dashboard kann so die Moduloptionen abfragen. Das Modul bleibt deaktiviert, Proxmox verwaltet den Cluster. Der lokale Systembenutzer `cephadm` ist gesperrt. Der vorhandene Prometheus-Exporter protokolliert weiterhin die fehlenden Cephadm-Orchestrator-Metriken.

Der systemd-Zusatz `ceph-dashboard.conf` unter `/etc/systemd/system/ceph-mgr@<knoten>.service.d/` legt beim Start eine für die Gruppe `ceph` lesbare Kopie der Ceph-Konfiguration unter `/run/ceph-dashboard-<knoten>/ceph.conf` an. Die PVE-Dateirechte und Manager-Keyrings bleiben unverändert. Nach Änderungen an `/etc/pve/ceph.conf` die Kopien bei der nächsten rollierenden Wartung aktualisieren.

Auf Berta benötigt auch das Programm `radosgw-admin` den fehlenden CPU-Befehl. Nur der Manager auf Berta verwendet über `rgw-admin.conf` den Starter `/usr/local/libexec/ceph-dashboard/radosgw-admin` mit `qemu-x86_64` aus dem Debian-Paket `qemu-user`. Die Abfrage der Zonengruppe funktionierte mit dem Manager-Keyring in rund vier Sekunden. Berta führt keinen RGW-Daemon aus. Die vollständige Oberfläche wurde mit Hedwig als aktivem Manager getestet.

### Nachweise und Grenzen

**Portal und Übergabe vom 30.12.2026.** In Brave über Tailscale öffneten sich Übersicht, Gateways, Benutzer und Buckets ohne HTTP-Fehler. Die Abfragen für Cephadm und den RGW-Status lieferten HTTP 200. Der RGW-Status meldete `available=true`. Über die Portal-API wurden ein temporärer Benutzer und ein leerer Bucket im Placement `dementia` angelegt, geprüft und entfernt. Direkte Verbindungen von Dev zu den vier internen RGW-Schnittstellen blieben gesperrt.

Der reale Abgleich lief in einem eigenen Prüf-Bucket mit drei Browserprofilen. Bei einem zweiten Durchlauf verwendeten die drei Profile getrennte S3-Schlüssel. Die beiden Empfänger sahen die Änderung nach 423 ms einschließlich Zeilenauswahl. Der Offline-Abgleich bestand ebenfalls. Der Prüf-Bucket und die drei temporären Zugänge wurden entfernt. Die drei Übergabe-Buckets waren bei der Übergabe leer. Bei einem Negativtest mit Boto3 lief ein abgewiesener PUT in einen Timeout. Ohne den Header `Expect: 100-continue` sowie bei zwei erneuten Versuchen mit Boto3-Standardeinstellungen lieferte das Gateway HTTP 403. Die Browserläufe waren davon nicht betroffen.

**Oldfire.** Ein privater Testbucket mit begrenzter Quote lag nachweislich im EC-Namensraum. Alle vier Gateways konnten dasselbe Objekt lesen. Auch während eines RGW-Neustarts war ein bedingter Schreibzugriff über ein anderes Gateway möglich. Über Zoraxy wurden signierte GET-, PUT- und LIST-Anfragen, die Ablehnung eines veralteten ETags (412), die Ablehnung anonymer Lesezugriffe (403) und der Chromium-Integrationstest geprüft. Testdaten, Bucket und Testkonto wurden danach entfernt.

**Interner Zugangsweg.** Aus dem iDoc-Netz erreichte Dev nach der Umstellung `dementia.mraus.de` mit regulärer DNS-Auflösung. Port 80 leitete mit HTTP 307 auf HTTPS weiter. Port 443 lieferte HTTP 200 mit gültigem Zertifikat. Der Chromium-Integrationstest lief erneut ohne lokale DNS-Umleitung erfolgreich. Die Regelzähler für beide Ports stiegen. Der Vergleich mit der vorigen OPNsense-Konfiguration ergab ausschließlich die beiden Regeln und den DNS-Alias. Die externe HTTP-01-Prüfung von Let's Encrypt war erfolgreich. Der Test aus dem iDoc-Netz belegt keinen separaten externen HTTPS-Aufruf.

Im isolierten Labor liefen drei RGW-Prozesse der PVE-Paketversion 20.2.5 hinter HAProxy. Ein Schreib- und Lesetest funktionierte mit drei, mit zwei und nach Wiederaufnahme wieder mit drei Gateways. Sechs lokale BlueStore-OSDs bildeten drei logische Hosts ab. Im zweiten Aufbau lagen die Objekte im EC-4+2-Namensraum und die Indexobjekte im dreifach replizierten Namensraum. Ein Kontrollobjekt im Standardnamensraum blieb erhalten. Diese Prüfung bildet keine unabhängigen physischen Hosts ab.

Build 2000 verbindet [S3-Zugriff](src/rgw.ts), [Abgleich](src/replica.ts) und [Gerätefreigabe](src/access.ts). Die [Prüfung der zweiten Tranche](referenzen/Tranche-2-Pruefstand.md) lief auf dem Entwicklungshost mit einem separaten, lokalen RGW 20.2.5. Die [dritte Tranche](referenzen/Tranche-3-Pruefstand.md) ergänzt Anhänge. Das Zusammenführen mehrerer unvollständiger Kopien nach Bucket-Verlust bleibt offen.

### S3-Berechtigungen für Build 2000

Einen privaten Bucket für genau einen Bestand verwenden. Jeder Client braucht eine eigene S3-Berechtigung zum Auflisten unter `dementia/v1/`, zum Lesen von `dementia/v1/access` und zum Lesen und bedingten Schreiben unter `dementia/v1/records/`. Nur die Verwaltungsgeräte sollen `dementia/v1/access` schreiben dürfen. Keine Löschrechte für die App vergeben. Der Anwendungscode sperrt keine S3-Berechtigungen. Bei Verlust eines Geräts auch dessen S3-Zugang am Gateway sperren.

Der erste Zugriff auf die verschlüsselten Freigaben und jede spätere Änderung verwenden bedingte Schreibzugriffe. Der Server sieht Objektkennungen, Empfängerkennungen, Größen, Zugriffszeiten und ETags. Namen und Schlüssel der Geräte stehen nur im verschlüsselten Teil. Der Testbetrieb setzt einen vertrauenswürdigen Speicher für Reihenfolge und Verfügbarkeit voraus. Ein vom Server vorgelegter älterer gültiger Datenstand lässt sich nicht allgemein erkennen.

### Integrationstests

Der [Integrationstest](tests/rgw.mjs) startet Chromium nach einer Offline-Änderung mit demselben Profil neu. Er lädt den Testcode lokal und öffnet anschließend den verschlüsselten Bestand ohne Netz. Er simuliert zusätzlich HTTP 503 bei intakter Netzverbindung und prüft das automatische Nachsenden. Bei konkurrierenden Änderungen müssen die lokale und die entfernte Fassung nach erneutem Öffnen getrennt lesbar sein.

Der Test verwendet einen eigenen Browserkontext und erzeugt synthetische Objekte. Er benötigt einen isolierten Bucket mit dem Präfix `dementia-test-`, CORS für `http://127.0.0.1:4173` und eine private JSON-Datei außerhalb des Projekts mit `endpoint`, `region`, `bucket`, `accessKeyId`, `secretAccessKey` und optional `sessionToken`. Er löscht keine Objekte. Mit den [Build-Voraussetzungen](README.de.md#start-im-browser) ausführen.

```sh
npm run wasm
npx playwright install chromium
DEMENTIA_RGW_TEST="$HOME/.config/dementia/oldfire/rgw-test.json" node tests/rgw.mjs
```

Für den vollständigen Ablauf mit der gebauten App pro Lauf einen weiteren **leeren** Testbucket mit demselben Namenspräfix und CORS für `http://localhost:4173` bereitstellen. Die Testdatei hat dasselbe Format. Der Lauf legt synthetische Freigaben und Datensätze an. Er verwendet für die drei Testprofile denselben S3-Testzugang und verschiedene Gerätecodes.

```sh
npm run build
DEMENTIA_RGW_SYNC_TEST="$HOME/.config/dementia/oldfire/rgw-sync-test.json" npx playwright test tests/sync.spec.ts -g 'echter Bucket'
```

Die Ceph-Dokumentation beschreibt [mehrere Gateways in einer Zone](https://docs.ceph.com/en/tentacle/radosgw/multisite/), [Pools und Namensräume](https://docs.ceph.com/en/tentacle/radosgw/pools/), [Placement](https://docs.ceph.com/en/tentacle/radosgw/placement/) und [Erasure Coding](https://docs.ceph.com/en/tentacle/rados/operations/erasure-code/).
