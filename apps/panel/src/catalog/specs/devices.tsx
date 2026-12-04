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
  'ap-wall',
  'ap-outdoor',
  'internet',
  'generic',
];

const SIZES = [24, 32, 40, 64] as const;

const NAS_BAYS = [1, 2, 4] as const;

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

/** DeviceIcon catalog section — shows every kind at 24/32/40/64 px; NAS bays at every size. */
export const deviceSpecs: Spec[] = [
  {
    id: 'device-icon',
    name: 'DeviceIcon',
    summary:
      'Plochá ilustrace síťového zařízení odpovídající tvaru produktu. Škáluje 24–72 px. Barvy přes CSS tokeny se automaticky přizpůsobují tématu.',
    importName: 'DeviceIcon',
    states: KINDS.map((k) => k),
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
              {/* all device kinds */}
              {KINDS.map((kind) => (
                <div key={kind} style={CELL_STYLE}>
                  <DeviceIcon kind={kind} size={size} title={kind} />
                  <span style={LABEL_STYLE}>{kind}</span>
                </div>
              ))}
              {/* NAS bay variants at every size */}
              {NAS_BAYS.map((bays) => (
                <div key={`nas-${bays}`} style={CELL_STYLE}>
                  <DeviceIcon kind="nas" size={size} bays={bays} title={`nas bays=${bays}`} />
                  <span style={{ ...LABEL_STYLE, color: 'var(--hb-t3)' }}>nas {bays}b</span>
                </div>
              ))}
            </div>
          </div>
        ))}
      </div>
    ),
  },
];
