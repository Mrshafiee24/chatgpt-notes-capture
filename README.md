# ChatGPT Notes Capture

A local-first Chrome extension for capturing rendered ChatGPT academic notes as sequential PNG images, one PDF, or both. Designed for long technical answers containing Persian and English text, equations, tables, and code.

**Release status:** 1.6.3 is the last published baseline. The local development build adds lossless PDF and print-ready A4 output, a compact popup, rendering fixes, PDF recovery, optional guarded academic Markdown and improved long-session reliability. End-to-end tests now use actual Chrome viewport screenshots of a synthetic ChatGPT-like academic reply; logged-in live ChatGPT acceptance remains mandatory before the next release.

## Install for development

1. Open `chrome://extensions` in Google Chrome.
2. Enable Developer mode and select Load unpacked.
3. Select the `chatgpt-notes-capture` directory in this repository.
4. Open an existing ChatGPT conversation, wait for the response to finish, and open the extension popup.
5. Choose capture scope (last reply, all loaded, or an exact loaded reply range), output format (PNG, PDF or both), and session name, then select **Capture notes**. Advanced settings contain segmentation, measured-page review, optional academic Markdown, page dimensions, padding, and PDF layout (screen or A4). The screen preset uses 1100 × 1350 px; choosing A4 sets 800 × 1130 CSS px.
6. Under **Files and tools**, optionally select Choose save folder, grant write permission in the extension's folder page, and return to the conversation. Otherwise use Chrome downloads.
7. Optionally enable Review measured pages first. Select pages in the review dialog and confirm. Capture pauses when the original tab is not visible or focused and resumes when you return, provided the document and viewport remain unchanged.

Requires Chrome 106 or newer for the capture and PDF compression APIs. Folder selection also depends on File System Access API availability and permission. Each run creates a session subfolder in the chosen directory or `ChatGPT_Notes/<label>_<timestamp>_<random-id>/` under Chrome downloads. Selected PNGs are numbered from `1.png` without gaps; PDF mode creates `notes.pdf` in page order. Export capture manifest is optional. PDF pages preserve the captured appearance as losslessly compressed images; the PDF text is not searchable or selectable.

PDF export automatically retains extra screenshot pixels on high-density screens (up to 2x CSS resolution and 12 megapixels per page); PDF page dimensions and existing PNG dimensions stay the same. Screen layout retains the measured page proportions; A4 creates 210 × 297 mm pages with 12.7 mm margins. Standard 1x screenshots cannot gain extra detail through upscaling. Higher PDF resolution can increase file size and browser memory usage. If PDF creation fails after PNG images were saved, select **Files and tools → Rebuild PDF from saved PNGs** and select `1.png`, `2.png`, etc. **Files and tools** also shows up to eight recent local sessions. For long captures, select **PNG + PDF** to keep incremental recoverable page images even when PDF compression fails.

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
| `structured.js` | Optional guarded Markdown serialization for academic replies |
| `output.js`, `folder.html`, `folder.js` | Local directory permission and direct file writing |
| `converter.html`, `converter.js` | Local PDF recovery from selected numbered PNGs |
| `pdf.js` | In-browser lossless PDF assembly from captured page canvases |
| `tests/*.test.js` | Planner and mocked Chrome lifecycle tests |
| `tests/render_fixture.py` | Synthetic Chrome rendering regression fixture |
| `tests/conversation_fixture.py` | Synthetic Chrome conversation regression fixture |
| `tests/pdf_fixture.py` | Synthetic Chrome PDF encoding fixture |
| `tests/e2e_capture_fixture.py` | Actual Chrome screenshot E2E on synthetic ChatGPT-like Persian academic HTML |
| `tests/pdf_visual_fixture.py` | Independent PDFium Screen/A4 rasterization and pixel comparison |
| `tests/pdf_benchmark.py` | Reproducible 5/20/50-page Chrome PDF encoding and memory measurements |
| `tests/structured_fixture.py` | Safe Markdown export with RTL, annotated TeX and unsupported-content rejection |

All paths in the table are relative to `chatgpt-notes-capture/`. That directory is the canonical source; extracted release copies are not development sources.

## Development checks

Requires Node.js 22 or newer. No npm dependencies are needed for the current checks.

```powershell
Get-ChildItem .\chatgpt-notes-capture\*.js | ForEach-Object { node --check $_.FullName; if ($LASTEXITCODE -ne 0) { throw $_.Name } }
node --test .\chatgpt-notes-capture\tests\*.test.js
```

GitHub Actions runs syntax, manifest asset and unit-test checks on pushes and pull requests.

Optional local rendering test (requires Python, Playwright and installed Google Chrome; no browser download or login): `python chatgpt-notes-capture/tests/render_fixture.py`.

Optional local conversation test (same prerequisites): `python chatgpt-notes-capture/tests/conversation_fixture.py`.

Optional PDF encoding test (same prerequisites): `python chatgpt-notes-capture/tests/pdf_fixture.py`.

Optional complete browser tests: `python chatgpt-notes-capture/tests/e2e_capture_fixture.py`, `python chatgpt-notes-capture/tests/pdf_visual_fixture.py`, `python chatgpt-notes-capture/tests/structured_fixture.py`. The benchmark additionally requires `psutil`: `python chatgpt-notes-capture/tests/pdf_benchmark.py`.

## Limitations

- All mode captures only discoverable, rendered assistant replies present in the DOM. The extension reports selected and loaded reply counts; full conversation coverage is unknown. Recognized streaming indicators, unstable content, missing or ambiguous selected content, and scope changes can prevent or abort capture. No server-side message inventory is queried.
- The capture overlay preserves computed text direction, typography and theme colors and copies canvas pixels. Sample live Persian academic PNGs and synthetic Chrome checks succeeded; complex widgets and arbitrary ChatGPT layouts are not exhaustively verified. Wide content or failed images cause an explicit error rather than intentional clipping.
- Chrome's visible-tab capture requires the target tab to remain active. The requested width cannot exceed the viewport width.
- The planner protects paragraph, equation, table, code, figure and list-item boundaries, and tries to keep headings with following content. Oversized protected groups may still require an explicit forced split. Replies above 250,000 CSS pixels fail explicitly. Screenshots are assembled incrementally using one cached viewport tile and one output canvas rather than retaining all viewport images.
- Downloads are counted only after Chrome reports completion; direct writes are counted after close and file-size verification. Folder permissions may need renewal; Chrome downloads remains the fallback. PDF output is limited to 32 MiB of compressed page streams per run. Lossless PDF compression reads one 64-row strip at a time; final encoding still requires extra browser memory. PDF-only runs produce no recoverable PNGs if interrupted; use PNG + PDF for robust long-session recovery. A one-minute MV3 watchdog detects stale work after 15 minutes without status changes, but deliberately paused work is not timed out. The user reported successful earlier PNG acceptance, but live acceptance for these new changes remains pending.
- Optional Markdown preserves supported academic semantics but does not have the same appearance guarantees as PNG/PDF. Some embedded images are links to external resources and require connectivity to display. Unsupported formulas, complex tables or visual elements cause an error instead of silently omitting content. Searchable PDF and standalone HTML are not enabled because current evaluation cannot guarantee faithful RTL text, formula order, browser-style isolation and image layout.

## Privacy

The extension operates locally and does not request credentials or intentionally transmit captured content to a third-party server. Never commit browser profiles, conversation screenshots, or local session data. The repository uses an explicit allowlist to keep these files out of version control.

See [extension documentation](chatgpt-notes-capture/README.md), [validation evidence](docs/VALIDATION.md), [roadmap](ROADMAP.md), [changelog](CHANGELOG.md) and [contributing guidelines](CONTRIBUTING.md).

## Project layout and release builds

- `chatgpt-notes-capture/`: installable extension source. Keep its runtime assets together for Chrome's Load unpacked feature.
- `chatgpt-notes-capture/tests/`: JavaScript unit and Python browser fixture tests.
- `scripts/package_release.py`: dependency-free ZIP builder and archive verifier; reads only the explicit runtime file allowlist.
- `docs/RELEASING.md`: versioning, validation, packaging and publication instructions.
- `.github/workflows/`: continuous integration and tagged GitHub Release automation.

Run `python scripts/package_release.py --development` to generate and verify `dist/ChatGPT_Notes_Capture_UNRELEASED.zip` for personal validation. The versioned `python scripts/package_release.py` command is reserved for release preparation after sign-off. The `dist/` folder and personal browser profiles are ignored; neither can enter the archive. See [release guide](docs/RELEASING.md) and [acceptance matrix](docs/ACCEPTANCE.md).

## License

Copyright (c) 2026 Rasool Shafiei. All rights reserved.

ChatGPT Notes Capture is **source-available, not open-source**. You may download, install, and use the unmodified software for personal, educational, non-commercial purposes. **Prior explicit written permission is required to modify the source code (even privately), redistribute the software, or use it commercially.**

See [LICENSE](LICENSE) for the full terms and [CONTRIBUTING.md](CONTRIBUTING.md) to request authorization.

Earlier versions released under the MIT License remain subject to the MIT terms applicable to those copies; the new license does not revoke previously granted permissions.
