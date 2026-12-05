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

// Kostenblock für Telegram: ogM3/egM3 im Zeitraum von <tage> Tagen
function kostenText(ogM3, egM3, tage) {
    var jahr = new Date().getFullYear();
    var t = tarif(jahr), tNeu = TARIFE[TARIFE.length - 1];
    var p = preisM3(t);
    var label = (tNeu !== t) ? 'bis ' + (tNeu.ab - 1) : 'ab ' + t.ab;
    var txt = '💶 Kosten (Tarif ' + label + ': ' + eur(p) + '/m³)\n' +
              '  OG Familie: ' + eur(ogM3 * p) + '  (' + (Math.round(ogM3 * 1000) / 1000) + ' m³)\n' +
              '  EG Eltern:  ' + eur(egM3 * p) + '  (' + (Math.round(egM3 * 1000) / 1000) + ' m³)\n' +
              '  Grundgebühr Haus: ' + eur(grundTag(t) * tage) + '\n';
    if (tNeu !== t) {
        var pN = preisM3(tNeu);
        txt += '  ab ' + tNeu.ab + ' (' + eur(pN) + '/m³): OG ' + eur(ogM3 * pN) + ' · EG ' + eur(egM3 * pN) + '\n';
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
               kostenText(ogM3, egM3, tage) + '\n' +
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
    var og     = Math.round((fam + pool) * 1000) / 1000;              // OG inkl. Pool/Werkstatt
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
        kostenText(og, eg, tage) + '\n' +
        '📅 Hochrechnung/Jahr (Tarif ' + tNeu.ab + ')\n' +
        '  OG: ' + Math.round(ogJahr) + ' m³ → ' + eur(ogJahr * pN) + '\n' +
        '  EG: ' + Math.round(egJahr) + ' m³ → ' + eur(egJahr * pN) + '\n' +
        '  + Grundgebühr ' + eur(tNeu.grund * (1 + MWST_WASSER))
    );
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
