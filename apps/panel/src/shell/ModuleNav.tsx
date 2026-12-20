import {
  PANEL_PATHS_BY_MODULE,
  hostWindow,
  navigatePanel,
  panelUrl,
  type HomeBrainSession,
} from '@homebrain/ha-client';
import { modules } from '../modules';
import { allowedPanels } from './sidebarLock';
import { t } from './i18n/cs';

/** Whether the session gets HomeBrain's own navigation (restricted, non-kiosk user). */
export function showsModuleNav(session: HomeBrainSession | null | undefined): boolean {
  return (
    !!session &&
    !session.isAdmin &&
    !session.kiosk &&
    (session.role === 'custom' || session.sidebarLock) &&
    allowedPanels(session).length > 0
  );
}

/**
 * HomeBrain's own navigation for a restricted user (role „Vlastní“ or a locked HA sidebar):
 * links only to the modules in the session's `modules`. Other users navigate with the Home
 * Assistant sidebar and never see it. Hiding a link is UX – the server authorises each call.
 */
export function ModuleNav({ session, current }: { session: HomeBrainSession; current: string }) {
  // Dev/test query (`?session=`, `?theme=`) travels along like in the changelog link.
  const search = new URLSearchParams(hostWindow().location.search);
  for (const key of [...search.keys()]) {
    if (key !== 'theme' && key !== 'session') search.delete(key);
  }
  const query = search.toString();
  // Panel order, like the Home Assistant sidebar.
  const order = Object.keys(PANEL_PATHS_BY_MODULE);
  const items = modules
    .filter((module) => module.id in session.modules && order.includes(module.id))
    .sort((a, b) => order.indexOf(a.id) - order.indexOf(b.id));
  return (
    <nav aria-label={t('navigation')} className="hb-module-nav" data-testid="hb-module-nav">
      {items.map((module) => {
        // The query rides on a sub-path segment: `panelUrl` maps the first segment only.
        const destination = query ? `/${module.id}/?${query}` : `/${module.id}`;
        const active = module.id === current;
        return (
          <a
            key={module.id}
            href={panelUrl(destination)}
            aria-current={active ? 'page' : undefined}
            data-testid={`hb-module-nav-${module.id}`}
            onClick={(event) => {
              if (
                event.button !== 0 ||
                event.ctrlKey ||
                event.metaKey ||
                event.shiftKey ||
                event.altKey
              )
                return;
              event.preventDefault();
              if (!active) navigatePanel(destination);
            }}
          >
            {module.titleCs}
          </a>
        );
      })}
    </nav>
  );
}
