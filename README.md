# ChatGPT Notes Capture

A local-first Chrome extension for capturing rendered ChatGPT academic notes as sequential PNG images. Designed for long technical answers containing Persian and English text, equations, tables, and code.

**Development status:** experimental build (1.3.0). Static checks, protected-boundary and tile-coverage tests, and mocked Chrome job lifecycle tests pass; live-browser acceptance testing is pending. Do not treat the current build as a stable release.

## Install for development

1. Open `chrome://extensions` in Google Chrome.
2. Enable Developer mode and select Load unpacked.
3. Select the `chatgpt-notes-capture` directory in this repository.
4. Open an existing ChatGPT conversation, wait for the response to finish, and open the extension popup.
5. Select capture scope, image dimensions, numbering and output folder label. Keep the ChatGPT tab visible throughout capture.

Requires Chrome 106 or newer. Output is stored under Chrome's configured download directory, in `ChatGPT_Notes/<label>_<timestamp>_<random-id>/`.

## Architecture

| File | Responsibility |
| --- | --- |
| `manifest.json` | Manifest V3 configuration and permissions |
| `popup.html`, `popup.js`, `styles.css` | Settings and progress controls |
| `background.js` | Active-tab capture, download requests and job status |
| `content.js` | Assistant DOM selection, capture overlay and image assembly |
| `segment.js` | Pure content segmentation planner |
| `tests/*.test.js` | Planner and mocked Chrome lifecycle tests |

All paths in the table are relative to `chatgpt-notes-capture/`. That directory is the canonical source; extracted release copies are not development sources.

## Development checks

Requires Node.js 22 or newer. No npm dependencies are needed for the current checks.

```powershell
Get-ChildItem .\chatgpt-notes-capture\*.js | ForEach-Object { node --check $_.FullName; if ($LASTEXITCODE -ne 0) { throw $_.Name } }
node --test .\chatgpt-notes-capture\tests\background.test.js .\chatgpt-notes-capture\tests\segment.test.js
```

GitHub Actions runs syntax, manifest asset and unit-test checks on pushes and pull requests.

## Limitations

- All mode captures only assistant replies present in the DOM. Full conversation coverage is unverified.
- The capture overlay uses a cloned DOM; RTL, KaTeX, complex images, theme fidelity and overflow require real-browser testing.
- Chrome's visible-tab capture requires the target tab to remain active. The requested width cannot exceed the viewport width.
- The planner protects paragraph, equation, table, code, figure and list-item boundaries, and tries to keep headings with following content. Oversized protected groups may still require an explicit forced split. Replies above 250,000 CSS pixels fail explicitly. Screenshots are assembled incrementally using one cached viewport tile and one output canvas rather than retaining all viewport images.
- Downloads are counted only after Chrome reports completion. PNG content and real-browser behavior still require integration validation.

## Privacy

The extension operates locally and does not request credentials or intentionally transmit captured content to a third-party server. Never commit browser profiles, conversation screenshots, or local session data. The repository uses an explicit allowlist to keep these files out of version control.

See [extension documentation](chatgpt-notes-capture/README.md), [roadmap](ROADMAP.md), [changelog](CHANGELOG.md) and [contributing guidelines](CONTRIBUTING.md).
