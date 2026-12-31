# CI: pravidla

Repo je veřejné → standardní GitHub-hosted runnery jsou zdarma. CI proto ověřuje **i koncepty (draft)
PR** a slouží jako hlavní ověření pro agenty: lokálně jen rychlé kontroly dotčeného modulu, pak push
a čekání na CI (viz `AGENTS.md`). Stále platí: nespouštět nic, co změna nemůže ovlivnit, a kdykoli si
gate není jistý, spustí víc, ne míň.

## Workflowy

| Workflow | Kdy | Co |
|---|---|---|
| `ci.yml` | PR (i draft), push na `main` | `gate` (cesty + gitleaks + reuse) → souběžně `js` (lint/typecheck/vitest/build), `python`, `e2e (k/n)` → `ci-ok` (souhrnný verdikt) |
| `nightly.yml` | týdně (po 03:23 UTC) + ručně | gitleaks celé historie, **celé** e2e na všech projektech (vč. `tablet`), python s nejnovějšími HA deps |
| `release.yml` | tag `v*` | build + balíček; testy jen když CI daný commit neověřilo |

## Gate (`scripts/ci/gate.sh`, job `gate`)

Krátký job (~10 s): rozhodne, které joby běží, a pustí gitleaks. `js`, `python` a `e2e` pak běží
**souběžně** (žádný nečeká na jiný), takže verdikt přijde za čas nejdelšího z nich.

1. **Draft i ready PR** se ověřují stejně. Událost `ready_for_review` CI nespouští – stejný commit už
   ověřil běh konceptu. (Když byl běh zrušený, pomůže `gh run rerun <id>` nebo další push.)
2. **Pull request** → mapování změněných souborů (merge commit vs. base) přes `scripts/ci/changes.sh`.
   Do logu zapíše `HB_TESTED tree=<strom merge commitu> base=<base>` — z toho čte push na `main`.
3. **Push na `main`** → *reuse ověřeného výsledku*: sada se přeskočí, právě když
   - commit je `merge_commit_sha` mergnutého PR z tohoto repa (ne fork),
   - merge nemění `.github/` ani `scripts/ci/`,
   - existuje **zelený** PR běh pro finální head PR, jehož log jobu `gate` obsahuje
     `HB_TESTED` se **stejným stromem** (tree SHA) a **stejnou base** (`github.event.before`).
   Stejný strom na stejné base = bit po bitu stejný kód, který už prošel. Jinak (base se mezitím
   pohnula, API selže, log chybí…) se spustí normální sada podle změněných cest.
4. Push bez použitelného `before` nebo jiná událost → všechno.

Proč ne jednodušší „na main jen secrets + build“: nechytí sémantický konflikt dvou PR testovaných
proti staré base. Reuse s kontrolou base je levný a v tom případě sadu spustí.
Běhy na `main` se proto už navzájem neruší (`cancel-in-progress` jen pro PR).

## Mapování cest (`scripts/ci/changes.sh`)

| Změna | js | python | e2e |
|---|---|---|---|
| `*.md`, `docs/**`, `LICENSE`, `renovate.json`, issue šablony | – | – | – |
| obrázky mimo `apps/ modules/ packages/ custom_components/ tests/ scripts/ ha-test/` | – | – | – |
| `nightly.yml`, `release.yml` | – | – | – |
| `ci.yml`, `scripts/ci/**` | ✓ | ✓ | vše |
| `custom_components/homebrain/panels.json` (kontrakt panelů → `ha-client`, `routing.spec.ts`) | ✓ | ✓ | vše |
| `custom_components/homebrain/coffee/**` | – | ✓ | `coffee*.spec.ts` + `shell` + `back-navigation` |
| `modules/family/**` (Nákupy sdílí formátování z Rodiny) | ✓ | – | `family*.spec.ts` + `shopping*.spec.ts` + `shell` |
| `*.py`, `custom_components/**`, `tests/python/**`, `requirements-test.txt`, `pyproject.toml` | – | ✓ | – |
| `.githooks/**`, `scripts/install-hooks.sh`, `scripts/codemap*` (testy: `test_githooks.py`, `test_codemap.py`) | – | ✓ | – |
| `*.test.ts(x)`, `__tests__/`, `vitest*.ts` | ✓ | – | – |
| `tests/e2e/<x>.spec.ts` | ✓ | – | ten spec |
| `modules/<x>/**` | ✓ | – | `<x>*.spec.ts` + `shell` (+ viz níže) |
| `scripts/waste/**` | ✓ | – | `waste*.spec.ts` |
| `apps/**`, `packages/**`, ostatní `tests/e2e/**`, `playwright.config.ts`, `package.json`, lockfile, `pnpm-workspace.yaml`, `tsconfig*.json`, `.nvmrc` | ✓ | – | vše |
| cokoli jiného | ✓ | – | – |

Moduly navíc: producenti signálů (`energy health weather wine waste today anomaly`) → `today*.spec.ts`;
`today` → `anomaly*.spec.ts` (karta Hlídání domu na Dnes a kiosku);
`energy health wine coffee today` → `back-navigation.spec.ts`; `waste` → `toast.spec.ts`.
Nový modul bez vlastního specu dostane aspoň `shell.spec.ts`. **Přidáváte-li spec, který testuje
jiný modul než jeho prefix, doplňte mapování v `changes.sh` i zde.**

Ověření lokálně: `printf 'modules/wine/src/x.ts\n' | bash scripts/ci/changes.sh`.
Mapování hlídá `tests/python/test_ci_changes.py`.

## Python job

Kromě Pythonu má i `node` (`.nvmrc`, `pnpm install`, ~2 s s cache) a `gitleaks` (`gitleaks.sh
--install-only`, stejná verze a kontrola checksumu jako v `gate`): testy git hooků (`test_githooks.py`)
a TS části codemapu (`test_codemap.py`) je potřebují a bez nich by se tiše přeskočily. Pytest běží
s `-rs`, důvody přeskočení jsou v logu.

## E2E

- PR/main: projekty `desktop` + `mobile-s21`, `--workers=$(nproc)` (4 vCPU). `tablet` a celá sada
  na všech projektech běží v nightly.
- **Sharding** (`playwright --shard k/n`, matice `e2e (k/n)`): celá sada → 8 shardů, zúžený seznam
  ≥ 6 speců → 2, jinak 1. Počet určuje gate (`e2e_shards`). Playwright dělí podle počtu testů
  v pořadí souborů a pomalé snímkové specy (`server`…`wine`) jsou na konci: při 4 shardech poslední
  narazil na limit 15 min (#294), při 8 má ~11 min. Shardy nejsou `fail-fast`, aby bylo vidět
  všechna selhání.
- Při selhání se nahraje artefakt `playwright-report-<k>` (HTML report + traces z `test-results/`,
  retence 7 dní): `gh run download <id> -n playwright-report-<k>`.
- Cache: pnpm store (`setup-node cache: pnpm`). Prohlížeče a systémové knihovny nese obraz
  Playwright (viz níže), nic se neinstaluje.

## Kontejner Playwright, limity kroků, ci-ok

Proč (#202): za 45 běhů `ci.yml` (115 e2e shardů) trvaly samotné testy medián 5,6 min, max. 7,6 min
na shard a shardy byly vyvážené. Dva shardy ale ztratily 13–14 min v `playwright install-deps
chromium` (apt z pomalého zrcadla `azure.archive.ubuntu.com`) a jeden zrušil 20min limit jobu.
`main` nemá povinné checky, takže zrušený shard vedle zeleného `gate` snadno zapadl.

- **Obraz:** `e2e` v `ci.yml` a `e2e-full` v `nightly.yml` běží v kontejneru
  `mcr.microsoft.com/playwright:v<verze>-noble@sha256:…` (prohlížeče + závislosti uvnitř, bez apt).
  `ha-compat` zůstává na runneru (docker compose, HA na `127.0.0.1`) a spouští v tomtéž obrazu jen
  Playwright přes `docker run --network host` (`PW_IMAGE`). Kontejner běží jako root (výchozí
  v obrazu); Chromium žádné extra přepínače nepotřebuje, `--ipc=host` kvůli `/dev/shm`.
  `setup-node` (`.nvmrc`) a cache pnpm fungují i v kontejneru.
- **Kontrola verze:** hned po `pnpm install` krok `Playwright image matches lockfile`
  (`scripts/ci/check-playwright-image.sh`) porovná `driverVersion` z `/ms-playwright/.docker-info`
  s `playwright --version`; při neshodě job hned spadne s jasnou hláškou.
- **Synchronizace:** `tests/python/test_ci_playwright_image.py` (job `python`) hlídá, že všechny
  odkazy na obraz v `ci.yml` a `nightly.yml` mají tag `v<verze @playwright/test z pnpm-lock.yaml>-noble`,
  digest `sha256` a jsou totožné. Renovate je seskupuje (`groupName: playwright` v `renovate.json`).
- **Limity kroků:** setup kroky mají malé `timeout-minutes` (checkout/pnpm/node 3–4, install 6,
  build 6), Playwright 15 (nightly celá sada 30); limit jobu ≥ jejich součet pro podstatné kroky
  (`e2e` 30 min). Zaseknutý krok tak spadne sám a srozumitelně, ne až na limitu jobu.
- **`ci-ok`:** poslední job `ci.yml` (`needs: [gate, js, python, e2e]`, `if: always()`). Projde jen
  když `gate` je `success` a ostatní `success` nebo `skipped`; vypíše řádek za každý job. **Tento
  check má být povinný v ochraně větve `main`** (nastavuje vlastník).

Zvednutí Playwright (vždy najednou v jednom PR):

1. `pnpm up -r @playwright/test@<verze>` → `pnpm-lock.yaml`.
2. Ověřit, že tag existuje: `curl -s https://mcr.microsoft.com/v2/playwright/tags/list`
   (hledat `v<verze>-noble`).
3. Digest multi-arch indexu: `docker buildx imagetools inspect mcr.microsoft.com/playwright:v<verze>-noble`
   (řádek `Digest:`), bez Dockeru `curl -sI -H 'Accept: application/vnd.oci.image.index.v1+json'
   https://mcr.microsoft.com/v2/playwright/manifests/v<verze>-noble` → `docker-content-digest`.
4. Nahradit `tag@digest` ve všech třech místech (`ci.yml` `e2e`, `nightly.yml` `PW_IMAGE` a
   `e2e-full`) a pustit `pytest tests/python/test_ci_playwright_image.py`.

## Secret scan

- PR: commity `base..head` PR; push: `before..after`; nightly + push bez `before`: celá historie (`--all`).

## Release

`scripts/ci/ci-passed.sh` najde CI push běh pro tagovaný commit (čeká max. 3 min, pokud ještě běží).
Testy (lint, typecheck, vitest, pytest) se přeskočí jen když běh skončil `success` a buď proběhly
kroky `Unit tests (vitest)` i `Python tests (pytest)`, nebo krok `Reuse verified PR result`.
Jinak je release spustí sám. Build, kontrola velikosti bundlu a balíček běží vždy.

## Názvy, na které se kód odkazuje

Job `gate` (dřív `js`; `gate.sh` přijímá oba kvůli starším běhům), kroky `Unit tests (vitest)`, `Python tests (pytest)`, `Reuse verified PR result` a řádek
`HB_TESTED` čtou `gate.sh` / `ci-passed.sh` přes API. Při přejmenování upravte oba skripty.
