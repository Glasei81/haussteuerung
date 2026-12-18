# Changelog — Haussteuerung Raubling

Chronologische Entwicklungshistorie. Jede Session mit Datum und Inhalt.

---

## 21.05.2026 — Projektstart
- InfluxDB Datenaufzeichnung gestartet (Bucket: wetter, Org: iobroker)
- Grundinfrastruktur: hauspi (ioBroker), Dell Laptop (InfluxDB + Grafana)

## 25.05.2026
- windGust (Windböen) ins Wetterstation Script ergänzt
- windGust wird in InfluxDB aufgezeichnet

## 26.05.2026 — Kontext-Ordner erstellt
- context/ Ordner mit Todo, Notes, IDs angelegt
- Prinzip "Files over Tools" definiert

## 28.05.2026
- Beobachtung: PV 9613W, Batterie 99%, ETA lud trotzdem über Puffer (nicht via myPV)
  → Erkenntnis: WW-Optimierung via ETA-POST wäre möglich, aber Entscheidung dagegen (nur Hinweise)
- Puffer 1 Schichtung dokumentiert:
  Fühler 1: 66°C / 2: 64°C / 3: 53°C (Thermokline) / 4: 47°C / 5: 46°C → 36% Ladung

## 05.06.2026
- ETA Script komplett neu auf Basis eta_menu.xml analysiert

## 07.06.2026 — Heizungsumbau abgeschlossen, großes Update
- eta.js neu: 50 Datenpunkte, alle Fühler aktiv, URI-Korrekturen (node-basierte URIs)
  - Puffer 1 Fühler 2/3/4: /272/10601/0/11328|29|30/0
  - Puffer 2 mitte + unten: /121/10601/0/11328|29/0
- Solarmanager Script kritischer Bug behoben: API-Feldnamen korrigiert, Script las nie Daten
- Puffer 2 Heizstab (Shelly Pro3, 3 Relais) eingebunden: solar.puffer2.watt
- InfluxDB: 31 ETA States aktiviert via influxdb_setup_eta.js
- Telegram Script in eigenes telegram.js ausgelagert (war in eta_pellets_logik.js)
- Weatherunderground Adapter gelöscht
- Tailscale auf hauspi eingerichtet (http://hauspi:8081 von überall)
- puffer2_heizstab_schutz.js erstellt (Schutzlogik 65°C)
- 4 ETA Sub-Scripts erstellt: eta_solar, eta_zirkulation, eta_puffer2, eta_scheitholz
- URI-Korrekturen per eta_uri_scan.js bestätigt, alle 50 DP liefern plausible Werte
- Abkühlkurve erster Datenpunkt: 43,8°C → 40,8°C in 13h bei 20–27°C Außen = 0,23°C/h

## 08.06.2026
- klima_logik.js komplett neu für Midea Schlafzimmer (153931628437826)
  States: klima.schlafzimmer.aktiv / start_zeit / pause_start / grund
  NOCH NICHT AKTIV — Midea-Adapter muss erst laufen
- wetterstation.js: API-Key aus Code entfernt → ioBroker-States

## 10.06.2026 — Pellets-Automatik Entscheidung
- Pellets-Automatik auf Hinweis-Modus umgestellt (kein automatischer ETA-POST mehr)
  Hintergrund: ETA steuert Heizung selbst, Automatik-Eingriff birgt Risiko
  Neue Logik: Telegram-Empfehlung bei Wechsel, /pellets_ein und /pellets_aus manuell
  Sicherheit: Auto-Modus hebt vergessene Sperre einmalig auf

## 13.06.2026 — Deploy-System + InfluxDB komplett + Puffer2 Analyse
- **Deploy-System vollständig in Betrieb**
  - HTTPS Clone (kein SSH-Key nötig für public repo)
  - sudo chown -R iobroker:iobroker /home/pi/haussteuerung
  - ioBroker javascript.0: "Enable Exec" + "setObject erlaubt" aktiviert
  - deploy_listener.js kann neue Scripts anlegen (setObject mit vollem Script-Objekt)
  - 14 Scripts via /deploy: "Deploy: 14 OK, 0 Fehler" ✓
  - git pull immer als iobroker: sudo -u iobroker git -C /home/pi/haussteuerung pull

- **InfluxDB auf 66 Datenpunkte erweitert**
  - Alle 10 Zigbee-Geräte aufgenommen (TH02Z, ZTH05_1, TH01, BHT-002, ZHT-002)
  - influxdb_setup.js ersetzt influxdb_setup_eta.js vollständig
  - Log: "InfluxDB Setup abgeschlossen: 66 aktiviert, 0 Fehler" ✓

- **ETA Puffer2 "Sofort laden" analysiert**
  - URI: /121/10601/0/0/13025, Enum: 1802=Aus, 1803=Ein
  - POST value=1803&at=0 → ETA antwortet <success>
  - ABER: ETA startet Pumpe nur wenn P2 Wärmebedarf hat (P2 < P1)
    → bei P2 > P1 (unserem Szenario) keine Reaktion → Pumpe bleibt aus
  - Ausgang (2130) und Anforderung (2130, 2133) sind read-only / ETA-intern gesteuert
  - LÖSUNG: Shelly 1PM direkt an der Pumpe (noch offen, Koordination Heizungsbauer)

- **eta_puffer2_rueckspeisung.js erstellt**
  Trigger automatisch (P2 > P1 + 10°C, nur 9–19 Uhr, 2h Cooldown) + /p2rueck manuell
  Solange ETA kooperiert — bei P2 > P1 keine Wirkung ohne Shelly

- **puffer2_heizstab_schutz.js entfernt**
  Shelly Pro3 hat keine Leistungsmessung → solar.puffer2.watt las falschen Wert
  → Fehlalarme und falsche Relais-Abschaltungen
  ETA + Heizstab-Hardware haben eigene Sicherheiten → Script redundant und fehlerhaft

- **telegram.js /status erweitert**
  P1/P2 Temperaturdifferenz (Δ) direkt sichtbar
  Rückspeisung-Status: wann zuletzt + Grund
  /p2rueck in /hilfe

## 01.07.2026 — Außentemperatur-Korrektur + WW-Nachtverlust-Diagnose
- **Korrigierte Außentemperatur** (wetterstation.js)
  Neuer State wetter.aktuell.temperatur_korrigiert = Median aus ETA / Fensterfront Nord /
  Fensterfront Süd / Wetterstation. Median wirft Ausreißer (Süd-Sonne, Betondach-Bias der WS)
  automatisch raus. Plausibilitätsgrenze -40..60°C gegen defekte Sensoren.
  Fensterfront Süd war defekt (~10°C), Sensor getauscht → wieder als 4. Quelle aktiv.
  /status "Außen" zeigt den korrigierten Wert. In InfluxDB aufgezeichnet.
- **Schwerkraftbremsen-Diagnose Warmwasser** (zirkulation_monitor.js neu aufgebaut)
  Beobachtung: WW fällt nachts ~60→46°C obwohl Zirkulation 22–05 aus ist.
  Verdacht: defekte Schwerkraftbremse → Thermosiphon durch Zirkulationsleitung.
  Monitor misst jetzt WW oben+unten 22:10→04:50 (pumpenloses Fenster), Rate °C/h + Bewertung.
  Telegram-Warnung nur wenn Rate > 0,8 °C/h (normal ~0,2–0,4). /wwnacht für Abruf.
  rate_nacht + delta_nacht in InfluxDB für Grafana-Trend.
- **Log-Analyse 03.07.2026**: alte Monitor-Version maß 01:00=54°C → 05:40=49°C = 5°C /
  4,67h ≈ 1,07 °C/h → bestätigt Schwerkraftbremsen-Verdacht (weit über Normal).

## 03.07.2026 — klima_logik robuster (Log-Analyse)
- **Midea offline abgefangen** (klima_logik.js)
  Log war voll mit "State midea.0.153931628437826.powerState not found" — Gerät nicht
  erreichbar, States fehlten. Automatik prüft jetzt existsState() und pausiert sauber,
  meldet einmalig per Telegram (offline + wieder-online), statt alle 5 Min zu spammen.
- **Anti-Takt** (klima_logik.js + klima_treppe.js)
  Netto-Leistung ist als 5-Min-Momentanwert extrem verrauscht (−7700 … +8137 W durch
  Lastspitzen). Alte Logik schaltete auf Einzelspitzen → EIN/AUS/EIN im 10-Min-Takt.
  Neu: Energie-Sperre entprellt (erst nach 2 Zyklen), Sperren greifen erst nach 20 Min
  Mindestlaufzeit, jede Nicht-Komfort-Abschaltung setzt 1h Pause → kein Kurztakten mehr.

## 03.07.2026 — TRV #1, Windrichtung, korrigierte Außentemp
- **TRV „Gang EG"** (Sonoff TRVZB) angelernt + geloggt: Ist/Soll/Batterie direkt,
  heizt (1/0) aus neuem trv_heizkoerper.js (running_state gespiegelt, da kein
  pi_heating_demand am TRVZB). Skaliert über TRVS[]-Array auf die 4 geplanten.
- **Korrigierte Außentemperatur**: Median aus ETA/Nord/Süd/Wetterstation
  (wetter.aktuell.temperatur_korrigiert), Süd-Sensor nach Tausch wieder dabei.
- **Windrichtung** ins InfluxDB-Logging (Basis für Windrad-Analyse, Erler Wind SO).

## 05.-07.07.2026 — Heizstäbe komplett, /status-Cockpit, Schwerkraftbremse, Wasserzähler
- **Elektrische Wärmezufuhr vollständig erfasst** (Wärmebilanz-Terme komplett):
  - myPV Puffer + WW: Leistung wattgenau aus Solarmanager-API ausgelesen
  - Puffer 2 (Pro3) + Puffer 1: Leistung aus Relais-Schaltzustand × 1500/1000 W
    (Relais-IDs per Einschalt-Test identifiziert; alte IDs waren Phasen-Messgeräte)
  - alle in InfluxDB
- **/status stark erweitert** zum vollen Cockpit (Puffer 1+2, WW, Heizkreise, Kessel,
  Solarthermie, PV/Batterie, alle Heizstäbe, WW-Nacht, Forecast).
- **/wind** Telegram-Windrose (8 Sektoren + Ø + stärkste Böe heute).
- **Schwerkraftbremse WW — diagnostiziert UND repariert**:
  - Nachtmonitor (21:10→05:40, 385L Sieger-Boiler) maß 1,18 °C/h ≈ 5× Datenblatt-Standby
  - Stefan hat Rücklaufsicherung an Zirkulationspumpe ausgebaut + entkalkt
  - ERGEBNIS: Rate auf 0,47 °C/h halbiert, Bewertung „normal" → Erfolg messbar belegt
    (~800–1300 kWh/Jahr Mehrverlust beseitigt). /wwnacht zeigt jetzt auch kWh.
- **Wasserzähler-Tool** (wasser_zaehler.js): /zaehler <Haupt> <Kalt> <Warm>, Erinnerung
  1./15., InfluxDB. Familie 1.OG hat echte Kalt+Warm-Unterzähler → WW messbar
  (~605 kWh Halbjahr 2026). Baseline 31.01.2026 geseedet → 2026 rückwirkend drin.

## 26.07.2026 — Hydraulischer Abgleich FBH OG durchgeführt
- Heizlast ganzes Haus (DIN EN 12831 vereinf.): EG 4713 W + OG inkl. Speicher
  12706 W = ~17,4 kW bei −12,5 °C. PDF context/docs/heizlast_haus_din12831_26072026.pdf.
- Soll-Durchflüsse je FBH-Kreis berechnet (ΔT 7 K, Mehrfachkreise nach Länge):
  3 Verteiler (V1 ~12,6 + V2 ~6,1 + Speicher ~7,3 l/min = ~26 l/min gesamt).
- Pumpe Grundfos ALPHA2 L 25-60 (3 Stufen). Auf Stufe III balanciert (konvergierte
  schnell), dann Stufen getestet: ENDSTAND Stufe II — hält alle Kreise, Stufe I zu
  schwach. Eingangs-Heizkörper bleibt voll offen (Radiator am FBH-Verteiler).
- Nachlauf: über Heizsaison via Zigbee-Raumtemp feinjustieren.

## 18.07.2026 — Norm-Heizlast EG (Eltern) dokumentiert
- Stefan lieferte Heizlast-Berechnung EG (DIN EN 12831 vereinf., Oventrop 5.1.4):
  **Summe 4713 W** bei −12,5 °C Normaußentemp, 103,18 m² (46 W/m²).
- Verlustkoeffizient EG ≈ 145 W/K → unabhängige Gegenprobe zur gemessenen
  Energie-Signatur-Steigung (kommt in der Heizsaison Herbst 2026).
- Raumtabelle + Nutzen in haussteuerung_todo.md, Quell-PDF unter context/docs/.
- Offen: gleiche Berechnung für 1.OG (Familie) → Gesamt-Norm-Heizlast Haus.

## 18.07.2026 — /wwnacht mit Wochen-/Monatsverlauf
- **/wwnacht erweitert**: zeigt zusätzlich zur aktuellen Nacht einen Verlauf aus
  InfluxDB (rate_nacht + verlust_kwh) — Ø °C/h über 7 und 30 Tage, Hochrechnung
  kWh/Woche, kWh/Monat, kWh/Jahr. Datenbasis war schon da (jede Nacht geloggt),
  jetzt auch ohne Grafana per Telegram abrufbar.

## 15.07.2026 — Wasserzähler auf 5 Werte (Waschmaschine + Pool/Werkstatt)
- **Zwei neue Unterzähler eingebaut** (OBI, zusammen 40 € + 6 € Muffen):
  - Waschmaschine — Werksstand 0,1775 m³
  - Pool/Werkstatt — Werksstand 0,292 m³
- **wasser_zaehler.js auf 5 Werte erweitert**: /zaehler <Haupt> <Kalt> <Warm> <WM> <Pool>
  (3 Werte gehen weiter, WM/Pool bleiben dann stehen). Neue Aufteilung:
  - Familie 1.OG = Kalt + Warm + Waschmaschine
  - Pool/Werkstatt = eigener Topf (Poolbefüllung, Gartenschlauch, Werkstatt)
  - EG (Eltern) = Haupt − Familie − Pool
- **Getrennte Baseline** für WM/Pool: Werksstand + eigener Zeitstempel (ts_wmpool),
  einmalig per wmpool_seed_done geseedet. Raten (L/Tag) werden je Zähler über das
  eigene Fenster gerechnet → nur die erste Ablesung leicht verzerrt (von Stefan
  akzeptiert), ab der 2. Ablesung alle Fenster gleich = sauber.
- Neue States wasser.wm / wasser.pool / wm_lpt / pool_lpt in InfluxDB.
- /status-Cockpit zeigt jetzt einen Wasser-Block (Familie/WW/WM/Pool/EG L/Tag).
- /hilfe + 2-Wochen-Erinnerung auf 5 Werte aktualisiert.
- **/verbrauch** neu: kumulierter Verbrauch seit 31.01.2026 (WM/Pool seit Einbau)
  = aktueller Stand − Baseline, unabhängig von Zwischenablesungen. Zeigt Familie/
  WW-kWh/Pool/EG/Haus je m³ + Ø L/Tag. (/zaehler zeigt nur Delta seit letzter Ablesung.)

---

## Offen / Nächste Sessions
Siehe haussteuerung_todo.md für aktuelle offene Punkte.

## 11.11.2026 — Solarmanager lokale API mit API-Key
- solarmanager.js: Key wird als Header `X-API-Key` gesendet, gelesen aus State
  `javascript.0.config.solarmanager.api_key` (nicht im Code/Repo!)
- Fehlermeldungen: Key fehlt / HTTP 401/403 abgelehnt / sonstiger HTTP-Status / Timeout 10 s
- BUGFIX solar.pv.today: war `pWh` = Energie des letzten API-Intervalls (Wh), kein Tageswert
  → jetzt aus pW integriert (kWh), Reset um Mitternacht
- Neu: solar.debug.raw (Rohwerte /v2/point ohne devices) zum Abgleich mit der App
- IP-Wechsel erkannt: 192.168.178.36 gehört jetzt einem Tasmota-Gerät → solar.*-Werte waren
  schon länger eingefroren. IP jetzt per State `javascript.0.config.solarmanager.ip` einstellbar.
- Laut offizieller Doku (lokale API): muss in Web Platform aktiviert sein (Einstellungen → lokale API),
  http/https wählbar, Header `X-API-Key`; *Wh-Werte nur über aktuelles Intervall (~10 s).
  → https per State `javascript.0.config.solarmanager.https` (selbstsigniert, wie curl -k)
  → Batterie-SOC aus den Batterie-Geräten (batterie1/2, Mittelwert), da `soc` laut Doku nur dort
- Neue Solarmanager-IP: 192.168.178.44 (Default im Script, überschreibbar per State)
- 11:42 erste echte Daten von .44 (lokale API http, OHNE Key; mit Key kam HTTP 403), fw 4.0.22, iv=10 s
  - Vorher: .36 (Tasmota) antwortete "File Not Found" → Parse-Fehler, Werte eingefroren
  - netz.watt jetzt GEMESSEN aus (iWh − eWh) × 3600 / iv statt Bilanzrechnung
  - batterie.soc jetzt Gesamt-SOC vom Solarmanager (38 % bei Einzel-SOC 52 % / 29 %)

## 18.11.2026 — Heizlast neu gerechnet, negativer Lüftungswärmeverlust geklärt
- Stefan hat Heizlast neu gerechnet (Oventrop 5.1.5): Speicher + Innenwand → 3568 W,
  Summe Haus 17.418 W. PDF: context/docs/heizlast_haus_din12831_18112026.pdf
- Auffällig: ΦV negativ bei Flur Treppenhaus, Wohnzimmer OG, Kind 3 Eva, Speicher
  (auch schon im PDF vom 26.07.). Deutung: Tool rechnet ΦT mit festen Standard-U-Werten
  (Dämmung nicht eingebbar) und korrigiert die Heizlast über einen negativen ΦV.
- Speicher (bestgedämmt, 53,3 W/m²) per Gegenrechnung plausibel (~2,5–3,5 kW).
- Entscheidung: ΦHL-Werte aus dem PDF gelten, Abgleich FBH OG bleibt. Gegencheck
  Treppenhaus/Eva/Wohnzimmer OG in der Heizsaison über Zigbee-Raumtemperaturen.
  Details: haussteuerung_todo.md → „Norm-Heizlast OG + Speicher“, Update 18.11.2026.

## 28.11.2026 — Zigbee-Bestand geprüft, Namen bereinigt, TRVs komplett
- Alle Zigbee-Geräte gegen InfluxDB geprüft.
- Geräte im Zigbee-Adapter in Klartext umbenannt (TRV <Raum>, Außen Nord/Süd,
  FBH Bad/Wohnzimmer 1. OG). TH01 a4c1388f0b92eb71 bleibt „Bad" (testweise vom
  Schlafzimmer ins Bad versetzt → klima_logik.js/telegram.js lesen damit Bad-Temp).
- TRV 0x983268fffe994d47 war seit 26.09. ohne Verbindung → über Zigbee-Steckdose
  (Router) neu angelernt. Neuer TRV 0x449fdafffe7c4aad angelernt.
- trv_heizkoerper.js + influxdb_setup.js: Bad EG, Wohnzimmer EG 1/2, Bad 1. OG
  ergänzt (Ist/Soll/Batterie/heizt) → 8 TRVs.
- Offen: 3 Sensoren ohne Namen (TH02Z a4c13829dfc9b6a6, ZTH05_1 a4c138a8b3f53353,
  ZTH05_1 a4c1388161f407cf) — Stefan ordnet beim Batteriecheck zu.


## 05.12.2026 — Wasserkosten, Morgenbriefing
- Wasser-/Abwassergebühren Raubling (Bescheid 2024 + Beschluss ab 2027) in notes.md.
- wasser_zaehler.js: Kosten in € je Partei — OG = Familie + Pool/Werkstatt, EG = Rest;
  Grundgebühr separat. Ablese-Zeiträume über den Jahreswechsel werden anteilig nach Tagen
  auf die Tarife verteilt, Summen je Jahr in wasser.kosten_json → /verbrauch zeigt je Jahr.
- wetterstation.js: zusätzlich Vorhersage HEUTE (wetter.forecast.heute.*, wetter.pv.prognose_heute).
- NEU morgenbriefing.js: täglich 06:30 Telegram (Wetter/PV heute, Puffer/WW, Pellets-Empfehlung,
  WW-Nachtverlust, alle Zigbee-Raumtemperaturen, schwache Batterien, veraltete Daten,
  Wasser-Ablese-Erinnerung); manuell /briefing. Fest programmiert, keine KI.
- deploy_listener: morgenbriefing.js in SCRIPTS_MAP → muss EINMALIG in ioBroker Admin
  nachgetragen werden (deploy_listener deployt sich nicht selbst).
- Erkenntnis: /deploy macht den git pull selbst — manueller Pull auf hauspi entfällt.

## 09.12.2026 — FBH OG: Grafana + Zustand als Zahl
- Grafana: dashboard_fbh_og.json (Detail) + dashboard_fbh_og_handy.json (Kacheln) —
  Raumtemp Bad/Wohnzimmer OG (FBH-Thermostate), Abfall in der Absenkung je Tag, Gang/TRV nur Info.
- Erkenntnis: FBH „Absenken“ = Pumpe aus → Vorlauffühler kein Indikator. Daher:
- eta.js: eta.fbh.zustand_num + eta.hk.zustand_num (0 Aus / 1 Heizen / 2 Absenken / 3 sonst),
  unbekannte Zustandstexte werden einmalig geloggt. influxdb_setup.js loggt beide.
- Grafana: Zustands-Balken „FBH-Pumpe: Heizen / Absenken“ in beiden Dashboards.

## 09.12.2026 — FBH-Nachlauf (Phase 1: Messung)
- Neues Script `fbh_nachlauf.js`: je Raum (Bad OG mit TH01, Wohnzimmer OG mit Thermostat-Fühler)
  wird beim Wechsel running_state heat→idle die Raumtemp gemerkt und bis zu 3 h das Maximum
  verfolgt → Nachlauf in K. Ausreißer (zu kurz, Sonne, Lüften) verworfen. Mittel der letzten 7,
  Abzug-Vorschlag auf 0,5 K gerundet (max. 1 K). Noch KEIN Eingriff am Thermostat.
- States `javascript.0.fbh.<raum>.{heizt,nachlauf_letzter,nachlauf_mittel,abzug_vorschlag,ereignisse_json}`.
- influxdb_setup.js: heizt, Nachlauf und current_heating_setpoint beider BHT-002 ergänzt.
- deploy_listener.js: SCRIPTS_MAP + fbh_nachlauf.js (manuell im Admin nachtragen!).

## 10.12.2026 — Browser-Session: FBH-Thermostate auslesen
- ioBroker per Admin-Socket ausgelesen (IDs ohne „0x“). device_query an beiden BHT-002 →
  deadzone/calibration/Limits bleiben null (Gerät meldet sie nicht). Bad-Sensor null, Wohnzimmer IN.
- Soll am BHT-002 nur ganzzahlig (DP16) → Bad 22,5 °C nicht möglich, nur 22 oder 23.
- Gang-ZHT-002 + link_quality aller Zigbee-Geräte in notes.md festgehalten.
- GESETZT (OK Stefan, 15:20): Bad-BHT-002 sensor IN, deadzone 1, Kalibrierung 0, Soll 23 °C;
  Wohnzimmer-BHT-002 deadzone 1, Kalibrierung 0. Limits unverändert. Alle Befehle ack=true.
- Grafana Git Sync eingerichtet (v13, ohne Feature-Flag): Repo-Ordner grafana/ → Grafana-Ordner
  „Haussteuerung“, read only, 60 s. Alte FBH-Dashboards (UI-Import) gelöscht, aus dem Repo neu angelegt.
  wetter_pv/niederschlag-JSON vom Sync abgelehnt (v2-spec ohne Metadaten) → in Konsistenzcheck neu exportieren.
- Grafana: „Wetter und PV“ + „Niederschlag Raubling“ per Git-Sync-Dateischnittstelle ins Repo
  (Format apiVersion/kind/metadata/spec, gleiche uid adbdgzc/adbnthf), UI-Originale gelöscht,
  Duplikat ads874c gelöscht. Alle 4 Dashboards jetzt im Git-Sync-Ordner, wieder read only.
- Grafana-Korrekturen (Repo): Zeitzone überall Europe/Berlin; Autarkie neu = 100·(1 − ΣNetzbezug/ΣVerbrauch)
  im gewählten Zeitraum (alter Flux-Syntaxfehler); Puffer 1 Temperatur = eta.puffer.fuehler1–5
  (alter Datenpunkt existierte nicht); FBH-Detail ohne leere Linie „FBH Rücklauf“;
  FBH-Handy Vorlauf-Kachel neutral statt rot.
- Scripts Rücklauf/Kessel (Punkt 4): eta.js ohne hk/fbh/pellets/holz_ruecklauf, neu eta.kessel.{temperatur,
  soll,ruecklauf,wmz_vorlauf,wmz_ruecklauf,abgas} + berechnet eta.kessel.spreizung / spreizung_zu_hoch
  (Holzbetrieb + > 10 K in 2 Zyklen). Telegram-Hinweis vorbereitet, aber AUS (SPREIZUNG_HINWEIS_AKTIV=false),
  neue Holz-Zustandstexte werden geloggt. influxdb_setup.js loggt Kessel-Werte statt HK/FBH-Rücklauf.
  telegram.js /status: HK/FBH nur Vorlauf, Kessel-Zeile mit RL, Δ und Abgas.
  Alte States eta.hk/fbh/pellets/holz.ruecklauf bleiben als Leichen in ioBroker (manuell löschbar).
- /deploy 16:04 (Stefan): „Deploy: 20 OK, 0 Fehler“. Live im ioBroker-Log geprüft: InfluxDB loggt
  eta.kessel.temperatur/ruecklauf/spreizung/abgas; erste Werte 16:05: Kessel 48, Soll 80, RL 44,
  WMZ 48,0/43,5, Abgas 42 °C, Spreizung 4 K (zu_hoch false). Holz-Zustand „Bereit“ = kein Holzbetrieb.
  Einzige Warnungen: klima_logik/klima_treppe (bekannt, Klima-Geräte fehlen).
- Korrektur Stefan: Holz-Zustand „Bereit“ = Holz eingelegt, wartet auf niedrigere Pufferladung (brennt nicht).
  eta.js: Kommentar + Logtext („Holz brennt / brennt nicht“) angepasst, Logik unverändert.
- FEHLER + KORREKTUR: Kalibrierung 0 an beiden BHT-002 war falsch (vorher vermutlich −3, Gerät meldete null)
  → Anzeige +3 K, Thermostate idle. 16:15 korrigiert: Bad −2 (= TH01), Wohnzimmer −3. Beide zeigen 22,5 °C.
- Aufräumen (Stefan „räum auf“, 16:35): 24 verwaiste javascript.0-States gelöscht (alte Script-Versionen +
  eta.hk/fbh/pellets/holz.ruecklauf + puffer2.heizstab_schutz.*), Script-Objekt puffer2_heizstab_schutz gelöscht,
  discovery.0 deaktiviert (lief dauernd, 241 MB, WLED/KNX-Fehler). InfluxDB-Historie bleibt erhalten.
- morgenbriefing.js: Soll der OG-Thermostate über current_heating_setpoint (vorher Warnungen „not found“) → /deploy.
- Branch `main` angelegt (= Stand claude/haussteuerung-setup-jm9NM). Plan + offene Schritte (GitHub-Default,
  Grafana Git Sync, hauspi checkout) in notes.md „Git-Branches“. browser_session.md Start-Prompt auf main.
- Zigbee: Netzwerkkarte ausgewertet (notes.md). ZTH05_1 a4c138a8b3f53353 per Wächter als Treppenhaus Speicher
  identifiziert + umbenannt. Benennungsregel für neue Geräte festgelegt.
- TH01-Vergleich Wohnzimmer (16:45–19:15): BHT-002 mit Kalibrierung −3 weicht im Mittel −0,03 K ab → passt.
- Zigbee: neuer Fühler „Waschküche EG Raumfühler“ a4c138064879806e (Tuya TS0201) angelernt + benannt (war nie in
  ioBroker). influxdb_setup.js: Logging ergänzt → /deploy. Außen Süd seit 21.08. ohne Messwerte entdeckt (To-do).

## 11.12.2026 — Grafana: Fühler-Abgleich
- Neues Dashboard `grafana/dashboard_fuehler_abgleich.json` (uid fuehler-abgleich, per Git Sync):
  je Thermostat (Gang 1. OG, Gang Treppenhaus, Wohnzimmer OG, Bad OG) mittlere Abweichung zum TH01
  im gewählten Zeitraum (15-min-Raster, fill previous) + Verlauf. Für Kalibrierung ohne Flux-Eingabe am Handy.

## 11.12.2026 — Gang-Thermostate
- Ursache „Kalibrierung kommt nicht an“: Werte waren im Admin mit ack=true gesetzt → nie gesendet.
- Per Script (ack=false) gesetzt: Gang 1. OG + Gang Treppenhaus calibration −5, Soll 22. Anzeige jetzt 22,5 / 22 °C.
- /deploy 12:21: Waschküche-Fühler wird jetzt in InfluxDB geloggt, Morgenbriefing-Fix aktiv.
- Shelly-Log-Spam (Plus 1PM .23, „General Status Notifications disabled“) entdeckt → To-do.
- Shelly Plus 1PM .23: Generic status update aktiviert (Stefan) → Log-Spam beendet (3215 Warnungen 11.12. 00:00–13:38).

## 11.12.2026 — Zigbee-Netz + Grafana Wiederanstieg
- Zigbee: „Steckdose OG“ (a4c13811a4a7ffff) in den Speicher umgezogen (Stefan) → umbenannt in „Speicher Steckdose“.
  getMap 14:27: Koordinator ↔ Speicher Steckdose 95/105 (10.12.: 53), Koordinator ↔ Gang 1. OG 47/42 (10.12.: 1).
  Weiter schwach: TRV WC EG → FBH Wohnzimmer OG 29, Waschküche → Gang 1. OG 15. Batteriegeräte suchen erst nach
  Batterie raus/rein einen neuen Router.
- Grafana FBH OG – Handy: neue Kacheln „Wiederanstieg Bad / Wohnz.“ (aktuell − Tiefstwert 07–14 Uhr heute).
  Grund: „Abfall heute“ zeigt nur das Minimum und bleibt stehen, ein Wiederanstieg war nicht sichtbar.
- Grafana FBH OG, Tabelle „Absenkung tagsüber“: Spalten „Max. nach Tief °C“ und „Wieder auf Start um“.
  Flux: import "join" verdeckt die alte join()-Funktion → join.inner/join.left verwenden. Abfrage vorab getestet.

## 11.12.2026 — Tagesübersicht + Review-Fixes FBH-Dashboards
- Neues Dashboard `grafana/dashboard_tagesuebersicht.json` (uid tagesuebersicht, Git Sync): Wetter (Außen,
  Vorhersage heute/morgen), Strom (PV jetzt/heute, Batterie, Verbrauch, PV-Prognose-Text), Wärme (Puffer 1/2,
  Puffer oben, WW, FBH-Pumpe, Vorlauf, Kessel, Pellets), Räume (Mittel OG aus BHT Bad+Wohnz., Mittel EG aus
  7 TRVs), Verlauf Puffer/Batterie/PV. Kacheln immer aktueller Wert (fester Bereich), Zeitraum nur fürs Diagramm.
- influxdb_setup.js: Vorhersage-States (wetter.forecast.heute/morgen.*, wetter.pv.prognose_*) werden geloggt
  → nach /deploy + Neustart influx-Script; Werte erscheinen ab dem nächsten Forecast-Lauf (06:00).
- Code-Review-Fixes (Thermostate melden nur bei Änderung): FBH-Tabelle und Handy-Kacheln Abfall/Wiederanstieg
  rechnen jetzt auf 5-min-Raster mit letztem bekannten Wert (3 Tage Vorlauf) → keine fehlenden Tage, kein
  „No data“, vor 07 Uhr 0 K, Kacheln unabhängig vom gewählten Zeitraum; „Max. nach Tief“ nie < Tief und ohne
  Meldung nach Tief = Tief (statt fälschlich Start). notes.md: Tabelle/Leerzeile, Uhrzeit Waschküche vereinheitlicht.
- 12.12.: Erster Wurf der Handy-Kacheln zeigte „No data“ (neuer Abfrage-Aufbau). Zurück auf den bewährten
  Aufbau (map `r with`, group Raum/Tag, union+pivot) + Raster mit letztem Wert, `date.sub` statt negativer
  Dauer → läuft wieder (Stefan 12.12.). LEHRE: Flux-Änderungen ohne Testmöglichkeit nah am bewährten Muster halten.
- 12.12.: Tagesübersicht: Text-Kacheln nur Text, Puffer-oben-Farben. wetterstation.js: heute Max/Min/Text aus
  Tageswerten (calendarDay*/narrative), Log „Forecast heute: daypart[0] ok/FEHLT“ (heute-Vorhersage fehlte 06:00).
- 12.12. ~09:45: Nach /deploy alle Kacheln der Tagesübersicht mit Daten (Stefan). Ursache „heute“ fehlte:
  Logging war erst nach dem 06:00-Lauf aktiv (Morgenbriefing hatte die Werte). Treppenhaus-Soll im Briefing
  06:30 = 23 statt 22 → bei Gelegenheit am Display prüfen.

## 14.12.2026 — Dashboard „EG Räume“
- Neu: grafana/dashboard_eg_raeume.json (uid eg-raeume, Ordner Haussteuerung via Git Sync). Kein /deploy nötig,
  alle Daten (Ist, Soll, Batterie, trv.*.heizt) werden schon geloggt. Kacheln Ist/Soll je Raum, Heizquote %,
  Batterie, Ist-Verlauf + Außen, Ventil-Zeitleiste, Soll-Verlauf. Optimierungsideen → haussteuerung_todo.md.
- Generator: Python im Chat (nicht im Repo); Änderungen direkt im JSON.

## 14.12.2026 — Dashboard „Wasser“
- Neu: grafana/dashboard_wasser.json (uid wasser, Zeitraum 1 Jahr). Daten aus wasser_zaehler.js (/zaehler, schon in InfluxDB):
  L/Tag je Partei (Familie, davon WW, EG, Waschmaschine, Pool/Werkstatt), Ampel „letzte Ablesung vs. 12-Monats-Mittel“
  (±15 % grün, ±30 % orange, darüber rot), Balken je Ablesung, Zählerstände. Kein /deploy nötig.
- Eintragen bleibt per Telegram. Idee: geführte Eingabe (Bot fragt Zähler einzeln ab) statt 5 Zahlen in einer Zeile.

## 14.12.2026 — Dashboard „Shelly“, Timeout-Fix Flux-Filter
- Fix: Wasser-Dashboard zeigte „No data“ → Flux-Timeout. Ursache: `contains(value: r._measurement, set: [...])`
  wird von InfluxDB nicht auf den Speicher angewendet → bei 1 Jahr Zeitraum Scan über alle Messgrößen.
  Ersetzt durch Regex `r._measurement =~ /^(...)$/` (Wasser 4×, EG Räume 5×, Tagesübersicht 2×, FBH OG 1×), jetzt 20–700 ms.
  Regel für neue Dashboards: Messgrößen-Listen immer als Regex filtern, nie mit contains().
- ioBroker: influxdb.0-Logging für Shellys aktiviert (changesOnly; Leistung ≥1 W / Relog 5 min,
  Energie ≥10 Wh / Relog 15 min, Schaltzustände Relog 1 h):
  - PM Mini G3 …8fe4 (.111) = Balkonkraft (PV-Erzeugung), …782c (.83) = Klima Schlafzimmer, …1e78 (.82) = Klima Gang
  - Plus 1PM …87ac (.23) = Heizungsrelais Speicher (Leistung, Energie, Schaltzustand)
  - Pro 3 …40ec (.180) = Heizstab großer Puffer, Relais 0/1/2 (keine Leistungsmessung)
- Neu: grafana/dashboard_shelly.json (uid shelly): Leistung jetzt, Schaltzustände, Leistungsverlauf (Betrag –
  Klima-Shellys messen mit umgekehrtem Vorzeichen), Zeitleiste Heizstab/Heizungsrelais, kWh pro Tag (ab 14.12.).

## 15.12.2026 — ETA FBH Heizgrenze Absenken 2 → 15 °C (Test)
- Stefan 15.12. 15:22: FBH läuft im Absenkbetrieb jetzt weiter (Vorlauf −3 K) statt Pumpe aus. Details/Prüfpunkte in notes.md.

## 18.12.2026 — Neue Raumfühler + Fühler-Abgleich umgebaut
- 3 neue TH01 geloggt (influxdb_setup.js, /deploy 18.12.): Küche OG a4c1386cdb86eaea, Wohnzimmer OG a4c1381fe76e8e1c,
  Gang 1. OG a4c1380afc48f3ee. Tuya-WLAN-Thermostat Küche OG eingebunden (noch offline: Version fehlt).
- Grafana „Fühler-Abgleich“: jede Kachel vergleicht jetzt Thermostat gegen FESTEN Raumfühler je Raum
  (Gang 1. OG, Gang Treppenhaus vs. Waschküche-Fühler, Wohnzimmer OG, Bad OG vs. TH01 Bad). Verlauf als Regex-Filter.
  Küche OG folgt, sobald Tuya online + geloggt.
