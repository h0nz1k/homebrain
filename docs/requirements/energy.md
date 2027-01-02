# Energie – požadavky

Stav: sklizeno 2026-10-31 (issue #13). Zdroje: `donor/energy@fc4419a`, `donor/energy#5@4ba7ad2`, `HA revize 2026-10-31`, `ADR-0001 §5.3`.

## Rozsah

Přehled s omezenou konfigurací (ENE-017) hybridní FVE (GoodWe), třífázové spotřeby (Shelly 3EM), baterie, volitelně EV, predikce `forecast.solar` a spotové ceny elektřiny a plynu (HACS CZ spot integrace). Dlouhá historie jen odkaz na InfluxDB/Grafana, ne embed v MVP (`ADR-0001 §4.1`).

## Datové vstupy (logické klíče)

| klíč | doména/typ | jednotka | povinný (MVP) | poznámka |
| --- | --- | --- | --- | --- |
| `energy_pv_power` | sensor | kW | ano | GoodWe PV |
| `energy_pv1_power`, `energy_pv2_power` | sensor | kW | ne | výkon stringů PV1/PV2 (detail uzlu Slunce) |
| `energy_grid_power` | sensor | kW | ano | import+/export− konvence v adaptéru |
| `energy_battery_soc` | sensor | % | ano | |
| `energy_battery_power` | sensor | kW | ne | nabíjení/vybíjení |
| `energy_inverter_status` | sensor | enum/text | ne | pracovní režim (GoodWe `work_mode`) → Normální / Offgrid / Porucha / Standby |
| `energy_inverter_power` | sensor | kW | ne | AC výstup střídače (+ do rozvaděče, − nabíjení baterie ze sítě); bez něj se dopočte z toků |
| `energy_inverter_l1_power` … `energy_inverter_l3_power` | sensor | kW | ne | AC výstup střídače po fázích (detail střídače) |
| `energy_inverter_error` | sensor | text / kód | ne | chyba střídače (text GoodWe `errors` nebo číselný kód); v UI česky, prázdné/0 = bez chyby |
| `energy_pv1_voltage`, `energy_pv2_voltage` | sensor | V | ne | napětí stringů (detail střídače) |
| `energy_battery_voltage`, `energy_battery_current` | sensor | V / A | ne | DC strana baterie (detail střídače) |
| `energy_inverter_temp_radiator` | sensor | °C | ne | teplota chladiče (Radiator) – chip na uzlu střídače; nikdy `Inverter Temperature (Module)` (stále 0) |
| `energy_inverter_temp_air` | sensor | °C | ne | vnitřní vzduch střídače (detail) |
| `energy_battery_temp` | sensor | °C | ne | teplota baterie (BMS) |
| `energy_battery_cell_temp_max` | sensor | °C | ne | chip na uzlu baterie |
| `energy_battery_cell_temp_min` | sensor | °C | ne | rozptyl teplot článků |
| `energy_battery_cell_voltage_max` | sensor | V | ne | rozptyl napětí článků (vyvážení, mV) |
| `energy_battery_cell_voltage_min` | sensor | V | ne |  |
| `energy_battery_soh` | sensor | % | ne |  |
| `energy_grid_import_energy_history`, `energy_grid_export_energy_history`, `energy_house_energy_history`, `energy_pv_energy_history` | sensor | kWh (`total` / `total_increasing`) | ne | Historie: kumulativní čítač téže veličiny s dlouhou historií statistik (např. celkový import elektroměru střídače). Použije se jen pro dobu před první hodinou hlavní vazby `*_energy_today` |
| `energy_tariff_price_vt` | input_number | Kč/kWh | ne | Cena odběru VT s DPH (vše za kWh) |
| `energy_tariff_price_nt` | input_number | Kč/kWh | ne | Cena odběru NT s DPH |
| `energy_tariff_fixed_monthly` | input_number | Kč/měs. | ne | Stálé měsíční platby s DPH (jistič, stálá platba, OTE) – rozpočítají se poměrně |
| `energy_tariff_hdo` | binary_sensor | on = NT | ne | Stav HDO; atributy s rozvrhem NT a next_change |
| `energy_tariff_next_change` | sensor | timestamp | ne | Čas další změny tarifu, když ho HDO senzor nemá v atributech |
| `energy_meter_correction` | input_number | × | ne | Korekce měření střídače na fakturační elektroměr (výchozí 1) |
| `energy_spot_distribution_vt` | input_number | Kč/kWh | ne | Srovnání se spotem: distribuce VT + systémové služby + daň s DPH |
| `energy_spot_distribution_nt` | input_number | Kč/kWh | ne | Totéž pro NT |
| `energy_spot_markup` | input_number | Kč/kWh | ne | Přirážka obchodníka ke spotu bez DPH (výchozí 0) |
| `energy_spot_fixed_monthly` | input_number | Kč/měs. | ne | Stálé platby spotového produktu s DPH (výchozí = stálé platby tarifu) |
| `energy_phase_l1_power` | sensor | kW | ano | Shelly L1 |
| `energy_phase_l2_power` | sensor | kW | ano | L2 |
| `energy_phase_l3_power` | sensor | kW | ano | L3 |
| `energy_grid_l1_power` … `energy_grid_l3_power` | sensor | kW | ne | výkon sítě po fázích na elektroměru (odběr +, dodávka −; GoodWe meter s opačnou konvencí se otočí podle salda) |
| `energy_grid_l1_current` … `energy_grid_l3_current` | sensor | A | ne | proud sítě po fázích (velikost; směr z výkonu). Bez nich odhad I ≈ P / 230 V (u nízkého účiníku podhodnocuje) |
| `energy_main_breaker` | input_number / sensor | A | ne | hlavní jistič na fázi (např. 3×25 A → 25); výchozí 25 A |
| `energy_pv_forecast_today` | sensor | kWh | ne | forecast.solar dnes |
| `energy_pv_forecast_tomorrow` | sensor | kWh | ne | zítřek |
| `energy_spot_price_electricity` | sensor | CZK/kWh | ano | aktuální spot |
| `energy_spot_prices_electricity_today` | sensor/attr | series | ano | hodinové/15min dne |
| `energy_spot_prices_electricity_tomorrow` | sensor/attr | series | ne | když publikováno |
| `energy_spot_price_gas` | sensor | CZK/MWh nebo kWh | ne | paralelní integrace |
| `energy_house_power` | sensor | kW | ne | odvozené nebo binding |
| `energy_ev_charge_power` | sensor | kW | ne | Enyaq — pokud entita existuje |
| `energy_ev_soc` | sensor | % | ne | |

**Odběr a dodávka současně (diagram toků):** Na třífázové přípojce může jedna fáze odebírat, zatímco jiné dodávají (hybridní střídač s nesymetrickou spotřebou). Diagram proto kreslí obě čáry sítě zároveň (síť → dům/baterie a FV/baterie → síť), každou s vlastní hodnotou, pokud jsou známé nezávisle: (1) `energy_grid_l1..l3_power` – odběr = součet kladných fází, dodávka = součet záporných; použije se jen když součet fází sedí se saldem (`energy_grid_power`, ± max(0,2 kW; 10 %)), (2) samostatné `energy_grid_import_power` + `energy_grid_export_power`, (3) jinak jen saldo `energy_grid_power` → jedna čára. Pozor: pokud jsou import/export jen šablony odvozené ze salda, nikdy nejsou nenulové zároveň. Bilance toků: FV + vybíjení + odběr = dům + nabíjení + dodávka (tolerance max(150 W; 5 %)). Detail uzlu Síť ukazuje odběr, dodávku, režim zdroje dat a fáze L1–L3; souhrn „Dnes“ vždy ukazuje odběr i dodávku (kWh za den mohou být obě nenulové).

**Podíl vlastních zdrojů (odznak „X % z vlastních zdrojů právě teď“):** je to okamžitá hodnota (v noci s baterií na rezervě legitimně 0 %), počítá se z celé spotřeby, ne jen z domu: 1 − odběr ze sítě / (dům + nabíjení baterie). Odběr ze sítě zahrnuje síť → dům i síť → baterie, dodávka do sítě není spotřeba. Hodnoty jsou z téhož rozdělení toků jako čáry (po zaokrouhlení zobrazených čísel). Dokud se ze sítě cokoli odebírá, odznak nikdy neukáže 100 %. Příklad: slunce 4,7 kW, dům 1,6 kW, baterie se nabíjí 9,4 kW (slunce 3,1 + síť 6,3) → 1 − 6,3 / 11,0 = 43 % a nadpis „Slunce pokrývá dům, baterie se nabíjí i ze sítě“.

**Topologie diagramu (střídač jako uzel):** Hybridní střídač je středový uzel. FV stringy (DC) → střídač; baterie ↔ střídač (DC); střídač ↔ AC rozvaděč (AC výstup, záporný při nabíjení baterie ze sítě); síť ↔ rozvaděč (elektroměr na přípojce); rozvaděč → dům. Každá dvojice zdroj → cíl (`allocateFlows`) má vlastní pruh a vede přes střídač, kde to fyzicky platí (FV → dům/baterie/síť, baterie → dům/síť, síť → baterie přes AC stranu střídače); jen síť → dům střídač obchází po AC sběrnici. Pruhy se na společných úsecích řadí bez křížení (`LANE_ORDER`), hodnota toku sedí na posledním úseku k cíli. Uzel střídače ukazuje AC výkon a stav; detail: stringy FV (výkon/napětí), baterie (SoC/napětí/proud/teplota), AC po fázích, režim, výroba dnes a chyba česky.

Klíče `pv_power`, `phase_l1_power` atd. z donor kontraktu mapují na prefix `energy_*` v HomeBrain bindings.

### Konfigurace střídače (ENE-017)

| klíč | doména | jednotka | poznámka |
| --- | --- | --- | --- |
| `energy_battery_dod_ongrid`, `energy_battery_dod_backup` | number | % | Maximum vybití; UI zobrazuje rezervu = 100 − DoD |
| `energy_battery_keep_dod` | switch | on/off | udržování DOD |
| `energy_fast_charge` | switch | on/off | rychlé nabíjení; bezpečnostní automatizace vypíná ve VT |
| `energy_fast_charge_power`, `energy_fast_charge_soc` | number | % | výkon a cílové nabití |
| `energy_eco_power`, `energy_eco_soc` | number | % | ekonomický režim |
| `energy_export_limit_enabled` | switch | on/off | řízení dodávky |
| `energy_export_limit` | number | W | skutečný limit střídače, pouze čtení |
| `energy_inverter_mode`, `energy_ems_mode` | select | text | provozní a EMS režim, pouze čtení |

## Spotřebiče (#56, #294)

Spotřebiče mají volitelné sloty. Fáze L1–L3 zůstávají fázemi spotřeby domu ze střídače.

| Slot | Spotřebič | Měření | Hranice příkonu |
| --- | --- | --- | --- |
| `heat_pump` | Tepelné čerpadlo | Třífázový elektroměr | 100 W |
| `dishwasher` | Myčka | Chytrá zásuvka | 5 W |
| `washer` | Pračka | Chytrá zásuvka | 10 W, předběžně |
| `dryer` | Sušička | Chytrá zásuvka | 10 W, předběžně |
| `coffee_maker` | Kávovar | Chytrá zásuvka | 15 W |
| `dehumidifier` | Odvlhčovač | Chytrá zásuvka | 30 W |

| Klíč | Doména | Jednotka nebo stav | Použití |
| --- | --- | --- | --- |
| `energy_appliance_<slot>_power` | sensor | W/kW | Okamžitý příkon |
| `energy_appliance_<slot>_energy` | sensor | kWh, `total_increasing` | Celoživotní počítadlo energie |
| `energy_appliance_<slot>_switch` | switch | on/off | Volitelný stav spínače pouze ke čtení |

- Karta **Spotřebiče** ukazuje stav, příkon, spotřebu od místní půlnoci a podíl na spotřebě domu. Slot bez vazby příkonu i energie se skryje. Denní spotřeba pochází ze statistiky `change` z recorderu a přežije reset počítadla. Při chybě nebo bez dat se zobrazí pomlčka. Podíl se počítá z `energy_house_energy_today`, pokud je známé a kladné.
- Detail spotřebiče z diagramu ukazuje velkou kresbu (až 248 px) se stavem slovy. Kresba se hýbe jen při stavu `running`/`heating` a respektuje `prefers-reduced-motion`. Na nízkém displeji na šířku stojí vedle hodnot, detail se nemusí posouvat.
- Myčka dál vyhodnocuje posledních šest hodin příkonu z `history/history_during_period`. Běh musí trvat alespoň 10 minut. Pauzy kratší než pět minut patří do programu. Po pěti minutách při příkonu nejvýše 5 W se na Dnes a v kiosku ukáže „Myčka dokončila“. Hláška platí dvě hodiny od konce, případně do dalšího běhu nebo ztráty dat.
- V toku energie se pračka a sušička objeví od 10 W. Schovají se po pěti minutách pod 5 W. Krátká pauza čip neschová.

### Pračka a sušička

- Integrace sleduje příkon a průběh ukládá kvůli restartu Home Assistantu. Program musí trvat alespoň 10 minut. Poslední okamžik s příkonem nad hranicí je čas konce. Konec se potvrdí až po celé době klidu na hranici nebo pod ní, výchozí je 8 minut pro pračku a 10 pro sušičku. Kratší pauzy patří do téhož programu.
- Krátké otočení bubnu po dokončení, například při ochraně proti pomačkání, dřívější konec nepřepíše. Dokud je konec zobrazený, další běh se potvrdí po deseti souvislých minutách nad hranicí příkonu.
- Vypnutá zásuvka nebo nedostupný příkon značí výpadek měření. Po výpadku kratším než doba klidu sledování pokračuje a doba klidu se počítá znovu. Při delším výpadku se rozpracovaný cyklus zahodí a další sledování začne až po návratu příkonu do klidu. Po restartu se nehlásí konec starší než 30 minut.
- Spotřeba programu vychází z rozdílu počítadla kWh. Při nedostupném nebo resetovaném počítadle spotřeba programu chybí.
- `homebrain/energy/appliances` poskytuje potvrzený stav spotřebičů s měřeným příkonem. Z tohoto stavu vychází karta „Dokončeno ve 14:05“, hlášky „Pračka doprala“ a „Sušička dosušila“ na Dnes i v kiosku a stejné dokončení v telefonu. Hlášky platí dvě hodiny od konce nebo do potvrzení dalšího běhu.
- V nastavení **Pračka a sušička** se pro každý spotřebič nastavuje hranice příkonu 1–100 W a doba klidu 2–30 minut. Výchozí hranice a doby jsou předběžné a vyžadují doladění podle změřených programů.
- Příjemce `appliance_notify_recipient` je volitelný. Prázdné pole ponechá oznámení v aplikaci. Je-li příjemce nastavený, potvrzený konec vyvolá jedno volání `homebrain.notify` s kanálem `push`, prioritou `normal` a značkou spotřebiče. Text obsahuje místní čas konce, dobu běhu a známou spotřebu v kWh. Tato služba nemění stav zásuvky.

## Požadavky

### ENE-001 – Okamžité KPI read-only

- **Popis:** Výroba, spotřeba domu, síť, baterie a EV v jednom pohledu bez ovládacích prvků.
- **Zdroj:** `donor/energy@fc4419a:docs/acceptance.md`; `docs/product-brief.md`
- **Priorita:** MVP
- **Akceptace:** Given načtený dashboard, When uživatel hledá tlačítko zápisu, Then žádné `callService` pro řízení nabíjení.

### ENE-002 – Tři fáze viditelné

- **Popis:** L1–L3 současně včetně trendu a rozdílu (phase spread).
- **Zdroj:** `donor/energy@fc4419a:docs/data-contract.md`; `docs/acceptance.md`
- **Priorita:** MVP
- **Akceptace:** When všechny tři fáze `ok`, Then UI zobrazí hodnoty a `phase_spread_kw` dle kontraktu.

### ENE-003 – Kvalita dat na každém klíči

- **Popis:** Metadata `quality ∈ {ok, stale, unavailable, invalid_unit, unverified_polarity}`. Stáří se měří z `last_updated`, které HA mění jen při změně hodnoty. Okamžité výkony (limit 2 h) proto sdílejí čerstvost elektrárny: `stale` jsou až tehdy, když se 2 h neozvala žádná navázaná výkonová entita (FV, síť, baterie, dům, fáze, střídač; spotřebiče se nepočítají). FVE stojící v noci na 0 W tedy není „Zastaralé“, dokud chodí výkon domu nebo sítě. Energie (kWh), SoC, ceny a předpovědi mají vlastní limity bez této výjimky; nedostupná entita zůstává nedostupná.
- **Zdroj:** `donor/energy@fc4419a:docs/data-contract.md`; `ADR-0001 §4.3`
- **Priorita:** MVP
- **Akceptace:** Fixture s `invalid_unit` zobrazí StatusBadge; nepřepočítá se na tichou nulu.

### ENE-004 – Polarita sítě a baterie

- **Popis:** Import/export a charge/discharge jsou nezáporné kanály dle kontraktu; adaptér dokumentuje znaménko.
- **Zdroj:** `donor/energy@fc4419a:docs/data-contract.md`
- **Priorita:** MVP
- **Akceptace:** Unit test polarity pro mock GoodWe/Shelly; `unverified_polarity` until verified.

### ENE-005 – Denní energie vs. okamžitý výkon

- **Popis:** `*_energy_today` nesmí být zaměněno za kW senzory ani za cumulative counter bez `state_class`.
- **Zdroj:** `donor/energy@fc4419a:docs/data-contract.md`
- **Priorita:** MVP
- **Akceptace:** Validace bindings kontroluje `device_class`/`state_class` where applicable.

### ENE-006 – Spot cena teď a graf dne

- **Popis:** Aktuální CZ spot elektřiny a graf cen dne (15min/hodin dle integrace).
- **Zdroj:** `ADR-0001 §5.3`; `HA revize 2026-10-31`
- **Priorita:** MVP
- **Akceptace:** Given dnešní price array, When modul Energie, Then graf bez horizontálního overflow na 360×800.

### ENE-007 – Nejlevnější hodiny

- **Popis:** Zvýraznění nejlevnějších intervalů dne pro rozhodování (read-only).
- **Zdroj:** `ADR-0001 §5.3`; `docs/product-brief.md`
- **Priorita:** MVP
- **Akceptace:** Algoritmus najde minima v dnešním series; výsledek shodný s unit test fixture.

### ENE-008 – PV forecast solar

- **Popis:** Predikce výroby dnes/zítra z forecast.solar bindings.
- **Zdroj:** `HA revize 2026-10-31`; `donor/energy@fc4419a:docs/data-contract.md`
- **Priorita:** MVP
- **Akceptace:** When `energy_pv_forecast_today` unavailable, Then sekce skryta nebo empty state, ne nula.

### ENE-009 – Odvozené metriky a dělení nulou

- **Popis:** `self_sufficiency_percent` / `self_consumption_percent` jen se zdokumentovaným vzorcem a ochranou dělení nulou.
- **Zdroj:** `donor/energy@fc4419a:docs/data-contract.md`
- **Priorita:** MVP
- **Akceptace:** When `house_power=0`, Then percent ukáže `unknown`, ne `Infinity`.

### ENE-010 – Design system barvy toků

- **Popis:** Sémantické barvy FVE, spotřeba, síť, baterie dle design-system; EV ikona se zásuvkou.
- **Zdroj:** `donor/energy@fc4419a:docs/design-system.md`; `#5@4ba7ad2` asset briefs (inspirace)
- **Priorita:** MVP
- **Akceptace:** Visual review potvrdí barvy a flow diagram na 3 viewportech.

### ENE-011 – Summary pro Dnes

- **Popis:** Kompaktní export výkonů a spot ceny pro modul Dnes.
- **Zdroj:** `ADR-0001 §5.1`
- **Priorita:** MVP
- **Akceptace:** `energy.summary()` projde contract testem.

### ENE-012 – Odkaz na Grafana/Influx

- **Popis:** Tlačítko/odkaz na dlouhou historii mimo panel, ne iframe embed.
- **Zdroj:** `ADR-0001 §4.1`; `HA revize 2026-10-31`
- **Priorita:** MVP
- **Akceptace:** UI obsahuje externí odkaz konfigurovatelný v options (URL generic v docs, ne v Gitu).

### ENE-013 – Řízení EV/baterie dle spotu

- **Popis:** Automatické spínání nabíjení podle ceny — zápisy do HA.
- **Zdroj:** `ADR-0001 §5.3`
- **Priorita:** later
- **Akceptace:** Samostatné issue s `writes-to-ha` a allowlistem; mimo MVP build.

### ENE-014 – Spot plynu v UI

- **Popis:** Paralelní zobrazení plynových spot cen z HACS integrace.
- **Zdroj:** `HA revize 2026-10-31`
- **Priorita:** later
- **Akceptace:** Given binding `energy_spot_price_gas`, When enabled in options, Then sekce plynu viditelná.

### ENE-015 – Náklady a tarifní entita

- **Popis:** Cena používá lokální tarif entitu; žádný hardcoded tarif v UI.
- **Zdroj:** `donor/energy@fc4419a:docs/data-contract.md`
- **Priorita:** later
- **Akceptace:** Kalkulace nákladů dne použije binding tarifu; chybí-li, sekce náklady hidden.

### ENE-016 – Architektura views

- **Popis:** Struktura overview / production / consumption dle architecture.md pro budoucí rozšíření.
- **Zdroj:** `donor/energy@fc4419a:docs/architecture.md`
- **Priorita:** later
- **Akceptace:** MVP implementuje minimálně `overview`; ostatní routes lazy-loaded stub.

## Portovat vs. zahodit

| položka | rozhodnutí | důvod |
| --- | --- | --- |
| data-contract klíče a quality | portovat | donor SHA fc4419a |
| PR #1–#3 implementace | zahodit | superseded ADR-0001 §11 |
| PR #5 assety/flow UI | inspirace | triage design |
| Open PR kód energie | zahodit | jen docs v donoru |

## Mimo rozsah

Embed Grafana; zápisy do GoodWe/Shelly bez schválení; použití inverter warning jako weather alert.

## Otevřené otázky

- MVP zahrnuje EV entity pokud jsou v HA nasazeny?
- Jednotka a granularita plynových cen v UI.

## Fáze (tři fáze, nesymetrie, saldování)

Kompaktní prvek „Fáze“ pod diagramem toků: pro L1–L3 obousměrný pruh od nulové čáry (vpravo odběr,
vlevo dodávka; bez dodávky se nula posune doleva), měřítko = hlavní jistič (`energy_main_breaker`,
výchozí 25 A), tečkovaná značka na 80 %. Zdroj: `energy_grid_l1…l3_power` (elektroměr), jinak
`energy_phase_l*` (spotřeba domu). Proud z `energy_grid_l*_current`, jinak odhad I ≈ P / 230 V.

- **Nesymetrie** = max − min proudů fází se znaménkem (A); v detailu i odchylka nejvzdálenější fáze
  od průměru vztažená k průměrné velikosti proudu (%, jen od průměru 2 A).
- **Stavy:** `ok` (vyrovnané); `notice` při rozdílu ≥ 6 A (≈ 1,4 kW) nebo fázi ≥ 60 % jističe;
  `warn` při rozdílu ≥ 16 A nebo fázi ≥ 80 % jističe. 16 A ≈ 3,7 kVA při 230 V odpovídá limitu
  nesymetrie pro FVE v PPDS, příloha 4 („nesymetrie u fázových vodičů nesmí za normálního provozního
  stavu překročit 3,7 kVA“; jednofázové připojení max. 3,7 kVA/fázi). Pro odběr je to orientační mez.
- **Saldování fází:** když některá fáze odebírá a jiná dodává (≥ 50 W), prvek vysvětlí, co počítá
  elektroměr se součtovým měřením: „L1 odebírá 0,8 kW, L2 + L3 dodávají 2,1 kW → elektroměr počítá
  dodávku 1,3 kW“.
- **Detail:** 24h průběh po fázích z 5min průměrů dlouhodobých statistik
  (`recorder/statistics_during_period`, `period: 5minute`), souhrn (průměrný/největší rozdíl, % času
  nad 6 A a 16 A), odhad fáze velkých spotřebičů z rozložení spotřeby domu (`guessAppliancePhase`).
- Čisté funkce: `modules/energy/src/phases.ts` (`analyzePhases`, `phaseSaldo`, `imbalanceStats`,
  `guessAppliancePhase`), testy `phases.test.ts`; e2e scénáře `?flow=balanced|asym|mixed`.

## Náklady (od rc.19)

- Karta **Náklady na elektřinu** (Dnes / Měsíc / Rok): odběr ze sítě po hodinách (statistiky recorderu) × cena VT/NT podle rozvrhu HDO + stálé měsíční platby rozpočítané poměrně podle uplynulého času v každém měsíci (DST: den má 23/25 h). Jde o odhad podle měření střídače; volitelná korekce `energy_meter_correction` (výchozí 1).
- **Vazby historie:** denní čítač (`*_energy_today`) může být mladší než počítané období (např. entita vytvořená 1. 11.). Hodinové řady se proto sešívají: hodiny před první hodinou s daty hlavní statistiky se doplní z vazby historie (`*_energy_history`), od první hodiny hlavní statistiky dál platí jen hlavní – žádná hodina se nepočítá dvakrát. Stejné pravidlo má frontend (`stitchHistory` v `costs.ts`) i backend (`stitch_rows` v `energy/compare.py`: srovnání období, faktury, nabídky). Čítače se vzájemně nepřepočítávají.
- **Neúplné období:** když data začínají víc než den po začátku období a historie není nastavená, karta místo „Letos zatím“ ukáže „od 1. 11. (starší data chybí)“ – u nákladů, úspory i srovnání se spotem – a v „Jak to počítáme“ odkáže na vazbu historie (`PeriodCost.complete`, `savingsComplete`).
- **Úspora FVE + baterie** = Σ (spotřeba domu − odběr) × cena VT/NT dané hodiny. Bez příjmu za přetoky.
- **Srovnání se spotem** je jen informativní: Σ odběr × ((spot + přirážka) × DPH + distribuce VT/NT) + stálé platby spotového produktu. Nikdy se nezobrazuje jako doporučení.
- Doporučení „kdy pustit spotřebiče“ a signál „Levný proud“ jsou odstraněné.

### ENE-017 – Konfigurační záložka

- **Popis:** Přehled | Nastavení zachovává původní přehled. Sekce zahrnují Fotovoltaiku
  (výkon, sklon, orientace, účinnost systému, AC limit, zítřejší předpověď), Baterie
  (kapacita, rezervy, hlídání rezervy, rychlé nabíjení a ekonomický režim), Síť
  (řízení a fyzický limit přetoku, modelový limit, jistič), Tarif a ceny (VT/NT,
  stálé platby, HDO a další změna, spotové přirážky/distribuce/platby), Střídač (režim, EMS, stav),
  Hlídání výroby a Pračka a sušička (hranice příkonu, doba klidu, příjemce oznámení).
- **Nápověda a úpravy:** Každý řádek je celý klepatelný (`ListCell`) a jednořádkový: popisek
  (+ odznak), hodnota s jednotkou a pevný koncový slot – šipka u upravitelných řádků, zámek
  u řádků jen pro čtení (u popisku krátký zdroj „ze střídače“ / „z Home Assistantu“ / „jen
  správce“, když se vejde; stejný tvar `CellTag` má i „odhad“). Zapnuto/vypnuto se ukazuje
  přepínačem (`Switch`), u hodnot jen pro čtení zamčeným (`readOnly`). Shrnutí (`summary`) a vysvětlení jsou jen v detailu. Klepnutí otevře detail
  (`Sheet` raised: telefon spodní panel s úchytem, tablet/desktop centrovaný dialog) se
  shrnutím, velkou současnou hodnotou, `RangeStepper` se značkou uložené hodnoty („teď 20 %“)
  a doporučeným pásmem (samostatná vrstva pod stopou) (rezerva 10–30 %,
  sklon 25–45 °, orientace ±45 °, jistič 16–32 A) a vysvětlením (`explanation`, 2–3 věty:
  význam, praktický důsledek, doporučení; neopakuje shrnutí). Řádky jen pro čtení otevřou
  stejný detail bez úprav s místem změny (`source`/`location`: SolarGo, Home Assistant,
  Správce) – to mají jen řádky, které zde aktuální uživatel měnit nemůže. Zápis do střídače
  (rezerva při běžném provozu) má v detailu krok potvrzení „Změnit rezervu baterie?“ se
  starou a novou hodnotou, dopadem v kWh a poznámkou o zápisu do střídače; ostatní hodnoty se
  uloží tlačítkem Uložit. Výkon se všude zobrazuje stejně: pod 1 kW ve W, jinak v kW.
  Výrazně odlišný limit přetoku střídače a předpovědi (≥ 10×) ukáže v kartě Síť varování
  s oběma hodnotami a poměrem; oba limity jsou hned pod ním. Platí limit střídače (čte se ze
  střídače, zde ho změnit nejde); správce může jedním tlačítkem (s potvrzením) nastavit limit
  střídače i pro předpověď (`export_limit_kw`). Fotovoltaika má nahoře kompaktní pruh
  „Zítra ~X kWh · špička Y v HH:MM“ s malým hodinovým průběhem (bez vyhlazení, bod ve
  špičce). Detail zavírá jediné tlačítko v patičce (Zrušit, u hodnot jen pro čtení Zavřít), Escape a klepnutí mimo panel.
  Chybějící vazba = „nepřipojeno“ a logický klíč. Výchozí sklon 35 ° a azimut 0 °
  mají neutrální odznak „odhad“ a detail vyzve k ověření. Azimut 0 = jih, −90 = východ,
  90 = západ; v seznamu je jen směr, úhel v detailu.
- **Role:** `settings/get` čte owner/admin a adult, ostatní role nemají detailní přístup.
  `settings/set` vyžaduje HA admina; ostatní vidí pouze čtení. Server vynucuje allowlist.
- **Zápisy:** `energy_pv` options: `pv_kwp` 0,01–100, `pv_tilt` 0–90,
  `pv_azimuth` −180–180, `inverter_ac_limit_kw`, `battery_capacity_kwh`, `export_limit_kw`
  0,01–1000. Systémové hodnoty mají krok 0,01, úhly 1 °. Jde pouze o model předpovědi.
  Rezerva při běžném provozu 10–50 %, krok 5 %, se zapisuje jako DoD = 100 − rezerva přes
  `number.set_value`, navíc respektuje min/max/step entity. Potvrzení ukazuje starou a novou
  hodnotu a dopad do noční energie podle kapacity baterie.
  Pouze pomocníci `input_number` pro VT/NT cenu, stálé platby, spot přirážku/distribuci/platby
  a hlavní jistič používají `input_number.set_value` v mezích min/max/step entity.
- **Pouze čtení:** backup DoD, udržování DOD, rychlé nabíjení, eco, fyzický export limit,
  režimy i pracovní stav. Nikdy `goodwe.set_parameter`, zápisy select ani switch.
- **Audit:** každý úspěšný zápis loguje uživatele, logický klíč, původní a novou hodnotu;
  služba nese HA kontext uživatele. Neplatné/nepřipojené entity nelze zapisovat.
- **Evidence:** issue #112; testy WS oprávnění, hranic, převodu a options, komponentové testy,
  Playwright na desktopu, tabletu a mobilu ve světlém a tmavém motivu.
