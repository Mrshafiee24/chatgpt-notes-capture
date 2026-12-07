# Development and release guide

## Layout

The installable extension lives entirely in `chatgpt-notes-capture/`. Chrome loads `manifest.json` from that folder; its script references are relative to that directory. JavaScript and Python tests remain adjacent to the implementation. Repository tooling is in `scripts/`, GitHub automation in `.github/workflows/`, and project documentation in the repository root and `docs/`.

Local browser profiles, captured academic notes, previous ZIP files, and generated outputs are never release sources. The root `.gitignore` is an explicit Git allowlist. The ZIP builder uses a separate explicit asset allowlist.

## Validate on Windows

Requires Node.js 22+, Python 3.10+ and, for the optional browser fixtures, Playwright and installed Google Chrome.

Browser dependencies: `python -m pip install playwright pillow psutil`. Chrome is expected to be installed; automated CI installs it explicitly with Playwright.

```powershell
Get-ChildItem .\chatgpt-notes-capture\*.js | ForEach-Object { node --check $_.FullName; if ($LASTEXITCODE -ne 0) { throw $_.Name } }
node --test .\chatgpt-notes-capture\tests\*.test.js
python .\chatgpt-notes-capture\tests\render_fixture.py
python .\chatgpt-notes-capture\tests\conversation_fixture.py
python .\chatgpt-notes-capture\tests\pdf_fixture.py
python .\chatgpt-notes-capture\tests\structured_fixture.py
python .\chatgpt-notes-capture\tests\pdf_visual_fixture.py
python .\chatgpt-notes-capture\tests\e2e_capture_fixture.py
python .\chatgpt-notes-capture\tests\pdf_benchmark.py
python .\chatgpt-notes-capture\tests\capture_benchmark.py
python .\scripts\package_release.py --development
python .\scripts\package_release.py --development --check
```

The E2E fixture runs shipping capture code against a synthetic Persian ChatGPT-like page, takes real Chrome screenshots through Playwright and simulates privileged extension APIs. It does not test the logged-in account, actual Chrome Downloads completion or File System Access permission grants. The PDFium visual test is independent of the custom encoder, but uses Chrome's embedded renderer, not a second application. The PDF encoding benchmark excludes capture and writing; the separate Capture benchmark performs real Chrome screenshot capture, PDF/PNG processing and Python disk writing while still mocking privileged extension APIs. Report both scopes correctly.

## Package

During development, run `python scripts/package_release.py --development` to generate `dist/ChatGPT_Notes_Capture_UNRELEASED.zip`. Use `--development --check` to verify it. This prevents a test archive from masquerading as an already published version. After versioning, run `python scripts/package_release.py` to create `dist/ChatGPT_Notes_Capture_vX.Y.Z.zip` for stable versions or `dist/ChatGPT_Notes_Capture_vX.Y.Z-rc.N.zip` for candidates. Chrome's numeric manifest version stays `X.Y.Z`; an RC uses the explicit matching `version_name: X.Y.Z-rc.N`. Remove that field before tagging the stable version. Archives include only the approved runtime files and current `LICENSE`, have reproducible timestamps and order, and are byte-for-byte validated. `dist/` stays untracked.

For user installation, unzip and select the contained `chatgpt-notes-capture/` folder in Chrome's Load unpacked picker.

## Publish

1. Review `git status`, `git diff`, release notes and recent Git history. Verify the manifest version matches `CHANGELOG.md` and the planned tag.
   Review the [acceptance matrix](ACCEPTANCE.md) and [validation evidence](VALIDATION.md). An authorized RC may be published after all automated checks pass with remaining live checks disclosed. Record actual results from the user's logged-in Chrome session before treating a build as stable-release-ready.
2. Run the checks and build the ZIP locally. Commit and push the verified changes to `main` through the repository's normal review or merge process.
3. After the new commit reaches `main`, create and push an annotated `vX.Y.Z` stable tag or `vX.Y.Z-rc.N` candidate tag pointing to that commit.
4. `.github/workflows/release.yml` runs the full unit and Chrome browser CI checks, checks the tag against the manifest, rebuilds the ZIP and publishes a GitHub Release with that ZIP attached. RC tags are marked as prereleases, never latest stable. Verify its Actions run and the published release assets before reporting publication complete.

Never include screenshots, conversations, browser profiles, tokens, private notes, downloaded models, or generated test artifacts in a release. Releases after `v1.6.1` use the current source-available license; do not incorrectly advertise them as MIT-licensed.

## Recover a failed candidate publication

When a candidate tag exists but its publication failed, do not move or recreate
the tag. On the main branch, run **Publish tagged extension** manually with
the existing candidate tag. The workflow resolves the annotated tag to a
commit, validates that exact commit, builds its ZIP, transfers the archive
as an artifact, checks its SHA-256, and checks the remote tag again before
publication. The publishing job alone has contents-write permission.

An explicit change to `.github/release-request.json` on main can also trigger
candidate recovery. Its tag and full commit must agree. Neither recovery path
permits stable publication. An existing release is never overwritten; a
matching published archive is accepted without changes, while an incomplete
or different release requires maintainer inspection.

If GitHub prevents jobs from starting, a maintainer may publish a locally
validated candidate from the existing tag using the GitHub Releases UI.
Verify the archive against the tagged source first, attach the versioned ZIP,
mark it as a prerelease, and disclose that hosted CI did not run successfully.
Do not treat local validation as a successful GitHub Actions run.
