import { hostWindow, navigatePanel, panelUrl } from '@homebrain/ha-client';
import { Pill } from '@homebrain/ui';
import { useEffect, useSyncExternalStore } from 'react';

const route = '/today/changelog';
const storageKey = 'homebrain.changelog.seen-version';
const versionSeen = 'homebrain-changelog-seen';
let seenInMemory: string | null = null;

function readSeenVersion(): string | null {
  try {
    return window.localStorage.getItem(storageKey) ?? seenInMemory;
  } catch {
    return seenInMemory;
  }
}

function subscribeSeen(listener: () => void) {
  window.addEventListener(versionSeen, listener);
  window.addEventListener('storage', listener);
  return () => {
    window.removeEventListener(versionSeen, listener);
    window.removeEventListener('storage', listener);
  };
}

/** Show the pending installed version across panel routes and mark it seen on opening the page. */
export function ChangelogLink({ version, active }: { version?: string; active: boolean }) {
  const seen = useSyncExternalStore(subscribeSeen, readSeenVersion);
  useEffect(() => {
    if (!active || !version || version === readSeenVersion()) return;
    seenInMemory = version;
    try {
      window.localStorage.setItem(storageKey, version);
    } catch {
      // Storage can be disabled. Keep the indicator dismissed for this page session.
    }
    window.dispatchEvent(new Event(versionSeen));
  }, [active, version]);

  const host = hostWindow();
  const search = new URLSearchParams(host.location.search);
  if (!active) {
    for (const key of [...search.keys()]) {
      if (key !== 'theme' && key !== 'session') search.delete(key);
    }
  }
  const query = search.toString();
  const destination = query ? `${route}?${query}` : route;

  return (
    <nav aria-label="Informace o HomeBrainu" className="hb-changelog-nav">
      <a
        href={panelUrl(destination)}
        aria-current={active ? 'page' : undefined}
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
        <span className="hb-changelog-nav-title">
          Co je nového
          {version && version !== seen && !active && (
            <Pill size="sm" className="hb-changelog-badge">
              Nové
            </Pill>
          )}
        </span>
        {version && <small>Verze {version}</small>}
      </a>
    </nav>
  );
}
