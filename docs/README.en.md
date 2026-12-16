# Yadban

**A personal browser memory for time, file metadata and your working day.**

Yadban helps you understand time spent on websites and revisit records of completed downloads and files selected for a page. Recording begins only when you enable it. The history stays in the current browser profile, with no account, backend or cloud sync.

![Yadban Persian dashboard with fabricated demonstration data](dashboard.png)

[فارسی](../README.md) · [Installation guide in Persian](INSTALL.fa.md) · [Privacy policy in Persian](PRIVACY.fa.md) · [Architecture](ARCHITECTURE.md) · [Security reporting](../SECURITY.md) · [Build prompt in Persian](PROMPT.fa.md)

## Download version 1.0.0

The [version 1.0.0 release](https://github.com/shayan1928/Yadban/releases/tag/v1.0.0) contains the packaged files and delivery notes. These are unsigned development packages.

| File | Download |
| --- | --- |
| Chrome and Edge desktop | [Chromium ZIP](https://github.com/shayan1928/Yadban/releases/download/v1.0.0/Yadban-1.0.0-chrome.zip) |
| Firefox | [Firefox ZIP](https://github.com/shayan1928/Yadban/releases/download/v1.0.0/Yadban-1.0.0-firefox.zip) |
| Complete source | [Source archive](https://github.com/shayan1928/Yadban/releases/download/v1.0.0/Yadban-1.0.0-source.zip) |
| File verification | [SHA-256 checksums](https://github.com/shayan1928/Yadban/releases/download/v1.0.0/SHA256SUMS.txt) |

Read the [installation guide](INSTALL.fa.md) and the [validation scope](VALIDATION.md) before installation.

<details>
<summary>View the dashboard at a narrow mobile width</summary>

![Yadban narrow-screen layout with fabricated data](mobile.png)

This image demonstrates the responsive interface. It does not establish operation on a physical Android device.

</details>

## What it helps with

See how much of your day went to each website. Mark your own work sites, such as ChatGPT, and compare their total with a daily goal. The initial goal is four hours and can be changed. Updating your work-site list also changes how saved history is classified.

Find the record of an image, video or document using its website, date, kind, direction and optional filename. File contents are never collected. A selection record shows that a file was chosen for a page and cannot confirm that the website completed an upload.

Review a day, seven days or thirty days using hourly activity and website rankings. Pause collection, exclude sites, delete metadata and export your remaining history from the same interface.

## Included in version 1

| Feature | Behavior |
| --- | --- |
| Active browser time | Counts eligible HTTP and HTTPS active tabs in a focused desktop window, using the browser’s idle signal |
| Work goal | User-defined work sites and an adjustable daily target, initially 240 minutes |
| Completed downloads | Optional metadata recording after consent and download permission |
| File selection | Optional metadata recording for standard file input changes and trusted file drops on top-level pages |
| File kinds | Image, video, audio, document, archive and other |
| Search and filters | Browse saved file metadata by its available fields |
| Controls | Pause, site exclusions, individual file-record deletion, host-history deletion and clearing all history |
| Retention | 30 days by default, configurable to 7 or 90 days, with a 15,000-file-record cap |
| Export | Local JSON and CSV files containing the stored history |
| Interface | Persian RTL dashboard and popup, Persian dates, local fonts and a narrow-screen layout |
| Demonstration | Fabricated data kept separate from real history, without starting recording |

All collection flags and filename retention start disabled. Enabling a capability does not import earlier activity or earlier download history. Names are retained only for future events when filename capture is enabled. Disabling filename capture does not remove names already stored.

## Install

Use the generated package for your browser. Extract the Chromium ZIP, open `chrome://extensions` or `edge://extensions`, enable Developer mode and choose **Load unpacked**. Select the extracted folder containing `manifest.json`. Open the Yadban icon and enable recording when ready.

For Firefox desktop, extract the Firefox ZIP and open `about:debugging#/runtime/this-firefox`. Choose **Load Temporary Add-on** and select its `manifest.json`. This temporary installation is removed when Firefox restarts. Normal permanent installation in release Firefox requires an XPI signed through Mozilla’s process. Renaming an unsigned ZIP does not sign it.

The generated packages are unsigned development distributions. This delivery does not include a Chrome Web Store listing, AMO approval or an already signed XPI. See the [full installation guide](INSTALL.fa.md) for official references, permissions and troubleshooting.

After enabling file-selection observation, reload already open pages. Custom website pickers, embedded frames and protected pages may not expose supported selection events.

| Platform | Project status |
| --- | --- |
| Chrome and Edge desktop | Manifest V3 development package, based on Chrome 120 or later |
| Firefox desktop | Separate package targeting Firefox 142 or later, temporary unsigned testing available |
| Firefox Android | Experimental, requires a development setup or a signed XPI for ordinary installation, no download recording |
| Chrome on Android or iOS | Does not run this package |
| Safari and iOS | Separate port and packaging required, not delivered here |

Physical Android testing has not been completed for this delivery. Firefox Android does not provide the same foreground-window signals as desktop. Where focus or idle support is unavailable, timing is limited to a maximum two-minute eligibility window after a direct event such as tab activation or navigation. Routine dashboard reads and alarms do not renew that window. Mobile totals may undercount substantially.

## What the time estimate means

Yadban counts eligible browser activity using active-tab, window-focus and idle signals. The idle threshold is 120 seconds. Reading or watching video without input can undercount, and some inactive time can be included before the browser declares idle. Work-site classification is a user label and does not measure work quality or prove attendance.

Chromium normally checkpoints every 30 seconds and Firefox every 60 seconds. Tab, focus and idle events also update the cursor. Gaps longer than 90 seconds and backward clock changes are not credited, helping avoid counting device sleep as website activity. Abrupt shutdown can lose the latest interval.

Only HTTP and HTTPS pages are eligible. Private windows, internal browser pages and excluded hosts are rejected. Day and hour use the device’s local timezone at collection time. Changing the timezone later does not rebucket historical totals.

## Data and privacy

Hourly totals store a hostname, local day, local hour and duration. File records store a timestamp, hostname, direction, kind, byte size and optional basename. Settings store consent choices, work sites, exclusions, goal and retention.

Full URLs, page titles, page text, conversations, form contents, keystrokes, passwords, cookies, access tokens, clipboard contents, local directory paths and file bodies are not retained in history. Browser APIs may transiently provide a tab URL or download path so the extension can derive the permitted metadata.

The history and settings use IndexedDB in the current browser profile. The live timing cursor uses session storage where supported. The extension has no telemetry or backend. Its interface content security policy blocks network connections and remote scripts, and assets are packaged locally.

Hostnames and filenames can still be private information. Local storage is not separately encrypted by the application. People or software with access to the browser profile may be able to access it.

Pausing preserves existing history. Excluding a domain applies to future collection for that domain and its subdomains. Host-history deletion removes saved data for exactly the selected hostname. Deleting a record removes Yadban’s metadata and does not delete the original file from disk or a website. Clearing all history restores default settings and disables recording.

Retention cleanup runs at the first tick of each local day and when settings change. It removes old data according to the selected window, and the file cap can remove old records earlier. No cleanup process runs while the browser is closed.

Exports are plain, unencrypted local files and can include all remaining hostnames and retained filenames. The selected chart period does not limit the full-history export. Store or share them accordingly. Clearing Yadban does not remove an earlier export or system backup. Importing exports and syncing between devices are not implemented.

## Preview

Open `extension/dashboard.html?demo=1` through a local static server to explore the interface with fabricated data. The demonstration does not start collection or add rows to real history. Project screenshots use that mode.

## Develop and build

The runtime uses plain JavaScript, HTML and CSS. The behavior tests use Node.js built-ins and packaging uses Python’s standard library.

```sh
node --test tests/*.test.mjs
python scripts/build.py
```

The build creates a Chromium ZIP, Firefox ZIP, source archive and `SHA256SUMS.txt` in `dist/`. Use `python scripts/build.py --out /path/to/output` to choose another output directory. It validates permissions, manifests, referenced files and icon dimensions. Archive entry order and timestamps are fixed for reproducible packages.

GitHub Actions runs syntax and behavior checks, validates both packages and compares a rebuild from the source archive. Automated browser-API simulations do not establish support on every physical device, and a passing workflow does not constitute store approval. Read the release’s actual validation scope before distribution.

[Architecture and test guidance](ARCHITECTURE.md) explain module boundaries, storage, timing assumptions and manual checks.

## Future directions

The following are proposed follow-up features and are not implemented in this version.

- Opt-in cross-device sync with end-to-end encryption and user-controlled keys
- A companion PWA for reviewing exported reports
- A Safari and iOS port and physical Android validation
- Project tags, daily notes and separate project goals
- Links to original files where platform permissions and capabilities permit them

## Issues and rights

Report ordinary bugs in the [project repository](https://github.com/shayan1928/Yadban) with the version, platform, browser and reproduction steps using fabricated records. Do not attach a real history export to a public issue. Follow the [security reporting guide](../SECURITY.md) for vulnerabilities.

No separate open-source license for the project code has been selected in this delivery. The bundled Vazirmatn font is distributed under the SIL Open Font License 1.1, included at `extension/fonts/OFL.txt`.
