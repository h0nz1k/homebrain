# Infrastruktura a cloudové zálohy (Google Drive)

Modul Infrastruktura ukazuje pro každý účet integrace `google_drive` jednu kartu: obsazené místo
a stav záloh Home Assistantu, které se do něj ukládají. Karta je jen pro čtení – modul nevolá
žádnou službu, nespouští zálohu a nic nemaže.

- Podporuje 0 až N účtů (jedna karta na config entry integrace `google_drive`).
  Bez integrace se sekce nezobrazuje (`status: "off"`).
- Karta je za sekcí NAS a před tiskárnou, se stejnou hlavičkou sekce. V přehledu Zařízení má
  vlastní dlaždici.
- Data jsou dostupná jen administrátorům přes `homebrain/server/get` (WebSocket), stejně jako
  zbytek modulu.

## Soukromí

`unique_id` config entry je e-mail účtu, název zařízení je také e-mail a id zálohovacího agenta
obsahuje jeho slug. Nic z toho se nesmí dostat do WS payloadu, logů ani UI. Totéž platí pro heslo
záloh (`create_backup.password`) a pro text výjimek.

- Položka má neprůhledné `id` (id config entry) a název `Google Drive`, druhý účet `Google Drive 2`.
- Cache záloh je klíčovaná id config entry, ne id agenta.
- Chyby se logují jen názvem třídy výjimky.
- Testy serializují celý snapshot pro syntetický účet a ověřují, že v něm není e-mail, jeho slug
  ani heslo – i v chybových cestách.

## Datový zdroj A: úložiště (`google_drive`)

Senzory se hledají podle platformy `google_drive` a `translation_key` v rámci config entry
(záloha: přípona `unique_id`). `entity_id` se nepoužívá, je lokalizované.

| Klíč | Význam | Poznámka |
|------|--------|----------|
| `storage_used` | využité místo | |
| `storage_total` | celková kapacita | u účtu bez limitu senzor neexistuje |
| `backups_size` | velikost záloh HA | (dis) |
| `storage_used_in_drive` | soubory na Disku | (dis) |
| `storage_used_in_drive_trash` | koš | (dis) |

Položky `(dis)` jsou ve výchozím stavu zakázané; karta je ukáže, jen když je uživatel povolí.
Hodnoty se převádějí na bajty podle `unit_of_measurement` (GiB, MiB, …). Integrace čte Google
jednou za 6 hodin. Údaje starší než 13 hodin karta označí jako staré, nedostupné senzory jako
nedostupné. Staré zaplnění se dál posuzuje, nedostupné ne.

Odkaz „Otevřít na Disku“ je `configuration_url` zařízení. Použije se jen se schématem `https`
a hostitelem `drive.google.com`; kontroluje to backend i panel. Otevírá se v nové záložce
s `rel="noopener noreferrer"`.

## Datový zdroj B: zálohy (`backup` v HA core)

Stav záloh se čte z veřejného správce záloh (`async_get_manager`). Import je líný a přístup
k atributům je ošetřený: když komponenta chybí nebo se API změní, karta ukáže „Stav záloh nelze
zjistit“ a zbytek modulu funguje dál.

- Seznam záloh (`async_get_backups`) se ptá po síti všech umístění. Nikdy se nevolá při
  snapshotu: čte se na pozadí, výsledek platí 15 minut a běží nejvýš jedno čtení najednou.
  Čtení má limit 30 s. Po chybě se zkouší znovu za 5 minut.
- Snapshot vždy vrátí to, co je právě v cache, a na čtení nečeká. Karta ukazuje stáří údajů
  („Stav ověřen před 12 minutami“).
- Když se správce záloh vrátí do klidu po běhu zálohy, cache se zneplatní a další snapshot
  spustí nové čtení.
- Nastavení (cíle záloh, retence, plán, příští záloha, běžící záloha) se čte z paměti při
  každém snapshotu, bez sítě.
- Počítají se jen automatické zálohy (`with_automatic_settings`) uložené v daném umístění.
  Ručně vytvořené zálohy se do počtu kopií ani do stáří nezapočítávají.
- Retence je počet kopií nastavený pro umístění, jinak globální; bez limitu karta ukáže jen
  počet kopií.
- Časy jsou v časovém pásmu Home Assistantu (`time_zone` v payloadu).

## Pravidla (`rules.py`)

Konstanty: `CLOUD_BACKUP_AGE_H = (30, 72)`, `CLOUD_SCHEDULE_SLACK_H = (6, 48)`,
`CLOUD_STORAGE = (85, 95)`, `CLOUD_STORAGE_STALE_H = 13`, `CLOUD_UNREADABLE_WARN_H = 6`.
Nálezy vrací čistá funkce `cloud_issues` a sčítají se do verdiktu stránky jako u NAS.

| Nález | Podmínka | Úroveň |
|-------|----------|--------|
| `cloud_backup_stale` | nejnovější automatická záloha v umístění je starší než 30 h | varování |
| `cloud_backup_stale` | starší než 72 h | kritické |
| `cloud_backup_missing` | v umístění není žádná automatická záloha | kritické |
| `cloud_backup_failed` | poslední automatická záloha se do umístění nenahrála | varování |
| `cloud_agent_error` | umístění při čtení záloh hlásí chybu | varování |
| `cloud_backup_unencrypted` | nejnovější záloha není šifrovaná | varování |
| `cloud_storage` | zaplnění ≥ 85 % | varování |
| `cloud_storage` | zaplnění ≥ 95 % | kritické |
| `cloud_unreadable` | stav záloh nelze zjistit déle než 6 h | varování |
| `cloud_not_target` | umístění není mezi cíli automatických záloh | jen informace na kartě |

- Plán řidší než denní (vybrané dny v týdnu): limity se odvodí z nejdelší mezery mezi
  zálohami, tedy mezera + 6 h pro varování a mezera + 48 h pro kritický stav. Týdenní záloha
  je tak pozdě po 174 h. Bez plánu (zálohy spouští automatizace) platí denní limity 30/72 h.
- Běžící záloha: karta ukáže „Záloha právě probíhá“, předchozí záloha se dál posuzuje podle
  svého stáří.
- Po startu HA, před prvním čtením: „Načítám stav záloh“, bez varování.
- Čtení selhává: karta ještě 6 hodin ukazuje poslední známý stav s jeho stářím. Potom přejde
  do neznámého stavu a vznikne jedno varování. Když čtení neuspělo nikdy, neznámý stav je
  hned a varování po 6 hodinách.
- Umístění, které není cílem záloh, se posuzuje jen podle zaplnění.
- Umístění, jehož agent není načtený, je „neznámé“, ne „bez zálohy“.

## Texty

Věty nálezů skládá panel (`cloudIssueText` ve `format.ts`) ze struktury
`{kind, level, value}`, protože pomocník pro české množné číslo je ve frontendu. Backend i mock
tak procházejí stejnou funkcí a texty se nemohou rozejít. Příklady: „Záloha na Google Drive je
stará 41 hodin“, „Na Google Drive není žádná záloha“, „Google Drive je zaplněný na 87 %“.
Stav není nikdy jen barvou: hlavička má štítek, karta větu s ikonou – i když je vše v pořádku
(„Zálohy jsou v pořádku“). Pruh je obarvený podle zaplnění, zdraví má vlastní štítek.

## Výstupní tvar (`snap["cloud"]`)

```json
{
  "status": "ok",
  "time_zone": "Europe/Prague",
  "items": [
    {
      "id": "0123456789abcdef",
      "provider": "google_drive",
      "label": "Google Drive",
      "url": "https://drive.google.com/drive/folders/demo-folder-0001",
      "status": "ok",
      "issues": [],
      "storage": {
        "state": "ok",
        "used_bytes": 45419003904.0,
        "total_bytes": 107374182400.0,
        "free_bytes": 61955178496.0,
        "percent": 42.3,
        "level": "ok",
        "backups_bytes": null,
        "drive_bytes": null,
        "trash_bytes": null,
        "updated_at": "2026-12-20T09:00:00+00:00"
      },
      "backups": {
        "state": "ok",
        "target": true,
        "running": false,
        "failed": false,
        "read_at": "2026-12-20T10:48:00+00:00",
        "last": {
          "date": "2026-12-20T04:12:00+00:00",
          "size_bytes": 1299227607,
          "encrypted": true,
          "age_hours": 6.8
        },
        "copies": 14,
        "retention": 14,
        "next": "2026-12-21T04:12:00+00:00",
        "limits_hours": [30.0, 72.0],
        "unreadable_hours": null
      }
    }
  ]
}
```

`status` položky: `ok`, `info`, `warning`, `critical`, `unknown`, `loading`; `status` sekce je
nejhorší z položek, nebo `off`. `backups.state`: `ok`, `loading`, `unknown`, `error`.

Další zdroj záloh (například NAS → Drive) se přidá jako další blok karty a další klíč položky;
zatím není implementován.

## Syntetická data pro vývoj

Všechny scénáře jsou na celé stránce s hostitelem, NAS a tiskárnou.

| Parametr | Popis |
|----------|-------|
| `/homebrain-server?server=cloud-ok` | Vše v pořádku, 14 z 14 kopií |
| `/homebrain-server?server=cloud-stale` | Poslední záloha stará 41 hodin |
| `/homebrain-server?server=cloud-missing` | V umístění není žádná záloha |
| `/homebrain-server?server=cloud-storage-warn` | Úložiště zaplněné na 88 % |
| `/homebrain-server?server=cloud-unencrypted` | Poslední záloha není šifrovaná |
| `/homebrain-server?server=cloud-running` | Záloha právě probíhá |
| `/homebrain-server?server=cloud-loading` | Stav záloh se teprve načítá |
| `/homebrain-server?server=cloud-error` | Stav záloh nelze zjistit déle než 6 hodin |
| `/homebrain-server?server=cloud-nolimit` | Účet bez limitu úložiště |
| `/homebrain-server?server=cloud-off` | Integrace `google_drive` není nakonfigurována |

Mapování vychází z integrací `google_drive` a `backup` v Home Assistant Core 2026.10.
