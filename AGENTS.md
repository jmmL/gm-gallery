# GM Gallery project instructions

## Mission

GM Gallery is an offline, Mac-first Electron app for a tabletop GM. The controller stays on the MacBook; an audience window shows only the selected artwork on an extended TV. It imports loose images and extracts embedded raster images from PDFs.

## Start here

- Install exact dependencies with `npm ci`.
- Run the full automated gate with `npm run verify`.
- Generate the representative PDF with `npm run fixture`.
- Launch locally with `npm start`.
- Read `docs/LOCAL_TESTING.md` before claiming Mac or external-display behaviour works.

Use Node.js 24 or newer. Do not commit `node_modules`, `.build`, `release`, generated `assets/icon.icns`, or user-library data.

## Product invariants

- Keep processing local and offline. Do not add uploads, telemetry, accounts, or network dependencies without explicit user approval.
- Never modify or delete a source PDF or source image. The app manages only its own copied library.
- PDF import means embedded raster artwork only. Do not silently replace it with full-page rendering.
- Keep the audience window visually clean: selected image on black, with no controls or filenames.
- `R` rotates the current image clockwise. `B` and `Esc` blank the audience display.
- Persist imported items, manual titles, and rotations across restarts.
- Prefer the first connected non-primary display for the audience window, and recover safely when displays are disconnected.
- The target package is unsigned Apple Silicon macOS for this prototype.

## Architecture map

- `src/main.js`: Electron startup and composition root.
- `src/windows/`: controller and audience window creation/placement.
- `src/ipc.js`: validated renderer-to-main command boundary.
- `src/services/catalog.js`: persistent metadata catalog.
- `src/services/images.js`: normalization, thumbnails, deduplication, and loose-image import.
- `src/services/pdf-import.js`: PDF.js operator traversal, extraction, and caption inference.
- `src/domain/`: pure naming, search, matrix, and presentation-state logic.
- `src/preload/`: narrow sandbox bridges.
- `src/renderer/`: controller and audience interfaces.
- `test/`: Node test suite, including a real PDF.js extraction path.
- `scripts/`: reproducible build, icon, and local fixture tooling.

Keep domain logic independent of Electron where practical. Keep renderer access behind preload APIs; do not enable Node integration in renderer windows.

## Change workflow

1. Read the relevant implementation and tests before editing.
2. For behaviour changes or fixes, write a focused failing test and verify the expected failure.
3. Make the smallest coherent change.
4. Run the focused test, then `npm run verify`.
5. If the change affects launch, PDF import, display selection, presentation, rotation, blanking, or persistence, run the matching steps in `docs/LOCAL_TESTING.md` on macOS.
6. For every new user-facing feature, increment the application version using semantic versioning and run `npm run dist:mac` to produce a fresh unsigned Apple Silicon DMG. Report the DMG path so the user can install and try it; the feature is not complete without this release artifact.
7. Summarize automated evidence separately from manual Mac evidence. Never imply that an external TV was tested when it was not.

## Decision-making autonomy

- Make reasonable product and implementation decisions when the user's intent is clear from their request, the existing interface, or established project patterns.
- Do not ask for confirmation about obvious, low-risk, reversible details. State the assumption when useful and continue.
- Ask only when a choice is consequential, difficult to reverse, materially expands scope, or cannot be inferred safely from the available context.

## Definition of done

- `npm run verify` exits successfully.
- No unexpected generated files are staged.
- New behaviour has automated coverage where feasible.
- Mac-specific behaviour has either fresh manual evidence or an explicit untested caveat.
- README and local-testing instructions match any changed command or user flow.
- Every new user-facing feature has a new semantic version and a freshly built Apple Silicon DMG whose path is reported to the user.
