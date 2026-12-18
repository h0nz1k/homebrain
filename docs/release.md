# Vydávání HomeBrain

Vydání připravuje vlastník. HomeBrain používá kalendářní verze `YYYY.M.N`, kde je měsíc bez úvodní nuly a pořadí stabilních vydání v každém měsíci začíná nulou. Po `2026.12.0` následuje `2026.12.1`, v lednu pak `2027.1.0`. Značka má prefix `v`, například `v2026.12.0`. Kandidáti mají koncovku `-rc.N` od jedničky a sdílejí základní číslo s připravovaným stabilním vydáním. Historické značky `v0.1.0-rc.N` zůstávají v historii.

## Zdroj poznámek k vydání

`changelog/releases.json` obsahuje pole `releases` ve vzestupném pořadí verzí a objekt `unreleased` s polem `entries`. Každé vydání má `version` bez prefixu, `tag`, `date` ve formátu `YYYY-MM-DD` (datum tagu v UTC), příznak `prerelease`, volitelný český odstavec `summary` a pole `entries`. Položka má tato pole.

| Pole | Obsah |
| --- | --- |
| `type` | `new`, `improved`, `fixed` nebo `internal` |
| `module` | ID modulu panelu nebo `general` |
| `text` | Jedna česká věta určená uživatelům |
| `pr` | Číslo PR v repozitáři HomeBrain |
| `issues` | Pole čísel souvisejících issues, případně prázdné pole |

`pnpm changelog:build` offline přegeneruje `CHANGELOG.md` a statická data panelu. `pnpm changelog:check` v CI kontroluje zápisy, aktuálnost Markdownu a shodu manifestu s nejnovějším vydáním. Stránka v panelu čte data ze sestaveného integračního balíčku.

Starší historii sestavuje jednorázový skript `node scripts/changelog/backfill.mjs`. Z místních tagů rc.1 až rc.16 používá jen verze a data: veřejný repozitář začíná rc.17 a v dřívější historii se čísla PR překrývají s veřejnými čísly. Veřejná metadata skript čte přes `gh api` a zachovává už upravené texty.

## Příprava vydání

1. Vyber rozsah commitů od poslední vydané značky do plánované revize. Při výběrovém vydání nejprve založ větev od předchozího tagu a přenes vybrané squash commity. Příslušnost PR k vydání se určuje podle koncovky `(#123)` v historii této větve.
2. Na aktuálním `main` vytvoř přípravnou větev. Spusť například `pnpm changelog:release 2026.12.0 --from v0.1.0-rc.96 --to release-candidate --summary 'Český souhrn vydání.'`. Výchozí hranice jsou nejnovější tag ve zdrojových datech a `HEAD`. Příkaz načte řádky PR přes `gh api`, přesune vydané položky ze sekce Nevydáno, upraví manifest a sestaví Markdown i data. Pro běh bez sítě doplň položky do `unreleased.entries` nebo použij `--offline --entries soubor.json` s polem ručně připravených záznamů.
3. Zkontroluj texty, odkazy a datum připravované značky. Pro pozdější vydání uprav datum a spusť znovu `pnpm changelog:build`. Doplň souhrn o případné nekompatibilní změny.
4. Připrav PR s daty, Markdownem a manifestem. Po zeleném CI a schválení jej vlastník mergne do `main`. Pro výběrové vydání přenes přípravný commit na release větev. Na ní vyřeš případné konflikty podle seznamu vydaných PR, přegeneruj Markdown a spusť `pnpm changelog:check`.
5. Vlastník označí přesně ověřený commit anotovaným tagem a odešle tento tag na GitHub.

```bash
git tag -a v2026.12.0 -m "HomeBrain v2026.12.0" <ověřený-commit>
git push origin v2026.12.0
```

## Workflow a kontrola balíčku

Workflow **Release** na tagu ověří CI nebo spustí jeho kontroly, sestaví integraci a ověří shodu tagu s manifestem. Připojí `homebrain.zip` a `homebrain.zip.sha256`. Poznámky k vydání vygeneruje z dat pro tag. U historické značky bez záznamu použije automatické poznámky GitHubu. Značky s příponou předběžné verze publikuje jako pre-release.

Suchý běh na testovacím stroji:

```bash
pnpm install --frozen-lockfile
pnpm --filter '@homebrain/panel^...' build
pnpm changelog:check
pnpm build
pnpm build:integration
pnpm package:release v2026.12.0
python3 -m zipfile -l dist-release/homebrain.zip
```

V archivu musí být `manifest.json`, `frontend/homebrain-panel.js` a `frontend/changelog.json`. Na GitHubu ověř titul, oba soubory a označení předběžného vydání tam, kde je očekávané. Před instalací lze kontrolní součet ověřit příkazem `sha256sum -c homebrain.zip.sha256`.

## Instalace, aktualizace a návrat

Vlastník přidá veřejný repozitář HomeBrain do HACS jako **Integration**, stáhne požadovanou verzi a restartuje Home Assistant. Předběžná vydání vyžadují zapnuté beta verze v HACS. Po první instalaci přidá integraci v **Nastavení → Zařízení a služby** a otevře panel HomeBrain.

Před aktualizací vytvoř zálohu Home Assistantu včetně konfigurace. Nejprve ověř nové vydání na testovací instanci a po instalaci zkontroluj verzi, načtení panelu a zachování vazeb. Pro rollback vyber předchozí verzi přes **HACS → HomeBrain → Redownload** a restartuj Home Assistant. Pokud návrat nestačí, obnov konfiguraci ze zálohy. Migrace integračního úložiště podporují návrat o jednu verzi. Výsledek jednorázového testu návratu mezi historickými RC patří do komentáře issue #10.
