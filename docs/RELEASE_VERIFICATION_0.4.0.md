# GM Gallery 0.4.0 release verification

Verified on 11 August 2026 on Apple Silicon macOS.

## Automated checks

- `npm run verify`: 112 tests passed; syntax, lint-style checks, and the production build completed.
- `npm run smoke`: passed when run with normal macOS GUI access. The sandboxed run could not launch Electron, so it was repeated outside the GUI sandbox.
- Packaged-app smoke test: `release/mac-arm64/GM Gallery.app/Contents/MacOS/GM Gallery --smoke-test` passed.
- Packaged `app.asar`: no `test`, `docs`, `scripts`, or local reference-PDF paths were included.

## Native UI rehearsal

The app was launched with an isolated temporary user-data directory and a disposable Peryton-style PNG containing a white edge background and enclosed white eye details.

- The inspector offered **Original** and **Transparent (remove white)** background modes.
- Transparent mode showed the removed edge background as checkerboard in the thumbnail and inspector preview.
- Enclosed white details remained opaque.
- The audience window showed the transparent pixels against its clean black canvas, with no controller UI.
- Blanking the audience window produced a fully black window.
- The transparent selection persisted after quit and relaunch.
- The isolated catalog recorded `"backgroundMode": "transparent"`.

No physical HDMI display was available for this verification, so EDID, overscan, and TV-specific behaviour remain unverified.

## Release artifact

- File: `release/GM-Gallery-0.4.0-arm64.dmg`
- Architecture: Apple Silicon (`arm64`)
- Signing: unsigned
- Disk image verification: valid (`hdiutil verify`)
- SHA-256: `98517365835ff7b651ee410767b68119fe81dc36180f62ebca0bc4611c6fb9ca`
