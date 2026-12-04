# Roadmap

The initial manifest version (1.1.0) was retained for the repository baseline. Version 1.2.0 implements M1; version 1.3.0 implements the M2 segmentation and incremental assembly changes. Both remain experimental until live-browser acceptance. Future changes use semantic versioning; release readiness is tracked separately.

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
