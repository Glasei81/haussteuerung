// ============================================
// Wetterstation Script
// Weather Company API - IRAUBL19
// Aktuelle Werte alle 10 Min
// Forecast einmal täglich
// ============================================

var https = require('https');

// API-Key und Station-ID werden aus ioBroker-States gelesen.
// Einmalig im ioBroker Admin setzen:
//   javascript.0.config.wetter.api_key  → Weather Company API Key
//   javascript.0.config.wetter.pws_id   → Stationskennung (z.B. IRAUBL19)
// createState setzt nur den Defaultwert wenn der State noch nicht existiert.
createState('config.wetter.api_key', '', { name: 'Wetter API Key',    type: 'string', role: 'text', read: true, write: true });
createState('config.wetter.pws_id',  '', { name: 'Wetter PWS Station',type: 'string', role: 'text', read: true, write: true });

var LAT = '47.788';
var LON = '12.106';

function getApiConfig() {
    var keyState = getState('javascript.0.config.wetter.api_key');
    var idState  = getState('javascript.0.config.wetter.pws_id');
    return {
        apiKey: (keyState && keyState.val) ? keyState.val : '',
        pwsId:  (idState  && idState.val)  ? idState.val  : ''
    };
}

var states = [
    // Aktuelle Werte
    ['wetter.aktuell.temperatur',    'Temperatur',         'number', 'C',    'value.temperature'],
    ['wetter.aktuell.feuchte',       'Luftfeuchte',        'number', '%',    'value.humidity'],
    ['wetter.aktuell.druck',         'Luftdruck',          'number', 'hPa',  'value.pressure'],
    ['wetter.aktuell.wind',          'Windgeschwindigkeit','number', 'km/h', 'value.speed.wind'],
    ['wetter.aktuell.windboee',      'Windböe',            'number', 'km/h', 'value.speed.wind.gust'],
    ['wetter.aktuell.windrichtung',  'Windrichtung',       'number', 'Grad', 'value.direction.wind'],
    ['wetter.aktuell.solar',         'Solarstrahlung',     'number', 'W/m2', 'value'],
    ['wetter.aktuell.uv',            'UV Index',           'number', '',     'value.uv'],
    ['wetter.aktuell.regen_rate',    'Regenrate',          'number', 'mm/h', 'value.rain'],
    ['wetter.aktuell.regen_gesamt',  'Regen gesamt',       'number', 'mm',   'value.rain'],
    ['wetter.aktuell.timestamp',              'Letztes Update',            'string', '',  'value'],
    ['wetter.aktuell.temperatur_korrigiert', 'Außentemperatur korrigiert', 'number', 'C', 'value.temperature'],
    // Forecast heute (für Morgenbriefing; daypart-Index 0 = heute Tag, nur vormittags gefüllt)
    ['wetter.forecast.heute.max',         'Heute Max',          'number', 'C',  'value.temperature.max'],
    ['wetter.forecast.heute.min',         'Heute Min',          'number', 'C',  'value.temperature.min'],
    ['wetter.forecast.heute.regen',       'Heute Regenrisiko',  'number', '%',  'value'],
    ['wetter.forecast.heute.bewoelkung',  'Heute Bewoelkung',   'number', '%',  'value'],
    ['wetter.forecast.heute.uv',          'Heute UV',           'number', '',   'value.uv'],
    ['wetter.forecast.heute.text',        'Heute Beschreibung', 'string', '',   'value'],
    ['wetter.pv.prognose_heute',          'PV Prognose heute',  'string', '',   'value'],
    // Forecast morgen
    ['wetter.forecast.morgen.max',        'Morgen Max',         'number', 'C',  'value.temperature.max'],
    ['wetter.forecast.morgen.min',        'Morgen Min',         'number', 'C',  'value.temperature.min'],
    ['wetter.forecast.morgen.regen',      'Morgen Regenrisiko', 'number', '%',  'value'],
    ['wetter.forecast.morgen.bewoelkung', 'Morgen Bewoelkung',  'number', '%',  'value'],
    ['wetter.forecast.morgen.uv',         'Morgen UV',          'number', '',   'value.uv'],
    ['wetter.forecast.morgen.text',       'Morgen Beschreibung','string', '',   'value'],
    // Forecast übermorgen
    ['wetter.forecast.uebermorgen.max',   'Uebermorgen Max',    'number', 'C',  'value.temperature.max'],
    ['wetter.forecast.uebermorgen.regen', 'Uebermorgen Regen',  'number', '%',  'value'],
    ['wetter.forecast.uebermorgen.uv',    'Uebermorgen UV',     'number', '',   'value.uv'],
    // PV Prognose
    ['wetter.pv.prognose_morgen',    'PV Prognose morgen', 'string', '', 'value'],
];

states.forEach(function(s) {
    createState(s[0], s[2] === 'number' ? 0 : '', {
        name: s[1], type: s[2], unit: s[3], role: s[4], read: true, write: false
    });
});

function httpsGet(url, callback) {
    var req = https.get(url, function(res) {
        var data = '';
        res.on('data', function(c) { data += c; });
        res.on('end', function() {
            try { callback(JSON.parse(data)); }
            catch(e) { log('Wetter Parse Fehler: ' + e, 'error'); }
        });
    });
    req.setTimeout(10000, function() {
        req.destroy();
        log('Wetter API Timeout (10s)', 'warn');
    });
    req.on('error', function(e) {
        log('Wetter Verbindungsfehler: ' + e.message, 'error');
    });
}

function temperaturKorrigiert() {
    // Quellen für die korrigierte Außentemperatur.
    // Süd (a4c138b099b0852f) im Mai 2026 defekt gewesen (~10°C) → Sensor getauscht, wieder aktiv.
    // Median wirft ohnehin einen Ausreißer je Seite raus (Süd bekommt tags direkte Sonne).
    var quellen = [
        { id: 'javascript.0.eta.aussen.temperatur',        name: 'ETA'  },
        { id: 'zigbee.0.a4c13894b001e9c9.temperature',     name: 'Nord' },
        { id: 'zigbee.0.a4c138b099b0852f.temperature',     name: 'Süd'  },
        { id: 'javascript.0.wetter.aktuell.temperatur',    name: 'WS'   },
    ];

    var werte = [], debug = [];
    quellen.forEach(function(q) {
        var s = getState(q.id);
        if (!s || s.val === null || s.val === undefined) return;
        var v = parseFloat(s.val);
        if (isNaN(v) || v < -40 || v > 60) return;   // Plausibilitätsgrenze — defekte Sensoren aussortieren
        werte.push(v);
        debug.push(q.name + ' ' + v);
    });

    if (werte.length === 0) return;

    werte.sort(function(a, b) { return a - b; });
    var median = werte.length % 2 === 1
        ? werte[Math.floor(werte.length / 2)]
        : (werte[werte.length / 2 - 1] + werte[werte.length / 2]) / 2;

    setState('javascript.0.wetter.aktuell.temperatur_korrigiert', { val: Math.round(median * 10) / 10, ack: true });
    log('Außentemp korrigiert: ' + Math.round(median * 10) / 10 + '°C (' + debug.join(' / ') + ')');
}

function pvPrognose(cloudCover, precipChance, uvIndex) {
    if (precipChance > 60) return 'schlecht (Regen ' + precipChance + '%)';
    if (cloudCover > 70)   return 'gering (Bewoelkung ' + cloudCover + '%)';
    if (uvIndex >= 6)      return 'sehr gut (UV ' + uvIndex + ')';
    if (uvIndex >= 4)      return 'gut (UV ' + uvIndex + ')';
    return 'mittel';
}

function aktuelleWerte() {
    var cfg = getApiConfig();
    if (!cfg.apiKey || !cfg.pwsId) { log('Wetter: API-Key oder PWS-ID fehlt — bitte in ioBroker Admin setzen', 'warn'); return; }
    var url = 'https://api.weather.com/v2/pws/observations/current?stationId=' +
              cfg.pwsId + '&format=json&units=m&apiKey=' + cfg.apiKey;

    httpsGet(url, function(json) {
        if (!json.observations || !json.observations[0]) return;
        var o = json.observations[0];
        var m = o.metric;

        setState('javascript.0.wetter.aktuell.temperatur',   {val: m.temp,                ack: true});
        setState('javascript.0.wetter.aktuell.feuchte',      {val: o.humidity,            ack: true});
        setState('javascript.0.wetter.aktuell.druck',        {val: m.pressure,            ack: true});
        setState('javascript.0.wetter.aktuell.wind',         {val: m.windSpeed,           ack: true});
        setState('javascript.0.wetter.aktuell.windboee',     {val: m.windGust || 0,       ack: true});
        setState('javascript.0.wetter.aktuell.windrichtung', {val: o.winddir,             ack: true});
        setState('javascript.0.wetter.aktuell.solar',        {val: o.solarRadiation || 0, ack: true});
        setState('javascript.0.wetter.aktuell.uv',           {val: o.uv || 0,             ack: true});
        setState('javascript.0.wetter.aktuell.regen_rate',   {val: m.precipRate || 0,     ack: true});
        setState('javascript.0.wetter.aktuell.regen_gesamt', {val: m.precipTotal || 0,    ack: true});
        setState('javascript.0.wetter.aktuell.timestamp',    {val: o.obsTimeLocal,        ack: true});

        temperaturKorrigiert();
        log('Wetter: ' + m.temp + 'C, ' + o.humidity + '%, Wind ' + m.windSpeed + ' km/h, Boee ' + (m.windGust || 0) + ' km/h, Solar ' + o.solarRadiation + ' W/m2');
    });
}

function forecastAbrufen() {
    var cfg = getApiConfig();
    if (!cfg.apiKey) { log('Wetter Forecast: API-Key fehlt', 'warn'); return; }
    var url = 'https://api.weather.com/v3/wx/forecast/daily/5day?geocode=' +
              LAT + ',' + LON + '&format=json&units=m&language=de-DE&apiKey=' + cfg.apiKey;

    httpsGet(url, function(json) {
        var maxMorgen  = json.calendarDayTemperatureMax[1];
        var minMorgen  = json.calendarDayTemperatureMin[1];

        var dp = json.daypart[0];
        var regenMorgen    = dp.precipChance[2]  || 0;
        var bewoelkMorgen  = dp.cloudCover[2]    || 0;
        var uvMorgen       = dp.uvIndex[2]        || 0;
        var textMorgen     = dp.narrative[2]      || '';

        var regenUeber     = dp.precipChance[4]  || 0;
        var uvUeber        = dp.uvIndex[4]        || 0;
        var maxUeber       = json.calendarDayTemperatureMax[2];

        setState('javascript.0.wetter.forecast.morgen.max',        {val: maxMorgen,     ack: true});
        setState('javascript.0.wetter.forecast.morgen.min',        {val: minMorgen,     ack: true});
        setState('javascript.0.wetter.forecast.morgen.regen',      {val: regenMorgen,   ack: true});
        setState('javascript.0.wetter.forecast.morgen.bewoelkung', {val: bewoelkMorgen, ack: true});
        setState('javascript.0.wetter.forecast.morgen.uv',         {val: uvMorgen,      ack: true});
        setState('javascript.0.wetter.forecast.morgen.text',       {val: textMorgen,    ack: true});
        setState('javascript.0.wetter.forecast.uebermorgen.max',   {val: maxUeber,      ack: true});
        setState('javascript.0.wetter.forecast.uebermorgen.regen', {val: regenUeber,    ack: true});
        setState('javascript.0.wetter.forecast.uebermorgen.uv',    {val: uvUeber,       ack: true});

        // Heute Max/Min/Text aus den Tageswerten (unabhängig vom daypart) — sobald vorhanden
        var maxHeute = json.calendarDayTemperatureMax[0], minHeute = json.calendarDayTemperatureMin[0];
        if (maxHeute !== null && maxHeute !== undefined) setState('javascript.0.wetter.forecast.heute.max', {val: maxHeute, ack: true});
        if (minHeute !== null && minHeute !== undefined) setState('javascript.0.wetter.forecast.heute.min', {val: minHeute, ack: true});
        if (json.narrative && json.narrative[0]) setState('javascript.0.wetter.forecast.heute.text', {val: json.narrative[0], ack: true});

        // Heute: daypart[0] Index 0 ist ab Nachmittag null → nur setzen, wenn vorhanden
        log('Forecast heute: daypart[0] ' + (dp.cloudCover[0] === null || dp.cloudCover[0] === undefined ? 'FEHLT' : 'ok') +
            ', Max ' + maxHeute + ', Min ' + minHeute);
        if (dp.cloudCover[0] !== null && dp.cloudCover[0] !== undefined) {
            var regenHeute   = dp.precipChance[0] || 0;
            var bewoelkHeute = dp.cloudCover[0]   || 0;
            var uvHeute      = dp.uvIndex[0]      || 0;
            setState('javascript.0.wetter.forecast.heute.regen',      {val: regenHeute,   ack: true});
            setState('javascript.0.wetter.forecast.heute.bewoelkung', {val: bewoelkHeute, ack: true});
            setState('javascript.0.wetter.forecast.heute.uv',         {val: uvHeute,      ack: true});
            if (dp.narrative[0]) setState('javascript.0.wetter.forecast.heute.text', {val: dp.narrative[0], ack: true});
            setState('javascript.0.wetter.pv.prognose_heute',         {val: pvPrognose(bewoelkHeute, regenHeute, uvHeute), ack: true});
        }

        var prognose = pvPrognose(bewoelkMorgen, regenMorgen, uvMorgen);
        setState('javascript.0.wetter.pv.prognose_morgen', {val: prognose, ack: true});

        log('Forecast morgen: ' + maxMorgen + 'C, Regen ' + regenMorgen + '%, UV ' + uvMorgen + ', PV: ' + prognose);
    });
}

// Sofort starten
aktuelleWerte();
forecastAbrufen();

// Aktuelle Werte alle 10 Minuten
schedule('*/10 * * * *', function() { aktuelleWerte(); });

// Forecast einmal täglich um 06:00
schedule('0 6 * * *', function() { forecastAbrufen(); });

log('Wetterstation Script gestartet');
