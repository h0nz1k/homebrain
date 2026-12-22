# Infrastruktura

Modul se dříve jmenoval Server. Adresa panelu (`/homebrain-server`), id modulu
`server` a uložené volby se nezměnily.

## Cloudové zálohy (Google Drive)

Pro každý účet integrace Google Drive v Home Assistantu má modul kartu s obsazeným místem
a stavem záloh Home Assistantu: poslední automatická záloha, její velikost, šifrování, počet
kopií a termín další zálohy. Stará, chybějící nebo nešifrovaná záloha a docházející místo se
objeví i v souhrnu modulu. Karta je jen pro čtení a e-mail účtu se do prohlížeče neposílá.
Pravidla a datový kontrakt: [server-cloud.md](../requirements/server-cloud.md).

## Tiskárna

Modul Infrastruktura má kartu pro každou tiskárnu přidanou do integrace IPP v Home Assistantu.
Zařízení a jeho senzory hledá automaticky v registrech Home Assistantu. Kartu mohou zobrazit správci.

Karta ukazuje stav tisku, zprávu tiskárny a hladiny náplní. Značka na pruhu ukazuje dolní
práh hlášený tiskárnou. Při dosažení prahu nebo poklesu pod něj se varování objeví v kartě
i v souhrnu modulu Infrastruktura. Chybějící hladinu nebo práh modul nepoužije pro varování.

Pokud tiskárna poskytuje počítadla otisků, karta zobrazuje celkový, černobílý a barevný počet.
Počty za 7 a 30 dní se počítají z hodinových statistik recorderu. Recorder zohledňuje reset
počítadla. Hodnoty se zobrazí, až je k dispozici výchozí vzorek pro příslušné období.
Trend náplní používá hodinové průměry za posledních 30 dní.

Podrobnosti obsahují model, poslední čtyři znaky sériového čísla, informace a firmware
tiskárny, formáty a samotný hostitelský název či adresu tisku. Doba běhu se zobrazí po
povolení senzoru doby běhu v Home Assistantu.

V přehledu Zařízení ukazuje dlaždice tiskárny stav a nejnižší známou hladinu náplně.
Kliknutím na dlaždici přejdete na kartu tiskárny.

Mapování entit vychází ze [senzorů IPP v Home Assistant Core 2026.12.0](https://github.com/home-assistant/core/blob/2026.12.0/homeassistant/components/ipp/sensor.py).
