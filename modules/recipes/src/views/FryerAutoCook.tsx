import { useState } from 'react';
import { useBackClosable, type EntityStore } from '@homebrain/ha-client';
import { Button, ConfirmDialog, runMutation, toast } from '@homebrain/ui';
import { RecipesApiError, type FryerApi } from '../api.js';
import {
  autoCookBlocker,
  autoCookCapability,
  autoCookPrograms,
  type AutoCookHistory,
} from '../domain/fryerAutoCook.js';
import type { FryerEntities } from '../domain/fryerLive.js';
import { blockerText } from '../domain/fryerManual.js';
import { Icon } from './parts.js';

function readHistory(key: string): AutoCookHistory {
  try {
    const saved = JSON.parse(
      localStorage.getItem(key) ?? 'null',
    ) as Partial<AutoCookHistory> | null;
    const names = (value: unknown) =>
      Array.isArray(value) ? value.filter((name): name is string => typeof name === 'string') : [];
    return { favourites: names(saved?.favourites), recent: names(saved?.recent) };
  } catch {
    return { favourites: [], recent: [] };
  }
}

/** Search and start the active fryer's programs. History stays in the current browser. */
export function FryerAutoCook({
  fryer,
  store,
  entities,
  capability,
  canControl,
}: {
  fryer: FryerApi;
  store: EntityStore;
  entities: FryerEntities;
  capability: NonNullable<ReturnType<typeof autoCookCapability>>;
  canControl: boolean;
}) {
  const key = `hb-recipes-autocook:${capability.select}`;
  const [history, setHistory] = useState(() => readHistory(key));
  const [search, setSearch] = useState('');
  const [pending, setPending] = useState<string | null>(null);
  const read = store.getSnapshot;
  const blocker = autoCookBlocker(entities, read);
  const programs = autoCookPrograms(capability.programs, history, search);

  const save = (next: AutoCookHistory) => {
    setHistory(next);
    try {
      localStorage.setItem(key, JSON.stringify(next));
    } catch {
      // The list remains usable with in-memory history when storage is disabled.
    }
  };
  const start = async (option: string) => {
    await runMutation(
      async () => {
        const current = autoCookCapability(entities, read);
        const problem = autoCookBlocker(entities, read);
        if (!canControl) throw new RecipesApiError('unauthorized');
        if (problem) throw new RecipesApiError(problem);
        if (!current?.programs.includes(option))
          throw new RecipesApiError('AUTOCOOK_OPTION_CHANGED');
        return fryer.startAutoCook(current.select, option, true);
      },
      {
        key: `fryer-autocook-start:${capability.select}`,
        pending: 'Odesílám program do fritézy…',
        retry: false,
        error: (error) =>
          error instanceof RecipesApiError && error.code !== 'DEVICE_FAILED'
            ? blockerText(error.code)
            : 'Spuštění programu se nepodařilo potvrdit. Zkontrolujte displej fritézy.',
        onSuccess: ({ verified }) => {
          save({
            ...history,
            recent: [option, ...history.recent.filter((name) => name !== option)].slice(0, 5),
          });
          if (verified) toast.success('Program běží');
          else toast.info('Program byl odeslán. Spuštění ověřte na displeji fritézy.');
        },
      },
    );
  };

  return (
    <>
      <label className="rcf-name">
        <span>Vyhledat program AutoCook</span>
        <input type="search" value={search} onChange={(event) => setSearch(event.target.value)} />
      </label>
      {canControl && blocker ? (
        <p className="rcf-note" role="status">
          {blockerText(blocker)}
        </p>
      ) : null}
      {programs.length ? (
        <ul className="rcf-autocook" aria-label="Programy AutoCook">
          {programs.map((program) => {
            const favourite = history.favourites.includes(program);
            return (
              <li key={program}>
                {canControl ? (
                  <Button
                    variant="ghost"
                    size="lg"
                    icon={<Icon name="play" />}
                    disabled={Boolean(blocker)}
                    aria-label={`Spustit ${program}`}
                    onClick={() => setPending(program)}
                  >
                    {program}
                  </Button>
                ) : (
                  <span>{program}</span>
                )}
                <Button
                  variant={favourite ? 'secondary' : 'ghost'}
                  size="lg"
                  icon={<Icon name="heart" />}
                  aria-label={`Oblíbený program ${program}`}
                  aria-pressed={favourite}
                  onClick={() =>
                    save({
                      ...history,
                      favourites: favourite
                        ? history.favourites.filter((name) => name !== program)
                        : [program, ...history.favourites],
                    })
                  }
                />
              </li>
            );
          })}
        </ul>
      ) : (
        <p className="rcf-hint" role="status">
          Žádný program neodpovídá hledání.
        </p>
      )}
      {pending ? (
        <AutoCookConfirm
          option={pending}
          onClose={() => setPending(null)}
          onConfirm={() => start(pending)}
        />
      ) : null}
    </>
  );
}

function AutoCookConfirm({
  option,
  onClose,
  onConfirm,
}: {
  option: string;
  onClose: () => void;
  onConfirm: () => Promise<void>;
}) {
  useBackClosable(onClose);
  return (
    <ConfirmDialog
      title={`Spustit „${option}“?`}
      confirmLabel="Spustit program"
      cancelLabel="Zrušit"
      danger
      onClose={onClose}
      onConfirm={onConfirm}
    >
      <p>Potvrzením se program spustí na fritéze přes cloud Philips.</p>
      <p>
        Koš musí být zasunutý a připravený podle programu. Vložte suroviny, nebo ho nechte prázdný,
        pokud to program vyžaduje.
      </p>
    </ConfirmDialog>
  );
}
