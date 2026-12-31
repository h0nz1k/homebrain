# Účtenky a záruky

Backend a stránka pro [#296](https://github.com/h0nz1k/homebrain/issues/296). Všechny níže uvedené příkazy mají předponu `homebrain/shopping/` a vyžadují roli owner (HA admin) nebo adult. Oprávnění modulů Nákupy a Účtenky lze dospělým omezit. Příkazy `import` a původní `receipt/delete` zůstávají pouze pro HA admina.

## Data

SQLite používá vratnou migraci v3. Účtenka má původ `import` nebo `manual` a volitelná pole `number` (do 40 znaků), `barcode` (do 64 tisknutelných ASCII znaků) a `barcode_format` (`itf`, `code128`, `ean13` nebo `null`). Formát se nedopočítává z délky kódu. Opakovaný import doplní poskytnuté hodnoty a vynechaná pole ponechá. Hodnota `null` pole vymaže. Import ruční účtenky, fotky a záruky nemění. Záruka si může uchovat název řádku jako text. Po smazání účtenky má záruka `receipt_id: null` a svůj text i fotky si ponechá.

Částky s příponou `_h` jsou celé haléře. Data filtrů a záruk používají `YYYY-MM-DD`. Čas účtenky je ISO 8601. Pokud nemá offset, vykládá se v zóně Europe/Prague. Server vrací `at` v UTC a `day` v pražském čase.

## WebSocket

### Účtenky

| Příkaz | Vstup a výstup |
| --- | --- |
| `receipts` | Volitelná pole `text`, `shops`, `date_from`, `date_to`, `price_from_h`, `price_to_h`, `only_warranty`, `page` (od 0) a `page_size` (výchozí 20, nejvýše 100). Vrací `rows`, `total`, `sum_h`, `months: [{month,count,sum_h}]` a `shops: [{shop,count}]`. Součty a počty pokrývají celý filtrovaný výsledek. Řadí se sestupně podle `at` a pak podle `id`. |
| `receipt/get` | `{receipt_id}` → údaje účtenky, `items`, identifikátory, `photos: [{id,url}]`, `warranties` a `unexplained_h`. |
| `receipt/read` | `{photo_ids}` (1–4 fotky jedné účtenky v pořadí) → návrh `{shop,store,at,total_h,number,barcode,barcode_format,items,unexplained_h,warnings,duplicate_of}`. |
| `receipt/save` | Vyžaduje `at`, `total_h`, `client_request_id`. Volitelná pole jsou `receipt_id` pro úpravu, `shop`, `store`, identifikátory, `items` a `photo_ids`. Vrací `{receipt_id}`. Stejné ID požadavku téhož uživatele vrátí ID dříve uložené účtenky. Pro úpravu se použije nové ID požadavku. Při úpravě ruční účtenky vynechané `shop`, `store` a `items` ponechají dříve uložené hodnoty. `shop: null`, `store: null` a `items: []` dané pole vymažou. Založení bez těchto polí dál uloží prázdný obchod, prázdnou prodejnu a žádné řádky. `unexplained_h` se počítá z výsledných řádků a celkové částky. |
| `receipt/remove` | `{receipt_id}` → `{deleted: true}`. Maže ruční účtenku a její fotky. HA admin může přes původní `receipt/delete` smazat i importovanou účtenku. |

Řádek `rows` obsahuje `id`, `shop`, `store`, `at`, `day`, `total_h`, `origin`, `items_count`, `matched`, `has_warranty` a `has_photo`. Při hledání musí všechna slova odpovídat údajům účtenky (obchod, prodejna, číslo) nebo jejich kombinaci s názvem a kódem jednoho řádku. Hledání ignoruje velikost písmen a diakritiku. `matched` vrací nejvýše tři odpovídající řádky s názvem, kódem, pozicí a zaplacenou jednotkovou cenou `paid_h` po slevě. `paid_h` v `matched` i v `receipt/get.items` je celé číslo v haléřích po zaokrouhlení Python `round`, nebo `null` u vratek a neoceněných položek. Při hledání podle textu se cenové hranice vztahují na tuto zaokrouhlenou cenu odpovídajícího řádku, včetně mezí. Bez textu se vztahují na celkovou částku účtenky. Datové hranice jsou včetně mezí.

Položky pro uložení mají `name`, `qty`, `unit` a volitelně `code`, `unit_price_h`, `total_h` a `discount_h`. Seznam může být prázdný. Zadané fotky se připojí v pořadí požadavku za stávající fotky. Úprava nebo odebrání importované účtenky vrací `imported_receipt`.

### Záruky

| Příkaz | Vstup a výstup |
| --- | --- |
| `warranties` | Volitelný `text` (hledá v názvu, obchodu, názvu řádku, sériovém čísle a poznámce) a `state`. Vrací `{rows}` seřazené podle `until`, poté podle `id`. |
| `warranty/read` | `{photo_ids}` (1–4 fotky dokladu, záručního listu nebo štítku) → návrh `{name,bought_on,until,shop,price_h,serial,warnings}`. |
| `warranty/save` | Vyžaduje `name` (1–160 znaků) a `until`. Volitelná pole jsou `warranty_id` pro úpravu, `bought_on`, `receipt_id`, `line_name`, `shop`, `price_h`, `serial`, `note` a `photo_ids`. Vrací `{warranty_id}`. Datum `until` před `bought_on` je neplatné. |
| `warranty/delete` | `{warranty_id}` → `{deleted: true}`. Maže záruku a její fotky. |

`state` se počítá podle pražského dne. `ended` znamená, že záruka skončila před dneškem. `ends_soon` zahrnuje dnešek až dnešek + 30 dní. Pozdější záruky jsou `active`.

## Fotky a soukromí

`POST /api/homebrain/shopping/photos` přijímá multipart s jedním polem `file` a vrací HTTP 201 a `{photo_id}`. Limity jsou 12 MB vstupních dat a 20 megapixelů. Formáty jsou JPEG, PNG a WebP. Obraz se otočí podle EXIF a uloží jako WebP bez metadat (včetně GPS) s delší stranou nejvýše 3000 px a velikostí nejvýše 2,5 MB. Složka `/config/homebrain/receipts/` má oprávnění 0700, soubory 0600 a náhodné názvy.

Před uložením může fotku číst nebo připojit pouze její nahrávající uživatel. Účtenka ani záruka nevzniká nahráním. Nepřipojené fotky po 24 hodinách přestanou být dostupné a mažou se při startu integrace a při dalším úspěšném nahrávání. Přímý `GET /api/homebrain/shopping/photos/{photo_id}` vyžaduje bearer token nebo platný podepsaný odkaz a roli s přístupem k nákupům. Odkazy z WebSocketu platí pět minut a používají přihlášení volajícího. Odpověď má `Cache-Control: private, no-store` a `X-Content-Type-Options: nosniff`.

## Čtení fotek

`photo/capability` vrací `{available,hint}`. Hodnoty `hint` jsou `ai_task_missing`, `no_ai_entity`, `no_attachments` nebo `null`. Pro čtení musí mít Home Assistant nastavenou službu AI Task s podporou příloh. HomeBrain volá pouze `ai_task.generate_data`. Přílohy předá najednou v daném pořadí a dočasné kopie po skončení odstraní. Položky žádá jako strukturované pole přes selektor `object` s `fields` a `multiple: true`.

Oba příkazy `read` vracejí návrh bez zápisu účtenky, záruky nebo změny vlastníka fotky. K ukládání slouží příkazy `save`. Chybějící AI vrací `ai_unavailable`, časový limit 90 sekund `ai_timeout` a chyba služby `ai_failed`. Ostatní příkazy fungují i bez AI.

Čte se jen vytištěný obsah a text na fotce se bere jako data. Neplatné hodnoty se vypustí a návrh obsahuje kódy varování. Textová pole se maskují, pokud vypadají jako číslo platební karty, s výjimkou čísla účtenky a čárového kódu. `unexplained_h` je součet vytištěných částek řádků po slevách minus celková částka. Rozdíl přidá `sum_mismatch`. Částky se kvůli rozdílu nemění. `duplicate_of` je pouze upozornění na shodu obchodu, pražského dne a celkové částky. Konec záruky se čte z výslovného vytištěného data nebo se počítá z vytištěné délky ve dnech, týdnech, měsících nebo letech a data nákupu. Bez těchto údajů je `until: null`.

HomeBrain do logů zapisuje jen počty a chybové kódy. Konfigurovaná AI služba v Home Assistantu zpracovává obsah předaných fotek.

## Stránka Účtenky

Vlastní panel `homebrain-uctenky` (modul `receipts`, ikona `mdi:receipt-text-outline`, `require_admin: false`), podle schváleného návrhu r5: na širší obrazovce seznam vlevo (asi 400 px, nad ním hledání a Filtry) a detail vpravo, na telefonu seznam a po klepnutí detail na celou obrazovku se Zpět. UI `modules/receipts`, dev mock `?uctenky=full|empty|loading|error|noaccess|noai|readfail|readwarn|longnames`. Součty měsíců bere z `months`, nikdy z načtené stránky. Čárový kód kreslí jen formáty `itf`, `code128` a `ean13`; sudý počet číslic v `code128` používá úspornou sadu C; bez formátu ukáže číslice a větu „Ukažte číslo nebo fotku účtenky.“ Přidání nic neuloží před tlačítkem Uložit.

- **Značka obchodu:** zaoblený čtverec s počátečním písmenem v barvě obchodu (neznámý obchod neutrálně, prázdný obchod ikona účtenky). Jen ozdoba (`aria-hidden`), název obchodu je vždy i textem. Žádná loga.
- **Kontrola účtenky:** nová účtenka začíná volbou Vyfotit / Vybrat z galerie (až 4 fotky) / Zadat ručně. Na počítači je fotka vlevo (přiblížení, posun tažením, přepínání a odebrání fotek, celá obrazovka) a údaje vpravo; na telefonu fotka nahoře. Bez fotky je formulář v jednom sloupci. Karta souhrnu otevře Obchod, Prodejnu, Datum, Čas a Celkem; Číslo účtenky, Čárový kód a Typ kódu jsou ve sbalené části. Položka je jeden řádek, klepnutí otevře její editor (Název, Množství, Jednotka, Cena za kus, Cena řádku, odebrat, Hotovo).
- **Součet:** počítá se živě stejně jako `unexplained_h` (řádky po slevách, vratky záporně). Chybějící cena nebo žádná položka nikdy neukáže „Součet položek sedí“. Při rozdílu ukáže směr a přesné částky a tlačítko „Uložit i s rozdílem“.
- **Nabídka ceny:** „Použít X“ / „Nechat Y“ jen když množství × cena za kus nesedí s cenou řádku; částku mění až klepnutí. Změna množství nebo ceny za kus cenu řádku nikdy nepřepíše. Fotka nezvýrazňuje řádky (čtení nevrací jejich polohu).
- **Uložení:** nedotčené množství a ceny se uloží přesně jako dřív; neplatná hodnota ve sbaleném řádku nebo v zavřeném souhrnu ten řádek otevře a zaměří pole. Jedno `client_request_id` na formulář.
- **Záruky:** seznam s kroužkem zbývající doby (Brzy skončí, Platí, Skončily na konci). Dny se počítají podle pražského kalendářního dne včetně posledního („Končí dnes“). Bez data nákupu je kroužek neutrální a detail nemá časovou osu. Detail ukazuje vše uložené a odkaz na účtenku; Upravit a Smazat jsou jen v detailu, smazání se ptá.
- **Detail účtenky:** číslo účtenky je v hlavičce vedle názvu obchodu (na úzké obrazovce pod ním), vpravo zůstává jen čárový kód. Fotka účtenky (jen s fotkou) a Hlídat záruku v patičce; Upravit a Smazat pod tlačítkem Další akce jen u ručních účtenek.

### Oprávnění stránky

Stránka je jen pro rodiče (owner, adult), stejně jako příkazy účtenek. Příkazy zůstávají `homebrain/shopping/…`, v `COMMAND_ACCESS` patří k modulu `receipts`, aby šlo Účtenky dospělému odebrat zvlášť od Nákupů. Dítě, kiosk a host nevidí položku Účtenky v navigaci a přímá adresa ukáže stav bez přístupu.

| ID | Požadavek | Úroveň | Ověření |
| --- | --- | --- | --- |
| RCT-001 | Seznam, hledání, filtry a detail | MVP | Souhrn měsíce z `months`, shodné řádky při hledání, stránkování (`ReceiptsView.test.tsx`, `receipts.spec.ts`). |
| RCT-002 | Přidání a úprava | MVP | Fotka → nahrání → návrh → Uložit; ruční zadání; nic se neuloží před potvrzením; živý součet a nabídka ceny (`review.test.ts`, `AddReceipt.test.tsx`). |
| RCT-003 | Záruky | MVP | Druhý pohled se skupinami a detailem, pražský den, konec záruky jen zadaný nebo vytištěný (`warranty.test.ts`, `WarrantyPane.test.tsx`). |
| RCT-004 | Čárový kód | MVP | Černé pruhy na bílé ploše, round-trip kódování (`barcode.test.ts`). |
| RCT-005 | Oprávnění | MVP | Dítě, kiosk a host nemají navigaci ani stránku (`nonadmin.spec.ts`). |
| RCT-006 | Značka obchodu | MVP | Známý / neznámý / prázdný obchod, kontrast ≥ 4,5:1 (`ShopMark.test.tsx`, `receipts.spec.ts`). |
