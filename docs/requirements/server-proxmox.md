# Infrastruktura a Proxmox VE

Modul Infrastruktura čte stavy vestavěné integrace `proxmoxve` v Home Assistantu. Metriky hostitele
a jejich historie pocházejí z Glances.

- Proxmox VE zobrazí VM a kontejnery podle VMID a názvu zařízení. Běžící jsou nahoře.
  Vypnuté stroje jsou ztlumené a neovlivňují verdikt.
- Uzel přidává stav a dobu běhu. Úložiště používají stejné prahy jako disky z Glances.
  Offline uzel je kritický stav, neúspěšná záloha vyvolá upozornění.
- Metriky se zobrazují podle dostupných entit. Síťové senzory Proxmoxu uvádějí celkový
  objem přenesených dat.
- Karta poslední zálohy ukazuje stáří relativně („před 395 dny“) i absolutně, trvání a stav.
  Stav zálohy je `binary_sensor` s device_class `problem`: `on` = selhala, `off` = OK.
- Poslední záloha starší než limit (výchozí 8 dní, nastavení integrace → „Infrastruktura – zálohy a disky VM“)
  je upozornění „Poslední záloha je stará N dní“, při dvojnásobku limitu kritický stav.
  Karta je pak zvýrazněná. Bez senzoru poslední zálohy se stáří nehlídá a karta uvede
  „Údaje o zálohách nejsou k dispozici“.
- Bez integrace zůstává odhad VM z Glances. Při výpadku integrace panel zobrazí
  „Proxmox nedostupný“ a dál ukazuje dostupná data z Glances.

## Disk virtuálních strojů

Proxmox u VM bez QEMU guest agenta hlásí obsazený disk 0. HomeBrain to bere jako
„neznámé“, ne jako prázdný disk. Kontejnery mají údaj z Proxmoxu a nemění se.

- V nastavení integrace → „Infrastruktura – zálohy a disky VM“ má každé VM z registru `proxmoxve`
  dvě volitelná pole: senzor využití disku (%) a senzor volného místa. Popisek pole uvádí
  VMID a název VM. Senzory běží uvnitř VM (např. System Monitor nebo template senzor),
  HomeBrain žádné `entity_id` nehádá. Prázdná pole se neukládají, limit záloh zůstává.
- Uloženo v options pod `server.guest_disks`, klíč je VMID: `{"110": {"percent": …, "free": …}}`.
- Údaj z Proxmoxu větší než 0 má přednost. Jinak: procento ze senzoru %, volné místo
  ze senzoru volna (jednotka podle `unit_of_measurement`: B, kB, MB, GB, TB, KiB, MiB, GiB,
  TiB; chybějící nebo jiná jednotka = volno neznámé). Obsazené bajty se nedopočítávají:
  velikost virtuálního disku z Proxmoxu není velikost souborového systému uvnitř VM, takže
  `disk_bytes` zůstává `null`. Nedostupný senzor = neznámé.
- WS payload hosta má `disk_source`: `pve`, `guest` nebo `null` a `disk_free_bytes`.
  `disk_level` se řídí jen procentem (stejné prahy jako disky z Glances); se samotným
  senzorem volna je `disk_percent` i `disk_level` neznámé.
- Pruh vždy ukazuje zaplnění (osa 0–100 %, barva podle prahu). Text VM: „87 % plno ·
  8,3 GiB volno“, jen s volnem „8,3 GiB volno“, jen s procentem „87 % plno“ – nikdy
  „z X GiB“. Detail VM ukazuje totéž a poznámku „údaj zevnitř VM“.
- Běžící VM bez přiřazení ukazuje „neznámé · přiděleno 32,0 GiB“ (je-li přidělená velikost
  známá), detail nápovědu „Přiřaď senzor v nastavení modulu Infrastruktura“. Vypnuté VM dál ukazuje
  přidělenou velikost.
- Disk VM nad prahem je upozornění na řádku a stejně jako plná paměť hosta se promítne do
  hlavičky (počet upozornění + nejhorší položka). Do verdiktu hostitele se nepočítá dvakrát.

Data z Proxmoxu jsou dostupná administrátorům přes `homebrain/server/get`.

Syntetická data pro vývoj: `/homebrain-server?server=proxmox-ok`, `proxmox-backup-stale`,
`proxmox-backup-missing`, `proxmox-backup-failed`, `proxmox-guest-disk-warn` (disk VM nad
prahem), `proxmox-vm-no-assign` (běžící VM bez přiřazeného senzoru).
