import type { ConnectionLike } from '@homebrain/ha-client';
import type { Coffee, CoffeeFields, CoffeePackage, PackageFields } from './domain.js';

export const EVENT_LABELS = {
  create: 'Přidána káva',
  update: 'Upraveny údaje o kávě',
  add_packages: 'Přidána balení',
  update_package: 'Upraveny údaje o balení',
  open_package: 'Otevřeno balení',
  finish_package: 'Dopito',
  undo: 'Změna vrácena',
  delete_package: 'Smazáno balení',
  set_image: 'Uložena fotka',
} as const;

export type PackageInput = Partial<PackageFields> & { count?: number };
type CoffeeId = { coffee_id: string };
type PackageId = CoffeeId & { package_id: string };
type ImageInput = { photo: string; image_url?: never } | { photo?: never; image_url: string };
export type Write =
  | ({
      action: 'create';
      coffee: Partial<CoffeeFields>;
      packages?: PackageInput;
    } & Partial<ImageInput>)
  | ({ action: 'update'; changes: Partial<CoffeeFields> } & CoffeeId)
  | ({ action: 'add_packages'; packages: PackageInput } & CoffeeId)
  | ({ action: 'update_package'; changes: Partial<PackageFields> } & PackageId)
  | ({ action: 'open_package' | 'finish_package'; date?: string } & PackageId)
  | ({ action: 'undo'; event_id?: number } & PackageId)
  | ({ action: 'delete_package' } & PackageId)
  | ({ action: 'set_image' } & CoffeeId & ImageInput);

export interface CoffeeEvent {
  id: number;
  packageId: string | null;
  action: keyof typeof EVENT_LABELS;
  recordedAt: string;
  undoes: number | null;
}
export interface WriteResult {
  coffee: Coffee;
  eventId: number;
  replayed: boolean;
}
export interface DetailData {
  coffee: Coffee;
  events: CoffeeEvent[];
  priceHistory: CoffeePackage[];
}
export type LookupInput = { ean: string } | { photo: string } | { url: string };
export type ProposedImage = {
  sourceUrl: string;
  previewUrl: string;
  width: number;
  height: number;
};
export type Proposal = {
  provider: string;
  image?: ProposedImage;
  fields: Partial<CoffeeFields & Pick<PackageFields, 'bestBefore' | 'roastedOn'>>;
};
export interface CoffeeApi {
  list(): Promise<{ coffees: Coffee[]; today: string }>;
  get(id: string): Promise<DetailData>;
  lookup(input: LookupInput): Promise<{ proposals: Proposal[] }>;
  lookupProviders(): Promise<{ providers: { id: string; available: boolean }[] }>;
  write(input: Write, operationId: string): Promise<WriteResult>;
}

let factory: (() => CoffeeApi) | null = null;

/** Supply a synthetic API in the dev host while production uses its HA connection. */
export function setCoffeeApiFactory(value: (() => CoffeeApi) | null) {
  factory = value;
}

/** Create a client for the authenticated panel connection. */
export function getCoffeeApi(connection?: ConnectionLike): CoffeeApi | null {
  if (factory) return factory();
  if (!connection) return null;
  const call = <T>(action: string, fields: object = {}) =>
    connection.sendMessagePromise<T>({ type: `homebrain/coffee/${action}`, ...fields });
  return {
    list: () => call('list'),
    get: (coffee_id) => call('get', { coffee_id }),
    lookup: (input) => call('lookup', input),
    lookupProviders: () => call('lookup_providers'),
    write: ({ action, ...input }, source_operation_id) =>
      call(action, { ...input, source_operation_id }),
  };
}

/** Generate an operation ID using APIs that are available in plain HTTP panels. */
export function operationId(): string {
  const values = globalThis.crypto.getRandomValues(new Uint32Array(4));
  return `coffee-${Array.from(values, (value) => value.toString(36)).join('-')}`;
}

const ERRORS: Record<string, string> = {
  DUPLICATE_COFFEE: 'Tato káva už v katalogu je.',
  INVALID_FIELD: 'Zkontrolujte zadané údaje.',
  INVALID_DATE_ORDER: 'Zkontrolujte data otevření a dopití.',
  ILLEGAL_TRANSITION: 'Balení už má jiný stav.',
  NOTHING_TO_UNDO: 'Tuto změnu už nelze vrátit.',
  PACKAGE_NOT_FOUND: 'Balení už v katalogu není.',
  LOOKUP_AI_UNAVAILABLE: 'Čtení etikety není k dispozici. Údaje zadejte ručně.',
  LOOKUP_AI_FAILED: 'Etiketu se nepodařilo přečíst. Údaje můžete zadat ručně.',
  IMAGE_MISSING: 'Vyberte fotku nebo zadejte odkaz na obrázek.',
  LOOKUP_URL_NOT_ALLOWED: 'Tuto adresu nemůže Home Assistant stáhnout.',
  unauthorized: 'Ke kávě nemáte přístup.',
};

/** Localize known backend failures and avoid surfacing provider internals. */
export function errorText(error: unknown): string {
  const code = error && typeof error === 'object' && 'code' in error ? String(error.code) : '';
  return ERRORS[code] ?? 'Změnu se nepodařilo načíst nebo uložit. Zkuste to znovu.';
}
