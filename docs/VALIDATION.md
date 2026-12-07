# Unreleased development validation evidence

These are reproducible local tests of the code after `e57348e`. **No test here used the user's logged-in ChatGPT tab, captured private conversation content, or accessed the real Chrome Downloads/File System Access APIs.** The current public release remains 1.6.3. This validation is required evidence for a future user-approved release, not approval to publish.

## Browser and unit coverage

- JavaScript unit tests cover MV3 job ownership and lifecycle, stale-capture watchdog behavior, cancellation, pause/resume, numbered PNG and direct-folder output, Markdown metadata, PDF geometry, compression and segmentation.
- `tests/e2e_capture_fixture.py` uses real Chrome screenshots of a synthetic ChatGPT-like RTL academic page. It exercises PNG, PDF and combined captures, mixed Persian/English, code, equation-like text, table and SVG-backed image, multiple segments, page review start/end inspection, deselection, forced-split warnings, pause/cancel, simulated PDF write and mid-page compression failures, optional guarded Markdown and consecutive page numbering. The privileged `chrome.tabs.captureVisibleTab`, `chrome.downloads`, and folder interfaces are simulated; no live ChatGPT selector compatibility is claimed.
- `tests/structured_fixture.py` covers Persian RTL text, English terms, headings, bold/emphasis, code, tables, task checkboxes, self-contained PNG and LaTeX recovered from an annotated KaTeX structure. It verifies explicit failure for unsupported canvas, SVG artwork, merged tables and unannotated math.
- `tests/pdf_visual_fixture.py` loads the custom-encoded PDFs in Chrome's built-in PDFium renderer, screenshots the actual PDF viewer, aligns to the original PNG by colored geometric anchors, and checks pixel differences and aspect ratio. Measured mean maximum RGB-channel difference: **3.42/255 in Screen** and **0.84/255 in A4**; differences represent browser resampling and viewer zoom, and do not demonstrate text selectability. A4 MediaBox is **595.28 × 841.89 pt** (210 × 297 mm); Screen page proportions follow source CSS dimensions. PDFium is independent of the project's writer, but is one viewer implementation.

## Measured synthetic PDF encoding benchmark

**Machine-local measurement, 7 December 2026.** Installed Google Chrome, 1100 × 1350 CSS-pixel A4 source pages. Each image contains multiple lines of mixed-script text plus a moderately high-entropy audio-spectrogram-like chart. Code: `python chatgpt-notes-capture/tests/pdf_benchmark.py`. The command saves machine-specific JSON to the ignored `dist/pdf_benchmark_UNRELEASED.json`.

| Pages | Encode time | PDF size | Peak new Chrome process RSS | Peak sampled JS heap |
| ---: | ---: | ---: | ---: | ---: |
| 5 | 668 ms | 2.88 MiB | 534.6 MiB | 58.0 MiB |
| 20 | 2,040 ms | 11.65 MiB | 630.3 MiB | 113.0 MiB |
| 50 | 4,691 ms | 29.32 MiB | 680.2 MiB | 144.1 MiB |

These measurements exclude screenshot capture, user interaction, network image loading, actual Chrome downloads and disk write latency. RSS is the sum of sampled newly spawned Chrome processes, including overhead, not the extension's isolated private memory. Times and memory will vary by hardware and Chrome version. The 50-page sample approaches the existing 32 MiB compressed-image safety cap. A workload with more complex images could fail sooner; do not infer that every 50-page job succeeds. For long captures choose **PNG + PDF**, whose PNG pages are saved before each PDF compression step and can be recovered independently. PDF-only runs have no durable page backup until their PDF save succeeds.

## Feature feasibility decisions

- **Raster Screen/A4 PDF:** reliable for the synthetic cases; preserves observed pixels and page order. It is intentionally not searchable or selectable.
- **Guarded Markdown:** implemented as an optional semantic supplement. Supports headings, paragraphs, code, simple regular tables, lists, links, locally embedded PNG and annotated TeX. Images linked by HTTPS may need an internet connection to display. Unsupported shapes cause errors before capture to prevent misleading omissions. Markdown does not preserve exact typography or page layout.
- **Standalone HTML:** deferred. A safe export requires isolation and sanitization of active content, embedded assets, font resources and ancestor-dependent CSS while maintaining RTL layout; the current capture renderer cannot guarantee a trustworthy offline file.
- **Searchable text PDF:** deferred. A positional text overlay would need reproducible Persian glyph shaping, correct logical reading order, code and KaTeX accessibility and full bitmap alignment without invisible duplicate text. No such tested pipeline is present. Raster PDF remains the supported PDF type.

## Release blockers requiring user acceptance

1. Capture live logged-in ChatGPT conversations with Persian mixed RTL/LTR, real KaTeX, large tables, code, images and a long answer. Confirm loaded-reply coverage and no missing lines in the final PNG/PDF, at more than one device scale.
2. Verify both real destinations: Chrome Downloads and an explicitly authorized local folder, including revoked permissions, interrupted saves, file collisions, manifest history, and recovery after cancellation.
3. View Screen/A4 PDFs in a second independent PDF application, verify print preview and actual A4 legibility, and check a 50-page end-to-end run including screenshot/download runtime and peak memory.
4. Investigate any actual failures, rerun the affected tests, then obtain explicit publication authorization before a version bump, annotated Tag, Push or Release.
