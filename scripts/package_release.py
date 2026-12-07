"""Build and validate a reproducible, allowlisted Chrome extension archive.

Usage: python scripts/package_release.py [--check] [--development]
"""

import argparse
import json
import re
from pathlib import Path
from zipfile import ZIP_DEFLATED, ZipFile, ZipInfo

ROOT = Path(__file__).resolve().parents[1]
SOURCE = ROOT / "chatgpt-notes-capture"
DIST = ROOT / "dist"
RUNTIME_FILES = (
    "manifest.json",
    "background.js",
    "content.js",
    "conversation.js",
    "structured.js",
    "folder.html",
    "folder.js",
    "output.js",
    "converter.html",
    "converter.js",
    "offline-html.js",
    "pdf.js",
    "popup.html",
    "popup.js",
    "render.js",
    "segment.js",
    "styles.css",
    "README.md",
)
PACKAGE_FILES = {**{name: SOURCE / name for name in RUNTIME_FILES}, "LICENSE": ROOT / "LICENSE"}


def archive_path(version: str, development: bool) -> Path:
    filename = "ChatGPT_Notes_Capture_UNRELEASED.zip" if development else f"ChatGPT_Notes_Capture_v{version}.zip"
    return DIST / filename


def release_version(manifest: dict) -> str:
    """Keep Chrome's numeric version separate from an explicit RC tag."""
    version = manifest["version"]
    if not re.fullmatch(r"\d+\.\d+\.\d+", version):
        raise ValueError(f"Invalid release version: {version!r}")
    candidate = manifest.get("version_name", version)
    if candidate != version and not re.fullmatch(
        re.escape(version) + r"-rc\.[1-9]\d*", candidate
    ):
        raise ValueError(f"Invalid release candidate version: {candidate!r}")
    return candidate


def build(development: bool = False) -> Path:
    manifest = json.loads((SOURCE / "manifest.json").read_text(encoding="utf-8"))
    version = release_version(manifest)
    if manifest["manifest_version"] != 3:
        raise ValueError("Expected Chrome Manifest V3")
    for relative, source in PACKAGE_FILES.items():
        if not source.is_file():
            raise FileNotFoundError(f"Missing runtime asset: {relative}")

    DIST.mkdir(exist_ok=True)
    archive = archive_path(version, development)
    with ZipFile(archive, "w", compression=ZIP_DEFLATED, compresslevel=9) as output:
        for relative, source in sorted(PACKAGE_FILES.items()):
            info = ZipInfo(f"chatgpt-notes-capture/{relative}", date_time=(2020, 1, 1, 0, 0, 0))
            info.compress_type = ZIP_DEFLATED
            info.external_attr = 0o644 << 16
            output.writestr(info, source.read_bytes(), compress_type=ZIP_DEFLATED, compresslevel=9)
    verify(archive)
    print(f"Verified {'development' if development else 'release'} archive: {archive} ({archive.stat().st_size} bytes)")
    return archive


def verify(archive: Path) -> None:
    expected = {f"chatgpt-notes-capture/{name}" for name in PACKAGE_FILES}
    with ZipFile(archive) as bundled:
        names = bundled.namelist()
        if len(names) != len(expected) or set(names) != expected:
            raise ValueError(f"Unexpected archive members: {set(names) ^ expected}")
        if bundled.testzip() is not None:
            raise ValueError("ZIP integrity check failed")
        for name, source in PACKAGE_FILES.items():
            if bundled.read(f"chatgpt-notes-capture/{name}") != source.read_bytes():
                raise ValueError(f"Archive asset differs from source: {name}")


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--check", action="store_true", help="Verify the expected archive without rebuilding")
    parser.add_argument("--development", action="store_true", help="Build an explicitly unreleased test archive")
    args = parser.parse_args()
    if args.check:
        version = release_version(json.loads((SOURCE / "manifest.json").read_text(encoding="utf-8")))
        path = archive_path(version, args.development)
        verify(path)
        print(f"Verified existing {'development' if args.development else 'release'} archive: {path}")
    else:
        build(args.development)
