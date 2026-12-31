# Role a přístup k panelům

Navazuje na [ADR-0002](../adr/0002-roles-and-users.md) §3.1 a Fázi 4 z [ADR-0001](../adr/0001-frontend-architecture.md) §9.

## Jak přidělit roli

Nastavení → Zařízení a služby → HomeBrain → Konfigurovat → **Uživatelé a role**: vyberte
uživatele Home Assistantu (nabízí se jen aktivní ne-admin účty) a roli `Dospělý`, `Dítě`,
`Kiosk (kuchyňský tablet)`, `Vlastní` nebo `Host`; „Odebrat roli“ mapování smaže. Správci HA
jsou vždy `owner` a v nabídce nejsou. Kiosk účtu zapněte „Může se přihlásit pouze z místní sítě“.
Po výběru role následuje krok **Přístup k panelům** (níže). Totéž umí admin-only WS
`homebrain/roles/set` / `homebrain/roles/get` (pole `module_access`, `robot_slots`, `sidebar_lock`).

## Přístup k panelům (úrovně na modul)

Efektivní přístup = výchozí matice role, přepsaná pro daného uživatele a modul:

| úroveň | co znamená |
| --- | --- |
| `Podle role` | bez přepsání, platí matice role níže |
| `Žádný` (`none`) | panel ukáže „Nemáte přístup“, příkazy modulu vrací `unauthorized` |
| `Čtení` (`read`) | jen čtecí příkazy modulu |
| `Zápis` (`write`) | čtení + běžné zápisy (spuštění úklidu, předvolby, odškrtnutí, …) |
| `Plný` (`full`) | zápis + správa modulu, kterou jinak má jen správce HA |

- Role `Vlastní` nemá ve výchozím stavu nic. Přístup se skládá jen z přepsání.
- Žádná role nedává `full`. Správce HA má `full` všude a přepsání na něj nepůsobí.
- Přepsat jde moduly s panelem pro ne-adminy: Dnes, Počasí, Energie, Topení, Odpady, Roboti,
  Rodina, Nákupy, Účtenky, Recepty, Síť, Kuchyň, Hlídání domu.
- Uloženo v options: `module_access: {user_id: {modul: úroveň}}`, `robot_slots: {user_id: [1]}`,
  `sidebar_lock: {user_id: true}`. Neznámý modul, úroveň nebo slot se ignoruje. Uživatel bez
  role zůstává hostem, jeho přepsání se nepoužijí.

### Co odemyká `full`

| modul | `read` | `write` | `full` navíc |
| --- | --- | --- | --- |
| Energie | přehled, srovnání, faktury a nabídky ke čtení | totéž | nahrání, úprava a mazání faktur (i HTTP upload a originál souboru), tarif a nastavení (`energy/settings/set`), nabídky (`offers/save|delete`) |
| Topení | vše ke čtení (stav, historie, sezóny) | totéž | `heating/import_history` |
| Roboti | stav, mapa, historie, předvolby a plány ke čtení | start úklidu, předvolby, výchozí nastavení, plány, společná pauza | noční klid a služba upozornění (`schedules/settings`) |
| Odpady | historie svozů | totéž | datový horizont kalendáře („Co s tím“) |
| Počasí | vše | totéž | nic navíc |

U ostatních modulů (Dnes, Rodina, Nákupy, Účtenky, Recepty, Síť, Kuchyň, Hlídání domu) se `full` chová jako
`write`. Jejich správa (úpravy receptů, seznam zařízení v síti, nastavení Rodiny, …) zůstává
jen správci HA. Schvalování povinností a výměny v Rodině se dál řídí rolí: přepsání je umí
odebrat, ne přidat jiné roli.

Každý příkaz `homebrain/*` je zařazený v jedné tabulce `roles.COMMAND_ACCESS` (modul + třída
`read` / `write` / `manage` / `admin`). `manage` vyžaduje `full`. `admin` zůstává jen správci HA:
vazby (`bindings/set`), role (`roles/get|set`), nastavení Rodiny, panely Nastavení, Přístup,
Agenti, Infrastruktura, Zprávy, Vinotéka a Zdraví.

### Roboti a omezení na vybrané roboty

- Panel Roboti má nově `require_admin: false`. Bez přepsání ho nevidí žádná role.
- „Povolení roboti“ omezí uživatele na vybrané sloty. Seznamy (roboti, předvolby, historie,
  plány, vazby entit) pak obsahují jen je. Příkaz na jiný slot vrací `unauthorized`, stejně
  jako obrázek mapy.
- Společná pauza plánů a `schedules/settings` platí pro všechny roboty. Uživatel s omezením
  na vybrané roboty je nesmí, ani s úrovní `full`.
- Při `read` panel ukáže „Jen pro čtení“ a ovládání je skryté nebo zakázané.

### Postranní panel Home Assistantu

Volba „Zamknout postranní panel HA na povolené panely“ je jen pohodlí, ne zabezpečení.
Panel HomeBrainu při načtení uloží uživateli přes `frontend/set_user_data` (klíč `sidebar`)
skryté panely = vše mimo povolené panely HomeBrainu a jejich pořadí. Výchozí panel nastaví
na první povolený (klíč `core`, pole `default_panel`), protože výchozí panel HA skrýt neumí.
Zapisuje jen při rozdílu a jen pro vlastního uživatele relace.

- `sidebar` funguje od HA 2025.6, `default_panel` na uživatele od HA 2025.12. Starší verze pole ignorují.
- Profil a oznámení skrýt nejdou. Uživatel si postranní panel může v HA zase upravit.
- Vypnutí volby původní postranní panel nevrátí. Uživatel ho obnoví v úpravě postranního panelu HA.
- Uživatel s rolí `Vlastní` nebo se zamčeným postranním panelem má v HomeBrainu vlastní
  navigaci jen s povolenými moduly.

## Matice role × panel

`R` = čtení, `W` = povolené zápisy, `–` = panel ukáže klidný stav **„Nemáte přístup“**
a WS příkazy vrací `unauthorized`.

| panel | admin (owner) | adult | child | kiosk | bez role (guest) |
| --- | --- | --- | --- | --- | --- |
| Dnes | R/W | R | R | R (kiosk layout) | – |
| Počasí | R | R | R | R | – |
| Odpady | R + datový horizont | R (bez horizontu) | R | R | – |
| Rodina | R/W + nastavení | R/W (schvalování, nákup) | R, vlastní povinnosti, nákup | R, nákup | – |
| Nákupy | R/W | akce z letáků + přidání na seznam | – | – | – |
| Účtenky | R/W | účtenky a záruky | – | – | – |
| Energie | R/W (faktury: nahrání, úprava, mazání) | R (vč. srovnání a faktur ke čtení) | – | R (souhrn) | – |
| Recepty | R/W | R + vaření | R + vaření (bez fritézy) | R + vaření | – |
| Síť | R/W | souhrn + QR hostů | QR hostů | souhrn + QR hostů | – |
| Roboti | R/W | – (jen s přepsáním) | – | – | – |
| Nastavení, Vinotéka, Zdraví, Přístup | R/W | – (panel jen pro adminy) | – | – | – |

Role `Vlastní` má ve všech řádcích `–`, dokud jí správce panely nepovolí.

Panely Dnes, Počasí, Odpady, Rodina, Nákupy, Účtenky, Energie, Topení, Roboti, Recepty, Síť, Kuchyň a
Hlídání domu mají v `panels.json` `require_admin: false`; ostatní zůstávají `require_admin: true`.
Skrytí panelu je jen UX — autorizaci dělá server u každého WS příkazu i HTTP pohledu podle
efektivního přístupu (`roles.user_access`, allowlist; registrace přes `roles.access_gated`).

## Co zůstává jen pro admina

- `homebrain/bindings/set`, `homebrain/roles/get|set`, `homebrain/family/settings/*`
  a všechna nastavení modulů (options flow, panel Nastavení).
- Vinotéka, Zdraví, Přístup, Infrastruktura, Agenti, Zprávy: celé.

Správu modulu (faktury a tarif v Energii, import historie Topení, datový horizont Odpadů,
společné nastavení plánů Robotů) má správce a uživatel s úrovní `full` na daném modulu.

## Testy

- `tests/python/test_nonadmin_panels.py` — příznaky `panels.json` a explicitní matice
  admin/adult/child/kiosk/unmapped × každý WS příkaz otevřených panelů.
- `tests/python/test_kiosk_panel.py` — každý `homebrain/*` příkaz musí být v matici i v klasifikaci.
- `tests/python/test_module_access.py` — rovnost s allowlistem před #249, role × modul × úroveň ×
  příkaz, `manage` jen při `full`, HTTP upload faktur, sloty robotů, `roles/set`, options flow.
- `tests/python/test_config_flow.py` — krok „Uživatelé a role“.
- `apps/panel/src/App.test.tsx`, `tests/e2e/nonadmin.spec.ts` — „Nemáte přístup“ a viditelnost
  (dev mock `?session=adult|child|kiosk|guest|custom|custom-read`), navigace povolených modulů.
- `apps/panel/src/shell/sidebarLock.test.ts`, `modules/robots/src/views/RobotsView.test.tsx` —
  zámek postranního panelu (zápis jen při rozdílu), Roboti jen pro čtení a omezení na robota.

## Známá omezení

- Role a úrovně chrání jen data a akce za `homebrain/*`. Ne-admin uživatel HA dál čte stavy
  entit a volá služby přímo přes API Home Assistantu (ADR-0002 T1). Platí to i pro roboty mimo
  povolené sloty a pro „Jen pro čtení“: panel ovládání skryje, Home Assistant ho nezakáže.
- `homebrain/bindings/get` vrací vazby všech modulů každé namapované roli (u robotů jen
  povolené sloty).
- Jemná pravidla uvnitř modulů se řídí rolí, ne úrovní: detaily Rodiny, zkrácená data Topení
  pro kiosk (dokud kiosk nedostane Topení přepsáním), fritéza.
- Role `Vlastní` s povoleným panelem Dnes na něm nevidí signály ostatních modulů.
- Zámek postranního panelu je UX, viz výše.
