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

## Offene Prüfungen (Stand 11.12.2026, aus der Cloud-Session)

Jeden Punkt: erst nur ansehen + berichten, ändern nur nach OK. Ergebnis in notes.md
(„Fühler-Abgleich Gang/Wohnzimmer“) bzw. haussteuerung_todo.md abhaken, pushen auf main
(+ claude/haussteuerung-setup-jm9NM, solange Git-Branches-Schritt 3/4 offen).

0. **ZUERST (11.12. 11:11):** Laut Dashboard kamen die Kalibrierungen an BEIDEN Gang-Thermostaten nicht an
   (Anzeige unverändert 24,5–25 °C). Je Gerät: ack-Status `local_temperature_calibration` (unbestätigt?),
   link_quality, Display am Gerät. Ggf. Befehl erneut senden oder Stefan stellt am Gerät (Menü CAL) ein.

1. **Gang Treppenhaus ZHT-002 `a4c138d0a5ca4495`**
   - Versehentlich auf calibration −5 gestellt, Rückstellung auf −3 kam nicht an. Entscheidung: −5 BLEIBT.
   - Prüfen: Wert in ioBroker (`local_temperature_calibration`) = Display am Gerät? Wenn ioBroker −3 zeigt,
     Gerät aber −5 → in ioBroker −5 eintragen (damit kein verspäteter −3-Befehl durchgeht).
   - Soll (`current_heating_setpoint`) = 22? Wenn nicht → 22 setzen (Entscheidung Stefan 11.12.).
   - link_quality notieren.
2. **Gang 1. OG ZHT-002 `a4c1387b40e90364`**
   - Stefan hat 11.12. ~09:45 calibration −5 + Soll 22 gesetzt. Prüfen: ioBroker = Display, Anzeige ~2 K
     niedriger als vorher (vorher 24,5–25 °C).
3. **Kalibrierung kontrollieren** — Grafana → Ordner Haussteuerung → „Fühler-Abgleich (TH01 als Referenz)“
   - TH01 `a4c1388f0b92eb71` liegt seit 11.12. ~08:15 im Treppenhaus (1,2 m neben, 30 cm tiefer als das Thermostat).
   - Zeitraum NACH der Umstellung auf −5 wählen. Kachel „Gang Treppenhaus − TH01“ soll ±0,5 K (grün) zeigen.
     Ausgangswert vor der Umstellung: ~+2,4 K.
   - Legende muss Klarnamen zeigen und TH01 dick/weiß (am 11.12. per Regex-Override korrigiert) — prüfen.
   - Wenn grün: TH01 zurück ins BAD OG (Stefan), Zeitpunkt in notes.md „UMZUG-LOG TH01“ eintragen.
     Bis dahin sind Bad-Nachlauf-Messungen (fbh_nachlauf.js) ungültig (ab 10.12. 16:19).
4. **Gang-Kreise laufen wieder?** InfluxDB `javascript.0.fbh.gang_treppe_og.heizt` und
   `javascript.0.fbh.gang_schlafzi_og.heizt` (1 = Ventil offen): vor 11.12. praktisch 0, danach sollte es
   Öffnungsphasen geben. Ggf. als Balken ins Dashboard Fühler-Abgleich oder FBH OG (im Repo, Git Sync).
5. **Git-Branches Schritte 2–4** (notes.md „Git-Branches“): GitHub Default-Branch = main, Grafana Git Sync
   Branch → main, hauspi auf main umstellen. Danach nur noch main.

## Erledigt in der Browser-Session 10.12.2026
Thermostat-Grundeinstellung, Grafana Git Sync (read only), Konsistenzcheck, Kessel-Rücklauf/Spreizung —
Details in notes.md und changelog.md.
