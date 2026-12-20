# Changelog

## 1.7.0-rc.3 — Dynamic charts and code capture

- Preserve rendered SVG, canvas, open shadow trees, completed animations and source chart pixels; composite captured chart bitmaps directly into PNG/PDF pages even when the overlay does not paint them.
- Align capture progress messages with the worker contract and optimize repeated PDF canvas readback.
- Preserve recognized editable code surfaces as non-editable rendered code while excluding unrelated input controls.
- Add browser regressions for missing chart pixels, hidden overlay graphics, PDF-only output, high DPI and editable code.
- Known limitations: unrecognized widgets, charts larger than the visible viewport, and live advanced code blocks still require acceptance. Native OS-folder permission recovery and a second independent PDF viewer remain stable-release gates.

## 1.7.0-rc.2 — Folder authorization and SVG capture reliability

Release candidate; stable promotion still requires native Chrome action-popup OS-folder and permission-lifetime acceptance. RC1 was tagged, but its release workflow failed before publication on a timing-sensitive corrupt-PNG test; RC2 includes the explicit asynchronous failure wait and preserves the earlier tag.

- Request folder read/write access only when the live permission is missing. Combine the explicit Capture action with authorization when necessary; keep the existing action popup open during normal chosen-folder captures instead of closing it at START. Page review and Chrome downloads retain their existing close behavior. This may help retain a temporary grant but cannot prevent browser revocation.
- Perform a real two-byte write, verification and cleanup in the new session folder before injecting capture scripts. Reuse authorized root and session handles for the active job, rehydrate after service-worker suspension, and recheck live permission without prompting. Retain the pending payload on recoverable revocation; never silently change destinations.
- Add regressions for a failed or cancelled write preflight, 70-page chosen-folder session and worker restart, one-action renewal and capture, and retained popup. Exercise preflight against native Edge OPFS; OS-folder selection and long-lived real grants are not yet verified.

- Fix false horizontal and vertical overflow errors for intentionally clipped SVG paths, including KaTeX stretchy accents and nested SVG viewports. Preserve source clipping in the capture overlay, ignore non-rendering SVG definition geometry, and use effective visible SVG bounds for pagination. Continue rejecting visible overflowing paths, oversized SVG viewports and clipped ordinary text. Add Chrome rendering and PNG/PDF capture regressions for the reported 7222px overflow at a 1100px capture width.

## 1.7.0-rc.1 — PDF, recovery and local capture reliability

Release candidate for 1.7.0. Automated checks and isolated browser tests cover the supported paths. Live ChatGPT capture, real OS-folder grant recovery, and a second independent PDF viewer remain stable-release acceptance gates.

- Lock recovery controls while PDF or offline HTML generation is in progress, keep one PDF layout for every volume, and accept uppercase PNG extensions consistently.
- Gate tagged publication on the complete automated browser and unit-test workflow. Publish RC tags as GitHub prereleases with explicitly named, verified archives.

- Retain pending PNG/PDF/PDF-volume/Markdown data when Chrome revokes a selected folder's write grant during saving. Show an action badge and allow same-folder authorization inside the active popup, retry the identical payload without recapturing, and keep destination switching locked. Preserve cancellation and inactivity watchdog behavior. Disable the saved-file shortcut when no file has actually been saved.

- Prevent false capture overflow failures from fully CSS-clipped accessibility duplicates (including KaTeX MathML), preserve visible formulas, allow inline prose wrapping and distinguish out-of-bounds geometry from nested horizontal clipping in diagnostics.

- Report a clear manual cleanup action when an interrupted direct write leaves a nonempty file that Chrome will not allow the extension to remove. Add Node coverage for permission revocation between `START` and writing a page, all five destination-locked capture phases, and an unremovable partial file. Extend the real Edge OPFS regression to inject a partial committed write, confirm rollback preserves prior output, and verify PNG/PDF/Markdown bytes exactly; OS-folder selection in the floating toolbar popup remains unverified.
- Accept controls from a verified standalone extension popup document without granting content scripts or unrelated extension pages privileged access; retain the normal action-popup trust path. Remove partially committed or size-mismatched new files rather than leaving invalid PNG/PDF recovery artifacts. Add a real Edge MV3 extension / native IndexedDB directory-handle / OPFS disk-write regression, separately from mocked browser tests; OS folder picker and restart persistence remain a manual acceptance gate.
- Serialize folder destination commits with capture starts in the MV3 service worker. Validate exact folder identity and live write permission, reject stale concurrent popup selections and changes during capture, and preserve the previous choice on IndexedDB, Chrome storage and authorization failures. Keep the saved-session file viewer read-only. Expand Chrome popup tests (including real IndexedDB record reload and click-time user activation) and concurrent Node worker tests; native folder picker and actual persisted grants still require manual acceptance.
- Move normal folder selection and write-permission renewal into the capture popup without opening a separate extension tab. Reuse the saved IndexedDB directory handle and valid Chrome grant, expose renewal only when necessary, preserve the previous destination on picker cancellation, and offer an explicit return to Chrome downloads. Add Chrome popup permission-state UI regression coverage; native extension-popup and restart persistence still require live acceptance.
- Automatically roll over long lossless image PDFs into consecutively numbered `notes_part_NNN.pdf` volumes at the 32 MiB compressed-stream limit, retaining already saved volumes and verifying contiguous page coverage before reporting success. Small sessions still receive a single `notes.pdf`.
- Rebuild long PDFs from existing PNGs using the same volume rollover, preserving complete sequence checks. Add a CSP-locked, fully offline image-based HTML archive with all selected PNG pages embedded and no copied ChatGPT DOM or external assets.
- Check the exact file byte count of completed Chrome downloads, reject mismatches, and test both destination modes, interrupted downloads, partial PDFs and volume counts.
- Add measured real-Chrome screenshot → PNG/PDF → disk-write benchmarks for 5, 20 and 50 academic sections, including sampled browser process RSS and output size. Clarify remaining Searchable PDF and semantic HTML fidelity blockers.
- Guard optional Markdown against silent omission of CSS background images and charts.
- Add near-real Chrome end-to-end screenshot capture regressions for PNG/PDF/both, RTL academic content, page review, forced-split warnings, cancellation, pause and PDF save/compression failures.
- Independently decode and rasterize Screen/A4 PDFs through Chrome PDFium and compare rendered pixels against the original PNG; benchmark 5/20/50-page A4 encoding time and process/JS memory.
- Retain completed PNG pages before attempting each corresponding PDF page; add a 15-minute MV3 watchdog for stalled jobs and a shorter cancellation timeout without terminating intentionally paused sessions. Avoid watchdog/download races and record Chrome restart/extension-update failures in recent session history.
- Add optional, guarded academic Markdown export for RTL text, headings, lists, tables, code, images and annotated TeX equations, with explicit rejection of unsupported or CSS-generated content; preserve PNG/PDF behavior and verify UTF-8 output in both destination modes.
- Improve measured-page review with start/end inspection and visible forced-split warnings; add test coverage for page deselection and consecutive numbering.
- Expand CI with installed-Chrome browser regressions and keep CI-generated ZIP explicitly named UNRELEASED.
- Prevent silent vertical cropping from collapsed margins or child overflow; fail explicitly if content extends past measured capture boundaries.
- Preserve computed pseudo-element content, Markdown checklist state and intended image crops; composite translucent backgrounds onto opaque page colors.
- Simplify the capture popup: one primary action and advanced settings hidden by default. Add print-ready A4 PDF layout and an A4 capture preset.
- Select a bounded range of loaded assistant replies, track progress within each reply and browse up to eight recent session results locally.
- Expose saved files from an authorized folder in the extension and freeze CSS animations where possible; reject unsupported animated GIF/SVG or visible video content explicitly.
- Build PDF images from 64-row strips to reduce peak processing memory. Add a local PNG-to-PDF recovery page for previously saved, numbered images.
- Refuse PDF recovery when selected PNG filenames have missing or duplicate page numbers, rather than silently producing incomplete notes.
- Add Chrome regressions for rendering edge cases, compact UI, true A4 geometry and PDF recovery.
- Verify a 20-page synthetic PDF build in installed Chrome; live large-conversation stress tests are still required.
- Support explicitly named development ZIP archives; keep versioned publishing gated on a tag and verified release readiness.
- Add selectable PNG, PDF, and PNG + PDF outputs to the capture popup.
- Generate one ordered `notes.pdf` directly from rendered page canvases using lossless RGB compression, including Persian RTL, formulas, and images as pixels.
- Preserve native Chrome screenshot detail in PDF pages up to 2x CSS resolution (subject to a 12 MP/page memory guard), without changing PNG dimensions or printed PDF page size.
- Save PDFs to either the authorized output folder or Chrome downloads, report PDF completion in job status, and include page/PDF metadata in export manifests.
- Add PDF-format and lifecycle regression tests; actual live ChatGPT PDF acceptance remains pending for stable publication.

## 1.6.3 — Repository organization and release packaging

- Add a deterministic, allowlisted extension ZIP builder with archive-content verification.
- Document the source tree, local validation, versioning and release process.
- Add release automation and validate the generated ZIP in CI.
- No functional capture changes; live acceptance for the 1.6.2 pause/resume behavior remains pending.

## 1.6.2 — Capture reliability and reflow

- Pause capture when the original tab or window loses visibility or focus; resume on return without resetting saved numbering.
- Discard in-flight screenshots when a tab activation or window-focus transition is detected; support cancellation while paused.
- Reflow wide prose, flex/grid containers and tables; retain explicit overflow errors for content that cannot fit.
- Fix HTML session-name pattern escaping and guard background script registration outside the extension runtime.
- Add regression tests for pause/resume, rapid focus transitions, wide content and Chrome form validation. Live acceptance of the new behavior remains pending.

## 1.6.1 — Academic capture and output management

- Support the observed modern ChatGPT assistant-response and response-body attributes alongside legacy selectors.
- Add H2-aware segmentation, 1100 × 1350 academic preset, configurable padding and persistent preferences.
- Add measured-page review and selection with consecutive PNG names starting at 1.
- Add optional local folder selection, direct writes, Chrome downloads fallback and capture manifest export.
- Add structural diagnostics without conversation text, modern DOM regression coverage and mocked output tests.
- Improve preference recovery, worker-response error handling, saved-file status and manifest review metadata.
- All 13 Node tests and both synthetic Chrome fixtures passed. User reported successful practical RC1 acceptance; no exhaustive browser matrix is claimed.

## 1.5.0 — Conversation coverage (experimental)

- Add a dedicated conversation module with ordered assistant discovery, message-ID deduplication and explicit loaded-message scope.
- Wait for recognized generation indicators to disappear and selected content to remain stable before capturing.
- Reject missing or ambiguous selected content and detect mutations, detached replies and scope changes during capture.
- Add synthetic Chrome conversation tests covering selection, stability, cancellation and failure cases. Live ChatGPT selectors and full conversation coverage remain unverified.

## 1.4.0 — Rendering fidelity (experimental)

- Add a dedicated rendering module to preserve computed typography, direction, text color and theme background.
- Preserve canvas pixels and selected image sources, wrap long code and detect horizontal overflow.
- Fail explicitly when visible images cannot decode or rendering assets time out.
- Add an installed-Chrome synthetic fixture for Persian RTL, LTR formula-like text, dark background, canvas pixels, overflow and broken images. Actual ChatGPT KaTeX and end-to-end screenshot validation remain pending.

## 1.3.0 — Intelligent segmentation (experimental)

- Protect structural content intervals and heading groups from avoidable cuts.
- Report forced cuts when a protected interval exceeds the image height budget.
- Assemble output incrementally with one cached viewport tile and one output canvas.
- Raise the per-reply height guard to 250,000 CSS pixels; add gap-free tile intersection tests and protected-boundary regression checks.
- Real Chrome rendering and memory profiling remain pending.

## 1.2.0 — Capture lifecycle (experimental)

- Persist job ownership and progress across service-worker restarts; allow one active capture globally.
- Bind capture requests to the original tab, window, document and job ID.
- Count only completed downloads; reject interrupted downloads, unexpected filenames and inconsistent completion counts.
- Detect viewport changes, tab navigation and cancellation; randomize output folder suffixes.
- Add mocked Chrome lifecycle tests. Real Chrome acceptance remains pending.

## 1.1.0 — Experimental prototype

- Add Manifest V3 extension for the existing ChatGPT tab.
- Add loaded-reply selection, viewport capture, block-aware segmentation and numbered PNG download requests.
- Add progress reporting, cancellation and a per-reply height limit.
- Add segmentation unit tests.
- Known gaps: live Chrome verification, download completion tracking, robust RTL and complex-content rendering, and full-conversation coverage.
