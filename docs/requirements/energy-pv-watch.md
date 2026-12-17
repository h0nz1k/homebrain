# Energie – hlídání výroby FVE

Stav: návrh (issue #222). Jen čtení. Modul nevolá žádnou službu střídače. Jediná volitelná služba je `homebrain.notify`, a to jen když je v nastavení vyplněný příjemce. Prázdný příjemce znamená hlášku jen v aplikaci.

Slunce se čte živě z `sun.sun` (`elevation`). Historie záznamu výšku slunce neukládá.

## Pravidla

| id | kdy | prodleva | zrušení | závažnost |
| --- | --- | --- | --- | --- |
| `no_data` | `energy_pv_power` je `unavailable`/`unknown`, nebo `last_reported` je starší než 15 min, a výška slunce je nad 5° | 30 min | 5 min čerstvých dat | varování |
| `no_production` | výška slunce ≥ 10° a celkový výkon FVE je celou dobu pod 20 W | 60 min | 15 min nad prahem | varování |
| `string_dead` | jen když jsou navázané oba řetězce: jeden pod 5 W a druhý nad 100 W | 45 min | 15 min, kdy dříve tichý řetězec dává aspoň 5 W; slunce pod prahem výroby hlášku zhasne potichu | varování |
| `inverter_state` | `Fault Mode` | 5 min | 5 min známého bezporuchového režimu | kritické |
| `inverter_state` | `Normal (Off-Grid)` | 2 min | 2 min známého bezporuchového režimu | upozornění |

V noci (výška slunce ≤ 5°) se chybějící data a nulová výroba nehlásí. Rozsvícená hláška `no_data` přes noc zůstane vidět, znovu se neposílá, dokud není den. Když slunce klesne pod práh výroby, hláška `no_production` a `string_dead` zhasne bez zprávy „FVE znovu vyrábí“. Ta zpráva přijde jen tehdy, když se výroba vrátí a hláška už předtím odešla.

Chybějící data nejsou důkaz obnovy. Rozsvícená hláška `no_production` při výpadku dat drží a 15 min se počítá znovu až od čerstvých hodnot nad prahem. Hláška `string_dead` drží, i když druhý řetězec zeslábne nebo nemá data; ruší ji jen výroba dříve tichého řetězce. Hlášku střídače neruší `unavailable`, `unknown` ani neznámý text stavu. Přechod mezi ostrovním režimem a poruchou hlášku vymění na místě po prodlevě nového stavu, bez zprávy o obnově.

`Wait Mode` ve dne není samostatná hláška, jen vstup pro pravidlo výroby. `Flash Mode` a `Check Mode` jsou v panelu jen jako informace, bez upozornění. Neznámý text stavu se ukáže tak, jak přišel, a hlášku nespustí.

Chybějící vazba pravidlo vypne. Panel řekne „nenastaveno“, není to chyba.

Po startu se první dvě čtení neoznamují. Stejné pravidlo se oznámí nejvýš jednou za 30 min; přechod na kritické se smí poslat hned. Stav pravidel přežije restart Home Assistantu.

Dotaz `homebrain/energy/pv_watch` smí číst každá přihlášená role HomeBrain. Interval čtení je 60 s.

## Prahy v nastavení

Výchozí hodnoty jsou v nastavení Energie, oddíl Hlídání výroby: výška slunce 10°, minimální výkon 20 W, okno 60 min, tichý řetězec 5 W, druhý řetězec 100 W, okno řetězce 45 min, stáří dat 15 min, okno chybějících dat 30 min, příjemce upozornění prázdný.

## Co se nehlídá

- Pomalu slábnoucí panel, který pořád dává desítky wattů.
- Nestejné řetězce, dokud ten slabší není skoro na nule a silnější zároveň vyrábí. Poměr výkonů se nepoužívá.
- Noc, úsvit a soumrak pod prahem výšky slunce.
- Krátký výpadek dat po restartu integrace.
- Příčina závady. Text u tiché elektrárny jen říká, že to může být sníh na panelech nebo závada.
