# Haussteuerung Raubling — Technischer Kontext

## hauspi — Systemzeit & NTP (16.06.2026)

**Problem:** Moes Zigbee-Thermostate zeigten 4 verschiedene Uhrzeiten (Abweichung bis 3h+).
**Ursache:** Raspberry Pi hat keine Hardware-RTC (`RTC time: n/a` in timedatectl).
  Beim Booten startet ioBroker bevor NTP synchronisiert hat → Zigbee-Adapter
  synct Thermostate mit falscher Systemzeit. Jedes Gerät verbindet zu anderem Zeitpunkt.

**Fix (16.06.2026):** ioBroker wartet auf NTP-Sync:
```bash
sudo mkdir -p /etc/systemd/system/iobroker.service.d/
printf '[Unit]\nAfter=time-sync.target\nWants=time-sync.target\n' | sudo tee /etc/systemd/system/iobroker.service.d/override.conf
sudo systemctl daemon-reload
```
Datei: `/etc/systemd/system/iobroker.service.d/override.conf`

**Langfristig:** DS3231 RTC Modul (~5€, I²C) nachrüsten falls Raspi ohne Internet bootet.

---



| Gerät | Rolle | IP / URL |
|---|---|---|
| ETA eSH 27 | Pellets + Scheitholz Kombiheizung | 192.168.178.5:8080 |
| hauspi | Raspberry Pi — ioBroker | hauspi.local |
| Dell Latitude 5320 | Ollama + InfluxDB Docker + Grafana Docker | 192.168.178.130 |
| Solarmanager v1 | PV-Überschusssteuerung | 192.168.178.44 (bis Nov 2026 .36, die ist jetzt Tasmota) |

### InfluxDB
- URL: http://192.168.178.130:8086
- Bucket: `wetter`
- Organisation: `iobroker`
- Aufzeichnung läuft seit 21.05.2026
- ioBroker InfluxDB-Adapter schreibt auf Dell Laptop (nicht lokal auf hauspi!)

### Grafana
- URL: http://192.168.178.130:3001 (unterwegs per Tailscale: http://100.95.53.64:3001)
- Version: v13.0.1+security-01 (Stand 09.12.2026), läuft als Docker auf dem Dell
  (docker run vs. compose noch offen → docker inspect)
- 10.12.2026 (Browser-Session): Git Sync in v13 OHNE Feature-Flag verfügbar (Toggle provisioning=true,
  Repo-Typen git/github/local, Ziel nur „folder“, max. 10 Repos). Noch kein Repo verbunden.
  Datenquelle: nur EINE — InfluxDB uid ffmnuysecgu0wd, Flux, http://influxdb:8086 (Docker-Netz → vermutl. compose).
  Dashboards in Grafana (alle im Root-Ordner): fbh-og-absenkung, fbh-og-handy, adbnthf + ads874c
  (2× „Niederschlag Raubling“ = Duplikat!), adbdgzc „Wetter und PV“.
  Repo grafana/: FBH-JSONs klassisch mit uid; niederschlag/wetter_pv nur v2-spec OHNE uid/metadata
  → für Git Sync neu exportieren (vollständige Ressource).
  Default-Branch des Repos = claude/haussteuerung-setup-jm9NM (es gibt kein main).
- GIT SYNC EINGERICHTET 10.12.2026 15:37: Repository „Haussteuerung“ (name r9g7bv), Typ github,
  https://github.com/Glasei81/haussteuerung, Branch claude/haussteuerung-setup-jm9NM, Pfad grafana,
  Ziel = Grafana-Ordner „Haussteuerung“ (uid r9g7bv), Intervall 60 s, READ ONLY (workflows leer),
  keine Webhooks (Dell von außen nicht erreichbar → Polling).
  Token: GitHub fine-grained „grafana-gitsync-haussteuerung“, nur Repo haussteuerung,
  Contents Read+Write (Grafana verlangt Schreibrecht schon beim Verbinden, sonst „write permission
  denied“), Ablauf ~12/2027 → dann Sync tot, Token erneuern. Token nur in Grafana, nirgends sonst.
  Alte UI-Kopien fbh-og-absenkung/fbh-og-handy gelöscht (OK Stefan) → jetzt aus dem Repo im Ordner.
  Erster Sync: 2 Dashboards angelegt, Warnung für dashboard_wetter_pv.json + dashboard_niederschlag.json
  („file does not contain a valid resource“ = v2-spec ohne apiVersion/kind/metadata).
  WORKFLOW jetzt: Dashboard-JSON im Repo ändern → push → nach ≤ 60 s in Grafana. Änderungen in der
  UI sind im Ordner gesperrt. Branch-Wechsel → in Grafana Repository-Einstellungen nachziehen.
- Dashboard vorhanden: 10 Panels (Stand 21.05.2026)

---

## ETA Script — eta.js (Stand: 07.06.2026)

- **50 aktive Datenpunkte** (nach URI-Korrekturen 07.06.2026, alle Sensoren aktiv)
- Polling alle 5 Minuten via `schedule('*/5 * * * *', ...)`
- Struktur: `ETA_DATENPUNKTE` Array, je `[key, uri, statePath, name, unit, role, type]`
- Alias `eta.puffer.oben` = `eta.puffer.fuehler1` (Kompatibilität mit eta_pellets_logik.js)

### URI-Korrekturen (07.06.2026, per eta_uri_scan.js bestätigt)
| Sensor | Alte URI | Neue URI | Wert |
|---|---|---|---|
| puffer_fuehler2 | /272/10601/0/0/13933 | /272/10601/0/11328/0 | node-basiert |
| puffer_fuehler3 | /272/10601/0/0/13934 | /272/10601/0/11329/0 | node-basiert |
| puffer_fuehler4 | /272/10601/0/0/13935 | /272/10601/0/11330/0 | node-basiert |
| puffer2_mitte | /121/10601/0/0/13934 | /121/10601/0/11328/0 | 62°C ✓ (node-basiert) |
| puffer2_unten | /121/10601/0/0/13192 | /121/10601/0/11329/0 | 32°C ✓ (node-basiert) |

### Bekannte Timing-Warnung (harmlos)
Bei Script-Neustart erscheinen `State "javascript.0.eta.*" not found` Warnungen.
Ursache: `createState()` ist asynchron, erste HTTP-Antwort kann früher ankommen.
Verschwindet nach dem ersten 5-Minuten-Zyklus. Kein Handlungsbedarf.

---

## InfluxDB — Welche ETA Datenpunkte aufzeichnen

Entschieden: 07.06.2026

### Tier 1 — immer aufzeichnen
```
eta.puffer.fuehler1–5         Pufferschichtung + Verlust
eta.puffer.ladung             Puffer 1 Ladezustand
eta.puffer2.oben/mitte/unten  Puffer 2 Schichtung
eta.puffer2.ladung            Puffer 2 Ladezustand
eta.aussen.temperatur         Korrelation mit Verbrauch
eta.warmwasser.oben           WW-Temperatur Trend
eta.solar.ertrag_heute        täglicher Solarertrag
eta.pellets.leistung          Brennerleistung live
eta.pellets.ertrag_heute      täglicher Pellets-Ertrag
eta.holz.leistung             Scheitholz-Leistung live
eta.holz.ertrag_heute         täglicher Scheitholz-Ertrag
```

### Tier 2 — sinnvoll
```
eta.hk.vorlauf / ruecklauf    Spreizung Heizkreis HK
eta.fbh.vorlauf / ruecklauf   Spreizung Fußbodenheizung
eta.solar.vorlauf / ruecklauf Kollektoreffizienz
eta.pellets.behaelter_inhalt  Füllstand-Verlauf
eta.pellets.verbrauch_gesamt  Verbrauch-Counter
eta.pellets.volllaststunden   Verschleiß-Tracking
eta.pellets.heizbetriebe      Startvorgänge
eta.holz.volllaststunden      Verschleiß-Tracking
eta.holz.energie_gesamt       kumulierter Scheitholz-Ertrag
eta.solar.waermemenge         kumulierter Solarertrag
```

### Tier 3 — optional / bei Bedarf
```
eta.warmwasser.unten          wenn WW-Logik aktiv
eta.pellets.kesseldruck       nur für Fehlerdiagnose
eta.pellets.zuendungen        Statistik
eta.*.zustand                 wenn Betriebszeiten ausgewertet werden
```

### Bewusst NICHT aufzeichnen
- `eta.puffer.oben` — Alias, identisch mit fuehler1
- `eta.warmwasser.soll` — ändert sich kaum, kein Trend-Wert
- `eta.*_ertrag_gestern` — gestern bleibt gestern, täglicher Snapshot reicht

---

## Puffer 1a/1b — Schichtungsbeobachtung (28.05.2026 17:19)
```
Fühler 1 oben:   66°C
Fühler 2:        64°C
Fühler 3 mitte:  53°C  ← Thermokline
Fühler 4:        47°C
Fühler 5 unten:  46°C
Ladezustand:     36%
```

## Puffer — Abkühlkurve (07.06.2026, Sommertag)
- 43,8°C → 40,8°C in 13h bei 20–27°C Außentemperatur
- ≈ 0,23°C/h Wärmeverlust
- Nur Sommer-Datenpunkt, Winterdaten ab Herbst 2026 belastbar

---

## Hydraulik Puffer (geklärt)
- Puffer 1a + 1b in Reihe: Entnahme oben 1a, Rücklauf unten 1b
- Fernwärmeleitung: Puffer 1a ↔ Puffer 2 (Keller)
- Puffer 2 zu warm → schiebt über Rücklauf zurück → lädt Puffer 1b
- ETA steuert Pumpen selbst → wir greifen nicht ein!

## Heizstäbe
- myPV Puffer (3–3,5 kW): `672f524463329ad0323012bd`
- myPV Warmwasser (3 kW): `672f519e00c1de1963ec63db`
- Heizstab Puffer 2 (4,5 kW, Shelly Pro3, 3 Relais à 1500W):
  - Relais 1: `672cd496e4b1e4feca2e4b4c`
  - Relais 2: `672dccfdc008a5373eadad23`
  - Relais 3: `672e09ecbf2027621d498c3c`
  - State: `solar.puffer2.watt` (Summe aller 3 Relais)
  - 0W = normal wenn Puffer 2 Zieltemperatur (65°C) erreicht

### Heizstab Puffer 2 — Temperaturgrenzen
- **Heizstab-Regler-Maximum: 80°C** (Hardware-Grenze, Regler schaltet selbst ab)
- **Elektrische Abschalttemperatur (Software): 65°C** (puffer2.oben oder puffer2.mitte)
- **Puffer-Maximum bei Holz/Solarthermie: 85°C** — das ist normaler Betrieb, kein Fehler!
- Hohe Puffertemperatur allein ist KEIN Alarm-Grund
- Fehlerhaft: elektrische Leistung (solar.puffer2.watt > 100W) bei Temp ≥ 65°C

### Heizstab Puffer 2 — Schutzlogik (ENTFERNT 13.06.2026)
puffer2_heizstab_schutz.js wurde entfernt weil:
- Shelly Pro3 hat KEINE Leistungsmessung → solar.puffer2.watt las falschen Wert
  (vermutlich PV-Gesamtleistung statt Heizstab-Leistung)
- Folge: Fehlalarme ("läuft trotz 73°C"), falsche Relais-Abschaltungen
- ETA und Heizstab-Hardware-Regler (80°C) haben eigene Sicherheitsmechanismen → kein Script nötig
OFFEN: solar.puffer2.watt Quelle klären (Solarmanager summiert was genau?)

---

## WW-Optimierung (Konzept, noch nicht implementiert)
- Problem: ETA lädt WW über Puffer auch bei vollem PV-Überschuss
- Lösung: wenn PV > X kW UND Batterie > 95% → ETA WW-Soll per POST auf 65°C
- URI bestätigt: `/121/10111/0/0/12132` (warmwasser.soll bereits geloggt)

## Zigbee
- Dongle bereits auf hauspi installiert
- Zigbee-Adapter läuft in ioBroker
- FBH-Thermostate OG bereits sichtbar: `0x9035eafffe2a7ad9`, `0x2c1165fffe52fc24` (TS0601)
- TS0601 Ping-Fehler im Log = normal (Sleep-Mode-Geräte)
- **NICHTS mit ETA REST API zu tun** — komplett getrennte Systeme

## ETA REST API
- Dokumentation: Version 1.2, November 2019
- Endpunkte: `/user/var` (GET+POST), `/user/menu`, `/user/errors`, `/user/varinfo`
- POST body: `value=<Rohwert>&at=0` (at=0 = sofort)
- Rohwert = strValue × scaleFactor (z.B. 25,5°C × scale=10 → value=255)
- Enum-Werte: Rohwert = advTextOffset + Enum-Index (z.B. 1802+0=Aus, 1802+1=1803=Ein)
- `/user/errors` → nützlich für Telegram-Alerts bei ETA-Fehlern (noch nicht implementiert)

### ETA Puffer2 Rückspeisung — Erkenntnisse (13.06.2026)
- "Sofort laden" URI: /121/10601/0/0/13025
  GET: scaleFactor=1, advTextOffset=1802, strValue="Aus", value=1802
  POST value=1803&at=0 → <success> ✓ — aber Pumpe läuft NUR wenn ETA P2-Bedarf sieht
- ETA Logik: Pumpe lädt P2 AUS P1 (P1→P2 Richtung)
  → startet nur wenn P2 < P1 (P2 braucht Wärme)
  → bei P2 > P1 (unser Szenario: solar/Heizstab) kein Bedarf → Pumpe bleibt aus
- Pump-Ausgänge (Ausgang /2130, Anforderung /2001, Drehzahlsteuerung /2133):
  read-only oder ETA-intern berechnet → können nicht direkt überschrieben werden
- FAZIT: P2→P1 Wärmerückspeisung nur mit Shelly 1PM direkt an der Pumpe möglich

## ETA Sub-Scripts (08.06.2026)

Zusätzlich zu eta.js (50 Datenpunkte) gibt es 4 spezialisierte Sub-Scripts
für erweiterte/ergänzende Datenpunkte. Alle 5 Minuten, gleiches Muster.

| Script | Datenpunkte | States |
|---|---|---|
| eta.js | 50 | eta.puffer.*, eta.warmwasser.*, eta.hk.*, eta.fbh.*, eta.solar.*, eta.pellets.*, eta.holz.*, eta.aussen.* |
| eta_solar.js | 6 | eta.solar.vorlauf/ruecklauf/leistung/ertrag_heute/waermemenge/kollektor_pumpe |
| eta_zirkulation.js | 5 | eta.zirkulation.status/laufzeit/pause/freigabe, eta.warmwasser.ladepumpe |
| eta_puffer2.js | 5 | eta.puffer2.oben/mitte/unten/ladepumpe/ladezustand |
| eta_scheitholz.js | 4 | eta.scheitholz.zustand/isoliertuere/waermemenge/leistung |

**Wichtig: State-Überschneidungen**
- eta.puffer2.oben/mitte/unten: gelesen von eta.js UND eta_puffer2.js (leicht andere URIs, /2002 vs /0)
- eta.solar.vorlauf/ruecklauf/waermemenge: gelesen von eta.js UND eta_solar.js (gleiche URIs)
- eta.holz.* vs eta.scheitholz.*: unterschiedliche State-Namensräume, gleiche Hardware
- Wenn beide Scripts installiert: eta.js hat Vorrang (50 DP), Sub-Scripts ergänzen spezifische Werte

**URI noch zu prüfen:**
- eta.solar.leistung: /121/10221/14877/0/2287 — analog Pellets/Holz, aber Solarthermie hat evtl. andere Struktur
- eta.solar.kollektor_pumpe: /121/10221/0/11142/2002 — node-basiert, erst nach Test bestätigt

Alle URIs vollständig dokumentiert in: `context/ids_keys.md` (gitignored, lokal)

## Wasser-/Abwassergebühren Raubling (Stand 05.12.2026)
Quelle: Gebührenbescheid 2024 (Abrechnung 01.01.–30.06.2024) + Zeitungsartikel
„Wasser und Abwasser werden teurer“ (Gemeinderatsbeschluss Ende 2026, Kalkulation 2027–2030;
Gültigkeit vermutlich ab 01.01.2027 → mit nächstem Bescheid bestätigen).

ALLE Positionen hängen am m³ Frischwasser (Hauptzähler) — auch Regenwasser (nicht per m²!).
  Tarif  Position                   bis 2026        ab 2027 (Beschluss)
  1101   Wasser Verbrauch           1,37 €/m³       1,70 €/m³    + 7 % MwSt
  1202   Kanal(S) = Schmutzwasser   2,66 €/m³       3,19 €/m³    (keine MwSt)
  1203   Kanal(R) = Regenwasser     0,25 €/m³       0,54 €/m³    (keine MwSt)
  2101   Grundgebühr Wasser         40 €/Jahr       44 €/Jahr    + 7 % MwSt, tagesgenau anteilig
  → Grenzpreis je m³ (brutto): bisher ~4,38 €, ab 2027 ~5,55 € (+27 %).
  Haus hängt am SCHMUTZWASSER-Kanal (nicht Mischwasser 2,91 → 3,73).
Hochrechnung ~175 m³/Jahr: bisher ~809 €/Jahr, ab 2027 ~1.018 €/Jahr (+~210 €).

Bescheid 2024 gelesen:
  - Zählertausch am 12./13.02.2024: alter Zähler 765→779 m³ (14 m³), neuer Zähler ab 0 → 51 m³
    bis 30.06. → jede Position steht deshalb doppelt (je Zähler/Zeitraum).
  - 01.01.–30.06.2024: 65 m³ in 182 Tagen ≈ 357 L/Tag (Winterhalbjahr, ohne Pool).
  - Summe netto 298,09 € (Grundgebühr: 40 € × 43/366 + 40 € × 139/366, Schaltjahr).
Hintergrund (Gemeinderat mündlich zu Stefan, 08.12.2026): Wasser-Erhöhung kommt v. a. vom Bau
  der neuen Leitung (Kosten wirken teils erst mit ~2 Jahren Verzug); soll in naher Zukunft
  nicht nochmal passieren. Einordnung: passt zum Artikel (Unterdeckung Wasser 2022–2026
  134.900 € + Rohrleitungsbau). Investitionen laufen über Abschreibung/kalk. Zinsen über
  Jahrzehnte → bleiben im Preis, aber kein neuer Sprung. Nachholung der Unterdeckung endet
  2030 → danach eher stabil/leicht fallend. Abwasser (+20 % S, Regen ×2) ist eine eigene
  Einrichtung, hat mit der Wasserleitung nichts zu tun (dort Betriebs-/Unterhaltskosten).
  Stefan bleibt bei Brunnenwasser + Eisenentferner für den Pool, kein Gartenwasserzähler.
IDEE: Pool/Werkstatt-Unterzähler als GARTENWASSERZÄHLER bei der Gemeinde anmelden (geeicht)
  → spart Kanal S+R = 3,73 €/m³ ab 2027 (Satzung prüfen, ggf. Bagatellgrenze/Zählergebühr).

## FBH OG — Estrich & Absenkzeiten (08.12.2026)
- Estrich OG = ANHYDRIT-(Calciumsulfat-)Fließestrich, kein Zementestrich (Stefan, Aussage Maurer).
  Reagiert schneller: meist dünner verlegt + umschließt die Rohre lückenlos → weniger Masse,
  bessere Wärmeübergabe. Materialwerte (λ, Wärmekapazität) ähnlich wie Zement.
  → Aufheizzeit nach Absenkung grob 1–2 h statt 2–4 h (Schätzung, mit Grafana prüfen).
- ETA-Zeitautomatik FBH (Screenshot 08.12.): Heizen ~01:30–06:45 + ~13:30–22:30, sonst Absenken.
  BESTÄTIGT 09.12. (ETA-App, Mittwoch): Heizzeit 2 = 01:30–06:45, Heizzeit 1 = 13:30–22:30
  (gilt für die 2 Tage, an denen die Familie erst 14:00 heimkommt). Do–So: tagsüber KEINE
  Absenkung (Vorlauf bleibt an). Stefan lässt die Zeiten vorerst so und entscheidet nach Daten.
  → Natürlicher Vergleich in Grafana: Tage mit vs. ohne Absenkung tagsüber.
  Familie an diesen Tagen erst 14:00 daheim → Vorschlag Heizbeginn ~12:00 (statt 13:30),
  Feinjustage über grafana/dashboard_fbh_og.json (Abfall je Tag + Aufheizdauer).

## Raumfühler OG — was zählt (09.12.2026, Stefan)
- MASSGEBLICH: FBH-Thermostate (BHT-002) — Bad OG = 0x9035eafffe2a7ad9 (aktuell ~21,5 °C),
  Wohnzimmer OG = 0x2c1165fffe52fc24. (Zuordnung aus Werten abgeleitet, Stefan bestätigt Bad-Wert.)
  Messen in 0,5-K-Schritten, melden nur bei Änderung.
  Datenpunkte (beide identisch, Objektbaum 09.12.): running_state (Heiz-Status), current_heating_setpoint
  (Soll), local_temperature, local_temperature_calibration, deadzone_temperature (Hysterese),
  sensor (Raum/Boden/beide), program, preset, system_mode, min/max_temperature_limit, child_lock.
  Werte von running_state/deadzone/sensor noch ablesen.
  Gang-ZHT-002 (Objektbaum 09.12.): KEIN running_state, stattdessen valve_state (Ventil auf/zu),
  dazu state, eco_mode, programming_mode, workdays_schedule, min/max_temperature.
  fbh_nachlauf.js loggt valve_state als fbh.gang_*.heizt (nur Info).
  Status-Texte bestätigt 09.12. (Log): BHT-002 running_state = "idle" (aus), ZHT-002 valve_state =
  "closed" (zu). Gegenwerte vermutlich "heat" / "open" — beim ersten Wechsel im Log bestätigen.
  Achtung: Thermostat "heat" heißt nur Stellantrieb auf — Wärme kommt nur, wenn ETA-FBH-Pumpe läuft.
  Bad-BHT-002 Stand 10.12. morgens: current_heating_setpoint 22 (Stefan meinte 22,5 → am Display
  prüfen), preset = hold (manuell, kein Wochenplan), system_mode heat, running_state heat,
  local_temperature 21,5. deadzone/sensor/calibration/min-max-Limit = null (vom Gerät nie
  gemeldet → Werkseinstellung). link_quality nur 12 (schwach!) → Meldungen können verloren gehen;
  "idle" am 09.12. 19:13 evtl. veraltet. → Funkverbindung beobachten/verbessern.
- BROWSER-SESSION 10.12.2026 15:17 (Claude in Chrome, ioBroker Admin per Socket gelesen):
  ACHTUNG Objekt-IDs in ioBroker OHNE „0x“: zigbee.0.9035eafffe2a7ad9 usw.
  Zigbee-Adapter 3.5.5, Z-Stack an /dev/ttyUSB0.
  device_query auf beiden BHT-002 ausgelöst → Gerät meldet nur Soll/Ist/Status zurück,
  deadzone/calibration/min-max-Limit bleiben null (Tuya-dataQuery liefert diese DPs nicht;
  erst bekannt, wenn einmal gesetzt oder am Gerätemenü abgelesen).
  | Wert | Bad OG 9035… | Wohnzimmer OG 2c11… |
  |---|---|---|
  | current_heating_setpoint | 22 (DP16 = Ganzzahl → nur 1-K-Schritte, 22,5 geht NICHT) | 23 |
  | local_temperature | 21,5 | 22 |
  | running_state | idle | heat |
  | preset / system_mode | hold / heat | hold / heat |
  | sensor | null (nie gemeldet) | IN (Raumluft) |
  | deadzone (0..5) / calibration (−30..30) | null / null | null / null |
  | min_limit (1..5) / max_limit (0..80) | null / null | null / null |
  | child_lock | null | false |
  Wohnzimmer hält Soll 23 → Werks-Limit blockiert 23 °C nicht (gleiches Modell) → Limits nicht anfassen.
  Gang-ZHT-002 (nur notiert): beide Soll 23, Ist 24, calibration −3, deadzone 1, sensor IN,
  max_temperature_limit 45, min/max_temperature 5/35, valve_state closed (seit Juli/Okt. nicht
  aktualisiert → valve_state wird offenbar kaum gemeldet).
  link_quality (schwankt stark je Meldung): Bad-BHT 6–18, Wohnzimmer-BHT 3, Gang Treppenhaus 3,
  Gang 1. OG 57. Vergleich: TRV Bad OG 60, EG-TRVs 57–63, viele TH0x/ZTH 3. Werte 3 kommen bei
  vielen Geräten vor → einzelne LQ-Werte wenig aussagekräftig; Trend in InfluxDB loggen wäre besser.
  GESETZT 10.12.2026 15:20 (OK Stefan, alle ack=true):
    Bad OG: sensor IN, deadzone 1 K, calibration 0, Soll 22 → 23 °C.
    Wohnzimmer OG: deadzone 1 K, calibration 0 (sensor IN + Soll 23 unverändert).
    FEHLER (bemerkt 16:11 durch Stefan): Beide BHT-002 hatten offenbar Kalibrierung −3 (wie die Gang-ZHT-002),
    Gerät meldete aber null → Setzen auf 0 hob die Anzeige um +3 K: Bad 21,5 → 24,5, Wohnzimmer 22 → 25 °C;
    beide seither idle (glauben über Soll 23). Referenz 16:11: TH01 Bad 22,35 °C, TRV Bad 24 (am Heizkörper).
    KORRIGIERT 16:15 (OK Stefan): Bad calibration −2 (passt zum TH01), Wohnzimmer −3 (alter Wert).
    Nach device_query 16:16: Bad-BHT 22,5 °C (TH01 22,25–22,35 ✓), Wohnzimmer-BHT 22,5 °C (keine Referenz).
    Beide idle: mit deadzone 1 K startet das Heizen erst bei Ist ≤ Soll − 1 (Bad: ≤ 22 °C).
    LEHRE: null bei calibration heißt NICHT 0 — vor dem Setzen am Gerätemenü ablesen.
    min/max_temperature_limit bewusst NICHT gesetzt (Werkseinstellung, 23 °C geht).
    Kalibrierung später ggf. per TH01-Nachführung (Idee „TH01 in jedem Raum“).
- NUR INFO: Gang-Thermostate (ZHT-002 0xa4c138d0a5ca4495 Treppenhaus, 0xa4c1387b40e90364 Gang/
  Schlafzimmer) immer 24–26 °C: Verteiler + Versorgungsleitungen aller Räume laufen dort vorbei,
  Gang hat kaum Außenwand → kein Regel-/Komfortproblem.
- NUR INFO: Bad-OG-TRV (0xf044d3fffe4dff46) misst am Heizkörper → zu hoch.
- TH01 0xa4c1388f0b92eb71 hängt jetzt dauerhaft im BAD OG (bestätigt 09.12.; nicht mehr Schlafzimmer).
  Bad OG hat damit 3 Fühler: FBH-Thermostat, TRV am Handtuchheizkörper, TH01 (+ Luftfeuchte).
  ACHTUNG: klima_logik.js nutzt ihn noch als Schlafzimmer-Temperatur (ZIGBEE_SCHLAFEN)!
  → Entscheidung Stefan 09.12.2026: so lassen, Midea-Adapter funktioniert eh nicht
    (Klima kann nicht schalten). Vor Reaktivierung Klima: Schlafzimmer-Fühler klären!
- Grafana: dashboard_fbh_og.json (Detail) + dashboard_fbh_og_handy.json (Kacheln für Handy).
- FBH „Absenken“ = Umwälzpumpe AUS (Stefan 09.12.2026) → keine Wärmeabgabe; eta.fbh.vorlauf misst
  dann stehendes Wasser und sinkt nur langsam → Vorlauf taugt NICHT als Indikator für Absenkphasen.
  Erste Daten: Räume fallen in ~7 h ohne Wärmezufuhr nur 0–0,5 K (Estrich-Speicher + Verteiler-Abwärme).
- ETA FBH-Zustandstext bei Absenkzeit + mildem Wetter: „Aus Heizgrenze [Absenken]“ → Pumpe steht
  wegen Heizgrenze (nicht weil Absenken an sich = Pumpe aus). Bei Frost läuft die Pumpe in der
  Absenkung vermutlich mit reduziertem Vorlauf. eta.*.zustand_num: 0 Aus/Pumpe steht, 1 Heizen,
  2 Absenken mit Pumpe, 3 sonst (seit 09.12.2026, unbekannte Texte → ioBroker-Log).
- 09.12.2026 morgens: Bad OG nach Duschen gelüftet (Fenster stark beschlagen) → Temperaturabfall
  Bad an diesem Morgen NICHT repräsentativ für die Absenkung (Ausreißer bei der Auswertung).

## Grafana-Konsistenzcheck (Browser-Session 10.12.2026, nur gelesen)
- Datenquelle überall einheitlich ffmnuysecgu0wd ✓. Zeitzone überall „browser“ (nicht Europe/Berlin).
- Alle Queries 24 h ausgeführt. Fehler/leer:
  - Wetter und PV › „Autarkie-Quote (%)“: Flux-Syntaxfehler (r.javascript.0.solar… statt r["…"]);
    Formel PV/Verbrauch kann > 100 % werden (Batterie/Einspeisung nicht berücksichtigt).
  - Wetter und PV › „Puffer 1 Temperatur (°C)“: Measurement javascript.0.solar.puffer.temperatur
    existiert nicht → sollte eta.puffer.fuehler1–5 sein.
  - FBH OG › Serie „FBH Rücklauf“ (javascript.0.eta.fbh.ruecklauf) leer.
- InfluxDB (30 d): KEIN eta.hk/fbh/pellets/holz.ruecklauf geloggt (nur eta.solar.ruecklauf) →
  Rücklauf-Vergleich (Punkt 4) nur in ioBroker möglich, nicht in Grafana.
- „Niederschlag Raubling“ doppelt: adbnthf (Stern) und ads874c inhaltlich IDENTISCH. Dieselben
  3 Regen-Panels stecken zusätzlich in „Wetter und PV“ (#10–12).
- „FBH Vorlauf“-Kachel (fbh-og-handy, Repo-Datei!) fixed red ohne Schwellen.
- Wetter und PV: 24 Panels, viele mit Default-Schwellen green/red@80 (unsichtbar, harmlos).
- FBH-Nachlauf: erst 1–4 Werte je State in 3 Tagen → Panel noch zu früh.
- Bad-Luftfeuchte (zigbee.0.a4c1388f0b92eb71.humidity) + alle 3 Bad-Fühler sind in InfluxDB vorhanden.

## Rücklauf / Kessel (ETA, gelesen 10.12.2026 ~15:55, Kessel „Bereit“, kein Holzbetrieb)
- eta.hk.ruecklauf (/121/10101/0/0/12220) + eta.fbh.ruecklauf (/121/10102/0/0/12220): ETA liefert „xxx“
  = KEIN Fühler. States stehen seit 07.06.2026 auf 0. → Stefans Aussage bestätigt: Heizkreise haben
  nur Vorlauffühler. hk/fbh-Rücklauf sind auch nicht in InfluxDB.
- eta.pellets.ruecklauf (/264/10891/0/0/12220) == eta.holz.ruecklauf (/272/10921/0/0/12220) = 44 °C
  → EIN gemeinsamer Kessel-Rücklauffühler (eSH = ein Kessel, zwei Brennräume).
- ETA-Menü (/user/menu, im Browser gelesen) Scheitholz-Knoten /272/10921:
  | URI | Name | Wert |
  |---|---|---|
  | /272/10921/0/0/12161 | Kessel (Temperatur) | 48 °C (= /264/10891/0/0/12161, gemeinsam) |
  | /272/10921/0/0/12001 | Kessel Soll | 80 °C |
  | /272/10921/0/0/12220 | Rücklauf | 44 °C |
  | /272/10921/14877/0/2271 | WMZ Vorlauf (0,1 K) | 48,2 °C |
  | /272/10921/14877/0/11160 | WMZ Rücklauf (0,1 K) | 43,8 °C |
  | /272/10921/0/11163/2120 / 2121 | Rücklaufmischer Soll / Ist | 0,0 (Ruhe) / 43,8 °C |
  | /272/10921/0/11110/0 | Abgas | 42 °C |
  | /272/10921/0/0/12222 | Meldung „Rücklauftemperatur zu niedrig“ | – |
  → Spreizung Kessel–Rücklauf im Ruhezustand 4 K. Vorgabe Monteur max. 10 K im Holzbetrieb.
- eta.holz.zustand „Bereit“ (Stefan 10.12.2026) = Holz ist EINGELEGT, Kessel wartet nur, weil die
  Pufferladung für einen Start noch zu hoch ist (Start bei ca. 10 % Ladung). Brennt also noch nicht.
- Nebenbefund: weitere ETA-States seit 07.06.2026 eingefroren (ts 07.06. 13:08): pellets.leistung,
  holz.leistung, holz.ertrag_heute/gestern, pellets.kesseldruck, puffer.ladezustand(13:05). eta.js
  schreibt sie offenbar nicht mehr (URI liefert evtl. „xxx“) → separat prüfen.

## Fühler-Abgleich Gang/Wohnzimmer (geplant 10.12.2026)
- Stefan will Gang-ZHT-002 (beide calibration −3, Anzeige 24–24,5) + Wohnzimmer-BHT gegen eine Referenz prüfen.
- Außenfühler Nord/Süd NICHT dafür verwenden: wetterstation.js bildet aus ETA/Nord/Süd/WS den Median
  für wetter.aktuell.temperatur_korrigiert → ein Innen-Fühler verfälscht die Außentemperatur
  (Grafana, Morgenbriefing, Wärmebedarf-Signatur).
- Stattdessen TH01 Bad (a4c1388f0b92eb71) reihum umziehen. Achtung: fbh_nachlauf.js nutzt ihn als
  Bad-Referenz (ref), klima_logik/telegram als „Schlafzimmer“ → solange er woanders hängt, sind
  Bad-Nachlauf-Werte ungültig (Ausreißer).
- Weitere Temp-Fühler im Netz (Ort unklar, 10.12. 16:16): TH02Z a4c13829dfc9b6a6 7,2 °C,
  ZTH05_1 a4c138a8b3f53353 19,1 °C, ZTH05_1 a4c1388161f407cf 11 °C → Standorte von Stefan erfragen.
- UMZUG-LOG TH01 a4c1388f0b92eb71 (für Auswertung + Ausreißer fbh_nachlauf Bad):
  - 10.12.2026 16:19 Bad OG → WOHNZIMMER OG (neben BHT-002 2c11…). Referenz-Auswertung ab ~18:30.
    AUSWERTUNG 19:20 (InfluxDB, 15-min-Raster, 16:45–19:15, 11 Werte): Wohnzimmer-BHT (cal −3) − TH01
    = −0,32 … +0,18 K, Mittel −0,03 K → Kalibrierung −3 STIMMT (BHT misst in 0,5-K-Schritten, TH01 meldet
    nur bei Änderung). Raum 22,5 → 22,8 °C, BHT erreichte Soll 23 gegen 19:00. → TH01 kann zurück ins Bad.
  - 10.12.2026 ~19:32 WOHNZIMMER OG → GANG 1. OG (neben ZHT-002 a4c1387b40e90364, Stefan 20:10). Auswertung 11.12.
    Gang Treppenhaus (a4c138d0a5ca4495) hängt WEITER weg vom Verteiler als Gang 1. OG.
    ZWISCHENSTAND 20:08: TH01 23,6 °C (nur 2 Meldungen, ändert sich kaum), Gang 1. OG 25,0, Gang Treppenhaus 24,5
    (beide cal −3) → Thermostate zeigen 0,9–1,4 K MEHR als TH01 (passt zu „Verteiler heizt die Fühler“). Zu wenig
    Daten + Gang unklar → TH01 über Nacht liegen lassen, Auswertung 11.12.; Kalibrierung erst dann (ggf. −4).
    11.12. morgens: Stefan „man merkt das eine K Unterschied“ (Gang fühlt sich kühler an als Thermostat-Anzeige).
    Auswertung Nacht 22–06 Uhr per Flux (Grafana Explore, Mittel je Fühler, 15-min-Raster mit fill previous)
    → wenn Gang-Thermostate im Mittel ≥ 0,75 K über TH01: calibration −3 → −4 (ZHT-002 nur ganze K).
    Bad-Nachlauf (fbh_nachlauf.js, ref = TH01) ist ab 10.12. 16:19 bis zur Rückkehr ins Bad UNGÜLTIG.
    ERGEBNIS 11.12. 08:03 (Dashboard Fühler-Abgleich, letzte 12 h, TH01 neben Gang 1. OG):
    Gang 1. OG (cal −3) zeigt im Mittel +1,7 K mehr als TH01 (TH01 nachts 23,4 → 22,8 °C, Thermostat 24,5–25).
    → Vorschlag cal −3 → −5. FOLGE: Thermostat liest dann ~23 = Soll 23 → Gang-Kreis öffnet wieder
    (bisher praktisch immer zu) → Gang wird wärmer, Verbrauch steigt. Daher Soll Gang mit anpassen (Stefan entscheidet).
    Gang Treppenhaus: Wert 1,4 K NICHT gültig (TH01 lag nicht daneben) → eigener Test nötig.
    ENTSCHEIDUNG Stefan 11.12. ~08:10: Gang 1. OG (a4c1387b40e90364) calibration −5, Soll 22 (statt 23).
  - 11.12.2026 ~08:10 GANG 1. OG → GANG TREPPENHAUS (neben ZHT-002 a4c138d0a5ca4495). Auswertung frühestens
    12.12. morgens im Dashboard Fühler-Abgleich (Kachel „Gang Treppenhaus − TH01“, Zeitraum ab Umzug).
    Bad-Nachlauf weiter ungültig, bis TH01 zurück im Bad.
    11.12. ~09:45 Gang 1. OG UMGESTELLT (Stefan): calibration −5, Soll 22.
    Treppenhaus Zwischenstand 09:32: TH01 ~22,1 vs. Thermostat 24,5 → ~2,4 K; TH01 lag 1,2 m daneben, 30 cm tiefer.
    Plan: mittags Kachel „Gang Treppenhaus − TH01“ (Last 3 hours) → < 2,5 K: −5, sonst −6; Soll 22.
    Stefan: gewollt, dass die Gang-Kreise dadurch wieder laufen (vorher Treppenhaus-FBH praktisch nie an).
    Kontrolle: fbh.gang_treppe_og.heizt / fbh.gang_schlafzi_og.heizt (valve_state, InfluxDB) ab 11.12.
    11.12. vormittags Treppenhaus versehentlich auf −5 gestellt (Stefan); Rückstellung auf −3 kam nicht an.
    → BLEIBT −5 (passt zur Messung ~2,4 K). Soll Treppenhaus → 22. Kontrolle: TH01 bleibt bis abends daneben,
    Kachel „Gang Treppenhaus − TH01“ ab Umstellzeitpunkt sollte dann ±0,5 K zeigen. Gerätedisplay = Wahrheit.
    11.12. 11:11 Dashboard: Gang 1. OG nach Umstellung 09:45 UNVERÄNDERT 24,5–25 °C, Treppenhaus nur −0,5 K kurz vor 11:00
    → Kalibrierung offenbar NICHT angekommen (schwache Zigbee-Verbindung OG?). Prüfen: Display am Gerät,
    ack-Status des Werts in ioBroker (rot = unbestätigt). Notfalls direkt am Gerät (Menü CAL) einstellen.

## ioBroker Gesundheitscheck (10.12.2026 16:30, Browser-Session)
- Host hauspi: js-controller 7.2.5, Node 22.23.5, Kernel 6.18 (Pi, 4 Kerne, 4 GB). Uptime ~5,9 Tage.
  Load 4,9 (bei 4 Kernen = voll ausgelastet!), RAM 60 % (1,6 GB frei), Disk 1,9 GB frei von 14,4 GB (~13 %).
  → Disk + Load beobachten; ioBroker-Umzug auf Dell/Mac mini steht ohnehin im To-do.
- 17 Instanzen, alle aktiven laufen + verbunden: admin 8.3.15, discovery 5.2.0 (241 MB, läuft dauernd!),
  backitup 4.0.3, shelly 12.0.0, zigbee 3.5.5, tuya 3.18.2, ws 5.1.4, telegram 6.0.2, javascript 10.4.4,
  influxdb 5.1.8, midea 0.0.7, simple-api 3.0.7, solarlog 2.4.0. Deaktiviert: modbus, mqtt, iot, node-red.
  Keine Adapter-Updates offen.
- Scripts: 22, davon 20 aktiv; aus: eta_uri_scan (gewollt), puffer2_heizstab_schutz (entfernt 13.06., Objekt noch da).
- Backup (backitup): letztes ioBroker-Backup 10.12. 02:48, nächstes 11.12. 02:48 ✓.
- Log 10.12. 00:00–16:30: 96 warn/error, davon:
  - discovery.0: 15× error „Cannot detect wled“ + KNX EACCES → Adapter-Bug, harmlos; discovery braucht nicht dauernd laufen.
  - morgenbriefing.js: 06:30 getState „…occupied_heating_setpoint not found“ für die 4 OG-Thermostate
    (BHT-002/ZHT-002 haben current_heating_setpoint) → BUG, Soll fehlt im Briefing für OG-Räume.
  - zigbee TRV WC EG: Re-Announce + Sonoff-Attribut-Lesefehler (harmlos, beobachten).
  - zigbee Steckdose OG a4c1380b0ec1ffff: Überlastschutz-Werte 0 < min 0,1 (Adapter-Definition, harmlos).
  - telegram 02:10: 502 Bad Gateway (Telegram-Server, einmalig, reconnect ok).
- Verwaiste/eingefrorene javascript.0-States (seit Mai/Juni): eta.puffer.unten/ladezustand/zustand,
  eta.pellets.kessel/abgas/druck/verbrauch/behaelter/verriegelt, eta.aussen, solar.batterie.laedt/entlaedt,
  solar.einspeisung.wh/bezug.wh/timestamp, solar.heizstab.puffer.watt, puffer2.heizstab_schutz.* = Reste alter
  Script-Versionen → können weg.
  ETA liefert „xxx“ für pellets/holz ertrag_heute + leistung (/…/14877/0/12350 bzw. 2287) und pellets.kesseldruck
  → Leistung evtl. nur im Betrieb; ertrag_heute seit Juni NIE geliefert → URI falsch. eta.solar.leistung = ERR.
  WMZ Holz (/272/10921/14877) hat auch: 12488 Spreizung, 2272 Durchfluss, 2274 Wassermenge, 2273 Energie.

## Git-Branches (Umstellung auf main, begonnen 10.12.2026)
Ziel: EIN fester Branch `main` für alles — Claude-Sessions pushen dorthin, Grafana Git Sync liest ihn,
hauspi /deploy pullt ihn. Vorher: kein main, Default = claude/haussteuerung-setup-jm9NM (Session-Branch).
  1. [x] 10.12. main aus claude/haussteuerung-setup-jm9NM angelegt + gepusht (identischer Stand, alter Branch bleibt).
  2. [ ] GitHub Settings → General → Default branch = main (Stefan).
  3. [ ] Grafana Git Sync (Repository r9g7bv) Branch → main (Claude, Administration → Provisioning).
  4. [ ] hauspi: sudo -u iobroker git -C /home/pi/haussteuerung fetch && … checkout main, dann /deploy (Stefan).
  5. [ ] Danach nur noch auf main arbeiten; alten Branch erst löschen, wenn 2–4 erledigt sind.
Bis Schritt 3/4 erledigt sind: Änderungen auf BEIDE Branches pushen (sonst sehen Grafana/hauspi sie nicht).

## Zigbee-Netzwerkkarte (getMap 10.12.2026 16:50, nach Neustart hauspi)
- 21 Geräte, alle Interview SUCCESSFUL. Koordinator Z-Stack 00124b0024c8375a (USB /dev/ttyUSB0).
- Router (230 V): FBH Bad OG, FBH Wohnzimmer OG, Gang OG, Gang Treppenhaus (alle OG), Steckdose OG,
  Steckdose EG (= EINZIGER Router im EG). Alle anderen = batteriebetriebene End-Geräte.
- Koordinator sieht direkt nur: Steckdose OG 53, Steckdose EG 31, Bad OG 18, Wohnzimmer OG 1, Gang OG 1
  → Verbindung Koordinator ↔ Mesh schwach (Werte ≪ 100). Router untereinander gut (80–168).
  Verdacht: Dongle direkt am Pi-USB (USB3-/WLAN-Störungen) → USB-Verlängerung 1–2 m, Dongle weg vom Pi/Metall.
- EG-End-Geräte hängen z. T. an OG-Routern: TRV Schlafzimmer EG → Bad OG (96), TRV Bad EG → Gang OG (54),
  TRV WC EG → Wohnzimmer OG (nur 22! → erklärt Re-Announce/Lesefehler). Steckdose EG versorgt TRV Gang,
  Küche, Wohnzimmer EG 1/2 (80–152). → EG braucht 1–2 weitere Router (Zigbee-Steckdose/Thermostat 230 V).
- Zuordnung/Benennung: KEIN Gerät hat einen Raum (rooms = [] für alle 21, ioBroker-Aufzählung Räume leer).
  Generische Namen ohne Ort: TH02Z a4c13829dfc9b6a6 (7 °C, Kind von Wohnzimmer OG), ZTH05_1 a4c138a8b3f53353
  (19 °C), ZTH05_1 a4c1388161f407cf (11 °C) — einer davon Kind von Wohnzimmer OG, einer von Gang OG.
  TH01 a4c1388f0b92eb71 heißt „Bad“, hängt aber seit 16:19 im Wohnzimmer (Karte bestätigt: Kind von
  Wohnzimmer OG, LQI 156) → Name passt nicht mehr (Vorschlag „TH01 mobil“).
  Modell vs. Name: „Außen Süd“ = TH02Z, „Außen Nord“ = ZTH05_1 (stimmt mit Geräten überein).
- Ergänzung 16:53: Stick hängt bereits an USB-Hub mit ~0,5 m Abstand zum Pi (Stefan). Pi + Koordinator stehen
  im SPEICHER, alle Router in OG/EG → schwacher Koordinator-Link = Entfernung/Decke. Plan Stefan: Zigbee-
  Router-Steckdose (wie Steckdose OG) in den Speicher. Adapter-Config: Kanal 25, PAN 9095, Sendeleistung
  19 dBm (nahe Max.). Kanal 25 (2475 MHz) überlappt WLAN-Kanal 12/13 → Fritzbox-2,4-GHz-Kanal prüfen
  (1 oder 6 ideal). Zigbee-Kanal NICHT wechseln (alle Geräte neu anlernen).
- IDENTIFIZIERT 10.12. 16:52–16:55 (Wächter): ZTH05_1 a4c138a8b3f53353 = TREPPENHAUS SPEICHER
  (vorher 19,1 °C / 38 %; beim Abnehmen sofort 19,5 → 25,2 °C, Feuchte 38 → 67 %; die anderen zwei unverändert).
  Noch offen: TH02Z a4c13829dfc9b6a6 (7,2 °C / 77 %) und ZTH05_1 a4c1388161f407cf (11 °C / 66 %).
  UMBENANNT 10.12. 16:57 (OK Stefan, zigbee renameDevice): a4c138a8b3f53353 → „Treppenhaus Speicher“.
- REGEL ZIGBEE-BENENNUNG (ab 10.12.2026): Jedes Gerät bekommt BEIM ANLERNEN sofort einen Namen
  „<Raum> <Funktion>“ (z. B. „Bad OG Raumfühler“, „Küche EG TRV“) + Eintrag IEEE-ID/Raum/Typ in notes.md
  „Raumfühler“. Kein Gerät bleibt mit Modellnamen (TH02Z, ZTH05_1 …) stehen. Mobile Referenzfühler
  heißen „<Typ> mobil“ und ihr Standortwechsel kommt ins Umzug-Log.
- Namen-Historie der 3 Fühler: seit Zigbee-Audit 28.11. offen („Stefan ordnet beim Batteriecheck zu“), nirgends
  Klarname (nur IDs in influxdb_setup.js, nicht in Grafana). Werte 28.11.: TH02Z dfc9b6a6 7,6 °C/52 %,
  ZTH05_1 f53353 18,5/38 (= Treppenhaus Speicher), ZTH05_1 f407cf 8,5/66. Spur: TH02Z evtl. der im Mai/Juni
  getauschte/defekte bzw. Ersatz-Fühler (Außen Süd getauscht; Juni-Chat: TH02Z 30 K daneben, Ersatz übrig).
- 10.12. ~19:31: einer der beiden offenen Fühler (TH02Z dfc9b6a6 oder ZTH05_1 f407cf) hing in der WASCHKÜCHE EG (kalt),
  ~19:33 testweise ins Wohnzimmer gelegt → wer springt, ist „Waschküche EG“.
- 10.12. 19:38 Vollsuche aller Temperatur-States in ioBroker (alle Adapter): Temp-Fühler gibt es NUR bei zigbee
  (TH02Z dfc9b6a6, Außen Nord, Treppenhaus Speicher, ZTH05_1 f407cf, TH01, Außen Süd) + Midea-Klima
  (indoorTemperature) + Shelly-Gerätetemperaturen. Kein Tuya-WLAN-Fühler. → Ein Fühler, der hier nicht
  auftaucht, ist NICHT in ioBroker angelernt (oder Batterie leer).
- !!! AUSSEN SÜD (TH02Z a4c138b099b0852f): temperature/humidity seit 21.08.2026 13:22 eingefroren (−2,46 °C /
  79,6 %), Gerät aber available + link_quality frisch (17:44) + Batterie 87 % → meldet sich, liefert aber keine
  Messwerte mehr (Sensor defekt oder Reporting weg). wetterstation.js nimmt den alten Wert weiter in den Median
  (nur Bereichsprüfung −40…60, KEINE Altersprüfung) → temperatur_korrigiert seit August verfälscht.
- 10.12. 19:45 Waschküchen-Fühler (ohne Display, vorher NICHT in ioBroker) angelernt: neue IEEE a4c138064879806e,
  EndDevice, nwk 14965, Interview FAILED (model unknown) → neu anlernen nah an einem Router + Taste wach halten.
  Ausschluss: TH02Z dfc9b6a6 meldete 19:42 weiter 6,6 °C (nicht bewegt). Neue IEEE ≠ f407cf → echt neues Gerät.
  → 2. Versuch 19:49 SUCCESSFUL: Tuya TS0201 (_TZ3000_bgsigers, Adapter-Modell „ZTH05_1“), EndDevice,
  LQ 21. Umbenannt → „Waschküche EG Raumfühler“ (Benennungsregel). influxdb_setup.js ergänzt (wirkt nach /deploy).
  Erste Werte handwarm 27,6 °C / 36 %. Tipp fürs Anlernen von Tuya-Batteriefühlern: nah an Router + Taste alle
  paar Sekunden antippen, bis Interview durch ist.
- KLARSTELLUNG Stefan 10.12.: KEINER seiner Temp-Fühler hat ein Display. Die Adapter-Modellnamen (TH02Z, ZTH05_1)
  sind nur die Tuya-Zuordnung per Fingerprint und sagen nichts über Display/Bauform → nicht daraus schließen.
- URSACHE „Gang-Kalibrierung kommt nicht an“ (Browser-Session 11.12. 12:13): In ioBroker stehen
  Gang 1. OG cal −5 / Soll 22 und Gang Treppenhaus cal −3 mit ack=TRUE und from=admin.0 (09:37–09:48).
  ack=true heißt „Gerät hat das bereits“ → der Zigbee-Adapter SENDET NICHTS. Befehle müssen mit ack=false
  geschrieben werden (im Admin-Objektdialog Haken „Bestätigt“ AUS lassen). Gegenprobe: Bad/Wohnzimmer
  (10.12. per Script mit ack=false) zeigen from=zigbee.0 = vom Gerät bestätigt.
  Ist-Werte 12:12: Gang 1. OG 24,5 °C, Gang Treppenhaus 24 °C (TH01 daneben 21,9 °C → +2,1 K), beide
  valve_state closed seit Juli/Nov., link_quality Gang 1. OG 12 (schwach), Treppenhaus 57.
  GESETZT 11.12. 12:14 per Script (ack=false, OK Stefan): beide Gang-ZHT-002 calibration −5, Soll 22.
  Vom Gerät bestätigt (from zigbee.0): Gang 1. OG 24,5 → 22,5 °C, Gang Treppenhaus 24 → 22 °C.
  ACHTUNG: deadzone 1 K → Ventil öffnet erst bei Anzeige ≤ 21 °C. valve_state beider Gang-Thermostate
  seit Juli/Nov. nicht aktualisiert → fbh_nachlauf.js (nutzt valve_state) sieht Gang-Heizen evtl. nie.
- /deploy 11.12. 12:21 (Stefan): 20 OK, 0 Fehler. InfluxDB loggt ab 12:22 Waschküche EG Raumfühler (temperature + humidity).
- LOG-SPAM entdeckt 11.12.: shelly.0 warnt seit (spätestens) 11.12. 00:00 alle ~15 s, 2919× bis 12:23:
  Shelly Plus 1PM 192.168.178.23 (shellyplus1pm-2cbcbb3787ac): „General Status Notifications are disabled“.
  10.12. bis 16:30 trat das NICHT auf → vermutlich seit Neustart/Upgrade 10.12. ~16:38. Fix: in der Shelly-Weboberfläche
  → Settings → MQTT → „Generic status update over MQTT“ aktivieren. Belastet Log/SD-Karte/CPU.
  Gerätetemperatur Shelly 49,9 °C (unauffällig für Plus 1PM unter Last).
- HYSTERESE REAL GEMESSEN (11.12. 13:40, InfluxDB fbh.<raum>.heizt = running_state vs. local_temperature/Soll):
  Bad OG (Soll 23, deadzone 1): 11.12. EIN bei 23,0 · AUS bei 23,5 · EIN 23,0 · AUS 23,5 · EIN 23,0; 10.12. EIN bei 22,5.
  Wohnzimmer OG (Soll 23): 11.12. EIN bei 22,0. (10.12. 15:20–16:15 durch Kalibrier-Fehler verfälscht.)
  → deadzone 1 heißt NICHT „erst 1 K unter Soll“ (meine Annahme vom 11.12. 12:14 war falsch): BHT-002 schaltet
  ca. bei Soll −0,5…0 EIN und Soll +0,5 AUS, Anzeige nur in 0,5-K-Schritten. Effektive Schaltbreite ~0,5–1 K
  um das Soll. → deadzone NICHT ändern. Gang-ZHT-002 vermutlich ähnlich (valve_state wird nicht gemeldet → offen).
- ZIGBEE-TAB IM ADMIN ZEIGT NUR ROHES HTML (11.12. 13:58): Chrome blockiert im eingebetteten Rahmen (iframe)
  tab_m.html alle Unter-Dateien (materialize.css, jquery, admin.js …) mit „CORS (InsecureLocalNetwork)“ =
  Chromes neue Sperre „Zugriff aufs lokale Netzwerk“ für iframes. Kein ioBroker-/Pi-Fehler.
  WORKAROUND: Zigbee-Seite direkt öffnen: http://hauspi:8081/adapter/zigbee/tab_m.html?instance=0 (funktioniert,
  geprüft) – als Lesezeichen. Dauerhaft: Admin-/Zigbee-Update abwarten oder in Chrome Website-Einstellungen
  für hauspi:8081 „Lokales Netzwerk“ erlauben. Dort auf der Gerätekarte auch „Enables/disables physical input“
  = Kindersicherung (child_lock).

## Gang Treppenhaus Soll springt zurück (12.12.2026)
- 11.12. 12:14 per Script Soll 22 gesetzt + vom Gerät bestätigt; 12.12. 06:30 (Briefing) und ~09:50 (Stefan,
  current_heating_setpoint) wieder 23 °C. Verdacht: ZHT-002 im Programm-/Automatikmodus
  (programming_mode / workdays_schedule) → nächster Zeitplan-Punkt setzt Soll zurück.
  Prüfen: programming_mode, system_mode/preset, workdays_schedule. Lösung: manuell/hold ODER Zeitplan auf 22 setzen.
  Gang 1. OG zeigte 06:30 Soll 22 → dort offenbar kein Zurückspringen (vergleichen!).
  Beim Setzen in ioBroker: Haken „Bestätigt“ AUS (ack=false), sonst wird nichts gesendet.
  AUFGELÖST 12.12.: Stefan hat das Soll vermutlich selbst am Gerät auf 23 gestellt → kein Zeitplan-Problem.
  Entscheidung offen: 22 (wie Gang 1. OG) oder 23 lassen.

## REFERENZFÜHLER — aktuelle Zuordnung (maßgeblich für jede Kalibrier-Auswertung)
Auswertung immer direkt aus InfluxDB (Bucket „wetter“, 15-min-Raster, fill previous, Mittel Thermostat − Referenz,
erste 30 min nach Umzug verwerfen). Grafana „Fühler-Abgleich“ ist nur die Ansicht fürs Handy.
| Referenzfühler | IEEE | Prüft Thermostat | seit | Bemerkung |
|---|---|---|---|---|
| TH01 („Bad“) | a4c1388f0b92eb71 | FBH Bad 1. OG 9035eafffe2a7ad9 | 11.12. (Uhrzeit von Stefan offen, vor 15:07) | zurück im Bad → Bad-Nachlauf ab dann wieder gültig |
| Waschküche EG Raumfühler | a4c138064879806e | Gang Treppenhaus a4c138d0a5ca4495 | 11.12. (Uhrzeit offen, vor 15:07) | geloggt ab ~12:21 (/deploy 12:21, lt. changelog); nur vorübergehend, danach zurück in Waschküche EG |

Keine Referenz: Wohnzimmer OG (zuletzt 10.12. abgeglichen, cal −3 ok), Gang 1. OG (11.12. abgeglichen, cal −5).

## Beobachtung FBH OG 13./14.12.2026 (Screenshot Handy 14.12. 09:14)
- Bad hält 22–22,5 °C, Wohnzimmer 22,5–23 °C → Bad erholt sich jetzt (vgl. Sorge 12.12.).
- FBH-Pumpe: Heizen bis ~22 Uhr, Aus ~22–02:30, Heizen ~02:30–08, seit ~08 Uhr Aus; Vorlauf fällt danach
  von ~40 auf ~26 °C. Pumpe-Aus am Morgen = ETA-Zeitfenster/Heizgrenze? → in ETA prüfen.
- 13.12. ~16 Uhr: Bad-Thermostat kurz auf 20,5 °C eingebrochen = LÜFTEN (Stefan, Fenster länger offen) → erholt sich schnell.
- Sa 12.12. nach dem Duschen Bad-Fenster ~3 h offen vergessen → danach trotzdem schnell wieder angenehm (FBH + Handtuchheizkörper).
  → Bad-Nachlauf-Ereignisse rund um Lüften sind kein Messfehler; bei Ausreißern in fbh_nachlauf daran denken.
- Gutes Fenster für fbh_nachlauf.js: Pumpe läuft durchgehend → Bad-Ereignisse ab 11.12. nachmittags gültig.

## Grafana am Handy ohne manuelles Tailscale (14.12.2026)
- Tailscale-App iOS → Einstellungen → „VPN On Demand“: verbindet automatisch (z. B. außer im Heim-WLAN).
- Zuhause im WLAN geht auch direkt http://192.168.178.130:3001 (ohne Tailscale).
- Dashboard als Lesezeichen „Zum Home-Bildschirm“ (Safari Teilen-Menü), optional URL mit ?kiosk.
- NICHT: Tailscale Funnel / Grafana öffentlich ins Internet stellen.
- 14.12.: VPN On Demand (Wi-Fi + Cellular = Connect) → Shelly-App zeigte ALLE Geräte offline
  (lokale Erkennung im Heim-WLAN durch Tailscale gestört). Tailscale aus → wieder online.
  Lösung: Wi-Fi „Connect except on…“ Heim-WLAN ausnehmen (zuhause Grafana über 192.168.178.130:3001).

## Haus: zwei Treppenhäuser (14.12.2026)
- Das Haus hat ZWEI Treppenhäuser. „Gang Treppenhaus“-Thermostat (ZHT-002 a4c138d0a5ca4495, FBH OG) sitzt im EINEN.
- Das ANDERE Treppenhaus verbindet den Gang EG offen bis ins 2. OG/DG, kaum gedämmt → Hauptverlust für Gang EG.
  Lösung gehört zum geplanten DG-Ausbau (Dämmung, ggf. Tür/Abschluss), nicht zur Heizungsregelung.
- Bei Auswertungen Gang EG: niedrige Temperatur dort ist baulich erwartbar, kein Fehler.

## ETA FBH: Heizgrenze für [Absenken] = 2,0 °C (Foto Stefan 15.12.2026)
- ETA → FBH → Menü „Heizgrenze für [Absenken]“ = 2,0 °C (Außentemp.). „Vorlauf Absenkung“ = 3,0 K (Foto 14:16).
- Heizkurven-Grafik: rot = Tag (Heizen), blau = Absenken (3 K tiefer), senkrechte Linien = Heizgrenzen
  (blau endet weit links bei 2 °C), gelb gestrichelt = aktuelle Außentemp. liegt ZWISCHEN den Grenzen
  → tagsüber heizt sie, im Absenken ist die Pumpe aus.
- Empfehlung Claude: Vorlauf Absenkung 3 K so lassen; nur Heizgrenze Absenken auf ~Wert der Tag-Heizgrenze
  (rote Senkrechte) anheben → nachts Vorlauf ~3 K tiefer statt Pumpe aus. Ein paar Nächte testen (Puffer morgens!).
- Bedeutung: Im Absenkbetrieb schaltet der FBH-Kreis (Pumpe) AUS, sobald es draußen wärmer als 2 °C ist.
  → Erklärt „Absenken = Pumpe aus“ (fbh.zustand_num 2) und den kalten Heizkörper im Eingang.
- Hebel für Variante A (FBH durchlaufen, nachts nur tieferer Vorlauf): Heizgrenze Absenken anheben
  (z. B. auf 10–15 °C bzw. wie Heizgrenze Tag) + „Vorlauf Absenkung“ moderat (z. B. 3–5 K).
- Heizgrenze für [Heizen] = 17,5 °C (Foto 14:17). Grafik-Abgleich: Punkte bei −10/+10 °C, rote Senkrechte ≈ 17,5 °C,
  blaue ≈ 2 °C, aktuelle Außentemp. (gelb) ≈ 5–6 °C → bestätigt: tagsüber Heizen, nachts Pumpe aus.
- VORSCHLAG Absenkbetrieb (15.12.): Heizgrenze Absenken 2,0 → 15,0 °C, Vorlauf Absenkung 3 K lassen.
  Im Winter läuft die FBH damit nachts durch (~3 K tiefer); in milden Übergangsnächten > 15 °C bleibt sie aus.
- FBH-Heizkurve: Vorlauf bei −10 °C = 41 °C, bei +10 °C = 33 °C → 0,4 K pro K, Vorlauf ≈ 37 − 0,4 × Außen.
  Tag/Nacht (Absenkung 3 K): −10 °C 41/38 · 0 °C 37/34 · +5 °C 35/32 · +10 °C 33/30 · 15 °C ~31/28.
  Links von −10 °C flach (Max. ~41 °C).

## TEST FBH Absenken mit laufender Pumpe — Start 15.12. 15:22 (Stefan)
- ETA FBH: Heizgrenze für [Absenken] 2,0 → 15,0 °C. Sonst unverändert (Heizgrenze Heizen 17,5 °C, Absenkung 3 K, Kurve 41/33).
- Erwartung: nachts fbh.zustand_num = 2 (Absenken) aber Pumpe läuft, Vorlauf ~32 °C statt Abfall auf Raumtemp.
- Beobachten 3–7 Nächte: Puffer-Ladung morgens (vs. Woche davor), Raumtemps OG/Gänge (zu warm?),
  Heizkörper Eingang (lauwarm?), Holzverbrauch. Zurück: Heizgrenze Absenken wieder 2,0 °C.
- ACHTUNG Auswertung: Bisher hieß zustand 2 = Pumpe aus (fbh_nachlauf.js verwirft Ereignisse bei pumpe ≠ 1).
  Ab jetzt läuft die Pumpe auch bei 2 → Nachlauf-Ereignisse nachts werden weiter verworfen (ok, konservativ).
- 16.12. 08:18 (Foto ETA): FBH „Absenken“, Vorlauf 33 °C, Außen 2,8 °C, Kreis aktiv (Pumpe läuft) → Test funktioniert.
  Rechnerisch Nacht 37 − 0,4×2,8 − 3 ≈ 33 °C ✓. Mit alter Grenze 2 °C wäre die Pumpe jetzt AUS gewesen.
  ETA-Heizzeiten FBH (Zeitautomatik, ab 14.12.): ca. 01:30–06:45 und 13:30–21:00 Heizen, sonst Absenken.
- 16.12.: Heizkörper Eingang jetzt warm — etwas wenig, reicht aber zum Anwärmen von Schuhen/Jacken (kein Wohnraum) → Ziel erreicht.
- Auswertung geplant 23.12. (Erinnerung gesetzt): Grafana 7 Tage vs. Woche 08.–15.12. — Puffer morgens, Räume OG/Gänge,
  Thermostat-idle-Anteil, Holzverbrauch → Entscheidung behalten / zurück auf 2 °C.
- Grafana „FBH-Pumpe“ (Handy + FBH OG): Mapping 0 Aus blau / 1 Heizen orange / 2 Absenken lila / 3 grau war schon da.
  Vor dem Test kam nachts nie 2, weil die ETA bei überschrittener Heizgrenze Absenken „Aus …“ meldet (eta.js → 0).
  Lila „Absenken (Pumpe läuft)“ erscheint erst ab 15.12. ~21:00. Falls stattdessen grau: ETA-Text im Log
  („ETA eta.fbh.zustand: Zustand "…" → 3“) prüfen und zustandAlsZahl() in eta.js ergänzen.
- 16.12. (Stefan): Thermostate schalten wie erwartet — aus bei Soll, wieder an nach Abkühlung durchs Lüften (ausgiebig getestet).
  Sonne heizt heute zusätzlich den Wohnzimmer-Boden (Fremdwärme) → Nachlauf-Ereignisse Wohnzimmer 16.12. tagsüber
  können Sonnen-Anstieg enthalten; bei Auswertung fbh_nachlauf sonnige Tage (wetter.aktuell.solar) ggf. ausklammern.

## Solarmanager-Geräteliste (solar.geraete.alle_json, 16.12.2026 ~13:10)
Datum = Anlagedatum im SM (aus der ObjectId). Noch nicht zugeordnet:
| ID | Leistung 13:10 | angelegt | Vermutung |
|---|---|---|---|
| 672cd496e4b1e4feca2e4b4c | 2272 W | 07.11.2024 | PV/Wechselrichter oder Phasenmessung (lt. solarmanager.js „Phasen-Messgeräte“) |
| 672dccfdc008a5373eadad23 | 3626 W | 08.11.2024 | dito |
| 672e09ecbf2027621d498c3c | 0 W | 08.11.2024 | dito |
| 672cd509c236754662c26068 | −98 W | 07.11.2024 | Zähler/Messgerät? |
| 674070023954087bcf32886a | 683 W | 22.11.2024 | größerer Verbraucher (Wallbox/WP/Klima?) |
| 676ffa4deaee165817ce5368 | 0 W, switchState 1 | 28.12.2024 | schaltbar → Pool? |
| 6762c8013fd6f36ef51e6529 | 0 W | 18.12.2024 | Tasmota-Steckdose (Charge 1) |
| 6762d4b8b49605b5ce3f76c7 | 1 W | 18.12.2024 | Tasmota (Charge 1) |
| 6762d0bb047d6cabb9f30baf | 63 W | 18.12.2024 | Tasmota (Charge 1) |
| 67dd740902f86d05003211b1 | 5 W | 21.03.2025 | Tasmota (Charge 2) |
| 67dd7838334f17a080f41369 | 1 W | 21.03.2025 | Tasmota (Charge 2) |
| 67dd8312ea5515fa9757b1ec | 0 W | 21.03.2025 | Tasmota (Charge 2) |
| 6a64679e3a5d9f23f088a09a | – (keine Werte) | 25.07.2026 | neu/offline? |
Zuordnung über SM-App (Gerätenamen + Watt zum selben Zeitpunkt) offen.
- Tasmota im SM (Screenshots Stefan 16.12. 13:15): Wassersprudler 192.168.178.51 (Energiemessung),
  Waschmaschine .36 (Energiemessung), Trockner .32 (Energiemessung), Poolpumpe .31 (Smart Plug, schaltbar,
  min. Einschaltleistung 20 W, Mindestlaufzeit 15 min). „Geräte-Aktivität“ = Meldestufe (Warnung/Fehler), kein Status.
  Zuordnung: Poolpumpe = 676ffa4deaee165817ce5368 (einziges Gerät mit switchState). Rest per Watt-Vergleich offen.

## Tuya-WLAN-Thermostate (ab 18.12.2026)
| Raum | tuya-ID | Name in App | Bemerkung |
|---|---|---|---|
| Küche OG | tuya.0.bfd621e4fabb790825gagg | „Smart Thermostat“ | 18.12. ~15:42 in ioBroker, DPs 1–6, 101–104 (3, 102, 104 nur lesbar) |
DP-Bedeutung noch offen (Tuya liefert nur Nummern). Typisch bei BHT-002-WLAN: 1 an/aus, 2 Soll, 3 Ist (read-only),
4 Modus, 5 Eco, 6 Kindersicherung, 101–104 Bodenfühler/Heizstatus/Zeitplan — per Werte-Vergleich bestätigen.
State noLocalConnection prüfen (true = nur Cloud).
- 18.12. ~15:45 Küche OG: online=false, ip=(null), noLocalConnection=false, DP6=false → Adapter hat das Gerät
  lokal (UDP-Discovery) noch nicht gefunden. Schritte: tuya.0 neu starten → 2 min warten; sonst IP aus Fritzbox
  (feste IP) in State ip schreiben (Bestätigt AUS) + tuya.0-Log prüfen (Protokollversion/Local-Key).
- Küche OG Tuya: MAC 2c:b4:71:df:60:50, WLAN −47 dBm (sehr gut). Die „IP“ in der Smart-Life-App ist die ÖFFENTLICHE
  Internet-IP (Cloud-Sicht), nicht die Heimnetz-IP → lokale IP über MAC in der Fritzbox suchen.
- tuya.0-Log 18.12. 15:40 (Adapter 3.18.2): altes Gerät 121075124022d88f2e59 → „Init with IP=192.168.178.20, Version=3.3“ ✓.
  Neues Küche OG bfd621e4… → nur „Connect locally to device“, KEIN „Init with IP“ → IP per UDP nicht gefunden.
  Vermutung: neues Gerät = Tuya-Protokoll 3.4/3.5 (sendet Broadcast anders/auf Port 7000) → IP manuell eintragen
  (State ip, Bestätigt aus) + tuya.0 neu starten; sonst Adapter-Update prüfen. Local Keys NIE ins Repo/Chat.
- Fritzbox-Ereignisse 18.12.: MAC 2C:B4:71:DF:60:50 meldet sich als „lwip0“ (2,4 GHz, erstmals 15:38:34,
  verbunden 15:40:31). IP steht in den Ereignissen nicht → Heimnetz → Netzwerk → „lwip0“.
- 18.12. 16:04: IP 192.168.178.78 eingetragen → Log „bfd621e4… Init with IP=192.168.178.78, Version=undefined“.
  Protokollversion unbekannt (kam nicht per UDP). Nächster Schritt falls online=false: Objekt tuya.0.bfd621e4fabb790825gagg
  → JSON → native.version auf "3.4" (sonst "3.5", "3.3") setzen, tuya.0 neu starten. Feste IP in Fritzbox (lwip0) setzen.
- 18.12. ~16:10 Werte Küche OG (online=false → vermutlich nur Stand aus Cloud-Sync, nicht live):
  1=true · 2=2,15 °C · 3=2,6 °C (🔒) · 4=1 · 5=false · 6=false · 101=Base64 (AAYoAAgeHgseHg0eAB…) · 102=5 °C (🔒) · 103=0 · 104=true (🔒)
  Vermutete Bedeutung (Skalierung im Adapter ×10 zu klein): 1 an/aus · 2 Soll = 21,5 °C · 3 Ist = 26,0 °C ·
  4 Modus (1 = manuell?) · 5 Eco · 6 Kindersicherung · 101 Wochenprogramm · 102 Frostschutz/Min 5 °C? ·
  103 Fühlerwahl? · 104 heizt/Relais an. → Live-Werte nach online=true mit Display vergleichen.
- BESTÄTIGT Stefan 18.12.: Display Küche OG Soll 21,5 / Ist 26 → DP2 = Soll, DP3 = Ist (Adapter-Wert ×10).
  Ist 26 °C vermutlich zu hoch (Eigenerwärmung WLAN-Modul/Relais, typ. +2–4 K) → Kalibrierung wie Gang nötig.
  Kein Kalibrier-DP sichtbar → Korrektur am Gerätemenü (Installer-Menü) oder ggf. weiterer DP. Vorher TH01 einige
  Stunden daneben legen (Abgleich wie Gang, Grafana „Fühler-Abgleich“ um Küche OG ergänzen sobald live geloggt).
- Korrektur 18.12.: Küche-OG-Thermostat war AUS (heizte nicht), Stefan hat es danach testweise eingeschaltet.
  → DP1=true / DP104=true im Snapshot passen nicht sicher zu „aus“ (Snapshot evtl. veraltet, online=false).
  Bedeutung DP1/DP104 erst mit Live-Werten klären (an/aus schalten und beobachten). Ist 26 °C trotz „aus“ →
  nicht Relais-Wärme; Fühler/Einbauort oder Modul-Eigenwärme → TH01-Abgleich klärt es.
- Küche OG Raumfühler TH01: IEEE a4c1386cdb86eaea (nwk 47489), seit 18.12., LQ 33, Batterie 100 →
  Referenz für Tuya-Thermostat Küche OG. Logging in influxdb_setup.js ergänzt (wirkt nach /deploy).
- Tuya-Thermostat Küche OG Firmware: Hauptmodul V1.0.0 (3.1.42), MCU V1.1.4, Auto-Update an.
- 18.12. ~16:15 Schnellvergleich Küche OG: TH01 23,48 °C vs. Tuya-Display 26 °C → Thermostat ~+2,5 K zu hoch.
  Vorläufige Kalibrierung −2,5 K (bzw. −2/−3 je nach Schrittweite). Bestätigen nach einigen Stunden/über Nacht.
- Tuya-Thermostat Küche OG hängt auf ~1,75 m (Stefan). Oben ist es wärmer (Schichtung ~0,5–1 K) → ein Teil der
  +2,5 K ist echt, nicht Fühlerfehler. Kalibrieren auf TH01 in Aufenthaltshöhe (~1–1,5 m, Innenwand) ist trotzdem richtig.
- Neue TH01 18.12.: Wohnzimmer OG Raumfühler a4c1381fe76e8e1c (nwk 16078, LQ 33) → Referenz für BHT-002 Wohnzimmer OG
  (2c1165fffe52fc24). „Gang OG Technik“ (Stefans Name) = Raumfühler am Gang 1. OG (FBH-Kreis OHNE Treppenhaus,
  ZHT-002 a4c1387b40e90364), 16:17 25,96 °C / 34 % — IEEE a4c1380afc48f3ee (nwk 63372, LQ 36). Umbenennen nach Regel z. B. „Gang 1. OG Raumfühler“.
- 18.12. ~16:40: Küche OG Tuya ONLINE mit native.version = 3.5 (3.4 = false). Gesetzt per SSH:
  `iobroker object set tuya.0.bfd621e4fabb790825gagg native.version=3.5` + `iobroker restart tuya.0`.
  Weitere Tuya-Thermostate desselben Typs: gleich 3.5 setzen + IP manuell (UDP-Discovery findet sie nicht).
  Logging DP 3/2/1/104 in influxdb_setup.js ergänzt (wirkt nach /deploy). DP1/104-Bedeutung per Ein/Aus-Test klären.
- Stefan hat das Küche-Thermostat zwischendurch NEU mit der App verbunden → Tuya vergibt dabei einen NEUEN Local Key.
  tuya.0 holt den Key beim Neustart per Cloud-Sync (Log zeigte danach anderen Key). Lehre: nach jedem Neu-Koppeln
  tuya.0 neu starten. Ob 3.4 nur am alten Key scheiterte, ist offen; 3.5 + neuer Key funktioniert → so lassen.
- 18.12. 16:44 Fühler-Abgleich (erste ~30 min, nur grob): Gang 1. OG −3,0 K · Treppenhaus +0,8 K · Wohnzimmer OG −0,3 K ·
  Bad OG +0,3 K · Küche OG No data (Tuya-DP3/TH01 Küche noch ohne neuen Wert seit Logging-Start?).
  Gang 1. OG −3,0 ist NICHT verwertbar: TH01 „Gang OG Technik“ liegt auf dem Schrank mit Router + weiteren Geräten
  (Abwärme → 25,96 °C). → TH01 umsetzen (Innenwand, 1–1,5 m, weg von Geräten), Kalibrierung −5 vorerst NICHT ändern.
- Hersteller der Tuya-WLAN-Thermostate = MOES (Anleitung nennt Moes-App). Entscheidung Claude-Empfehlung 19.12.:
  in Smart Life BLEIBEN — Moes ist Tuya-OEM, gleiches Bedienfeld; Wechsel zur Moes-App = neu koppeln = neuer Local Key +
  anderes Konto → tuya.0-Sync (Smart Life) sieht die Geräte nicht mehr. Kalibrierung: App-Einstellungen / DP103-Test /
  Gerätemenü (aus, „M“ 5 s halten, Punkt 1).
- MOES-Anleitung (Fotos 19.12.): Systemmenü = Thermostat AUS → ⊞ (Menü) + 🕒 (Uhr) gleichzeitig 5 s halten →
  ⊞ blättert, ▲/▼ ändert, speichert automatisch. Codes (Werkseinstellung):
  1 Temperaturkompensation −9…+9 °C (−3!) · 2 Totzone 1–5 °C (1) · 3 Tastensperre (01) · 4 Sensor In/Ou/AL (AL) ·
  5 Min-Soll 5–15 (05) · 6 Max-Soll 15–45 (35) · 7 Anzeige (00 = Soll+Ist) · 8 Frostschutz 0–10 (00) ·
  9 Übertemperaturschutz 25–70 (45, Bodenfühler) · A Sparmodus (0) · B Eco-Temp 0–30 (20).
  Bodenfühler anzeigen: ▼ 5 s halten. Werk ist schon −3 → Küche OG zeigt trotzdem +2,5 K zu viel →
  neuer Wert = aktueller Code-1-Wert − 2,5 (ganze Grad: −2 oder −3 abziehen). Code-1-Ist-Wert noch offen.
- 19.12. ~10:18: Küche OG Code 1 Temperaturkompensation −3 → −6 (Stefan). Erwartung: Display ≈ TH01 (vorher +2,5 K) → evtl. jetzt −0,5 K. Prüfen im Fühler-Abgleich (Zeitraum ab Umstellung).
- 19.12. 11:31: Erste Messung nach Umstellung (ca. 10:45–11:30): Küche −0,9 K (Thermostat zeigt jetzt zu wenig). Erst Nachtmittel abwarten; bleibt es ≈ −1 → Code 1 auf −5.

## Fund 19.12.: Raspberry Pi CM4 + IO Board
- Compute Module 4 auf offiziellem CM4 IO Board. Auf dem Foto zu erkennen: eMMC verbaut (Samsung, vermutlich 16 GB), WLAN-Version (Antennenanschluss), PCIe x1, RTC mit CR2032-Halter, 12-V-Eingang.
- Mit eMMC ist der uSD-Slot ohne Funktion. Flashen: Jumper „disable eMMC Boot“ (J2) setzen, über Micro-USB mit rpiboot/rpi-imager.
- Prüfen nach Boot: `cat /proc/device-tree/model`, `free -h`, `lsblk`.
- Idee: Ersatz/Nachfolger für hauspi (eMMC robuster als SD, NVMe über PCIe möglich). Nicht dringend, Platte stabil.
- Dazu gefunden: ca. 7" HDMI-Touchdisplay (HDMI + USB-Touch), 2,5"-HDD WD Green 2 TB (WD20NPVT, Baujahr 2013, 5400 rpm), mehrere kleine microSD-Karten (MediaRange) mit Adaptern.
- Ideen: CM4 + Display als Wand-Panel (Chromium-Kiosk mit Grafana/ioBroker-VIS). HDD nur für Backups (13 Jahre alt, nicht als Systemplatte).
- Dazu gefunden: ca. 7" HDMI-Touchdisplay (HDMI + USB-Touch), 2,5"-HDD WD Green 2 TB (WD20NPVT, Baujahr 2013, 5400 rpm), mehrere kleine microSD-Karten (MediaRange) mit Adaptern.
- Ideen: CM4 + Display als Wand-Panel (Chromium-Kiosk mit Grafana/ioBroker-VIS). HDD nur für Backups (13 Jahre alt, nicht als Systemplatte).
