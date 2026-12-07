# Unreleased development validation evidence

These are reproducible local checks of the current unreleased source. **No test here used the user's logged-in ChatGPT tab, captured private conversation content, or accessed the real Chrome Downloads/File System Access APIs.** The current public release remains 1.6.3. This validation is required evidence for a future user-approved release, not approval to publish.

## Browser and unit coverage

- JavaScript unit tests cover MV3 job ownership and lifecycle, stale-capture watchdog behavior, cancellation, pause/resume, numbered PNG and direct-folder output, Markdown metadata, PDF geometry, compression and segmentation. Added atomic `SET_DESTINATION`/`START` tests for concurrent calls, selected-folder identity, revoked write permission, failed Chrome storage updates and competing selections; a rejected transaction neither changes the saved choice nor silently starts a downloads job.
- `tests/folder_popup_fixture.py` opens the actual popup HTML in installed Chrome with simulated `chrome.storage`, directory-handle lookup and File System Access picker/permission results. It checks initial folder selection without a background `CHOOSE_FOLDER` message, reuse of a granted handle without `requestPermission`, explicit renewal for `prompt` and a denied renewal, missing handle, cancelled picker, same-folder selection, competing picker, IndexedDB/storage failures, capture-state lock and explicit return to Chrome downloads. The test also reloads the document to check **Chrome's real IndexedDB** retains a simple cloneable directory-shaped record (not a native `FileSystemDirectoryHandle`) and verifies `navigator.userActivation.isActive` during a Playwright user click into a mocked `showDirectoryPicker` call. These are **not** proof that a native directory chooser can remain open in the real Chrome action popup or that Chrome-granted permissions survive restarts.
- Separate headless **and headful** Chrome launches with the unpacked-extension flags found no extension service worker, so this environment could not exercise an actual `chrome-extension://` action popup. This is a test limitation, not evidence that native folder selection fails. Perform manual popup picker, real write and browser-restart permission checks in normal installed Chrome before publication.
- `tests/e2e_capture_fixture.py` uses real Chrome screenshots of a synthetic ChatGPT-like RTL academic page. It exercises PNG, PDF and combined captures, mixed Persian/English, code, equation-like text, table and SVG-backed image, multiple segments, page review start/end inspection, deselection, forced-split warnings, pause/cancel, simulated PDF write and mid-page compression failures, automatic **PDF volume rollover** in PDF-only and combined modes, optional guarded Markdown and consecutive page numbering. The privileged `chrome.tabs.captureVisibleTab`, `chrome.downloads`, and folder interfaces are simulated; no live ChatGPT selector compatibility is claimed.
- `tests/structured_fixture.py` covers Persian RTL text, English terms, headings, bold/emphasis, code, tables, task checkboxes, self-contained PNG and LaTeX recovered from an annotated KaTeX structure. It verifies explicit failure for unsupported canvas, SVG artwork, merged tables, unannotated math and visually meaningful CSS background images.
- `tests/pdf_fixture.py` checks PDF page geometry, high-DPI capture, PDF recovery and rollover into ordered files when a small test-only compressed limit is reached. The safe offline HTML archive is built from complete numbered PNGs, opened again from `file://` with network requests blocked, and verified to render all images with no active scripts. A truncated PNG is rejected before archive generation.
- `tests/pdf_visual_fixture.py` loads the custom-encoded PDFs in Chrome's built-in PDFium renderer, screenshots the actual PDF viewer, aligns to the original PNG by colored geometric anchors, and checks pixel differences and aspect ratio. Measured mean maximum RGB-channel difference: **3.42/255 in Screen** and **0.84/255 in A4**; differences represent browser resampling and viewer zoom, and do not demonstrate text selectability. A4 MediaBox is **595.28 × 841.89 pt** (210 × 297 mm); Screen page proportions follow source CSS dimensions. PDFium is independent of the project's writer, but is one viewer implementation.

## Measured synthetic PDF encoding benchmark

**Machine-local measurement, 7 December 2026.** Installed Google Chrome, 1100 × 1350 CSS-pixel A4 source pages. Each image contains multiple lines of mixed-script text plus a moderately high-entropy audio-spectrogram-like chart. Code: `python chatgpt-notes-capture/tests/pdf_benchmark.py`. The command saves machine-specific JSON to the ignored `dist/pdf_benchmark_UNRELEASED.json`.

| Pages | Encode time | PDF size | Peak new Chrome process RSS | Peak sampled JS heap |
| ---: | ---: | ---: | ---: | ---: |
| 5 | 668 ms | 2.88 MiB | 534.6 MiB | 58.0 MiB |
| 20 | 2,040 ms | 11.65 MiB | 630.3 MiB | 113.0 MiB |
| 50 | 4,691 ms | 29.32 MiB | 680.2 MiB | 144.1 MiB |

These measurements exclude screenshot capture, user interaction, network image loading, actual Chrome downloads and disk write latency. RSS is the sum of sampled newly spawned Chrome processes, including overhead, not the extension's isolated private memory. Times and memory will vary by hardware and Chrome version. The 50-page sample approaches the **32 MiB per-volume** compressed-image safety cap; the updated implementation automatically saves completed lossless volumes and starts a fresh PDF when the next page would exceed that limit. A single over-limit page still requires smaller capture dimensions. **PNG + PDF** retains each saved page independently. PDF-only runs retain completed PDF volumes but have no backup for unsaved pages.

## Measured synthetic end-to-end Capture + disk-write benchmark

**Machine-local measurement, 7 December 2026.** The new `python chatgpt-notes-capture/tests/capture_benchmark.py` runs the shipping conversation, rendering, segmentation, capture and PDF modules against synthetic Persian/English academic replies, takes actual Chrome viewport screenshots and writes PNG/PDF bytes to temporary files on disk through a Python bridge. Chrome's privileged capture/download and File System Access APIs are **simulated**. It checks ordered filenames, saved page count, resulting PDF count, duration and memory. Machine-specific JSON is saved in ignored `dist/capture_benchmark_UNRELEASED.json`.

| Academic sections | Captured pages | Screenshot tiles | Capture + encode + disk-write time | Combined disk output | Approx. peak Chrome RSS |
| ---: | ---: | ---: | ---: | ---: | ---: |
| 5 | 5 | 3 | 4.59 s | 0.59 MiB | 581.0 MiB |
| 20 | 20 | 10 | 11.18 s | 2.36 MiB | 1,304.1 MiB |
| 50 | 50 | 25 | 25.05 s | 5.96 MiB | 858.4 MiB |

The sampled RSS values are nonmonotonic because they include multiple short-lived Chrome processes and background/renderer allocation effects; **do not use them as a precise isolated extension memory ceiling**. The captures use deliberately compressible gradient charts, unlike the more entropy-heavy PDF-only benchmark above. Both are needed to understand different workloads. Each run saved a single PDF because compressed page streams stayed below the 32 MiB threshold; automatic multi-volume rollover was independently exercised by unit and Chrome E2E tests at a forced test-size limit.

## Feature feasibility decisions

- **Raster Screen/A4 PDF:** reliable for the synthetic cases; preserves observed pixels and page order. It is intentionally not searchable or selectable.
- **Guarded Markdown:** implemented as an optional semantic supplement. Supports headings, paragraphs, code, simple regular tables, lists, links, locally embedded PNG and annotated TeX. Images linked by HTTPS may need an internet connection to display. Unsupported shapes cause errors before capture to prevent misleading omissions. Markdown does not preserve exact typography or page layout.
- **Offline visual HTML:** now available as an optional PNG-recovery output. It embeds each validated PNG in a static, CSP-locked page with no scripts, external stylesheets or network asset requests. It is visually faithful to previously captured pixels but **not semantic, searchable or selectable**.
- **Standalone semantic HTML:** deferred. Directly serializing the ChatGPT DOM is unsafe and incomplete offline: event attributes, scripts/SVG, remote fonts/images, CSS pseudo-elements, KaTeX dependencies and background graphics cannot yet be packaged with guaranteed safety and fidelity. Do not equate the visual HTML archive with semantic HTML.
- **Searchable text PDF:** deferred. A positional text overlay would need reproducible Persian glyph shaping, correct logical reading order, code and KaTeX accessibility and full bitmap alignment without invisible duplicate text. No such tested pipeline is present. Raster PDF remains the supported PDF type.

## Release blockers requiring user acceptance

1. Capture live logged-in ChatGPT conversations with Persian mixed RTL/LTR, real KaTeX, large tables, code, images and a long answer. Confirm loaded-reply coverage and no missing lines in the final PNG/PDF, at more than one device scale.
2. Verify both real destinations: Chrome Downloads and an explicitly authorized local folder, including revoked permissions, interrupted saves, file collisions, manifest history, and recovery after cancellation.
3. View Screen/A4 PDFs in a second independent PDF application and verify print preview/actual A4 legibility. Installed Chrome/Edge both use PDFium and are not independent renderers; Windows' PDF printer and Python Pillow write PDFs but do not supply a verified independent parser/viewer. A synthetic 50-page screenshot/encode/disk-write run now passes, but the live browser-extension workflow and native download memory still require acceptance.
4. Investigate any actual failures, rerun the affected tests, then obtain explicit publication authorization before a version bump, annotated Tag, Push or Release.
