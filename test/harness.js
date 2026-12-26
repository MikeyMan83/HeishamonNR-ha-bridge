// Test harness for the HA Bridge (committed like HeishamonNR-update-tab's test/harness.js).
// Runs the REAL func code from ha-bridge-flow.json against mocked Node-RED globals.
// Structure/style asserts pin the update-tab-aligned wording and layout (v1.3.2).
// Usage: node test/harness.js
const fs = require('fs');
const path = require('path');
const ROOT = path.join(__dirname, '..');
const flowText = fs.readFileSync(path.join(ROOT, 'ha-bridge-flow.json'), 'utf8');
const flow = JSON.parse(flowText);
const vjson = JSON.parse(fs.readFileSync(path.join(ROOT, 'version.json'), 'utf8'));
const byid = Object.fromEntries(flow.map(n => [n.id, n]));

let pass = 0, fail = 0;
function ok(cond, name, extra) {
  if (cond) { pass++; console.log('  PASS', name); }
  else { fail++; console.log('  FAIL', name, extra !== undefined ? JSON.stringify(extra).slice(0, 300) : ''); }
}
function section(name) { console.log('\n== ' + name + ' =='); }

// Runs a flow function node in a mocked Node-RED function environment.
// Context (context store) persists per node id across runs; globals live in a file store.
function makeRunner(seedFlowFile) {
  const ctxStore = {};   // per-node context
  const flowFile = seedFlowFile || {}; // v1.5.4: FLOW file context, shared across the nodes of one flow
  const flowMem = {};               // v1.5.4: FLOW memory context
  const globalFile = {}; // global context, file store
  const globalDefault = {};
  const envVars = {};
  global.set = (k, v) => { if (v === undefined) { delete globalDefault[k]; } else { globalDefault[k] = v; } };
  const run = (id, msg) => {
    const n = byid[id];
    if (!n || typeof n.func !== 'string') throw new Error('no func node ' + id);
    const node = { status: () => {}, log: () => {}, warn: () => {}, error: () => {} };
    const context = { // v1.5.0: store-aware, so 'file' context is provably used
      get: (k, store) => { const s = ctxStore[id] = ctxStore[id] || {}; return store === 'file' ? (s.__file || {})[k] : s[k]; },
      set: (k, v, store) => { const s = ctxStore[id] = ctxStore[id] || {}; if (store === 'file') { s.__file = s.__file || {}; s.__file[k] = v; } else s[k] = v; }
    };
    const global = {
      get: (k, store) => (store === 'file' ? globalFile[k] : (globalFile[k] !== undefined ? globalFile[k] : globalDefault[k])),
      set: (k, v) => { if (v === undefined) { delete globalDefault[k]; } else { globalDefault[k] = v; } },
      keys: () => Object.keys(globalDefault)
    };
    const env = { get: (k) => envVars[k] };
    const flow = { // v1.5.4: store-aware flow context (shared across nodes, unlike the private node context)
      get: (k, store) => (store === 'file' ? flowFile[k] : flowMem[k]),
      set: (k, v, store) => { if (store === 'file') flowFile[k] = v; else flowMem[k] = v; }
    };
    const fn = new Function('node', 'context', 'flow', 'global', 'env', 'msg', n.func + '\n');
    return fn(node, context, flow, global, env, msg);
  };
  return { run, globalFile, globalDefault, envVars, ctxStore, flowFile };
}

// ---------------- S1: structure, version sync, wording style (update-tab alignment) ----------------
section('S1 v1.5.8: structure, version sync, retired update group');
{
  ok(flow.length === 17, 'node count is 17 (v1.5.4: the update group retired)', flow.length);
  ok(flow.every(n => String(n.id).indexOf('habridge.') === 0), 'every id is habridge-prefixed (merge safety)');
  ok(new Set(flow.map(n => n.id)).size === flow.length, 'ids unique');
  ok(flow.find(n => n.id === 'habridge.func').func === require('fs').readFileSync(__dirname + '/../ha_bridge_code.js', 'utf8'), 'publisher func is byte-identical to ha_bridge_code.js');
  ok(!/[^\x00-\x7F]/.test(flowText), 'flow file is pure ASCII (no em dashes lurking as \\u escapes)');
  ok(flowText.endsWith('\n') && !flowText.endsWith('\n\n'), 'exactly one trailing newline');
  const tabNode = flow.find(n => n.type === 'tab');
  const infoM = String(tabNode.info).match(/v(\d+\.\d+\.\d+)/);
  ok(infoM && infoM[1] === vjson.version && vjson.version === '1.5.8', 'tab info version === version.json === 1.5.8', { info: infoM && infoM[1], vj: vjson.version });
  ok(String(byid['habridge.verfn'].func).includes("const VERSION = '1.5.8'") && String(byid['habridge.brain'].func).includes("const VERSION = '1.5.8'") && String(byid['habridge.func'].func).includes("VERSION = '1.5.8'"), 'all three VERSION consts are 1.5.8');

  // v1.5.4: the update group is gone from the dashboard
  const RETIRED = ['habridge.btn.check', 'habridge.btn.update', 'habridge.btn.rollback', 'habridge.ui.github', 'habridge.dash.g.update'];
  ok(RETIRED.every(id => !byid[id]), 'v1.5.4: the update group nodes are retired (check/update/rollback buttons, Update status field, group)');
  ok(flow.filter(n => n.type === 'ui_button').length === 0, 'v1.5.4: zero ui_button nodes on the tab');
  for (const n of flow) (n.wires || []).forEach(w => w.forEach(t => ok(RETIRED.indexOf(t) === -1, 'v1.5.4: no wire points at a retired node (' + n.id + ' -> ' + t + ')')));
  const br = byid['habridge.brain'], vf = byid['habridge.verfn'];
  ok(br.outputs === 3 && Array.isArray(br.wires[2]) && br.wires[2].length === 0, 'v1.5.4: brain out2 (retired Update status) stays present but unwired');
  ok(vf.outputs === 2 && Array.isArray(vf.wires[1]) && vf.wires[1].length === 0, 'v1.5.4: verfn out1 (retired Update status) stays present but unwired');
  ok(String(br.func).includes("msg.payload === 'check' || msg.payload === 'update'"), 'v1.5.4: the brain still accepts check and update presses (machine contract; the Flow manager sends { payload: \'update\' })');
  const fm = makeRunner();
  const fmRun = fm.run('habridge.brain', { payload: 'update' });
  ok(fmRun[0] && fmRun[0].url === 'https://api.github.com/repos/MikeyMan83/HeishamonNR-ha-bridge/contents/version.json' && fmRun[0].method === 'GET', 'v1.5.4: an update press (the Flow manager row button) fetches version.json - the FM contract works without the retired button');
  const groups = flow.filter(n => n.type === 'ui_group');
  const gnames = groups.map(g => g.name + ':' + g.order).sort().join('|');
  ok(groups.length === 1 && gnames === 'Status:1', 'v1.5.4: one dashboard group left (Status, order 1)', gnames);
  ok(Number(groups[0].width) === 12, 'v1.5.4: the Status group goes full width (12 units)');
  const texts = ['habridge.ui.version', 'habridge.ui.val', 'habridge.ui.times'].map(id => byid[id]);
  ok(texts.every(t => t.width === 6 && t.height === 2 && t.layout === 'col-left' && t.format === '{{msg.payload}}'), 'the three status fields share the update-tab widget style (6 units, 2 rows, left-aligned)');
  const stale = /GitHub: v|Running: v|\(update!\)|\(up to date\)|HA Bridge: |Published: /;
  const hits = [];
  for (const n of flow) {
    for (const f of ['name', 'label', 'tooltip', 'info']) if (typeof n[f] === 'string' && stale.test(n[f])) hits.push(n.id + '.' + f);
    if (typeof n.func === 'string') n.func.split('\n').forEach(L => { if (stale.test(L)) hits.push(n.id + '.func: ' + L.trim().slice(0, 80)); });
  }
  ok(hits.length === 0, 'no stale shorthand vocabulary left in user-visible strings or funcs', hits);
  ok(!String(br.func).includes('[Update from GitHub]') && !String(br.func).includes('[Rollback last update]') && !String(br.func).includes('[Check for updates]'), 'v1.5.4: sentence templates no longer name the retired buttons');

  // boot restore (v1.5.4: FLOW-scoped lastUpdate)
  const r = makeRunner();
  const vb = r.run('habridge.verfn', { payload: 'boot' });
  ok(Array.isArray(vb) && vb[0].payload === 'Running bridge version ' + vjson.version + '.', 'boot sentence template mirrors the update tab ("Running <thing> version <X>.")');
  ok(Array.isArray(vb) && vb[1].payload === 'No self-update recorded on this instance yet.', 'boot without a stored outcome shows the neutral status line (v1.5.0)');
  const rv = makeRunner();
  rv.flowFile.lastUpdate = { status: 'ok: running ' + vjson.version, at: '2026-12-10T12:00:00.000Z' };
  const vv = rv.run('habridge.verfn', { payload: 'boot' });
  ok(vv[1].payload === 'Last update 2026-12-10T12:00:00.000Z: ok: running ' + vjson.version, 'v1.5.4: boot restores the persisted outcome from the FLOW store (the brain writes there now)', vv[1] && vv[1].payload);
  const rn = makeRunner();
  rn.ctxStore['habridge.verfn'] = { __file: { lastUpdate: { status: 'node-scope poison', at: '2026-12-10T12:00:00.000Z' } } };
  const vn = rn.run('habridge.verfn', { payload: 'boot' });
  ok(vn[1].payload === 'No self-update recorded on this instance yet.', 'v1.5.4 regression: verfn no longer reads its own (private, always-empty) node context - the pre-1.5.4 dead scope', vn[1] && vn[1].payload);

  // v1.5.8: boot verification of self-updates (NR-Somfy v0.7.15 pattern)
  const bfn = String(br.func);
  const mIdx = bfn.indexOf("flow.set('lastUpdate', { status: 'deploying ' + st.latest.version");
  const pIdx = bfn.indexOf("req('POST', adminBase + '/flows', postBody, h, 'deploy')");
  ok(mIdx !== -1 && pIdx !== -1 && mIdx < pIdx,
    'v1.5.8: the brain must write the deploying marker BEFORE the deploy POST (a successful deploy restarts the flows before the outcome write can land)');
  ok(String(vf.func).includes("indexOf('deploying ') === 0"),
    'v1.5.8: the boot verfn must recognize a deploying marker and turn it into a verdict');
  const rDm = makeRunner();
  rDm.flowFile.lastUpdate = { status: 'deploying ' + vjson.version, at: '2026-12-26T07:00:00.000Z' };
  const vDm = rDm.run('habridge.verfn', { payload: 'boot' });
  ok(vDm[1].payload === 'Last update 2026-12-26T07:00:00.000Z: ok, running ' + vjson.version + ' (verified at boot).',
    'v1.5.8: a deploying marker matching this file becomes the verified-at-boot verdict', vDm[1] && vDm[1].payload);
  ok(rDm.flowFile.lastUpdate.status === 'ok: running ' + vjson.version + ' (verified at boot)' && rDm.flowFile.lastUpdate.version === vjson.version,
    'v1.5.8: the verified verdict is persisted to the FLOW file store (it reports once, like every other outcome)', rDm.flowFile.lastUpdate);
  const rDx = makeRunner();
  rDx.flowFile.lastUpdate = { status: 'deploying 9.9.9', at: '2026-12-26T07:00:00.000Z' };
  const vDx = rDx.run('habridge.verfn', { payload: 'boot' });
  ok(vDx[1].payload === 'Last update 2026-12-26T07:00:00.000Z: did NOT complete (target 9.9.9, this file still runs ' + vjson.version + ').',
    'v1.5.8: a deploying marker for another version reports the incomplete deploy', vDx[1] && vDx[1].payload);
  ok(rDx.flowFile.lastUpdate.status === 'failed: deploy of 9.9.9 did not complete',
    'v1.5.8: the incomplete-deploy verdict is persisted', rDx.flowFile.lastUpdate);

  ok(Number(byid['habridge.http'].timeout) === 60, 'http node carries a 60s timeout (v1.5.0)');
}

// ---------------- S2: publisher (real func, mocked store) ----------------
section('S2 publisher: flatten, discovery once, fast filter, unset scalars, stats');
{
  const r = makeRunner();
  r.globalFile['F_RTC'] = { automation_on_limit: 1.0, ladder: { z1_t4: -0.1 } };
  r.globalFile['F_CCC'] = { abc: 1 };
  r.globalFile['TOP97_Heater_Start_Delta'] = -3;
  // Quiet_Mode_Level deliberately absent -> 'unset'
  const out1 = r.run('habridge.func', { topic: 'full' });
  const msgs = out1[0];
  ok(Array.isArray(msgs) && msgs.length > 0, 'publisher returns MQTT messages');
  const configs = msgs.filter(m => String(m.topic).indexOf('/config') !== -1);
  ok(configs.length === 36, 'configs sent on first run: registered sensors + flattened store leaves + nr.HAB_version + heartbeat (36)', configs.length);
  const cfgOf = uid => { const c = configs.find(m => m.topic === 'homeassistant/sensor/heishamon_nr/' + uid + '/config'); return c ? JSON.parse(c.payload) : null; };
  ok(!!cfgOf('nr_hab_version') && cfgOf('nr_hab_version').state_topic === 'heishamon/nr/nr.HAB_version' && !('state_class' in cfgOf('nr_hab_version')), 'bridge version published to HA as sensor nr.HAB_version (no state_class - not a measurement)');
  ok(msgs.some(m => m.topic === 'heishamon/nr/nr.HAB_version' && m.payload === vjson.version), 'bridge version state published with the version value');
  ok(cfgOf('rtc_automation_on_limit') && cfgOf('rtc_automation_on_limit').state_class === 'measurement' && cfgOf('rtc_automation_on_limit').device_class === 'temperature' && cfgOf('rtc_automation_on_limit').unit_of_measurement === '\u00b0C', 'v1.5.5: rtc automation gate limit is explicitly typed temperature + C (was untyped under the substring heuristics)');
  ok(cfgOf('nr_top97_heater_start_delta') && cfgOf('nr_top97_heater_start_delta').state_class === 'measurement' && cfgOf('nr_top97_heater_start_delta').device_class === 'temperature' && cfgOf('nr_top97_heater_start_delta').unit_of_measurement === '\u00b0C', 'temperature key (Delta): device_class=temperature + unit C + state_class');
  ok(cfgOf('nr_quiet_mode_level') && !('state_class' in cfgOf('nr_quiet_mode_level')) && !('device_class' in cfgOf('nr_quiet_mode_level')) && cfgOf('nr_quiet_mode_level').entity_category === 'diagnostic', 'v1.5.6: an unset scalar publishes a PLAIN sensor (no state_class) with the diagnostic category - HA no longer rejects the state nor aborts the config commit');
  const pubFunc = String(byid['habridge.func'].func);
  ok(pubFunc.includes('isNumericPayload') && pubFunc.includes("key !== 'nr.HAB_version'") && pubFunc.includes("typeof v !== 'object'"), 'v1.5.6 source: state_class decided per key by isNumericPayload (HAB_version + object values excluded)');
  const hasRtc = msgs.find(m => m.topic === 'heishamon/nr/rtc.automation_on_limit');
  ok(hasRtc && hasRtc.payload === '1' || (hasRtc && hasRtc.payload === '1.0'), 'nested object flattened to dotted key', hasRtc && hasRtc.payload);
  ok(msgs.some(m => m.topic === 'heishamon/nr/ccc.abc' && m.payload === '1'), 'F_CCC published');
  ok(msgs.some(m => m.topic === 'heishamon/nr/nr.TOP97_Heater_Start_Delta' && m.payload === '-3'), 'scalar readback published');
  ok(msgs.some(m => m.topic === 'heishamon/nr/nr.Quiet_Mode_Level' && m.payload === 'unset'), 'missing watched scalar publishes as "unset"');
  const out2 = r.run('habridge.func', { topic: 'fast' });
  ok(!out2[0].some(m => m.topic === 'heishamon/nr/ccc.abc'), 'fast tick skips non-state-like keys (ccc.abc)');
  ok(out2[0].some(m => m.topic === 'heishamon/nr/rtc.automation_on_limit'), 'fast tick publishes state-like keys (rtc.automation_on_limit)');
  ok(out2[0].filter(m => String(m.topic).indexOf('/config') !== -1).length === 0, 'discovery configs only once per bridge version (seen map is version-keyed)');
  ok(String(byid['habridge.func'].func).includes("context.get('seen_v' + VERSION)") && String(byid['habridge.func'].func).includes("context.set('seen_v' + VERSION, seen)"), 'seen map is version-keyed (seen_v<VERSION>) so a self-update republishes discovery once');
  ok(out2[1] && out2[1].payload && out2[1].payload.fast && out2[1].payload.fast.n > 0, 'stats output carries the fast tick count');
  // v1.5.5 heartbeat: discovered + published on the full snapshot, absent on fast ticks
  ok(!!cfgOf('nr_hab_last_publish') && cfgOf('nr_hab_last_publish').device_class === 'timestamp' && !('state_class' in cfgOf('nr_hab_last_publish')), 'v1.5.5: heartbeat discovered as device_class timestamp, no state_class (HA rejects the combo)');
  const hb = msgs.find(m => m.topic === 'heishamon/nr/nr.HAB_last_publish');
  ok(hb && !isNaN(Date.parse(hb.payload)), 'v1.5.5: heartbeat state published as an ISO 8601 timestamp on the full snapshot', hb && hb.payload);
  ok(!out2[0].some(m => m.topic === 'heishamon/nr/nr.HAB_last_publish'), 'v1.5.5: heartbeat is NOT published on fast ticks (10-min full snapshot cadence)');
}

// ---------------- S2b: v1.5.5 explicit discovery metadata ----------------
section('S2b v1.5.5 metadata: per-key typing, ISO timestamps, empty-string fix, diagnostic slots');
{
  const r = makeRunner();
  r.globalFile['F_RTC'] = { automation_on_limit: 1.0, ladder: { z1_t4: -0.1 } };
  r.globalFile['F_CCC'] = { abc: 1 };
  r.globalFile['F_COOL'] = { Temperature: 19.7, RelativeHumidity: 50, Temperature_timestamp: 1797661021180, RelativeHumidity_timestamp: 1797661021187 };
  r.globalFile['F_SS'] = { phase_1_delay_time: 15, correction_value: 0 };
  r.globalFile['F_SOLAR'] = { threshold: -3.5, delay_after_completion: 10 };
  r.globalFile['Schedule_1_action'] = '';
  r.globalFile['Schedule_1_hour'] = 13;
  r.globalFile['Schedule_1_day'] = { 0: false };
  r.globalFile['Schedule_conditions'] = { condition_01: { type: '', value: 22, lowerlimit: 0, upperlimit: 40 }, DHW_last_at_60C: 1797160830786 };
  r.globalFile['T_zone_1'] = 19.69;
  const out = r.run('habridge.func', { topic: 'full' });
  const msgs = out[0];
  const configs = msgs.filter(m => String(m.topic).indexOf('/config') !== -1);
  ok(configs.length === 52, 'fixture publishes 52 discovery configs (scalars 31 + version + heartbeat + object leaves)', configs.length);
  const cfgOf = uid => { const c = configs.find(m => m.topic === 'homeassistant/sensor/heishamon_nr/' + uid + '/config'); return c ? JSON.parse(c.payload) : null; };
  const stOf = key => { const m = msgs.find(x => x.topic === 'heishamon/nr/' + key); return m ? m.payload : null; };
  // the acceptance keys: explicit typing instead of substring heuristics
  ok(cfgOf('nr_t_zone_1') && cfgOf('nr_t_zone_1').device_class === 'temperature' && cfgOf('nr_t_zone_1').unit_of_measurement === '\u00b0C' && cfgOf('nr_t_zone_1').state_class === 'measurement', 'nr.T_zone_1: temperature + C + state_class (the v1.5.5 headline fix)');
  ok(cfgOf('cool_temperature') && cfgOf('cool_temperature').device_class === 'temperature' && cfgOf('cool_relativehumidity') && cfgOf('cool_relativehumidity').device_class === 'humidity' && cfgOf('cool_relativehumidity').unit_of_measurement === '%', 'cool: temperature typed, humidity typed with %');
  ok(cfgOf('ss_phase_1_delay_time') && cfgOf('ss_phase_1_delay_time').device_class === 'duration' && cfgOf('ss_phase_1_delay_time').unit_of_measurement === 's' && cfgOf('ss_correction_value') && cfgOf('ss_correction_value').device_class === 'temperature', 'ss: delay/duration in s, correction in C');
  ok(cfgOf('solar_threshold') && cfgOf('solar_threshold').device_class === 'power' && cfgOf('solar_threshold').unit_of_measurement === 'kW' && cfgOf('solar_delay_after_completion') && cfgOf('solar_delay_after_completion').device_class === 'duration' && cfgOf('solar_delay_after_completion').unit_of_measurement === 'min', 'solar: threshold is power kW (Ed: kW export), delay_after_completion is duration min (Ed: * 60 * 1000)');
  ok(cfgOf('nr_top96_heater_delay_time') && !('device_class' in cfgOf('nr_top96_heater_delay_time')), 'TOP96 heater delay: untyped while unset (v1.5.7: duration + min return with the first real value)');
  ok(cfgOf('sched_cond_condition_01_value') && cfgOf('sched_cond_condition_01_value').device_class === 'temperature' && cfgOf('sched_cond_condition_01_lowerlimit') && cfgOf('sched_cond_condition_01_lowerlimit').device_class === 'temperature', 'schedule condition 01 value/limits: temperature');
  ok(cfgOf('ccc_abc') && !('device_class' in cfgOf('ccc_abc')) && cfgOf('ccc_abc').state_class === 'measurement', 'unknown-semantics keys stay untyped (ccc.abc)');
  // epoch keys become device_class timestamp with ISO payloads
  ok(cfgOf('sched_cond_dhw_last_at_60c') && cfgOf('sched_cond_dhw_last_at_60c').device_class === 'timestamp' && !('state_class' in cfgOf('sched_cond_dhw_last_at_60c')), 'DHW_last_at_60C: timestamp, no state_class');
  ok(cfgOf('cool_temperature_timestamp') && cfgOf('cool_temperature_timestamp').device_class === 'timestamp', 'cool.Temperature_timestamp: retyped from temperature to timestamp');
  ok(stOf('sched_cond.DHW_last_at_60C') === new Date(1797160830786).toISOString() && stOf('cool.Temperature_timestamp') === new Date(1797661021180).toISOString(), 'epoch-ms payloads published as ISO 8601', { a: stOf('sched_cond.DHW_last_at_60C'), b: stOf('cool.Temperature_timestamp') });
  // empty-string fix: no empty retained payloads
  ok(stOf('sched_1_action') === 'unset' && stOf('sched_cond.condition_01.type') === 'unset', 'empty-string globals publish "unset" instead of an empty retained payload (HA rendered those as unknown)');
  ok(stOf('sched_1_hour') === '13' && stOf('sched_1_day.0') === 'false', 'set scheduler values keep publishing their real value');
  // diagnostic slots (Michael-approved): categorized, still enabled
  ok(cfgOf('sched_1_action') && cfgOf('sched_1_action').entity_category === 'diagnostic' && !('entity_category' in cfgOf('sched_1_hour')), 'scheduler action/day/condition slots are diagnostic; hour/minutes/state are not');
  ok(cfgOf('sched_cond_condition_01_type') && cfgOf('sched_cond_condition_01_type').entity_category === 'diagnostic', 'sched_cond condition types are diagnostic');
  ok(cfgOf('nr_dhw_sp_high') && cfgOf('nr_dhw_sp_high').entity_category === 'diagnostic' && !('device_class' in cfgOf('nr_dhw_sp_high')), 'DHW_SP_HIGH: diagnostic while unset and untyped (v1.5.7: temperature + C return with the first real value)');
  ok(!cfgOf('nr_hab_version').entity_category, 'version sensor stays a primary entity');
}

// ---------------- S2c: sticky typing (v1.5.6 state_class, v1.5.7 device_class) ----------------
section('S2c sticky typing: string states publish untyped, numeric regains measurement + device_class');
{
  const cfgs = out => out[0].filter(m => String(m.topic).indexOf('/config') !== -1);
  const cfgIn = (configs, uid) => { const c = configs.find(m => m.topic === 'homeassistant/sensor/heishamon_nr/' + uid + '/config'); return c ? JSON.parse(c.payload) : null; };
  // deploy-time state = the v1.5.5 rollout failure mode: string payloads cached everywhere
  const r = makeRunner();
  r.globalFile['F_RTC'] = { automation_on_limit: 1.0 };
  r.globalFile['F_COOL'] = { Temperature: 19.7 };
  r.globalFile['F_ReducePumpSpeed'] = { ActiveMode: 'HEAT' };
  r.globalFile['F_SS'] = { correction_bandwidth: '' };
  r.globalFile['T_zone_1'] = 'unset';
  const out1 = r.run('habridge.func', { topic: 'full' });
  const c1 = cfgs(out1);
  const t1 = cfgIn(c1, 'nr_t_zone_1');
  ok(t1 && !('state_class' in t1) && !('device_class' in t1) && !('unit_of_measurement' in t1), 'v1.5.7: a string-valued key publishes an UNTYPED config (keeping device_class still aborted the commit: HA forces numeric for a class like temperature)', t1);
  const st1 = out1[0].find(m => m.topic === 'heishamon/nr/nr.T_zone_1');
  ok(st1 && st1.payload === 'unset', 'the string state itself still publishes (HA only rejects it on measurement sensors)');
  const p1 = cfgIn(c1, 'pump_activemode');
  ok(p1 && !('state_class' in p1) && !('device_class' in p1) && p1.entity_category === 'diagnostic', 'enum state (HEAT): plain + diagnostic, untyped');
  const cb1 = cfgIn(c1, 'ss_correction_bandwidth');
  ok(cb1 && !('state_class' in cb1) && !('device_class' in cb1), 'empty-string correction_bandwidth: untyped config (typed plain was the stuck-unknown class)');
  const co1 = cfgIn(c1, 'cool_temperature');
  ok(co1 && co1.state_class === 'measurement' && co1.device_class === 'temperature', 'numeric keys keep state_class measurement in the very same run');
  // steady state: nothing republished
  const out2 = r.run('habridge.func', { topic: 'full' });
  ok(cfgs(out2).length === 0, 'steady state: no config republish (the seen map stores the decision, not just a flag)', cfgs(out2).map(m => m.topic));
  // the real value arrives: exactly one config, regaining measurement
  r.globalFile['T_zone_1'] = 19.69;
  const out3 = r.run('habridge.func', { topic: 'full' });
  const c3 = cfgs(out3);
  ok(c3.length === 1, 'numeric transition republishes exactly one config', c3.map(m => m.topic));
  const t3 = cfgIn(c3, 'nr_t_zone_1');
  ok(t3 && t3.state_class === 'measurement' && t3.device_class === 'temperature' && t3.unit_of_measurement === '\u00b0C', 'the key regains state_class measurement on its first numeric value (no permanent v1.5.1 strip)', t3);
  const out4 = r.run('habridge.func', { topic: 'full' });
  ok(cfgs(out4).length === 0, 'steady state again after the transition');
  // back to a string: exactly one config, returning to plain
  r.globalFile['T_zone_1'] = '';
  const out5 = r.run('habridge.func', { topic: 'full' });
  const c5 = cfgs(out5);
  ok(c5.length === 1, 'string transition republishes exactly one config', c5.map(m => m.topic));
  const t5 = cfgIn(c5, 'nr_t_zone_1');
  ok(t5 && !('state_class' in t5) && !('device_class' in t5), 'the key returns to an untyped sensor when the value becomes a string again', t5);
  const st5 = out5[0].find(m => m.topic === 'heishamon/nr/nr.T_zone_1');
  ok(st5 && st5.payload === 'unset', 'empty-string global publishes unset again (state round trip intact)');
}

// ---------------- S2d: v1.5.7 sticky device_class ----------------
section('S2d v1.5.7: non-numeric payloads drop the numeric device_class; timestamp class exempt');
{
  const cfgs = out => out[0].filter(m => String(m.topic).indexOf('/config') !== -1);
  const cfgIn = (configs, uid) => { const c = configs.find(m => m.topic === 'homeassistant/sensor/heishamon_nr/' + uid + '/config'); return c ? JSON.parse(c.payload) : null; };
  // the live 22 Dec deploy failure mode: structurally-unset slots with temperature meta
  const r = makeRunner();
  r.globalFile['DHW_SP_HIGH'] = '';
  r.globalFile['Schedule_conditions'] = { DHW_last_at_60C: 1763000000000 };
  const out1 = r.run('habridge.func', { topic: 'full' });
  const c1 = cfgs(out1);
  const hp1 = cfgIn(c1, 'nr_dhw_sp_high');
  ok(hp1 && !('state_class' in hp1) && !('device_class' in hp1) && !('unit_of_measurement' in hp1) && hp1.entity_category === 'diagnostic', 'v1.5.7: an unset temperature slot publishes UNTYPED (v1.5.6 kept device_class and its commit aborted: 3 entities stuck on unknown)', hp1);
  const st1 = out1[0].find(m => m.topic === 'heishamon/nr/nr.DHW_SP_HIGH');
  ok(st1 && st1.payload === 'unset', 'the unset slot still publishes its state (now accepted by HA)');
  const sp1 = cfgIn(c1, 'nr_sterilization_temp');
  ok(sp1 && !('device_class' in sp1) && sp1.entity_category === 'diagnostic', 'second stuck key from the live deploy behaves the same');
  const ts1 = cfgIn(c1, 'sched_cond_dhw_last_at_60c');
  ok(ts1 && ts1.device_class === 'timestamp' && !('state_class' in ts1), 'timestamp keys keep their device_class (ISO strings are native there)');
  const iso1 = out1[0].find(m => m.topic === 'heishamon/nr/sched_cond.DHW_last_at_60C');
  ok(iso1 && !isNaN(Date.parse(iso1.payload)), 'the epoch value publishes as ISO 8601 for the timestamp class');
  // the real value arrives: exactly one config, regaining the full typing
  r.globalFile['DHW_SP_HIGH'] = 55;
  const out2 = r.run('habridge.func', { topic: 'full' });
  const c2 = cfgs(out2);
  ok(c2.length === 1, 'numeric transition republishes exactly one config', c2.map(m => m.topic));
  const hp2 = cfgIn(c2, 'nr_dhw_sp_high');
  ok(hp2 && hp2.state_class === 'measurement' && hp2.device_class === 'temperature' && hp2.unit_of_measurement === '\u00b0C' && hp2.entity_category === 'diagnostic', 'the unset slot self-heals to a fully typed measurement sensor on its first real value', hp2);
  const out3 = r.run('habridge.func', { topic: 'full' });
  ok(cfgs(out3).length === 0, 'steady state again after the self-heal');
}

// ---------------- S3: status view builder ----------------
section('S3 status view builder: Values and Last publish wording');
{
  const r = makeRunner();
  const o1 = r.run('habridge.status', { payload: { full: { n: 245, at: '10:00:15' } } });
  ok(o1[0] && o1[0].payload === '245 (full)', 'full snapshot count, no "Published:" label repetition', o1[0] && o1[0].payload);
  ok(o1[1] && o1[1].payload === 'Last publish: full 10:00:15 (245)', 'last publish line', o1[1] && o1[1].payload);
  const o2 = r.run('habridge.status', { payload: { fast: { n: 18, at: '10:00:05' }, full: { n: 245, at: '10:00:15' } } });
  ok(o2[0] && o2[0].payload === '245 (full)', 'Values prefers the full count');
  ok(o2[1] && o2[1].payload === 'Last publish: fast 10:00:05 (18) | full 10:00:15 (245)', 'last publish shows fast and full', o2[1] && o2[1].payload);
  const o3 = r.run('habridge.status', { payload: {} });
  ok(o3[0] && o3[0].payload === 'Waiting for the first publish...', 'empty state wording');
}

// ---------------- S4: updater (real brain func, mocked phases) ----------------
section('S4 updater: sentence templates, validation, merge, broker rescue, deploy texts');
{
  const r = makeRunner();
  const RAWVJ = 'https://raw.githubusercontent.com/MikeyMan83/HeishamonNR-ha-bridge/main/version.json';
  const RAWFLOW = 'https://raw.githubusercontent.com/MikeyMan83/HeishamonNR-ha-bridge/main/ha-bridge-flow.json';
  // button -> fetch version.json
  const c = r.run('habridge.brain', { payload: 'check' });
  ok(c && c[0] && c[0].url === 'https://api.github.com/repos/MikeyMan83/HeishamonNR-ha-bridge/contents/version.json' && c[0].method === 'GET' && c[0].headers['Cache-Control'] === 'no-cache', 'the retired check dispatch still fetches version.json read-only via the GitHub contents API (machine contract; FM does its own checks)', c && c[0] && c[0].url);
  ok(c[1] === null && c[2] === null, 'check phase itself displays nothing yet');
  // newer version found
  const v = r.run('habridge.brain', { habPhase: 'ver', statusCode: 200, payload: { version: '1.6.0', flowUrl: RAWFLOW } });
  ok(v[0] === null && v[1] && v[1].payload === 'Bridge update available: 1.6.0. Install it from the Flow manager tab.' && v[1].topic === 'HA Bridge', 'v1.5.4: update available names the Flow manager, not the retired button (toast titled HA Bridge)', v[1] && v[1].payload);
  ok(v[2] && v[2].payload === v[1].payload && v[2].topic === undefined, 'check result identical on the Update status field (no diverging formats)');
  // up to date via a CHECK press (stays read-only, v1.5.3)
  const c2 = r.run('habridge.brain', { payload: 'check' });
  const v2 = r.run('habridge.brain', { habPhase: 'ver', statusCode: 200, payload: { version: vjson.version, flowUrl: RAWFLOW } });
  ok(v2[0] === null && v2[1] && v2[1].payload === 'Up to date (' + vjson.version + ').' && v2[2].payload === v2[1].payload, 'up to date (check press): short confirmation, same on both surfaces, nothing downloaded', v2[1] && v2[1].payload);
  // v1.5.3: an UPDATE press with an equal remote version is a forced redeploy (Re-install)
  const vEq = r.run('habridge.brain', { habPhase: 'ver', statusCode: 200, payload: { version: vjson.version, flowUrl: RAWFLOW } });
  ok(vEq[0] && vEq[0].method === 'GET' && vEq[0].url.indexOf(RAWFLOW) === 0 && vEq[1] === null, 'v1.5.3 re-install: equal version still downloads the flow (update press is an explicit command)', vEq[0] && vEq[0].url);
  ok(vEq[2] && vEq[2].payload === 'Already on ' + vjson.version + ' - re-applying from GitHub anyway...', 'v1.5.3 re-install: status sentence on the Update status field', vEq[2] && vEq[2].payload);
  // error sentence
  const v3 = r.run('habridge.brain', { habPhase: 'ver', statusCode: 404, payload: 'Not Found' });
  ok(v3[0] === null && v3[1] && v3[1].payload === 'Update failed: version.json HTTP 404.' && v3[1].topic === 'HA Bridge error' && v3[2].payload === v3[1].payload, 'fail(): same full sentence on toast and field, error topic', v3[1] && v3[1].payload);
  const luF = r.flowFile.lastUpdate;
  ok(luF && String(luF.status).indexOf('failed: version.json HTTP 404') === 0, 'fail() persists the outcome to the FLOW file store (v1.5.4 scope fix)', luF);
  ok(!(((r.ctxStore['habridge.brain'] || {}).__file || {}).lastUpdate), 'v1.5.4 regression: the brain no longer writes lastUpdate to its own node context', r.ctxStore['habridge.brain']);
  // tampered flowUrl
  const v4 = r.run('habridge.brain', { habPhase: 'ver', statusCode: 200, payload: { version: '1.6.0', flowUrl: 'https://evil.example/x.json' } });
  ok(v4[1] && v4[1].payload.indexOf('Update failed: flowUrl refused') === 0, 'flowUrl outside the repo refused');
  // network error
  const v5 = r.run('habridge.brain', { error: { message: 'dns gone' } });
  ok(v5[1] && v5[1].payload === 'Update failed: network error (?): dns gone.', 'network errors become a readable sentence', v5[1] && v5[1].payload);

  // update button -> check -> download
  const r2 = makeRunner();
  r2.run('habridge.brain', { payload: 'update' });
  r2.run('habridge.brain', { habPhase: 'ver', statusCode: 200, payload: { version: '1.6.0', flowUrl: RAWFLOW } });
  const dl = r2.run('habridge.brain', { habPhase: 'flow', statusCode: 200, payload: JSON.stringify([
    { id: 'habridge.tab.0001', type: 'tab', info: 'HA Bridge v1.6.0 (test).' },
    { id: 'habridge.mqtt', type: 'mqtt out', broker: '92e5b2c.00a8b5' }
  ]) });
  ok(dl[2] && dl[2].payload === 'Downloaded bridge 1.6.0. Deploying...', 'download phase status sentence', dl[2] && dl[2].payload);
  ok(dl[0] && dl[0].url === 'http://127.0.0.1:1880/flows', 'download ok -> read running flows via loopback Admin API', dl[0] && dl[0].url);
  // 401 -> token request (env credentials)
  const t = r2.run('habridge.brain', { habPhase: 'adminflows', statusCode: 401, payload: {} });
  ok(!t[0] && t[1] && t[1].payload.indexOf('Update failed: Admin login required') === 0, '401 without env credentials fails with a clear sentence', t[1] && t[1].payload);
  r2.envVars['HAB_ADMIN_USER'] = 'u'; r2.envVars['HAB_ADMIN_PASS'] = 'p';
  r2.run('habridge.brain', { payload: 'update' });
  r2.run('habridge.brain', { habPhase: 'ver', statusCode: 200, payload: { version: '1.6.0', flowUrl: RAWFLOW } });
  r2.run('habridge.brain', { habPhase: 'flow', statusCode: 200, payload: JSON.stringify([
    { id: 'habridge.tab.0001', type: 'tab', info: 'HA Bridge v1.6.0 (test).' },
    { id: 'habridge.mqtt', type: 'mqtt out', broker: '92e5b2c.00a8b5' }
  ]) });
  const t2 = r2.run('habridge.brain', { habPhase: 'adminflows', statusCode: 401, payload: {} });
  ok(t2[0] && t2[0].url === 'http://127.0.0.1:1880/auth/token' && typeof t2[0].payload === 'string', '401 with env credentials -> POST /auth/token');
  const t3b = JSON.parse(t2[0].payload);
  ok(t3b.username === 'u' && t3b.password === 'p' && t3b.grant_type === 'password', 'token POST carries the env credentials');
  const t3 = r2.run('habridge.brain', { habPhase: 'token', statusCode: 200, payload: { access_token: 'tok' } });
  ok(t3[0] && t3[0].url === 'http://127.0.0.1:1880/flows' && t3[0].headers.Authorization === 'Bearer tok', 'token -> retry GET /flows with Bearer');

  // merge (v2 shape): personal nodes survive, old bridge nodes replaced, broker rescue
  const r3 = makeRunner();
  r3.run('habridge.brain', { payload: 'update' });
  r3.run('habridge.brain', { habPhase: 'ver', statusCode: 200, payload: { version: '1.6.0', flowUrl: RAWFLOW } });
  r3.run('habridge.brain', { habPhase: 'flow', statusCode: 200, payload: JSON.stringify([
    { id: 'habridge.tab.0001', type: 'tab', info: 'HA Bridge v1.6.0 (test).' },
    { id: 'habridge.mqtt', type: 'mqtt out', broker: '92e5b2c.00a8b5' }
  ]) });
  const d = r3.run('habridge.brain', { habPhase: 'adminflows', statusCode: 200, payload: { flows: [
    { id: 'personal.tab.1', type: 'tab', label: 'Home' },
    { id: 'habridge.tab.old', type: 'tab', label: 'old bridge' },
    { id: 'broker.local', type: 'mqtt-broker' },
    { id: 'some.in', type: 'mqtt in', broker: 'broker.local' },
    { id: 'some.out', type: 'mqtt out', broker: 'broker.local' }
  ], rev: 'r1' } });
  ok(d[0] && d[0].method === 'GET' && d[0].url === 'http://127.0.0.1:1880/nodes', 'adminflows ok -> GET /nodes palette pre-flight (v1.4.0)', d[0] && d[0].url);
  ok(d[2] && d[2].payload === 'Palette check before deploy...', 'palette pre-flight status sentence', d[2] && d[2].payload);
  const PAL = [{ types: ['tab', 'group', 'mqtt-broker', 'mqtt in', 'mqtt out', 'inject', 'function', 'catch', 'http request', 'ui_button', 'ui_toast', 'ui_text', 'ui_group', 'ui_tab'] }];
  const d2 = r3.run('habridge.brain', { habPhase: 'palette', statusCode: 200, payload: PAL });
  ok(d2[0] && d2[0].method === 'POST' && typeof d2[0].payload === 'string', 'palette ok -> POST /flows deploy');
  const body = JSON.parse(d2[0].payload);
  ok(body.rev === 'r1' && d2[0].headers['Node-RED-API-Version'] === 'v2', 'v2 shape: rev + API version header');
  ok(d2[0].headers['Node-RED-Deployment-Type'] === 'full', 'deploy POST carries Node-RED-Deployment-Type full (v1.5.0)');
  ok(body.flows.some(n => n.id === 'personal.tab.1'), 'personal tabs survive the merge');
  ok(!body.flows.some(n => n.id === 'habridge.tab.old') && body.flows.some(n => n.id === 'habridge.tab.0001'), 'only habridge.* nodes are replaced');
  ok(body.flows.find(n => n.id === 'habridge.mqtt').broker === 'broker.local', 'broker rescue: pinned broker id missing -> locally most-used broker');
  // rollback (v1.4.0): the snapshot re-deploys with a FRESH rev; it is the
  // pre-update state (deep copy - not the merged array)
  const rb = r3.run('habridge.brain', { payload: 'rollback' });
  ok(rb[0] && rb[0].method === 'GET' && rb[0].url === 'http://127.0.0.1:1880/flows', 'rollback reads the current flows for a fresh rev');
  ok(rb[2] && rb[2].payload === 'Rolling back to the state before the last update...', 'rollback status sentence', rb[2] && rb[2].payload);
  const rb2 = r3.run('habridge.brain', { habPhase: 'rollbackflows', statusCode: 200, payload: { flows: [], rev: 'r9' } });
  const rbBody = JSON.parse(rb2[0].payload);
  ok(rbBody.rev === 'r9' && rb2[0].headers['Node-RED-API-Version'] === 'v2', 'rollback POST carries the fresh rev');
  ok(rb2[0].headers['Node-RED-Deployment-Type'] === 'full', 'rollback POST carries Node-RED-Deployment-Type full (v1.5.0)');
  ok(rbBody.flows.some(n => n.id === 'habridge.tab.old') && !rbBody.flows.some(n => n.id === 'habridge.mqtt') && rbBody.flows.some(n => n.id === 'personal.tab.1'),
    'rollback POSTs the pre-update snapshot: old bridge nodes back, new ones gone, personal nodes kept', rbBody.flows.map(n => n.id).join(','));
  const rb3 = r3.run('habridge.brain', { habPhase: 'rollbackdeploy', statusCode: 200, payload: {} });
  ok(rb3[1] && rb3[1].payload === 'Rollback deployed: the state before the last update is restored. Flows restart now.' && rb3[1].topic === 'HA Bridge',
    'rollback success sentence on the toast', rb3[1] && rb3[1].payload);
  ok(rb3[2] && rb3[2].payload === 'Last update: rolled back.', 'rollback line on the Update status field', rb3[2] && rb3[2].payload);
  const luR = r3.flowFile.lastUpdate;
  ok(luR && luR.status === 'rolled back to the pre-update snapshot (ok)', 'rollback success persists to the FLOW file store (v1.5.4 scope fix)', luR);
  const rb4 = r3.run('habridge.brain', { payload: 'rollback' });
  ok(rb4[0] === null && rb4[1] && rb4[1].payload === 'No update snapshot available. Nothing to roll back to.' && rb4[2].payload === rb4[1].payload,
    'rollback after a completed rollback: nothing left to roll back to (snapshot cleared)', rb4[1] && rb4[1].payload);
  const dep = r3.run('habridge.brain', { habPhase: 'deploy', statusCode: 200, payload: {} });
  ok(dep[1] && dep[1].payload === 'Bridge update succeeded: now running 1.6.0. Fields refresh after the restart.' && dep[1].topic === 'HA Bridge', 'deploy success sentence (no arrow shorthand)', dep[1] && dep[1].payload);
  ok(dep[2] && dep[2].payload === 'Last update: 1.6.0 (ok).', 'last-update line on the Update status field', dep[2] && dep[2].payload);
  const luD = r3.flowFile.lastUpdate;
  ok(luD && luD.status === 'ok: running 1.6.0', 'deploy success persists ok: running <version> to the FLOW file store (v1.5.4 scope fix)', luD);
  const rHeal = makeRunner(r3.flowFile);
  rHeal.ctxStore['habridge.verfn'] = {}; // own node context empty - the pre-1.5.4 bug was reading this dead scope
  const vh = rHeal.run('habridge.verfn', { payload: 'boot' });
  ok(vh[1].payload === 'Last update ' + luD.at + ': ok: running 1.6.0', 'v1.5.4 cross-node regression: the REAL brain outcome heals at boot via the shared flow store (dead node scope gone)', vh[1] && vh[1].payload);
  const dep2 = makeRunner();
  dep2.run('habridge.brain', { payload: 'update' });
  dep2.run('habridge.brain', { habPhase: 'ver', statusCode: 200, payload: { version: '1.6.0', flowUrl: RAWFLOW } });
  dep2.run('habridge.brain', { habPhase: 'flow', statusCode: 200, payload: JSON.stringify([
    { id: 'habridge.tab.0001', type: 'tab', info: 'HA Bridge v1.6.0 (test).' },
    { id: 'habridge.mqtt', type: 'mqtt out', broker: '92e5b2c.00a8b5' }
  ]) });
  dep2.run('habridge.brain', { habPhase: 'adminflows', statusCode: 200, payload: [] });
  dep2.run('habridge.brain', { habPhase: 'palette', statusCode: 200, payload: PAL });
  const dep3 = dep2.run('habridge.brain', { habPhase: 'deploy', statusCode: 409, payload: {} });
  ok(dep3[1] && dep3[1].payload === 'Update failed: flows changed meanwhile (rev conflict). Press the bridge row on the Flow manager tab again.' && dep3[2].payload === dep3[1].payload, 'v1.5.4: rev conflict names the Flow manager bridge row (the retired button is gone)', dep3[1] && dep3[1].payload);


  // v1.5.0: GitHub contents-API fetches (base64 envelope, no cache-buster, UA header)
  const APIFLOW = 'https://api.github.com/repos/MikeyMan83/HeishamonNR-ha-bridge/contents/ha-bridge-flow.json';
  const rA = makeRunner();
  rA.run('habridge.brain', { payload: 'update' });
  const va = rA.run('habridge.brain', { habPhase: 'ver', statusCode: 200, payload: { content: Buffer.from(JSON.stringify({ version: '1.6.0', flowUrl: APIFLOW })).toString('base64'), encoding: 'base64' } });
  ok(va[0] && va[0].url === APIFLOW && va[0].headers['User-Agent'] === 'HA-bridge-updater' && String(va[0].url).indexOf('?t=') === -1, 'version.json envelope decodes; the API-pinned flowUrl is fetched without a cache-buster (v1.5.0)', va[0] && va[0].url);
  const fa = rA.run('habridge.brain', { habPhase: 'flow', statusCode: 200, payload: { content: Buffer.from(JSON.stringify([
    { id: 'habridge.tab.0001', type: 'tab', info: 'HA Bridge v1.6.0 (test).' },
    { id: 'habridge.mqtt', type: 'mqtt out', broker: '92e5b2c.00a8b5' }
  ])).toString('base64'), encoding: 'base64' } });
  ok(fa[0] && fa[0].url === 'http://127.0.0.1:1880/flows', 'the flow envelope decodes and proceeds to the Admin API (v1.5.0)', fa[0] && fa[0].url);
  // dashboard-family guard: framework-crossing update refused, nothing deployed
  const r5 = makeRunner();
  r5.run('habridge.brain', { payload: 'update' });
  r5.run('habridge.brain', { habPhase: 'ver', statusCode: 200, payload: { version: '1.6.0', flowUrl: RAWFLOW } });
  r5.run('habridge.brain', { habPhase: 'flow', statusCode: 200, payload: JSON.stringify([
    { id: 'habridge.tab.0001', type: 'tab', info: 'HA Bridge v1.6.0 (test).' },
    { id: 'habridge.dash.tab', type: 'ui-page', ui: '', path: '/ha-bridge' }
  ]) });
  const g = r5.run('habridge.brain', { habPhase: 'adminflows', statusCode: 200, payload: { flows: [
    { id: 'habridge.tab.0001', type: 'tab', info: 'HA Bridge v1.3.2.' },
    { id: 'habridge.dash.g', type: 'ui_group', tab: 'habridge.tab.0001' },
    { id: 'personal.1', type: 'inject' }
  ], rev: 'r1' } });
  ok(g[0] === null && g[1] && g[1].payload.indexOf('Update failed: dashboard framework change refused (db1 -> db2)') === 0, 'framework-crossing update refused with a clear sentence, no POST /flows', g[1] && g[1].payload);
  const r6 = makeRunner();
  r6.run('habridge.brain', { payload: 'update' });
  r6.run('habridge.brain', { habPhase: 'ver', statusCode: 200, payload: { version: '1.6.0', flowUrl: RAWFLOW } });
  r6.run('habridge.brain', { habPhase: 'flow', statusCode: 200, payload: JSON.stringify([
    { id: 'habridge.tab.0001', type: 'tab', info: 'HA Bridge v1.6.0 (test).' },
    { id: 'habridge.dash.g', type: 'ui_group', tab: 'habridge.tab.0001' }
  ]) });
  const g2 = r6.run('habridge.brain', { habPhase: 'adminflows', statusCode: 200, payload: { flows: [
    { id: 'habridge.tab.0001', type: 'tab', info: 'HA Bridge v1.3.2.' },
    { id: 'habridge.dash.g.old', type: 'ui_group', tab: 'habridge.tab.0001' }
  ], rev: 'r2' } });
  ok(g2[0] && g2[0].method === 'GET' && String(g2[0].url).endsWith('/nodes'), 'same-family update proceeds to the palette pre-flight');
  const g3 = r6.run('habridge.brain', { habPhase: 'palette', statusCode: 200, payload: PAL });
  ok(g3[0] && g3[0].method === 'POST', 'same-family update still merges and deploys');
  ok(r6.flowFile.lastUpdate && r6.flowFile.lastUpdate.status === 'deploying 1.6.0',
    'v1.5.8: the REAL update machine writes the deploying marker to the FLOW file store when it builds the deploy POST (before the restart can kill the outcome write)', r6.flowFile.lastUpdate);
  // download validation
  const r4 = makeRunner();
  r4.run('habridge.brain', { payload: 'update' });
  r4.run('habridge.brain', { habPhase: 'ver', statusCode: 200, payload: { version: '1.6.0', flowUrl: RAWFLOW } });
  const bad1 = r4.run('habridge.brain', { habPhase: 'flow', statusCode: 200, payload: JSON.stringify([{ id: 'foreign.node', type: 'tab' }]) });
  ok(bad1[1] && bad1[1].payload === 'Update failed: non-bridge node id in downloaded file: foreign.node.', 'foreign ids refused');
  const bad2 = r4.run('habridge.brain', { habPhase: 'flow', statusCode: 200, payload: JSON.stringify([{ id: 'habridge.tab.0001', type: 'tab', info: 'HA Bridge v0.0.1 (mismatch).' }]) });
  ok(bad2[1] && bad2[1].payload === 'Update failed: file version does not match version.json.', 'tab-info version must match version.json');
}

// ---------------- S5: palette pre-flight and rollback (v1.4.0) ----------------
section('S5 v1.4.0: palette pre-flight refusal, palette 401 resume, rollback texts');
{
  const RAWFLOW = 'https://raw.githubusercontent.com/MikeyMan83/HeishamonNR-ha-bridge/main/ha-bridge-flow.json';
  const PAL = [{ types: ['tab', 'group', 'mqtt-broker', 'mqtt in', 'mqtt out', 'inject', 'function', 'catch', 'http request'] }];

  // palette refusal: a type missing from the palette blocks the deploy
  const r7 = makeRunner();
  r7.run('habridge.brain', { payload: 'update' });
  r7.run('habridge.brain', { habPhase: 'ver', statusCode: 200, payload: { version: '1.6.0', flowUrl: RAWFLOW } });
  r7.run('habridge.brain', { habPhase: 'flow', statusCode: 200, payload: JSON.stringify([
    { id: 'habridge.tab.0001', type: 'tab', info: 'HA Bridge v1.6.0 (test).' },
    { id: 'habridge.mqtt', type: 'mqtt out', broker: '92e5b2c.00a8b5' }
  ]) });
  r7.run('habridge.brain', { habPhase: 'adminflows', statusCode: 200, payload: { flows: [
    { id: 'personal.1', type: 'inject' }
  ], rev: 'r1' } });
  const p1 = r7.run('habridge.brain', { habPhase: 'palette', statusCode: 200, payload: [{ types: ['mqtt-broker'] }] });
  ok(p1[0] === null && p1[1] && p1[1].payload.indexOf('Update failed: node type(s) not in palette: mqtt out (habridge.mqtt).') === 0,
    'palette refusal names the missing type of the update\'s own nodes and states nothing was deployed', p1[1] && p1[1].payload);
  ok(p1[1].payload.indexOf('inject') === -1 && p1[1].payload.indexOf('personal.1') === -1,
    'v1.5.2: pre-existing personal nodes (inject, missing from the palette) are NOT flagged', p1[1] && p1[1].payload);
  ok(p1[1].payload.indexOf('(tab') === -1, 'the editor construct tab is exempt from the palette check');

  // v1.5.2 universality: the exact 10 Dec live scenario - a dead subflow
  // definition on the instance (type missing from the palette) no longer
  // blocks the bridge; the update deploys around it, nodes ride along unchanged.
  const r10 = makeRunner();
  r10.run('habridge.brain', { payload: 'update' });
  r10.run('habridge.brain', { habPhase: 'ver', statusCode: 200, payload: { version: '1.6.0', flowUrl: RAWFLOW } });
  r10.run('habridge.brain', { habPhase: 'flow', statusCode: 200, payload: JSON.stringify([
    { id: 'habridge.tab.0001', type: 'tab', info: 'HA Bridge v1.6.0 (test).' },
    { id: 'habridge.mqtt', type: 'mqtt out', broker: '92e5b2c.00a8b5' }
  ]) });
  r10.run('habridge.brain', { habPhase: 'adminflows', statusCode: 200, payload: { flows: [
    { id: 'personal.1', type: 'inject' },
    { id: '090dd6fdbc576709', type: 'subflow', name: 'Zonnescherm service' }
  ], rev: 'r1' } });
  const u1 = r10.run('habridge.brain', { habPhase: 'palette', statusCode: 200, payload: [{ types: ['tab', 'group', 'mqtt-broker', 'mqtt out', 'inject'] }] });
  ok(u1[0] && u1[0].method === 'POST' && u1[0].url === 'http://127.0.0.1:1880/flows' && u1[2] && u1[2].payload === 'Deploying bridge 1.6.0...',
    'v1.5.2: a dead subflow definition (type not in palette) on the instance does not block the deploy', u1[1] && u1[1].payload);
  const ub = u1[0] && JSON.parse(u1[0].payload);
  ok(ub && ub.flows.some(n => n.id === '090dd6fdbc576709') && ub.flows.some(n => n.id === 'personal.1') && ub.flows.some(n => n.id === 'habridge.mqtt') && !ub.flows.some(n => n.id === 'habridge.tab.old'),
    'v1.5.2: pre-existing nodes ride along unchanged; only habridge.* nodes are replaced', ub && ub.flows.map(n => n.id).join(','));

  // palette 401 -> token -> resume at GET /nodes
  const r8 = makeRunner();
  r8.envVars['HAB_ADMIN_USER'] = 'u'; r8.envVars['HAB_ADMIN_PASS'] = 'p';
  r8.run('habridge.brain', { payload: 'update' });
  r8.run('habridge.brain', { habPhase: 'ver', statusCode: 200, payload: { version: '1.6.0', flowUrl: RAWFLOW } });
  r8.run('habridge.brain', { habPhase: 'flow', statusCode: 200, payload: JSON.stringify([
    { id: 'habridge.tab.0001', type: 'tab', info: 'HA Bridge v1.6.0 (test).' },
    { id: 'habridge.mqtt', type: 'mqtt out', broker: '92e5b2c.00a8b5' }
  ]) });
  r8.run('habridge.brain', { habPhase: 'adminflows', statusCode: 200, payload: { flows: [
    { id: 'personal.1', type: 'inject' }
  ], rev: 'r1' } });
  const pa = r8.run('habridge.brain', { habPhase: 'palette', statusCode: 401, payload: {} });
  ok(pa[0] && pa[0].url === 'http://127.0.0.1:1880/auth/token', 'palette 401 with env credentials -> POST /auth/token');
  const pb = r8.run('habridge.brain', { habPhase: 'token', statusCode: 200, payload: { access_token: 'tok' } });
  ok(pb[0] && pb[0].url === 'http://127.0.0.1:1880/nodes' && pb[0].headers.Authorization === 'Bearer tok',
    'token resumes at GET /nodes (palette), not GET /flows', pb[0] && pb[0].url);
  const pc = r8.run('habridge.brain', { habPhase: 'palette', statusCode: 200, payload: PAL });
  ok(pc[0] && pc[0].method === 'POST' && pc[0].url === 'http://127.0.0.1:1880/flows', 'palette ok after re-auth -> POST /flows deploy');

  // rollback rev conflict + failure wording
  const r9 = makeRunner();
  r9.run('habridge.brain', { payload: 'update' });
  r9.run('habridge.brain', { habPhase: 'ver', statusCode: 200, payload: { version: '1.6.0', flowUrl: RAWFLOW } });
  r9.run('habridge.brain', { habPhase: 'flow', statusCode: 200, payload: JSON.stringify([
    { id: 'habridge.tab.0001', type: 'tab', info: 'HA Bridge v1.6.0 (test).' },
    { id: 'habridge.mqtt', type: 'mqtt out', broker: '92e5b2c.00a8b5' }
  ]) });
  r9.run('habridge.brain', { habPhase: 'adminflows', statusCode: 200, payload: { flows: [
    { id: 'personal.1', type: 'inject' }
  ], rev: 'r1' } });
  r9.run('habridge.brain', { habPhase: 'palette', statusCode: 200, payload: PAL });
  r9.run('habridge.brain', { habPhase: 'deploy', statusCode: 200, payload: {} });
  const rc = r9.run('habridge.brain', { payload: 'rollback' });
  ok(rc[0] && rc[0].method === 'GET', 'rollback after a completed update has a snapshot and re-reads the flows');
  r9.run('habridge.brain', { habPhase: 'rollbackflows', statusCode: 200, payload: { flows: [], rev: 'r9' } });
  const rc2 = r9.run('habridge.brain', { habPhase: 'rollbackdeploy', statusCode: 409, payload: {} });
  ok(rc2[1] && rc2[1].payload === 'Rollback failed: flows changed meanwhile (rev conflict). Try again.' && rc2[2].payload === rc2[1].payload,
    'rollback rev conflict: one sentence on both surfaces', rc2[1] && rc2[1].payload);
  const rc3 = r9.run('habridge.brain', { habPhase: 'rollbackdeploy', statusCode: 500, payload: {} });
  ok(rc3[1] && rc3[1].payload === 'Update failed: rollback deploy HTTP 500.', 'rollback deploy failure sentence', rc3[1] && rc3[1].payload);
}

console.log('\nTOTAL: ' + pass + ' passed, ' + fail + ' failed');
process.exit(fail ? 1 : 0);
