# Version 1.0.0 validation

Validation date was December 16, 2026. Tests used isolated browser profiles, controlled pages and fabricated file metadata. No personal browsing history was used for screenshots or fixtures.

This report records the achieved scope. The packages remain unsigned development builds. Marketplace review and physical mobile testing are separate work.

## Environment

| Component | Environment used |
| --- | --- |
| Host | Windows |
| Behavior tests | Node.js 26.13.0 with the built-in test runner |
| Build tool | Python 3.14.5, standard library |
| Actual extension browser | Chromium 133.0.6943.16 from the official Playwright 1.50.1 distribution |
| Interface layouts | 1440-pixel desktop and 390-pixel narrow viewport |
| Android hardware | Not tested |
| Firefox runtime | Not tested in a live Firefox installation for this delivery |

The runtime test used the official Chromium distribution listed above. A narrow viewport verifies layout and does not verify Android installation or API support.

## Dependency-free behavior tests

All 32 tests passed, with zero failures and zero skipped tests, using the committed suite.

```sh
node --test tests/*.test.mjs
```

| Area | Covered cases |
| --- | --- |
| Timing | Activation and navigation, previous-host accounting, normal focused tabs, idle, private and excluded contexts, local hour and midnight, long gaps, clock rollback, API failure and worker restore |
| Mobile fallback | Direct events establish a bounded estimate, passive alarms and snapshots do not extend the two-minute window |
| Downloads | Completed-only events, one-ID lookup, duplicate handling boundaries, permissions, private downloads, excluded sources, old events and extension-generated files |
| File selection | Trusted gesture gate, top-level sender checks, permission and consent rechecks, stale events, bounded metadata and filenames disabled by default |
| Settings and access | Domain normalization, invalid or oversized patches, consent timestamps, extension-page administrative access and Android download restriction |
| Storage orchestration | Serialized browser events, clearing disables collection and persistence errors stop subsequent recording |

These tests simulate browser APIs and validate program behavior under those contracts. They do not by themselves establish browser compatibility.

## Actual extension smoke test

The production extension loaded in a separate Chromium profile, and its dashboard loaded without JavaScript errors. The initial snapshot had recording disabled and an empty history.

The environment initially reported a focused window and an idle operating system. Recording zero time under that state was the expected result. To exercise the remainder of the timing path, the test temporarily replaced only `chrome.idle.queryState` inside the test worker with an active result. Actual tab and window APIs, the extension worker and IndexedDB remained in use. No such override is in the shipped source.

Under that controlled active-idle signal, the following checks passed.

- An eligible active test page accumulated time in its hostname bucket.
- Pausing left totals unchanged during the subsequent wait.
- Enabling download recording without its optional grant returned `permission-required`.
- The dashboard produced downloadable JSON and CSV files that were saved and parsed.
- Deleting the exact test hostname removed its report data.
- Clearing history returned empty totals and files, reset settings and left recording disabled.

This is a live extension and persistence smoke test with one explicitly controlled OS signal. A fully natural timed desktop session with real human input, sleep, lock and restart remains a recommended manual release check.

## Live file-metadata test

A separate live Chromium test exercised the file observer, native selection events, download completion and persistence against a controlled local HTTP page. It selected a fabricated 38-byte PDF and downloaded a fabricated 20-byte file. The following checks passed.

- Dynamic selection-observer registration was active.
- Selection and completed download produced the correct direction, host, kind and size metadata.
- Filenames remained empty by default.
- Opting in to names retained a later test filename, including a formula-like name that was guarded in CSV export.
- Pausing recording and excluding the test host prevented new selection records.
- Single-record deletion and clearing history removed the expected metadata.

Only the work-only test manifest pregranted download and HTTP or HTTPS host access to avoid automating native permission prompts. The shipped manifest keeps those permissions optional. Native optional-permission prompt acceptance was not tested. Permission denial and rechecks were covered separately by the production-manifest smoke test and the behavior suite. The metadata checks did not override the idle API.

## IndexedDB and interface checks

A separate IndexedDB smoke test used `fake-indexeddb` to exercise checkpoint replay protection, retention pruning, file deduplication, the 15,000-record cap, exact-host deletion and clear. Those checks passed. The committed dependency-free suite uses controlled storage fixtures, while this supplementary smoke test exercised the IndexedDB implementation in a simulated database environment.

The interface audit used a controlled extension API fixture. It verified the following behaviors successfully.

- Hostile file-name text rendered as text and did not inject an image element or execute script.
- Leading whitespace before a spreadsheet formula marker was guarded in CSV output.
- The home report updated on refresh.
- Refresh preserved an active file search and an unfinished goal input.
- A late snapshot did not overwrite the result of pausing collection.
- Demo mode made zero runtime calls and displayed five fabricated files for today and 29 in the week view.

Desktop and narrow screenshots used fabricated demonstration data. The checked layouts showed no horizontal overflow and no JavaScript errors. The screenshots are documentation assets at `docs/dashboard.png` and `docs/mobile.png`.

## Distribution limits

- Firefox output has a separate manifest but no live Firefox runtime validation is claimed here.
- Android has no physical-device validation. Download recording is unavailable in the Firefox Android target and foreground timing uses a conservative fallback.
- Chrome mobile, Safari and iOS do not have an installable package in this delivery.
- The packages have no store signature or approval. Firefox requires signing for ordinary permanent distribution.
- Cross-device sync, encrypted backups and export import are not implemented.
- The local database and exported files are not independently encrypted by Yadban.

The build script validates both manifests, referenced assets and icon dimensions and emits reproducible archives with SHA-256 checksums. GitHub Actions repeats syntax checks, behavior tests, packaging and source-archive rebuilding. Consult the actual workflow result for the published commit when checking its CI status.
