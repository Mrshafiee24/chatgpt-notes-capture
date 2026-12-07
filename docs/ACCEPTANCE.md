# Pre-release acceptance matrix (unreleased)

**Status:** Synthetic checks are automated; real logged-in ChatGPT Chrome acceptance is pending. This file is a manual gate, not evidence that checks already passed.

| Area | Exercise | Expected result | Status |
| --- | --- | --- | --- |
| Persian academic note | Capture RTL Persian with English technical terms, real KaTeX, code, table, image and headings | Each visible element is present and legible, with correct direction | Pending live |
| Margin/overflow regression | Large first-heading margin; fixed-height child, tall chart and absolutely positioned content | No cropped text: complete capture or clear error | Synthetic passed; pending live |
| Custom rendering | Checkboxes, pseudo-icons, semi-transparent background and cropped images | Correct visible state and opaque PDF pixels | Synthetic passed; pending live |
| Output formats | PNG, PDF, PNG + PDF in Chrome downloads | Correct names, count and order; no empty output | Near-real Chrome E2E with mock downloads passed; pending live downloads |
| Destination permission | Chosen folder, expired permission and collision | Controlled error with no overwrites; downloads fallback is explicit | Unit tests for chosen-folder writes passed; actual permission pending |
| Page review | Deselect/reselect pages with forced split | Numbering starts at 1 without gaps, correct selected pages | Browser E2E page deselection, preview, forced warning passed; pending live |
| A4 / Screen | Save each PDF layout and print-preview in two PDF viewers | True A4 media box for print; no distortion, legible scale | Independent Chrome PDFium visual comparison passed; second external viewer pending |
| High-DPI | Record at 1x, 1.25x and 2x | PDF preserves available detail, PNG width unchanged | Synthetic 2x passed; other DPI pending |
| Recovery | Convert saved `1.png`, `2.png` into one PDF | Correct ordering and content without another ChatGPT capture | Synthetic Chrome passed; pending live |
| Incomplete recovery | Choose `1.png` and `3.png` without `2.png` | No PDF created; missing page number reported clearly | Synthetic Chrome passed |
| Interruptions | Pause, resume, cancel, close tab, change zoom, reload | No falsely completed jobs; correct recovery instructions | Mocked lifecycle + E2E pause/cancel and PDF failure passed; actual live recovery pending |
| Long conversation | 5, 20 and 50-page sessions | Bounded memory and no silently missing pages; log runtime/RAM | Synthetic encoding benchmark completed; 50-page real capture pending |
| PDF processing stress | Construct a synthetic 20-page PDF inside Chrome | All 20 pages encoded, no exception | Synthetic Chrome passed; live stress pending |
| Recent sessions / range | Revisit a finished capture and choose a loaded range | Session output link opens; exact reply range captured | Unit and synthetic UI passed; pending live |
| Structured Markdown | Preserve mixed Persian/English, headings, code, tables, annotated TeX | No silent omissions; unsupported DOM rejected explicitly | Chrome serializer and E2E tests passed; live KaTeX acceptance pending |
| Searchable PDF | Consider text layer with correct RTL logical order, equations and appearance | Never substitute defective text-PDF for accurate raster pages | Feasibility gate pending; only image PDF offered |
| Final package | Verify Unreleased ZIP, verify asset list and clean git status | No personal files included; all checks pass | Local build and verification required after final commit; publication sign-off pending |

## Manual release gate

Record Chrome version, display scaling, output directory type, session page count, screenshot comparison results, PDF viewer(s), peak browser memory, error messages and test date. Fix failures, rerun affected checks and only then bump `manifest.json`, rename the Unreleased changelog section to the approved version, commit and publish a signed-off tag. Do not equate synthetic fixture passes with final live acceptance.
