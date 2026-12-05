// ============================================
// Wasserzähler — manuelle Ablesung per Telegram
//
// Befehl:  /zaehler <Haupt> <Kalt> <Warm> <WM> <Pool>   (m³, alle am selben Tag)
//   Beispiel: /zaehler 241.151 784.743 455.608 0.180 0.310
//   (Komma oder Punkt egal. 3 Werte gehen weiter — WM/Pool bleiben dann stehen.)
// Erinnerung am 1. und 15. jeden Monats um 09:00 (≈ alle 2 Wochen).
//
// Aufteilung:
//   Familie 1.OG (Verena, Stefan, Kinder = 5 Pers.): Kalt + Warm + Waschmaschine
//   Pool/Werkstatt: eigener Topf (Poolbefüllung, Gartenschlauch, Werkstatt)
//   EG (Eltern): Haupt − Familie − Pool   (Rest, kein Pro-Kopf)
//
// Kosten (€): OG = Familie + Pool/Werkstatt (Werkstatt gehört zur Familie),
//   EG = Rest. Alle Gebühren hängen am m³ Frischwasser (Bescheid 2024):
//   Wasser (+7 % MwSt) + Kanal Schmutzwasser + Kanal Regenwasser.
//   Grundgebühr (Haus) wird separat ausgewiesen, nicht aufgeteilt.
//   Tarifwechsel (z. B. 01.01.2027): Ablese-Zeitraum wird anteilig nach Tagen
//   auf die Jahre verteilt. Kosten werden je Jahr in wasser.kosten_json summiert
//   → /verbrauch zeigt die Kosten getrennt nach Jahr.
//
// Läuft eigenständig (eigenes Telegram-Abo, wie deploy_listener).
// Stand: 05.12.2026
// ============================================

var FAMILIE_PERSONEN  = 5;
var DELTA_T_K         = 38;      // Annahme für WW-Energie: WW ~50°C − Kalt ~12°C
var WAERMEKAP_WH_L_K  = 1.163;   // Wh pro Liter und Kelvin

// Baseline 31.01.2026 aus den historischen Ablesungen (Haupt = früherer
// "Kaltwasser"-Hauptzähler). Wird einmalig geseedet, damit die erste /zaehler-
// Ablesung (07.07.) direkt das ganze Halbjahr 2026 verrechnet.
var SEED_TS    = 1769817600000;  // 31.01.2026 00:00 UTC
var SEED_HAUPT = 156.602;
var SEED_KALT  = 756.693;
var SEED_WARM  = 441.918;

// Waschmaschine + Pool/Werkstatt: zwei neue Unterzähler, eingebaut 15.07.2026.
// Werksstände beim Einbau — Baseline wird einmalig mit "jetzt" geseedet, damit
// die WM/Pool-Rate über ihr eigenes (kürzeres) Fenster gerechnet wird.
var SEED_WM_START   = 0.1775;
var SEED_POOL_START = 0.292;
var WMPOOL_INSTALL_TS = 1784073600000;  // 15.07.2026 00:00 UTC (für kumulierten Verbrauch)

// Gebühren Gemeinde Raubling (Details: context/notes.md)
// ab: erstes Jahr der Gültigkeit. 2027 laut Gemeinderatsbeschluss (Zeitung 12/2026).
var TARIFE = [
    { ab: 2024, wasser: 1.37, schmutz: 2.66, regen: 0.25, grund: 40 },
    { ab: 2027, wasser: 1.70, schmutz: 3.19, regen: 0.54, grund: 44 }
];
var MWST_WASSER = 0.07;   // nur auf Wasser + Grundgebühr, nicht auf Kanal

function tarif(jahr) {
    var t = TARIFE[0];
    for (var i = 0; i < TARIFE.length; i++) if (jahr >= TARIFE[i].ab) t = TARIFE[i];
    return t;
}
// Brutto-€ je m³ Frischwasser (Wasser inkl. MwSt + Schmutz- + Regenwasserkanal)
function preisM3(t)    { return t.wasser * (1 + MWST_WASSER) + t.schmutz + t.regen; }
function grundTag(t)   { return t.grund * (1 + MWST_WASSER) / 365; }
function eur(x)        { return (Math.round(x * 100) / 100).toFixed(2).replace('.', ',') + ' €'; }

// Zeitraum [tsA, tsB] anteilig auf Kalenderjahre verteilen → [{jahr, anteil, tage}]
function jahresAnteile(tsA, tsB) {
    var res = [], gesamt = Math.max(1, tsB - tsA), a = tsA;
    while (a < tsB) {
        var j = new Date(a).getFullYear();
        var jahresende = new Date(j + 1, 0, 1).getTime();
        var b = Math.min(tsB, jahresende);
        res.push({ jahr: j, anteil: (b - a) / gesamt, tage: (b - a) / 86400000 });
        a = b;
    }
    return res;
}

// Kosten eines Zeitraums, je Jahr mit dem dort gültigen Tarif
function kostenZeitraum(ogM3, egM3, tsA, tsB) {
    return jahresAnteile(tsA, tsB).map(function(x) {
        var t = tarif(x.jahr), p = preisM3(t);
        return { jahr: x.jahr, og: ogM3 * x.anteil * p, eg: egM3 * x.anteil * p,
                 ogM3: ogM3 * x.anteil, egM3: egM3 * x.anteil,
                 grund: grundTag(t) * x.tage, preis: p };
    });
}

// Kosten je Jahr aufsummieren (persistenter JSON-State)
function kostenLesen() {
    try { return JSON.parse(safe('javascript.0.wasser.kosten_json', '{}') || '{}'); } catch(e) { return {}; }
}
function kostenAddieren(teile) {
    var k = kostenLesen();
    teile.forEach(function(x) {
        var j = String(x.jahr);
        if (!k[j]) k[j] = { og: 0, eg: 0, ogM3: 0, egM3: 0, grund: 0 };
        k[j].og += x.og; k[j].eg += x.eg; k[j].ogM3 += x.ogM3; k[j].egM3 += x.egM3; k[j].grund += x.grund;
    });
    setState('javascript.0.wasser.kosten_json', { val: JSON.stringify(k), ack: true });
}

// Kostenblock für Telegram (ein Ablese-Zeitraum)
function kostenText(teile) {
    var txt = '💶 Kosten\n';
    var og = 0, eg = 0, grund = 0;
    teile.forEach(function(x) { og += x.og; eg += x.eg; grund += x.grund; });
    if (teile.length > 1) {
        txt += '  (Tarifwechsel im Zeitraum — anteilig nach Tagen)\n';
        teile.forEach(function(x) {
            txt += '  ' + x.jahr + ' (' + eur(x.preis) + '/m³): OG ' + eur(x.og) + ' · EG ' + eur(x.eg) + '\n';
        });
    } else if (teile.length === 1) {
        txt += '  Tarif ' + teile[0].jahr + ': ' + eur(teile[0].preis) + '/m³\n';
    }
    txt += '  OG Familie: ' + eur(og) + '\n' +
           '  EG Eltern:  ' + eur(eg) + '\n' +
           '  Grundgebühr Haus: ' + eur(grund) + '\n';
    var tNeu = TARIFE[TARIFE.length - 1];
    var letztesJahr = teile.length ? teile[teile.length - 1].jahr : new Date().getFullYear();
    if (letztesJahr < tNeu.ab) {
        var pN = preisM3(tNeu), ogM3 = 0, egM3 = 0;
        teile.forEach(function(x) { ogM3 += x.ogM3; egM3 += x.egM3; });
        txt += '  zum Vergleich ab ' + tNeu.ab + ' (' + eur(pN) + '/m³): OG ' + eur(ogM3 * pN) + ' · EG ' + eur(egM3 * pN) + '\n';
    }
    return txt;
}

createState('wasser.haupt',        0,  { name: 'Wasser Hauptzähler',        type: 'number', unit: 'm³', role: 'value', read: true, write: false });
createState('wasser.kalt_familie', 0,  { name: 'Wasser Kalt Familie 1.OG',  type: 'number', unit: 'm³', role: 'value', read: true, write: false });
createState('wasser.warm_familie', 0,  { name: 'Wasser Warm Familie 1.OG',  type: 'number', unit: 'm³', role: 'value', read: true, write: false });
createState('wasser.wm',           0,  { name: 'Wasser Waschmaschine',      type: 'number', unit: 'm³', role: 'value', read: true, write: false });
createState('wasser.pool',         0,  { name: 'Wasser Pool/Werkstatt',     type: 'number', unit: 'm³', role: 'value', read: true, write: false });
createState('wasser.ts',           0,  { name: 'Wasser letzte Ablesung ms', type: 'number', role: 'value', read: true, write: false });
createState('wasser.ts_wmpool',    0,  { name: 'WM/Pool letzte Ablesung ms', type: 'number', role: 'value', read: true, write: false });
createState('wasser.datum',        '', { name: 'Wasser letzte Ablesung',    type: 'string', role: 'text', read: true, write: false });
createState('wasser.familie_lpt',  0,  { name: 'Familie L/Tag',             type: 'number', unit: 'L/Tag',   role: 'value', read: true, write: false });
createState('wasser.warm_lpt',     0,  { name: 'Warmwasser L/Tag',          type: 'number', unit: 'L/Tag',   role: 'value', read: true, write: false });
createState('wasser.wm_lpt',       0,  { name: 'Waschmaschine L/Tag',       type: 'number', unit: 'L/Tag',   role: 'value', read: true, write: false });
createState('wasser.pool_lpt',     0,  { name: 'Pool/Werkstatt L/Tag',      type: 'number', unit: 'L/Tag',   role: 'value', read: true, write: false });
createState('wasser.eg_lpt',       0,  { name: 'EG L/Tag',                  type: 'number', unit: 'L/Tag',   role: 'value', read: true, write: false });
createState('wasser.ww_kwh_tag',   0,  { name: 'WW-Energie Familie kWh/Tag',type: 'number', unit: 'kWh/Tag', role: 'value', read: true, write: false });
createState('wasser.seed_done',    false, { name: 'Wasser Baseline geseedet',   type: 'boolean', role: 'indicator', read: true, write: true });
createState('wasser.kosten_json',   '{}', { name: 'Wasserkosten je Jahr (JSON)', type: 'string', role: 'json', read: true, write: false });
createState('wasser.kosten_seed_done', false, { name: 'Wasserkosten Baseline geseedet', type: 'boolean', role: 'indicator', read: true, write: true });
createState('wasser.wmpool_seed_done', false, { name: 'WM/Pool Baseline geseedet', type: 'boolean', role: 'indicator', read: true, write: true });

function safe(id, fb) {
    try { var s = getState(id); if (s && s.val !== null && s.val !== undefined) return s.val; } catch(e) {}
    return fb;
}

// Baselines GENAU EINMAL setzen (per *_seed_done-Flags, nicht per ts).
// setTimeout, damit createState oben sicher durch ist.
setTimeout(function() {
    if (safe('javascript.0.wasser.seed_done', false) !== true) {
        setState('javascript.0.wasser.haupt',        { val: SEED_HAUPT,   ack: true });
        setState('javascript.0.wasser.kalt_familie', { val: SEED_KALT,    ack: true });
        setState('javascript.0.wasser.warm_familie', { val: SEED_WARM,    ack: true });
        setState('javascript.0.wasser.ts',           { val: SEED_TS,      ack: true });
        setState('javascript.0.wasser.datum',        { val: '31.1.2026',  ack: true });
        setState('javascript.0.wasser.seed_done',    { val: true,         ack: true });
        log('Wasserzähler: Baseline 31.01.2026 einmalig geseedet (Haupt ' + SEED_HAUPT + ' / Kalt ' + SEED_KALT + ' / Warm ' + SEED_WARM + ')');
    }
    // WM/Pool separat: Baseline = Werksstand beim Einbau, ts = jetzt.
    if (safe('javascript.0.wasser.wmpool_seed_done', false) !== true) {
        setState('javascript.0.wasser.wm',            { val: SEED_WM_START,   ack: true });
        setState('javascript.0.wasser.pool',          { val: SEED_POOL_START, ack: true });
        setState('javascript.0.wasser.ts_wmpool',     { val: Date.now(),      ack: true });
        setState('javascript.0.wasser.wmpool_seed_done', { val: true,         ack: true });
        log('Wasserzähler: WM/Pool-Baseline geseedet (WM ' + SEED_WM_START + ' / Pool ' + SEED_POOL_START + ')');
    }
    // Kosten-Summen einmalig aus dem bisherigen Verbrauch (31.01.2026 → letzte Ablesung) anlegen
    if (safe('javascript.0.wasser.kosten_seed_done', false) !== true) {
        var c = kumuliert(), tsLetzte = safe('javascript.0.wasser.ts', SEED_TS);
        if (tsLetzte > SEED_TS) kostenAddieren(kostenZeitraum(c.og, c.eg, SEED_TS, tsLetzte));
        setState('javascript.0.wasser.kosten_seed_done', { val: true, ack: true });
        log('Wasserzähler: Kosten-Baseline angelegt (OG ' + c.og + ' m³ / EG ' + c.eg + ' m³)');
    }
}, 3000);

// hauptNeu/kaltNeu/warmNeu immer; wmNeu/poolNeu optional (null = unverändert)
function ablesung(hauptNeu, kaltNeu, warmNeu, wmNeu, poolNeu) {
    var jetzt = Date.now();
    var datum = new Date().toLocaleDateString('de-DE');
    var tsAlt = safe('javascript.0.wasser.ts', 0);

    if (tsAlt > 0) {
        var tage     = Math.max(1, Math.round((jetzt - tsAlt) / 86400000));
        var hauptAlt = safe('javascript.0.wasser.haupt', 0);
        var kaltAlt  = safe('javascript.0.wasser.kalt_familie', 0);
        var warmAlt  = safe('javascript.0.wasser.warm_familie', 0);

        var dKalt  = Math.round((kaltNeu  - kaltAlt)  * 1000) / 1000;
        var dWarm  = Math.round((warmNeu  - warmAlt)  * 1000) / 1000;
        var dHaupt = Math.round((hauptNeu - hauptAlt) * 1000) / 1000;

        // Raten (L/Tag) sind das Primitiv — WM/Pool haben u.U. ein eigenes,
        // kürzeres Fenster (erst 15.07. eingebaut). Rate = Delta / eigene Tage.
        var kaltLpt = dKalt * 1000 / tage;
        var warmLpt = dWarm * 1000 / tage;

        // WM/Pool nur, wenn diesmal übergeben
        var wmAlt   = safe('javascript.0.wasser.wm', 0);
        var poolAlt = safe('javascript.0.wasser.pool', 0);
        var tsWm    = safe('javascript.0.wasser.ts_wmpool', 0);
        var tageWm  = tsWm > 0 ? Math.max(1, Math.round((jetzt - tsWm) / 86400000)) : tage;

        var dWM = 0, dPool = 0, wmLpt = 0, poolLpt = 0;
        if (wmNeu !== null && wmNeu !== undefined) {
            dWM     = Math.round((wmNeu   - wmAlt)   * 1000) / 1000;
            dPool   = Math.round((poolNeu - poolAlt) * 1000) / 1000;
            wmLpt   = dWM   * 1000 / tageWm;
            poolLpt = dPool * 1000 / tageWm;
        }

        var famLpt  = Math.round(kaltLpt + warmLpt + wmLpt);
        var poolLptR = Math.round(poolLpt);
        var egLpt   = Math.max(0, Math.round(dHaupt * 1000 / tage - famLpt - poolLptR));
        var proPers = Math.round(famLpt / FAMILIE_PERSONEN);
        var ogM3    = (famLpt + poolLptR) * tage / 1000;   // Werkstatt/Pool gehört zur Familie
        var egM3    = egLpt * tage / 1000;
        var teile   = kostenZeitraum(ogM3, egM3, tsAlt, jetzt);
        kostenAddieren(teile);
        var wwKwhTag = Math.round(dWarm * DELTA_T_K * WAERMEKAP_WH_L_K / tage * 10) / 10;  // m³ × 44,2 kWh/m³ / Tage

        setState('javascript.0.wasser.familie_lpt', { val: famLpt,        ack: true });
        setState('javascript.0.wasser.warm_lpt',    { val: Math.round(warmLpt), ack: true });
        setState('javascript.0.wasser.wm_lpt',      { val: Math.round(wmLpt),   ack: true });
        setState('javascript.0.wasser.pool_lpt',    { val: poolLptR,      ack: true });
        setState('javascript.0.wasser.eg_lpt',      { val: egLpt,         ack: true });
        setState('javascript.0.wasser.ww_kwh_tag',  { val: wwKwhTag,      ack: true });

        var msg =
            '💧 Zählerablesung ' + datum + '\n' +
            '   seit letzter Ablesung: ' + tage + ' Tage' +
            (wmNeu !== null && wmNeu !== undefined && tageWm !== tage ? ' (WM/Pool: ' + tageWm + ' T)' : '') + '\n\n' +
            '🏠 Familie 1. OG (' + FAMILIE_PERSONEN + ' Pers.)\n' +
            '  Kalt: ' + dKalt + ' m³ · Warm: ' + dWarm + ' m³' +
            (wmNeu !== null && wmNeu !== undefined ? ' · WM: ' + dWM + ' m³' : '') + '\n' +
            '  Gesamt: ' + famLpt + ' L/Tag (' + proPers + ' L/Person)\n' +
            '  🔥 Warmwasser: ' + Math.round(warmLpt) + ' L/Tag ≈ ' + wwKwhTag + ' kWh/Tag\n\n';

        if (wmNeu !== null && wmNeu !== undefined) {
            msg += '🏊 Pool/Werkstatt\n' +
                   '  ' + dPool + ' m³ → ' + poolLptR + ' L/Tag\n\n';
        }

        msg += '🏡 EG (Eltern)\n' +
               '  ' + egLpt + ' L/Tag  (Haupt − Familie − Pool)\n\n' +
               kostenText(teile) + '\n' +
               '📌 Stände gespeichert:\n' +
               '  Haupt ' + hauptNeu + ' · Kalt ' + kaltNeu + ' · Warm ' + warmNeu +
               (wmNeu !== null && wmNeu !== undefined ? '\n  WM ' + wmNeu + ' · Pool ' + poolNeu : '') + ' m³';

        sendTo('telegram.0', msg);
    } else {
        sendTo('telegram.0',
            '💧 Startwerte gespeichert (' + datum + ')\n' +
            '  Haupt ' + hauptNeu + ' · Kalt ' + kaltNeu + ' · Warm ' + warmNeu + ' m³\n\n' +
            'Ab der nächsten Ablesung rechne ich den Verbrauch aus.'
        );
    }

    setState('javascript.0.wasser.haupt',        { val: hauptNeu, ack: true });
    setState('javascript.0.wasser.kalt_familie', { val: kaltNeu,  ack: true });
    setState('javascript.0.wasser.warm_familie', { val: warmNeu,  ack: true });
    setState('javascript.0.wasser.ts',           { val: jetzt,    ack: true });
    setState('javascript.0.wasser.datum',        { val: datum,    ack: true });
    if (wmNeu !== null && wmNeu !== undefined) {
        setState('javascript.0.wasser.wm',        { val: wmNeu,   ack: true });
        setState('javascript.0.wasser.pool',      { val: poolNeu, ack: true });
        setState('javascript.0.wasser.ts_wmpool', { val: jetzt,   ack: true });
    }
}

// Kumulierte m³ seit Baseline: OG = Familie (Kalt+Warm+WM) + Pool/Werkstatt, EG = Rest
function kumuliert() {
    var r = function(x) { return Math.round(x * 1000) / 1000; };
    var haupt = safe('javascript.0.wasser.haupt', SEED_HAUPT)        - SEED_HAUPT;
    var fam   = (safe('javascript.0.wasser.kalt_familie', SEED_KALT) - SEED_KALT)
              + (safe('javascript.0.wasser.warm_familie', SEED_WARM) - SEED_WARM)
              + (safe('javascript.0.wasser.wm', SEED_WM_START)       - SEED_WM_START);
    var pool  = safe('javascript.0.wasser.pool', SEED_POOL_START)    - SEED_POOL_START;
    return { og: r(fam + pool), eg: r(haupt - fam - pool) };
}

// Kumulierter Verbrauch seit Jahres-Baseline (31.01.2026), WM/Pool seit Einbau.
// Rechnet aktueller Zählerstand − Startwert, unabhängig von zwischenzeitlichen
// Ablesungen (jede /zaehler-Ablesung speichert den absoluten Stand).
function verbrauch() {
    var jetzt = Date.now();
    var haupt = Math.round((safe('javascript.0.wasser.haupt', SEED_HAUPT)        - SEED_HAUPT)      * 1000) / 1000;
    var kalt  = Math.round((safe('javascript.0.wasser.kalt_familie', SEED_KALT)  - SEED_KALT)       * 1000) / 1000;
    var warm  = Math.round((safe('javascript.0.wasser.warm_familie', SEED_WARM)  - SEED_WARM)       * 1000) / 1000;
    var wm    = Math.round((safe('javascript.0.wasser.wm', SEED_WM_START)        - SEED_WM_START)   * 1000) / 1000;
    var pool  = Math.round((safe('javascript.0.wasser.pool', SEED_POOL_START)    - SEED_POOL_START) * 1000) / 1000;
    var fam   = Math.round((kalt + warm + wm) * 1000) / 1000;
    var eg    = Math.round((haupt - fam - pool) * 1000) / 1000;

    var tage   = Math.max(1, Math.round((jetzt - SEED_TS) / 86400000));
    var tageWm = Math.max(1, Math.round((jetzt - WMPOOL_INSTALL_TS) / 86400000));
    var famLpt = Math.round(fam  * 1000 / tage);
    var wwLpt  = Math.round(warm * 1000 / tage);
    var egLpt  = Math.round(eg   * 1000 / tage);
    var wmLpt  = Math.round(wm   * 1000 / tageWm);
    var poolLpt= Math.round(pool * 1000 / tageWm);
    var proPers= Math.round(famLpt / FAMILIE_PERSONEN);
    var wwKwh  = Math.round(warm * DELTA_T_K * WAERMEKAP_WH_L_K);   // m³ × 44,2 kWh/m³
    // Hochrechnung aufs Jahr mit dem neuesten Tarif (Pool über eigenes, kürzeres Fenster)
    var tNeu   = TARIFE[TARIFE.length - 1], pN = preisM3(tNeu);
    var ogJahr = (fam / tage + pool / tageWm) * 365;
    var egJahr = (eg / tage) * 365;

    sendTo('telegram.0',
        '📊 Verbrauch gesamt\n' +
        '   seit 31.01.2026 (' + tage + ' Tage)\n\n' +
        '🏠 Familie 1. OG (' + FAMILIE_PERSONEN + ' Pers.)\n' +
        '  Gesamt: ' + fam + ' m³ → ' + famLpt + ' L/Tag (' + proPers + ' L/Pers.)\n' +
        '  🚰 Kalt: ' + kalt + ' m³\n' +
        '  🔥 Warmwasser: ' + warm + ' m³ → ' + wwLpt + ' L/Tag ≈ ' + wwKwh + ' kWh\n' +
        '  🧺 Waschen: ' + wm + ' m³ → ' + wmLpt + ' L/Tag (seit Einbau ' + tageWm + ' T)\n\n' +
        '🏊 Pool/Werkstatt (seit Einbau, ' + tageWm + ' T)\n' +
        '  ' + pool + ' m³ → ' + poolLpt + ' L/Tag\n\n' +
        '🏡 EG (Eltern)\n' +
        '  ' + eg + ' m³ → ' + egLpt + ' L/Tag\n\n' +
        '🚰 Haus gesamt (Hauptzähler)\n' +
        '  ' + haupt + ' m³ → ' + Math.round(haupt * 1000 / tage) + ' L/Tag\n\n' +
        kostenJahre() + '\n' +
        '📅 Hochrechnung/Jahr (Tarif ' + tNeu.ab + ')\n' +
        '  OG: ' + Math.round(ogJahr) + ' m³ → ' + eur(ogJahr * pN) + '\n' +
        '  EG: ' + Math.round(egJahr) + ' m³ → ' + eur(egJahr * pN) + '\n' +
        '  + Grundgebühr ' + eur(tNeu.grund * (1 + MWST_WASSER))
    );
}

// Kosten je Jahr aus den aufsummierten Ablese-Zeiträumen
function kostenJahre() {
    var k = kostenLesen(), jahre = Object.keys(k).sort();
    if (!jahre.length) return '💶 Kosten: noch keine Ablesung verrechnet\n';
    var txt = '💶 Kosten je Jahr (bis letzte Ablesung)\n';
    jahre.forEach(function(j) {
        var x = k[j];
        txt += '  ' + j + ': OG ' + eur(x.og) + ' (' + Math.round(x.ogM3) + ' m³) · EG ' + eur(x.eg) +
               ' (' + Math.round(x.egM3) + ' m³) · Grund ' + eur(x.grund) + '\n';
    });
    return txt;
}

on({id: 'telegram.0.communicate.request', change: 'any'}, function(obj) {
    var msg = obj.state.val, cmd = '';
    try { cmd = JSON.parse(msg).message; } catch(e) { cmd = msg; }
    cmd = cmd.replace(/^\[.*?\]/, '').trim();

    if (cmd.indexOf('/verbrauch') === 0) {
        verbrauch();
        return;
    }

    if (cmd.indexOf('/zaehler') === 0) {
        // Zahlen extrahieren (Komma → Punkt als Dezimaltrenner)
        var zahlen = (cmd.replace(/,/g, '.').match(/\d+(\.\d+)?/g) || []).map(parseFloat);
        if (zahlen.length < 3) {
            sendTo('telegram.0', '❓ Bitte 5 Werte: /zaehler <Haupt> <Kalt> <Warm> <WM> <Pool>\nBeispiel: /zaehler 241.151 784.743 455.608 0.180 0.310\n(3 Werte gehen auch — WM/Pool bleiben dann stehen.)');
            return;
        }
        if (zahlen.length >= 5) {
            ablesung(zahlen[0], zahlen[1], zahlen[2], zahlen[3], zahlen[4]);
        } else {
            ablesung(zahlen[0], zahlen[1], zahlen[2], null, null);
        }
    }
});

// Erinnerung am 1. und 15. jeden Monats um 09:00 (≈ alle 2 Wochen)
schedule('0 9 1,15 * *', function() {
    sendTo('telegram.0', '📏 Zeit für die Wasser-Ablesung!\nBitte alle 5 Zähler ablesen und senden:\n/zaehler <Haupt> <Kalt> <Warm> <WM> <Pool>  (m³)');
});

log('Wasserzähler Script gestartet — /zaehler zum Ablesen, Erinnerung 1. + 15.');
