// ============================================
// FBH Nachlauf-Messung (Anhydrit-Estrich) — 1. OG
//
// Idee (Stefan 09.12.2026): Vorlauf eher höher, dafür je Raum lernen,
// wie weit die Raumtemperatur nach dem Zumachen des Stellantriebs noch
// nachsteigt ("Nachlauf"). Später wird das Soll am Thermostat um diesen
// Wert (auf 0,5 K gerundet, max. 1 K) abgesenkt.
//
// PHASE 1 = NUR MESSEN. Es wird NICHTS am Thermostat verstellt.
//
// Ereignis: Status heizt → aus (BHT-002 running_state, ZHT-002 valve_state)
//   T_aus  = Raumtemp im Moment des Abschaltens (Referenzfühler)
//   Tmax   = höchster Wert danach, bis wieder heat oder max. 3 h
//   Nachlauf = Tmax − T_aus
// Verworfen (gespeichert, aber nicht gemittelt):
//   - kürzer als 60 min beobachtet (Thermostat gleich wieder an)
//   - Nachlauf > 1,5 K (Sonne o. ä.)
//   - Tmin < T_aus − 0,5 K (gelüftet)
//   - FBH-Pumpe lief beim Abschalten nicht (ETA Aus/Absenken) → kein Wasser geflossen
// Status-Texte (09.12.): BHT-002 running_state heat/idle, ZHT-002 valve_state open/closed
//
// Referenzfühler: TH01 (0,1 K) wo vorhanden, sonst Thermostat (0,5 K).
// Neue Räume (neue Thermostate/TH01): eine Zeile in RAEUME.
// Stand: 09.12.2026
// ============================================

var RAEUME = [
    // status: Datenpunkt für "heizt" — BHT-002 = running_state, ZHT-002 = valve_state
    { raum: 'bad_og',        name: 'Bad OG',        thermo: 'zigbee.0.9035eafffe2a7ad9', status: 'running_state', ref: 'zigbee.0.a4c1388f0b92eb71.temperature' }, // BHT-002 + TH01
    { raum: 'wohnzimmer_og', name: 'Wohnzimmer OG', thermo: 'zigbee.0.2c1165fffe52fc24', status: 'running_state', ref: null }, // BHT-002, noch kein TH01 → local_temperature
    // Gang-Thermostate (ZHT-002): nur Info — wie oft öffnen die Gang-Kreise? (Gang ist eh warm durch Verteiler)
    { raum: 'gang_treppe_og',   name: 'Gang Treppenhaus OG',   thermo: 'zigbee.0.a4c138d0a5ca4495', status: 'valve_state', ref: null },
    { raum: 'gang_schlafzi_og', name: 'Gang Schlafzimmer OG',  thermo: 'zigbee.0.a4c1387b40e90364', status: 'valve_state', ref: null }
];

var AUSSEN   = 'javascript.0.wetter.aktuell.temperatur_korrigiert';
var VORLAUF  = 'javascript.0.eta.fbh.vorlauf';
var PUMPE    = 'javascript.0.eta.fbh.zustand_num';  // 0 Aus (Pumpe steht) / 1 Heizen / 2 Absenken (Pumpe läuft, Vorlauf -3 K; seit 15.12. Heizgrenze Absenken 15 °C) / 3 sonst
var MAX_MIN  = 180;   // Beobachtung max. 3 h
var MIN_MIN  = 60;    // kürzer = verworfen
var N_MITTEL = 7;     // gleitender Mittelwert über die letzten 7 gültigen
var N_LISTE  = 30;    // so viele Ereignisse im JSON behalten

function num(id) {
    try { var s = getState(id); if (s && s.val !== null && s.val !== '' && !isNaN(Number(s.val))) return Number(s.val); } catch (e) {}
    return null;
}
function r1(x) { return Math.round(x * 10) / 10; }
function istHeat(v) {
    if (v === true || v === 1) return true;
    var t = String(v).toLowerCase();
    return t === 'heat' || t === 'heating' || t === 'on' || t === 'open' || t === 'opened' || t === 'true' || t === '1';
}
function jsonLesen(id, def) {
    try { var s = getState(id); if (s && s.val) return JSON.parse(s.val); } catch (e) {}
    return def;
}

var bekannteWerte = {};

RAEUME.forEach(function (R) {
    var P = 'fbh.' + R.raum + '.';
    var STATUS = R.thermo + '.' + R.status;
    var refId = R.ref || (R.thermo + '.local_temperature');

    createState(P + 'heizt',            0,    { name: R.name + ' FBH heizt (1/0)', type: 'number', role: 'value', read: true, write: false });
    createState(P + 'nachlauf_letzter', null, { name: R.name + ' Nachlauf letztes Ereignis', type: 'number', unit: 'K', role: 'value', read: true, write: false });
    createState(P + 'nachlauf_mittel',  null, { name: R.name + ' Nachlauf Mittel (letzte ' + N_MITTEL + ')', type: 'number', unit: 'K', role: 'value', read: true, write: false });
    createState(P + 'abzug_vorschlag',  0,    { name: R.name + ' vorgeschlagener Soll-Abzug (0,5er, max 1)', type: 'number', unit: 'K', role: 'value', read: true, write: false });
    createState(P + 'ereignisse_json',  '[]', { name: R.name + ' Nachlauf-Ereignisse', type: 'string', role: 'json', read: true, write: false });
    createState(P + 'aktiv_json',       '',   { name: R.name + ' laufendes Ereignis', type: 'string', role: 'json', read: true, write: false });

    function aktivLesen() { return jsonLesen('javascript.0.' + P + 'aktiv_json', null); }
    function aktivSchreiben(a) { setState('javascript.0.' + P + 'aktiv_json', a ? JSON.stringify(a) : '', true); }

    function auswerten(liste) {
        var ok = liste.filter(function (e) { return e.ok; }).slice(-N_MITTEL);
        if (!ok.length) return;
        var m = ok.reduce(function (s, e) { return s + e.nachlauf; }, 0) / ok.length;
        var abzug = Math.min(1.0, Math.round(m * 2) / 2);
        setState('javascript.0.' + P + 'nachlauf_mittel', r1(m), true);
        setState('javascript.0.' + P + 'abzug_vorschlag', abzug, true);
    }

    function abschliessen(a, grund) {
        var dauer = Math.round((Date.now() - a.t0) / 60000);
        var nl = r1(a.max - a.tAus);
        var ok = true, warum = '';
        if (dauer < MIN_MIN)            { ok = false; warum = 'zu kurz'; }
        else if (a.pumpe !== null && a.pumpe !== undefined && a.pumpe !== 1) { ok = false; warum = 'FBH-Pumpe aus (ETA ' + a.pumpe + ')'; }
        else if (nl > 1.5)              { ok = false; warum = 'Sprung > 1,5 K (Sonne?)'; }
        else if (a.min < a.tAus - 0.5)  { ok = false; warum = 'Abfall (gelüftet?)'; }
        var e = {
            t: formatDate(new Date(a.t0), 'DD.MM. hh:mm'), ts: a.t0,
            tAus: a.tAus, tMax: a.max, tMin: a.min, nachlauf: nl, dauer: dauer,
            tMaxNach: a.tMaxTs ? Math.round((a.tMaxTs - a.t0) / 60000) : 0,
            soll: a.soll, aussen: a.aussen, vorlauf: a.vorlauf, pumpe: a.pumpe,
            ende: grund, ok: ok, warum: warum
        };
        var liste = jsonLesen('javascript.0.' + P + 'ereignisse_json', []);
        liste.push(e);
        if (liste.length > N_LISTE) liste = liste.slice(-N_LISTE);
        setState('javascript.0.' + P + 'ereignisse_json', JSON.stringify(liste), true);
        if (ok) setState('javascript.0.' + P + 'nachlauf_letzter', nl, true);
        auswerten(liste);
        aktivSchreiben(null);
        log('FBH-Nachlauf ' + R.name + ': ' + nl + ' K nach ' + dauer + ' min (' + grund + ')' + (ok ? '' : ' — verworfen: ' + warum));
    }

    function zustand(val) {
        var key = R.raum + ':' + String(val);
        if (!bekannteWerte[key]) { bekannteWerte[key] = true; log('FBH-Nachlauf ' + R.name + ': ' + R.status + ' = "' + val + '"'); }
        var heat = istHeat(val);
        setState('javascript.0.' + P + 'heizt', heat ? 1 : 0, true);
        var a = aktivLesen();
        if (heat) {
            if (a) abschliessen(a, 'wieder an');
        } else if (!a) {
            var t = num(refId);
            if (t === null) return;
            aktivSchreiben({
                t0: Date.now(), tAus: t, max: t, min: t, tMaxTs: 0,
                soll: num(R.thermo + '.current_heating_setpoint'),
                aussen: num(AUSSEN), vorlauf: num(VORLAUF), pumpe: num(PUMPE)
            });
        }
    }

    // Abschalten / Einschalten — ack und change:'ne', damit nur echte Wechsel zählen
    on({ id: STATUS, change: 'ne', ack: true }, function (obj) { zustand(obj.state.val); });

    // Referenztemperatur verfolgen, solange ein Ereignis läuft
    on({ id: refId, change: 'any' }, function (obj) {
        var a = aktivLesen(); if (!a) return;
        var t = Number(obj.state.val); if (isNaN(t)) return;
        if (t > a.max) { a.max = t; a.tMaxTs = Date.now(); }
        if (t < a.min) a.min = t;
        aktivSchreiben(a);
    });

    // Zeitlimit
    schedule('*/5 * * * *', function () {
        var a = aktivLesen();
        if (a && Date.now() - a.t0 >= MAX_MIN * 60000) abschliessen(a, '3 h');
    });

    // Start: heizt-Status setzen; laufendes Ereignis nach Neustart weiterführen
    var rs = getState(STATUS);
    if (rs && rs.val !== null) {
        setState('javascript.0.' + P + 'heizt', istHeat(rs.val) ? 1 : 0, true);
        bekannteWerte[R.raum + ':' + String(rs.val)] = true;
        log('FBH-Nachlauf ' + R.name + ': ' + R.status + ' = "' + rs.val + '" → ' + (istHeat(rs.val) ? 'heizt' : 'aus'));
    }
    else log('FBH-Nachlauf ' + R.name + ': ' + R.status + ' nicht lesbar', 'warn');
});

log('FBH-Nachlauf gestartet (nur Messung) — ' + RAEUME.map(function (r) { return r.name; }).join(', '));
