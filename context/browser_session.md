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

0.–3. **ERLEDIGT 11.12. (Browser-Session 12:14):** Ursache = im Admin mit ack=true gesetzt → nie gesendet.
   Per Script (ack=false) beide Gang-ZHT-002 calibration −5, Soll 22, vom Gerät bestätigt (22,5 / 22 °C).
   TH01 zurück im Bad; Treppenhaus jetzt gegen Waschküchen-Fühler a4c138064879806e geprüft.
   Details: notes.md „REFERENZFÜHLER — aktuelle Zuordnung“ + changelog 11.12. Weiterer Abgleich erst mit den
   neu bestellten Sensoren (Stefan 11.12.).

3b. ~~Gang Treppenhaus Soll springt auf 23 zurück~~ ERLEDIGT: Stefan selbst am Gerät (12.12.) — programming_mode/Zeitplan prüfen, siehe notes.md
   „Gang Treppenhaus Soll springt zurück“. Mit Gang 1. OG vergleichen (dort blieb 22).

4. **Gang-Kreise laufen wieder?** ⚠️ valve_state der ZHT-002 wird seit Juli/Nov. NICHT gemeldet →
   fbh.gang_*.heizt taugt so nicht. Erst klären, ob ZHT-002 ein anderes Signal liefert (state? device_query?).
   InfluxDB `javascript.0.fbh.gang_treppe_og.heizt` und
   `javascript.0.fbh.gang_schlafzi_og.heizt` (1 = Ventil offen): vor 11.12. praktisch 0, danach sollte es
   Öffnungsphasen geben. Ggf. als Balken ins Dashboard Fühler-Abgleich oder FBH OG (im Repo, Git Sync).
5. **Git-Branches Schritte 2–4** (notes.md „Git-Branches“): GitHub Default-Branch = main, Grafana Git Sync
   Branch → main, hauspi auf main umstellen. Danach nur noch main.

## Erledigt in der Browser-Session 10.12.2026
Thermostat-Grundeinstellung, Grafana Git Sync (read only), Konsistenzcheck, Kessel-Rücklauf/Spreizung —
Details in notes.md und changelog.md.
