# ChatGPT Notes Capture v1.6.3 + unreleased development changes

Manifest V3 Chrome extension for saving numbered PNG screenshots, an image-based PDF document, or both from rendered assistant replies on the **currently open** `chatgpt.com` tab. Optional academic Markdown is supported only when the selected content can be represented safely. Does not launch another browser, request credentials, or upload content to a third party.

## Install

1. In Chrome open `chrome://extensions`, enable **Developer mode**, select **Load unpacked** and choose the `chatgpt-notes-capture` folder.
2. Open the desired ChatGPT conversation in your existing logged-in Chrome session. Wait until generation has completed. For **All loaded responses**, scroll through the chat first to cause older content to load, if applicable.
3. Maximize Chrome and ensure its content viewport is at least as wide as the requested width (default 1100 CSS px). Choose scope (last, all loaded, or loaded reply range), output format and session name, then click **Capture notes**. Advanced settings include width, segmentation, review, optional guarded academic Markdown, padding and PDF page layout. For an A4 printing profile, select **Print A4 with margins**, which also selects 800 × 1130 px capture dimensions. Under **Files and tools**, choose a writable destination folder if desired.
4. Capture automatically pauses when you switch tabs or lose window focus and resumes on return. Reopen the popup to inspect status or cancel, including while paused.
5. In review mode inspect the start and end of any page, check the explicit forced-split warning and select desired pages. Files go to the chosen folder's session subdirectory or `Downloads/ChatGPT_Notes/<label>_<timestamp>_<random-id>/`. PNG output is `1.png`, `2.png`, etc.; PDF output is `notes.pdf`; combined output includes both. Optional Markdown is `notes.md` and the manifest reports when it contains externally hosted image links. PDF pages follow the selected order. Export the optional JSON manifest from the popup after completion. For recovery from completed PNG pages, open **Files and tools → Rebuild PDF from saved PNGs**, select files and generate a local PDF.

## Implementation

- `popup.*` validates settings and shows persistent status.
- `background.js` validates the active trusted tab, injects scripts, makes visible-tab screenshots, and requests downloads.
- `content.js` selects assistant DOM nodes, clones rendered content inside a temporary screen overlay, splits near block boundaries and assembles viewport screenshots into PNGs.
- `segment.js` provides a pure segmentation function; `tests/segment.test.js` tests it.
- `render.js` preserves computed direction, typography, colors and canvas pixels, waits for visible assets and rejects horizontal overflow.
- `conversation.js` discovers loaded assistant replies, selects a scope, waits for stable content and detects changes during capture.
- `output.js` and `folder.*` manage local directory handles and direct writes. File System Access support and permission are required for chosen folders; Chrome downloads remains available.
- `pdf.js` converts opaque page canvases to losslessly compressed, image-only PDF pages, preserving available native screenshot pixel density up to 2x CSS resolution (and 12 megapixels per page). PDF physical page dimensions follow CSS layout; PDF text is not searchable. PDF generation has a 32 MiB compressed-stream limit per capture.
- `structured.js` provides opt-in guarded academic Markdown with UTF-8 RTL/LTR text, headings, lists, Python code, compatible tables, image links/data and KaTeX annotation recovery. Unsupported content is rejected before screenshots; the visual PNG/PDF path is the authoritative appearance reference.
- `converter.*` provides an offline fallback to turn existing numbered PNGs into a PDF without recapturing. It uses the same image-only PDF composer.
- PDF recovery checks that selected images form a complete contiguous sequence beginning at `1.png`; select all PNGs from the same saved session.
- Up to eight finished sessions are recorded in local extension storage (session label, completion state, page count, format and local output link). They do not contain conversation content or URLs.

## Known limitations and acceptance status

- Capture uses the discoverable, rendered DOM **currently loaded** in ChatGPT. Virtualized or unloaded older messages are **not guaranteed**. The status shows selected and loaded reply counts, not the conversation's server-side total. Recognized generation indicators, missing or ambiguous selected content and content/scope changes can prevent or abort capture. A quiet DOM is a heuristic, not a server-side completion guarantee.
- Only currently rendered messages are supported. Selected image sources and canvas pixels are copied; unsupported visible iframes, broken images and horizontal overflow cause explicit failures. CSS-dependent widgets and collapsed content may not reproduce perfectly. Some interactive controls are removed and long code wraps.
- Protected intervals keep paragraphs, equations, tables, code, figures and list items intact when a suitable boundary exists. Headings are grouped with following content. Oversized groups may require forced cuts; status reports the forced split count.
- Incremental assembly retains one cached screenshot tile and one output canvas rather than all tiles. Individual replies exceeding 250,000 CSS pixels are rejected. This is a safety guard, not a measured browser capacity. If capture fails, previously completed downloads remain on disk.
- PNG image output resolution is the user-requested **CSS pixel** width; source screenshot pixels are resampled. PDF pages preserve screenshot pixels up to 2x that resolution when Chrome returns them at higher density, subject to a 12 MP page cap. A 1x screenshot has no additional detail to recover; PDF remains a raster document. Keep normal Chrome zoom for reproducibility. Width above the current CSS viewport is rejected.
- Downloads are counted only after Chrome reports completion; interruption or a 120-second timeout causes failure. Direct writes are checked after closing the file. In PDF or combined mode completion requires a successful PDF save. PDF assembly holds compressed pages in memory and temporarily duplicates the final document for data URL delivery. PNG + PDF saves each PNG before PDF compression for that page; PDF-only runs do not persist backup images before completion. Previously saved PNGs can be converted by the recovery page. A watchdog detects stale jobs after 15 minutes without heartbeat; paused jobs are exempt. The earlier PNG workflow received user-reported acceptance; the new changes still require real ChatGPT testing.
- Chrome requires its tab to be foregrounded for `captureVisibleTab`. Switching away pauses capture; an in-flight screenshot is discarded if a tab or focus transition is detected. Reloading, closing, changing the viewport or mutating the source may invalidate the capture. Chrome may freeze or discard inactive tabs, so indefinite pause persistence is not guaranteed. Background screenshot capture is not supported. New pause/resume behavior has mocked regression coverage, not live acceptance yet.
- Requires Chrome 106 or newer for core capture. JavaScript checks and mocked lifecycle/output tests can run via `node --check` (per file) and `node --test tests/background.test.js tests/segment.test.js tests/output.test.js`. Large conversations and arbitrary widgets are not exhaustively verified.
- The synthetic rendering fixture passed in installed Google Chrome. Run `python tests/render_fixture.py` with Playwright installed. Its formula-like text is not actual KaTeX, and it does not exercise the extension screenshot or download APIs.
- The synthetic conversation fixture passed in installed Google Chrome. Run `python tests/conversation_fixture.py`; it does not verify the selectors against the live ChatGPT UI.
- The rendering fixture additionally covers collapsed margins, vertical overflow, CSS pseudo-elements, checkboxes, image crop and translucent backgrounds. The PDF fixture also checks A4 geometry and recovery from numbered PNG files. These do not replace manual end-to-end testing against the current ChatGPT interface.
- Additional installed-Chrome fixtures exercise actual Playwright viewport screenshots from a synthetic academic conversation, the popup review and forced-split warning, PDF recovery and cancellation, and guarded Markdown. `pdf_visual_fixture.py` uses Chrome PDFium's actual PDF renderer to compare each rasterized PDF against its reference PNG with geometrical alignment. Run `python tests/pdf_benchmark.py` for local 5, 20 and 50-page encoding time and memory measurements (requires `psutil`). See `../docs/VALIDATION.md` for measured results and evidence boundaries.
- The optional Markdown output is semantic, not print faithful. Its SVG/canvas, advanced table and unannotated math safeguards intentionally fail before screenshots if selected. Standalone HTML and searchable PDF are not offered because no acceptable fidelity across RTL text, KaTeX formula order and visual layout has been established. PDF remains image-only and faithful to source screenshots.
- Active CSS animations are paused on the cloned capture content. Visible animated GIF/SVG and video content cannot be reproduced reliably and fail explicitly. Horizontal and vertical overflow also fail explicitly rather than knowingly clipping content.

## Privacy and permissions

Requires `activeTab`, `scripting`, `downloads`, `storage` and `https://chatgpt.com/*` host permission. Screenshots are created locally and saved using Chrome downloads or a user-authorized directory handle. The extension does not intentionally send captured content to an external server.

## Troubleshooting

- **No assistant replies found:** Confirm the ChatGPT page loaded and recent answers are visible; changes to ChatGPT DOM may require selector updates.
- **Viewport too narrow:** Increase Chrome window size or lower Width.
- **Cannot capture current tab:** Keep the page in the active, focused Chrome window.
- **Missing screenshots:** Inspect `chrome://downloads` and extension service-worker console (`chrome://extensions` > Inspect views).
