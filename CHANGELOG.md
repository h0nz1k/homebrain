# Přehled změn HomeBrain

<!-- Generováno z changelog/releases.json příkazem pnpm changelog:build. -->

## Nevydáno

## 2027.1.0-rc.2 · 2027-01-01

Nákupy ukazují alergeny jako ikony, obrázky výrobků, loga obchodů a seznam Obvyklé. Nákupní seznam se upravuje a řadí stejně v Nákupech i v Rodině. Ve schématu topení je vidět běžící solár, tok vody a běžící čerpadlo. Režim robotů „Vysát, potom vytřít“ v tomto vydání není, čeká na zkoušku.

### Nové

- Nákupy: Alergeny jako malé ikony za názvem, nově i sója a filtr Bez sóji. ([#307](https://github.com/h0nz1k/homebrain/pull/307), [#292](https://github.com/h0nz1k/homebrain/issues/292), [#302](https://github.com/h0nz1k/homebrain/issues/302), [#303](https://github.com/h0nz1k/homebrain/issues/303))
- Nákupy: Položky nákupního seznamu jde přejmenovat, smazat s vrácením a řadit ručně nebo podle abecedy. ([#307](https://github.com/h0nz1k/homebrain/pull/307), [#292](https://github.com/h0nz1k/homebrain/issues/292), [#302](https://github.com/h0nz1k/homebrain/issues/302), [#303](https://github.com/h0nz1k/homebrain/issues/303))
- Nákupy: Detail nabídky ukáže obrázek výrobku nebo výřez z letáku a u obchodů jsou loga. ([#307](https://github.com/h0nz1k/homebrain/pull/307), [#292](https://github.com/h0nz1k/homebrain/issues/292), [#302](https://github.com/h0nz1k/homebrain/issues/302), [#303](https://github.com/h0nz1k/homebrain/issues/303))

### Vylepšené

- Nákupy: Obvyklé: nejčastěji kupované věci za posledních 90 dní, klepnutím je přidáte na nákupní seznam. ([#306](https://github.com/h0nz1k/homebrain/pull/306), [#292](https://github.com/h0nz1k/homebrain/issues/292))
- Rodina: Rodiče mohou položky nákupního seznamu v Rodině přejmenovat, smazat s vrácením a řadit stejně jako v Nákupech. ([#311](https://github.com/h0nz1k/homebrain/pull/311), [#302](https://github.com/h0nz1k/homebrain/issues/302), [#310](https://github.com/h0nz1k/homebrain/issues/310))

### Opravy

- Nákupy: Dlouhý název v nákupním seznamu už nepřetéká přes koš. ([#307](https://github.com/h0nz1k/homebrain/pull/307), [#292](https://github.com/h0nz1k/homebrain/issues/292), [#302](https://github.com/h0nz1k/homebrain/issues/302), [#303](https://github.com/h0nz1k/homebrain/issues/303))
- Topení: Celé schéma ukazuje běžící solár hned po otevření na mobilu a má pro něj vlastní tlačítko. ([#309](https://github.com/h0nz1k/homebrain/pull/309), [#308](https://github.com/h0nz1k/homebrain/issues/308))
- Topení: Tok vody a běžící čerpadlo jsou zřetelně vidět v malém i celém schématu. ([#309](https://github.com/h0nz1k/homebrain/pull/309), [#308](https://github.com/h0nz1k/homebrain/issues/308))
- Nákupy: Položka nákupního seznamu jede při řazení za prstem a ostatní jí uhýbají. ([#311](https://github.com/h0nz1k/homebrain/pull/311), [#302](https://github.com/h0nz1k/homebrain/issues/302), [#310](https://github.com/h0nz1k/homebrain/issues/310))

## 2027.1.0-rc.1 · 2027-01-01

Stránka Nákupy se otevírá výrazně rychleji, akce se připraví předem. Detail účtenky má číslo nahoře u názvu obchodu, čitelnější čárový kód a na telefonu nepřetéká. Režim robotů „Vysát, potom vytřít“ v tomto vydání není, čeká na zkoušku.

### Vylepšené

- Účtenky: Číslo účtenky je v detailu nahoře vedle názvu obchodu a čárový kód je čitelnější. ([#305](https://github.com/h0nz1k/homebrain/pull/305), [#304](https://github.com/h0nz1k/homebrain/issues/304))

### Opravy

- Nákupy: Stránka Nákupy se otevírá výrazně rychleji, akce se připraví předem. ([#301](https://github.com/h0nz1k/homebrain/pull/301), [#300](https://github.com/h0nz1k/homebrain/issues/300))
- Účtenky: Detail účtenky na telefonu už nepřetéká vpravo a neořezává ceny. ([#305](https://github.com/h0nz1k/homebrain/pull/305), [#304](https://github.com/h0nz1k/homebrain/issues/304))

## 2026.12.0-rc.17 · 2026-12-31

Nová stránka Účtenky s hledáním zboží, čtením účtenek z fotky a hlídáním záruk. Energie nově sleduje pračku a sušičku a upozorní na konec programu. Režim robotů „Vysát, potom vytřít“ v tomto vydání není, čeká na zkoušku.

### Nové

- Účtenky: Nová stránka Účtenky: hledání koupeného zboží, detail s čárovým kódem a fotkou. ([#298](https://github.com/h0nz1k/homebrain/pull/298), [#296](https://github.com/h0nz1k/homebrain/issues/296))
- Účtenky: Účtenku jde vyfotit, zkontrolovat vedle fotky a uložit, nebo zadat ručně. ([#298](https://github.com/h0nz1k/homebrain/pull/298), [#296](https://github.com/h0nz1k/homebrain/issues/296))
- Účtenky: Přehled záruk ukazuje, kolik času zbývá, i u věcí bez účtenky. ([#298](https://github.com/h0nz1k/homebrain/pull/298), [#296](https://github.com/h0nz1k/homebrain/issues/296))
- Energie: Pračka a sušička v Energii: výkon, dnešní spotřeba a stav. ([#297](https://github.com/h0nz1k/homebrain/pull/297), [#294](https://github.com/h0nz1k/homebrain/issues/294))
- Energie: Upozornění, že pračka doprala nebo sušička dosušila, v aplikaci i volitelně na telefonu. ([#297](https://github.com/h0nz1k/homebrain/pull/297), [#294](https://github.com/h0nz1k/homebrain/issues/294))

### Vylepšené

- Energie: Animované ikony běžící pračky a sušičky. ([#297](https://github.com/h0nz1k/homebrain/pull/297), [#294](https://github.com/h0nz1k/homebrain/issues/294))

### Opravy

- Rodina: Název obchodu u akce se na mobilu nezkracuje. ([#295](https://github.com/h0nz1k/homebrain/pull/295), [#288](https://github.com/h0nz1k/homebrain/issues/288))

## 2026.12.0-rc.16 · 2026-12-30

Nová stránka Nákupy: akce z letáků s hledáním a filtry, symboly bez lepku a bez laktózy a nákupní seznam hned vedle. Úklid robotů „Vysát, potom vytřít“ pro další modely počká na další verzi.

### Nové

- Nákupy: Nová stránka Nákupy: akce z letáků s hledáním, filtry a přidáním na nákupní seznam. ([#293](https://github.com/h0nz1k/homebrain/pull/293), [#291](https://github.com/h0nz1k/homebrain/issues/291))
- Nákupy: Symbol bez lepku/laktózy se nezobrazí u výjimek, účelů a výčtů v názvu. ([#293](https://github.com/h0nz1k/homebrain/pull/293), [#291](https://github.com/h0nz1k/homebrain/issues/291))

### Vylepšené

- Nákupy: Rozsah velikostí (90 nebo 150 g) nemá jednotkovou cenu. ([#293](https://github.com/h0nz1k/homebrain/pull/293), [#291](https://github.com/h0nz1k/homebrain/issues/291))

## 2026.12.0-rc.15 · 2026-12-28

Oprava nového nákupního seznamu: spolehlivé první otevření, přesnější rozlišení výrobků podle procent a datum u nejistých akcí, které ještě nezačaly. Ostatní novinky pro roboty, kávu, víno a topení počkají na další verzi.

### Opravy

- Rodina: Nákupy: spolehlivé první otevření, přesnější rozlišení výrobků podle procent a datum u nejistých akcí, které ještě nezačaly. ([#290](https://github.com/h0nz1k/homebrain/pull/290), [#288](https://github.com/h0nz1k/homebrain/issues/288))

## 2026.12.0-rc.14 · 2026-12-28

Nákupní seznam v kartě Nákup umí ukázat poslední zaplacenou cenu, akce v obchodech, porovnání obchodů a historii účtenek. Ceny se objeví až po importu dat. Vydání obsahuje jen tuto změnu, ostatní novinky pro roboty, kávu, víno a topení počkají na další verzi.

### Nové

- Rodina: Nákupní seznam ukazuje poslední zaplacenou cenu, akce v obchodech, porovnání obchodů a historii účtenek. ([#289](https://github.com/h0nz1k/homebrain/pull/289), [#288](https://github.com/h0nz1k/homebrain/issues/288))

## 2026.12.0-rc.13 · 2026-12-26

Robot v doku má nové Nastavení (hlasitost, Nerušit, dětský zámek, režim vyprazdňování, pípnutí) a stránka Káva má sjednocený vzhled s ostatními moduly. Režim „Vysát, potom vytřít“ v této verzi ještě není.

### Nové

- Roboti: Robot v doku má tlačítko Nastavení: hlasitost, Nerušit, dětský zámek, režim vyprazdňování a pípnutí pro nalezení. ([#286](https://github.com/h0nz1k/homebrain/pull/286), [#272](https://github.com/h0nz1k/homebrain/issues/272))

### Vylepšené

- Káva: Prázdné stavy, chybové hlášky a toast zprávy přesunuty do @homebrain/ui. ([#285](https://github.com/h0nz1k/homebrain/pull/285), [#283](https://github.com/h0nz1k/homebrain/issues/283))

## 2026.12.0-rc.12 · 2026-12-25

Káva ukazuje stav kávovaru a chuť přímo na kartě v katalogu, Topení už nevydává čerpadlo rybárny za ohřev vody. Novinky pro robotické vysavače, které jsou na hlavní větvi, v této verzi nejsou.

### Nové

- Káva: Karta v katalogu ukazuje sílu, hořkost, kyselost a sladkost jako pět teček s číslem. ([#280](https://github.com/h0nz1k/homebrain/pull/280), [#273](https://github.com/h0nz1k/homebrain/issues/273), [#275](https://github.com/h0nz1k/homebrain/issues/275))
- Káva: Katalog Káva ukazuje stav kávovaru podle měřeného příkonu. ([#282](https://github.com/h0nz1k/homebrain/pull/282), [#275](https://github.com/h0nz1k/homebrain/issues/275), [#278](https://github.com/h0nz1k/homebrain/issues/278))

### Vylepšené

- Káva: Detail používá stejnou stupnici chuti s ikonami a místo „Intenzita“ je všude „Síla“. ([#280](https://github.com/h0nz1k/homebrain/pull/280), [#273](https://github.com/h0nz1k/homebrain/issues/273), [#275](https://github.com/h0nz1k/homebrain/issues/275))
- Energie: Kávovar má vlastní stavovou ikonu. ([#282](https://github.com/h0nz1k/homebrain/pull/282), [#275](https://github.com/h0nz1k/homebrain/issues/275), [#278](https://github.com/h0nz1k/homebrain/issues/278))

### Opravy

- Topení: Rybárna: signál oběhového čerpadla a dolní jednotky se už nevydává za ohřev vody. ([#284](https://github.com/h0nz1k/homebrain/pull/284))

## 2026.12.0-rc.11 · 2026-12-24

Víno a káva mají stejné hodnocení hvězdičkami: stejný vzhled, půlhvězdy i číslo na kartě. Uložená hodnocení se nemění. Režim robotů „Vysát, potom vytřít“ v tomto vydání není, čeká na zkoušku.

### Vylepšené

- Víno: Hodnocení používá sdílené hvězdy a nadpis Hodnocení. ([#276](https://github.com/h0nz1k/homebrain/pull/276), [#273](https://github.com/h0nz1k/homebrain/issues/273))
- Káva: Hvězdy se ukládají hned po klepnutí a poznámka má vlastní tlačítko. ([#276](https://github.com/h0nz1k/homebrain/pull/276), [#273](https://github.com/h0nz1k/homebrain/issues/273))
- Káva: Karta v katalogu ukazuje číslo hodnocení a u nehodnocené kávy text Bez hodnocení. ([#276](https://github.com/h0nz1k/homebrain/pull/276), [#273](https://github.com/h0nz1k/homebrain/issues/273))
- Víno: Karta vína ukazuje číslo hodnocení a patička je stejně vysoko i bez hodnocení. ([#276](https://github.com/h0nz1k/homebrain/pull/276), [#273](https://github.com/h0nz1k/homebrain/issues/273))

<details>
<summary>Interní změny: 2</summary>
</details>

## 2026.12.0-rc.10 · 2026-12-23

Nový modul Káva: katalog káv se zásobou po baleních, daty spotřeby, hodnocením, chuťovým profilem a fotkami.

### Nové

- Káva: Přidává katalog kávy, zásobu po baleních, trvanlivost a hodnocení domácnosti. ([#264](https://github.com/h0nz1k/homebrain/pull/264), [#263](https://github.com/h0nz1k/homebrain/issues/263))

### Vylepšené

- Káva: Přidává sdílený chuťový profil kávy s volitelnými hodnotami a řazením podle intenzity. ([#264](https://github.com/h0nz1k/homebrain/pull/264), [#263](https://github.com/h0nz1k/homebrain/issues/263))
- Káva: Navrhuje produktové fotky v nejvyšším dostupném rozlišení a ukládá je po potvrzení. ([#264](https://github.com/h0nz1k/homebrain/pull/264), [#263](https://github.com/h0nz1k/homebrain/issues/263))

## 2026.12.0-rc.9 · 2026-12-22

Modul Server se nově jmenuje Infrastruktura a přibyla v něm karta Google Drive s obsazeným místem a stavem záloh Home Assistantu.

### Nové

- Infrastruktura: Karta Google Drive ukazuje obsazené místo a stav záloh Home Assistantu v cloudu. ([#268](https://github.com/h0nz1k/homebrain/pull/268), [#265](https://github.com/h0nz1k/homebrain/issues/265))

### Vylepšené

- Infrastruktura: Modul Server se nově jmenuje Infrastruktura a má novou ikonu, adresa stránky zůstává. ([#268](https://github.com/h0nz1k/homebrain/pull/268), [#265](https://github.com/h0nz1k/homebrain/issues/265))

<details>
<summary>Interní změny: 1</summary>
</details>

## 2026.12.0-rc.8 · 2026-12-21

Počasí má jednu oblohu podle aktuálního stavu pro celou stránku, sjednocené zarovnání sekcí, čitelnější štítky a správné rozsahy srážek přes půlnoc. Oproti main nic nechybí.

### Vylepšené

- Počasí: Celá stránka Počasí má jednu oblohu podle aktuálního stavu, hodinový pás už nemá barevné pruhy po hodinách. ([#259](https://github.com/h0nz1k/homebrain/pull/259), [#256](https://github.com/h0nz1k/homebrain/issues/256))

### Opravy

- Počasí: Volba „Dnes“ v 10 dnech ukazuje příštích 24 hodin a sloupce hodinového pásu se neroztahují. ([#259](https://github.com/h0nz1k/homebrain/pull/259), [#256](https://github.com/h0nz1k/homebrain/issues/256))
- Počasí: Věta o dešti a hlavička hodinového pásu si neprotiřečí, pocitová teplota je nahoře i v řádku „Teď“ stejná. ([#259](https://github.com/h0nz1k/homebrain/pull/259), [#256](https://github.com/h0nz1k/homebrain/issues/256))
- Počasí: Noční obloha ve světlém motivu a mlha v tmavém vyplní celou stránku, druhotný text karet je čitelnější. ([#259](https://github.com/h0nz1k/homebrain/pull/259), [#256](https://github.com/h0nz1k/homebrain/issues/256))

## 2026.12.0-rc.7 · 2026-12-21

Nová karta Tiskárna v modulu Server, Vinotéka bez falešného „zastaralé“ a s názvem Vinotéka místo Chladničky, roční náklady v Energii počítané z celé historie. Z main není nic vynecháno.

### Nové

- Infrastruktura: Karta Tiskárna zobrazuje stav tisku, náplně a počty otisků z Home Assistantu. ([#253](https://github.com/h0nz1k/homebrain/pull/253), [#251](https://github.com/h0nz1k/homebrain/issues/251))
- Energie: Volitelné vazby historie (kumulativní čítač kWh) doplní náklady, srovnání období, faktury a nabídky o dobu před vznikem denního čítače. ([#258](https://github.com/h0nz1k/homebrain/pull/258), [#255](https://github.com/h0nz1k/homebrain/issues/255))

### Vylepšené

- Energie: Podíl vlastních zdrojů je označen jako okamžitá hodnota („právě teď“). ([#257](https://github.com/h0nz1k/homebrain/pull/257), [#254](https://github.com/h0nz1k/homebrain/issues/254))
- Víno: Zařízení se v celém modulu jmenuje Vinotéka místo Chladnička na víno. ([#257](https://github.com/h0nz1k/homebrain/pull/257), [#254](https://github.com/h0nz1k/homebrain/issues/254))

### Opravy

- Víno: Vinotéka už neukazuje „zastaralé“, když teplota drží na cílové hodnotě a zařízení dál komunikuje. ([#257](https://github.com/h0nz1k/homebrain/pull/257), [#254](https://github.com/h0nz1k/homebrain/issues/254))
- Energie: Přehled už neukazuje „Zastaralé“, když FVE v noci stojí na 0 W a ostatní výkony se aktualizují. ([#257](https://github.com/h0nz1k/homebrain/pull/257), [#254](https://github.com/h0nz1k/homebrain/issues/254))
- Energie: Roční náklady už netvrdí „letos zatím“, když statistiky začínají později: karta ukáže, od kdy počítá, a že starší data chybí. ([#258](https://github.com/h0nz1k/homebrain/pull/258), [#255](https://github.com/h0nz1k/homebrain/issues/255))
- Energie: Hlavní částka nákladů se rovná součtu řádků rozpisu, neúplný rok má u částky varovný štítek „jen od …“ a popis spotu říká, že částka je energie i distribuce. ([#258](https://github.com/h0nz1k/homebrain/pull/258), [#255](https://github.com/h0nz1k/homebrain/issues/255))

## 2026.12.0-rc.6 · 2026-12-20

Oprávnění po panelech: každý modul má úroveň přístupu (čtení / zápis / plný), nová role Vlastní a modul Roboti dostupný i ne-adminům s omezením na vybrané sloty.

### Nové

- Obecné: Správce může ne-admin uživateli povolit jen vybrané panely s úrovní čtení, zápis nebo plný přístup. ([#250](https://github.com/h0nz1k/homebrain/pull/250), [#249](https://github.com/h0nz1k/homebrain/issues/249))
- Roboti: Panel Roboti lze zpřístupnit i ne-admin uživateli, případně jen pro vybrané roboty. ([#250](https://github.com/h0nz1k/homebrain/pull/250), [#249](https://github.com/h0nz1k/homebrain/issues/249))
- Obecné: Volitelný zámek postranního panelu Home Assistantu na povolené panely. ([#250](https://github.com/h0nz1k/homebrain/pull/250), [#249](https://github.com/h0nz1k/homebrain/issues/249))

## 2026.12.0-rc.5 · 2026-12-20

Energie: nová karta Hlídání výroby FVE. Sjednocení UI, vlna 1: jednotný vzhled oznámení (toasty, bannery, hlášky u polí).

### Nové

- Energie: Karta Hlídání výroby na stránce Energie hlídá, že FVE ve dne posílá data a vyrábí, a hlásí mrtvý řetězec, poruchu i ostrovní režim. ([#223](https://github.com/h0nz1k/homebrain/pull/223), [#222](https://github.com/h0nz1k/homebrain/issues/222))

### Vylepšené

- Obecné: Oznámení mají jednotný vzhled: zavírací tlačítko vpravo, barevný proužek podle závažnosti, vlastní ikona pro kritické hlášky a lepší kontrast v tmavém režimu. ([#232](https://github.com/h0nz1k/homebrain/pull/232), [#130](https://github.com/h0nz1k/homebrain/issues/130))

## 2026.12.0-rc.4 · 2026-12-20

Počasí: mlha a teplotní inverze mají vlastní světlou mléčnou kartu, zřetelně odlišnou od zataženo i bouřky. Selektivní vydání: z main nejsou zahrnuty #223 (hlídání výroby FVE) a #232 (sjednocení UI, vlna 1).

### Vylepšené

- Počasí: Mlha a teplotní inverze mají vlastní světlou mléčnou kartu, zřetelně odlišnou od zataženo i bouřky, s neutrálním nočním pásem. ([#247](https://github.com/h0nz1k/homebrain/pull/247), [#64](https://github.com/h0nz1k/homebrain/issues/64))

## 2026.12.0-rc.3 · 2026-12-19

Obrázek vinotéky odpovídá přístroji: horní zóna je menší a s červeným vínem, dolní větší s bílým.

### Opravy

- Víno: Obrázek vinotéky odpovídá přístroji: horní zóna je menší a s červeným vínem, dolní větší s bílým. ([#245](https://github.com/h0nz1k/homebrain/pull/245), [#244](https://github.com/h0nz1k/homebrain/issues/244))

## 2026.12.0-rc.2 · 2026-12-19

Karta chladničky ve vinotéce je ve výchozím stavu tenký pruh s teplotami a stavem; plná karta se otevře po rozkliknutí.

### Vylepšené

- Víno: Karta chladničky je ve výchozím stavu tenký pruh s teplotami, plná karta se otevře po rozkliknutí. ([#242](https://github.com/h0nz1k/homebrain/pull/242), [#241](https://github.com/h0nz1k/homebrain/issues/241))

## 2026.12.0-rc.1 · 2026-12-18

První vydání s kalendářním číslováním: stránka s historií vydání v panelu a nová karta chladničky na víno.

### Nové

- Obecné: Stránka s historií vydání HomeBrainu v panelu, odkaz v horní liště. ([#239](https://github.com/h0nz1k/homebrain/pull/239), [#236](https://github.com/h0nz1k/homebrain/issues/236))

### Vylepšené

- Víno: Karta chladničky ukazuje přehled s ilustrací, nastavení je v dialogu. ([#238](https://github.com/h0nz1k/homebrain/pull/238), [#237](https://github.com/h0nz1k/homebrain/issues/237))

<details>
<summary>Interní změny: 7</summary>
</details>

## 0.1.0-rc.96 · 2026-12-18

V modulu Víno lze ovládat světlo, teplotu a předvolby obou zón chladničky.

### Nové

- Víno: Ovládání chladničky umožňuje přepnout světlo, nastavit teplotu a vybrat předvolbu zón. ([#235](https://github.com/h0nz1k/homebrain/pull/235), [#234](https://github.com/h0nz1k/homebrain/issues/234))

## 0.1.0-rc.95 · 2026-12-17

Kiosk se i na úzkém displeji vejde na jednu obrazovku díky úspornějším popiskům.

### Vylepšené

- Dnes: Přehled Dnes se v kiosku na úzké obrazovce vejde bez posouvání. ([#233](https://github.com/h0nz1k/homebrain/pull/233))

## 0.1.0-rc.94 · 2026-12-17

Přehled, jednotlivé hodiny i desetidenní předpověď spojuje jedna souvislá obloha.

### Vylepšené

- Počasí: Stránka Počasí sjednocuje rozložení a pod hodinovou předpovědí zobrazuje proměnlivou oblohu. ([#226](https://github.com/h0nz1k/homebrain/pull/226), [#64](https://github.com/h0nz1k/homebrain/issues/64), [#224](https://github.com/h0nz1k/homebrain/issues/224), [#227](https://github.com/h0nz1k/homebrain/issues/227), [#228](https://github.com/h0nz1k/homebrain/issues/228))
- Počasí: Jedna obloha propojuje přehled počasí, hodinovou předpověď a výhled na deset dní. ([#231](https://github.com/h0nz1k/homebrain/pull/231), [#64](https://github.com/h0nz1k/homebrain/issues/64), [#228](https://github.com/h0nz1k/homebrain/issues/228))

## 0.1.0-rc.93 · 2026-12-14

### Nové

- Roboti: V doku lze ručně spustit vysypání prachu, mytí a sušení mopu. ([#221](https://github.com/h0nz1k/homebrain/pull/221), [#220](https://github.com/h0nz1k/homebrain/issues/220))

## 0.1.0-rc.92 · 2026-12-12

### Vylepšené

- Počasí: Předpověď pro jasný den má nové světlé pozadí s malovanou oblohou. ([#219](https://github.com/h0nz1k/homebrain/pull/219), [#64](https://github.com/h0nz1k/homebrain/issues/64))

## 0.1.0-rc.91 · 2026-12-12

### Vylepšené

- Počasí: Hodinový pás zobrazuje východ a západ slunce a zvýrazňuje denní přeháňky. ([#218](https://github.com/h0nz1k/homebrain/pull/218), [#217](https://github.com/h0nz1k/homebrain/issues/217))

## 0.1.0-rc.90 · 2026-12-11

### Nové

- Počasí: Hodinový pás ukazuje očekávaný vývoj počasí během dne. ([#217](https://github.com/h0nz1k/homebrain/pull/217), [#13](https://github.com/h0nz1k/homebrain/issues/13))

### Vylepšené

- Obecné: Síťová zařízení a virtuální stroje mají nové kontrastní ikony. ([#216](https://github.com/h0nz1k/homebrain/pull/216))

## 0.1.0-rc.89 · 2026-12-10

### Nové

- Topení: Historie poruch zobrazuje hlášené závady a popis havarijních stavů. ([#215](https://github.com/h0nz1k/homebrain/pull/215), [#215](https://github.com/h0nz1k/homebrain/issues/215))

### Opravy

- Agenti: Karta Kvóty u nedostupných údajů zobrazuje srozumitelné popisky. ([#204](https://github.com/h0nz1k/homebrain/pull/204), [#203](https://github.com/h0nz1k/homebrain/issues/203))

## 0.1.0-rc.88 · 2026-12-08

### Nové

- Recepty: Program AutoCook lze vybrat a potvrdit v hlavní nabídce fritézy. ([#214](https://github.com/h0nz1k/homebrain/pull/214), [#75](https://github.com/h0nz1k/homebrain/issues/75))

### Vylepšené

- Infrastruktura: Přehled virtuálních strojů může zobrazit využití jejich disků podle přiřazených měření. ([#213](https://github.com/h0nz1k/homebrain/pull/213), [#210](https://github.com/h0nz1k/homebrain/issues/210))

## 0.1.0-rc.87 · 2026-12-08

### Vylepšené

- Obecné: Venkovní teplota u domu se zobrazuje v Počasí i ve schématu Topení. ([#212](https://github.com/h0nz1k/homebrain/pull/212), [#211](https://github.com/h0nz1k/homebrain/issues/211))

## 0.1.0-rc.86 · 2026-12-06

### Vylepšené

- Obecné: Panely Server a Síť seskupují údaje podle zařízení a používají rozlišitelné ikony. ([#209](https://github.com/h0nz1k/homebrain/pull/209), [#208](https://github.com/h0nz1k/homebrain/issues/208))

## 0.1.0-rc.85 · 2026-12-04

### Opravy

- Síť: Historie výpadků internetu se načte i po nastavení internetové brány. ([#205](https://github.com/h0nz1k/homebrain/pull/205), [#196](https://github.com/h0nz1k/homebrain/issues/196))

## 0.1.0-rc.84 · 2026-12-04

### Nové

- Infrastruktura: Server zobrazuje stav a využití síťového úložiště Synology DSM. ([#197](https://github.com/h0nz1k/homebrain/pull/197), [#195](https://github.com/h0nz1k/homebrain/issues/195))
- Síť: Přehled sítě zobrazuje internetovou bránu a dostupnost připojení. ([#198](https://github.com/h0nz1k/homebrain/pull/198), [#196](https://github.com/h0nz1k/homebrain/issues/196))

## 0.1.0-rc.83 · 2026-12-04

### Vylepšené

- Agenti: Karta Kvóty ukazuje zbývající rezervu. ([#194](https://github.com/h0nz1k/homebrain/pull/194))

## 0.1.0-rc.82 · 2026-12-03

### Opravy

- Síť: Porty a údaje o napájení přes síťový kabel zůstávají viditelné i v Home Assistantu 2026.12. ([#193](https://github.com/h0nz1k/homebrain/pull/193), [#192](https://github.com/h0nz1k/homebrain/issues/192))

## 0.1.0-rc.81 · 2026-11-28

### Vylepšené

- Roboti: Prostorová mapa zřetelněji ukazuje uklízenou místnost a dok nezakrývá popisky. ([#191](https://github.com/h0nz1k/homebrain/pull/191))

### Opravy

- Dnes: Text na signálních kartách se ani v úzkém rozložení neláme uprostřed slov. ([#189](https://github.com/h0nz1k/homebrain/pull/189), [#186](https://github.com/h0nz1k/homebrain/issues/186))
- Obecné: Klepnutí na oznámení otevře správný panel. ([#190](https://github.com/h0nz1k/homebrain/pull/190))

## 0.1.0-rc.80 · 2026-11-28

### Opravy

- Obecné: Prvky ukotvené v horní části panelu zůstávají na místě i při posunu obsahu. ([#188](https://github.com/h0nz1k/homebrain/pull/188))

## 0.1.0-rc.79 · 2026-11-28

### Vylepšené

- Víno: Fotografii etikety lze v detailu vína zvětšit. ([#187](https://github.com/h0nz1k/homebrain/pull/187))

## 0.1.0-rc.78 · 2026-11-26

Komunikační centrum přidává v HomeBrainu panel Zprávy pro správce.

### Nové

- Zprávy: Panel Zprávy přidává správu upozornění a záznam o odeslaných zprávách. ([#106](https://github.com/h0nz1k/homebrain/pull/106), [#105](https://github.com/h0nz1k/homebrain/issues/105))

## 0.1.0-rc.77 · 2026-11-24

### Vylepšené

- Agenti: Přehled agentů čte celkový stav z monitoringu a zpřehledňuje dostupné údaje. ([#182](https://github.com/h0nz1k/homebrain/pull/182), [#181](https://github.com/h0nz1k/homebrain/issues/181), [#182](https://github.com/h0nz1k/homebrain/issues/182))

## 0.1.0-rc.76 · 2026-11-24

Nový panel Agenti spojuje provozní stav, využití a frontu práce.

### Nové

- Agenti: Panel Agenti zobrazuje stav AI agentů, limity využití, služby a frontu práce. ([#180](https://github.com/h0nz1k/homebrain/pull/180), [#179](https://github.com/h0nz1k/homebrain/issues/179))

## 0.1.0-rc.75 · 2026-11-24

### Opravy

- Rodina: Školní svátky se v rozvrhu zobrazí i hned po spuštění Home Assistantu. ([#177](https://github.com/h0nz1k/homebrain/pull/177))
- Rodina: Neúspěšné přesunutí úkolu už neblokuje další pokus. ([#178](https://github.com/h0nz1k/homebrain/pull/178), [#123](https://github.com/h0nz1k/homebrain/issues/123))

## 0.1.0-rc.74 · 2026-11-23

### Nové

- Roboti: Roboti zobrazují historii úklidu, právě uklízenou místnost a potvrzení odeslání příkazu. ([#169](https://github.com/h0nz1k/homebrain/pull/169), [#165](https://github.com/h0nz1k/homebrain/issues/165))
- Rodina: Rodina zobrazuje oběd a události ze školního webu. ([#151](https://github.com/h0nz1k/homebrain/pull/151), [#150](https://github.com/h0nz1k/homebrain/issues/150), [#151](https://github.com/h0nz1k/homebrain/issues/151))
- Roboti: Mapu úklidu lze zobrazit ve volitelném prostorovém pohledu. ([#166](https://github.com/h0nz1k/homebrain/pull/166), [#164](https://github.com/h0nz1k/homebrain/issues/164))
- Rodina: Modul Rodina zobrazuje školní rozvrh dětí. ([#176](https://github.com/h0nz1k/homebrain/pull/176), [#175](https://github.com/h0nz1k/homebrain/issues/175))

### Vylepšené

- Roboti: Lépe vynikne uklízená místnost i upozornění, že robot na pokyn neodpověděl. ([#171](https://github.com/h0nz1k/homebrain/pull/171), [#165](https://github.com/h0nz1k/homebrain/issues/165))
- Roboti: Stavová karta ukazuje čekající příkaz a lépe se vejde na telefon. ([#172](https://github.com/h0nz1k/homebrain/pull/172), [#165](https://github.com/h0nz1k/homebrain/issues/165))
- Rodina: Školní údaje se na nástěnném ani kuchyňském kiosku nezobrazují. ([#173](https://github.com/h0nz1k/homebrain/pull/173))
- Infrastruktura: Přehled Proxmoxu zobrazuje podrobnosti o hostiteli, virtuálních strojích a síti. ([#174](https://github.com/h0nz1k/homebrain/pull/174), [#174](https://github.com/h0nz1k/homebrain/issues/174))

<details>
<summary>Interní změny: 3</summary>
</details>

## 0.1.0-rc.73 · 2026-11-23

### Nové

- Dnes: Tlačítko Pozvat na kávu je dostupné na tabletu i v kiosku. ([#155](https://github.com/h0nz1k/homebrain/pull/155), [#154](https://github.com/h0nz1k/homebrain/issues/154))

<details>
<summary>Interní změny: 2</summary>
</details>

## 0.1.0-rc.72 · 2026-11-23

### Vylepšené

- Topení: Přehled odhaduje tepelnou ztrátu i z neúplné historické statistiky. ([#153](https://github.com/h0nz1k/homebrain/pull/153), [#146](https://github.com/h0nz1k/homebrain/issues/146))

## 0.1.0-rc.71 · 2026-11-23

### Nové

- Infrastruktura: Přehled serveru umí načíst virtuální stroje, úložiště a zálohy přímo z Proxmox VE. ([#149](https://github.com/h0nz1k/homebrain/pull/149), [#148](https://github.com/h0nz1k/homebrain/issues/148), [#149](https://github.com/h0nz1k/homebrain/issues/149))
- Topení: Karta Doporučení pomáhá zhodnotit tepelnou ztrátu a nastavení topné křivky. ([#147](https://github.com/h0nz1k/homebrain/pull/147), [#146](https://github.com/h0nz1k/homebrain/issues/146), [#147](https://github.com/h0nz1k/homebrain/issues/147))

### Vylepšené

- Rodina: Formulář úkolu nabízí výběr data a času a přesun na další den. ([#152](https://github.com/h0nz1k/homebrain/pull/152), [#123](https://github.com/h0nz1k/homebrain/issues/123), [#152](https://github.com/h0nz1k/homebrain/issues/152))

## 0.1.0-rc.70 · 2026-11-22

### Vylepšené

- Rodina: Týdenní přehled a přenesené úkoly jsou lépe čitelné na tabletu i v kiosku. ([#142](https://github.com/h0nz1k/homebrain/pull/142), [#123](https://github.com/h0nz1k/homebrain/issues/123))

## 0.1.0-rc.69 · 2026-11-21

### Nové

- Hlídání domu: Vybrané zařízení lze trvale vyřadit z hlídání. ([#145](https://github.com/h0nz1k/homebrain/pull/145), [#128](https://github.com/h0nz1k/homebrain/issues/128))

### Opravy

- Hlídání domu: Běžné tarifní změny a krátké výkyvy vyvolávají méně planých upozornění. ([#144](https://github.com/h0nz1k/homebrain/pull/144), [#128](https://github.com/h0nz1k/homebrain/issues/128))

## 0.1.0-rc.68 · 2026-11-21

### Vylepšené

- Topení: Topení přidává týdenní útlum, stav ohřevu bazénu, cykly kompresoru a solární souhrn. ([#143](https://github.com/h0nz1k/homebrain/pull/143))

## 0.1.0-rc.67 · 2026-11-20

Rodina rozšiřuje práci s povinnostmi a Topení přidává podrobnější schéma.

### Nové

- Rodina: Detail osoby zobrazuje její povinnosti a nabízí volné úkoly k převzetí. ([#140](https://github.com/h0nz1k/homebrain/pull/140), [#123](https://github.com/h0nz1k/homebrain/issues/123))

### Vylepšené

- Rodina: Při přidávání úkolu je jasněji vidět, pro koho je určený, a lze ho naplánovat vícekrát denně. ([#139](https://github.com/h0nz1k/homebrain/pull/139), [#123](https://github.com/h0nz1k/homebrain/issues/123), [#139](https://github.com/h0nz1k/homebrain/issues/139))
- Rodina: Úkoly po termínu lze přeřadit a nepotřebné povinnosti odstranit. ([#141](https://github.com/h0nz1k/homebrain/pull/141), [#123](https://github.com/h0nz1k/homebrain/issues/123))
- Topení: Plné schéma podrobněji zobrazuje propojení jednotlivých částí topení. ([#138](https://github.com/h0nz1k/homebrain/pull/138), [#126](https://github.com/h0nz1k/homebrain/issues/126))

## 0.1.0-rc.66 · 2026-11-19

Hlídání domu sleduje obvyklé chování zařízení a upozorňuje na výpadky či neobvyklé hodnoty.

### Nové

- Hlídání domu: Hlídání domu upozorňuje na neobvyklé hodnoty a výpadky hlášení zařízení. ([#136](https://github.com/h0nz1k/homebrain/pull/136), [#128](https://github.com/h0nz1k/homebrain/issues/128))

## 0.1.0-rc.65 · 2026-11-18

Počasí spojuje historii z měření s ověřováním předpovědi srážek.

### Nové

- Počasí: Počasí přidává naměřenou historii, tlak přepočtený na hladinu moře a porovnání předpovědi srážek. ([#132](https://github.com/h0nz1k/homebrain/pull/132), [#131](https://github.com/h0nz1k/homebrain/issues/131))

## 0.1.0-rc.64 · 2026-11-18

Přidání a předání úkolů funguje i při otevření panelu přes běžné HTTP.

### Opravy

- Rodina: Úkoly lze přidávat a předávat i při otevření panelu přes běžné HTTP. ([#137](https://github.com/h0nz1k/homebrain/pull/137))

## 0.1.0-rc.63 · 2026-11-18

### Opravy

- Energie: Detail střídače se vejde i na menší obrazovku a dá se zavřít. ([#135](https://github.com/h0nz1k/homebrain/pull/135))

## 0.1.0-rc.62 · 2026-11-18

### Opravy

- Rodina: Přidání a předání úkolu opět funguje s ChoreOps. ([#134](https://github.com/h0nz1k/homebrain/pull/134))

## 0.1.0-rc.61 · 2026-11-16

### Nové

- Rodina: V Rodině lze schvalovat dětské úkoly, předávat dnešní úkoly a sledovat body. ([#124](https://github.com/h0nz1k/homebrain/pull/124), [#123](https://github.com/h0nz1k/homebrain/issues/123))

## 0.1.0-rc.60 · 2026-11-15

### Vylepšené

- Topení: Schéma v záložce Teď ukazuje hlavní toky tepla v jednodušším rozložení. ([#122](https://github.com/h0nz1k/homebrain/pull/122), [#82](https://github.com/h0nz1k/homebrain/issues/82))

## 0.1.0-rc.59 · 2026-11-14

### Nové

- Topení: Topení zobrazuje upozornění, záznam změn a stav vypnutého systému. ([#120](https://github.com/h0nz1k/homebrain/pull/120), [#120](https://github.com/h0nz1k/homebrain/issues/120))

### Opravy

- Topení: Přehled sezón ignoruje záporné přírůstky po vynulování počítadla kompresoru. ([#121](https://github.com/h0nz1k/homebrain/pull/121))

## 0.1.0-rc.58 · 2026-11-14

### Vylepšené

- Topení: Schéma ukazuje ohřev akumulační nádrže ze slunce a spotřebu tepelného čerpadla. ([#118](https://github.com/h0nz1k/homebrain/pull/118), [#82](https://github.com/h0nz1k/homebrain/issues/82))

### Opravy

- Roboti: Volba Důkladně+ už nepřepne vysávání na samotné vytírání. ([#119](https://github.com/h0nz1k/homebrain/pull/119))

## 0.1.0-rc.57 · 2026-11-14

### Opravy

- Roboti: Karta desky mopu zobrazuje pouze příslušnou část fotografie. ([#117](https://github.com/h0nz1k/homebrain/pull/117))

## 0.1.0-rc.56 · 2026-11-14

### Vylepšené

- Energie: Myčka se v přehledu toku energie zobrazuje už při odběru od 5 W. ([#116](https://github.com/h0nz1k/homebrain/pull/116))

## 0.1.0-rc.55 · 2026-11-14

### Vylepšené

- Energie: Přehled srozumitelněji vysvětluje způsob účtování spotřeby na jednotlivých fázích. ([#115](https://github.com/h0nz1k/homebrain/pull/115))

## 0.1.0-rc.54 · 2026-11-14

### Vylepšené

- Energie: Nastavení odlišuje nepřiřazené položky od přiřazených zařízení, která neposílají údaje. ([#114](https://github.com/h0nz1k/homebrain/pull/114), [#112](https://github.com/h0nz1k/homebrain/issues/112))

## 0.1.0-rc.53 · 2026-11-14

Nastavení Energie vysvětluje, odkud hodnoty pocházejí a které z nich může správce změnit.

### Nové

- Energie: Záložka Nastavení vysvětluje jednotlivé položky a ukazuje, odkud údaje pocházejí. ([#113](https://github.com/h0nz1k/homebrain/pull/113), [#112](https://github.com/h0nz1k/homebrain/issues/112))

## 0.1.0-rc.52 · 2026-11-12

### Vylepšené

- Topení: Přehled topení má upravenou grafiku a lépe čitelné popisky. ([#98](https://github.com/h0nz1k/homebrain/pull/98), [#82](https://github.com/h0nz1k/homebrain/issues/82))
- Topení: Schéma topení má nové rozmístění a popisky přímo u součástí. ([#111](https://github.com/h0nz1k/homebrain/pull/111), [#82](https://github.com/h0nz1k/homebrain/issues/82))

## 0.1.0-rc.51 · 2026-11-12

### Vylepšené

- Roboti: Fotografie robota se mění podle toho, zda je v doku, uklízí nebo hlásí závadu. ([#110](https://github.com/h0nz1k/homebrain/pull/110), [#107](https://github.com/h0nz1k/homebrain/issues/107))

## 0.1.0-rc.50 · 2026-11-11

### Vylepšené

- Energie: V grafu srovnání jsou označené měsíce s fakturou a lze otevřít detail vyúčtování. ([#96](https://github.com/h0nz1k/homebrain/pull/96))

<details>
<summary>Interní změny: 1</summary>
</details>

## 0.1.0-rc.49 · 2026-11-10

### Vylepšené

- Roboti: Místnosti mají rozlišitelné ikony a volby úklidu se pamatují. ([#95](https://github.com/h0nz1k/homebrain/pull/95), [#94](https://github.com/h0nz1k/homebrain/issues/94))

<details>
<summary>Interní změny: 1</summary>
</details>

## 0.1.0-rc.48 · 2026-11-10

### Nové

- Kuchyň: Kuchyňský tablet nabízí samostatné záložky Hudba a Vaření. ([#92](https://github.com/h0nz1k/homebrain/pull/92), [#90](https://github.com/h0nz1k/homebrain/issues/90))

### Vylepšené

- Roboti: Roboti mají další volby úklidu a zobrazují prázdnou nádrž v doku. ([#93](https://github.com/h0nz1k/homebrain/pull/93), [#94](https://github.com/h0nz1k/homebrain/issues/94))

<details>
<summary>Interní změny: 1</summary>
</details>

## 0.1.0-rc.47 · 2026-11-10

### Vylepšené

- Topení: Přehled Teď zobrazuje zásobu tepla v novém schématu. ([#89](https://github.com/h0nz1k/homebrain/pull/89), [#82](https://github.com/h0nz1k/homebrain/issues/82), [#89](https://github.com/h0nz1k/homebrain/issues/89))

<details>
<summary>Interní změny: 1</summary>
</details>

## 0.1.0-rc.46 · 2026-11-09

### Opravy

- Roboti: Názvy se při změně mapy obnovují a čitelné zůstávají i u malých místností. ([#87](https://github.com/h0nz1k/homebrain/pull/87), [#86](https://github.com/h0nz1k/homebrain/issues/86))

<details>
<summary>Interní změny: 1</summary>
</details>

## 0.1.0-rc.45 · 2026-11-09

### Vylepšené

- Topení: Schéma zvýrazňuje dostupná měření a v místnostech bez čidel nabízí postup pro jejich přidání. ([#84](https://github.com/h0nz1k/homebrain/pull/84), [#82](https://github.com/h0nz1k/homebrain/issues/82))

### Opravy

- Obecné: Pravidelné načítání údajů už nepřerušuje ostatní připojení Home Assistantu. ([#83](https://github.com/h0nz1k/homebrain/pull/83), [#28](https://github.com/h0nz1k/homebrain/issues/28))

<details>
<summary>Interní změny: 1</summary>
</details>

## 0.1.0-rc.44 · 2026-11-09

### Opravy

- Topení: Počítadla chodu, startů a spotřeby se při nahrávání historie po dávkách správně sčítají. ([#80](https://github.com/h0nz1k/homebrain/pull/80))

<details>
<summary>Interní změny: 1</summary>
</details>

## 0.1.0-rc.43 · 2026-11-09

Nový modul Topení ukazuje zjednodušené schéma a umožňuje sledovat provoz, teploty a trendy.

### Nové

- Topení: Modul Topení zobrazuje živé schéma, teploty, trendy a provozní údaje tepelného čerpadla. ([#78](https://github.com/h0nz1k/homebrain/pull/78))

<details>
<summary>Interní změny: 2</summary>
</details>

## 0.1.0-rc.42 · 2026-11-08

### Nové

- Dnes: Při pečení se na stránce Dnes a na kuchyňském tabletu zobrazí teploty ze sond MEATER. ([#74](https://github.com/h0nz1k/homebrain/pull/74))
- Recepty: Fritézu lze ovládat bez receptu v režimech Ručně, Oblíbené a Předvolby. ([#75](https://github.com/h0nz1k/homebrain/pull/75))

<details>
<summary>Interní změny: 1</summary>
</details>

## 0.1.0-rc.41 · 2026-11-08

### Nové

- Energie: Pevné a spotové nabídky elektřiny lze porovnat podle vlastní naměřené spotřeby. ([#72](https://github.com/h0nz1k/homebrain/pull/72))

<details>
<summary>Interní změny: 1</summary>
</details>

## 0.1.0-rc.40 · 2026-11-08

### Nové

- Rodina: Přehled Kdo je doma u vybraných osob ukazuje přítomnost na stránkách Dnes a Rodina i v kiosku. ([#68](https://github.com/h0nz1k/homebrain/pull/68))

### Vylepšené

- Síť: Karta zátěže Wi-Fi přehledněji ukazuje vytížení jednotlivých přístupových bodů. ([#69](https://github.com/h0nz1k/homebrain/pull/69))

<details>
<summary>Interní změny: 2</summary>
</details>

## 0.1.0-rc.39 · 2026-11-08

### Nové

- Infrastruktura: Modul Server ukazuje vytížení serveru, disků, sítě a virtuálních strojů. ([#66](https://github.com/h0nz1k/homebrain/pull/66))

<details>
<summary>Interní změny: 1</summary>
</details>

## 0.1.0-rc.38 · 2026-11-07

Přístup k hlavním panelům se řídí rolí uživatele v HomeBrainu.

### Nové

- Obecné: Panely se dospělým a dětem zobrazují podle jejich role v HomeBrainu. ([#64](https://github.com/h0nz1k/homebrain/pull/64))

<details>
<summary>Interní změny: 1</summary>
</details>

## 0.1.0-rc.37 · 2026-11-07

### Vylepšené

- Síť: Přímé čtení dat ze sítě může použít stávající účet z integrace UniFi v Home Assistantu. ([#61](https://github.com/h0nz1k/homebrain/pull/61))

<details>
<summary>Interní změny: 1</summary>
</details>

## 0.1.0-rc.36 · 2026-11-07

### Nové

- Energie: Správce může přidat fakturu za elektřinu a porovnat ji s měřením a tarifem. ([#60](https://github.com/h0nz1k/homebrain/pull/60))

<details>
<summary>Interní změny: 1</summary>
</details>

## 0.1.0-rc.35 · 2026-11-07

Panely mají jednotné zobrazení stavu akcí a kiosk se po výpadku znovu připojí.

### Vylepšené

- Obecné: Rozhraní zobrazuje jednotné chybové stavy a potvrzení akcí, kiosk se po výpadku znovu připojí. ([#56](https://github.com/h0nz1k/homebrain/pull/56))

<details>
<summary>Interní změny: 1</summary>
</details>

## 0.1.0-rc.34 · 2026-11-07

### Opravy

- Dnes: Dlaždice jídelníčku se bez Mealie nezobrazuje a lze ji skrýt i v nastavení. ([#57](https://github.com/h0nz1k/homebrain/pull/57))

<details>
<summary>Interní změny: 1</summary>
</details>

## 0.1.0-rc.33 · 2026-11-07

### Nové

- Dnes: Na stránce Dnes je vidět jídelníček z Mealie a přehled dětských povinností. ([#54](https://github.com/h0nz1k/homebrain/pull/54))

<details>
<summary>Interní změny: 1</summary>
</details>

## 0.1.0-rc.32 · 2026-11-07

Nový modul Rodina nabízí společný přehled programu, povinností a nákupů.

### Nové

- Rodina: Modul Rodina spojuje rodinný kalendář, dětské povinnosti a nákupní seznam. ([#51](https://github.com/h0nz1k/homebrain/pull/51))

<details>
<summary>Interní změny: 1</summary>
</details>

## 0.1.0-rc.31 · 2026-11-07

### Nové

- Energie: Spotřebu, výrobu a náklady lze porovnat s minulým měsícem a s loňským obdobím. ([#49](https://github.com/h0nz1k/homebrain/pull/49))

<details>
<summary>Interní změny: 1</summary>
</details>

## 0.1.0-rc.30 · 2026-11-07

### Vylepšené

- Odpady: Odpady upozorní na konec svozového kalendáře a u neznámého termínu ukážou odpovídající stav. ([#48](https://github.com/h0nz1k/homebrain/pull/48))

<details>
<summary>Interní změny: 1</summary>
</details>

## 0.1.0-rc.29 · 2026-11-07

### Nové

- Síť: Volitelné přímé čtení z UniFi zpřesňuje údaje o portech, rychlosti a síle signálu. ([#46](https://github.com/h0nz1k/homebrain/pull/46))

<details>
<summary>Interní změny: 1</summary>
</details>

## 0.1.0-rc.28 · 2026-11-07

### Vylepšené

- Síť: Seznam a mapa sítě zobrazují i klienty, kteří v Home Assistantu nemají vlastní záznam zařízení. ([#44](https://github.com/h0nz1k/homebrain/pull/44))

<details>
<summary>Interní změny: 1</summary>
</details>

## 0.1.0-rc.27 · 2026-11-07

### Nové

- Síť: Mapa sítě ukazuje propojení internetové brány, přepínačů, přístupových bodů a zařízení. ([#42](https://github.com/h0nz1k/homebrain/pull/42))

<details>
<summary>Interní změny: 1</summary>
</details>

## 0.1.0-rc.26 · 2026-11-06

Nový modul Síť ukazuje stav připojení, vytížení Wi-Fi a připojená zařízení.

### Nové

- Síť: Modul Síť ukazuje stav připojení, zátěž Wi-Fi a QR kód pro hosty. ([#40](https://github.com/h0nz1k/homebrain/pull/40))

### Vylepšené

- Roboti: Robot se při nastavování přiřazuje k patru podle údajů v Home Assistantu. ([#39](https://github.com/h0nz1k/homebrain/pull/39), [#21](https://github.com/h0nz1k/homebrain/issues/21), [#38](https://github.com/h0nz1k/homebrain/issues/38))

<details>
<summary>Interní změny: 1</summary>
</details>

## 0.1.0-rc.25 · 2026-11-06

### Vylepšené

- Roboti: Údržba seskupuje díly robota a doku a řadí je podle naléhavosti. ([#35](https://github.com/h0nz1k/homebrain/pull/35))

<details>
<summary>Interní změny: 1</summary>
</details>

## 0.1.0-rc.24 · 2026-11-06

### Nové

- Roboti: Robot si pamatuje výchozí nastavení úklidu a umožňuje spustit uloženou předvolbu jedním klepnutím. ([#33](https://github.com/h0nz1k/homebrain/pull/33))
- Roboti: Úklid lze naplánovat na vybrané dny a časy. ([#34](https://github.com/h0nz1k/homebrain/pull/34))

<details>
<summary>Interní změny: 1</summary>
</details>

## 0.1.0-rc.23 · 2026-11-06

Moduly běží samostatně, takže chyba jednoho modulu nevyřadí zbytek panelu.

<details>
<summary>Interní změny: 3</summary>
</details>

## 0.1.0-rc.22 · 2026-11-06

### Nové

- Roboti: Položky údržby mají české návody s fotografiemi a videi a umožňují vynulovat počítadlo. ([#23](https://github.com/h0nz1k/homebrain/pull/23))

<details>
<summary>Interní změny: 1</summary>
</details>

## 0.1.0-rc.21 · 2026-11-06

### Vylepšené

- Recepty: Karta fritézy zřetelněji ukazuje průběh přípravy, stav a název programu. ([#17](https://github.com/h0nz1k/homebrain/pull/17))

### Opravy

- Roboti: Přepínač Trasa funguje a orientaci mapy lze upravit v nastavení robota. ([#22](https://github.com/h0nz1k/homebrain/pull/22), [#20](https://github.com/h0nz1k/homebrain/issues/20))

<details>
<summary>Interní změny: 1</summary>
</details>

## 0.1.0-rc.20 · 2026-11-06

Nový modul Roboti spojuje stav vysavače, údržbu a mapu úklidu, Recepty doplňují minutky a živý stav fritézy.

### Nové

- Recepty: Živá karta fritézy v Receptech i na stránce Dnes ukazuje průběh přípravy. ([#14](https://github.com/h0nz1k/homebrain/pull/14))
- Recepty: V Receptech jsou kuchyňské minutky a průvodce přípravou vajec. ([#16](https://github.com/h0nz1k/homebrain/pull/16))
- Roboti: Modul Roboti zobrazuje stav vysavačů, údržbu a místnosti a umožňuje spustit úklid. ([#1](https://github.com/h0nz1k/homebrain/pull/1))
- Roboti: V mapě místností se plynule ukazuje, kudy robot právě jede. ([#2](https://github.com/h0nz1k/homebrain/pull/2))

### Vylepšené

- Přístup: Průvodce zápisem do snímače ukazuje aktuální krok, nápovědu a zbývající čas. ([#15](https://github.com/h0nz1k/homebrain/pull/15))
- Roboti: Karta robota může použít vlastní fotografii přidanou v Home Assistantu. ([#18](https://github.com/h0nz1k/homebrain/pull/18))

<details>
<summary>Interní změny: 1</summary>
</details>

## 0.1.0-rc.19 · 2026-11-05

Energie zobrazuje skutečné náklady i úsporu a Přístup sjednocuje záznamy o vstupu.

### Nové

- Energie: Přehled ukazuje skutečné náklady podle tarifu a úsporu díky výrobě elektřiny a baterii. ([#10](https://github.com/h0nz1k/homebrain/pull/10))

### Vylepšené

- Přístup: Přístup synchronizuje zápisy provedené mimo panel a sdružuje historii vstupů a stav zámku. ([#12](https://github.com/h0nz1k/homebrain/pull/12))

### Opravy

- Obecné: Dialogy se vejdou na obrazovku telefonu a posun stránky už neprosvítá přes horní lištu. ([#11](https://github.com/h0nz1k/homebrain/pull/11))

<details>
<summary>Interní změny: 2</summary>
</details>

## 0.1.0-rc.18 · 2026-11-05

### Opravy

- Obecné: Záložky Přístupu správně reagují na tlačítko Zpět a souhrn Energie zohledňuje nabíjení baterie ze sítě. ([#8](https://github.com/h0nz1k/homebrain/pull/8))

<details>
<summary>Interní změny: 1</summary>
</details>

## 0.1.0-rc.17 · 2026-11-05

První veřejné vydání přidává modul Přístup a přepracovaný přehled toku energie.

### Nové

- Přístup: V modulu Přístup lze spravovat uživatele a projít zápisem nebo zkouškou snímače ruky. ([#3](https://github.com/h0nz1k/homebrain/pull/3))

### Vylepšené

- Energie: Přehled toků zobrazuje jednu čáru pro každý zdroj a směr a hodnoty přímo u uzlů. ([#4](https://github.com/h0nz1k/homebrain/pull/4))

<details>
<summary>Interní změny: 2</summary>
</details>

## 0.1.0-rc.16 · 2026-11-05

## 0.1.0-rc.15 · 2026-11-04

## 0.1.0-rc.14 · 2026-11-04

## 0.1.0-rc.13 · 2026-11-04

## 0.1.0-rc.12 · 2026-11-03

## 0.1.0-rc.11 · 2026-11-03

## 0.1.0-rc.10 · 2026-11-02

## 0.1.0-rc.9 · 2026-11-02

## 0.1.0-rc.8 · 2026-11-02

## 0.1.0-rc.7 · 2026-11-01

## 0.1.0-rc.6 · 2026-11-01

## 0.1.0-rc.5 · 2026-11-01

## 0.1.0-rc.4 · 2026-11-01

## 0.1.0-rc.3 · 2026-11-01

## 0.1.0-rc.2 · 2026-11-01

## 0.1.0-rc.1 · 2026-10-31
