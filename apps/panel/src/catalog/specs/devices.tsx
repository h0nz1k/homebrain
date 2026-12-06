import type { CSSProperties } from 'react';
import { DeviceIcon } from '@homebrain/ui';
import type { DeviceKind } from '@homebrain/ui';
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
      'Plochá ilustrace síťového zařízení odpovídající tvaru produktu. Škáluje 24–64 px. Barvy přes CSS tokeny se automaticky přizpůsobují tématu.',
    importName: 'DeviceIcon',
    statesLabel: 'Druhy',
    states: KINDS.flatMap((k) => (k === 'nas' ? ['nas (1b)', 'nas (2b)', 'nas (4b)'] : [k])),
    doText: 'Použijte deviceKind() k automatickému mapování dat serveru / sítě na prop kind.',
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
];
