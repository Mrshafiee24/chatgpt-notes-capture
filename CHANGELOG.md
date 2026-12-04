# Changelog

## Unreleased

- Establish repository boundaries, development documentation and continuous integration.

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
