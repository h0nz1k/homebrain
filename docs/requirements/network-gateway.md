# Internetová brána (SNMP/ping senzory) – požadavky

## Kontext

Domácí síť obsahuje router/bránu, kterou UniFi nespravuje. Home Assistant má pro tento
router vlastní YAML senzory (platformy `snmp`, `derivative`, `ping`) s jedinečnými ID,
ale bez přiřazeného zařízení. Protože senzory nemají stabilní identitu integrace, vazba se
provádí výběrem entit v options flow, nikoliv automatickým zjišťováním.

## Funkce

### 1. Krok options flow `network_gateway`

- Menu v options flow: cs „Síť – internetová brána", en „Network – internet gateway".
- Nový krok `async_step_network_gateway` v `HomeBrainOptionsFlow`.
- Všechna pole jsou volitelná; prázdný formulář funkci vypne.
- Uloženo pod `entry.options['network']['gateway']` – ostatní klíče sítě (UniFi, host, důležitá
  zařízení, `gateway_label`) nejsou dotčeny.

#### Pole kroku

| Klíč                  | Typ                        | Popis                                               |
|-----------------------|----------------------------|-----------------------------------------------------|
| `name`                | text                       | Název brány (výchozí `Brána`)                       |
| `reachable`           | binary_sensor              | Dostupnost (ping / konektivita)                     |
| `latency`             | sensor                     | Latence (ms)                                        |
| `packet_loss`         | sensor                     | Ztráta paketů (%)                                   |
| `wan_down`            | sensor                     | Rychlost stahování WAN (libovolná jednotka)         |
| `wan_up`              | sensor                     | Rychlost odesílání WAN (libovolná jednotka)         |
| `uptime`              | sensor                     | Uptime (d/h/min/s nebo device_class timestamp/dur.) |
| `memory_free`         | sensor                     | Volná paměť (MB/MiB/GB/GiB)                        |
| `load`                | sensor                     | Zatížení CPU/systému (prosté číslo)                 |
| `latency_warn_ms`     | číslo (výchozí 50 ms)      | Práh varování pro latenci                           |
| `packet_loss_warn_pct`| číslo (výchozí 5 %)        | Práh varování pro ztrátu paketů                     |

### 2. Modul `network/gateway.py`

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
  "uptime_s": 864000,
  "memory_free_bytes": 268435456,
  "load": 0.42,
  "problems": [{"level": "warn", "text": "Odezva 60 ms"}]
}
```

Pole `online` je alias pro `reachable` (kompatibilita s `topology.py`).

#### Normalizace jednotek

| Kategorie  | Jednotky                                   | Cíl    |
|------------|--------------------------------------------|--------|
| Rychlost   | bit/s, kbit/s, Mbit/s, B/s, kB/s, MB/s    | bit/s  |
| Uptime     | d, h, min, s; device_class timestamp/dur.  | s      |
| Paměť      | MB, MiB, GB, GiB                           | bytes  |

### 3. Pravidla (`network/rules.py`)

| Podmínka                                     | Závažnost | Text                                |
|----------------------------------------------|-----------|-------------------------------------|
| `reachable = off`                            | crit      | Brána nedostupná                    |
| `packet_loss >= 4 × threshold`               | crit      | Ztráta paketů N %                   |
| `packet_loss >= threshold`                   | warn      | Ztráta paketů N %                   |
| `latency >= threshold`                       | warn      | Odezva N ms                         |
| Všechny vázané entity nedostupné             | warn      | Údaje z brány nejsou k dispozici    |
| `uptime < 1 h`                               | info      | Brána se nedávno restartovala       |

Problémy se rolují do celkového verdiktu a souhrnu sítě (stejná struktura jako ostatní pravidla modulu).

### 4. WebSocket API

- **`homebrain/network/get`** (admin): `snap['gateway']` je součástí odpovědi.
- **`homebrain/network/summary`** (adults + kiosk): rollup stavu/titulku z gateway problémů,
  bez číselných dat.
- Stav brány se promítá do topologického grafu – uzel `gateway` získá stav z `reachable`.

### 5. Topologie

Při nezastavení `gateway_label` se jako popisek použije `gateway.name` (z options).
Pokud není nakonfigurována ani brána ani `gateway_label`, zobrazí se výchozí „Router".

## Plánované dev-mock hodnoty (frontend, budoucí)

Frontend implementuje mock URL parametr `/homebrain-network?gateway=<stav>`:

| Hodnota  | Popis                                      |
|----------|--------------------------------------------|
| `ok`     | Brána dostupná, žádné problémy             |
| `warn`   | Latence nebo ztráta paketů nad prahem      |
| `down`   | Brána nedostupná (`reachable = off`)       |
| `off`    | Funkce brány není nakonfigurována          |

## Otevřené body

- Frontend: zobrazení detailů brány (rychlosti, uptime, paměť, zátěž) – není součástí tohoto PR.
- Topologický uzel brány aktuálně nezobrazuje speedtest ani data o provozu – rozšíření v příštím kroku.
