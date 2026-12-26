## [1.5.8] - 2026-12-26

### Fixed

- **Self-updates zijn nu boot-geverifieerd** (audit-bevinding 26 dec: "the bridge doesn't verify its own update after a restart, so its status can stay outdated"). Een geslaagde self-update herstart de flows VOORDAT de brain de uitkomst naar de file store kan schrijven, dus de vastgelegde update-status bleef voor altijd op de vorige uitkomst staan terwijl het Version-veld allang de nieuwe versie draaide. v1.5.8 plaatst het NR-Somfy v0.7.15-patroon: de brain schrijft vóór de deploy-POST een `deploying <version>` marker naar de FLOW file store, en de boot-verfn (Version field) maakt daar bij elke herstart een verdict van: draait dit bestand de doelversie, dan is de deploy geland ("Last update <at>: ok, running <X> (verified at boot)."); anders "did NOT complete (target <Y>, this file still runs <X>)." Beide verdicts worden teruggepersisteerd, dus ze rapporteren één keer en gaan daarna op in de normale statuslijn. De rollback-keten is bewust niet gemarkeerd: na een rollback draait het óúde bestand met de óúde verfn, die het verdict niet kent - een rollback-marker zou voor altijd blijven staan.

### Compatibility

- No entity names, topics, unique ids, units or diagnostic categories changed. The publisher VERSION bump (1.5.7 -> 1.5.8) re-keys the discovery seen cache: every discovery config republishes exactly once on the first poll after the ride (expected one-time blip, self-healing steady state afterwards). `ha_bridge_code.js` stays byte-identical to the publisher func.

### Verified

- Harness 156 -> 163 checks: structural pins (the brain's deploying marker is written BEFORE the deploy POST; the verfn recognizes a deploying marker), verdict sims of the REAL verfn (marker matching this file -> verified-at-boot verdict + persisted; marker for another version -> incomplete-deploy failure + persisted), and the REAL update machine writes the marker to the FLOW file store at the palette phase (the existing plain-restore, no-record and cross-node heal sims stay green unchanged).

## [1.5.7] - 2026-12-22

### Fixed
- **The 3 entities that stayed `unknown` after the v1.5.6 deploy** (`nr.DHW_SP_HIGH`, `nr.DHW_SP_LOW`, `nr.Sterilization_Temp`), verified live on 22 Dec. Root cause: HA also forces numeric states through a `device_class` like `temperature`, even without `state_class`. The v1.5.6 plain configs still carried `device_class`/`unit_of_measurement`, so for these structurally-unset keys (payload `'unset'`) HA aborted the discovery-config commit in the same silent way as in v1.5.5, this time via the device class. The entities kept their stale configs and an empty state.
- **Sticky typing**: `device_class` and `unit_of_measurement` now follow the same per-key sticky decision as `state_class`. A non-numeric payload publishes an untyped plain sensor; the first real value restores the full typing (`measurement` plus class and unit) with exactly one config republish (self-heal). The `timestamp` class is exempt: ISO 8601 is its native state format.

### Compatibility
- No entity names, topics, unique ids, units or diagnostic categories changed. Numeric keys are untouched. The three stuck keys now show `unset` and become fully typed sensors as soon as Ed's flow writes a real value.

### Verified
- Harness 148 -> 156 checks: S2c asserts updated to the untyped semantics (including `TOP96_Heater_Delay_Time`, which is unset at deploy and carries no diagnostic category), plus a new S2d section pinning the live failure mode: an unset slot publishes untyped, timestamp keys keep their class, the self-heal republishes exactly one config, and steady state stays silent.

## [1.5.6] - 2026-12-19

### Fixed
- **The v1.5.5 rollout failure on string-valued states** (~92 entities stayed `unknown`; their v1.5.5 configs never applied). Root cause, verified on the live system (HA 2026.12.2): HA rejects a state update on a `state_class: measurement` sensor when the payload is not float-parseable (ValueError, state discarded), and it silently **aborts the discovery-config commit** for an entity whose cached payload is such a string - so v1.5.5's `measurement` blanket combined with `'unset'`/`'HEAT'`/`'Sunday'` payloads left those entities un-reconfigured, while all 100 numeric DEVMETA keys applied fine. The bridge itself was healthy throughout (heartbeat every 10 min), and hand-repair from HA was impossible (the HA MQTT user cannot publish to the broker; corrected 22 Dec: publishing from HA to `homeassistant/#` discovery topics does work, the leftover QA probe entity `sensor.heishamon_nr_flow_zzqaclprobe` was removed that way), so the fix rides this bridge release.
- **Sticky state_class** replaces the value-independent blanket: a key carries `state_class: measurement` only while its payload is numeric (`isNumericPayload`); every other state - `'unset'`, `pump.ActiveMode 'HEAT'`, scheduler `day` names, `on`/`off` - publishes as a **plain sensor** (no `state_class`), keeping `device_class`/`unit_of_measurement` (a plain `'unset'` sensor with °C renders fine) and the diagnostic category. The version-keyed seen map now stores the per-key decision (`'measurement'`/`'plain'`): a config republishes once per bridge version **plus exactly once on a numeric <-> string transition**. A key that is `'unset'` at deploy therefore self-heals to a measurement sensor on its first real value - the v1.5.1 "value-dependent discovery strips state_class" race cannot recur, and the v1.5.5 rejected-state / aborted-commit modes are gone.

### Compatibility
- No key names, topics, unique ids, units or device classes changed. Entities that were already numeric measurements are untouched; the ~92 string-valued entities now receive their configs and flip from `unknown` to `unset`/`HEAT`/`Sunday` etc. with the diagnostic category applied.
- Long-term statistics exist only while a key carries `state_class: measurement`, so the transition republish stops statistics for string-valued keys (expected - they never held usable numbers) and they resume automatically if a real numeric value ever appears. Latent one-time `state_class_removed` notices remain possible for `nr.DHW_SP_HIGH/LOW` and `ss.correction_bandwidth` if those slots ever gain real values (documented, harmless; answer No to any delete-statistics prompt).

### Verified
- harness 136 -> 148 checks: version pins to 1.5.6; the unset-scalar check flipped to the plain-sensor semantics; new S2c section pinning the sticky behavior (plain config for string states with unit/diagnostic kept, numeric key measurement in the same run, zero republish in steady state, exactly one config on each numeric <-> string transition, payload round trip). Live smoke run 16/16 before packaging.

## [1.5.5] - 2026-12-19

### Changed
- Discovery metadata is now an **explicit per-key map** (`DEVMETA` in the publisher), replacing the v1.3.3 substring heuristics. Typing is a static property of the key, never of the current value (the v1.5.1 lesson). This fills ~60 typing gaps found by auditing all 267 live entities on 19 Dec 2026:
  - `nr.T_zone_1` / `nr.T_zone_2`, the RTC ladder (`rtc.z{1,2}.t{1..6}_correction`, `t7_correction_value`, `t{1..7}_limit`, `rtc.automation_{on,off}_limit`, zonal `setpoint`/`correction_value`), `cool.*` setpoints/dew point/safety margin, `ss.*` correction band keys, `solar.dhw_sp_{high,low}`, `nr.DHW_threshold_{lower,upper}`, `nr.DHW_SP_{HIGH,LOW}`, `nr.Sterilization_Temp`, `nr_room.NORMAL/LOW`, `nr_water.*`, `sched_cond.condition_{01,02,04,05}` value/limits -> temperature + °C. (`condition_03` is a 0-500 slot and stays untyped.)
  - `cool.RelativeHumidity` -> humidity + %.
  - `ss.phase_{1,2,3}_delay_time`, `ss.phase_1_duration`, `ss.total_duration`, `ss.QM_duration` -> duration + s; `nr.TOP96_Heater_Delay_Time` and `solar.delay_after_completion` -> duration + min (Ed's flow: `* 60 * 1000`).
  - `solar.threshold` -> power + kW (Ed's flow: detection_method 'kW', threshold x 1000 against P1 watts; live -3.5 = -3.5 kW export).
  - No live key carries a frequency, so no Hz entries exist yet; the map just extends.
- The four epoch-ms keys (`sched_cond.DHW_last_at_60C`, `sched_cond.DHW_last_at_target_temperature`, `cool.Temperature_timestamp`, `cool.RelativeHumidity_timestamp`) are now `device_class: timestamp` (the first two were untyped, the cool pair wrongly temperature) and publish **ISO 8601** instead of raw epoch ms - HA renders this class from ISO only. Timestamp sensors carry no `state_class` (HA rejects the combination).
- **Heartbeat**: new key `nr.HAB_last_publish` (sensor `nr_nr_hab_last_publish`, device_class timestamp, ISO) set on every full snapshot (10 min), so a silent bridge is alertable in HA. Fast ticks never publish it.
- **Diagnostic category** (Michael-approved, 19 Dec 2026) for the structurally-unset readback slots, still **enabled**: the 20 runtime scalars that read unset (`Quiet*`, `Previous_Quiet_Mode_Level`, `PowerfulMode`, `HolidayMode`, `DHW_SP_HIGH/LOW`, `DHW_automation_delay`, `Sterilization_Temp`, `SetForceSterilization`, `SolarFunction_active`, `Correction_1/2_*_on_off`, `F_stored_next_operating_mode`, `pump.ActiveMode`, `rtc.automation_target_zone`, `solar.P1_type`, `solar.detection_method`, `cool.override_safety`) plus all `sched_N_action`, `sched_N_day.*`, `sched_N_condition.*` and `sched_cond.condition_0N.type` keys. A value surfaces the moment the flow sets one.
- **Empty-string fix**: globals Ed's flow sets to `''` used to be published as empty retained MQTT payloads, which HA renders as `unknown` (and which reset on every HA restart). Empty payloads now publish `unset` - the intended readback signal.

### Compatibility
- No key names, topics, or unique ids changed: existing entities and their statistics stay. Only discovery fields were added, except the 4 epoch keys whose state payload format changed to ISO (their number history was not graphable anyway) and the 92 empty-string keys whose state changes `unknown` -> `unset`.
- A version bump re-keys the seen map, so every discovery config republishes exactly once after rollout - expected. Keys that gain a unit may trigger HA's one-time unit-change handling; answer **No** to any delete-statistics prompt.

### Verified
- harness 116 -> 136 checks: version-sync pins to 1.5.5, publisher config count 35 -> 36 (heartbeat), a new S2b section pinning the explicit map per family (T_zone_1, RTC ladder, cool humidity, ss durations, solar kW/min, condition gates, untyped ccc.abc), ISO payload conversion, the empty-string fix, diagnostic slots (incl. `DHW_SP_HIGH` = diagnostic + temperature combined), and heartbeat-on-full-only.

## [1.5.4] - 2026-12-15

### Removed
- The dashboard **Update** group: [Check for updates], [Update from GitHub], [Rollback last update] and the **Update status** field (22 -> 17 nodes). The Flow manager owns checking and updating: its state-aware bridge row button sends `{ payload: 'update' }` to the same brain, and the FM boot check refreshes the report after every restart. The Status group goes full width (Version / Values / Last publish).
- The check, update and rollback machinery in the brain stays as machine contract (dispatchable by injected message); the retired widget outputs stay present but unwired for editor stability. Sentence templates no longer name the retired buttons (`Install it from the Flow manager tab.`, `Press the bridge row on the Flow manager tab again.`).

### Fixed
- `lastUpdate` markers moved from node context to **flow** file context (the NR-Somfy v0.7.20 fix): node context is private per node, so `habridge.verfn`'s boot restore read its own always-empty namespace and the boot restore could never fire. The brain writes `flow.set('lastUpdate', ..., 'file')`; verfn reads `flow.get(...)` in a try/catch.

### Verified
- harness 99 -> 116 checks: update-group retirement structure pins, per-node context mocks with a shared flow store, the cross-node scope regression (the real brain run to a deploy outcome, then verfn healing via the flow store with an empty own node context), and a pin that the old node-scope read is really gone.
- Discovery republishes once after this ride (the publisher seen-map re-keys to `seen_v1.5.4`) - expected.

## Test collateral re-sync (no version bump, 14 Dec 2026; flow nodes unchanged)

The v1.5.3 release forgot its own test collateral; main was red on `node test/harness.js` (92 passed, 5 failed). All five failures traced to stale collateral, none to the flow:

- `ha_bridge_code.js` still carried `const VERSION = '1.5.2';` (the harness asserts byte-identity with the publisher func): re-synced to 1.5.3.
- `ha-bridge-flow.json` had lost its trailing newline (the harness asserts exactly one): restored. No node changed.
- The harness version-sync pins still said 1.5.2 (tab info === version.json === the three VERSION consts): bumped to 1.5.3.
- The "up to date" brain check still expected the pre-1.5.3 short-circuit; rewritten as two checks: a check press stays read-only (`Up to date (x).`, nothing downloaded), and an update press with an equal remote is the v1.5.3 forced redeploy (downloads the flow, status `Already on <v> - re-applying from GitHub anyway...`).
- README: the three 1.5.0-era version mentions bumped to 1.5.3.
- Result: `node test/harness.js` runs 99 passed, 0 failed (was 92 passed, 5 failed on main).

## v1.5.3 (current, 22 nodes)

True re-install (11 Dec 2026): the Flow manager v0.5.7 gives the bridge row a state-aware button that reads Re-install when the line says up to date - but the v1.5.2 brain short-circuited an update press on a non-newer remote (`Up to date (x).`, no download), so the button would have been a lie.

- **Change (one gate, ver phase)**: `if (st.pending === 'check' || !newer)` becomes `if (st.pending === 'check')`, and the deploy request's status becomes `newer ? 'Bridge update available...' : 'Already on <v> - re-applying from GitHub anyway...'`. The download, validation, palette pre-flight (own-nodes scope, v1.5.2), merge and deploy chains are version-agnostic and unchanged; a same-version press re-deploys the identical flow (0 of 22 nodes changed, fields refresh after the restart).
- **Check stays read-only**: a check press still reports `Up to date (<v>).` and downloads nothing.
- **Why not earlier**: pre-0.5.7 the Flow manager rows said a static `Update`, so a same-version press short-circuiting was correct behavior, not a bug (verified in source: NR-Somfy 0.7.20 and NR-Climate 0.6.16 already force-redeploy on their update press; this brings the bridge in line with them).

## v1.5.2 (22 nodes)

Live fix (10 Dec 2026): the v1.5.1 self-update was refused with `Update failed: node type(s) not in palette: subflow (Zonnescherm service). Install the missing nodes first; nothing was deployed.` - caused by a dead subflow definition left in the instance flows, entirely unrelated to the bridge.

- **Root cause (verified from source + live)**: the v1.4.0 palette pre-flight (backported from ClimateNR) checked the ENTIRE merged flow set (`st.merged` = the whole instance plus the bridge update), while the NR-Somfy / NR-Climate tab updaters check only their own tab's nodes. Any pre-existing node with a type missing from the palette - an orphaned subflow definition, for instance - therefore blocked the bridge. And since the refusing code is the running code, the bridge could never self-update past it; the first unlock had to come from outside (NR-Somfy v0.7.18's dead-node sweep). For anyone picking up this repo on an instance with pre-existing garbage, the updater was a dead end.
- **Fix (universality)**: the pre-flight now checks only the `habridge.*` nodes this update brings in - the merge phase already refuses downloaded files containing any other id, so the prefix exactly captures "the update's payload", and the tab updaters' trust model now applies to the bridge too. Pre-existing nodes elsewhere in the instance are already running there and are re-deployed unchanged: they can no longer block the bridge, and the repo works on any Node-RED instance regardless of pre-existing garbage. A type missing from the bridge's own downloaded flow still refuses the update (`nothing was deployed`).
- **The 1.5.1 deadlock on the live instance** is cleared by the NR-Somfy v0.7.18 dead-node sweep (Somfy [Update from GitHub] twice), after which one bridge press lands 1.5.2 directly.
- No publisher behaviour change (only the `VERSION` const bump; the discovery `seen` map re-keys to `seen_v1.5.2`, so every HA discovery config is republished exactly once after the self-update - by design).
- Markers at 1.5.2 (tab info, brain/verfn/publisher VERSION, version.json).
- Harness re-run green (97/97, +3): the palette-refusal fixture now asserts only the update's own missing type is named (the pre-existing `inject` node is NOT flagged), and a new universality fixture deploys with a dead `subflow` definition (type missing from the palette) on the instance - the exact 10 Dec live scenario - while a missing type in the downloaded flow still refuses.

## v1.5.1 (22 nodes)

Live fix (10 Dec 2026): HA raised a repair issue on `sensor.heishamon_nr_flow_nr_nr_t_zone_1` ('entity no longer has a state class'), so its long-term statistics stopped.

- **Root cause (verified from source + live)**: discovery configs are published once per key per bridge version (`seen_v<VERSION>` node context). The v1.5.0 self-update republished every config seconds after the deploy restarted the flows; at that instant `nr.T_zone_1` was still `unset` (memory-context global, wiped by the restart), and the code only added `state_class` when the value at that moment was numeric. The config went out without `state_class`, was retained that way, and the seen map blocked any republish until the next version bump.
- **Fix**: `state_class: measurement` is now assigned per key (excluded: `nr.HAB_version`, object-valued keys), independent of the instantaneous value. A discovery publish racing a flow restart can never strip statistics support again.
- **Self-heal**: the version bump re-keys the seen map to `seen_v1.5.1`, so all discovery configs republish exactly once with the new rule after this self-update; the entity regains `state_class` and the HA repair issue resolves itself. Do NOT accept HA's offer to delete the old statistics. The 10 Dec 14:23 gap is not backfilled.

## v1.5.0 (22 nodes)

Four-repo consistency round with NR-Somfy 0.7.12 / NR-Climate 0.6.2 / HeishamonNR-update-tab 4.12.14 — backports the live-proven NR-Somfy 0.7.x lessons. No publisher behaviour change (only the `VERSION` const bump; the discovery `seen` map re-keys to `seen_v1.5.0`, so every HA discovery config is republished exactly once after the self-update — by design).

- **GitHub contents-API fetches**: `version.json` and the flow file are now fetched from `api.github.com/repos/MikeyMan83/HeishamonNR-ha-bridge/contents/...` (base64 envelope decoded in the brain, `Cache-Control: no-cache`, `User-Agent: HA-bridge-updater`, no cache-buster) instead of `raw.githubusercontent.com` + `?t=` cache-buster — raw per-PoP CDN edges can serve stale files right after a push (the NR-Somfy v0.7.10 lesson). The `flowUrl` pin check accepts both the raw and the API prefix of this repo; `version.json` now pins the API URL.
- **60 s http timeout** on the single http node, so a dead call surfaces via the catch scope instead of stalling the phase machine.
- **Persistent last-update status (NR-Somfy v0.7.3 pattern)**: every final outcome (deploy success/409, rollback success/409, any failure) is written to file context as `lastUpdate`; the boot path (`habridge.verfn`, now 2 outputs) restores it into the **Update status** field after a restart, because toasts disappear and widgets reset. The **Version** field keeps its `Running bridge version X.` sentence.
- **`Node-RED-Deployment-Type: full`** on the deploy and rollback POSTs, matching the other three updaters.
- Markers at 1.5.0 (tab info, brain/verfn/publisher VERSION, version.json).
- Harness re-run green (93/93, +10): store-aware context mock (the `file` store is provably used), envelope decode for both fetches, the API-pinned flowUrl fetched without a cache-buster, lastUpdate persistence for fail/deploy/rollback, boot restore, Deployment-Type headers, 60 s timeout. Fixtures' "newer" version moved to 1.6.0.
- **Post-release fix (same day; live symptom: `Update failed: flowUrl refused (not pinned to MikeyMan83/HeishamonNR-ha-bridge).` on a running v1.3.3 tab):** v1.5.0 shipped `version.json` with the API-pinned `flowUrl` — but a live tab on any pre-1.5.0 brain refuses a `flowUrl` that is not `raw.githubusercontent.com/MikeyMan83/HeishamonNR-ha-bridge/`-pinned (the 1.3.x pin check predates the API route), so the self-update deadlocked: the old brain could never fetch the new one. `version.json`'s `flowUrl` is back on the pinned raw URL, the one form every brain generation accepts: 1.3.x fetches it raw with its own cache-buster, and the 1.5.0 brain accepts both forms (raw fetches still carry the cache-buster, so no CDN-lag regression). `version.json` itself keeps going through the contents API on 1.5.0+ brains (raw + cache-buster on older ones). The first bullet's "version.json now pins the API URL" is corrected by this fix (kept above, not silently removed). No tab change: the flow file stays 1.5.0, so a live 1.3.3 tab now sees `Bridge update available: 1.5.0.` and updates normally.

## v1.4.0 (22 nodes)

Updater hardening backported from the HeishamonNR-update-tab / ClimateNR v0.4.0 / SomfyNR v0.6.0 trust model. No publisher behaviour change (only the `VERSION` const bump; the discovery `seen` map re-keys to `seen_v1.4.0`, so every HA discovery config is republished exactly once after the self-update — by design).

- **Palette pre-flight**: the update path is now `ver -> flow -> adminflows -> palette -> deploy`. Before the deploy POST, `GET /nodes` verifies every node type of the merged flow is installed; a missing type refuses the update (`Update failed: node type(s) not in palette: ... nothing was deployed.`) instead of deploying a tab that breaks at restart. `tab`/`group` are editor constructs and exempt (the ClimateNR v0.4.0 lesson). A 401 on `/nodes` re-auths and resumes at the palette check.
- **Pre-update snapshot + [Rollback last update]**: `adminflows` deep-copies the current flows into node context before merging (node context survives deploys — the v1.3.2 `seen` lesson — but a Node-RED process restart clears it; press rollback before restarting). The new button (22nd node, Update group) re-deploys the snapshot, reading the current flows first so the POST carries a fresh rev — a stale-rev retry loop is impossible. Success: `Rollback deployed: the state before the last update is restored. Flows restart now.`; the Update status field shows `Last update: rolled back.` Pressing again after a completed rollback reports there is nothing to roll back to.
- The update toast adds no extra sentence; the button tooltip carries the restart + snapshot caveats.
- Harness re-run green (83/83): new S5 covers the palette refusal (missing type listed, `tab` exempt), the palette 401 token-resume at `/nodes`, the rollback round-trip (pre-update snapshot content, fresh rev, personal nodes kept, new nodes gone), the post-rollback empty-snapshot wording, and the rollback 409/failure sentences.

## v1.3.3 (21 nodes)

Fix for "v1.3.2 pushed but HA entities still have no state_class": the discovery `seen` bookkeeping lived in node context, which is keyed by node id and **survives deploys** - so after the v1.3.2 self-update every key still counted as "seen" and no discovery config was republished (verified live: recorder reports statistics_metadata_missing on all nr_* entities).

- The seen map is now **version-keyed**: `context.get('seen_v' + VERSION)` / `context.set('seen_v' + VERSION, seen)`. Every release republishes all discovery configs exactly once, automatically - no restart or manual context wipe needed. (Immediate workaround on a running v1.3.2: delete `seen` in the Node-RED Context Data sidebar, or restart Node-RED; next tick republishes everything.)
- The bridge version is now published to HA as sensor `nr.HAB_version` (state topic `heishamon/nr/nr.HAB_version`, no state_class), so the installed bridge version is visible in HA, not only on the dashboard tab.
- Publisher func stays byte-identical to `ha_bridge_code.js` (harness-asserted). Harness: 62/62 + new asserts for the version-keyed seen map and the HAB_version sensor.

## v1.3.2 (21 nodes)

Discovery configs now let HA build long-term statistics for the nr_* entities (verified live: all 248 sensors had no state_class/device_class before):

- `state_class: "measurement"` on every sensor whose value is numeric (non-numeric values like `unset` stay plain sensors - HA would reject statistics for them).
- `device_class` + `unit_of_measurement` only where the unit is unambiguous: temperature keys (curve points ot*/wt*, setpoints, *Temp*, *Delta*, DHW_SP_*, NightReduction*, sched_* setpoint) get `temperature`/`°C`; `*Hz` keys get `frequency`/`Hz`. HA rejects incompatible device_class/unit combos, which would break discovery - so unknown keys deliberately get no device_class.
- Effect after the next restart/update: hourly mean/min/max statistics for all numeric nr_* entities (recorder DB will grow again - intended). Existing history is kept.
- Applies in place: same unique_id, so [Update from GitHub] + restart is enough; no entity re-creation.

Harness re-run green (62/62, incl. new state_class/device_class asserts).

## v1.3.1 (21 nodes)

Self-update safety guard: before merging, the updater compares the dashboard family of the currently deployed `habridge.*` nodes (DB1 `ui_tab`/`ui_*` vs DB2 `ui-page`/`ui-*`) with the downloaded file. A framework-crossing update is refused with "dashboard framework change refused (db1 -> db2) ... Import the file manually instead. Nothing changed." — the Update button can no longer silently move the tab out of the current dashboard menu (the v2.0.x/Dashboard 2.0 incident). Same-family updates merge as before. Also fixed: the publisher func in the flow JSON was still stamped v1.2.1 while ha_bridge_code.js said v1.3.0 (byte-identity broken by the DB2 revert) - now both are v1.3.1 and the harness asserts byte-identity. Harness re-run green (59/59).

## v1.3.0 (21 nodes)

Wording and layout sweep: one concept = one name, full sentences on every surface, and the same sentence on toast and status field. Layout and vocabulary borrowed from the update tab, which received the same UI/UX golden-standard sweep in its v4.12.9/v4.12.10. No behaviour change beyond the texts.

- **Update status** is now the single name of the persistent check-result field (was "GitHub / update status"); its group is called **Update**. [Check for updates] writes one full sentence, identical on toast and field: `Bridge update available: X.Y.Z. Press [Update from GitHub].` or `Up to date (X.Y.Z).` (replaces the `GitHub: vX (update!)` / `(up to date)` shorthand).
- Every failure path uses the same `Update failed: <reason>.` template on both surfaces (toast topic `HA Bridge error`); the 409 rev conflict names the button to press again.
- Version field boot sentence: `Running bridge version 1.3.0.` (was `Running: v1.2.1`), matching the update tab's sentence style.
- Deploy success: toast `Bridge update succeeded: now running X. Fields refresh after the restart.` and field `Last update: X (ok).`; the locale-dependent timestamp was dropped so the texts are deterministic and testable.
- Layout: all four status fields share the update tab widget style (width 6, height 2, left-aligned); both buttons carry tooltips; editor node names follow one casing convention.
- The mock-runtime test harness is now committed as `test/harness.js` (like the update-tab repo) and runs the real flow funcs: 56/56 green.

## v1.2.1 (21 nodes)

Repo hygiene only, no runtime change — one consistent current version across flow, version.json, README and CHANGELOG:

- CHANGELOG entries now carry node counts like HeishamonNR-update-tab (`## vX.Y.Z (current, N nodes)`); `ha-bridge-flow.json` and `version.json` reformatted to 2-space indent with trailing newline, matching the update-tab repo.
- Corrected the v1.1.4 entry and the publisher comment: HeishaMoNR 26.5.1 stores no `Schedule_N_setpoint`/`Schedule_N_target` (skipped when undefined), and `topic` only on row 1.
- The v1.2.0 mock harness (28/28) was run ad-hoc and is NOT committed, unlike update-tab's `test/harness.js`.

## v1.2.0 (21 nodes)

Dashboard status tab + GitHub self-update, in line with [HeishamonNR-update-tab](https://github.com/MikeyMan83/HeishamonNR-update-tab).

- The tab now has its own node-red-dashboard page "HA Bridge": two half-width columns (`ui_group`s of width 6, full-width buttons, like the update tab layout). Column **Status**: running version (boot-refreshed, also after a self-update), number of published values, last fast/full publish timestamps (fed by the publisher's new output 2, refreshed every 60 s). Column **Update from GitHub**: [Check for updates], the persistent GitHub / update status field, [Update from GitHub].
- [Check for updates]: cache-busted fetch of the pinned `version.json`, shows `GitHub: vX (update!) / (up to date)` — also guards against CDN edge caches.
- [Update from GitHub]: check-then-apply in one button. Validates the download (JSON array, `habridge.*` ids only, unique, tab node present, tab-info version must match version.json), reads the running flows via the loopback Admin API (`http://127.0.0.1:1880` or `HAB_ADMIN_BASE`/`WPU_ADMIN_BASE`; `/auth/token` with `HAB_ADMIN_USER`/`HAB_ADMIN_PASS` when the editor is protected, `WPU_ADMIN_*` also accepted; credentials never sit in the flow or context), replaces **only** `habridge.*` nodes, rescues the MQTT broker reference to the locally most-used broker when the pinned config id does not exist, and deploys atomically (`POST /flows` with rev conflict reporting; 409 tells you to press again).
- Errors surface as a toast plus the persistent GitHub / update status field; network failures are caught by a scope-limited catch node on the http node.
- Known behaviour after a self-update: the success toast may not appear (the flow replaces itself); the Version field booting to the new value is the confirmation.
- Mock-runtime harness: 28/28 checks green (phased state machine incl. 401 -> token -> retry, v1/v2 Admin API shapes, broker rescue, personal-tab survival, rev conflict, tampered flowUrl, foreign node id, version mismatch refusal, up-to-date short-circuit, publish stats round-trip). Two bugs found and fixed by the harness before release: JSON payloads from the http node arrive as objects (string-only parsing would have failed), and a deploy-body variable shadowed the parse helper (TDZ).
- em dashes removed from user-facing toast texts.

## v1.1.4 (6 nodes)

Scheduler coverage + observability, re-validated against HeishaMoNR `flows (26.5.1 stable).json` and a mock runtime:

- Scheduler rows now publish the per-row fields the 26.5.1 flow actually stores (verified in the source): `state`, `toggle_item`, `action`, `hour`, `minutes`, `day`, `override`, `condition` on every row and `topic` on row 1, for rows `Schedule_1..10`. `setpoint` and `target` are also read but do not exist in 26.5.1, so they are skipped when undefined. Previously only `_state` and `_toggle_item` were covered, so the actual scheduled action (e.g. which row sets the Quiet mode level, at what time) was invisible in HA.
- Watched scalar globals that the flow leaves undefined now publish as `unset` instead of being skipped. On the live system this immediately showed `Quiet_Mode_Level`, `Quietmode_time` and `Quietmode_on_off` are undefined (file store), the readback side of the known "night quiet mode does not engage" issue.
- Added `Quietmode_on_off` to the watched scalars.
- Logs are explicitly out of scope (documented in README): the flow's Log tab is tab-private flow context (`flow.set('debuglog')`), so a separate tab cannot read it without wiring into Ed's flow.
- Mock-runtime re-test: scheduler action/hour published per row, `unset` published for undefined watched scalars, discovery configs still sent once per key per Node-RED restart, fast tick still limited to state-like keys.

## v1.1.3 (6 nodes)

Docs only, no runtime change: corrected the HA entity_id examples. HA actually generates ids as `sensor.heishamon_nr_flow_nr_<slug>` — device-name prefix `heishamon_nr_flow` ("HeishaMon NR Flow") plus the object id from the discovery name `NR <key>` — e.g. `sensor.heishamon_nr_flow_nr_rtc_automation_on_limit`.

## v1.1.2 (6 nodes)

Editor layout only, no runtime change: wider node spacing so the tab does not hug the left edge of the canvas. Tip: delete any previously imported "HA Bridge" tab before re-importing.

## v1.1.1 (6 nodes)

Editor layout only, no runtime change: `x`/`y` coordinates added to all nodes, so the tab renders as a clean left-to-right flow instead of all nodes stacked at the origin on import.

## v1.1.0 (6 nodes)

Fixes + coverage, re-validated against HeishaMoNR `flows (26.5.1 stable).json`:

- `chart` subkeys inside the settings objects are no longer flattened into per-data-point entities — HA records its own history of the live values.
- Fast-poll (60 s) regex now also matches `limit`: `rtc.automation_on_limit` / `automation_off_limit` and the RTC ladder limits publish every 60 s instead of only on the 10 min snapshot.
- Coverage extended beyond the `F_*` objects (all names verified present in the 26.5.1 flow, file store): `NightReductionRoomSetpoint`, `NightReductionWaterTemp`, `Schedule_conditions`, `Schedule_1..10_state` + `_toggle_item`; scalars `DHW_automation_*`, `DHW_boost_state`, `DHW_threshold_*`, `DHW_SP_HIGH/LOW`, `Quiet_Mode_Level`, `Quietmode_time`, `Previous_Quiet_Mode_Level`, `PowerfulMode`, `HolidayMode`, `Sterilization_active/Temp`, `SetForceSterilization`, `SolarFunction_active`, `Correction_0/1/2_*_on_off`.
- Mock-runtime re-test green.

## v1.0.0 (6 nodes)

Initial release of the HA bridge tab (6 nodes, ids prefixed `habridge`). Publishes all persisted HeishaMoNR settings objects plus scalar runtime globals to retained MQTT topics `heishamon/nr/<key>`, with HA MQTT discovery once per key (device "HeishaMon NR Flow"). Read-only towards the flow: only `global.get`, no writes, separate tab, no link-in/link-out wiring. Validated against HeishaMoNR 26.5.1; mock-verified (discovery once per key, fast tick state-only).

- Known edge: the mqtt out node references a broker config id from the authoring instance; on import elsewhere, select your own broker (Install step 2).
- The flow's built-in Log tab is not mirrored (tab-private context).
