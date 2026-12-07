# ChatGPT Notes Capture v1.6.3 + unreleased PDF changes

Manifest V3 Chrome extension for saving numbered PNG screenshots, a PDF document, or both from rendered assistant replies on the **currently open** `chatgpt.com` tab. Does not launch another browser, request credentials, or upload content to a third party.

## Install

1. In Chrome open `chrome://extensions`, enable **Developer mode**, select **Load unpacked** and choose the `chatgpt-notes-capture` folder.
2. Open the desired ChatGPT conversation in your existing logged-in Chrome session. Wait until generation has completed. For **All loaded responses**, scroll through the chat first to cause older content to load, if applicable.
3. Maximize Chrome and ensure its content viewport is at least as wide as the requested width (default 1100 CSS px). Open the extension popup and choose scope, segmentation, dimensions, padding, output format and session name. Optionally choose a writable destination folder and return to the conversation. Enable review if desired, then click **Capture notes**.
4. Capture automatically pauses when you switch tabs or lose window focus and resumes on return. Reopen the popup to inspect status or cancel, including while paused.
5. In review mode select the desired pages and confirm. Files go to the chosen folder's session subdirectory or `Downloads/ChatGPT_Notes/<label>_<timestamp>_<random-id>/`. PNG output is `1.png`, `2.png`, etc.; PDF output is `notes.pdf`; combined output includes both. PDF pages follow the selected order. Export the optional JSON manifest from the popup after completion.

## Implementation

- `popup.*` validates settings and shows persistent status.
- `background.js` validates the active trusted tab, injects scripts, makes visible-tab screenshots, and requests downloads.
- `content.js` selects assistant DOM nodes, clones rendered content inside a temporary screen overlay, splits near block boundaries and assembles viewport screenshots into PNGs.
- `segment.js` provides a pure segmentation function; `tests/segment.test.js` tests it.
- `render.js` preserves computed direction, typography, colors and canvas pixels, waits for visible assets and rejects horizontal overflow.
- `conversation.js` discovers loaded assistant replies, selects a scope, waits for stable content and detects changes during capture.
- `output.js` and `folder.*` manage local directory handles and direct writes. File System Access support and permission are required for chosen folders; Chrome downloads remains available.
- `pdf.js` converts opaque page canvases to losslessly compressed, image-only PDF pages, preserving available native screenshot pixel density up to 2x CSS resolution (and 12 megapixels per page). PDF physical page dimensions follow CSS layout; PDF text is not searchable. PDF generation has a 32 MiB compressed-stream limit per capture.

## Known limitations and acceptance status

- Capture uses the discoverable, rendered DOM **currently loaded** in ChatGPT. Virtualized or unloaded older messages are **not guaranteed**. The status shows selected and loaded reply counts, not the conversation's server-side total. Recognized generation indicators, missing or ambiguous selected content and content/scope changes can prevent or abort capture. A quiet DOM is a heuristic, not a server-side completion guarantee.
- Only currently rendered messages are supported. Selected image sources and canvas pixels are copied; unsupported visible iframes, broken images and horizontal overflow cause explicit failures. CSS-dependent widgets and collapsed content may not reproduce perfectly. Some interactive controls are removed and long code wraps.
- Protected intervals keep paragraphs, equations, tables, code, figures and list items intact when a suitable boundary exists. Headings are grouped with following content. Oversized groups may require forced cuts; status reports the forced split count.
- Incremental assembly retains one cached screenshot tile and one output canvas rather than all tiles. Individual replies exceeding 250,000 CSS pixels are rejected. This is a safety guard, not a measured browser capacity. If capture fails, previously completed downloads remain on disk.
- PNG image output resolution is the user-requested **CSS pixel** width; source screenshot pixels are resampled. PDF pages preserve screenshot pixels up to 2x that resolution when Chrome returns them at higher density, subject to a 12 MP page cap. A 1x screenshot has no additional detail to recover; PDF remains a raster document. Keep normal Chrome zoom for reproducibility. Width above the current CSS viewport is rejected.
- Downloads are counted only after Chrome reports completion; interruption or a 120-second timeout causes failure. Direct writes are checked after closing the file. In PDF or combined mode completion requires a successful PDF save. PDF assembly holds compressed pages in memory and temporarily duplicates the final document for data URL delivery. The user reported successful RC1 PNG practical acceptance; live PDF acceptance remains pending.
- Chrome requires its tab to be foregrounded for `captureVisibleTab`. Switching away pauses capture; an in-flight screenshot is discarded if a tab or focus transition is detected. Reloading, closing, changing the viewport or mutating the source may invalidate the capture. Chrome may freeze or discard inactive tabs, so indefinite pause persistence is not guaranteed. Background screenshot capture is not supported. New pause/resume behavior has mocked regression coverage, not live acceptance yet.
- Requires Chrome 106 or newer for core capture. JavaScript checks and mocked lifecycle/output tests can run via `node --check` (per file) and `node --test tests/background.test.js tests/segment.test.js tests/output.test.js`. Large conversations and arbitrary widgets are not exhaustively verified.
- The synthetic rendering fixture passed in installed Google Chrome. Run `python tests/render_fixture.py` with Playwright installed. Its formula-like text is not actual KaTeX, and it does not exercise the extension screenshot or download APIs.
- The synthetic conversation fixture passed in installed Google Chrome. Run `python tests/conversation_fixture.py`; it does not verify the selectors against the live ChatGPT UI.

## Privacy and permissions

Requires `activeTab`, `scripting`, `downloads`, `storage` and `https://chatgpt.com/*` host permission. Screenshots are created locally and saved using Chrome downloads or a user-authorized directory handle. The extension does not intentionally send captured content to an external server.

## Troubleshooting

- **No assistant replies found:** Confirm the ChatGPT page loaded and recent answers are visible; changes to ChatGPT DOM may require selector updates.
- **Viewport too narrow:** Increase Chrome window size or lower Width.
- **Cannot capture current tab:** Keep the page in the active, focused Chrome window.
- **Missing screenshots:** Inspect `chrome://downloads` and extension service-worker console (`chrome://extensions` > Inspect views).
