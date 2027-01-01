# Nákupy (historie, nabídky, obvyklé) – backend

Kontrakt backendu pro [#288](https://github.com/h0nz1k/homebrain/issues/288), kolo 1; UI (kolo 2) je v kartě Nákup modulu Rodina (`modules/family/src/views/ShoppingPrices.tsx`, dev mock `?nakupy=<počet účtenek>`). Prefix požadavků `SHP`. Všechna data v příkladech jsou syntetická; ID obchodů jsou názvy řetězců.

## Rozsah a hranice

- Jediný seznam zůstává entita `todo` modulu Rodina (`family_todo_shared`). Přidávání a odškrtávání dál jen `homebrain/family/shopping/add` / `update` (`todo.add_item` / `todo.update_item`), oprávnění beze změny.
- Nákupy seznam jen čtou přes `todo.get_items` (stejně jako `family/get`). Chybí-li entita nebo selže, historie funguje dál a přehled hlásí `list.available: false`.
- HomeBrain pro Nákupy **nedělá žádné vlastní odchozí požadavky**. Nabídky přicházejí importem z vnějšího nástroje. U účtenek je dostupné také ruční uložení a volitelný návrh z fotky přes Home Assistant. Podrobnosti jsou v [kontraktu Účtenky a záruky](receipts.md).
- Data: SQLite `/config/homebrain/shopping.db` (verzované vratné migrace, jen executor, zámek, zavření při unloadu).
- Logy obsahují jen počty, nikdy názvy položek, prodejny, ID účtenek ani payload.
- Peníze se ukládají a vracejí v celých haléřích (pole s příponou `_h`). Import přijímá Kč (`35.0`).

## Oprávnění

Příkazy patří modulu `family`. Čtení a úpravy párování jsou vázané na roli (jako schvalování v Rodině): override modulu je může odebrat, nikdy přidat dítěti, kiosku ani roli `custom`.

| Příkaz `homebrain/shopping/…` | owner (HA admin) | adult | child | kiosk | guest | custom |
| --- | :-: | :-: | :-: | :-: | :-: | :-: |
| `overview`, `history`, `product`, `recipe` | ✓ | ✓ | – | – | – | – |
| `match` | ✓ | ✓ | – | – | – | – |
| `import`, `receipt/delete` | ✓ | – | – | – | – | – |

## Import (`homebrain/shopping/import`, jen HA admin)

Nejvýše 200 účtenek a 2000 nabídek v jednom volání. Validace je striktní a všechno-nebo-nic: první chybné pole vrátí `invalid_format` se zprávou `Neplatné pole: receipts.1.items.0.qty` (bez hodnoty) a nic se neuloží.

```json
{
  "receipts": [
    {
      "id": "lidl:123", "shop": "lidl", "store": "Testov, Dlouhá 1",
      "at": "2026-01-02T08:00:00", "total": 35.0, "currency": "CZK", "unexplained": 0.0,
      "items": [
        {"name": "Rohlík test", "code": "1", "qty": 10, "unit": "ks",
         "unit_price": 2.9, "total": 29.0, "discount": 4.0}
      ]
    }
  ],
  "offers": {
    "source": "kupi", "fetched_at": "2026-01-02T07:00:00+01:00",
    "items": [
      {"shop": "albert", "name": "Máslo test", "detail": "250 g", "price": 22.9,
       "valid_from": "2026-01-01", "valid_to": "2026-01-07", "needs_card": false,
       "max_qty": null, "kind": "promo", "url": null}
    ]
  },
  "replace_empty": false
}
```

| Pole | Pravidlo |
| --- | --- |
| `id` | `[A-Za-z0-9:_.-]{1,80}`, unikátní v rámci volání |
| `shop`, `offers.source`, nabídka `shop` | `[a-z0-9_-]{1,32}` |
| `at` | ISO 8601; bez offsetu = Europe/Prague. Ukládá se v UTC + místní den |
| `store`, `total`, `code`, `unit_price`, položka `total` | smí být `null` |
| `currency` | jen `CZK` |
| `unit` | `ks`, `kg`, `g`, `l`, `ml` nebo volný text do 12 znaků (= neznámá jednotka) |
| `qty` | nenulové číslo; záporné `qty`/`total` = vrácené zboží |
| `discount` | ≥ 0 (Kč za řádek) |
| `unexplained` | součet řádků minus zaplaceno; uloží se a vrací, nikdy se nerozpočítá |
| nabídka `kind` | `promo` (leták) nebo `regular` (cena e-shopu) |
| nabídka `price` | > 0; `valid_to` ≥ `valid_from`; obě smí být `null` |
| `max_qty` | celé číslo 1–999 nebo `null`; `url` jen `http(s)://` |

Odpověď: `{"added", "updated", "unchanged", "offers", "offers_kept"}`.

- Stejná účtenka (stejné `id` i obsah) = `unchanged`, nic se nemění. Opravená (stejné `id`, jiný obsah) = `updated`: řádky se nahradí, produkty a rozhodnutí zůstanou.
- Nabídky se nahrazují po `source` v jedné transakci. Prázdný seznam předchozí nabídky nemaže (`offers_kept: true`), pokud není `replace_empty: true`.
- Zaplacená cena řádku = (`total` − `discount`) / `qty`; bez `total` = `unit_price` − `discount` / `qty`. Vrácené zboží nikdy není cena.

## Čtecí příkazy (owner + adult)

### `overview` `{}`

```json
{
  "list": {"available": true, "items": [
    {"uid": "u1", "summary": "2x mléko test", "qty": 2, "subject": "mleko test",
     "products": [{"id": 7, "name": "Mléko test 1 l", "match": "sure"}],
     "last_paid": {"product_id": 7, "name": "Mléko test 1 l", "shop": "lidl", "day": "2026-03-02",
                   "paid_h": 2000, "unit": "ks",
                   "unit_price": {"value_h": 2000, "per": "l", "reason": null}, "match": "sure"},
     "offers": [{"source": "kupi", "shop": "albert", "name": "Mléko test", "detail": "1 l",
                 "price_h": 1590, "unit_price": {"value_h": 1590, "per": "l", "reason": null},
                 "valid_from": "2026-03-10", "valid_to": "2026-03-13", "from": false,
                 "needs_card": true, "max_qty": null, "match": "sure", "url": null}],
     "eshop": []}
  ]},
  "frequent": [{"key": "g:kureci_maso", "name": "Kuřecí maso", "times": 4, "product_ids": [3]}],
  "totals": {
    "shops": [{"shop": "albert", "sum_h": 3180, "priced": 1, "missing": 1, "missing_items": ["u2"],
               "old_items": [], "card_items": ["u1"]}],
    "common": {"items": ["u1"], "sums_h": {"albert": 3180, "lidl": 4000}}
  },
  "counts": {"receipts": 5, "lines": 9, "products": 3, "offers": 1},
  "imports": {"receipts": "2026-03-10T06:00:00Z",
              "offers": {"kupi": {"fetched_at": "2026-03-10T06:00:00Z", "imported_at": "2026-03-10T06:01:00Z", "count": 1}}}
}
```

- `list.items` jen otevřené položky. `subject` = klíč rozhodnutí (text bez množství, bez diakritiky).
- `match`: `confirmed` (potvrdil člověk), `sure` (stejný kód v obchodě nebo všechna významná slova), `maybe` (část slov). `maybe` je vždy označené a nikdy nevstupuje do součtů.
- `offers`: platné dnes (`from: false`) a začínající do 7 dní (`from: true`); prošlé nikdy. `eshop`: nabídky `kind: regular`.
- `unit_price.reason: "size_unknown"`, když velikost balení není vytištěná; nehádá se.

### `history` `{shop?, text?, month?: "YYYY-MM", page?: 0, page_size?: 20 (max 100)}`

`{"total", "page", "page_size", "receipts": [{"id", "shop", "store", "at", "day", "total_h", "currency", "unexplained_h", "items": [{"product_id", "name", "code", "qty", "unit", "unit_price_h", "total_h", "discount_h", "paid_h", "returned"}]}]}`. Nejnovější první; `text` hledá v názvech řádků bez ohledu na diakritiku.

### `product` `{product_id}`

`{"id", "name", "own_name", "size_text", "names", "shops", "history": [{"receipt_id", "shop", "store", "at", "day", "name", "qty", "unit", "paid_h", "unit_price", "returned"}]}` – cenová historie produktu ve všech obchodech. Sloučený produkt vrací cílový produkt.

### `recipe` `{recipe_id, servings}`

`{"recipe_id", "servings", "scaled", "list_available", "lines": [{"name", "qty", "unit", "group", "text", "on_list": [{"uid", "summary", "match"}]}]}`. Množství přepočtená na `servings` (bez porcí v receptu `scaled: false`). Přidání do seznamu jde existujícím `family/shopping/add` s `text`.

## Úpravy párování (`match`, owner + adult)

| `action` | Pole | Účinek |
| --- | --- | --- |
| `confirm` / `reject` / `reset` | `text` + `product_id` nebo `offer: {shop, name}` | potvrdí, odmítne nebo smaže párování textu ze seznamu |
| `merge` | `product_id`, `into` | sloučí produkt do jiného (řádky, klíče i rozhodnutí) |
| `rename` | `product_id`, `name` (`null` = smazat) | vlastní název produktu |
| `size` | `product_id`, `size` (např. `250 g`, `null` = smazat) | velikost balení; nečitelná velikost = `invalid_format` |

Rozhodnutí platí od té chvíle a přežijí opakovaný i opravený import.

### `receipt/delete` `{receipt_id}` (jen HA admin)

`{"deleted": true}`; neznámé ID = `not_found`. Produkty a rozhodnutí zůstanou.

## Pravidla

| # | Pravidlo |
| --- | --- |
| 1 | Velikost balení z názvu + `detail` (`250 g`, `1,5 l`, `6x0,5 l`, `10 ks`, `0,7L`); cena za kg, l nebo ks. Rozsah („90–150 g“, „90 a 150 g“, „až 150 g“) nebo víc různých velikostí nemá jednotkovou cenu (`size_unknown`); vytištěná cena za 100 g / kg ani limit („max 12 ks/osoba“) se jako velikost nečte. Řádky vážené v `kg`/`g`/`l`/`ml` mají velikost z množství. Jednotkové ceny se porovnávají jen ve stejném rozměru. |
| 2 | Párování: bez velikosti písmen a diakritiky, slova podle prefixu (tečka = zkratka, jinak aspoň 4 znaky). Slova `bez laktózy`, `bezlepkový`, `nealko`, `BIO` nebo jiné procento tuku jen na jedné straně = neshoda. |
| 3 | Produkt = stejný kód ve stejném obchodě, jinak stejný název ve stejném obchodě. Potvrzení, odmítnutí, sloučení, název a velikost přežijí import. |
| 4 | Obvyklé: nejvýše 12 řádků `{key, name, times, product_ids}`. `times` = počet různých dnů nákupu za posledních 90 dní (`purchase_days`, vrácené zboží se odečte), minimum 3. Řazení: `times` sestupně, poslední nákup sestupně, `key`. Různé názvy téže věci se sčítají podle tabulky obecných skupin; dvě účtenky dvou členů v jeden den = jeden den. Vlastní název a sloučení mají přednost před tabulkou. Zálohy, přepravky, vratné lahve a tašky se neuvádějí. Co už je otevřené na seznamu, se vynechá, i když text jmenuje skupinu nebo kterýkoli produkt v ní. Žádný interval ani tvrzení, že něco dochází. Pole se nejmenuje `usual` (to jsou akce levnější než obvykle). |
| 5 | Položka: poslední zaplacená cena s obchodem a dnem (nejlepší úroveň párování), platné nabídky po obchodech, začínající do 7 dní (`from`), cena e-shopu; prošlé nikdy. Nabídky `maybe` jen bez lepší shody, nejvýše 5 na obchod (nejlevnější). |
| 6 | Součet za obchod: platná nabídka, jinak poslední cena v TOMTO obchodě (`old_items` po 30 dnech), jinak chybí. `common` porovnává jen položky oceněné ve všech porovnávaných obchodech. Množství: holé číslo nebo `x` je počet (`2x mléko`, `3 rohlíky`, `mléko 2`), stejně tak `ks` na začátku (`3 ks rohlík`). Číslo s jednotkou (`kg`/`dkg`/`g`/`l`/`cl`/`ml`, `ks` na konci) je velikost: přepočte se na balení spárovaného produktu (poslední zaplacený řádek, jinak první nabídka) a zaokrouhlí nahoru – `Vejce M 10 ks` u balení 10 ks = 1, `mléko 2 l` u balení 1 l = 2, u balení 1,5 l = 2, u balení 2 l = 1. Bez známé velikosti balení nebo v jiném rozměru = 1 balení; kusy u produktu bez velikosti jsou počet (`rohlík 3 ks` = 3). Vážené zboží (cena za kg/l) bere množství přímo (`šunka 0,5 kg` = 0,5). Jinak 1. Klíč rozhodnutí (`subject`) se tím nemění. |
| 7 | Přehled v jednom executor jobu, indexy na řádcích a nabídkách; cíl < 200 ms pro 3000 účtenek / 40 000 řádků. |

## Akceptace

| ID | Požadavek | Priorita | Akceptace (test) |
| --- | --- | --- | --- |
| SHP-001 | Import účtenek a nabídek | MVP | Given tatáž účtenka dvakrát, Then `unchanged: 1` a beze změny; opravená = `updated`, párování zůstane (`test_shopping_store.py`). |
| SHP-002 | Striktní validace, všechno-nebo-nic | MVP | Chybné pole → `invalid_format` s názvem pole, dosavadní data beze změny; chyba uprostřed transakce = rollback. |
| SHP-003 | Nabídky po zdroji | MVP | Nový import zdroje nahradí jen jeho nabídky; prázdný seznam nic nesmaže bez `replace_empty`. |
| SHP-004 | Velikost balení a jednotková cena | MVP | Pět vzorů z pravidla 1; bez velikosti `size_unknown`; kg vs. l se neporovná (`test_shopping_rules.py`). |
| SHP-005 | Párování | MVP | `KUR.PRS.RIZKY` ~ `kuřecí prsní řízky` = `sure`; rozlišující slova = neshoda; `maybe` nevstupuje do součtů. |
| SHP-006 | Rozhodnutí o produktech | MVP | Sloučení, odmítnutí, název a velikost platí i po opraveném importu. |
| SHP-007 | Obvyklé | MVP | Zboží koupené ≥ 3 různé dny za 90 dní je v `frequent` s `times`; 2 dny, den mimo okno, vrácení, záloha a položka na seznamu ne. Skupiny sčítají různé názvy; falešné skupiny (čokoládová vejce, popcorn máslo, …) ne. Dietní znění jen když ho nese každý nákup. |
| SHP-008 | Ceny položky | MVP | Platné a `from` nabídky, e-shop, příznaky karty a limitu; prošlé nikdy. |
| SHP-009 | Součet za obchod | MVP | Nabídka > poslední cena v obchodě (`old` po 30 dnech) > chybí; `common` přes společné položky. |
| SHP-010 | Výkon | MVP | 3000 účtenek / 40 000 řádků, přehled pod velkorysým limitem testu (cíl < 200 ms). |
| SHP-011 | Oprávnění | MVP | Každý příkaz pro admin, adult, child, kiosk, custom, nenamapovaného (`test_shopping_ws.py`); override nikdy neotevře nákupy dítěti/kiosku/custom. |
| SHP-012 | Seznam nedostupný | MVP | Bez entity nebo při chybě `todo.get_items`: `list.available: false`, historie a obvyklé fungují. |
| SHP-013 | Soukromí v logu | MVP | Import na úrovni DEBUG: v logu žádný název položky, prodejna, ID účtenky ani obchod. |
| SHP-014 | Recept do seznamu | MVP | Ingredience přepočtené na porce, u každé, co už na seznamu je; přidání přes `family/shopping/add`. |
| SHP-015 | Uvolnění DB | MVP | Unload integrace zavře `shopping.db`. |
| SHP-016 | UI Nákupy v kartě Nákup | MVP | Owner/adult: každá otevřená položka s cenou je dvouřádková (≈ 60 px): 1. řádek název a vpravo poslední zaplacená cena (při nejistém párování „asi …“), 2. řádek nejlepší akce – „Akce <cena> · <obchod>“ zeleně, „Od <den> <cena> · <obchod>“ jantarově, „Možná akce <cena> · <obchod>“ akcentem (nikdy zeleně), vždy s „ s kartou“, když je potřeba karta; bez akce „Ověřit cenu“ (nejistá poslední cena) nebo tlumené „Bez akce“. Název obchodu se nikdy nezkracuje: když se na 360 px nevejde za cenu, přejde celý na vlastní řádek (e2e „název obchodu u akce je vždy čitelný celý“). Elipsa jen na názvu položky, nikdy na ceně; položka bez dat má jen název. Nad řádky „Položka a akce / Naposledy“, jen když aspoň jeden řádek má poslední cenu. Zaškrtávátko jen odškrtává; zbytek řádku je jedno tlačítko (≥ 44 px, plný aria-label s cenou, akcí, kartou a daty), které otevře sheet s názvem položky: plný blok akce (platnost, velká cena, produkt, obchod · s kartou; u nejisté akce data v řádku obchodu) a obtažený tišší blok „Naposledy <den>“ (cena, produkt, obchod, „za 1 <jednotka>“ jen z API), další akce menší pod nimi. Nejisté párování se ptá „Je to ono?“ Ne / Ano ve svém bloku (při obou nejistých každý blok zvlášť), jisté má jedno tiché „Není to ono“ (reject), potvrzené nic. Odpověď volá `match`, přehled se načte znovu, sheet zůstane otevřený s fokusem uvnitř; Zpět ho zavře. Obvyklé jako 44px čipy s „+“ (jen název, aria-label „Přidat na seznam: <název>“), bez položek, které už jsou na seznamu; prázdné se skryje. „Porovnání obchodů“ (rozbaluje se na místě) a „Historie nákupů“ jako dva stejné řádky s druhým řádkem „Nejlevněji <obchod> <součet>“ jen když první obchod ocení vše, jinak „<obchod> <součet> · oceněno N z M“, resp. počet účtenek. Dítě, kiosk a host `overview` vůbec nevolají a kartu vidí beze změny (`ShoppingPrices.test.tsx`). |
| SHP-017 | Historie nákupů | MVP | Sheet „Historie nákupů“: po 20 účtenkách („Načíst další“), skupiny po dnech, filtr obchodu a textu (bez diakritiky), klepnutí ukáže řádky účtenky. |

## Stránka Nákupy (#291)

Vlastní panel `homebrain-nakupy` (modul `shopping`, ikona `mdi:basket-outline`, `require_admin: false`), varianta B návrhu: hledání, pohledy s počty, obchody, jeden seznam výsledků s „Načíst další“ a „Nákupní seznam“ (na telefonu a tabletu spodní lišta + sheet, od 900 px šířky panelu lepivý panel vpravo). UI `modules/shopping`, dev mock `?shopping=full|start|nolist|listfail|error|loading|stale|noaccess`.

### Oprávnění

Stránka je jen pro dospělé (owner, adult). Dítě, kiosk a host nevidí žádnou změnu: žádnou položku „Nákupy“ v menu ani postranním panelu a žádný příkaz této stránky; všechny tři příkazy jsou vázané na roli, override je dítěti, kiosku ani `custom` nepřidá. `family/shopping/add` v Rodině zůstává beze změny (owner + každá namapovaná role).

| Příkaz `homebrain/shopping/…` | owner | adult | child | kiosk | guest | custom |
| --- | :-: | :-: | :-: | :-: | :-: | :-: |
| `offers` | ✓ | ✓ | – | – | – | – |
| `list/add`, `list/undo`, `list/update`, `list/remove`, `list/clear_done`, `list/move` | ✓ | ✓ | – | – | – | – |

### Import: dietní štítky a cena bez karty

Nabídka smí nést `diet` (seznam z `gluten_free`, `lactose_free`) a `price_without_card` (Kč, > 0). Obě pole jsou volitelná, staré payloady zůstávají platné. Schéma DB v2 přidává `offers.diet` a `offers.price_without_card_h`; migrace štítky stávajících nabídek doplní ze znění, downgrade sloupce odebere.

Nabídka smí nést volitelné `allergens`: `null` nebo `{"contains": [kód…], "may": [kód…]}`. Kódy: `gluten`, `milk`, `soy`, `egg`, `mustard`, `sulphites`, `nuts`, `celery`, `fish`, `sesame`, `peanut`, `crustaceans`, `molluscs`, `lupin`, `other`. Validace je uzavřená (žádné duplicity, nejvýše 15 v každém seznamu, kód v obou zůstane jen v `contains`). Chybějící nebo `null` = neuvedeno; staré payloady zůstávají platné. Schéma v4 přidává nullable sloupec `offers.allergens` (NULL ≠ uvedený prázdný objekt), s downgrade. Řádky `offers` vrací `allergens`. Sloučení duplicit sjednocuje alergeny a nikdy je nepřenese na jiný výrobek; `null` zůstane jen když jsou všechny `null`.

Nabídka smí nést volitelné `image` (#303): `null` nebo `{"url", "kind": "product" | "leaflet", "box"}`. `product` = fotka od obchodu, `box` musí být `null`. `leaflet` = stránka letáku, `box` je povinný výřez `[x, y, w, h]` v podílech 0–1 (konečná čísla, ne `bool`, `w` a `h` > 0, `x + w` ≤ 1 a `y + h` ≤ 1 s tolerancí 0,001). `url` jen `https://`, nejvýše 500 znaků, bez mezer, uvozovek, zpětného lomítka, uživatele a portu, host přesně jeden z: `cdn.rohlik.cz`, `kaufland.media.schwarz`, `images.cdn.europe-west1.gcp.commercetools.com`, `view.publitas.com`, `files.rewe.co.at`, `imgproxy.leaflets.schwarz`. Chybný obrázek odmítne celé volání jako jiné chybné pole; chybějící nebo `null` = bez obrázku, staré payloady zůstávají platné. Schéma v5 přidává nullable sloupec `offers.image` (JSON), s downgrade. Řádky `offers` vrací `image`; dekóduje se jen pro vrácenou stránku, výpis tím nezpomalí. Při sloučení duplicit si zobrazený řádek nechá svůj obrázek, bez něj převezme obrázek sloučeného řádku téhož obchodu. HomeBrain obrázek nikdy nestahuje; načte ho prohlížeč až v detailu nabídky.

Bezpečnost: nabídka, jejíž `contains` nebo `may` obsahuje `gluten`, nikdy nedostane štítek `gluten_free` ani poznámku, ať název říká cokoli. `milk` štítek `lactose_free` neruší. Štítky se z alergenů nikdy neodvozují.

Pohled `soy_free` („Bez sóji“): jen nabídky s uvedenými alergeny, kde sója není v žádném seznamu. Neuvedené složení v něm nikdy není. Nad výsledky: „Jen zboží, u kterého obchod uvádí alergeny a sója mezi nimi není. U letáků složení neznáme.“ UI nikdy netvrdí, že výrobek je bez sóji.

Štítek = sjednocení importovaného `diet` a výslovného znění v názvu + `detail`: „bez lepku“, „bezlepkový“, „gluten free“, „bez laktózy“, „bezlaktózový“, „lactose free“ a spojení („bez lepku a laktózy“, „bez laktózy a lepku“). Nikdy: „se sníženým obsahem laktózy“, „bez cukru“, krmivo pro zvířata (ani s importovaným štítkem). Složení se nikdy neodvozuje. Řada „K-Free“ bez výslovného znění dostane `diet_note: "k_free"` a na Nákupy ikonu bez lepku s otazníkem („možná bez lepku, ověř na obalu“), žádný jistý symbol. Smíšená nabídka („klasické i bezlepkové“, „běžný nebo bezlepkový“, „i bez laktózy“, „s laktózou i bez laktózy“, „v nabídce také bez lepku“, „bezlepkové i klasické“, „klasický/bezlepkový“, „vybrané druhy bez lepku“, „také v bezlepkové variantě“) nedostane jistý symbol ani s importovaným `diet`, jen `diet_note: "mixed"` a na Nákupy ikonu s otazníkem („možná jen některé druhy, ověř na obalu“); stejnou poznámku má každá nabídka, která dietu zmiňuje, ale symbol nedostala; „bez lepku a/i laktózy“ a „bezlepkový i bezlaktózový“ zůstávají označené oběma. Zápor („není bez lepku“, „není bezlepkový“, „nevhodné pro bezlepkovou dietu“) nedostane symbol ani textový štítek. Pravidlo je uzavřené: symbol je jen u znění, o kterém se ví, že je bezpečné, cokoli jiného ho zruší. **Název** musí popisovat jeden výrobek: žádný výčet ani spojka („pšeničný a bezlepkový“, čárka, lomítko, pomlčka, závorka, odrážka, nový řádek), dieta nesmí patřit jen části, příloze nebo účelu („s bezlepkovou omáčkou“, „v kornoutu bez lepku“, „koření na bezlepkový chléb“; použití výrobku jako „na vaření“ nevadí), žádná zkratka („vč.“, „např.“), žádný jiný tvar („včetně bezlepkových“). **`detail`**: říká-li dietu jen on, smí vedle ní být pouze velikost, cena, „různé druhy“ / „2 druhy“, stav („baleno“, „mražené“) a údaj o prodejně („jen hypermarket“); jakékoli jiné slovo může být další varianta („vaječné, bezlepkové“). Pochybné slovo („jen“, „nebo“, „vybrané“, „běžný“, zápor …) ruší symbol kdekoli, obilovina s lepkem („pšeničný“, „žitný“, „lepkový“) ruší „bez lepku“. Některé opravdu bezlepkové výrobky symbol tím ztratí; chybný symbol je horší než žádný. Chybějící symbol znamená jen „neoznačeno“.

### `offers` `{text?, shops?: [..], view?: "for_you", sort?: "ending", page?: 0, page_size?: 20 (max 100)}`

`view`: `all`, `gluten_free`, `lactose_free`, `soy_free`, `usual` („Co kupujete“), `for_you` (= `usual` ∪ obě dietní skupiny, bez duplicit, `usual` první). `sort`: `ending` (končí nejdřív), `price`, `name`. `text` hledá bez ohledu na velikost písmen a diakritiku v názvu + `detail`. Táž nabídka ze dvou zdrojů je jeden řádek, jen když se shoduje obchod, název bez diakritiky, cena, platnost, velikost balení, zbytek `detail` i dietní znění; přednost má leták řetězce (`letaky-<řetězec>`) před hledáním Kupi (`letaky-kupi`) a štítky se sjednotí. Jakýkoli rozdíl nechá oba řádky: výrobek zobrazený dvakrát nevadí, štítek předaný jinému výrobku ano. Říká-li řádek se stejným názvem, cenou a platností „není bez lepku“ nebo „jen některé druhy“, štítek pouze z importu se zahodí. Řádek jen z Kupi má v řádku údajů „zdroj Kupi“.

```json
{
  "rows": [{"id": 12, "source": "kupi", "shop": "albert", "name": "Polotučné mléko", "detail": "1 l",
            "price_h": 1790, "price_without_card_h": null, "needs_card": false, "max_qty": null,
            "kind": "promo", "url": null, "valid_from": "2026-03-10", "valid_to": "2026-03-16",
            "starts_later": false, "unit_price": {"value_h": 1790, "per": "l", "reason": null},
            "diet": [], "diet_note": null, "allergens": null, "image": null,
            "usual": {"product_id": 7, "price_h": 2490, "saving_h": 700, "days": 3,
                      "unit_price": {"value_h": 2490, "per": "l", "reason": null}},
            "on_list": false, "group": "usual"}],
  "total": 16, "page": 0, "page_size": 20, "offers_total": 1745,
  "counts": {"views": {"for_you": 16, "usual": 6, "gluten_free": 6, "lactose_free": 5, "soy_free": 0, "all": 1745},
             "shops": {"albert": 571, "kaufland": 812, "penny": 362}},
  "leaflets": [{"source": "lidl", "fetched_at": "2026-03-01T06:00:00Z", "valid_to": "2026-03-08",
                "valid": 0, "upcoming": 0, "shops": ["lidl"], "stale": true}],
  "has_receipts": true,
  "list": {"available": true, "can_move": true, "items": [{"uid": "u1", "summary": "Chléb bez lepku", "diet": ["gluten_free"], "done": false}]}
}
```

- Prošlé nabídky se nevrací nikdy; ty, které ještě nezačaly, mají `starts_later: true`.
- Počty pohledů respektují text a obchody, počty obchodů text a pohled.
- Žádná sleva se nevymýšlí: data nemají běžnou cenu. „Co kupujete“ porovnává s mediánem zaplacené jednotkové ceny.
- `leaflets`: po zdroji kdy se načetl, poslední platnost, počet platných a budoucích nabídek, `stale` = žádná platná nabídka. Důvod chybějícího letáku HomeBrain nezná a neuvádí.
- `on_list`: otevřená položka seznamu nese stejný text nebo jistou shodu (`maybe` ne). `list.items[].diet` je ze znění textu položky.

**„Co kupujete“ (`usual`)**: jen nabídky platné dnes nebo začínající do 7 dnů (8. den a dál ne), produkt koupený aspoň 3 různé dny za posledních 180 dní, nabídka s JISTOU shodou (automatické `sure` nebo potvrzené rozhodnutí; nikdy `maybe`, nikdy odmítnutá) a jednotková cena nabídky nižší než medián zaplacené jednotkové ceny. Neznámá nebo nesrovnatelná velikost (kg × ks) = nezobrazí se. `usual.price_h` = medián × balení nabídky, `saving_h` = rozdíl.

### `list/add` `{summary, diet?}` a `list/undo` `{uid}`

`diet` jsou štítky nabídky: co název neříká, přibude do textu („Těstoviny (bez lepku)“), takže symbol zůstane i v seznamu a „už na seznamu“ porovnává text bez té přípony. `list/add` přidá jednu položku do NASTAVENÉHO seznamu (`todo.add_item`) a uid zjistí rozdílem `todo.get_items` před a po: `{"uid", "summary", "diet"}` (`uid: null`, když ho nejde určit – pak bez „Vrátit“). `list/undo` odebere (`todo.remove_item`) jen uid, které TENTÝŽ uživatel přidal přes `list/add` v posledních 10 minutách; cizí, prošlé nebo neznámé uid = `not_found`. Jiné služby ani entity se nevolají. Chybějící seznam = `not_configured`, selhání služby = `service_failed`; akce fungují dál a UI hlásí nedostupný seznam.

### Úpravy seznamu (#302)

`list/update` `{uid, summary?, done?}` (aspoň jedno), `list/remove` `{uid}`, `list/clear_done` `{}`. Jen nastavená entita, jen `todo.update_item` / `todo.remove_item`. Uid musí být na seznamu právě teď, jinak `not_found`. `clear_done` smaže přesně ta dokončená uid, která právě načetl. `offers.list` vrací i dokončené položky (`done`); `on_list` a vynechání z Obvyklé počítají jen otevřené. `list/move` `{uid, previous_uid?}` (bez `previous_uid` = první). Obě uid musí být právě teď na seznamu a otevřená a musí se lišit. Přesun jde přes `async_move_todo_item` entity, jen když podporuje `MOVE_TODO_ITEM`; jinak `not_supported` a `offers.list` hlásí `can_move: false`. Platforma `shopping_list` vloží položku hned za `previous_uid` v uloženém pořadí (dokončené mezi otevřenými zůstanou). UI: ikony 18 px za názvem místo textových štítků, sheet se složením, upravitelný seznam, řazení Ručně / A–Z (A–Z jen pohled, české řazení).

### Detail akce a loga obchodů (#303)

Název akce i s ikonami je jedno tlačítko („Detail akce: <název>, <ikony>“) s tichým podtržením; otevře jediný sheet detailu (na telefonu a tabletu zespodu). Otevře ho i klepnutí na řádek s balením. Ikony alergenů už nemají vlastní sheet, otevírají tentýž detail. „Na seznam“ v řádku funguje samo a detail nikdy neotevře. Po zavření se fokus vrátí na tlačítko názvu. Řádek nemá nový sloupec a není vyšší.

Detail v tomto pořadí: obrázek, celý název, cena (s kartou / bez karty), balení a jednotková cena, max. N ks, obchod s logem, platnost, obvyklá cena (když je známá), symboly a alergeny stejně jako dřív, „Na seznam“ a „Otevřít u obchodu“ (když je `url`, nová karta, `noopener noreferrer`).

- Obrázek se načte až po otevření detailu, v seznamu nikdy; `referrerPolicy="no-referrer"`, `decoding="async"`. Pevná výška (220 px na telefonu, 260 px od 600 px) na světlém podkladu v obou motivech, celý výrobek (contain), při načítání tichý zástupce.
- `product`: popisek „Fotka od obchodu“. `leaflet`: jen část `box`, zmenšená do plochy ve správném poměru stran podle skutečné velikosti stránky; popisek „Výřez z letáku, může být vidět i vedlejší zboží.“ je povinný (asi každý dvanáctý výřez ukazuje hlavně souseda). Klepnutí ukáže výřez s okolím a orámuje původní výřez, další klepnutí vrátí zpět; žádný prohlížeč celé stránky.
- Bez obrázku žádný prázdný rámeček, detail začíná názvem. Chyba načtení: jeden řádek „Obrázek se nepodařilo načíst.“ a plocha zmizí.
- Alt: název výrobku, u letáku „Výřez z letáku: <název>“.

**Vlastní loga obchodů.** Loga se nikdy neskládají do panelu ani do repozitáře.

1. V Home Assistantu vytvoř složku `www/homebrain/shops/` (typicky `/config/www/homebrain/shops/`).
2. Nahraj soubory log (SVG, PNG nebo WebP), jen **prosté názvy souborů** bez cest.
3. Přidej `manifest.json`; klíč je ID obchodu z importu (`[a-z0-9_-]{1,32}`):

```json
{
  "schema": 1,
  "logos": {"albert": "albert.svg", "kaufland": "kaufland.png"}
}
```

Panel načte `/local/homebrain/shops/manifest.json` jednou (sdílené `loadAssetManifest`, zod schéma). Logo stojí před názvem obchodu (název zůstává textem) v řádku akce (plocha 36 × 20 px), v detailu (50 × 28 px) a v čipech obchodů, na malé světlé destičce, aby tmavá loga byla čitelná i v tmavém motivu, `alt=""`. Výsledky čekají na manifest nejvýš 1,5 s, takže řádky při jeho příchodu neposkočí. Destička má pevnou velikost a v řádku se ukáže jen tam, kde řádek nezvýší (úzký sloupec údajů na tabletu ji u delší platnosti vynechá, změří se před vykreslením a znovu při změně šířky). Bez manifestu, u neznámého obchodu nebo při rozbitém souboru je jen název, bez mezery. Karta Nákup v Rodině loga nemá. Pro vývoj: `HB_SHOP_LOGOS_DIR=<složka> pnpm dev` servíruje místní složku na stejné adrese.

### Akceptace

| ID | Požadavek | Akceptace (test) |
| --- | --- | --- |
| SHP-020 | Dietní štítky jen ze znění a importu | Všechna znění výše včetně negativních (`test_shopping_tips.py`). |
| SHP-021 | Schéma v2 | Migrace s backfillem, downgrade, chyba backfillu = rollback kroku. |
| SHP-022 | Výpis akcí | Stránkování, text bez diakritiky, obchody, pohledy, řazení, počty, žádné prošlé, `starts_later`. |
| SHP-023 | Co kupujete | Začátek za 7 dní ano, za 8 dní ne; nejistá shoda, neznámá velikost, < 3 dny a dražší nabídka vyloučené; potvrzení zahrne, odmítnutí vyloučí. |
| SHP-024 | Přidání a vrácení | uid vrácené, vrácení jen vlastní položky do 10 minut, selhání služby, chybějící seznam. |
| SHP-025 | UI stránky | Pohledy, hledání, přidání/vrácení, „už na seznamu“, symboly s názvy, stavy načítání / chyby / bez výsledku / bez seznamu / bez účtenek / starý leták (`ShoppingView.test.tsx`, `shopping.spec.ts`). |
| SHP-026 | Symboly v kartě Nákup | Akce v Rodině mají stejné symboly a jejich text v aria-label řádku (`ShoppingPrices.test.tsx`). |
| SHP-027 | Alergeny a sója | Import, schéma v4, gluten safety, `soy_free`, ikony a sheet (`test_shopping_allergens.py`, `ShoppingView.test.tsx`). |
| SHP-028 | Upravitelný seznam | Přidat, odškrtnout, přejmenovat, smazat s Vrátit, přesun, oprávnění (`test_shopping_allergens.py`). |
| SHP-029 | Obrázek nabídky | Import všech tvarů včetně odmítnutých, schéma v5 tam i zpět, sloučení duplicit bez přenosu mezi obchody (`test_shopping_images.py`). |
| SHP-030 | Detail akce a loga | Obrázek až po otevření, výřez na výšku i na šířku, zvětšení, chyba, bez obrázku, jeden sheet pro ikony i řádek, klávesnice a fokus zpět, bez manifestu jen názvy, řádky se s logy nezvýší (`OfferDetail.test.tsx`, `crop.test.ts`, `shopping-pictures.spec.ts`). |

## Rychlost výpisu akcí (#300)

- Štítky, velikosti a „Co kupujete“ se pro všechny nabídky počítají jednou (`tips.prepare`) a drží v paměti, dokud se nezmění databáze nebo den. Filtr, řazení, stránkování a `on_list` se počítají při každém dotazu.
- Výpis se připraví předem po startu Home Assistanta a po každém importu. Když příprava selže, zapíše se jen `offers_warm_failed` a výpis si ji udělá první dotaz sám.
- Texty nabídek se rozebírají jednou (`lru_cache`, `TEXT_CACHE`), protože letáky opakují stejné názvy.

## Sdílený seznam s Rodinou (#310)

Nákupy a karta Nákup v Rodině používají `EditableList` z `@homebrain/ui` a stejný seznam v HA. V Nákupech zůstává seznam v postranním panelu a na užších displejích v dolním sheetu. Přejmenování probíhá přímo v řádku, smazání lze vrátit do 10 sekund a dokončené položky jsou sbalené pod „Koupeno (N)“. Ruční přesun funguje tažením i pomocí šipek na klávesnici nebo nabídky Nahoru/Dolů. Obnova dat zachová rozepsaný název a polohu řádků během tažení.
