/**
 * Společná příprava všech vitest projektů: `findBy*`/`waitFor` čekají až 5 s místo výchozí 1 s.
 * Na přetíženém hostu trvá jedno vykreslení i přes sekundu a testy pak padají na čekání, ne na chybu.
 */
if (typeof document !== 'undefined') {
  const { configure } = await import('@testing-library/dom');
  configure({ asyncUtilTimeout: 5000 });
}

export {};
