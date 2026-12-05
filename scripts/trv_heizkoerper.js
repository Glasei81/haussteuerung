// ============================================
// TRV Heizkörperthermostate EG + Bad 1. OG (Sonoff TRVZB)
//
// Der Zigbee-Adapter liefert Ist (local_temperature), Soll
// (occupied_heating_setpoint) und Batterie direkt — diese gehen
// ohne Script per influxdb_setup.js in die DB.
//
// Der TRVZB liefert KEINEN numerischen Ventil-/Bedarfswert
// (kein pi_heating_demand). Der einzige Live-Bedarf ist
// running_state = idle/heat (Text). Dieses Script spiegelt das
// je Raum auf einen numerischen Wert 1/0, damit Grafana die
// Heizquote (% der Zeit geheizt) trenden kann.
//
// Später: Basis für das Wärmebedarf-Signal an die ETA-Vorlauflogik.
//
// Neuen TRV ergänzen: nur eine Zeile in TRVS (id + raum + name),
// dann die 4 States in influxdb_setup.js nachtragen.
// Stand: 28.11.2026 (8 TRVs)
// ============================================

var TRVS = [
    { id: 'zigbee.0.983268fffe97aab4', raum: 'gang_eg',         name: 'Gang EG' },         // Sonoff TRVZB
    { id: 'zigbee.0.449fdafffe7452a3', raum: 'schlafzimmer_eg', name: 'Schlafzimmer EG' }, // Sonoff TRVZB (neuere Firmware)
    { id: 'zigbee.0.983268fffe97dadd', raum: 'wc_eg',           name: 'WC EG' },           // Sonoff TRVZB
    { id: 'zigbee.0.983268fffe994d06', raum: 'kueche_eg',       name: 'Küche EG' },        // Sonoff TRVZB
    { id: 'zigbee.0.449fdafffe7d48d0', raum: 'bad_eg',          name: 'Bad EG' },          // Sonoff TRVZB (per Drehtest bestätigt 28.11.2026)
    { id: 'zigbee.0.449fdafffe7c4aad', raum: 'wohnzimmer_eg_1', name: 'Wohnzimmer EG 1' }, // Sonoff TRVZB (angelernt 28.11.2026)
    { id: 'zigbee.0.983268fffe994d47', raum: 'wohnzimmer_eg_2', name: 'Wohnzimmer EG 2' }, // Sonoff TRVZB (neu angelernt 28.11.2026, vorher ab 26.09. ohne Verbindung)
    { id: 'zigbee.0.f044d3fffe4dff46', raum: 'bad_og',          name: 'Bad 1. OG' },       // Sonoff TRVZB
];

TRVS.forEach(function(t) {

    var heiztId = 'trv.' + t.raum + '.heizt';

    createState(heiztId, 0, {
        name: 'TRV ' + t.name + ' heizt (1/0)', type: 'number', unit: '', role: 'value', read: true, write: false
    });

    // Reparatur: falls durch einen früheren fehlerhaften enableHistory ein kaputtes
    // Objekt (ohne common.type) existiert, hier die Definition sicher nachziehen.
    extendObject('javascript.0.' + heiztId, {
        type: 'state',
        common: { type: 'number', role: 'value', read: true, write: false, unit: '', name: 'TRV ' + t.name + ' heizt (1/0)' },
        native: {}
    });

    function update() {
        var rs = getState(t.id + '.running_state');
        var heizt = (rs && rs.val !== null && String(rs.val).toLowerCase() === 'heat') ? 1 : 0;
        setState('javascript.0.trv.' + t.raum + '.heizt', { val: heizt, ack: true });
    }

    // running_state kommt vom Gerät (ack:true) — auf jede Änderung reagieren
    on({ id: t.id + '.running_state', change: 'any' }, update);
    update();
});

log('TRV Heizkörper Script gestartet — ' + TRVS.length + ' Thermostat(e)');
