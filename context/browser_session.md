# Browser-Session am PC — Übergabe

Für eine Claude-Session, die im Heimnetz auf dem Mac mini läuft und den Browser bedienen kann
(Claude Desktop App mit Browser oder Claude in Chrome). Die Cloud-Session erreicht weder
ioBroker noch Grafana, deshalb läuft das hier lokal.

## Start-Prompt (zum Einfügen)

> Lies im Repo glasei81/haussteuerung (Branch main) zuerst
> context/browser_session.md, context/notes.md und context/haussteuerung_todo.md.
> Dann arbeiten wir die Liste in browser_session.md der Reihe nach ab. Vor jeder Änderung an
> Geräten oder Grafana kurz sagen, was du änderst, und auf mein OK warten. Ergebnisse sofort in
> context/notes.md bzw. context/changelog.md festhalten und auf den Branch pushen.

## Adressen
- Branch: `main` (seit 10.12.2026; Umstellung Grafana/hauspi siehe notes.md „Git-Branches“).
- ioBroker Admin: http://<hauspi-IP>:8081 (Heimnetz)
- Grafana: http://192.168.178.130:3001 (Tailscale: http://100.95.53.64:3001), v13.0.1
- Repo ist maßgeblich (Files over Tools). Deploy auf hauspi: Telegram `/deploy`.

## Reihenfolge

1. **FBH-Thermostate Grundeinstellung** (ioBroker → Objekte → zigbee.0)
   - Bad OG BHT-002 `0x9035eafffe2a7ad9`, Wohnzimmer OG BHT-002 `0x2c1165fffe52fc24`.
   - `device_query` auslösen, dann Werte lesen: deadzone_temperature, sensor,
     local_temperature_calibration, min/max_temperature_limit (standen am 10.12. auf null).
   - Vorschlag: sensor = IN (Raumluft), deadzone 0,5–1 K, Kalibrierung 0, Limits so, dass
     Bad 23 °C möglich ist, Soll Bad 22,5–23 °C. Erst nach OK setzen.
   - Gang-ZHT-002 (`0xa4c138d0a5ca4495`, `0xa4c1387b40e90364`) ansehen, nur notieren.
   - link_quality aller vier notieren (Bad war 12 = schwach).

2. **Grafana ↔ GitHub**
   - Administration → Provisioning: gibt es Git Sync ohne Feature-Flag? Wenn ja: mit dem Repo,
     Ordner grafana/, verbinden (nur lesend zuerst).
   - Sonst Dashboard-Provisioning über Ordner (Details in haussteuerung_todo.md). Dazu auf dem
     Dell per SSH: `docker ps`, `docker inspect grafana` (compose oder docker run, Mounts).

3. **Grafana-Konsistenzcheck** (Details in haussteuerung_todo.md)
   - Alle Dashboards gegen grafana/ im Repo, einheitliche Datenquelle uid ffmnuysecgu0wd,
     Einheiten, Farben (z. B. FBH-Vorlauf-Kachel ist rot ohne Grund), Zeitzone Europe/Berlin.
   - FBH-Dashboards: Repo-Version importieren, Zustands-Balken prüfen, Bad aus 3 Fühlern
     (Median + Band), Bad-Luftfeuchte.
   - Neu: Panel FBH-Nachlauf (javascript.0.fbh.<raum>.heizt / nachlauf_letzter /
     nachlauf_mittel), sobald Messungen da sind.

4. **Rücklauf / Holzkessel-Spreizung** (Details in haussteuerung_todo.md)
   - hk/fbh/holz_ruecklauf vergleichen; Kesseltemperatur-URI per eta_uri_scan.js suchen.
