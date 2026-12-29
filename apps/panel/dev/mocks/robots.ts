import {
  buildRobot,
  createPresetsDemo,
  createRobotsDemo,
  createRobotsUiMemoryDemo,
  createSchedulesDemo,
  demoHistory,
  DOCK_ACTION_KEYS,
  demoVectorMap,
  parseVectorMap,
  roomAt,
  narrowRoomMap,
  type DemoScene,
  type RobotsScenario,
} from '@homebrain/module-robots';
import type { DevHass, WsHandlers } from './shared.js';

/**
 * Roboti: synthetic vacuums, vector maps, presets and schedules. `?robots=<scenario>`,
 * `?robots=docked|emptying|washing|drying|dock-error` exercises the dock controls.
 * `?presets=demo`, `?schedules=demo`, `?photos=a,b,c`, `?otoceni=90|180|270`, `?drahaod=<0–1>`,
 * `?scena=kuchyne|chodba|dok`, `?mistnost=uzka`, `?vektor=chyba`, `?mapapoll=<ms>`,
 * `?historie=demo|prazdna` (cleaning history; default = demo), `?stari=1` (robot 1 state and
 * map image older than the data-age thresholds, docked robot 3 map image 30 h old),
 * `?mapa3d=prehled|pohyb|dok|bez-webgl` (3D demo scenarios),
 * `?dvefaze=vysava|ceka|zruseno|pozastaveno` (robot 3 two-phase „Vysát, potom vytřít“ state, #277),
 * `?nevytreno=<two-phase reason>` (with `?schedules=demo`: the daily plan's last run lost its mop
 * phase, logged as `mop_<reason>`).
 */
export function addRobotsDemo({ hass, now, refresh }: DevHass) {
  const pageLoadedAt = Date.now();
  const params = new URLSearchParams(location.search);
  const map3d = params.get('mapa3d');
  const routeStartRaw = params.get('drahaod') ?? (map3d === 'pohyb' ? '0.2' : null);
  const mapScene =
    params.get('scena') ?? (map3d === 'dok' ? 'dok' : map3d === 'prehled' ? 'kuchyne' : null);
  if (map3d === 'bez-webgl') {
    const getContext = HTMLCanvasElement.prototype.getContext;
    Object.defineProperty(HTMLCanvasElement.prototype, 'getContext', {
      value(this: HTMLCanvasElement, kind: string, options?: unknown) {
        return kind === 'webgl2' ? null : Reflect.apply(getContext, this, [kind, options]);
      },
    });
  }
  const routeStart =
    routeStartRaw !== null && Number(routeStartRaw) >= 0 && Number(routeStartRaw) < 1
      ? Number(routeStartRaw)
      : null;
  const robotsDemo = createRobotsDemo(
    now.getTime(),
    (params.get('robots') as RobotsScenario | null) ?? (map3d === 'dok' ? 'docked' : 'default'),
  );
  Object.assign(hass.states, robotsDemo.states);
  const query = new URLSearchParams(location.search);
  if (query.get('stari') === '1') {
    // Data age: robot 1 reported 3 min ago, its map image 6 min ago (no fetching involved).
    const stale = (minutes: number) => new Date(now.getTime() - minutes * 60_000).toISOString();
    for (const [key, id] of Object.entries(robotsDemo.bindings))
      if (key.startsWith('robot1_') && hass.states[id])
        hass.states[id] = { ...hass.states[id]!, last_updated: stale(3) };
    const images: [string | undefined, number][] = [
      [robotsDemo.bindings.robot1_map_image, 6],
      // In the dock the map age shows only after a day.
      [robotsDemo.bindings.robot3_map_image, 30 * 60],
    ];
    for (const [image, minutes] of images)
      if (image && hass.states[image])
        hass.states[image] = {
          ...hass.states[image]!,
          state: stale(minutes),
          last_updated: stale(minutes),
        };
  }
  const history = demoHistory(
    now.getTime(),
    query.get('historie') === 'prazdna' ? 'empty' : 'demo',
  );
  // Two-phase „Vysát, potom vytřít“ (#277): mop phase per slot, shown through the history answer.
  const twoPhase: Record<string, unknown> = {};
  const twoPhaseSeed = query.get('dvefaze');
  if (twoPhaseSeed === 'vysava') twoPhase['3'] = { state: 'vacuum' };
  if (twoPhaseSeed === 'ceka') twoPhase['3'] = { state: 'waiting' };
  if (twoPhaseSeed === 'zruseno')
    twoPhase['3'] = { state: 'cancelled', reason: 'ended_early', at: now.toISOString() };
  if (twoPhaseSeed === 'pozastaveno')
    twoPhase['3'] = { state: 'cancelled', reason: 'paused', at: now.toISOString() };
  const historyAnswer = () => {
    const robots: Record<string, unknown> = { ...history };
    for (const [slot, state] of Object.entries(twoPhase))
      if (state)
        robots[slot] = {
          ...((history as Record<string, object>)[slot] ?? {
            last_cleaned: [],
            runs: [],
            active: null,
          }),
          two_phase: state,
        };
    return { robots };
  };
  // Dev only: service calls from the Roboti panel are recorded, never sent anywhere.
  const robotCalls: unknown[] = [];
  (window as unknown as { __hbRobotCalls: unknown[] }).__hbRobotCalls = robotCalls;
  // Presets/defaults backend mock: a start records the service calls the integration would send.
  const robotsUiDemo = createRobotsUiMemoryDemo();
  const presetsDemo = createPresetsDemo(
    (slot) => {
      const meta = robotsGet().robots.find((robot) => robot.slot === slot);
      return meta
        ? buildRobot(slot, robotsDemo.bindings, (id) => (id ? hass.states[id] : undefined), meta)
        : null;
    },
    (message) => robotCalls.push(message),
    (slot) => {
      twoPhase[String(slot)] = { state: 'vacuum' };
    },
  );
  // `?presets=demo`: two saved presets + a remembered default on robot 1 (screenshots).
  if (new URLSearchParams(location.search).get('presets') === 'demo') {
    const save = presetsDemo.handlers['homebrain/robots/presets/save'];
    save({
      slot: 1,
      preset: {
        name: 'Rychlé vysátí',
        mode: 'vacuum',
        fan: 'turbo',
        water: null,
        route: null,
        passes: 1,
        rooms: [],
      },
    });
    save({
      slot: 1,
      preset: {
        name: 'Důkladné vytření 2×',
        mode: 'mop',
        fan: null,
        water: 'intense',
        route: 'deep',
        passes: 2,
        rooms: [3, 2],
      },
    });
    presetsDemo.handlers['homebrain/robots/defaults/set']({
      slot: 1,
      defaults: { mode: 'both', fan: 'balanced', water: null, route: null, passes: 1 },
    });
  }
  // Schedules backend mock (no robot ever starts); `?schedules=demo` seeds two plans + results.
  const schedulesDemo = createSchedulesDemo();
  if (new URLSearchParams(location.search).get('schedules') === 'demo') {
    const quick = presetsDemo.data['1']?.presets[0]?.id ?? null;
    const save = schedulesDemo.handlers['homebrain/robots/schedules/save'];
    const daily = save({
      schedule: {
        name: 'Chodba potichu',
        slot: 1,
        preset_id: null,
        settings: { mode: 'vacuum', fan: 'quiet', water: null, route: null, passes: 1 },
        rooms: [2],
        days: [0, 1, 2, 3, 4, 5, 6],
        time: '09:30',
        enabled: true,
      },
    }).schedule;
    const wednesday = save({
      schedule: {
        name: 'Středeční vytírání',
        slot: 1,
        preset_id: presetsDemo.data['1']?.presets[1]?.id ?? quick,
        settings: null,
        rooms: [],
        days: [2],
        time: '13:00',
        enabled: true,
      },
    }).schedule;
    save({
      schedule: {
        name: 'Víkendový úklid',
        slot: 1,
        preset_id: quick,
        settings: null,
        rooms: [],
        days: [5, 6],
        time: '08:00',
        enabled: false,
      },
    });
    const day = new Date(Date.now() - 86_400_000).toISOString();
    schedulesDemo.addRun({
      schedule_id: daily.id,
      name: daily.name,
      slot: 1,
      at: day,
      result: 'ok',
      reason: null,
      attempts: 1,
      manual: false,
    });
    schedulesDemo.addRun({
      schedule_id: wednesday.id,
      name: wednesday.name,
      slot: 1,
      at: day,
      result: 'gave_up',
      reason: 'battery',
      attempts: 3,
      manual: false,
    });
    const mopReason = new URLSearchParams(location.search).get('nevytreno');
    if (mopReason)
      schedulesDemo.addRun({
        schedule_id: daily.id,
        name: daily.name,
        slot: 1,
        at: new Date(Date.now() - 3_600_000).toISOString(),
        result: 'failed',
        reason: `mop_${mopReason}`,
        attempts: 1,
        manual: false,
      });
  }
  function robotsGet(): { robots: (typeof robotsDemo.ws.robots)[number][] } {
    const rooms = (globalThis as { __HB_ROBOT_ROOMS__?: { id: number; name: string }[] })
      .__HB_ROBOT_ROOMS__;
    // `?photos=a,b,c`: robot N uses the photo set `/local/homebrain/robots/<name N>/` (dev server
    // serves a local folder via HB_ROBOT_PHOTOS_DIR; e2e routes synthetic images).
    const photos = new URLSearchParams(location.search).get('photos')?.split(',') ?? [];
    if (photos.length && !rooms)
      return {
        robots: robotsDemo.ws.robots.map((r, i) =>
          photos[i] ? { ...r, image: `/local/homebrain/robots/${photos[i]}/` } : r,
        ),
      };
    if (!rooms) return robotsDemo.ws;
    return {
      robots: robotsDemo.ws.robots.map((r, i) =>
        i === 0 ? { ...r, maps: r.maps.map((m) => ({ ...m, rooms })) } : r,
      ),
    };
  }
  // Invented vector plans; robot 1 advances one step per `?mapapoll` tick, robot 3 = PNG fallback.
  // `window.__HB_ROBOT_MAP__` (set by a local shot script) renders a locally parsed plan.
  const mapAnswer = (message: unknown): unknown =>
    new URLSearchParams(location.search).get('mistnost') === 'uzka'
      ? narrowRoomMap()
      : new URLSearchParams(location.search).get('vektor') === 'chyba'
        ? { available: false, reason: 'parse_failed' }
        : (globalThis as { __HB_ROBOT_MAP__?: unknown }).__HB_ROBOT_MAP__
          ? {
              available: true,
              map: (globalThis as { __HB_ROBOT_MAP__?: unknown }).__HB_ROBOT_MAP__,
            }
          : demoVectorMap(
              Number((message as { slot?: number }).slot),
              // `?drahaod=<0–1>`: start there at page load (wrap-free e2e, #38), else wall clock.
              routeStart === null ? Date.now() : Date.now() - pageLoadedAt,
              Number(new URLSearchParams(location.search).get('mapapoll')) || 30_000,
              // `?scena=kuchyne|chodba|dok`: fixed robot pose (deterministic shots and e2e).
              mapScene as DemoScene | null,
              routeStart,
            );
  /** Like HA: `current_room` follows the room under the robot on the same map refresh. */
  function followPose(slot: number, answer: unknown): unknown {
    const parsed = parseVectorMap(answer);
    const sensor = robotsDemo.bindings[`robot${slot}_current_room`];
    if (!parsed.available || !parsed.map.robot || !sensor || !hass.states[sensor]) return answer;
    const id = roomAt(parsed.map, parsed.map.robot.x, parsed.map.robot.y);
    const meta = robotsDemo.ws.robots.find((robot) => robot.slot === slot);
    const name = meta?.maps[0]?.rooms.find((room) => room.id === id)?.name;
    if (name && hass.states[sensor]!.state !== name) {
      hass.states[sensor] = { ...hass.states[sensor]!, state: name };
      globalThis.setTimeout(refresh, 0);
    }
    return answer;
  }
  const handlers: WsHandlers = {
    // `window.__HB_ROBOT_ROOMS__` (local shot script): placeholder room names for robot 1.
    // `?otoceni=90|180|270`: robot 1 map rotated like the per-robot option.
    'homebrain/robots/get': () => {
      const rot = Number(new URLSearchParams(location.search).get('otoceni')) || 0;
      const ws = robotsGet();
      return rot
        ? { robots: ws.robots.map((r, i) => (i === 0 ? { ...r, rotation: rot } : r)) }
        : ws;
    },
    'homebrain/robots/map': (message: unknown) =>
      followPose(Number((message as { slot?: number }).slot), mapAnswer(message)),
    // Cleaning history (HA states only in the integration); `?historie=prazdna` = empty state.
    'homebrain/robots/history': historyAnswer,
    'homebrain/robots/two_phase/cancel': (message: unknown) => {
      robotCalls.push(message);
      const slot = String((message as { slot?: number }).slot);
      const pending = twoPhase[slot] as { state?: string } | undefined;
      const cancelled = !!pending && pending.state !== 'cancelled';
      if (cancelled) delete twoPhase[slot];
      return { cancelled };
    },
    'homebrain/robots/history/subscribe': { slot: 0 },
    'homebrain/robots/history/mark': () => ({ ok: true }),
    // Raster base layers of the demo plans (scripts/build_robot_demo_rasters.py); a local shot
    // script may inject its own via `window.__HB_ROBOT_RASTER__ = { light, dark }` (data URLs).
    'auth/sign_path': (message: unknown) => {
      const path = String((message as { path?: string }).path ?? '');
      const hit =
        /^\/api\/homebrain\/robots\/map\/(\d)\/[^/]+\/((?:light|dark)(?:-walls)?)\.png$/.exec(path);
      if (!hit) return { path };
      const injected = (globalThis as { __HB_ROBOT_RASTER__?: Record<string, string> })
        .__HB_ROBOT_RASTER__;
      return {
        path:
          injected?.[hit[2]!] ??
          new URL(`../../src/dev-assets/robots/demo-${hit[1]}-${hit[2]}.png`, import.meta.url).href,
      };
    },
    ...presetsDemo.handlers,
    ...robotsUiDemo.handlers,
    ...schedulesDemo.handlers,
  };
  return {
    bindings: robotsDemo.bindings,
    handlers,
    /** Simulate dock feedback and record service calls made by the panel. */
    onCallService(message: unknown) {
      const call = message as {
        domain?: string;
        service?: string;
        service_data?: { value?: number; command?: string; params?: { error_code?: number } };
        target?: { entity_id?: string };
      };
      if (
        call.domain === 'vacuum' &&
        call.service === 'send_command' &&
        call.service_data?.command === 'resolve_error'
      ) {
        const vacuumId = call.target?.entity_id ?? '';
        const slot = Number(/^vacuum\.demo_robot_(\d+)$/.exec(vacuumId)?.[1] ?? 0);
        if (slot) {
          const dockId = robotsDemo.bindings[`robot${slot}_dock_error`];
          if (dockId && hass.states[dockId]) {
            const stamp = new Date().toISOString();
            hass.states[dockId] = {
              ...hass.states[dockId]!,
              state: 'ok',
              last_updated: stamp,
            };
          }
          const cleanWater = robotsDemo.bindings[`robot${slot}_clean_water`];
          const applyOk = () => {
            if (cleanWater && hass.states[cleanWater]) {
              hass.states[cleanWater] = { ...hass.states[cleanWater]!, state: 'off' };
            }
            refresh();
          };
          // One frame of pending UI before the store sees dock_error „ok“ (e2e, dev screenshots).
          globalThis.setTimeout(applyOk, 120);
        }
      }
      if (call.domain === 'switch' && (call.service === 'turn_on' || call.service === 'turn_off')) {
        const entityId = call.target?.entity_id ?? '';
        const slot = robotsDemo.ws.robots.find(({ slot }) =>
          DOCK_ACTION_KEYS.some((key) => robotsDemo.bindings[`robot${slot}_${key}`] === entityId),
        )?.slot;
        const state = hass.states[entityId];
        if (slot && state) {
          const on = call.service === 'turn_on';
          hass.states[entityId] = { ...state, state: on ? 'on' : 'off' };
          const statusId = robotsDemo.bindings[`robot${slot}_status`]!;
          const status = hass.states[statusId];
          if (status && entityId !== robotsDemo.bindings[`robot${slot}_dock_mop_drying`]) {
            const running =
              entityId === robotsDemo.bindings[`robot${slot}_dock_dust_emptying`]
                ? 'emptying_the_bin'
                : 'washing_the_mop';
            hass.states[statusId] = { ...status, state: on ? running : 'charging_complete' };
          }
          refresh();
        }
      }
      applySettingCall(call);
      robotCalls.push(message);
    },
  };
  /** Settings sheet writes land on the synthetic entity; `?nastaveni=chyba` makes them fail. */
  function applySettingCall(call: {
    domain?: string;
    service?: string;
    service_data?: Record<string, unknown>;
    target?: { entity_id?: string };
  }) {
    const entityId = call.target?.entity_id ?? '';
    const isSetting = Object.entries(robotsDemo.bindings).some(
      ([key, id]) => id === entityId && SETTING_KEY.test(key),
    );
    const locate = call.domain === 'vacuum' && call.service === 'locate';
    if (!isSetting && !locate) return;
    if (params.get('nastaveni') === 'chyba') throw new Error('Robot neodpovídá');
    const state = hass.states[entityId];
    if (!state || locate) return;
    const data = call.service_data ?? {};
    const next =
      call.service === 'turn_on'
        ? 'on'
        : call.service === 'turn_off'
          ? 'off'
          : call.domain === 'number'
            ? String(data.value)
            : call.domain === 'time'
              ? String(data.time)
              : String(data.option);
    hass.states[entityId] = { ...state, state: next, last_updated: new Date().toISOString() };
    refresh();
  }
}
const SETTING_KEY =
  /^robot\d_(volume|do_not_disturb|dnd_start|dnd_end|child_lock|dust_collection)$/;
