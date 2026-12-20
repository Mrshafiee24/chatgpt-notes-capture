# ChatGPT Notes Capture

A local-first Chrome extension for capturing rendered ChatGPT academic notes as sequential PNG images, lossless PDF (with automatic volume rollover for long sessions), or both. Designed for long technical answers containing Persian and English text, equations, tables, and code.

**Release status:** 1.7.0-rc.3 is a release candidate; 1.6.3 remains the stable baseline. The candidate adds lossless PDF and print-ready A4 output, a compact popup, rendering fixes, PDF recovery, optional guarded academic Markdown and improved long-session reliability. End-to-end tests use actual Chrome viewport screenshots of a synthetic ChatGPT-like academic reply; logged-in live ChatGPT acceptance remains mandatory before promoting the candidate to stable.

## Install for development

1. Open `chrome://extensions` in Google Chrome.
2. Enable Developer mode and select Load unpacked.
3. Select the `chatgpt-notes-capture` directory in this repository.
4. Open an existing ChatGPT conversation, wait for the response to finish, and open the extension popup.
5. Choose capture scope (last reply, all loaded, or an exact loaded reply range), output format (PNG, PDF or both), and session name, then select **Capture notes**. Advanced settings contain segmentation, measured-page review, optional academic Markdown, page dimensions, padding, and PDF layout (screen or A4). The screen preset uses 1100 × 1350 px; choosing A4 sets 800 × 1130 CSS px.
6. Under **Files and tools**, optionally select **Choose save folder** and grant write permission directly in the popup. Otherwise use Chrome downloads.
7. Optionally enable Review measured pages first. Select pages in the review dialog and confirm. Capture pauses when the original tab is not visible or focused and resumes when you return, provided the document and viewport remain unchanged.

Normal chosen-folder capture keeps the existing popup open to help retain temporary access. If the grant is missing at Capture, the same click authorizes and starts the job. A real write-and-cleanup preflight verifies the session folder before screenshots. Page review closes the popup to expose the review controls. Chrome may still expire a temporary grant.

If Chrome expires the selected folder's write grant during a capture, the extension displays a `!` badge and waits rather than discarding the pending output. Open the popup, select **Allow access and resume saving**, and keep it open until the pending file is saved. The exact already-encoded file is retried in the same folder; no new screenshots are needed for that file. Keep the original ChatGPT tab open and do not reload the extension or browser while waiting. The pending file is held in memory, not persisted as a separate recovery copy. Chrome decides whether folder grants persist; use Chrome downloads instead if you prefer not to depend on folder grants.

Requires Chrome 106 or newer for the capture and PDF compression APIs. Folder selection also depends on File System Access API availability and permission. Each run creates a session subfolder in the chosen directory or `ChatGPT_Notes/<label>_<timestamp>_<random-id>/` under Chrome downloads. Selected PNGs are numbered from `1.png` without gaps; a normal PDF run creates `notes.pdf`. When compressed image data reaches 32 MiB, Capture saves completed pages in ordered `notes_part_001.pdf`, `notes_part_002.pdf`, etc. Each volume includes an explicit page range in the export manifest. A multi-volume export is successful only when every expected volume is saved. PDF pages preserve the rendered appearance as losslessly compressed images; PDF text is not searchable or selectable.

PDF export automatically retains extra screenshot pixels on high-density screens (up to 2x CSS resolution and 12 megapixels per page); PDF page dimensions and existing PNG dimensions stay the same. Screen layout retains measured page proportions; A4 creates 210 × 297 mm pages with 12.7 mm margins. Standard 1x screenshots cannot gain detail through upscaling. If a PDF fails after PNG images were saved, choose **Files and tools → Rebuild PDF / offline HTML from PNGs** and select `1.png`, `2.png`, etc. The recovery tool now splits large PDFs into safe, ordered volumes. It also creates a fully offline, static HTML visual archive containing the actual PNG pixels with no scripts or external requests. This HTML is an image-based viewer, not a searchable semantic document. **Files and tools** also lists up to eight recent sessions. For long captures, choose **PNG + PDF** to retain recoverable page images.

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
| `converter.html`, `converter.js`, `offline-html.js` | Local PDF and safe offline visual-HTML recovery from numbered PNGs |
| `pdf.js` | In-browser lossless PDF assembly from captured page canvases |
| `tests/*.test.js` | Planner and mocked Chrome lifecycle tests |
| `tests/render_fixture.py` | Synthetic Chrome rendering regression fixture |
| `tests/graphics_capture_fixture.py` | Real Chrome pixel regression for SVG, transforms, open Shadow DOM, canvas, images, tables and equations across themes and viewports |
| `tests/graphic_source_snapshot_fixture.py` | End-to-end regression for graphical widgets whose source pixels disappear when CSS-dependent SVG content is cloned |
| `tests/conversation_fixture.py` | Synthetic Chrome conversation regression fixture |
| `tests/pdf_fixture.py` | Synthetic Chrome PDF encoding fixture |
| `tests/e2e_capture_fixture.py` | Actual Chrome screenshot E2E on synthetic ChatGPT-like Persian academic HTML |
| `tests/pdf_visual_fixture.py` | Independent PDFium Screen/A4 rasterization and pixel comparison |
| `tests/pdf_benchmark.py` | Reproducible 5/20/50-page Chrome PDF encoding and memory measurements |
| `tests/capture_benchmark.py` | 5/20/50-page actual Chrome screenshots, PNG/PDF assembly and disk-write benchmark |
| `tests/structured_fixture.py` | Safe Markdown export with RTL, annotated TeX and unsupported-content rejection |

All paths in the table are relative to `chatgpt-notes-capture/`. That directory is the canonical source; extracted release copies are not development sources.

## Development checks

Requires Node.js 22 or newer. No npm dependencies are needed for the current checks.

```powershell
Get-ChildItem .\chatgpt-notes-capture\*.js | ForEach-Object { node --check $_.FullName; if ($LASTEXITCODE -ne 0) { throw $_.Name } }
node --test .\chatgpt-notes-capture\tests\*.test.js
```

GitHub Actions runs syntax, manifest asset and unit-test checks on pushes and pull requests.

Optional local rendering tests (require Python, Playwright, Pillow and installed Google Chrome; no login): `python chatgpt-notes-capture/tests/render_fixture.py`, `python chatgpt-notes-capture/tests/graphics_capture_fixture.py` and `python chatgpt-notes-capture/tests/graphic_source_snapshot_fixture.py`. The graphics fixtures check actual PNG pixels and decode PDF page images to verify color preservation.

Optional local conversation test (same prerequisites): `python chatgpt-notes-capture/tests/conversation_fixture.py`.

Optional PDF encoding test (same prerequisites): `python chatgpt-notes-capture/tests/pdf_fixture.py`.

Optional complete browser tests: `python chatgpt-notes-capture/tests/e2e_capture_fixture.py`, `python chatgpt-notes-capture/tests/folder_popup_fixture.py`, `python chatgpt-notes-capture/tests/pdf_visual_fixture.py`, `python chatgpt-notes-capture/tests/structured_fixture.py`. The popup fixture checks mocked Chrome permissions and real IndexedDB persistence of a cloneable test record. On Windows with Edge installed, `python chatgpt-notes-capture/tests/native_extension_fixture.py` additionally checks a genuine MV3 extension worker, native OPFS directory handle persisted in IndexedDB across browser restart, exact-byte direct file writes and rollback of a fault-injected partial file in an isolated profile. It does not test user-selected folders or persistent OS permissions. The benchmarks additionally require `psutil`: `python chatgpt-notes-capture/tests/pdf_benchmark.py` and `python chatgpt-notes-capture/tests/capture_benchmark.py`.

## Limitations

- All mode captures only discoverable, rendered assistant replies present in the DOM. The extension reports selected and loaded reply counts; full conversation coverage is unknown. Recognized streaming indicators, unstable content, missing or ambiguous selected content, and scope changes can prevent or abort capture. No server-side message inventory is queried.
- The capture overlay preserves computed text direction, typography and theme colors, SVG paint/transform styles, canvas pixels and accessible open Shadow DOM trees (including adopted stylesheets). It snapshots source animation keyframe properties and disables animation restarts in the clone. Recognized large SVG/canvas and chart containers are additionally rasterized from the *original visible ChatGPT page*, before the overlay is created, so ancestor-dependent styles and painting survive DOM cloning. Preserved bitmaps are composited directly into the final export. Recognized editable code surfaces retain their rendered text without editing controls. Capture temporarily scrolls to each graphic, restores prior scroll positions, and requires each graphic to fit visibly in the browser viewport; the operation takes additional screenshots (up to 50 graphical regions per reply). Synthetic Chrome checks cover these images in PNG/PDF, but arbitrary live ChatGPT widgets and inaccessible closed Shadow DOM are not exhaustively verified. Graphics that have not rendered in the source cannot be reconstructed from an empty placeholder. Wide content or failed images cause an explicit error rather than intentional clipping.
- Chrome's visible-tab capture requires the target tab to remain active. The requested width cannot exceed the viewport width.
- The planner protects paragraph, equation, table, code, figure and list-item boundaries, and tries to keep headings with following content. Oversized protected groups may still require an explicit forced split. Replies above 250,000 CSS pixels fail explicitly. Screenshots are assembled incrementally using one cached viewport tile and one output canvas rather than retaining all viewport images.
- Downloads are counted only after Chrome reports completion **and its byte count matches the sent data**; direct writes are checked after close and size verification. A save folder can be selected and, when needed, reauthorized inside the popup; its IndexedDB handle is reused while Chrome grants write permission. The service worker serializes destination commits with capture starts to reject stale or in-flight destination changes. Chrome may still require renewal if access was revoked or expired; Chrome downloads remains an explicit alternative. PDF compression reads one 64-row strip at a time and automatically saves completed PDF volumes of at most 32 MiB compressed page streams each; creating a final volume still temporarily requires significantly more browser memory than 32 MiB. A single over-limit page still requires smaller capture dimensions. PDF-only runs retain completed PDF volumes but have no PNG backup for pages not yet saved; select PNG + PDF for resilient long-session recovery. A one-minute MV3 watchdog detects stale work after 15 minutes without status updates, excluding deliberately paused work. Live acceptance for these changes remains pending.
- Optional Markdown preserves supported academic semantics without the same appearance guarantees as PNG/PDF; some images may be externally linked. Unsupported equations, background images, tables or visual shapes trigger explicit errors instead of silent omission. **Standalone visual HTML** is available from saved PNGs and remains fully offline but image-only. Semantic DOM-based HTML and searchable PDF are not enabled: correct Persian logical reading order, font shaping, formula selection/copy and precise visual alignment have not been independently demonstrated.

## Privacy

The extension operates locally and does not request credentials or intentionally transmit captured content to a third-party server. Never commit browser profiles, conversation screenshots, or local session data. The repository uses an explicit allowlist to keep these files out of version control.

See [extension documentation](chatgpt-notes-capture/README.md), [validation evidence](docs/VALIDATION.md), [roadmap](ROADMAP.md), [changelog](CHANGELOG.md) and [contributing guidelines](CONTRIBUTING.md).

## Project layout and release builds

- `chatgpt-notes-capture/`: installable extension source. Keep its runtime assets together for Chrome's Load unpacked feature.
- `chatgpt-notes-capture/tests/`: JavaScript unit and Python browser fixture tests.
- `scripts/package_release.py`: dependency-free ZIP builder and archive verifier; reads only the explicit runtime file allowlist.
- `docs/RELEASING.md`: versioning, validation, packaging and publication instructions.
- `.github/workflows/`: continuous integration and tagged GitHub Release automation.

Run `python scripts/package_release.py --development` to generate and verify `dist/ChatGPT_Notes_Capture_UNRELEASED.zip` for personal validation. The versioned `python scripts/package_release.py` command builds the approved release or explicitly named candidate (currently `ChatGPT_Notes_Capture_v1.7.0-rc.3.zip`). The `dist/` folder and personal browser profiles are ignored; neither can enter the archive. See [release guide](docs/RELEASING.md) and [acceptance matrix](docs/ACCEPTANCE.md).

## License

Copyright (c) 2026 Rasool Shafiei. All rights reserved.

ChatGPT Notes Capture is **source-available, not open-source**. You may download, install, and use the unmodified software for personal, educational, non-commercial purposes. **Prior explicit written permission is required to modify the source code (even privately), redistribute the software, or use it commercially.**

See [LICENSE](LICENSE) for the full terms and [CONTRIBUTING.md](CONTRIBUTING.md) to request authorization.

Earlier versions released under the MIT License remain subject to the MIT terms applicable to those copies; the new license does not revoke previously granted permissions.
