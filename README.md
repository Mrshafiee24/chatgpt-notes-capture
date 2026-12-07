# ChatGPT Notes Capture

A local-first Chrome extension for capturing rendered ChatGPT academic notes as sequential PNG images, one PDF, or both. Designed for long technical answers containing Persian and English text, equations, tables, and code.

**Release status:** 1.6.3 is the last published baseline. Unreleased development adds an image-based PDF output option; live PDF acceptance and the 1.6.2 pause/resume behavior still need verification before any future release.

## Install for development

1. Open `chrome://extensions` in Google Chrome.
2. Enable Developer mode and select Load unpacked.
3. Select the `chatgpt-notes-capture` directory in this repository.
4. Open an existing ChatGPT conversation, wait for the response to finish, and open the extension popup.
5. Select capture scope, segmentation, dimensions, padding, session name and output format (PNG, PDF or both). The Academic Notes preset uses 1100 × 1350 px, 24 px padding and H2 section boundaries.
6. Optionally select Choose save folder, grant write permission in the extension's folder page, and return to the conversation. Otherwise use Chrome downloads.
7. Optionally enable Review measured pages first. Select pages in the review dialog and confirm. Capture pauses when the original tab is not visible or focused and resumes when you return, provided the document and viewport remain unchanged.

Requires Chrome 106 or newer for the capture and PDF compression APIs. Folder selection also depends on File System Access API availability and permission. Each run creates a session subfolder in the chosen directory or `ChatGPT_Notes/<label>_<timestamp>_<random-id>/` under Chrome downloads. Selected PNGs are numbered from `1.png` without gaps; PDF mode creates `notes.pdf` in page order. Export capture manifest is optional. PDF pages preserve the captured appearance as losslessly compressed images; the PDF text is not searchable or selectable.

PDF export automatically retains extra screenshot pixels on high-density screens (up to 2x CSS resolution and 12 megapixels per page); PDF page dimensions and existing PNG dimensions stay the same. Standard 1x screenshots cannot gain extra detail through upscaling. Higher PDF resolution can increase file size and browser memory usage.

## Architecture

| File | Responsibility |
| --- | --- |
| `manifest.json` | Manifest V3 configuration and permissions |
| `popup.html`, `popup.js`, `styles.css` | Settings and progress controls |
| `background.js` | Active-tab capture, download requests and job status |
| `content.js` | Assistant DOM selection, capture overlay and image assembly |
| `segment.js` | Pure content segmentation planner |
| `render.js` | Clone presentation, asset readiness and overflow validation |
| `conversation.js` | Discover loaded replies, select scope, and check content stability |
| `output.js`, `folder.html`, `folder.js` | Local directory permission and direct file writing |
| `pdf.js` | In-browser lossless PDF assembly from captured page canvases |
| `tests/*.test.js` | Planner and mocked Chrome lifecycle tests |
| `tests/render_fixture.py` | Synthetic Chrome rendering regression fixture |
| `tests/conversation_fixture.py` | Synthetic Chrome conversation regression fixture |
| `tests/pdf_fixture.py` | Synthetic Chrome PDF encoding fixture |

All paths in the table are relative to `chatgpt-notes-capture/`. That directory is the canonical source; extracted release copies are not development sources.

## Development checks

Requires Node.js 22 or newer. No npm dependencies are needed for the current checks.

```powershell
Get-ChildItem .\chatgpt-notes-capture\*.js | ForEach-Object { node --check $_.FullName; if ($LASTEXITCODE -ne 0) { throw $_.Name } }
node --test .\chatgpt-notes-capture\tests\background.test.js .\chatgpt-notes-capture\tests\segment.test.js .\chatgpt-notes-capture\tests\output.test.js
```

GitHub Actions runs syntax, manifest asset and unit-test checks on pushes and pull requests.

Optional local rendering test (requires Python, Playwright and installed Google Chrome; no browser download or login): `python chatgpt-notes-capture/tests/render_fixture.py`.

Optional local conversation test (same prerequisites): `python chatgpt-notes-capture/tests/conversation_fixture.py`.

Optional PDF encoding test (same prerequisites): `python chatgpt-notes-capture/tests/pdf_fixture.py`.

## Limitations

- All mode captures only discoverable, rendered assistant replies present in the DOM. The extension reports selected and loaded reply counts; full conversation coverage is unknown. Recognized streaming indicators, unstable content, missing or ambiguous selected content, and scope changes can prevent or abort capture. No server-side message inventory is queried.
- The capture overlay preserves computed text direction, typography and theme colors and copies canvas pixels. Sample live Persian academic PNGs and synthetic Chrome checks succeeded; complex widgets and arbitrary ChatGPT layouts are not exhaustively verified. Wide content or failed images cause an explicit error rather than intentional clipping.
- Chrome's visible-tab capture requires the target tab to remain active. The requested width cannot exceed the viewport width.
- The planner protects paragraph, equation, table, code, figure and list-item boundaries, and tries to keep headings with following content. Oversized protected groups may still require an explicit forced split. Replies above 250,000 CSS pixels fail explicitly. Screenshots are assembled incrementally using one cached viewport tile and one output canvas rather than retaining all viewport images.
- Downloads are counted only after Chrome reports completion; direct writes are counted after close and file-size verification. Folder permissions may need renewal; Chrome downloads remains the fallback. PDF output is limited to 32 MiB of compressed page streams per run, and its final encoding requires extra browser memory. The user reported successful RC1 PNG acceptance, but live PDF acceptance has not yet been collected.

## Privacy

The extension operates locally and does not request credentials or intentionally transmit captured content to a third-party server. Never commit browser profiles, conversation screenshots, or local session data. The repository uses an explicit allowlist to keep these files out of version control.

See [extension documentation](chatgpt-notes-capture/README.md), [roadmap](ROADMAP.md), [changelog](CHANGELOG.md) and [contributing guidelines](CONTRIBUTING.md).

## Project layout and release builds

- `chatgpt-notes-capture/`: installable extension source. Keep its runtime assets together for Chrome's Load unpacked feature.
- `chatgpt-notes-capture/tests/`: JavaScript unit and Python browser fixture tests.
- `scripts/package_release.py`: dependency-free ZIP builder and archive verifier; reads only the explicit runtime file allowlist.
- `docs/RELEASING.md`: versioning, validation, packaging and publication instructions.
- `.github/workflows/`: continuous integration and tagged GitHub Release automation.

Run `python scripts/package_release.py` to generate and verify `dist/ChatGPT_Notes_Capture_v<version>.zip` with the current license included. The `dist/` folder and personal browser profiles are ignored; neither can enter the archive. See [release guide](docs/RELEASING.md).

## License

Copyright (c) 2026 Rasool Shafiei. All rights reserved.

ChatGPT Notes Capture is **source-available, not open-source**. You may download, install, and use the unmodified software for personal, educational, non-commercial purposes. **Prior explicit written permission is required to modify the source code (even privately), redistribute the software, or use it commercially.**

See [LICENSE](LICENSE) for the full terms and [CONTRIBUTING.md](CONTRIBUTING.md) to request authorization.

Earlier versions released under the MIT License remain subject to the MIT terms applicable to those copies; the new license does not revoke previously granted permissions.
