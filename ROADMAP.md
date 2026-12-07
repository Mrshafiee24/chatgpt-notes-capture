# Roadmap

Versions 1.1.0 through 1.5.0 cover the repository baseline and M1–M4 implementation. Version 1.6.1 completes the initial academic capture workflow with user-reported practical acceptance. Future changes use semantic versioning; compatibility remains limited to tested workflows.

| Milestone | Scope | Acceptance gate |
| --- | --- | --- |
| M0 — Repository baseline | Source boundaries, documentation, CI | No private artifacts tracked; static checks pass |
| M1 — Capture reliability | Tab identity, job lifecycle, cancellation, screenshot validation, download completion | Failed or interrupted jobs never report completion |
| M2 — Segmentation and memory | Protected blocks, oversized elements, incremental image assembly | Ordered, gap-free bounded output; explicit forced cuts |
| M3 — Rendering fidelity | Persian RTL, mixed direction, KaTeX, tables, code, images, themes | Real Chrome fixture and conversation comparisons |
| M4 — Conversation coverage | Message detection, loaded-message accounting, dynamic rendering | Scope and omissions explicitly reported |
| M5 — Output and usability | Collision-safe folders, manifest, preferences, accessible controls | Repeated runs produce traceable output |
| M6 — Release validation | Browser integration matrix, regression tests, packaging | All acceptance criteria documented with evidence |

Work on one milestone at a time. Record implemented, statically validated, functionally tested, and target-environment verified separately.

## 1.6.1 release gate

Implementation through M5 is available in 1.6.1, including measured-page review and selection. Automated validation passed and the user reported successful practical RC1 acceptance. M6 sign-off is limited to this evidence; detailed per-case live logs and a broader browser matrix remain future validation work. Manual cut adjustment and theme conversion remain deferred. Image-only PDF output is available in the 1.7.0 release candidate awaiting live validation before stable publication.

## 1.7.0 release candidate

The next version now includes a Screen/A4 image-PDF writer, lossless high-density pages, PNG+PDF recovery, local Markdown export with refusal of unsupported semantic content, minimal capture controls, page-range selection, session history, improved forced-split review and a Chrome MV3 stalled-job watchdog. A near-real Chrome E2E test uses actual browser screenshots from a synthetic academic conversation. Independent PDFium Screen/A4 rasterization and 5/20/50-page processing benchmarks are recorded in `docs/VALIDATION.md`.

**Remaining stable-release gate:** confirm real logged-in ChatGPT selectors and complex Persian/KaTeX rendering, actual Chrome Downloads and authorized-folder permissions, a second external PDF viewer, and end-to-end memory for long conversations. An explicitly identified prerelease can be published after automated validation and publication authorization; do not promote it to stable before live acceptance.

Standalone **semantic** HTML and searchable text-PDF remain research candidates. Their implementation requires reliable resource packaging, CSS isolation, Persian logical text order and formula fidelity. The supported offline **visual HTML** uses embedded PNG pages with no copied active content and cannot be searched or selected. Until semantic fidelity is verified, image-based PDF remains the authoritative appearance-preserving output and Markdown is an optional semantic supplement.

## Latest long-session reliability improvements

PDF capture now rotates into separately saved lossless PDF volumes when 32 MiB of compressed page streams would be exceeded. Normal captures continue to save `notes.pdf`; large captures save all ordered `notes_part_NNN.pdf` files and list their exact page ranges in the capture manifest. Earlier completed volumes remain available after interruptions, while PNG + PDF continues to offer the strongest individual-page recovery. Chrome Downloads also verifies the expected number of bytes before incrementing saved-file counters. PNG-based recovery supports the same PDF volumes and a safe, static offline visual HTML archive with all PNGs embedded. This HTML is not semantic or searchable.

Real Chrome screenshot → PDF/PNG → Python disk-write tests now cover 5, 20 and 50 academic sections, in addition to the PDF-only processing benchmark. Native browser download and folder permission handling, true live ChatGPT, a second independent PDF renderer, and Searchable PDF still require separate acceptance. See `docs/VALIDATION.md`.
