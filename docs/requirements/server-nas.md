# Infrastruktura a Synology NAS

Modul Infrastruktura čte stavy vestavěné integrace `synology_dsm` v Home Assistantu. Metriky se čtou
výhradně z registrů entit a stavů – žádné přímé volání Synology API.

- Podporuje 0 až N NAS boxů (jedna položka na config entry integrace `synology_dsm`).
  Bez nainstalované integrace se sekce NAS nezobrazuje (`status: "off"`).
- Entity se rozpoznávají podle platformy `synology_dsm` a prefixu `SYNO.` v unique\_id;
  entity\_id nejsou použita (jsou lokalizovaná). Buttons (reboot/shutdown) jsou ignorovány.
- Zakázané entity (`disabled_by: integration`) jsou volitelné – jejich pole budou `null`
  a integrace nesmí spadnout.

## Stavy NASu

| Stav | Podmínka |
|------|----------|
| `ok` | Vše v pořádku. |
| `warn` | Svazek zaplněn ≥ 85 %, špatné sektory, nízká životnost disku, abnormální S.M.A.R.T., bezpečnostní sken hlásí problém. |
| `crit` | Svazek zaplněn ≥ 95 %, svazek ve stavu degraded/crashed, disk ve stavu crashed/system\_partition\_failed apod. |
| `unavailable` | NAS nedostupný – všechny entity jsou ve stavu `unavailable`/`unknown`. |
| `off` | Integrace `synology_dsm` není nakonfigurována. |

## Pravidla verdiktu (roll-up do modulu Infrastruktura)

Kritické a varovné stavy NASu se sčítají do celkového verdiktu modulu Infrastruktura
(stejný mechanismus jako u svazků a uzlů Proxmoxu):

1. NAS nedostupný → upozornění „NAS \<název\> nedostupný".
2. Svazek ve stavu jiném než `normal` → kritický stav.
3. Zaplnění svazku ≥ 85 % → upozornění; ≥ 95 % → kritický stav.
4. Disk ve stavu jiném než `normal` nebo `initialized` → kritický stav.
5. Přesažení prahu bad sektorů nebo nízká zbývající životnost → upozornění.
6. Abnormální S.M.A.R.T. (je-li senzor povolen) → upozornění.
7. Bezpečnostní kontrola DSM hlásí problém → upozornění.
8. Dostupná aktualizace DSM: **pouze informace**, neovlivňuje verdikt ani barvu sekce.
9. Jeden disk: pouze informace bez zálohy dat na druhém disku, neovlivňuje verdikt.

## Datový zdroj

Čtená data pocházejí z entit registrovaných integrací `synology_dsm`:

| Skupina | Klíče unique\_id (formát `{serial}_{api_key}:{key}`) |
|---------|------------------------------------------------------|
| Systém | `SYNO.DSM.Info:temperature`, `SYNO.DSM.Info:uptime` (dis) |
| Využití | `SYNO.Core.System.Utilization:cpu_total_load`, `memory_real_usage`, `network_up`, `network_down` (a další) |
| Svazky | `SYNO.Storage.CGI.Storage:volume_status_volume_1`, `volume_percentage_used_volume_1`, `volume_size_used_volume_1`, `volume_size_total_volume_1` (dis), `volume_disk_temp_avg_volume_1` |
| Disky | `SYNO.Storage.CGI.Storage:disk_status_sata1`, `disk_temp_sata1`, `disk_smart_status_sata1` (dis), binary `disk_exceed_bad_sector_thr_sata1`, `disk_below_remain_life_thr_sata1` |
| Bezpečnost | `SYNO.Core.SecurityScan.Status:status` (binary\_sensor, safety) |
| Aktualizace | `SYNO.Core.Upgrade:update` (update entita, atributy `installed_version`, `latest_version`) |

Položky označené `(dis)` jsou ve výchozím stavu zakázané integrací a jejich pole mohou být `null`.
Svazky jsou potomci hlavního zařízení přes `via_device`. Tlačítka reboot/shutdown jsou ignorována.

## Výstupní tvar (`snap["nas"]`)

```json
{
  "status": "ok",
  "items": [
    {
      "name": "nas",
      "model": "DS-TEST",
      "dsm_version": "DSM 7.2.2-72806",
      "status": "ok",
      "temperature_c": 52.0,
      "cpu_percent": 23.0,
      "memory_percent": 60.0,
      "net_up_bps": 1024000.0,
      "net_down_bps": 2048000.0,
      "security": {"problem": false},
      "update": {"available": false, "installed": "DSM 7.2.2-72806", "latest": "DSM 7.2.2-72806"},
      "volumes": [
        {
          "id": "volume_1",
          "label": "Svazek 1",
          "status": "normal",
          "percent": 50.0,
          "used_bytes": 1000000000000.0,
          "total_bytes": 2000000000000.0,
          "temp_avg_c": 35.0
        }
      ],
      "drives": [
        {
          "id": "sata1",
          "label": "Disk 1",
          "status": "normal",
          "temp_c": 40.0,
          "smart": null,
          "bad_sectors": false,
          "life_low": false
        }
      ],
      "drive_count": 1,
      "single_drive": true
    }
  ]
}
```

Data jsou dostupná administrátorům přes `homebrain/server/get` (WebSocket).

## Syntetická data pro vývoj (frontend)

Parametry pro dev mock server (frontend je implementuje v dalším kroku):

| Parametr | Popis |
|----------|-------|
| `/homebrain-server?server=nas-ok` | Zdravý NAS, vše v pořádku |
| `/homebrain-server?server=nas-warn` | Svazek zaplněn 90 % nebo špatné sektory |
| `/homebrain-server?server=nas-crit` | Svazek degraded nebo disk crashed |
| `/homebrain-server?server=nas-off` | Integrace `synology_dsm` není nakonfigurována |
