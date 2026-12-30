/**
 * The mock's diet wording follows the backend rules (`tests/python/test_shopping_tips.py`,
 * same phrases), so the dev host and e2e never show a symbol the backend would not.
 */
import { describe, expect, it } from 'vitest';
import { listKey } from './format.js';
import { createMockShoppingApi, wordingDiet } from './mock.js';

const GF = 'gluten_free';
const LF = 'lactose_free';

describe('wordingDiet', () => {
  it.each([
    ['Těstoviny penne bez lepku', [GF]],
    ['Bezlaktózový jogurt', [LF]],
    ['Dezert bez lepku a laktózy', [GF, LF]],
    ['Dezert bez laktózy i lepku', [GF, LF]],
    ['Dezert bez lepku i bez laktózy', [GF, LF]],
    ['Sušenky bezlepkové i bezlaktózové', [GF, LF]],
    ['Dezert bezlepkový i bezlaktózový', [GF, LF]],
    ['Granule pro psy bez lepku', []],
    ['Mléko se sníženým obsahem laktózy', []],
    ['Pizza Dr. Oetker bez lepku', [GF]],
    ['Mléko bez laktózy Vrch - 1,5% polotučné 1 l', [LF]],
    ['Bezlepkový chléb', [GF]],
    ['Směs bez lepku na chléb', [GF]],
    ['Smetana na vaření bez laktózy', [LF]],
  ])('%s', (text, expected) => {
    expect(wordingDiet(text)).toEqual(expected);
  });

  it.each([
    'Těstoviny klasické i bezlepkové',
    'Těstoviny bezlepkové i klasické',
    'Chléb bezlepkový nebo běžný',
    'Jogurt bez laktózy i klasický',
    'Chléb klasický/bezlepkový',
    'Sušenky klasické, bezlepkové',
    'Sušenky různé druhy, některé bez lepku',
    'Těstoviny vybrané druhy bez lepku',
    'Pizza také v bezlepkové variantě',
    'Mléko s laktózou i bez laktózy',
    'Dezert klasický i bez lepku a laktózy',
    'Chléb není bez lepku',
    'Chléb není bezlepkový',
    'Sušenky nevhodné pro bezlepkovou dietu',
    'Sušenky některé druhy jsou bez lepku',
    'Těstoviny bez lepku jen vybrané druhy',
    'Těstoviny bezlepkové jen některé druhy',
    'Chléb klasické + bezlepkové',
    'Chléb není zcela bez lepku',
    'Sušenky není vhodné pro bezlepkovou dietu',
    'Sušenky není vhodný pro osoby s bezlepkovou dietou',
    'Sušenky nevhodné při bezlepkové dietě',
    'Jogurt nevhodné pro osoby s bezlaktózovou dietou',
    'Těstoviny bez lepku, jen vybrané druhy',
    'Těstoviny bez lepku (vybrané druhy)',
    'Jogurt bez laktózy, jen vybrané druhy',
    'Jogurt bez laktózy (vybrané druhy)',
    'Sušenky není určeno pro bezlepkovou dietu',
    'Chléb není garantováno bez lepku',
    'Chléb nelze označit jako bez lepku',
    'Těstoviny bez lepku — vybrané druhy',
    'Chléb nelze zaručit, že je bez lepku',
    'Chléb bez lepku, může obsahovat stopy lepku',
    'Chléb pšeničný a bezlepkový',
    'Těstoviny semolinové bezlepkové',
    'Sušenky máslové, bezlepkové',
    'Sušenky vč. bezlepkových',
    'Sušenky např. bezlepkové',
    'Sušenky včetně bezlepkových',
    'Mléko plnotučné a bez laktózy',
    'Těstoviny s bezlepkovou omáčkou',
    'Těstoviny nejen bezlepkové',
    'Perníčky bez lepku s výjimkou medových',
    'Párek s hořčicí bez lepku',
    'Těstoviny vaječné - bezlepkové',
    'Sušenky máslové (bezlepkové)',
    'Sušenky máslové • bezlepkové',
  ])('no symbol: %s', (text) => {
    expect(wordingDiet(text)).toEqual([]);
  });
});

describe('mock add', () => {
  it('keeps the label in brackets and listKey finds the offer again', async () => {
    const api = createMockShoppingApi('start');
    const item = await api.add('Těstoviny', [GF]);
    expect(item.summary).toBe('Těstoviny (bez lepku)');
    expect(item.diet).toEqual([GF]);
    expect(listKey(item.summary)).toBe('testoviny');
  });

  it('keeps the symbol for a name with a comma', async () => {
    const api = createMockShoppingApi('start');
    expect((await api.add('Sušenky máslové, 150 g', [GF])).diet).toEqual([GF]);
  });

  it('adds no label to a negated or mixed name', async () => {
    const api = createMockShoppingApi('start');
    expect((await api.add('Chléb není bez lepku', [GF])).summary).toBe('Chléb není bez lepku');
    expect((await api.add('Chléb bezlepkový nebo běžný', [GF])).diet).toEqual([]);
  });
});
