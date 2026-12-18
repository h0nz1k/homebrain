import { createRoot, type Root } from 'react-dom/client';
import { createEntityStore, navigatePanel, type HassLike } from '@homebrain/ha-client';
import { App, isKioskPanel } from '../shell/App';
import { t } from '../shell/i18n/cs';
type PanelInfo = {
  config?: { legacy?: boolean; module?: string; kiosk?: boolean; version?: string };
};

/** Bridge HA's panel info and sub-route to the React shell for the lifetime of the element. */
export class HomebrainPanel extends HTMLElement {
  private root?: Root;
  private currentHass?: HassLike;
  private currentNarrow = false;
  private currentRoute = { path: '' };
  private currentPanel?: PanelInfo;
  readonly entityStore = createEntityStore();
  private readonly fetchWithAuth = (path: string, init?: RequestInit) => {
    const hass = this.currentHass;
    if (!hass?.fetchWithAuth) return Promise.reject(new Error('fetchWithAuth unavailable'));
    return hass.fetchWithAuth(path, init);
  };
  set hass(value: HassLike) {
    const previous = this.currentHass;
    this.currentHass = value;
    this.entityStore.update(value.states);
    if (
      !previous ||
      previous.connection !== value.connection ||
      previous.themes?.darkMode !== value.themes?.darkMode
    ) {
      this.render();
    }
  }
  get hass(): HassLike | undefined {
    return this.currentHass;
  }
  set narrow(value: boolean) {
    this.currentNarrow = value;
    this.render();
  }
  get narrow() {
    return this.currentNarrow;
  }
  set route(value: { path: string }) {
    this.currentRoute = value;
    this.render();
  }
  get route() {
    return this.currentRoute;
  }
  set panel(value: PanelInfo | undefined) {
    this.currentPanel = value;
    this.render();
  }
  get panel() {
    return this.currentPanel;
  }

  connectedCallback() {
    this.root ??= createRoot(this);
    this.render();
  }
  disconnectedCallback() {
    this.root?.unmount();
    this.root = undefined;
  }
  private render() {
    if (!this.root) return;
    if (this.currentPanel?.config?.legacy) {
      navigatePanel('/today', true);
      return;
    }
    const module = this.currentPanel?.config?.module || 'today';
    this.root?.render(
      this.currentHass ? (
        <App
          store={this.entityStore}
          connection={this.currentHass.connection}
          fetchWithAuth={this.currentHass.fetchWithAuth ? this.fetchWithAuth : undefined}
          narrow={this.currentNarrow}
          moduleId={module}
          installedVersion={this.currentPanel?.config?.version}
          route={this.currentRoute}
          onToggleMenu={() =>
            this.dispatchEvent(new Event('hass-toggle-menu', { bubbles: true, composed: true }))
          }
          darkMode={this.currentHass.themes?.darkMode}
          kioskPanel={isKioskPanel(this.currentPanel)}
        />
      ) : (
        <p>{t('waiting')}</p>
      ),
    );
  }
}
export function defineHomebrainPanel() {
  if (!customElements.get('homebrain-panel'))
    customElements.define('homebrain-panel', HomebrainPanel);
}
