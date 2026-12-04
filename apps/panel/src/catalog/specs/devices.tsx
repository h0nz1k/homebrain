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

const SIZES = [28, 40, 64] as const;

/** DeviceIcon catalog section — shows every kind at 28/40/64 px with kind label. */
export const deviceSpecs: Spec[] = [
  {
    id: 'device-icon',
    name: 'DeviceIcon',
    summary:
      'Flat form-factor icon for network devices. Scales 24–72 px. Colour tokens auto-adapt to theme.',
    importName: 'DeviceIcon',
    states: KINDS.map((k) => k),
    doText: 'Use deviceKind() to map server/network data to the kind prop automatically.',
    dontText: 'Put status colours inside the icon — use a Pill/dot beside it instead.',
    notes:
      'NAS: use nasBays(driveCount) → bays prop. VM/CT use dashed outlines to signal "virtual".',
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
            <div
              style={{
                fontSize: 11,
                color: 'var(--hb-t3)',
                marginBottom: 10,
                fontFamily: 'var(--hb-font-family)',
              }}
            >
              {size} px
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
                <div
                  key={kind}
                  style={{
                    display: 'flex',
                    flexDirection: 'column',
                    alignItems: 'center',
                    gap: 6,
                  }}
                >
                  <DeviceIcon kind={kind} size={size} title={kind} />
                  <span
                    style={{
                      fontSize: 10,
                      color: 'var(--hb-t3)',
                      fontFamily: 'var(--hb-font-family)',
                      textAlign: 'center',
                      maxWidth: size + 16,
                      wordBreak: 'break-word',
                    }}
                  >
                    {kind}
                  </span>
                </div>
              ))}
              {/* NAS bay variants — only at 40 px to avoid too much repetition */}
              {size === 40 && (
                <>
                  {([1, 2, 4] as const).map((bays) => (
                    <div
                      key={`nas-${bays}`}
                      style={{
                        display: 'flex',
                        flexDirection: 'column',
                        alignItems: 'center',
                        gap: 6,
                      }}
                    >
                      <DeviceIcon kind="nas" size={size} bays={bays} title={`nas bays=${bays}`} />
                      <span
                        style={{
                          fontSize: 10,
                          color: 'var(--hb-ac)',
                          fontFamily: 'var(--hb-font-family)',
                          textAlign: 'center',
                        }}
                      >
                        nas {bays}b
                      </span>
                    </div>
                  ))}
                </>
              )}
            </div>
          </div>
        ))}
      </div>
    ),
  },
];
