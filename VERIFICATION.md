# GM Gallery 0.1.0 verification

Verification date: 10 August 2026 (UTC)

## Automated checks

- `npm test`: **35 tests passed, 0 failed**.
- `npm run build`: controller, audience, sandboxed preload bundles, and ICNS icon generated successfully.
- `node --check` over every JavaScript file in `src`, `scripts`, and `test`: no syntax errors.
- `npm audit --omit=dev`: **0 runtime vulnerabilities**.
- Real PDF.js integration fixture: extracted a 200×200 embedded RGB image, inferred the nearby title “The Red Square,” and persisted the managed image and thumbnail.
- Local acceptance fixture generator: produced `test/fixtures/GM-Gallery-Test.pdf` with an embedded 200×200 image and nearby caption for repeatable Mac testing.
- Corrupt-catalog, duplicate-image, small-image, unsupported-image, bad-page, queued-import, rotation, blanking, search, IPC validation, renderer interaction, display-placement, and controller-close behaviours are covered by automated tests.

## Apple Silicon package checks

- Electron Builder produced `GM Gallery.app` for `darwin-arm64`.
- Main executable: Mach-O 64-bit ARM64.
- Sharp native module: Mach-O 64-bit ARM64 bundle.
- libvips dependency: Mach-O 64-bit ARM64 dynamic library.
- PDF.js canvas dependency: Mach-O 64-bit ARM64 dynamic library.
- Custom `icon.icns` is referenced by `CFBundleIconFile`.
- `unzip -t release/GM-Gallery-0.1.0-arm64.zip`: no compressed-data errors.
- The final ZIP preserves Electron Framework symlinks rather than dereferencing them.

## Limits of this verification

The build host is Linux without permission to access a graphical display or D-Bus. The packaged macOS application therefore could not be launched here, and actual HDMI/AirPlay monitor placement could not be exercised. Those behaviours are implemented and their pure geometry/state contracts are tested, but they still need the following short acceptance check on an Apple Silicon Mac:

- Control-click/Open succeeds for the unsigned application, or quarantine is removed as documented.
- Controller window opens and the audience window is black.
- Connecting an extended TV moves the audience window there full-screen.
- A representative RPG PDF imports embedded artwork and offers useful suggested names.
- Clicking a thumbnail presents it; `R` rotates it; `B` and `Esc` blank it.
- Renamed titles and rotations persist after relaunch.
- The app imports and presents with networking disabled.

The prototype is unsigned and not notarised. It is intended for local testing, not public distribution in its current form.
