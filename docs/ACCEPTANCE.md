# 1.7.0 release candidate / stable acceptance matrix

**Status:** Synthetic checks are automated; real logged-in ChatGPT Chrome acceptance is pending. This file is a manual gate, not evidence that checks already passed.

| Area | Exercise | Expected result | Status |
| --- | --- | --- | --- |
| Persian academic note | Capture RTL Persian with English technical terms, real KaTeX, code, table, image and headings | Each visible element is present and legible, with correct direction | Pending live |
| Margin/overflow regression | Large first-heading margin; fixed-height child, tall chart and absolutely positioned content | No cropped text: complete capture or clear error | Synthetic passed; pending live |
| Custom rendering | Checkboxes, pseudo-icons, semi-transparent background and cropped images | Correct visible state and opaque PDF pixels | Synthetic passed; pending live |
| Output formats | PNG, PDF, PNG + PDF in Chrome downloads | Correct names, count and order; no empty output | Near-real Chrome E2E with mock downloads passed; exact-byte download validation in Node; pending live Chrome Downloads |
| Destination permission | Select folder inside action popup; reopen with granted, prompt and denied permissions; cancel picker, concurrent selections/START, storage errors, switch to downloads, restart Chrome | No extension tab for selection, no repeated Allow with valid grant, atomic destination commits, controlled error without overwrites or silent fallback | Chrome mocked-popup and worker race tests passed; all active capture phases reject destination changes. Edge native OPFS file handles, exact writes and restart passed; OS folder selection in floating toolbar popup, actual Downloads and OS-folder grant persistence pending live |
| Page review | Deselect/reselect pages with forced split | Numbering starts at 1 without gaps, correct selected pages | Browser E2E page deselection, preview, forced warning passed; pending live |
| A4 / Screen | Save each PDF layout and print-preview in two PDF viewers | True A4 media box for print; no distortion, legible scale | Independent Chrome PDFium visual comparison passed; second external viewer pending |
| High-DPI | Record at 1x, 1.25x and 2x | PDF preserves available detail, PNG width unchanged | Synthetic 2x passed; other DPI pending |
| Recovery | Convert saved numbered PNGs to PDF, large numbered volumes and offline HTML | Correct ordering/content, no scripts/network; partial exports never marked successful | Chrome PDF volume and offline-HTML tests passed; pending live |
| Incomplete recovery | Choose `1.png` and `3.png` without `2.png` | No PDF created; missing page number reported clearly | Synthetic Chrome passed |
| Interruptions | Pause, resume, cancel, close tab, change zoom, reload, revoke chosen-folder permission during SAVE | No falsely completed jobs; correct recovery instructions | Mocked lifecycle and revoked permission between START/SAVE passed; Edge native OPFS nonempty partial-file rollback passed; unremovable partial now generates actionable cleanup error; actual live recovery pending |
| Permission expiry at final PDF save | Capture a long PDF-only session, revoke folder write permission before final save, renew from the popup | Pending output is retained, no recapture, same destination, Completed only after successful write | Mocked 70-page worker regression and Chrome synthetic screenshot E2E passed; native OS grant renewal pending live |
| Long conversation | 5, 20 and 50-page sessions | Bounded memory and no silently missing pages; log runtime/RAM | 5/20/50-section actual Chrome screenshot + Python disk-write benchmark passed; native APIs pending |
| PDF volume rollover | Force PDF compression to exceed per-volume threshold | Save every `notes_part_NNN.pdf` with continuous page ranges; fail if a part is absent | Node + Chrome E2E + recovery test passed |
| PDF processing stress | Construct a synthetic 20-page PDF inside Chrome | All 20 pages encoded, no exception | Synthetic Chrome passed; live stress pending |
| Recent sessions / range | Revisit a finished capture and choose a loaded range | Session output link opens; exact reply range captured | Unit and synthetic UI passed; pending live |
| Structured Markdown | Preserve mixed Persian/English, headings, code, tables, annotated TeX | No silent omissions; unsupported DOM rejected explicitly | Chrome serializer and E2E tests passed; live KaTeX acceptance pending |
| Searchable PDF | Consider text layer with correct RTL logical order, equations and appearance | Never substitute defective text-PDF for accurate raster pages | Feasibility gate pending; only image PDF offered |
| Offline HTML | Open archived PNG pages in `file://` Chrome with network blocked | All images render, page order intact, no scripts or network dependencies | Chrome test passed; image-based, not semantic or searchable |
| Final package | Verify explicitly versioned candidate ZIP, verify asset list and clean git status | No personal files included; all automated checks pass | Candidate publication authorized; stable sign-off remains pending |

## Manual release gate

For the native Windows permission check, use a separate browser profile with
the tagged unpacked extension and a new empty temporary output directory.
Open a completed, non-private test conversation, invoke the toolbar popup,
choose the temporary directory and approve the browser's real write prompt.
Record browser version and the number of prompts. Run a long PDF capture with
the popup open; repeat with the popup closed after starting. Reopen the popup
and record the displayed permission state before any renewal. If access is
revoked during saving, renew the same destination and confirm that the
pending output completes without a new capture. Check PNG and PDF files on
disk and repeat after a normal browser restart. Cancel a picker and verify
the prior destination remains selected. Do not use personal folders or
automatically approve security prompts. Record any failed selection or
unavailable interaction as unverified, not a passing native grant test.

Record Chrome version, display scaling, output directory type, session page count, screenshot comparison results, PDF viewer(s), peak browser memory, error messages and test date. Fix failures and rerun affected checks. The release candidate can be published with these limitations explicitly documented. Before stable publication, complete the live acceptance checks, obtain approval, remove the RC `version_name` from the manifest, update the changelog and publish the approved stable tag. Do not equate synthetic fixture passes with final live acceptance.
