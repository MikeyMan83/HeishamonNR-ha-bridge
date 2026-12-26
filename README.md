# HeishamonNR-ha-bridge

Importable Node-RED tab for [HeishaMoNR](https://github.com/edterbak/HeishaMoNR) that pushes **all flow settings and automation state** to MQTT with Home Assistant auto-discovery, so every internal value becomes a normal HA sensor with history. Since v1.2.0 the tab keeps itself current from this repo, in line with [HeishamonNR-update-tab](https://github.com/MikeyMan83/HeishamonNR-update-tab); since v1.5.4 the dashboard shows status only and updates are driven from the Flow manager tab.

- Flow file: [`ha-bridge-flow.json`](ha-bridge-flow.json), **v1.5.8** (see [`version.json`](version.json) and [`CHANGELOG.md`](CHANGELOG.md)); all node ids prefixed `habridge`, so an import never collides with package ids. Nodes carry editor coordinates, so the tab lays out cleanly on import: delete any previously imported "HA Bridge" tab first (including its dashboard items), so the new positions apply and ids do not clash.

## Why

HeishaMoNR exposes machine data to MQTT (`panasonic_heat_pump/...`), but keeps its entire settings layer (RTC trigger/revert/ladder, SmartStart, CCC, solar, cool, pump speed) inside Node-RED globals. HA never sees those values, so you cannot chart or alarm on them, and a flow update can silently restore defaults (RTC defaults are 3.0 / 1.0) without you noticing.

## What it publishes

- All persisted settings objects, flattened to dotted keys: `F_RTC`, `F_SS`, `F_CCC`, `F_SOLAR`, `F_COOL`, `F_ReducePumpSpeed`, plus `NightReductionRoomSetpoint`, `NightReductionWaterTemp`, `Schedule_conditions` and the full scheduler rows `Schedule_1..10` with per-row `state`, `toggle_item`, `action`, `setpoint`, `target`, `hour`, `minutes`, `day`, `override`, `topic` and `condition` (read from global `file` storage; nothing in Ed's flow is modified, no link-in/link-out wiring needed). Chart caches are skipped; `setpoint`/`target` do not exist in 26.5.1 and are skipped when undefined.
- Scalar runtime globals, including the heater element readback (`TOP97_Heater_Start_Delta`, `TOP98_Heater_Stop_Delta`, `TOP96_Heater_Delay_Time`, ...), DHW automation/setpoints, quiet/powerful/holiday, sterilization, and the three correction-function switches. Watched scalars that the flow leaves undefined publish as `unset` (on the live authoring system this exposed `Quiet_Mode_Level` etc. as `unset`, the readback side of the quiet-mode issue).
- MQTT state topics: `heishamon/nr/<key>` (retained). Discovery configs publish once per key per bridge version, plus once per typing transition; device **HeishaMon NR Flow**. Poll rates: state-like keys every 60 s, full snapshot every 10 min.
- **Sticky typing** (v1.5.6 introduced it for `state_class`, v1.5.7 extends it to `device_class` and unit): a numeric payload publishes `state_class: measurement` plus the key's `device_class`/`unit_of_measurement` from an explicit per-key map (since v1.5.5, replacing the v1.3.3 substring heuristics: temperature °C incl. `nr.T_zone_1` and the RTC/CCC/SoftStart curve keys, humidity %, duration s/min, power kW), so HA builds long-term statistics (hourly mean/min/max) for the numeric `nr_*` entities. Any other payload (`'unset'`, `pump.ActiveMode 'HEAT'`, scheduler day names) publishes an untyped plain sensor: no `state_class`, and no `device_class`/unit either, because HA rejects a non-numeric state both on a measurement sensor (the v1.5.5 failure) and on a numeric device class (the v1.5.6 failure: 3 entities stuck on `unknown`). The first real value restores the full typing with exactly one config republish (`nr.HAB_version` is excluded from typing). Timestamp keys (epoch keys `DHW_last_at_*`, `cool.*_timestamp` and the heartbeat `nr.HAB_last_publish`) keep `device_class: timestamp` and publish ISO 8601. Structurally-unset readback slots (scheduler action/day/condition, quiet/holiday/powerful scalars) carry `entity_category: diagnostic` but stay enabled; empty-string globals publish `unset` instead of an empty retained payload (HA rendered those as unknown).

## Dashboard tab

Since v1.5.4 a single full-width **Status** group (`ui_group` of width 12): `Version` (boot-refreshed, also after a self-update), `Values` (number of published values, full snapshot) and `Last publish` (fast + full timestamps). Fed by the publisher's second output, refreshed every 60 s.

The former **Update** group ([Check for updates], the **Update status** field, [Update from GitHub], [Rollback last update]) was retired in v1.5.4: the Flow manager owns checking and updating - its state-aware bridge row button sends `{ payload: 'update' }` to the same brain, and the FM boot check refreshes the report after every restart. The machinery (check, update, rollback incl. the pre-update snapshot) stays in the flow as machine contract; the retired widget outputs stay present but unwired.

## Self-update (driven from the Flow manager)

An update press (the Flow manager's bridge row button sends `{ payload: 'update' }`) checks and applies in one go, following the update tab's trust model:

- Pinned URLs only (`raw.githubusercontent.com` or `api.github.com/repos` under `MikeyMan83/HeishamonNR-ha-bridge`); a tampered `flowUrl` outside the repo is refused. Since v1.5.0 `version.json` is fetched via the GitHub contents API (base64 envelope, no cache-buster). The flow file follows `version.json`'s pinned `flowUrl`, which stays on the raw URL by design: pre-1.5.0 brains only accept a raw-pinned `flowUrl`, so the raw form is the one bootstrap every brain generation can use (a live 1.3.3 tab refuses an API-pinned flowUrl; the v1.5.0 post-release fix); the 1.5.0 brain accepts both forms and appends a cache-buster to raw fetches, defeating the raw CDN lag.
- Download validation: JSON array, every id `habridge.*`-prefixed, unique ids, tab node present, and the version inside the tab info must match `version.json` (wrong file = refused, nothing changes).
- Dashboard-family guard: an update whose `ui-*` config node types belong to the other dashboard package (DB1 ↔ DB2) is refused before deploy: the Update button can never move the tab out of the current menu; such a file must be imported manually.
- Running flows are read via the loopback Admin API (`http://127.0.0.1:1880`, or the `HAB_ADMIN_BASE` / `WPU_ADMIN_BASE` env var). If the editor is protected, the tab logs in once via `/auth/token` with the `HAB_ADMIN_USER` / `HAB_ADMIN_PASS` env vars (`WPU_ADMIN_*` also works); credentials never sit in the flow or context.
- The merge replaces **only** `habridge.*` nodes; personal tabs, the WP update tab and everything else are untouched. If the pinned MQTT broker config id does not exist locally, the bridge nodes are rewritten to the locally most-used broker (broker rescue).
- Palette pre-flight (v1.4.0, backported from ClimateNR/SomfyNR; scoped in v1.5.2): before the deploy POST, `GET /nodes` verifies the node types of the update's own `habridge.*` nodes are installed; a missing type refuses the update ("nothing was deployed") instead of breaking the tab at restart. `tab`/`group` editor constructs are exempt. Since v1.5.2 the check covers only the nodes this update brings in - the tab updaters' trust model - so pre-existing nodes elsewhere on the instance (already running there, re-deployed unchanged) can no longer block the bridge; the updater works on any instance regardless of pre-existing garbage.
- Deploys atomically via `POST /flows` with rev conflict detection (409 = a deploy raced you, press again).
- **Rollback (v1.4.0)**: every update snapshots the pre-update flows first (deep copy, node context: survives deploys, cleared by a Node-RED process restart). The rollback re-deploys that snapshot, reading the current flows first so the POST carries a fresh rev. Since v1.5.4 there is no rollback button on the dashboard; the machine stays and can be triggered with an injected `{ payload: 'rollback' }` message. After an update the success toast may not appear (the flow replaces itself): the **Version** field booting to the new value is the confirmation.

## Not included (by design)

- The flow's built-in **Log tab** (scrolling `debuglog` table). It is tab-private flow context, unreachable from a separate tab without wiring into Ed's flow (which this bridge deliberately never does). For settings and trigger events, the sensors' HA history is the log.

## Install

1. Delete any previously imported "HA Bridge" tab completely first (editor tab + its dashboard items), then Node-RED menu > Import > select `ha-bridge-flow.json` > Import (as a new flow) > Deploy. Both an "HA Bridge" editor tab and an "HA Bridge" dashboard tab appear.
2. Open the single MQTT out node; if the broker is not pre-filled, select your own broker config.
3. From now on the Flow manager keeps the tab current ([Update] on its bridge row); the dashboard shows status only.

## Verify after install

- The dashboard `Version` field shows `Running bridge version 1.5.8.` after the boot refresh; the same version is published to HA as sensor `nr.HAB_version`.
- `rtc.automation_on_limit` (entity `sensor.heishamon_nr_flow_nr_rtc_automation_on_limit`) should equal your RTC "revert" value. If you see 3.0/1.0, a flow update restored defaults: set them again.
- `TOP97_Heater_Start_Delta` should read -3 on J-series units with factory element settings.

## Version

Current: **1.5.8**, see [`version.json`](version.json) and [`CHANGELOG.md`](CHANGELOG.md). The tab node's info field also carries the version. Validated against HeishaMoNR flow **26.5.1 (stable)**; the bridge is expected to survive HeishaMoNR updates as long as the global storage objects keep their names.

## Notes

- Do not combine with earlier `wp-telemetry.json` versions (different topic prefix, would duplicate entities).
- Flow tested via `test/harness.js` (163 checks, committed like update-tab's harness): it runs the real flow funcs against a mocked runtime, covering the phased updater state machine incl. 401/token retry, v1 and v2 Admin API shapes, broker rescue, rev conflict, tampered URL and foreign-id refusal, discovery-once, fast/full tick filtering, publish stats, the v1.5.5 per-key discovery metadata, the sticky-typing transitions (state_class since v1.5.6, device_class since v1.5.7), and the exact user-visible sentence templates. Since v1.5.8: the self-update is boot-verified (the brain writes a deploying marker to the flow file store before the deploy POST; the boot Version-field function turns it into a verified-at-boot verdict or an incomplete-deploy failure, so the recorded update status can no longer stay outdated after a successful update restart - NR-Somfy v0.7.15 pattern).
- HeishaMoNR itself is by [edterbak](https://github.com/edterbak/HeishaMoNR). This bridge: MIT license.
