# Development and release guide

## Layout

The installable extension lives entirely in `chatgpt-notes-capture/`. Chrome loads `manifest.json` from that folder; its script references are relative to that directory. JavaScript and Python tests remain adjacent to the implementation. Repository tooling is in `scripts/`, GitHub automation in `.github/workflows/`, and project documentation in the repository root and `docs/`.

Local browser profiles, captured academic notes, previous ZIP files, and generated outputs are never release sources. The root `.gitignore` is an explicit Git allowlist. The ZIP builder uses a separate explicit asset allowlist.

## Validate on Windows

Requires Node.js 22+, Python 3.10+ and, for the optional browser fixtures, Playwright and installed Google Chrome.

```powershell
Get-ChildItem .\chatgpt-notes-capture\*.js | ForEach-Object { node --check $_.FullName; if ($LASTEXITCODE -ne 0) { throw $_.Name } }
node --test .\chatgpt-notes-capture\tests\*.test.js
python .\chatgpt-notes-capture\tests\render_fixture.py
python .\chatgpt-notes-capture\tests\conversation_fixture.py
python .\chatgpt-notes-capture\tests\pdf_fixture.py
python .\scripts\package_release.py
python .\scripts\package_release.py --check
```

The automated tests and fixtures do not replace practical acceptance on the real ChatGPT UI. Note any unverified behavior in release notes.

## Package

Run `python scripts/package_release.py` at the repository root. The resulting `dist/ChatGPT_Notes_Capture_vX.Y.Z.zip` includes only the approved extension runtime files and the current `LICENSE` under one `chatgpt-notes-capture/` folder. Its entry timestamps and ordering are fixed for reproducible bytes. The builder checks archive contents, integrity, and byte equality against source. `dist/` stays untracked.

For user installation, unzip and select the contained `chatgpt-notes-capture/` folder in Chrome's Load unpacked picker.

## Publish

1. Review `git status`, `git diff`, release notes and recent Git history. Verify the manifest version matches `CHANGELOG.md` and the planned tag.
2. Run the checks and build the ZIP locally. Commit and push the verified changes to `main` through the repository's normal review or merge process.
3. After the new commit reaches `main`, create and push an annotated `vX.Y.Z` tag pointing to that commit.
4. `.github/workflows/release.yml` revalidates the code, checks the tag against the manifest, rebuilds the ZIP and publishes a GitHub Release with that ZIP attached. Verify its Actions run and the published release assets before reporting publication complete.

Never include screenshots, conversations, browser profiles, tokens, private notes, downloaded models, or generated test artifacts in a release. Releases after `v1.6.1` use the current source-available license; do not incorrectly advertise them as MIT-licensed.
