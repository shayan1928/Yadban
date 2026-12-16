# Security reporting

Yadban stores browsing metadata locally. A report should help reproduce an issue without exposing a person’s browsing history, file names or exported data.

## Report a vulnerability

Use the repository’s **Security → Advisories → Report a vulnerability** option when private vulnerability reporting is enabled. If that option is unavailable, open a minimal issue asking the maintainer to establish a private reporting channel. Do not publish exploit details or private records in that initial issue. This repository does not advertise a dedicated security email address.

Include the extension version, browser and operating system version, the affected module, expected and actual behavior, and reproduction steps using fabricated sites and filenames. Explain the impact and whether it depends on optional permissions. Remove credentials, exported history, sensitive URLs and local paths.

## Security model

- Recording starts disabled and optional download, page access and filename capture require user choices.
- Only normal HTTP and HTTPS pages are eligible. Private contexts and excluded sites are rejected.
- The background validates content-script senders, timestamps, consent state and current permissions.
- Administrative messages are restricted to the extension’s own interface pages.
- The extension has no telemetry or remote backend, and extension-page connections are blocked by its content security policy.
- The database and local exports are not separately encrypted. Device and browser-profile access remain material risks.

Reviewers should pay particular attention to consent changes during queued events, permission revocation, source-host exclusions, incognito handling, unsafe rendering of metadata, CSV formula injection, duplicate completion events and time-accounting races.

## Supported release

This source delivery is version 1.0.0. No long-term security support window or store review is claimed. Check the repository’s latest release notes for fixes and distribution status before installing a package. Generated ZIPs are unsigned.

Use fabricated data in public bug reports and screenshots. Never upload a real history export to reproduce a UI problem.
