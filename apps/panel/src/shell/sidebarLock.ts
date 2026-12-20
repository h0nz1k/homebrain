/**
 * Lock the Home Assistant sidebar of a restricted user to the allowed HomeBrain panels.
 *
 * Why: a user who only gets a few panels (issue #249) should not have to wade through the
 * rest of Home Assistant. The frontend keeps the sidebar per user on the server
 * (`frontend/set_user_data`, key `sidebar`: `{ panelOrder, hiddenPanels }` with panel url
 * paths; HA 2025.6+) and the per-user default panel in key `core` (`default_panel`;
 * HA 2025.12+, older versions ignore the field). A user may only write their own data.
 *
 * Where it ends: this is UX, not security – the user can still type any URL and undo the
 * change in their HA profile. Fixed items (profile, notifications) cannot be hidden, and
 * switching the lock off does not restore the previous sidebar.
 */
import {
  PANEL_PATHS_BY_MODULE,
  type ConnectionLike,
  type HomeBrainSession,
} from '@homebrain/ha-client';

type SidebarData = { panelOrder?: unknown; hiddenPanels?: unknown };
/** HA renders these itself; they are not part of the sidebar's hidden/order lists. */
const FIXED_PANELS = new Set(['profile', 'config', 'notfound']);

function sameList(value: unknown, target: string[]): boolean {
  return (
    Array.isArray(value) &&
    value.length === target.length &&
    value.every((item, index) => item === target[index])
  );
}

function record(value: unknown): Record<string, unknown> {
  return typeof value === 'object' && value !== null ? (value as Record<string, unknown>) : {};
}

function send(connection: ConnectionLike, message: Record<string, unknown> & { type: string }) {
  return connection.sendMessagePromise<unknown>(message as { type: string });
}

/** Allowed HomeBrain panel url paths in panel order. */
export function allowedPanels(session: HomeBrainSession): string[] {
  return Object.entries(PANEL_PATHS_BY_MODULE)
    .filter(([module]) => module in session.modules)
    .map(([, path]) => path);
}

/**
 * Write the sidebar (and default panel) of the session's own user when it differs from the
 * target. Returns whether anything was written; failures are swallowed (older HA, offline).
 */
export async function syncSidebarLock(
  connection: ConnectionLike,
  session: HomeBrainSession,
): Promise<boolean> {
  if (!session.sidebarLock || session.isAdmin) return false;
  const allowed = allowedPanels(session);
  if (!allowed.length) return false;
  let written = false;
  try {
    const panels = record(await send(connection, { type: 'get_panels' }));
    const hidden = Object.keys(panels)
      .filter((path) => !allowed.includes(path) && !FIXED_PANELS.has(path))
      .sort();
    const sidebar = record(
      await send(connection, { type: 'frontend/get_user_data', key: 'sidebar' }),
    ).value as SidebarData | null | undefined;
    if (!sameList(sidebar?.hiddenPanels, hidden) || !sameList(sidebar?.panelOrder, allowed)) {
      await send(connection, {
        type: 'frontend/set_user_data',
        key: 'sidebar',
        value: { panelOrder: allowed, hiddenPanels: hidden },
      });
      written = true;
    }
    // The default panel can never be hidden, so it has to be one of the allowed panels.
    const core = record(
      record(await send(connection, { type: 'frontend/get_user_data', key: 'core' })).value,
    );
    if (typeof core.default_panel !== 'string' || !allowed.includes(core.default_panel)) {
      await send(connection, {
        type: 'frontend/set_user_data',
        key: 'core',
        value: { ...core, default_panel: allowed[0] },
      });
      written = true;
    }
  } catch {
    // UX only: never block the panel on it.
  }
  return written;
}
