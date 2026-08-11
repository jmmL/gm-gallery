# GM Gallery 0.2.0 verification

Verification date: 11 August 2026 (Europe/London)

## Automated checks

- `npm run verify`: **88 tests passed, 0 failed**, followed by a successful production build.
- `node --check` over every JavaScript file in `src`, `scripts`, and `test`: no syntax errors.
- `npm run fixture`: regenerated both committed acceptance PDFs successfully.
- `npm run smoke`: Electron opened the real application in smoke mode and exited successfully on macOS. This check was run outside the filesystem sandbox so macOS could register the GUI application.
- `npm run dist:mac`: produced the unsigned Apple Silicon installer `release/GM-Gallery-0.2.0-arm64.dmg`.
- The packaged `GM Gallery.app` also passed its no-window smoke test directly from `release/mac-arm64`.
- `npm pack --dry-run --json`: successful; the package contains 34 runtime entries and excludes tests, documentation fixtures, and local source PDFs.
- Real PDF.js fixture coverage includes fragmented caption reconstruction, repeated furniture, nearby body prose, a held ornament, global image objects from `commonObjs`, individual bad pages, and embedded raster extraction.
- Catalog coverage includes version-1 migration, nested-folder cycles, unfiling on folder deletion, stars, tags, review state, held activation, lazy visual fingerprints, and rollback/completion of interrupted clear and remove transactions.
- Renderer and IPC coverage includes smart views, folder operations, stars, explicit tag-suggestion acceptance, editable import-rule thresholds, removal with and without learning, held-image resolution, and typed `CLEAR` confirmation.

## Representative game-book audit

The local `ExampleMountain_Hyperlinked.pdf` was imported into a disposable catalog without modifying the source file:

- 71 managed candidates: 52 active and 19 held.
- Import summary: 5 added, 47 needs review, 19 held, 28 duplicate encounters, 0 unsupported, and 0 page errors.
- 57 items are conservatively marked Needs Review across active and held content.
- Confident examples include **8: Koffing’s Lair**, **18: Hall Pit**, **Raticate**, **Mankey**, **Zubat**, **Haunter**, **Voltorb**, and **Pinsir**.
- Nearby rules prose such as Usage, Effect, Resistances, Vulnerabilities, and move descriptions is retained as review context rather than trusted as an automatic title.

## Installer checks

- DMG size: 148,187,976 bytes.
- SHA-256: `b0e91e869fd0672b056f5c50e4054680c2c9166deb13cd286bfea54560268141`.
- `hdiutil verify`: all partition and disk-image checksums valid.
- Packaged bundle version: 0.2.0.
- Main executable: Mach-O 64-bit ARM64.
- Code signing was intentionally skipped; the local prototype remains unsigned and unnotarised.

## Manual acceptance still required

The automated Electron smoke does not exercise a visible controller window or physical display. Before release, complete the checklist in `docs/LOCAL_TESTING.md`, especially:

- nested-folder, review, held, rule-editing, clear/reset, and relaunch persistence flows in the visible app;
- an extended HDMI display with presentation, rotation, blanking, disconnect, and reconnect;
- offline relaunch and import after dependencies are installed;
- first-launch behaviour for the unsigned, unnotarised app.
