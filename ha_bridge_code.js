// HA BRIDGE publisher for HeishaMoNR (v1.5.7) - separate tab, does not touch ed's logic.
// Reads the flow's own settings objects (global, file storage) and publishes
// every value to MQTT, plus HA MQTT discovery configs once per key per bridge version
// (version-keyed seen map: a self-update keeps node context, so each release republishes once).
// Output 1: MQTT messages. Output 2: dashboard status (values count + timestamps).
// Requires MQTT discovery enabled in HA (it is, if HeishaMon entities auto-appeared).

const STATE_BASE = 'heishamon/nr';      // state topics: heishamon/nr/<key>
const DISC_BASE  = 'homeassistant/sensor/heishamon_nr'; // discovery topics
const VERSION = '1.5.8';

// Objects the flow persists (name = MQTT/HA prefix)
const OBJECTS = {
    rtc:   'F_RTC',
    ss:    'F_SS',
    ccc:   'F_CCC',
    solar: 'F_SOLAR',
    cool:  'F_COOL',
    pump:  'F_ReducePumpSpeed',
    nr_room:    'NightReductionRoomSetpoint',
    nr_water:   'NightReductionWaterTemp',
    sched_cond: 'Schedule_conditions'
};

// Scheduler rows: per-row fields of the 26.5.1 flow (state/toggle_item/action/hour/minutes/day/override/condition; topic only row 1). setpoint/target do not exist in 26.5.1 and are skipped when undefined.
const SCHED_SUFFIXES = ['state', 'toggle_item', 'action', 'setpoint', 'target',
                        'hour', 'minutes', 'day', 'override', 'topic', 'condition'];
for (let i = 1; i <= 10; i++) {
    for (const suf of SCHED_SUFFIXES) {
        OBJECTS['sched_' + i + '_' + suf] = 'Schedule_' + i + '_' + suf;
    }
}

// \"fast\" poll (60 s): keys that look like live state / triggers / limits
const FAST = /state|power|setpoint|active|on_off|limit/i;

// v1.5.5: explicit per-key discovery metadata [device_class, unit_of_measurement],
// replacing the v1.3.3 substring heuristics: nr.T_zone_1 and ~60 other keys had no
// class/unit at all, and the epoch keys (*_timestamp, DHW_last_at_*) were mistyped.
// Typing is a static property of the KEY, never of the current value (v1.5.1 lesson:
// value-dependent discovery fields race the deploy restart). Zonal families (rtc/ccc
// curve points) are expanded by fixed loops below - still one explicit entry per key.
const TEMP = ['temperature', '\u00b0C'];
const DEVMETA = {
    // live temperatures
    'nr.T_zone_1': TEMP, 'nr.T_zone_2': TEMP,
    'nr.TOP97_Heater_Start_Delta': TEMP, 'nr.TOP98_Heater_Stop_Delta': TEMP,
    'nr.DHW_threshold_lower': TEMP, 'nr.DHW_threshold_upper': TEMP,
    'nr.DHW_SP_HIGH': TEMP, 'nr.DHW_SP_LOW': TEMP,        // set only once DHW automation configures them
    'nr.Sterilization_Temp': TEMP,                       // idem: empty until the flow sets it
    'nr_room.NORMAL': TEMP, 'nr_room.LOW': TEMP,
    'nr_water.current_value': TEMP, 'nr_water.correction': TEMP,
    // eco/cooling (F_COOL)
    'cool.Temperature': TEMP,
    'cool.setpoint_requested': TEMP,
    'cool.manual_setpoint_lower_limit': TEMP,
    'cool.calculated_setpoint_lower_limit': TEMP,
    'cool.calculated_dew_point': TEMP,
    'cool.safety_margin': TEMP,
    'cool.RelativeHumidity': ['humidity', '%'],
    // SoftStart (F_SS): corrections in degrees C, delays/durations in seconds
    'ss.correction_value': TEMP, 'ss.correction_bandwidth': TEMP,
    'ss.upperlimit_correction': TEMP, 'ss.lowerlimit_correction': TEMP,
    'ss.phase_1_max_dT': TEMP,
    'ss.phase_1_delay_time': ['duration', 's'], 'ss.phase_2_delay_time': ['duration', 's'],
    'ss.phase_3_delay_time': ['duration', 's'], 'ss.phase_1_duration': ['duration', 's'],
    'ss.total_duration': ['duration', 's'], 'ss.QM_duration': ['duration', 's'],
    // heater delay (factory unit is minutes), solar (ed's flow: threshold is kW export, delay is minutes)
    'nr.TOP96_Heater_Delay_Time': ['duration', 'min'],
    'solar.delay_after_completion': ['duration', 'min'],
    'solar.threshold': ['power', 'kW'],
    'solar.dhw_sp_high': TEMP, 'solar.dhw_sp_low': TEMP,
    // timestamp keys: epoch-ms values, converted to ISO 8601 below (HA renders this class from ISO)
    'sched_cond.DHW_last_at_60C': ['timestamp'],
    'sched_cond.DHW_last_at_target_temperature': ['timestamp'],
    'cool.Temperature_timestamp': ['timestamp'],
    'cool.RelativeHumidity_timestamp': ['timestamp'],
    'nr.HAB_last_publish': ['timestamp']                  // v1.5.5 heartbeat (full snapshots only)
};
// RTC (F_RTC): zonal setpoint + curve corrections/limits + automation gate limits, all degrees C
for (const z of [1, 2]) {
    DEVMETA['rtc.z' + z + '.setpoint'] = TEMP;
    DEVMETA['rtc.z' + z + '.correction_value'] = TEMP;
    for (let t = 1; t <= 6; t++) DEVMETA['rtc.z' + z + '.t' + t + '_correction'] = TEMP;
    DEVMETA['rtc.z' + z + '.t7_correction_value'] = TEMP;
    for (let t = 1; t <= 7; t++) DEVMETA['rtc.z' + z + '.t' + t + '_limit'] = TEMP;
}
DEVMETA['rtc.automation_on_limit'] = TEMP;
DEVMETA['rtc.automation_off_limit'] = TEMP;
// CCC (F_CCC): outdoor/water curve points and setpoints, all degrees C
for (const z of [1, 2]) {
    DEVMETA['ccc.z' + z + '.setpoint'] = TEMP;
    DEVMETA['ccc.z' + z + '.SP_DIRECT_virt'] = TEMP;
    for (let t = 1; t <= 4; t++) {
        DEVMETA['ccc.z' + z + '.ot' + t] = TEMP;
        DEVMETA['ccc.z' + z + '.wt' + t] = TEMP;
    }
}
// schedule conditions (Schedule_conditions): room/outdoor temperature gates;
// condition_03 (range 0-500, live 300) is a different quantity and stays untyped
for (const c of [1, 2, 4, 5]) {
    DEVMETA['sched_cond.condition_0' + c + '.value'] = TEMP;
    DEVMETA['sched_cond.condition_0' + c + '.lowerlimit'] = TEMP;
    DEVMETA['sched_cond.condition_0' + c + '.upperlimit'] = TEMP;
}

// v1.5.5: config/readback slots that are structurally unset (verified 19 Dec 2026, Michael-approved):
// categorized as diagnostic but left ENABLED, so a value surfaces the moment the flow sets one.
const DIAGNOSTIC = new Set([
    'cool.override_safety', 'pump.ActiveMode', 'rtc.automation_target_zone',
    'solar.P1_type', 'solar.detection_method',
    'nr.Correction_1_RTC_on_off', 'nr.Correction_2_softstart_on_off',
    'nr.DHW_automation_delay', 'nr.DHW_SP_HIGH', 'nr.DHW_SP_LOW',
    'nr.F_stored_next_operating_mode', 'nr.HolidayMode', 'nr.PowerfulMode',
    'nr.Previous_Quiet_Mode_Level', 'nr.Quiet_Mode_Level', 'nr.Quietmode_on_off',
    'nr.Quietmode_time', 'nr.SetForceSterilization', 'nr.SolarFunction_active',
    'nr.Sterilization_Temp'
]);
for (let i = 1; i <= 10; i++) {
    DIAGNOSTIC.add('sched_' + i + '_action');
    for (let d = 0; d <= 7; d++) DIAGNOSTIC.add('sched_' + i + '_day.' + d);
    for (let c = 0; c <= 9; c++) DIAGNOSTIC.add('sched_' + i + '_condition.' + c);
}
for (let c = 1; c <= 9; c++) DIAGNOSTIC.add('sched_cond.condition_0' + c + '.type');

const fast = (msg.topic === 'fast');

// ---------- flatten ----------
function flatten(prefix, obj, out) {
    if (obj === null || obj === undefined) return out;
    if (typeof obj !== 'object') { out[prefix] = obj; return out; }
    for (const k of Object.keys(obj)) { if (k === 'chart') continue; flatten(prefix + '.' + k, obj[k], out); }
    return out;
}

const flat = {};

// Plain scalar globals (readback / runtime state, not in F_ objects).
// Missing ones are published as 'unset' so gaps (e.g. Quiet_Mode_Level) are visible.
const SCALARS = [
    'TOP97_Heater_Start_Delta',      // J-series: factory -3 (readback = proof)
    'TOP98_Heater_Stop_Delta',       // factory -1
    'TOP96_Heater_Delay_Time',      // factory 30 min
    'TOP94_Zones_State',
    'TOP99_Buffer_Installed',
    'T_zone_1', 'T_zone_2',
    'VirtualState',
    'Force_DHW_active',
    'F_stored_next_operating_mode',
    'DHW_automation_active', 'DHW_automation_delay', 'DHW_automation_state',
    'DHW_boost_state', 'DHW_threshold_lower', 'DHW_threshold_upper',
    'DHW_SP_HIGH', 'DHW_SP_LOW',
    'Quiet_Mode_Level', 'Quietmode_time', 'Quietmode_on_off', 'Previous_Quiet_Mode_Level',
    'PowerfulMode', 'HolidayMode',
    'Sterilization_active', 'Sterilization_Temp', 'SetForceSterilization',
    'SolarFunction_active',
    'Correction_0_WAR_on_off', 'Correction_1_RTC_on_off', 'Correction_2_softstart_on_off'
];
for (const s of SCALARS) {
    const v = (global.get(s, 'file') !== undefined) ? global.get(s, 'file') : global.get(s);
    // v1.5.5: empty string is Ed's "never set" marker too - publish 'unset' instead of an
    // empty retained payload (those rendered as HA 'unknown' and died on every HA restart).
    flat['nr.' + s] = (v === undefined || v === null || v === '') ? 'unset' : v;
}

for (const [prefix, varName] of Object.entries(OBJECTS)) {
    try {
        const o = global.get(varName, 'file');
        if (o !== undefined) flatten(prefix, o, flat);
    } catch (e) { /* object not initialised yet */ }
}

// bridge version visible in HA as sensor nr.HAB_version (no state_class: not a measurement)
flat['nr.HAB_version'] = VERSION;
// v1.5.5 heartbeat: last full-publish time, so a silent bridge is alertable in HA
if (!fast) flat['nr.HAB_last_publish'] = Date.now();

// v1.5.6: HA accepts a state on a measurement sensor only if float(payload) parses.
// Everything else ('unset', 'HEAT', 'Sunday', 'on'/'off') must publish as a plain sensor,
// otherwise HA rejects every state AND silently aborts the discovery config commit while
// the entity's cached payload is such a string (the v1.5.5 rollout failure mode).
function isNumericPayload(s) {
    if (typeof s !== 'string' || s === '' || s === 'unset') return false;
    const n = parseFloat(s);
    return !isNaN(n) && isFinite(n);
}

// ---------- publish ----------
// discovery config once per key per bridge VERSION - node context survives deploys
// (keyed by node id), so a plain 'seen' would block republish after a self-update.
// v1.5.6: the map stores the last-applied state_class decision per key ('measurement'
// or 'plain'), so a config also republishes exactly once on a numeric/string transition.
const seen = context.get('seen_v' + VERSION) || {};
const msgs = [];

for (const key of Object.keys(flat)) {
    const v = flat[key];
    if (v === null || v === undefined) continue;
    if (fast && !FAST.test(key)) continue;   // fast tick only publishes state-like keys

    const topic = STATE_BASE + '/' + key;
    const meta = DEVMETA[key];
    let payload = typeof v === 'object' ? JSON.stringify(v) : String(v);
    // v1.5.5: HA renders device_class timestamp from ISO 8601, not epoch ms
    if (meta && meta[0] === 'timestamp' && typeof v === 'number') payload = new Date(v).toISOString();
    if (payload === '') payload = 'unset';   // v1.5.5: no empty retained payloads

    // v1.5.7 sticky typing: 'measurement' only while the payload is numeric. A key
    // that is momentarily 'unset'/string at deploy publishes without state_class and regains
    // it on the first numeric value - no permanent strip (v1.5.1), no rejected states (v1.5.5).
    // v1.5.7: a numeric device_class (temperature etc) forces numeric states in HA even
    // WITHOUT state_class, so a plain config that keeps device_class still aborts the
    // discovery commit on 'unset' (3 stuck keys after the v1.5.6 deploy). device_class/unit
    // ride the same sticky decision; the timestamp class is exempt (ISO is its native format).
    const wantSc = (key !== 'nr.HAB_version' && typeof v !== 'object' && !(meta && meta[0] === 'timestamp') && isNumericPayload(payload)) ? 'measurement' : null;
    const wantMeta = !!(wantSc || !meta || meta[0] === 'timestamp');
    const decision = wantSc ? 'measurement' : (wantMeta ? 'plain' : 'nometa');

    // discovery config: once per key per bridge version, plus once per typing transition
    if (seen[key] !== decision) {
        seen[key] = decision;
        const uid = key.toLowerCase().replace(/[^a-z0-9]+/g, '_');
        const cfg = {
            name: 'NR ' + key,
            unique_id: 'heishamon_nr_' + uid,
            state_topic: topic,
            retain: true,
            device: {
                identifiers: ['heishamon_nr_flow'],
                name: 'HeishaMon NR Flow',
                manufacturer: 'HeishaMoNR bridge'
            }
        };
        // v1.5.6: state_class only for numeric payloads (wantSc above). Timestamp-class
        // sensors and nr.HAB_version never carry one (HA rejects the combination).
        if (wantSc) cfg.state_class = 'measurement';
        if (meta && wantMeta) {
            cfg.device_class = meta[0];
            if (meta[1]) cfg.unit_of_measurement = meta[1];
        }
        // v1.5.5: Michael-approved treatment for the structurally-unset readback slots
        if (DIAGNOSTIC.has(key)) cfg.entity_category = 'diagnostic';
        msgs.push({
            topic: DISC_BASE + '/' + uid + '/config',
            payload: JSON.stringify(cfg),
            retain: true, qos: 1
        });
    }
    msgs.push({ topic: topic, payload: payload, retain: true, qos: 0 });
}

context.set('seen_v' + VERSION, seen);

// ---------- dashboard status (v1.3.3, output 2) ----------
const nState = msgs.filter(m => String(m.topic).indexOf('/config') === -1).length;
const now = new Date();
const pad = (x) => String(x).padStart(2, '0');
const at = pad(now.getHours()) + ':' + pad(now.getMinutes()) + ':' + pad(now.getSeconds());
const stats = global.get('HAB_stats') || {};
if (fast) { stats.fast = { n: nState, at: at }; } else { stats.full = { n: nState, at: at }; }
global.set('HAB_stats', stats);

return [msgs, { payload: stats }];
