// ============================================
// Morgenbriefing — täglich 06:30 per Telegram, manuell mit /briefing
//
// Fest programmiert (keine KI): liest nur vorhandene States der anderen
// Scripts und fasst sie zusammen. Fehlt ein Wert, steht "?" da — das
// Briefing kommt trotzdem.
//
// Inhalt: Wetter + PV heute · Puffer/WW · Pellets-Empfehlung ·
//         WW-Nachtverlust · Raumtemperaturen (alle Zigbee-Thermostate) ·
//         schwache Batterien · veraltete Daten · Erinnerungen (Wasser-Ablesung)
//
// Wetter heute kommt aus wetterstation.js (Forecast-Abruf 06:00).
// Stand: 05.12.2026
// ============================================

var BRIEFING_ZEIT     = '30 6 * * *';   // 06:30 täglich
var BATTERIE_WARNUNG  = 25;             // % — darunter Hinweis
var ETA_MAX_ALTER_MIN = 30;             // ETA-Daten älter → Warnung
var PV_MAX_ALTER_MIN  = 5;              // Solarmanager-Daten älter → Warnung
var RAUM_ABWEICHUNG_K = 1.5;            // Ist so weit unter Soll → markieren

function val(id, fb) {
    try { var s = getState(id); if (s && s.val !== null && s.val !== undefined && s.val !== '') return s.val; } catch(e) {}
    return fb;
}
function js(id, fb) { return val('javascript.0.' + id, fb); }

// Alter eines States in Minuten (-1 = unbekannt)
function alterMin(id) {
    try { var s = getState(id); if (s && s.ts) return Math.round((Date.now() - s.ts) / 60000); } catch(e) {}
    return -1;
}

// Ist der State heute geschrieben worden?
function vonHeute(id) {
    try {
        var s = getState(id);
        if (!s || !s.ts) return false;
        return new Date(s.ts).toDateString() === new Date().toDateString();
    } catch(e) { return false; }
}

function geraetName(stateId) {
    var dev = stateId.substring(0, stateId.lastIndexOf('.'));
    try {
        var o = getObject(dev);
        if (o && o.common && o.common.name) {
            var n = o.common.name;
            return (typeof n === 'object') ? (n.de || n.en || dev) : n;
        }
    } catch(e) {}
    return dev.replace('zigbee.0.', '');
}

function r1(x) { return (typeof x === 'number') ? Math.round(x * 10) / 10 : x; }

// --- Abschnitte ---

function wetterText() {
    var aussen = js('wetter.aktuell.temperatur_korrigiert', null);
    if (aussen === null) aussen = js('eta.aussen.temperatur', '?');
    var t = '🌤️ Wetter\n  Jetzt: ' + r1(aussen) + ' °C\n';
    if (vonHeute('javascript.0.wetter.forecast.heute.max')) {
        t += '  Heute: ' + js('wetter.forecast.heute.min', '?') + ' … ' + js('wetter.forecast.heute.max', '?') + ' °C · Regen ' +
             js('wetter.forecast.heute.regen', '?') + '% · Wolken ' + js('wetter.forecast.heute.bewoelkung', '?') + '%\n' +
             '  ☀️ PV heute: ' + js('wetter.pv.prognose_heute', '?') + '\n';
        var txt = js('wetter.forecast.heute.text', '');
        if (txt) t += '  📝 ' + txt + '\n';
    } else {
        t += '  (Vorhersage für heute noch nicht da)\n';
    }
    t += '  Morgen: ' + js('wetter.forecast.morgen.max', '?') + ' °C · PV ' + js('wetter.pv.prognose_morgen', '?') + '\n';
    return t;
}

function waermeText() {
    return '🔥 Wärme\n' +
        '  Puffer 1: ' + js('eta.puffer.ladung', '?') + '% (oben ' + js('eta.puffer.fuehler1', '?') + ' °C)' +
        ' · Puffer 2: ' + js('eta.puffer2.ladung', '?') + '%\n' +
        '  🚿 Warmwasser: ' + js('eta.warmwasser.oben', '?') + ' °C (Soll ' + js('eta.warmwasser.soll', '?') + ')\n' +
        '  Pellets: ' + (js('eta.pellets.gesperrt', false) ? 'gesperrt' : 'frei') + ' (' + js('eta.pellets.modus', '-') + ')\n' +
        '  💡 ' + js('eta.pellets.empfehlung', '-') + '\n';
}

function wwNachtText() {
    var rate = js('zirkulation.monitor.rate_nacht', null);
    if (rate === null || !vonHeute('javascript.0.zirkulation.monitor.rate_nacht')) return '';
    return '🌙 WW-Nachtverlust: ' + rate + ' °C/h (' + js('zirkulation.monitor.bewertung', '-') + ')\n';
}

function raeumeText() {
    var zeilen = [];
    $('state[id=zigbee.0.*.local_temperature]').each(function(id) {
        var ist = val(id, null);
        if (ist === null) return;
        var dev  = id.substring(0, id.lastIndexOf('.'));
        // Sonoff-TRVs: occupied_heating_setpoint, Moes BHT-002/ZHT-002 (OG): current_heating_setpoint
        var sollId = existsState(dev + '.occupied_heating_setpoint') ? dev + '.occupied_heating_setpoint' : dev + '.current_heating_setpoint';
        var soll = existsState(sollId) ? val(sollId, null) : null;
        var mark = (soll !== null && ist < soll - RAUM_ABWEICHUNG_K) ? ' ⚠️' : '';
        zeilen.push({ name: geraetName(id), txt: r1(ist) + ' °C' + (soll !== null ? ' (Soll ' + soll + ')' : '') + mark });
    });
    if (!zeilen.length) return '';
    zeilen.sort(function(a, b) { return a.name < b.name ? -1 : 1; });
    return '🏠 Räume\n' + zeilen.map(function(z) { return '  ' + z.name + ': ' + z.txt; }).join('\n') + '\n';
}

function hinweiseText() {
    var h = [];

    // Schwache Batterien (alle Zigbee-Geräte)
    $('state[id=zigbee.0.*.battery]').each(function(id) {
        var b = val(id, null);
        if (b !== null && b < BATTERIE_WARNUNG) h.push('🪫 ' + geraetName(id) + ': Batterie ' + b + '%');
    });

    // Veraltete Daten
    var eta = alterMin('javascript.0.eta.puffer.ladung');
    if (eta < 0 || eta > ETA_MAX_ALTER_MIN) h.push('⚠️ ETA-Daten veraltet' + (eta > 0 ? ' (' + Math.round(eta / 60) + ' h)' : ''));
    var pv = alterMin('javascript.0.solar.pv.watt');
    if (pv < 0 || pv > PV_MAX_ALTER_MIN) h.push('⚠️ Solarmanager-Daten veraltet' + (pv > 0 ? ' (' + pv + ' min)' : ''));
    var wetter = alterMin('javascript.0.wetter.aktuell.temperatur');
    if (wetter < 0 || wetter > 60) h.push('⚠️ Wetterstation-Daten veraltet');

    // Wasser-Ablesung: am 1./15. oder wenn letzte Ablesung > 16 Tage her
    var heute = new Date();
    var tsW = js('wasser.ts', 0);
    var tageW = tsW > 0 ? Math.floor((Date.now() - tsW) / 86400000) : 999;
    if (heute.getDate() === 1 || heute.getDate() === 15 || tageW > 16) {
        h.push('💧 Wasser ablesen (letzte vor ' + tageW + ' Tagen): /zaehler');
    }

    if (!h.length) return '✅ Keine Auffälligkeiten\n';
    return '📌 Hinweise\n' + h.map(function(x) { return '  ' + x; }).join('\n') + '\n';
}

function briefing() {
    var teile = [];
    var datum = formatDate(new Date(), 'WW, DD.MM.YYYY');
    [wetterText, waermeText, wwNachtText, raeumeText, hinweiseText].forEach(function(f) {
        try { var t = f(); if (t) teile.push(t); }
        catch(e) { teile.push('❌ ' + (f.name || 'Abschnitt') + ': ' + e.message + '\n'); }
    });
    sendTo('telegram.0', '☕ Guten Morgen! ' + datum + '\n\n' + teile.join('\n'));
}

// 06:30 — nach dem Forecast-Abruf (06:00) und der WW-Nachtmessung (05:40)
schedule(BRIEFING_ZEIT, briefing);

on({id: 'telegram.0.communicate.request', change: 'any'}, function(obj) {
    var msg = obj.state.val, cmd = '';
    try { cmd = JSON.parse(msg).message; } catch(e) { cmd = msg; }
    cmd = String(cmd || '').replace(/^\[.*?\]/, '').trim();
    if (cmd === '/briefing') briefing();
});

log('Morgenbriefing gestartet — täglich 06:30, manuell /briefing');
