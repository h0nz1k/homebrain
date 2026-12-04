#!/usr/bin/env bash
# Fails fast when the Playwright Docker image does not match @playwright/test from the lockfile
# (issue #202). Runs inside mcr.microsoft.com/playwright after `pnpm install`, before build/tests:
# a mismatch would otherwise surface minutes later as "Executable doesn't exist" or missing libs.
# Only compares versions; the pin itself (tag + digest) lives in ci.yml / nightly.yml and is kept
# in sync with pnpm-lock.yaml by tests/python/test_ci_playwright_image.py.
set -euo pipefail
info=/ms-playwright/.docker-info # written by `playwright-core mark-docker-image` in the image
if [ ! -r "$info" ]; then
  echo "::error::Neběží v obrazu mcr.microsoft.com/playwright ($info chybí). Viz docs/ci.md."
  exit 1
fi
image=$(node -e 'process.stdout.write(JSON.parse(require("fs").readFileSync(process.argv[1], "utf8")).driverVersion)' "$info")
# node_modules/.bin works without pnpm (ha-compat runs this via plain `docker run`).
lock=$(node_modules/.bin/playwright --version | awk '{print $2}')
if [ "$image" != "$lock" ]; then
  echo "::error::Obraz Playwright je $image, ale pnpm-lock.yaml má @playwright/test $lock." \
    "Zvedněte tag i digest obrazu v .github/workflows/ci.yml a nightly.yml (docs/ci.md)."
  exit 1
fi
echo "Playwright $lock: image and lockfile match."
