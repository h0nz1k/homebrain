/**
 * Robot settings sheet (#272): reads and writes the robot's own settings entities directly
 * (volume, Nerušit with its times, child lock, dust collection, locate). Each write is one
 * allowlisted call checked by `runPlan` against this robot's bindings; the shown values are
 * always HA's – a failed write shows an error and the control falls back to the real state.
 * It keeps no settings of its own and never guesses a value for an unavailable entity.
 */
import { useCallback, useEffect, useRef, useState } from 'react';
import { Button, RangeStepper, SegmentedControl, Sheet, Switch } from '@homebrain/ui';
import {
  DUST_LABELS,
  planDndTime,
  planDustCollection,
  planLocate,
  planSettingSwitch,
  planVolume,
  type ServiceCallPlan,
  type SettingsSwitch,
} from '../commands.js';
import type { RobotModel } from '../model.js';
import { SpeakerIcon } from './robotActionIcons.js';

/** Volume is written once the user has stopped changing it for this long. */
export const VOLUME_SETTLE_MS = 800;
const UNAVAILABLE = 'Nedostupné';

export interface SettingsSheetProps {
  robot: RobotModel;
  /** Another robot command is being sent: every control waits. */
  busy: boolean;
  onClose: () => void;
  /** Sends one write; rejects when it was refused or failed. */
  onCall: (plan: ServiceCallPlan) => Promise<void>;
}

type Row = 'volume' | SettingsSwitch | 'dndStart' | 'dndEnd' | 'dust' | 'locate';

export function SettingsSheet({ robot, busy, onClose, onCall }: SettingsSheetProps) {
  const settings = robot.settings;
  const [pending, setPending] = useState<Row | null>(null);
  const [error, setError] = useState<string | null>(null);
  const locked = busy || !robot.available;
  const send = async (row: Row, plan: ServiceCallPlan | null): Promise<boolean> => {
    if (!plan) return false;
    setPending(row);
    setError(null);
    try {
      await onCall(plan);
      return true;
    } catch (failure) {
      const detail = failure instanceof Error && failure.message ? `: ${failure.message}` : '.';
      setError(`${plan.summary} se nepodařilo uložit${detail}`);
      return false;
    } finally {
      setPending((current) => (current === row ? null : current));
    }
  };
  const switchRow = (kind: SettingsSwitch, label: string, testId: string) => {
    const entity = kind === 'dnd' ? settings?.dndEntity : settings?.childLockEntity;
    const value = kind === 'dnd' ? settings?.dnd : settings?.childLock;
    if (!entity) return null;
    const unknown = value === null || value === undefined;
    return (
      <div className="rb-set-row">
        <span className="rb-set-label">
          {label}
          {unknown && <span className="rb-micro">{UNAVAILABLE}</span>}
        </span>
        <Switch
          label={unknown ? `${label}: nedostupné` : label}
          checked={value === true}
          data-unknown={unknown ? '' : undefined}
          className="rb-set-switch"
          data-testid={testId}
          disabled={locked || unknown || pending === kind}
          onChange={(on) => void send(kind, planSettingSwitch(kind, entity, on))}
        />
      </div>
    );
  };
  const dustOptions = settings?.dustCollectionOptions ?? [];
  return (
    <Sheet
      title="Nastavení"
      onClose={onClose}
      closeLabel="Zavřít nastavení"
      data-testid="robots-settings"
    >
      <div className="rb-set" tabIndex={-1} data-autofocus>
        {error && (
          <p className="rb-form-error" role="alert" data-testid="settings-error">
            {error}
          </p>
        )}
        {settings?.volumeEntity && (
          <div className="rb-set-block" data-testid="settings-volume">
            <VolumeControl
              entity={settings.volumeEntity}
              value={settings.volume}
              disabled={locked || pending === 'volume'}
              send={send}
            />
          </div>
        )}
        {settings?.dndEntity && (
          <div className="rb-set-block">{switchRow('dnd', 'Nerušit', 'settings-dnd')}</div>
        )}
        {(settings?.dndStartEntity || settings?.dndEndEntity) && (
          <div className="rb-set-times" data-attached={settings.dndEntity ? '' : undefined}>
            {settings.dndStartEntity && (
              <TimeField
                label="Nerušit od"
                testId="settings-dnd-start"
                value={settings.dndStart}
                disabled={locked || pending === 'dndStart'}
                onCommit={(hhmm) =>
                  send('dndStart', planDndTime('start', settings.dndStartEntity!, hhmm))
                }
              />
            )}
            {settings.dndEndEntity && (
              <TimeField
                label="do"
                testId="settings-dnd-end"
                value={settings.dndEnd}
                disabled={locked || pending === 'dndEnd'}
                onCommit={(hhmm) =>
                  send('dndEnd', planDndTime('end', settings.dndEndEntity!, hhmm))
                }
              />
            )}
          </div>
        )}
        {settings?.childLockEntity && (
          <div className="rb-set-block">
            {switchRow('childLock', 'Dětský zámek', 'settings-child-lock')}
          </div>
        )}
        {settings?.dustCollectionEntity && (
          <div className="rb-set-block" data-testid="settings-dust-collection">
            {dustOptions.length > 1 ? (
              <SegmentedControl
                label="Režim vyprazdňování"
                className="rb-set-seg"
                value={settings.dustCollection}
                options={dustOptions.map((key) => [key, DUST_LABELS[key]!] as const)}
                disabled={locked || pending === 'dust'}
                onChange={(option) =>
                  void send('dust', planDustCollection(settings.dustCollectionEntity!, option))
                }
              />
            ) : (
              <div className="rb-set-row">
                <span className="rb-set-label">Režim vyprazdňování</span>
                <span className="rb-micro">{UNAVAILABLE}</span>
              </div>
            )}
          </div>
        )}
        <div className="rb-set-block">
          <div className="rb-set-row">
            <span className="rb-set-label">
              Najít robota
              <span className="rb-micro">Robot se ozve, abyste ho našli.</span>
            </span>
            <Button
              variant="secondary"
              data-testid="settings-locate"
              disabled={locked || pending === 'locate'}
              icon={<SpeakerIcon />}
              onClick={() => void send('locate', planLocate(robot.vacuum))}
            >
              Pípnout
            </Button>
          </div>
        </div>
      </div>
    </Sheet>
  );
}

/**
 * Volume: − / + and the slider change a local draft; one `number.set_value` goes out after
 * `VOLUME_SETTLE_MS` without changes (or when the sheet closes). Unavailable → no control.
 */
function VolumeControl({
  entity,
  value,
  disabled,
  send,
}: {
  entity: string;
  value: number | null;
  disabled: boolean;
  send: (row: Row, plan: ServiceCallPlan) => Promise<boolean>;
}) {
  const [draft, setDraft] = useState<number | null>(value);
  const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  // Read by the timer / unmount flush (after the render that set them).
  const latest = useRef({ draft, value, send, entity });
  useEffect(() => {
    latest.current = { draft, value, send, entity };
  });
  // Follow HA's value unless the user is in the middle of a change.
  useEffect(() => {
    if (timer.current === undefined) setDraft(value);
  }, [value]);
  const commit = useCallback(async () => {
    timer.current = undefined;
    const { draft: next, value: real, send: write, entity: target } = latest.current;
    if (next === null || next === real) return;
    if (!(await write('volume', planVolume(target, next)))) setDraft(latest.current.value);
  }, []);
  useEffect(
    () => () => {
      if (timer.current === undefined) return;
      clearTimeout(timer.current);
      void commit();
    },
    [commit],
  );
  if (value === null)
    return (
      <div className="rb-set-row">
        <span className="rb-set-label">Hlasitost</span>
        <span className="rb-micro">{UNAVAILABLE}</span>
      </div>
    );
  const change = (next: number) => {
    if (!Number.isFinite(next)) return;
    setDraft(Math.min(100, Math.max(0, Math.round(next))));
    clearTimeout(timer.current);
    timer.current = setTimeout(() => void commit(), VOLUME_SETTLE_MS);
  };
  return (
    <>
      <span className="rb-set-label">Hlasitost</span>
      <RangeStepper
        label="Hlasitost"
        min={0}
        max={100}
        step={1}
        unit="%"
        value={draft ?? value}
        current={draft !== null && draft !== value ? value : undefined}
        disabled={disabled}
        onChange={change}
      />
    </>
  );
}

const HH_MM = /^([01]\d|2[0-3]):[0-5]\d$/;

/**
 * Time of a Nerušit edge. Typing only edits a draft; the write happens on blur / Enter and only
 * for a complete time that differs from HA's. Anything else returns to the real value.
 */
function TimeField({
  label,
  testId,
  value,
  disabled,
  onCommit,
}: {
  label: string;
  testId: string;
  value: string | null;
  disabled: boolean;
  onCommit: (hhmm: string) => Promise<boolean>;
}) {
  const real = value?.slice(0, 5) ?? '';
  const [draft, setDraft] = useState(real);
  const editing = useRef(false);
  useEffect(() => {
    if (!editing.current) setDraft(real);
  }, [real]);
  const commit = async () => {
    editing.current = false;
    if (!HH_MM.test(draft) || draft === real) {
      setDraft(real);
      return;
    }
    if (!(await onCommit(draft))) setDraft(real);
  };
  return (
    <label className="rb-field rb-set-time">
      <span className="rb-micro">
        {label}
        {value === null && ` · ${UNAVAILABLE.toLowerCase()}`}
      </span>
      <input
        type="time"
        data-testid={testId}
        value={draft}
        disabled={disabled || value === null}
        onFocus={() => (editing.current = true)}
        onChange={(event) => setDraft(event.target.value)}
        onBlur={() => void commit()}
        onKeyDown={(event) => event.key === 'Enter' && event.currentTarget.blur()}
      />
    </label>
  );
}
