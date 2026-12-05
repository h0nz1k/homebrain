"""Playwright Docker image in CI workflows == @playwright/test in pnpm-lock.yaml (issue #202).

The e2e jobs run in ``mcr.microsoft.com/playwright`` instead of installing browsers + apt deps.
A Playwright bump without an image bump (or vice versa) would only break at runtime in CI, so this
fails it early, also in the python job. Checks the text of the workflows only; whether the digest
really belongs to the tag is not verified here (needs the registry, see docs/ci.md).
"""

from __future__ import annotations

import re
from pathlib import Path

import pytest
import yaml

REPO = Path(__file__).resolve().parents[2]
WORKFLOWS = [REPO / ".github/workflows/ci.yml", REPO / ".github/workflows/nightly.yml"]
IMAGE_RE = re.compile(r"mcr\.microsoft\.com/playwright:(?P<tag>[^@\s'\"]+)(?:@(?P<digest>\S+))?")


def lock_version() -> str:
    """Resolved @playwright/test version of the root importer."""
    lock = yaml.safe_load((REPO / "pnpm-lock.yaml").read_text(encoding="utf-8"))
    return lock["importers"]["."]["devDependencies"]["@playwright/test"]["version"]


def image_refs() -> list[tuple[str, re.Match[str]]]:
    """Every Playwright image reference in the workflows (comments excluded)."""
    refs = []
    for path in WORKFLOWS:
        for line in path.read_text(encoding="utf-8").splitlines():
            if not line.lstrip().startswith("#"):
                refs += [(path.name, m) for m in IMAGE_RE.finditer(line)]
    return refs


def test_every_e2e_job_uses_the_image() -> None:
    """ci.yml e2e, nightly e2e-full and ha-compat; nobody installs browsers via apt anymore."""
    files = [name for name, _ in image_refs()]
    assert files.count("ci.yml") >= 1
    assert files.count("nightly.yml") >= 2
    for path in WORKFLOWS:
        text = path.read_text(encoding="utf-8")
        assert "playwright install" not in text, path.name
        assert "ms-playwright" not in text, path.name


@pytest.mark.parametrize("ref", image_refs(), ids=lambda r: f"{r[0]}:{r[1].group('tag')}")
def test_image_tag_matches_lockfile(ref: tuple[str, re.Match[str]]) -> None:
    """Tag is v<lock version>-noble and pinned by a sha256 digest."""
    _, match = ref
    assert match.group("tag") == f"v{lock_version()}-noble", (
        "Zvedněte tag i digest obrazu Playwright spolu s @playwright/test (docs/ci.md)."
    )
    assert re.fullmatch(r"sha256:[0-9a-f]{64}", match.group("digest") or ""), match.group(0)


def test_all_references_identical() -> None:
    """One image (same digest) everywhere, so a partial bump cannot slip through."""
    assert len({m.group(0) for _, m in image_refs()}) == 1
