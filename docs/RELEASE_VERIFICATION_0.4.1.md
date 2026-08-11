# GM Gallery 0.4.1 release verification

Verified on 11 August 2026 on Apple Silicon macOS.

## Automated checks

- `npm run verify`: 113 tests passed; syntax, lint-style checks, and the production build completed.
- The focused regression test first failed under the 0.4.0 transform because a `[200, 200, 200, 255]` white-matted rim remained opaque. It passed after the edge-aware white-key transform was implemented.
- `npm run smoke`: passed with normal macOS GUI access. The sandboxed Electron process aborted before app code ran, so the command was repeated outside the GUI sandbox.
- Packaged-app smoke test: `release/mac-arm64/GM Gallery.app/Contents/MacOS/GM Gallery --smoke-test` passed.
- Packaged `app.asar`: no `test`, `docs`, `scripts`, or local reference-PDF paths were included.

## Real Peryton rehearsal

The 0.4.1 development app was launched against an isolated copy of `/Users/jamielawler/Library/Application Support/gm-gallery/library`. The live catalog and source PDF were not modified.

- Searching for and selecting Peryton displayed **Transparent (remove white)** in the inspector.
- On the black audience canvas, the anti-aliased white halo seen in 0.4.0 was removed.
- Fine dark feather and antler tips remained visible.
- Pale teeth, highlights, claws, and tail details remained present rather than being globally keyed away.
- Switching to **Original** restored the unchanged white-backed managed image.
- The audience window remained a clean black canvas with no controller UI.

No physical HDMI display was available for this verification, so EDID, overscan, and TV-specific behaviour remain unverified.

## Release artifact

- File: `release/GM-Gallery-0.4.1-arm64.dmg`
- Architecture: Apple Silicon (`arm64`)
- Signing: unsigned
- Disk image verification: valid (`hdiutil verify`)
- SHA-256: `08894e104ce42a615f0482ab096242dac868263470a0253ac251d441f797eed3`
