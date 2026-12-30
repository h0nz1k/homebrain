# Účtenky a záruky

Backend pro [#296](https://github.com/h0nz1k/homebrain/issues/296). Všechny níže uvedené příkazy mají předponu `homebrain/shopping/` a vyžadují roli owner (HA admin) nebo adult. Oprávnění modulu Nákupy lze dospělým omezit. Příkazy `import` a původní `receipt/delete` zůstávají pouze pro HA admina.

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
