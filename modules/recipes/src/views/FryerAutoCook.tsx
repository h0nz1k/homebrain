import { useId, useRef, useState } from 'react';
import { useBackClosable, type EntityStore } from '@homebrain/ha-client';
import { ConfirmDialog, runMutation, toast } from '@homebrain/ui';
import { RecipesApiError, type FryerApi } from '../api.js';
import {
  autoCookBlocker,
  autoCookCapability,
  autoCookSections,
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

/**
 * Search and start the active fryer's programs. History stays in the current browser.
 * A row only opens the confirmation; the server re-checks state before any write.
 */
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
  const sections = autoCookSections(capability.programs, history, search);
  const input = useRef<HTMLInputElement>(null);
  const headings = useId();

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
    <div className="rcf-ac">
      <div className="rcf-ac-search">
        <Icon name="search" />
        <input
          ref={input}
          type="search"
          aria-label="Vyhledat program AutoCook"
          placeholder="Hledat program…"
          value={search}
          onChange={(event) => setSearch(event.target.value)}
        />
        {search ? (
          <button
            type="button"
            className="rcf-ac-clear"
            aria-label="Vymazat hledání"
            onClick={() => {
              setSearch('');
              input.current?.focus();
            }}
          >
            <Icon name="close" />
          </button>
        ) : null}
      </div>
      {canControl && blocker ? (
        <p className="rcf-note" role="status">
          <Icon name="alert" />
          <span>{blockerText(blocker)}</span>
        </p>
      ) : null}
      {sections.length ? (
        sections.map((section) => (
          <section key={section.id} className="rcf-ac-sec">
            {section.id === 'results' ? null : (
              <h3 id={`${headings}-${section.id}`}>{section.title}</h3>
            )}
            <ul
              className="rcf-ac-list"
              aria-label={section.id === 'results' ? section.title : undefined}
              aria-labelledby={section.id === 'results' ? undefined : `${headings}-${section.id}`}
            >
              {section.programs.map((program) => {
                const favourite = history.favourites.includes(program);
                return (
                  <li key={program}>
                    <button
                      type="button"
                      className="rcf-ac-fav"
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
                    >
                      <Icon name="heart" />
                    </button>
                    {canControl ? (
                      <button
                        type="button"
                        className="rcf-ac-run"
                        disabled={Boolean(blocker)}
                        aria-label={`Spustit ${program}`}
                        onClick={() => setPending(program)}
                      >
                        <span>{program}</span>
                        <Icon name="chevron" />
                      </button>
                    ) : (
                      <span className="rcf-ac-name">{program}</span>
                    )}
                  </li>
                );
              })}
            </ul>
          </section>
        ))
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
    </div>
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
      data-testid="fryer-autocook-confirm"
      onClose={onClose}
      onConfirm={onConfirm}
    >
      <p>
        Fritéza začne hned hřát.{' '}
        <strong className="rcf-ac-warn">Zkontrolujte, že je koš zasunutý.</strong> Vložte suroviny
        nebo nechte koš prázdný, pokud program začíná předehřevem.
      </p>
    </ConfirmDialog>
  );
}
