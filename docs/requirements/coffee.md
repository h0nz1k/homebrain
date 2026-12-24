# Káva

[Katalog káv a balení v HomeBrainu (issue #263)](https://github.com/h0nz1k/homebrain/issues/263)

## Katalog a zásoba

- **KÁV-001** Panel Káva (`homebrain-kava`) je určen pro vlastníka a dospělé. Vyhledává v katalogu a filtruje zásobu, oblíbené, formu, trvanlivost a balení bez data. Archiv je dostupný přes filtr. Řadit lze také podle názvu, hodnocení, intenzity (neuvedená na konci) a posledního nákupu.
- **KÁV-002** Druh kávy má název, vlastní popis, údaje z etikety, volitelnou fotku a jedno hodnocení domácnosti od 0 do 5 po půlhvězdách s poznámkou. Neznámé údaje se ukládají jako prázdné.
- **KÁV-003** Každé fyzické balení má vlastní datum, hmotnost, cenu a prodejce. Počet přidaných balení určuje počet řádků vytvořených najednou v jedné transakci. Otevření a dopití pracuje s balením jako celkem.
- **KÁV-004** Zavřené balení lze otevřít nebo rovnou dopít. Otevřené balení lze dopít. Poslední změnu stavu lze vrátit, údaje lze upravit a omylem přidané balení smazat. Datum otevření může být nejvýše tak pozdní jako datum dopití. Výchozí den používá časové pásmo Europe/Prague.
- **KÁV-005** Z historie balení lze dohledat ceny. Cena za 100 g se zobrazuje při známé ceně a hmotnosti.

## Trvanlivost

- **KÁV-006** Minimální trvanlivost je volitelná a lze ji doplnit z karty i z detailu. Lze zadat den ve tvaru DD.MM.RRRR nebo měsíc ve tvaru MM/RRRR; příklad formátu zůstává pod polem i při psaní. Měsíc platí do svého posledního dne včetně. List říká, které balení se upravuje (stav, hmotnost, datum nákupu). Má-li káva víc nedopitých balení bez data, lze stejné datum uložit všem; každé balení je samostatný zápis a při částečném selhání list zůstane otevřený s počtem uložených.
- **KÁV-007** „Po datu“ znamená datum v minulosti. „Brzy vyprší“ označuje dnešek až 60 kalendářních dní do data. „Datum chybí“ označuje balení bez zadaného data. Chybí-li datum jen některým nedopitým balením kávy, karta uvádí jejich počet. Po více než 30 dnech od otevření se zobrazuje počet dní od otevření.
- **KÁV-008** „Vypít dřív“ vybírá nejdřív balení po datu, poté balení s blížícím se datem, otevřená podle stáří otevření, ostatní podle data a balení bez data. U druhu rozhoduje první nedopité balení v tomto pořadí. Přehled u první kávy uvádí důvod (datum trvanlivosti nebo otevření). Upozornění jsou součástí katalogu a nevytvářejí notifikace.

## Přidání a data

- **KÁV-009** Kávu lze zadat ručně. EAN lze opsat nebo načíst z fotografie kódu. Open Food Facts, veřejná produktová stránka a čtení etikety přes AI Task mohou navrhnout údaje k potvrzení. AI Task zpracuje vybranou etiketu, pokud má dostupnou podporu příloh. Při shodném EAN nebo stejné značce a názvu katalog nabídne přidání balení.
- **KÁV-010** WebSocket příkazy `homebrain/coffee/*` používají serverovou kontrolu rolí. Zápisy používají `source_operation_id` a vlastní SQLite databázi, události jsou pouze přidávané. Náhled a plná fotka jsou podepsané samostatně. Káva nevytváří kartu v Dnes a není dostupná v kuchyňském kiosku.

## Chuťový profil

- **KÁV-011** Druh kávy má jeden společný profil s volitelnou intenzitou, kyselostí, hořkostí, plností a sladkostí od 1 do 5 po půlbodech, pražením po celých bodech, chuťovými tóny a zdrojem profilu. Karta v katalogu ukazuje pod názvem, pražírnou a hodnocením a nad zásobou blok se čtyřmi stupnicemi v pevném pořadí Síla (`intensity`), Hořkost, Kyselost, Sladkost: ikona, slovo, pět teček (půlbod = půl tečky) a číslo s desetinnou čárkou. Chybějící hodnota má místo teček pomlčku a řádek zůstává; když chybí všechny čtyři, blok se nezobrazí. Čtečka slyší „Síla 4 z 5“ nebo „Hořkost neuvedena“, tlačítko karty se dál jmenuje názvem kávy. Detail používá stejnou stupnici se stejnými ikonami a pořadím, za nimi Plnost a Pražení, a zobrazuje jen uvedené hodnoty. Uživatel vidí všude „Síla“, ne „Intenzita“. Etiketa i produktová stránka mohou navrhnout pouze hodnoty výslovně uvedené na stupnici do pěti.

## Hodnocení

- **KÁV-013** Hodnocení zobrazují a zadávají jen sdílené `Rating` a `RatingInput` z `@homebrain/ui`, stejně jako ve Vinotéce (#273). Karta v katalogu má pět hvězd na vlastním řádku, detail sekci „Hodnocení“. Klepnutí na hvězdu uloží hned jen `rating` (stejné hlášky jako víno: „Hodnocení uloženo: 4 z 5“, „Hodnocení smazáno“); poznámka má vlastní pole a tlačítko „Uložit poznámku“ a posílá jen `note`. Uložení hvězd nesmaže rozepsanou poznámku, chyba se ukáže a hvězdy se vrátí na uloženou hodnotu. Uložená hodnota 0 se zobrazí a jde smazat. Role jen pro čtení vidí hvězdy a poznámku bez ovládání.

## Fotografie

- **KÁV-012** Home Assistant stáhne variantu produktové fotografie s nejvyšším rozlišením, která projde limity stahování a zpracování. Před uložením lze potvrdit náhled s rozměry v pixelech. Katalog používá náhled, detail a přiblížení plnou kopii do 2000 px. U produktové fotografie se ukládá zdrojová adresa a bílé pozadí splývá s plochou karty. Vlastní snímek má tlumené pozadí odvozené z fotografie.

## Kávovar

- **KÁV-014** ([#278](https://github.com/h0nz1k/homebrain/issues/278)) Nad katalogem je výchozí sbalený sdílený pruh `DisclosureStrip` s ikonou `coffee-maker` a slovním stavem. Z existující vazby `energy_appliance_coffee_maker_power` přepočítá W/kW a ukáže „Vypnutý“ pod 1 W, „Zapnutý“ od 1 W a „Pracuje“ od 15 W. Při poklesu do pohotovosti zůstává stav „Pracuje“ 30 s, při vypnutí skončí ihned. Po načtení platí okamžitý stav. Nedostupná či neplatná hodnota znamená „Stav neznámý“, stálá hodnota je platná bez ohledu na stáří. Bez vazby pruh chybí. Rozbalení ukáže aktuální příkon, denní spotřebu podle dostupných statistik Energie a vysvětlení, že „Pracuje“ zahrnuje i nahřívání nebo proplach. Pruh slouží pouze ke čtení.

## Ověření

Syntetický stav kávovaru nastaví `?coffeeMaker=off|idle|running|unknown|unbound`.

Dev panel s parametrem `?coffee=empty` ukáže prázdný katalog, `?coffee=error` zobrazí chybu načtení. Výchozí katalog používá syntetická data vztažená k pevnému dni a zahrnuje balení s rozdílnými cenami a trvanlivostí, bez data, dlouho otevřené, dopité a archivované.
