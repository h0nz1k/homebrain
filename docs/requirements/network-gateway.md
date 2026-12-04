# Internetová brána (SNMP/ping senzory) – požadavky

## Kontext

Domácí síť obsahuje router/bránu, kterou UniFi nespravuje. Home Assistant má pro tento
router vlastní YAML senzory (platformy `snmp`, `derivative`, `ping`) s jedinečnými ID,
ale bez přiřazeného zařízení. Protože senzory nemají stabilní identitu integrace, vazba se
provádí výběrem entit v options flow, nikoliv automatickým zjišťováním.

## Funkce

### 1. Krok options flow `network_gateway` (scope A–E)

- Menu v options flow: cs „Síť – internetová brána", en „Network – internet gateway".
- Nový krok `async_step_network_gateway` v `HomeBrainOptionsFlow`.
- Všechna pole jsou volitelná; prázdný formulář funkci vypne.
- Uloženo pod `entry.options['network']['gateway']` – ostatní klíče sítě (UniFi, host, důležitá
  zařízení, `gateway_label`) nejsou dotčeny.

#### Pole kroku

| Klíč                   | Typ                        | Scope | Popis                                               |
|------------------------|----------------------------|-------|-----------------------------------------------------|
| `name`                 | text                       | base  | Název brány (výchozí `Brána`)                       |
| `reachable`            | binary_sensor              | base  | Dostupnost (ping / konektivita)                     |
| `latency`              | sensor                     | base  | Latence (ms)                                        |
| `packet_loss`          | sensor                     | base  | Ztráta paketů (%)                                   |
| `wan_down`             | sensor                     | base  | Rychlost stahování WAN (libovolná jednotka)         |
| `wan_up`               | sensor                     | base  | Rychlost odesílání WAN (libovolná jednotka)         |
| `uptime`               | sensor                     | base  | Uptime (d/h/min/s nebo device_class timestamp/dur.) |
| `memory_free`          | sensor                     | base  | Volná paměť (MB/MiB/GB/GiB)                        |
| `load`                 | sensor                     | base  | Zatížení CPU/systému (prosté číslo)                 |
| `latency_warn_ms`      | číslo (výchozí 50 ms)      | base  | Práh varování pro latenci                           |
| `packet_loss_warn_pct` | číslo (výchozí 5 %)        | base  | Práh varování pro ztrátu paketů                     |
| `internet_reachable`   | binary_sensor              | A     | Dostupnost internetu (odlišná od dosahu brány)      |
| `internet_latency`     | sensor                     | A     | Latence internetu (ms)                              |
| `public_ip`            | sensor                     | A     | Veřejná IP adresa                                   |
| `internet_latency_warn_ms` | číslo (výchozí 100 ms) | A   | Práh varování pro latenci internetu                 |
| `plan_down_mbps`       | číslo                      | C     | Rychlost stahování dle tarifu (Mbit/s)              |
| `plan_up_mbps`         | číslo                      | C     | Rychlost odesílání dle tarifu (Mbit/s)              |
| `wan_in_total`         | sensor (total_increasing)  | D     | Čítač celkového příjmu WAN (bit nebo byte)          |
| `wan_out_total`        | sensor (total_increasing)  | D     | Čítač celkového odesílání WAN (bit nebo byte)       |
| `speedtest_down`       | sensor                     | E     | Speedtest stahování (senzor rychlosti)              |
| `speedtest_up`         | sensor                     | E     | Speedtest odesílání (senzor rychlosti)              |
| `speedtest_ping`       | sensor                     | E     | Speedtest ping (ms senzor)                          |
| `wan_down` / `wan_up`  | sensor                     | F     | Také zdroj pro scope F (história WAN rychlostí)    |

### 2. Modul `network/gateway.py` – payload (scope base + A + C + E)

Funkce `build_gateway(hass, opts, now=None) -> dict`:

```json
{
  "configured": true,
  "name": "Brána",
  "status": "ok|warn|crit|unknown",
  "online": true,
  "reachable": true,
  "latency_ms": 12.5,
  "packet_loss_pct": 0.3,
  "wan_down_bps": 95000000,
  "wan_up_bps": 20000000,
  "wan_down_pct": 95.0,
  "wan_up_pct": 40.0,
  "uptime_s": 864000,
  "memory_free_bytes": 268435456,
  "load": 0.42,
  "problems": [{"level": "warn", "text": "Odezva routeru 60 ms, limit 50 ms"}],
  "internet": {
    "reachable": true,
    "latency_ms": 20.0,
    "public_ip": "203.0.113.1"
  },
  "speedtest": {
    "down_bps": 94000000,
    "up_bps": 19000000,
    "ping_ms": 12.0,
    "at": "2026-11-15T10:30:00+01:00"
  }
}
```

Pole `online` je alias pro `reachable` (kompatibilita s `topology.py`).
`wan_down_pct` / `wan_up_pct` se zobrazí pouze pokud jsou nastaveny `plan_down_mbps` / `plan_up_mbps`.
Klíč `speedtest` se vyskytuje pouze tehdy, je-li nakonfigurován alespoň jeden speedtest senzor.

Volitelná pole pro grafy v `snap.gateway`:

- `latency_warn_ms` a `internet.latency_warn_ms` přebírají prahy pravidel pro příslušné senzory.
- `plan_down_mbps` a `plan_up_mbps` uvádějí nastavené rychlosti tarifu i při nulovém provozu.
- `wan_down_history_bps_factor` a `wan_up_history_bps_factor` převádějí průměry recorderu z jednotek senzorů na bit/s. Chybějící koeficient má hodnotu 1.
- `router_latency_high_since` (ISO 8601, volitelné) – začátek aktuálního souvislého běhu 5minutových průměrů odezvy routeru na limitu nebo nad ním (`>=`, stejně jako pravidlo). Počítá ho `homebrain/network/get` z 24h historie jen při aktivním varování (cache 5 min); běh končí prvním vzorkem pod limitem nebo mezerou delší než dva vzorky. Když je nejnovější vzorek pod limitem nebo starší než 15 min, pole chybí.

#### Normalizace jednotek

| Kategorie  | Jednotky                                   | Cíl    |
|------------|--------------------------------------------|--------|
| Rychlost   | bit/s, kbit/s, Mbit/s, B/s, kB/s, MB/s    | bit/s  |
| Uptime     | d, h, min, s; device_class timestamp/dur.  | s      |
| Paměť      | MB, MiB, GB, GiB                           | bytes  |

### 3. Pravidla (`network/rules.py`)

| Podmínka                                     | Závažnost | Text                                     |
|----------------------------------------------|-----------|------------------------------------------|
| `reachable = off`                            | crit      | Brána nedostupná                         |
| `internet_reachable = off` (brána dostupná) | crit      | Internet nefunguje, router odpovídá      |
| `packet_loss >= 4 × threshold`               | crit      | Ztráta paketů N %                        |
| `packet_loss >= threshold`                   | warn      | Ztráta paketů N %                        |
| `latency >= threshold`                       | warn      | Odezva routeru N ms, limit L ms |
| `internet_latency >= threshold`              | warn      | Internet odpovídá pomalu (N ms, limit L ms) |
| Všechny vázané entity nedostupné             | warn      | Údaje z brány nejsou k dispozici         |
| `uptime < 1 h`                               | info      | Brána se nedávno restartovala            |

Pokud je znám začátek probíhajícího výpadku, v „Co řešit“ se zobrazí „Výpadek internetu od HH:MM“.
Rada „Co s tím“ u výpadku internetu se řídí délkou probíhajícího výpadku: do 15 min kontrola ONT, od 15 min rovnou poruchová linka poskytovatele.

Pomalá odezva routeru: kontext problému je „Od HH:MM (asi N h). Internet tím není ovlivněn (X ms).“ Čas je místní, délka zaokrouhlená („asi 8 min“, „asi 40 min“, „asi 3 h“). Část o začátku chybí, když `router_latency_high_since` není znám; část o internetu jen když internet odpovídá v limitu. Bez obou zůstává „Brána: název“. Rada „Co s tím“ míří jen na to, co karta ukazuje: „Restartujte router. Pokud odezva zůstane vysoká, podívejte se v kartě Internetová brána na jeho zátěž a volnou paměť.“ Řádek routeru končí „· od HH:MM“.

Minulé výpadky nejsou schované za „v pořádku“: když internet teď funguje a za 24 h vypadl, podtitul hero zní „Internet teď funguje, za 24 h 2× vypadl (nejdelší 15 min).“ a souhrn „Co řešit“ internet nevyjmenuje mezi oblastmi v pořádku, ale připojí „Internet teď funguje (2 výpadky za 24 h).“ Bez výpadků za 24 h zůstává původní znění.

Limity: `latency_warn_ms` (výchozí 50 ms), `packet_loss_warn_pct` (výchozí 5 %),
`internet_latency_warn_ms` (výchozí 100 ms).

Problémy se rolují do celkového verdiktu a souhrnu sítě (stejná struktura jako ostatní pravidla modulu).

### 4. WebSocket API – příkazy a cache

#### `homebrain/network/get` (admin, scope B + D)

Plný snapshot pro admin pohled. Synchronní snapshot (`_snapshot`) je rozšířen o:

**Scope B – výpadky (outage statistics):**
- Zdroj: historie `internet_reachable` nebo `reachable` v HA recorderu.
- Cache: 5 minut v `hass.data[DOMAIN]["network_gateway_outages"]`.
- Přidáno do: `snap["gateway"]["outages"]`.
- Payload:

```json
{
  "count_7d": 2,
  "count_24h": 0,
  "longest_s_7d": 1800.0,
  "longest_s_24h": 0.0,
  "last_start": 1700000000.0,
  "last_end": 1700001800.0,
  "ongoing": false,
  "availability_7d_pct": 99.7
}
```

`longest_s_24h` je celá délka nejdelšího výpadku započteného v `count_24h` (aditivní pole; starší backend ho neposílá, pak hero „nejdelší …“ vynechá).

**Scope D – měsíční objem dat WAN:**
- Zdroj: dlouhodobé statistiky recorderu (hodinový period, klíč `sum`) od začátku
  aktuálního měsíce v lokálním čase (`dt_util.as_local`).
- Metoda: součet pozitivních delt po sobě jdoucích `sum` hodnot, přežívá reset čítače po restartu routeru.
- Jednotky: pokud má entita `unit_of_measurement` v sadě `{"bit", "kbit", "Mbit", "Gbit", "Tbit"}`,
  hodnota se vydělí 8 (převod na bajty). Jinak se bere 1:1.
- Cache: 5 minut v `hass.data[DOMAIN]["network_gateway_month"]`.
- Přidáno do: `snap["gateway"]["month_in_bytes"]` a/nebo `snap["gateway"]["month_out_bytes"]`.
- Pokud nejsou k dispozici žádná data (prázdné řádky nebo recorder nedostupný), klíče se nevloží.
- Klíče **nikdy** nejsou součástí `summary`.

```json
{
  "month_in_bytes": 12500000000,
  "month_out_bytes": 3200000000
}
```

#### `homebrain/network/summary` (adults + kiosk)

Rollup stavu/titulku z gateway problémů, bez číselných dat, bez `month_*` klíčů.

#### `homebrain/network/gateway_history` (admin, scope F)

5minutové průměry WAN rychlostí a latence za posledních N hodin.

- Schema: `{type, hours?: int(1–72, výchozí 24)}`
- Zdroj: `statistics_during_period` s `5minute` period a `mean`.
- Mapování entity ID: `wan_down`, `wan_up`, `latency`, `internet_latency` z `gateway` options.
- Cache: není (volá se jen z admin panelu, TTL garantuje HA recorder vlastní agregací).

```json
{
  "series": {
    "wan_down":  [[1700000000.0, 48000000.0], [1700000300.0, 50000000.0]],
    "wan_up":    [[1700000000.0, 9000000.0]],
    "latency":   [],
    "internet_latency": []
  },
  "hours": 24
}
```

Nekonfigurované nebo datově prázdné entity vrátí prázdný list `[]`.

#### Grafy brány za 24 hodin

- Vodorovná osa odpovídá skutečnému času vzorku, s popisky „před 24 h“, „před 12 h“ a „teď“. Svislá osa začíná na nule a končí zaokrouhlenou hodnotou s jednotkou.
- Graf ukazuje pětiminutové průměry bod po bodu. Mezera delší než deset minut rozdělí čáru na samostatné úseky, tečka označuje poslední dostupný vzorek a špička zohledňuje také aktuální hodnotu.
- Čárkovaná čára ukazuje limit odezvy nebo sjednanou rychlost tarifu u WAN. Horní mez grafu vychází ze špičky s rezervou 25 %. Popisek reference („limit …“, „tarif …“) stojí v řádku nadpisu grafu vpravo od názvu, tlumeně (na 360 px se může zalomit pod název), nikdy přes plochu grafu ani čáru. Pokud reference leží nad stupnicí, nekreslí se a popisek zní „… (mimo graf)“. Popisek „0“ stojí na základní ose vlevo mimo plochu grafu (v okraji), stejně u všech čtyř grafů. Úseky nad referencí mají barvu upozornění.
- Drobné texty grafů (hodnoty osy, časové popisky, poznámky, legenda) mají alespoň 11 px a kontrast alespoň 4,5 : 1 v obou motivech.

#### Karta brány – vysvětlivky

- Když má router pomalou odezvu a internet přitom funguje v limitu, pod řádkem routeru je tlumená věta „Provoz do internetu přes router běží normálně (X ms) – pomalu odpovídá jen samotný router.“ (X = aktuální odezva internetu).
- Doba běhu, volná paměť, průměrná zátěž a veřejná IP mají podnadpis „Router“.
- Řádek routeru má popisek jen „Router“; název z options (např. „Router-TEST“) je pod ním tlumeně, výchozí „Brána“/„Router“ se neopakuje. Řádek živého provozu WAN se jmenuje „Provoz teď“.
- Průměrná zátěž má slovní hodnocení jen pro zobrazení: pod 0,7 „nízká“, pod 1,5 „střední“, jinak „vysoká“ (např. „0,42 · nízká“).
- „Přeneseno tento měsíc“ má stejnou stavbu i velikost písma jako řádek testu rychlosti (tučný popisek, hodnoty „↓ 185,0 GB · ↑ 42,0 GB“ normálním řezem).
- Box výpadků: popisek „Dostupnost za 7 dní“ na jednom řádku; „Bez výpadků“ jen bez výpadků za 24 h i 7 dní.
- Na telefonu (≤ 600 px) jsou čtyři grafy v nativním `<details>` „Grafy za 24 h“: otevřené při problému brány (upozornění, výpadek, výpadky za 24 h), zavřené, když je vše v pořádku. Na širších displejích jsou grafy vždy vidět.
- Pásy výpadků vycházejí z posledního intervalu v přehledu výpadků. Starší ohlášené výpadky se odhadují z nulových nebo chybějících vzorků odezvy internetu. Probíhající výpadek sahá k „teď“. Pásy mají popisek času začátku a jednu společnou legendu na řádku časové osy. Zobrazují se u všech čtyř grafů: odezvy routeru, odezvy internetu a obou směrů WAN. Graf odezvy routeru vzorky uvnitř pásu ponechává (router během výpadku internetu dál odpovídá), ostatní grafy je vynechávají.

### 5. Topologie

Při nezastavení `gateway_label` se jako popisek použije `gateway.name` (z options).
Pokud není nakonfigurována ani brána ani `gateway_label`, zobrazí se výchozí „Router".
Uzel gateway v topologickém grafu čerpá stav z `reachable` (scope base).

### 6. Překlady (`strings.json` / `cs.json` / `en.json`)

Všechna pole kroku `network_gateway` jsou synchronizována v `strings.json`,
`translations/cs.json` a `translations/en.json`. Synchronicitu hlídají unit testy
(`test_network_gateway_step_in_*.json`).

## Plánované dev-mock hodnoty (frontend, budoucí)

Frontend implementuje mock URL parametr `/homebrain-network?gateway=<stav>`:

| Hodnota  | Popis                                      |
|----------|---------------------------------------------|
| `ok`     | Brána dostupná, žádné problémy              |
| `warn`   | Latence nebo ztráta paketů nad prahem       |
| `down`   | Brána nedostupná (`reachable = off`)        |
| `off`    | Funkce brány není nakonfigurována           |

## Otevřené body

- Frontend: zobrazení detailů brány (rychlosti, uptime, paměť, zátěž, `month_*`) – není součástí tohoto PR.
- Topologický uzel brány aktuálně nezobrazuje speedtest ani data o provozu – rozšíření v příštím kroku.
