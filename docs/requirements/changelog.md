# Co je nového

Panel HomeBrain nabízí přehled vydání na adrese `/homebrain-dnes/changelog`. Odkaz v navigaci zobrazuje nainstalovanou verzi. Pro novou verzi přidá odznak **Nové**, který po otevření stránky na daném prohlížeči zmizí. Odkaz i stránka jsou dostupné v běžném panelu včetně uživatelů bez oprávnění správce. Režimy kiosku je skryjí.

Každé vydání má číslo, datum v češtině a volitelný souhrn. Nainstalovaná verze je označená štítkem. Řádky změn ukazují typ a modul s textovými štítky a odkazují na veřejný PR a související issues v novém okně.

Vyhledávání reaguje při psaní, ignoruje velikost písmen a diakritiku a zvýrazní shody v textu, souhrnu, modulu a číslech odkazů. Podporuje běžné skloňování koncového samohláskového tvaru, například `chladnicka` a „chladničky“. Filtry lze kombinovat podle typu, modulu a měsíce vydání. Přepínač **Zobrazit interní** přidává interní položky včetně nevydaných. URL používá parametry `q`, `type`, `module`, `period` a `internal`. Odkaz lze sdílet a prohlížeč umí vrátit předchozí výběr.

Ve výchozím stavu je vidět deset posledních verzí. Starší se zobrazí po aktivaci tlačítka. Při hledání nebo výběru filtru stránka rovnou zobrazí všechny odpovídající verze. Počet změn se průběžně aktualizuje. Prázdný výsledek má tlačítko **Zrušit filtry**.

Stránka funguje na telefonu, tabletu i desktopu ve světlém a tmavém tématu. Ovládací prvky mají dotykovou plochu alespoň 44 px. Historie se načítá z `changelog.json` vedle sestaveného panelu. Prohlížení a filtrování změn funguje bez přístupu ke GitHubu.
