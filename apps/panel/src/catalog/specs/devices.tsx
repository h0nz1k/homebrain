import type { CSSProperties } from 'react';
import { DeviceIcon } from '@homebrain/ui';
import type { DeviceIconState, DeviceKind } from '@homebrain/ui';
import type { Spec } from '../types';

/** All DeviceKind values in display order for the catalog. */
const KINDS: DeviceKind[] = [
  'minipc',
  'nas',
  'vm',
  'ct',
  'router',
  'switch-large',
  'switch-compact',
  'switch-mini',
  'ap-ceiling',
  'ap-ceiling-square',
  'ap-wall',
  'ap-outdoor',
  'internet',
  'generic',
  'dishwasher',
  'washer',
  'dryer',
  'heat-pump',
  'tv',
  'dehumidifier',
  'wine-cooler',
  'coffee-maker',
  'printer',
];

/** Appliance kinds shown in the state matrix (the TV has no animation, only a lit screen). */
const APPLIANCES: DeviceKind[] = [
  'washer',
  'dryer',
  'dishwasher',
  'heat-pump',
  'dehumidifier',
  'tv',
  'wine-cooler',
];
const STATES: Array<{ state: DeviceIconState; label: string }> = [
  { state: 'idle', label: 'idle' },
  { state: 'running', label: 'running' },
  { state: 'heating', label: 'heating' },
  { state: 'error', label: 'error' },
];

const SIZES = [24, 32, 40, 64] as const;

const LABEL_STYLE: CSSProperties = {
  fontSize: 10,
  color: 'var(--hb-t3)',
  fontFamily: 'var(--hb-font-family)',
  textAlign: 'center',
  whiteSpace: 'nowrap',
};

const CELL_STYLE: CSSProperties = {
  display: 'flex',
  flexDirection: 'column',
  alignItems: 'center',
  gap: 6,
  minWidth: 56,
};

/** DeviceIcon catalog section — shows every kind at 24/32/40/64 px; NAS bays right after nas. */
export const deviceSpecs: Spec[] = [
  {
    id: 'device-icon',
    name: 'DeviceIcon',
    summary:
      'Plochá ilustrace síťového zařízení nebo domácího spotřebiče odpovídající tvaru produktu. Škáluje 24–96 px. Barvy přes CSS tokeny se automaticky přizpůsobují tématu.',
    importName: 'DeviceIcon',
    statesLabel: 'Druhy',
    states: KINDS.flatMap((k) => (k === 'nas' ? ['nas (1b)', 'nas (2b)', 'nas (4b)'] : [k])),
    doText:
      'Použijte deviceKind() k automatickému mapování dat serveru / sítě na prop kind, u spotřebičů applianceKind().',
    dontText: 'Nevkládejte stavové barvy do ikony — umístěte Pill nebo tečku stavu vedle ní.',
    notes:
      'NAS: použijte nasBays(driveCount) → prop bays. VM/CT mají přerušovaný okraj jako signál „virtuální". Ikony ≤ 32 px zobrazují zjednodušenou variantu (data-detail="simple").',
    render: () => (
      <div
        style={{
          display: 'flex',
          flexDirection: 'column',
          gap: 32,
          padding: 8,
        }}
        data-testid="device-icon-catalog"
      >
        {SIZES.map((size) => (
          <div key={size}>
            {/* size label */}
            <div
              style={{
                fontSize: 11,
                color: 'var(--hb-t3)',
                marginBottom: 10,
                fontFamily: 'var(--hb-font-family)',
              }}
            >
              {size} px{size <= 32 ? ' — zjednodušená varianta' : ''}
            </div>
            <div
              style={{
                display: 'flex',
                flexWrap: 'wrap',
                gap: 20,
                alignItems: 'flex-end',
              }}
            >
              {KINDS.map((kind) => (
                <div key={kind} style={{ display: 'contents' }}>
                  {/* render base icon; default nas shows as "nas (2b)" */}
                  <div style={CELL_STYLE}>
                    <DeviceIcon kind={kind} size={size} title={kind} />
                    <span style={LABEL_STYLE}>{kind === 'nas' ? 'nas (2b)' : kind}</span>
                  </div>
                  {/* nas 1b and 4b immediately after the default nas (2b) */}
                  {kind === 'nas' && (
                    <>
                      <div style={CELL_STYLE}>
                        <DeviceIcon kind="nas" size={size} bays={1} title="nas 1b" />
                        <span style={LABEL_STYLE}>nas (1b)</span>
                      </div>
                      <div style={CELL_STYLE}>
                        <DeviceIcon kind="nas" size={size} bays={4} title="nas 4b" />
                        <span style={LABEL_STYLE}>nas (4b)</span>
                      </div>
                    </>
                  )}
                </div>
              ))}
            </div>
          </div>
        ))}
      </div>
    ),
  },
  {
    id: 'device-icon-state',
    name: 'DeviceIcon – stavy',
    summary:
      'Stav spotřebiče přímo v ikoně: běh / topení jako jemná animace, chyba jako malý červený odznak.',
    importName: 'DeviceIcon',
    statesLabel: 'Stavy',
    states: STATES.map((s) => s.label),
    doText: 'Stav předávejte propem state; animace se při „omezit pohyb“ sama vypne.',
    dontText: 'Nepřebarvujte celou ikonu podle stavu — chyba je jen odznak v rohu.',
    notes:
      'running a heating jsou pro ikonu totéž (heating je přirozený název u tepelného čerpadla). Síťové druhy běh ignorují, odznak chyby umí všechny.',
    render: () => (
      <div
        style={{ display: 'flex', flexDirection: 'column', gap: 24, padding: 8 }}
        data-testid="device-icon-states"
      >
        {([24, 48] as const).map((size) =>
          STATES.map(({ state, label }) => (
            <div key={`${size}-${state}`} style={{ display: 'flex', flexWrap: 'wrap', gap: 20 }}>
              <span style={{ ...LABEL_STYLE, minWidth: 96, textAlign: 'left' }}>
                {label} · {size} px
              </span>
              {APPLIANCES.map((kind) => (
                <div key={kind} style={CELL_STYLE}>
                  <DeviceIcon kind={kind} size={size} state={state} title={`${kind} ${label}`} />
                  <span style={LABEL_STYLE}>{kind}</span>
                </div>
              ))}
            </div>
          )),
        )}
        <div
          data-testid="coffee-maker-icon-states"
          style={{ display: 'flex', flexWrap: 'wrap', gap: 24 }}
        >
          {([24, 64] as const).map((size) => (
            <div key={size}>
              <div style={{ ...LABEL_STYLE, textAlign: 'left', marginBottom: 8 }}>
                Kávovar · {size} px
              </div>
              <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8 }}>
                {(
                  [
                    ['off', 'Vypnutý'],
                    ['idle', 'Zapnutý'],
                    ['running', 'Pracuje'],
                  ] as const
                ).map(([state, label]) => (
                  <div key={state} style={CELL_STYLE}>
                    <DeviceIcon kind="coffee-maker" size={size} state={state} title={label} />
                    <span style={LABEL_STYLE}>{label}</span>
                  </div>
                ))}
              </div>
            </div>
          ))}
        </div>
        <div
          data-testid="laundry-icon-states"
          style={{ display: 'flex', flexDirection: 'column', gap: 12 }}
        >
          {([24, 40, 64, 96] as const).map((size) => (
            <div key={size}>
              <div style={{ ...LABEL_STYLE, textAlign: 'left', marginBottom: 6 }}>{size} px</div>
              <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8 }}>
                {(['washer', 'dryer'] as const).map((kind) => (
                  <div key={kind} style={{ display: 'flex', gap: 8 }}>
                    {(['idle', 'running'] as const).map((state) => {
                      const name = kind === 'washer' ? 'Pračka' : 'Sušička';
                      const label = state === 'running' ? 'V chodu' : 'V klidu';
                      return (
                        <div key={state} style={CELL_STYLE}>
                          <DeviceIcon
                            kind={kind}
                            size={size}
                            state={state}
                            title={`${name} · ${label}`}
                          />
                          <span style={LABEL_STYLE}>
                            {name} · {label}
                          </span>
                        </div>
                      );
                    })}
                  </div>
                ))}
              </div>
            </div>
          ))}
        </div>
        <div data-testid="printer-icon-states">
          <div style={{ ...LABEL_STYLE, textAlign: 'left', marginBottom: 10 }}>Tiskárna</div>
          {SIZES.map((size) => (
            <div
              key={size}
              style={{ display: 'flex', flexWrap: 'wrap', gap: 12, marginBottom: 12 }}
            >
              <span style={{ ...LABEL_STYLE, minWidth: 42, textAlign: 'left' }}>{size} px</span>
              {STATES.filter(({ state }) => state !== 'heating').map(({ state, label }) => (
                <div key={state} style={CELL_STYLE}>
                  <DeviceIcon kind="printer" size={size} state={state} title={`printer ${label}`} />
                  <span style={LABEL_STYLE}>{label}</span>
                </div>
              ))}
            </div>
          ))}
        </div>
      </div>
    ),
  },
];
