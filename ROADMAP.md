# Roadmap

Versions 1.1.0 through 1.5.0 cover the repository baseline and M1–M4 implementation. M3 and M4 have passing synthetic Chrome fixtures; live ChatGPT acceptance is pending. All builds remain experimental until release validation. Future changes use semantic versioning; release readiness is tracked separately.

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
