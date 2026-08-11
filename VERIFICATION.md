# GM Gallery 0.3.0 verification

Verification date: 11 August 2026 (Europe/London)

## Automated checks

- `npm run verify`: **102 tests passed, 0 failed**, followed by a successful production build.
- `node --check` over every JavaScript file in `src`, `scripts`, and `test`: no syntax errors.
- `npm run smoke`: Electron opened the real application in smoke mode and exited successfully on macOS. This check was run with GUI access so macOS could register the application.
- `npm run dist:mac`: produced the unsigned Apple Silicon installer `release/GM-Gallery-0.3.0-arm64.dmg`.
- Catalog coverage includes atomic one-command batch removal, version-1 migration, nested-folder cycles, unfiling on folder deletion, stars, tags, review state, held activation, lazy visual fingerprints, lazy content-coverage measurement, and rollback/completion of interrupted clear and remove transactions.
- Import-learning coverage includes empty or near-empty detection, validated percentage thresholds, global and source-scoped matching, persistence, editable rules, and future matches being held rather than deleted.
- Combination coverage uses real image buffers and checks selection order, saved rotation, exact output pixels, vertical centring, tag union, folder inheritance, preserved originals, duplicate output, held-input rejection, and missing managed assets.
- Renderer and IPC coverage includes ordered multi-selection, Select all and Clear, one-command batch removal, empty/near-empty learning controls, combination, smart views, folder operations, stars, review state, held-image resolution, and typed `CLEAR` confirmation.

## Visible macOS UI acceptance

The source application was launched with `--force-renderer-accessibility` against an isolated temporary user-data directory; no production library content was changed.

- Three temporary images displayed with persistent selection checkboxes and a visible Select all control.
- Selecting all showed order badges **1**, **2**, and **3**, the exact `3 selected` count, Clear, Remove, and an enabled Combine action.
- Combine created **Left page — combined**, a 960 × 240px left-to-right result, while all three originals remained present. The new item inherited the common folder and the case-insensitive union of the source tags.
- The combined item was selected automatically and the status line reported `Combined 3 images.`
- The removal sheet for a uniform test image exposed **Remove + learn empty/near-empty**, its editable **Maximum meaningful content (%)** threshold, and global/source learning scope.
- The sheet also stated that the original PDF or image would not be changed.

## Installer checks

- DMG: `release/GM-Gallery-0.3.0-arm64.dmg`.
- DMG size: 148,192,679 bytes.
- SHA-256: `353e99619a789ba2857faab5dcf86b1b914e87907eef5ccc5df0012035067c8c`.
- `hdiutil verify`: all partition and disk-image checksums valid.
- Packaged bundle version: 0.3.0.
- Main executable: Mach-O 64-bit ARM64.
- Code signing was intentionally skipped; the local prototype remains unsigned and unnotarised.

## Checks still requiring the user's environment

- A physical extended HDMI display remains untested. The software checks do not establish real TV EDID detection, overscan, disconnect/reconnect behaviour, or television settings.
- First-launch Gatekeeper behaviour for the unsigned, unnotarised DMG remains a manual check.
- A direct no-window launch of the packaged executable could not be rerun because the desktop approval service had no capacity. The source Electron smoke, production build, DMG verification, bundle version, and executable architecture checks all passed.
