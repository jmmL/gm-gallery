# GM Gallery — HDMI fixes design

## Goal

Make the selected-artwork inspector immediately usable, make the npm source-package contents match the project acceptance plan, and narrow physical second-display support and documentation to HDMI.

## Scope

- Keep the existing Electron display-selection behavior. An HDMI television connected as an extended display is already represented as a non-primary Electron display.
- Do not add AirPlay, USB-C display, wireless-display, or mirroring-specific behavior or acceptance requirements.
- Do not change PDF extraction, catalog persistence, image processing, audience rendering, or IPC contracts.

## Inspector fix

Selecting a gallery card already sets `hidden` correctly on the empty and populated inspector elements. The defect is in the stylesheet: the author rule `.inspector-empty { display: grid; }` overrides the browser's default hidden-element styling.

Add the narrow rule `.inspector-empty[hidden] { display: none; }`. This preserves the current layout while ensuring the selected preview, rename form, metadata, and action buttons replace the empty prompt immediately.

The renderer regression test must load the real controller stylesheet, select a card, and assert that the empty prompt computes to `display: none` while the populated inspector does not.

## Source-package fix

Electron Builder's `build.files` allow-list already keeps tests and documentation out of the `.app`, but it does not control `npm pack`. Add a top-level npm `files` allow-list for runtime source, built bundles, assets, and the README. `package.json` remains included automatically by npm.

The package-configuration test must assert the exact allow-list. Final verification must run `npm pack --dry-run --json` and confirm no tests, fixtures, internal plans, or setup scripts are included.

## HDMI-only documentation

Replace claims and acceptance steps for AirPlay or USB-C displays with HDMI-only wording in the README, local testing guide, original product design, original implementation plan, and historical verification caveat. The app must still support its single-display rehearsal window.

## Verification

- Observe each regression test fail before the implementation change.
- Run the focused tests after each fix.
- Run `npm run verify`, JavaScript syntax checks, Electron smoke mode, current runtime audit, and `npm pack --dry-run --json`.
- Build the unsigned Apple Silicon `.app`, DMG, and ZIP.
- Perform a fresh local Mac UI check showing that a card click immediately replaces the empty inspector prompt.
- Treat physical HDMI placement as unverified unless an HDMI display is actually connected during this work.
