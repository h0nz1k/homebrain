import type { CoffeeApi, CoffeeEvent, PackageInput, WriteResult } from './api.js';
import type { Coffee, CoffeeFields, CoffeePackage } from './domain.js';

export const MOCK_TODAY = '2026-04-15';
const NOW = `${MOCK_TODAY}T09:00:00+02:00`;
export const EMPTY_COFFEE: CoffeeFields = {
  name: '',
  brand: null,
  line: null,
  originCountry: null,
  originRegion: null,
  process: null,
  roastLevel: null,
  intensity: null,
  acidity: null,
  bitterness: null,
  body: null,
  sweetness: null,
  tasteSource: null,
  species: null,
  arabicaPercent: null,
  form: null,
  defaultWeightG: null,
  flavourNotes: null,
  description: null,
  brewMethods: null,
  ean: null,
  favourite: false,
  rating: null,
  note: null,
  source: null,
  confidence: null,
  archived: false,
};

const dateOffset = (days: number) => {
  const today = new Date(`${MOCK_TODAY}T00:00:00Z`);
  today.setUTCDate(today.getUTCDate() + days);
  return today.toISOString().slice(0, 10);
};

function precision(value: string | null): CoffeePackage['bestBeforePrecision'] {
  return value === null ? null : value.length === 7 ? 'month' : 'day';
}

function coffeeOf(id: string, fields: Partial<CoffeeFields>): Coffee {
  return {
    ...EMPTY_COFFEE,
    ...fields,
    id,
    image: null,
    packages: [],
    createdAt: NOW,
    updatedAt: NOW,
  };
}

function packageOf(coffee: Coffee, id: string, changes: Partial<CoffeePackage>): CoffeePackage {
  const pkg: CoffeePackage = {
    id,
    coffeeId: coffee.id,
    state: 'sealed',
    weightG: coffee.defaultWeightG,
    bestBefore: null,
    roastedOn: null,
    openedOn: null,
    finishedOn: null,
    purchasedOn: null,
    priceCzk: null,
    seller: null,
    bestBeforePrecision: null,
    createdAt: NOW,
    updatedAt: NOW,
    ...changes,
  };
  return { ...pkg, bestBeforePrecision: precision(pkg.bestBefore) };
}

const samplePhoto =
  'data:image/svg+xml,' +
  encodeURIComponent(
    '<svg width="360" height="400" preserveAspectRatio="none" xmlns="http://www.w3.org/2000/svg" viewBox="0 0 360 400"><rect width="360" height="400" fill="#e1c9a7"/><path d="M75 60h210l18 288H57Z" fill="#294a41"/><path d="M75 60h210v24H75Z" fill="#1e3731"/><rect x="95" y="156" width="170" height="104" rx="8" fill="#fcf1da"/><ellipse cx="180" cy="190" rx="13" ry="18" fill="#965a40" transform="rotate(32 180 190)"/><text x="180" y="234" text-anchor="middle" fill="#294a41" font-size="18" font-family="sans-serif">VZOR</text></svg>',
  );

const productSource = 'https://example.org/kava/baleni.webp';
const examplePack = (width: number, height: number) =>
  'data:image/svg+xml,' +
  encodeURIComponent(`<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}" viewBox="0 0 360 400">
    <defs>
      <linearGradient id="bag"><stop stop-color="#1a423a"/><stop offset=".25" stop-color="#346358"/><stop offset=".7" stop-color="#285448"/><stop offset="1" stop-color="#173f36"/></linearGradient>
      <radialGradient id="shadow"><stop stop-color="#776759" stop-opacity=".36"/><stop offset="1" stop-color="#776759" stop-opacity="0"/></radialGradient>
    </defs>
    <rect width="360" height="400" fill="#fff"/>
    <ellipse cx="187" cy="352" rx="131" ry="15" fill="url(#shadow)"/>
    <path d="M92 48h176l23 277q1 23-22 26H90q-23-4-21-26Z" fill="url(#bag)"/>
    <path d="M92 48h176v24H92Z" fill="#1e3c33"/><path d="M91 66h177m-180 13h184M73 331q107 10 214 0" stroke="#77a190" fill="none" opacity=".6"/>
    <rect x="104" y="126" width="152" height="165" rx="4" fill="#f3e5c7"/>
    <path d="M121 233q30-42 61 0t56 0v34H121Z" fill="#d79c63"/>
    <text x="180" y="174" text-anchor="middle" fill="#1a423a" font-size="24" font-family="serif" font-weight="bold">ZRNOLET</text>
    <text x="180" y="200" text-anchor="middle" fill="#1a423a" font-size="12" font-family="sans-serif" letter-spacing="2">UKÁZKOVÁ SMĚS</text>
    <text x="180" y="258" text-anchor="middle" fill="#302b24" font-size="13" font-family="sans-serif">250 g</text>
  </svg>`);
const productThumb = examplePack(360, 400);
const productFull = examplePack(1800, 2000);

function seed(): Coffee[] {
  const rows: [Partial<CoffeeFields>, Partial<CoffeePackage>[]][] = [
    [
      {
        name: 'Ukázková směs',
        brand: 'Pražírna Vzor',
        form: 'beans',
        favourite: true,
        rating: 4.5,
        species: 'blend',
        arabicaPercent: 70,
        defaultWeightG: 250,
        roastLevel: 3,
        intensity: 4.5,
        acidity: 2,
        bitterness: 3,
        body: 4,
        sweetness: 3.5,
        tasteSource: 'producer',
        flavourNotes: 'Kakao a lískové oříšky',
        brewMethods: 'Espresso, moka',
        ean: '2000000000008',
      },
      [
        { bestBefore: dateOffset(-2), priceCzk: 245, purchasedOn: dateOffset(-84) },
        { bestBefore: dateOffset(190), priceCzk: 270, purchasedOn: dateOffset(-4) },
        { state: 'opened', openedOn: dateOffset(-35) },
      ],
    ],
    [
      {
        name: 'Jemný filtr',
        brand: 'Pražírna Vzor',
        form: 'ground',
        intensity: 2.5,
        acidity: 4,
        tasteSource: 'retailer',
        rating: 4,
        defaultWeightG: 200,
      },
      [{ bestBefore: dateOffset(21), priceCzk: 210, purchasedOn: dateOffset(-12) }],
    ],
    [
      {
        name: 'Večerní kapsle',
        brand: 'Dílna Zrnko',
        form: 'capsules',
        defaultWeightG: 55,
        intensity: 4,
        acidity: 1.5,
      },
      [{ bestBefore: dateOffset(40).slice(0, 7) }],
    ],
    [
      {
        name: 'Výběrové zrno',
        brand: 'Zkušební pražírna',
        form: 'beans',
        species: 'arabica',
        defaultWeightG: 250,
      },
      [{ state: 'opened', openedOn: dateOffset(-4) }, {}],
    ],
    [
      {
        name: 'Ranní šálek',
        brand: 'Dílna Zrnko',
        form: 'instant',
        defaultWeightG: 100,
        intensity: 3,
        acidity: 2.5,
      },
      [{ bestBefore: dateOffset(135) }],
    ],
    [{ name: 'Zkušební dávka', brand: 'Pražírna Vzor', form: 'beans', intensity: 3.5 }, [{}]],
    [
      { name: 'Malá ochutnávka', brand: 'Dílna Zrnko', rating: 3.5 },
      [{ state: 'finished', finishedOn: dateOffset(-7), bestBefore: dateOffset(-18) }],
    ],
    [
      { name: 'Starší směs', brand: 'Pražírna Vzor', archived: true },
      [{ bestBefore: dateOffset(-70) }],
    ],
  ];
  return rows.map(([fields, packages], index) => {
    const coffee = coffeeOf(`demo-coffee-${index + 1}`, fields);
    if (index === 0) {
      coffee.image = { url: productThumb, fullUrl: productFull, sourceUrl: productSource };
    }
    if (index === 2) coffee.image = { url: samplePhoto, fullUrl: samplePhoto, sourceUrl: null };
    coffee.packages = packages.map((pkg, i) => packageOf(coffee, `${coffee.id}-${i + 1}`, pkg));
    return coffee;
  });
}

/** Dev and view-test catalogue driven by a fixed civil date and the production response shapes. */
export function createMockCoffeeApi(scenario: string | null = null): CoffeeApi {
  const coffees = new Map(
    (scenario === 'empty' ? [] : seed()).map((coffee) => [coffee.id, coffee]),
  );
  const events = new Map<string, CoffeeEvent[]>();
  const snapshots = new Map<number, CoffeePackage>();
  const operations = new Map<string, WriteResult>();
  let next = 0;
  let nextEvent = 0;
  function get(id: string): Coffee {
    const coffee = coffees.get(id);
    if (!coffee) throw { code: 'COFFEE_NOT_FOUND' };
    return coffee;
  }
  function stock(coffee: Coffee, { count = 1, ...fields }: PackageInput) {
    return Array.from({ length: count }, () => packageOf(coffee, `demo-bag-new-${++next}`, fields));
  }
  return {
    async list() {
      if (scenario === 'error') throw { code: 'STORE_UNAVAILABLE' };
      return { coffees: [...coffees.values()], today: MOCK_TODAY };
    },
    async get(id) {
      const coffee = get(id);
      return {
        coffee,
        events: events.get(id) ?? [],
        priceHistory: coffee.packages.filter((p) => p.priceCzk !== null),
      };
    },
    async lookup(input) {
      if ('ean' in input) {
        const match = [...coffees.values()].find((coffee) => coffee.ean === input.ean);
        return {
          proposals: match
            ? [
                {
                  provider: 'openfoodfacts',
                  fields: { name: match.name, brand: match.brand, ean: input.ean },
                },
              ]
            : [],
        };
      }
      return {
        proposals: [
          {
            provider: 'photo' in input ? 'ai_task' : 'web_page',
            ...('url' in input
              ? {
                  image: {
                    sourceUrl: productSource,
                    previewUrl: productThumb,
                    width: 1800,
                    height: 2000,
                  },
                }
              : {}),
            fields: {
              name: 'Zkušební etiketa',
              brand: 'Pražírna Vzor',
              roastLevel: 3,
              bestBefore: dateOffset(110),
              roastedOn: dateOffset(-10),
            },
          },
        ],
      };
    },
    async lookupProviders() {
      return {
        providers: ['openfoodfacts', 'web_page', 'ai_task'].map((id) => ({ id, available: true })),
      };
    },
    async write(write, operation) {
      const replay = operations.get(operation);
      if (replay) return { ...replay, replayed: true };
      let coffee =
        write.action === 'create'
          ? coffeeOf(`demo-coffee-new-${++next}`, write.coffee)
          : { ...get(write.coffee_id) };
      const history = events.get(coffee.id) ?? [];
      const event: CoffeeEvent = {
        id: ++nextEvent,
        packageId: null,
        action: write.action,
        recordedAt: NOW,
        undoes: null,
      };
      if (write.action === 'update') coffee = { ...coffee, ...write.changes };
      if (write.action === 'create' || write.action === 'add_packages') {
        if (write.packages)
          coffee.packages = [...coffee.packages, ...stock(coffee, write.packages)];
      }
      if (write.action === 'create' || write.action === 'set_image') {
        if (write.photo) coffee.image = { url: write.photo, fullUrl: write.photo, sourceUrl: null };
        if (write.image_url)
          coffee.image = { url: productThumb, fullUrl: productFull, sourceUrl: write.image_url };
      }
      if ('package_id' in write) {
        const pkg = coffee.packages.find((p) => p.id === write.package_id);
        if (!pkg) throw { code: 'PACKAGE_NOT_FOUND' };
        event.packageId = pkg.id;
        let change = pkg;
        if (write.action === 'update_package') {
          change = { ...pkg, ...write.changes };
        } else if (write.action === 'open_package' || write.action === 'finish_package') {
          const opening = write.action === 'open_package';
          if (pkg.state === 'finished' || (opening && pkg.state !== 'sealed'))
            throw { code: 'ILLEGAL_TRANSITION' };
          const date = write.date ?? MOCK_TODAY;
          snapshots.set(event.id, pkg);
          change = opening
            ? { ...pkg, state: 'opened', openedOn: date }
            : { ...pkg, state: 'finished', finishedOn: date };
        } else if (write.action === 'undo') {
          const transition = history.find(
            (e) =>
              e.packageId === pkg.id &&
              snapshots.has(e.id) &&
              !history.some((undo) => undo.undoes === e.id),
          );
          const snapshot = transition && snapshots.get(transition.id);
          if (!transition || !snapshot || (write.event_id && write.event_id !== transition.id))
            throw { code: 'NOTHING_TO_UNDO' };
          event.undoes = transition.id;
          change = {
            ...pkg,
            state: snapshot.state,
            ...(transition.action === 'open_package'
              ? { openedOn: snapshot.openedOn }
              : { finishedOn: snapshot.finishedOn }),
          };
        }
        if (change.openedOn && change.finishedOn && change.openedOn > change.finishedOn)
          throw { code: 'INVALID_DATE_ORDER' };
        change = { ...change, bestBeforePrecision: precision(change.bestBefore) };
        coffee.packages =
          write.action === 'delete_package'
            ? coffee.packages.filter((p) => p.id !== pkg.id)
            : coffee.packages.map((p) => (p.id === pkg.id ? change : p));
      }
      coffees.set(coffee.id, coffee);
      events.set(coffee.id, [event, ...history]);
      const result = { coffee, eventId: event.id, replayed: false };
      operations.set(operation, result);
      return result;
    },
  };
}
