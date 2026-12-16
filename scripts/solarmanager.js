// ============================================
// Solarmanager Script
// Liest Solarmanager lokale API (/v2/point) jede Minute
// Stand: Nov 2026 — lokale API mit API-Key (Header X-API-Key)
//
// API-Key NICHT im Code! Wird aus ioBroker-State gelesen:
//   javascript.0.config.solarmanager.api_key
// → im ioBroker Admin (Objekte) eintragen. Leer lassen, wenn die lokale API
//   in der Web Platform ohne Schlüssel läuft.
// ============================================

var http  = require('http');
var https = require('https');

// IP aus State (Fallback: .44, seit Nov 2026 — vorher .36, die gehört jetzt einem Tasmota-Gerät)
// Bei IP-Wechsel: javascript.0.config.solarmanager.ip anpassen. IP in Fritzbox fest vergeben!
var SM_IP_DEFAULT = '192.168.178.44';
createState('config.solarmanager.ip', SM_IP_DEFAULT, { name: 'Solarmanager IP', type: 'string', role: 'text', read: true, write: true }, function() {
    // State wurde evtl. schon mit der alten .36 angelegt → einmalig auf neue IP umstellen
    var st = getState('javascript.0.config.solarmanager.ip');
    if (st && st.val === '192.168.178.36') {
        setState('javascript.0.config.solarmanager.ip', SM_IP_DEFAULT);
        log('SM: IP-State von .36 (jetzt Tasmota) auf ' + SM_IP_DEFAULT + ' umgestellt');
    }
});
// Protokoll wie in der Web Platform unter Einstellungen → lokale API gewählt
createState('config.solarmanager.https', false, { name: 'Solarmanager lokale API über https', type: 'boolean', role: 'switch', read: true, write: true });
function smHttps() {
    var st = getState('javascript.0.config.solarmanager.https');
    return !!(st && st.val);
}
function smIp() {
    var st = getState('javascript.0.config.solarmanager.ip');
    return (st && st.val) ? String(st.val).trim() : SM_IP_DEFAULT;
}

createState('config.solarmanager.api_key', '', { name: 'Solarmanager lokaler API Key', type: 'string', role: 'text', read: true, write: true });
// Rohdaten der letzten Antwort (ohne Geräteliste) — zum Prüfen der Werte
createState('solar.debug.raw', '', { name: 'SM /v2/point Rohdaten (ohne devices)', type: 'string', role: 'json', read: true, write: false });
// interner Zähler für PV-Tagesertrag (Datum der letzten Aufsummierung)
createState('solar.pv.today_datum', '', { name: 'PV Heute: Datum', type: 'string', role: 'text', read: true, write: false });

var DEVICE_IDS = {
    puffer_heizstab:  '672f524463329ad0323012bd',
    ww_heizstab:      '672f519e00c1de1963ec63db',
    virt_switch:      '6a0cb9886b7b9a89b6aa06a2',
    batterie1:        '672cded5a25fe6ead2b37ef6',
    batterie2:        '672e0993e05febbf44b19ff3',
    // Heizstab Puffer 2 (4,5kW Keller) — Shelly Pro3, 3 Relais à 1500W
    // Relais-IDs per Einschalt-Test 05.07. identifiziert (switchState 0→1).
    // (die alten IDs 672cd496/672dccfd/672e09ec waren Phasen-Messgeräte)
    puffer2_relais:   ['6a245002c9ab1902873eb3ea', '6a244e4cf6a43ed2d9f1d7e8', '6a244e8ed54899b1914c1579'],
    // Heizstab Puffer 1 (3kW) — 3 Relais à 1000W
    // Relais-IDs 05.07. bestätigt (Stab eingeschaltet → switchState 0→1, /status zeigte Watt).
    puffer1_relais:   ['69049eaa653f06178ad33aaa', '6907bc5b653f06178afab9a2', '6907bca9653f06178afabcad']
};

// Tasmota-Steckdosen (im Solarmanager eingebunden) — Verbrauch je Gerät mitschreiben.
// IDs findest du in solar.geraete.alle_json (Liste aller SM-Geräte mit aktueller Leistung):
// Gerät einschalten/Verbraucher laufen lassen → passende _id suchen → hier eintragen,
// danach die 2 States in influxdb_setup.js nachtragen und /deploy.
// Beispiel: '6a0c...': { raum: 'pool', name: 'Pool-Pumpe' },
var STECKDOSEN = {
    '676ffa4deaee165817ce5368': { raum: 'pool', name: 'Poolpumpe' },   // Tasmota .31, Smart Plug (16.12. zugeordnet)
};

// Noch unbekannte SM-Geräte: Leistung vorübergehend je ID mitschreiben (solar.sm.<id>.watt),
// damit wir sie über den Verlauf erkennen (Waschgang ~2 kW, Trockner lange ~2 kW,
// Wassersprudler kurze Spitzen, Shellys/Klima vergleichen). Nach Zuordnung → STECKDOSEN, hier löschen.
var KANDIDATEN = [
    '672cd496e4b1e4feca2e4b4c', '672dccfdc008a5373eadad23', '672e09ecbf2027621d498c3c',
    '672cd509c236754662c26068', '674070023954087bcf32886a',
    '6762c8013fd6f36ef51e6529', '6762d4b8b49605b5ce3f76c7', '6762d0bb047d6cabb9f30baf',
    '67dd740902f86d05003211b1', '67dd7838334f17a080f41369', '67dd8312ea5515fa9757b1ec'
];

var states = [
    ['solar.pv.watt',           'PV Leistung',            'number',  'W',   'value.power'],
    ['solar.pv.today',          'PV Heute kWh',           'number',  'kWh', 'value.power.consumption'],
    ['solar.netz.watt',         'Netz Leistung',          'number',  'W',   'value.power'],
    ['solar.verbrauch.watt',    'Verbrauch',               'number',  'W',   'value.power'],
    ['solar.batterie.soc',      'Batterie SOC',            'number',  '%',   'value.battery'],
    ['solar.batterie.watt',     'Batterie Leistung',      'number',  'W',   'value.power'],
    ['solar.switch',            'Virtueller Switch',       'boolean', '',    'switch'],
    ['solar.puffer.temperatur', 'Puffer Temp myPV',       'number',  '°C',  'value.temperature'],
    ['solar.puffer2.watt',      'Heizstab Puffer2 gesamt','number',  'W',   'value.power'],
    ['solar.puffer1.watt',      'Heizstab Puffer1 gesamt','number',  'W',   'value.power'],
    ['solar.heizstab.puffer_watt', 'Heizstab Puffer myPV', 'number', 'W',   'value.power'],
    ['solar.heizstab.ww_watt',     'Heizstab WW myPV',     'number', 'W',   'value.power'],
];

KANDIDATEN.forEach(function(id) {
    createState('solar.sm.' + id + '.watt', 0, { name: 'SM-Gerät ' + id + ' Leistung (Zuordnung offen)', type: 'number', unit: 'W', role: 'value.power', read: true, write: false });
});
createState('solar.geraete.alle_json', '[]', { name: 'Alle SM-Geräte (id, power, switchState) — zum Zuordnen', type: 'string', role: 'json', read: true, write: false });
Object.keys(STECKDOSEN).forEach(function(id) {
    var sd = STECKDOSEN[id];
    createState('solar.steckdose.' + sd.raum + '.watt', 0,     { name: sd.name + ' Leistung', type: 'number',  unit: 'W', role: 'value.power', read: true, write: false });
    createState('solar.steckdose.' + sd.raum + '.an',   false, { name: sd.name + ' an',       type: 'boolean', role: 'switch',      read: true, write: false });
});

states.forEach(function(s) {
    createState(s[0], s[2] === 'number' ? 0 : false, {
        name: s[1], type: s[2], unit: s[3], role: s[4], read: true, write: false
    });
});

// einmalig die Geräteliste ins Log (zeigt welche Felder myPV/Relais liefern)
var apiGeloggt = false;

function apiKey() {
    var st = getState('javascript.0.config.solarmanager.api_key');
    return (st && st.val) ? String(st.val).trim() : '';
}

function smGet(path, callback) {
    // Key optional: leer = lokale API ohne Schlüssel (in Web Platform so eingestellt)
    var key = apiKey();
    var headers = { 'Accept': 'application/json' };
    if (key) headers['X-API-Key'] = key;
    var options = {
        host: smIp(), port: smHttps() ? 443 : 80, path: path, method: 'GET', timeout: 10000,
        headers: headers,
        rejectUnauthorized: false   // Solarmanager nutzt selbstsigniertes Zertifikat (wie curl -k)
    };
    var req = (smHttps() ? https : http).request(options, function(res) {
        var data = '';
        res.on('data', function(c) { data += c; });
        res.on('end', function() {
            if (res.statusCode === 401 || res.statusCode === 403) {
                log('SM: Zugriff abgelehnt (HTTP ' + res.statusCode + ') von ' + smIp() +
                    (key ? ' — Key-Länge ' + key.length + ', Anfang ' + key.substring(0, 4) + '…'
                         : ' — OHNE Key gesendet (State leer), Solarmanager verlangt aber einen') + ' — Antwort: ' +
                    data.substring(0, 200), 'error'); return;
            }
            if (res.statusCode !== 200) {
                log('SM: HTTP ' + res.statusCode + ' — ' + data.substring(0, 200), 'error'); return;
            }
            var json;
            try { json = JSON.parse(data); }
            catch(e) { log('SM Parse Fehler (' + smIp() + ', falsches Gerät?): ' + e + ' — ' + data.substring(0, 200), 'error'); return; }
            callback(json);
        });
    });
    req.on('timeout', function() { req.destroy(new Error('Timeout')); });
    req.on('error', function(e) { log('SM Fehler (' + smIp() + '): ' + e.message, 'error'); });
    req.end();
}

// PV-Tagesertrag: pWh der API ist nur die Energie des letzten Intervalls,
// KEIN Tageswert. Daher selbst aus pW integrieren (W × Zeit), Reset um Mitternacht.
var letzterPoll = null;   // { t: ms, pW: W }
function pvHeuteAktualisieren(pW) {
    var jetzt = Date.now();
    var heute = formatDate(new Date(), 'YYYY-MM-DD');
    var datumSt = getState('javascript.0.solar.pv.today_datum');
    var kwh = (getState('javascript.0.solar.pv.today') || {}).val || 0;
    if (!datumSt || datumSt.val !== heute) {
        kwh = 0;
        letzterPoll = null;
        setState('javascript.0.solar.pv.today_datum', {val: heute, ack: true});
    }
    if (letzterPoll) {
        var dtH = (jetzt - letzterPoll.t) / 3600000;
        // Lücken > 5 Min (Script-Neustart, Ausfall) nicht hochrechnen
        if (dtH > 0 && dtH <= 5 / 60) kwh += ((letzterPoll.pW + pW) / 2) * dtH / 1000;
    }
    letzterPoll = { t: jetzt, pW: pW };
    setState('javascript.0.solar.pv.today', {val: Math.round(kwh * 1000) / 1000, ack: true});
}

function solarmanagerLesen() {
    smGet('/v2/point', function(data) {
        if (!data || typeof data.pW === 'undefined') {
            log('SM: Ungültige Antwort von ' + smIp() + ' (kein pW — falsches Gerät?)', 'warn');
            return;
        }

        // Rohdaten (ohne devices) zum Abgleich mit der Solarmanager-App
        var roh = {};
        Object.keys(data).forEach(function(k) { if (k !== 'devices') roh[k] = data[k]; });
        setState('javascript.0.solar.debug.raw', {val: JSON.stringify(roh), ack: true});

        setState('javascript.0.solar.pv.watt',        {val: data.pW  || 0, ack: true});
        pvHeuteAktualisieren(data.pW || 0);
        setState('javascript.0.solar.verbrauch.watt', {val: data.cW  || 0, ack: true});
        // SOC: Gesamtwert des Solarmanagers (kapazitätsgewichtet, fw 4.0.22 liefert ihn),
        // Fallback: Mittel aus batterie1/2
        var soc = data.soc;
        if (typeof soc !== 'number') {
            var socs = (data.devices || []).filter(function(d) {
                return (d._id === DEVICE_IDS.batterie1 || d._id === DEVICE_IDS.batterie2) && typeof d.soc === 'number';
            }).map(function(d) { return d.soc; });
            soc = socs.length ? socs.reduce(function(a, b) { return a + b; }, 0) / socs.length : 0;
        }
        setState('javascript.0.solar.batterie.soc',   {val: Math.round(soc), ack: true});
        // positiv = laden, negativ = entladen
        setState('javascript.0.solar.batterie.watt',  {val: (data.bcW || 0) - (data.bdW || 0), ack: true});
        // positiv = Netzbezug, negativ = Einspeisung
        // Gemessen aus Import/Export-Wh des Intervalls (iv = Sekunden, typ. 10),
        // Fallback: Bilanz aus Verbrauch/PV/Batterie
        var netz;
        if (typeof data.iWh === 'number' && typeof data.eWh === 'number' && data.iv > 0) {
            netz = (data.iWh - data.eWh) * 3600 / data.iv;
        } else {
            netz = (data.cW || 0) + (data.bcW || 0) - (data.pW || 0) - (data.bdW || 0);
        }
        setState('javascript.0.solar.netz.watt',      {val: Math.round(netz), ack: true});

        // Geräteliste einmalig protokollieren, damit wir sehen was die API liefert
        if (!apiGeloggt) {
            apiGeloggt = true;
            log('SM-Rohdaten: ' + JSON.stringify(roh));
            (data.devices || []).forEach(function(d) {
                log('SM-Gerät ' + d._id + ': power=' + d.power + ' switchState=' + d.switchState + ' temp=' + d.temperature + ' soc=' + d.soc + ' signal=' + d.signal);
            });
        }

        // Übersicht aller Geräte (zum Zuordnen der Tasmota-Steckdosen)
        var bekannt = [DEVICE_IDS.puffer_heizstab, DEVICE_IDS.ww_heizstab, DEVICE_IDS.virt_switch, DEVICE_IDS.batterie1, DEVICE_IDS.batterie2]
            .concat(DEVICE_IDS.puffer2_relais, DEVICE_IDS.puffer1_relais);
        var alle = (data.devices || []).map(function(d) {
            return { id: d._id, power: d.power, switchState: d.switchState,
                     zugeordnet: STECKDOSEN[d._id] ? STECKDOSEN[d._id].name : (bekannt.indexOf(d._id) !== -1 ? 'bekannt' : '') };
        });
        setState('javascript.0.solar.geraete.alle_json', {val: JSON.stringify(alle), ack: true});

        var puffer2Watt = 0;
        var puffer1Watt = 0;
        (data.devices || []).forEach(function(d) {
            if (KANDIDATEN.indexOf(d._id) !== -1 && typeof d.power === 'number') {
                setState('javascript.0.solar.sm.' + d._id + '.watt', {val: d.power, ack: true});
            }
            var sd = STECKDOSEN[d._id];
            if (sd) {
                if (typeof d.power === 'number') setState('javascript.0.solar.steckdose.' + sd.raum + '.watt', {val: d.power, ack: true});
                if (d.switchState !== undefined) setState('javascript.0.solar.steckdose.' + sd.raum + '.an', {val: d.switchState === 1, ack: true});
            }
            if (d._id === DEVICE_IDS.virt_switch) {
                setState('javascript.0.solar.switch', {val: d.switchState === 1, ack: true});
            }
            // myPV Puffer-Stab: Temperatur + eigene Leistungsmessung (wattgenau)
            if (d._id === DEVICE_IDS.puffer_heizstab) {
                if (d.temperature !== undefined) setState('javascript.0.solar.puffer.temperatur',     {val: d.temperature, ack: true});
                if (d.power !== undefined)       setState('javascript.0.solar.heizstab.puffer_watt', {val: d.power,       ack: true});
            }
            // myPV WW-Stab: eigene Leistungsmessung
            if (d._id === DEVICE_IDS.ww_heizstab && d.power !== undefined) {
                setState('javascript.0.solar.heizstab.ww_watt', {val: d.power, ack: true});
            }
            // Puffer2-Stab (Pro3): aus Schaltzustand — jedes Relais an = 1500W
            // (Pro3 misst nicht; Relais-IDs 05.07. per Einschalt-Test bestätigt)
            if (DEVICE_IDS.puffer2_relais.indexOf(d._id) !== -1) {
                puffer2Watt += (d.switchState === 1 ? 1500 : 0);
            }
            // Puffer1-Stab: aus Schaltzustand — jedes Relais an = 1000W
            if (DEVICE_IDS.puffer1_relais.indexOf(d._id) !== -1) {
                puffer1Watt += (d.switchState === 1 ? 1000 : 0);
            }
        });
        setState('javascript.0.solar.puffer2.watt', {val: puffer2Watt, ack: true});
        setState('javascript.0.solar.puffer1.watt', {val: puffer1Watt, ack: true});
    });
}

solarmanagerLesen();
schedule('* * * * *', function() { solarmanagerLesen(); });
log('Solarmanager Script gestartet');
