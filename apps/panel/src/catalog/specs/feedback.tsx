import { useState } from 'react';
import { Banner, Notification, SaveState, ToastCard, useSaveState } from '@homebrain/ui';
import type { Spec } from '../types';

function SaveDemo() {
  const { status, run } = useSaveState();
  const [fail, setFail] = useState(false);
  const save = () =>
    void run(
      () =>
        new Promise<void>((resolve, reject) =>
          setTimeout(() => (fail ? reject(new Error('x')) : resolve()), 900),
        ),
    ).catch(() => undefined);
  return (
    <div className="cat-row">
      <button type="button" className="cat-btn" onClick={save}>
        Uložit
      </button>
      <label className="cat-check">
        <input type="checkbox" checked={fail} onChange={(e) => setFail(e.target.checked)} />
        simulovat chybu
      </label>
      <SaveState status={status} onRetry={save} />
    </div>
  );
}

// Separate examples, never three announcements for one operation.
const samples = [
  ['info', 'info', 'Import dokončen', 'Použijte krátký název', 'Údržba začne v 18 h'],
  ['ok', 'success', 'Připomínka zapnuta', 'Název uložen', 'Všechny služby běží'],
  ['warn', 'warn', 'Import je neúplný', 'Slabé heslo', 'Signál sítě je slabý'],
  ['crit', 'error', 'Uložení selhalo', 'Vyplňte název', 'Připojení vypadlo'],
] as const;

/** Oznámení a stav ukládání. */
export const feedbackSpecs: Spec[] = [
  {
    id: 'notifications',
    name: 'Oznámení',
    summary:
      'Po akci zobrazte toast, ve formuláři zprávu u pole. Aktivní závada potřebuje banner až do nápravy.',
    importName: 'notify, Notification, Banner, FieldMessage',
    states: ['info · Informace', 'ok · V pořádku', 'warn · Upozornění', 'crit · Kritické'],
    doText:
      'Vyberte jedno umístění pro každou událost. Opakované výsledky téže akce spojte přes dedupeKey.',
    dontText:
      'Nezavírejte banner časovačem. Chybu načtení řeší ErrorState, prázdná data EmptyState.',
    notes:
      'Čtečka hlásí kritické změny přednostně. Úvodní banner má vlastní název a čtení nepřeruší.',
    render: () => (
      <div className="cat-notifications">
        <div>
          <h3>Toast po akci</h3>
          {samples.map(([severity, kind, message]) => (
            <ToastCard key={severity} kind={kind} message={message} preview />
          ))}
        </div>
        <div>
          <h3>U pole</h3>
          {samples.map(([severity, , , title]) => (
            <Notification
              key={severity}
              placement="inline"
              severity={severity}
              title={title}
              announce={false}
            />
          ))}
        </div>
        <div>
          <h3>Trvalý banner</h3>
          {samples.map(([severity, , , , title]) => (
            <Banner key={severity} severity={severity} title={title} announce={false} />
          ))}
        </div>
      </div>
    ),
  },
  {
    id: 'toast',
    name: 'Toast',
    summary:
      'Výsledek akce přes notify.show nebo notify.undo. Původní toast používá stejný zásobník.',
    importName: 'toast, useToast, Toaster, ToastCard',
    states: [
      'success (4 s)',
      'error (6 s, aria-live assertive)',
      'info a warn (4 s)',
      'Vrátit (6 s, ukazatel průběhu)',
      'max 3 nad sebou',
      'pauza při najetí / fokusu',
      'stejné id = nahrazení',
    ],
    doText: '„Uloženo“, „Nepodařilo se uložit“ + akce „Zkusit znovu“. Sloveso/výsledek první.',
    dontText: 'Vlastní .x-toast v modulu, vykřičníky, technické chyby („Error 500“).',
    notes:
      'Vrátit spustí akci jen po stisku. onClose ohlásí důvod ukončení právě jednou. Omezení pohybu vypne animaci a zachová čas na akci.',
    render: () => (
      <div className="cat-col">
        <ToastCard kind="success" message="Uloženo" preview />
        <ToastCard
          kind="error"
          message="Nepodařilo se uložit"
          description="Spojení s Home Assistantem se přerušilo"
          action={{ label: 'Zkusit znovu', onAction: () => undefined }}
          preview
        />
        <ToastCard kind="info" message="Import dokončen" description="Přidáno 12 vín" preview />
        <ToastCard
          kind="undo"
          message="Lahev odepsána"
          action={{ label: 'Vrátit', onAction: () => undefined }}
          preview
        />
      </div>
    ),
  },
  {
    id: 'save-state',
    name: 'SaveState',
    summary: 'Inline stav ukládání ve formuláři: Ukládám… → Uloženo ✓ (+ useSaveState).',
    importName: 'SaveState, useSaveState',
    states: ['idle', 'saving', 'saved', 'error + zkusit znovu'],
    doText: 'U polí, kde uživatel ve formuláři zůstává (automatické ukládání).',
    dontText: 'SaveState i toast pro tutéž akci – jedno nebo druhé.',
    notes: '„Uloženo“ zmizí po 2 s; chyba zůstává, dokud uživatel nezačne znovu.',
    render: () => (
      <div className="cat-col">
        <SaveState announce={false} status="saving" />
        <SaveState announce={false} status="saved" />
        <SaveState announce={false} status="error" onRetry={() => undefined} />
        <SaveDemo />
      </div>
    ),
  },
];
