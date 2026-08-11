# GM Gallery — transparent image backgrounds

## Goal

Let the GM switch an individual image between its original pixels and a transparent-background presentation, so artwork such as the Peryton can lose a white rectangular backdrop without changing the source PDF or loose-image file.

## Product decisions

- Add an **Image background** control to the selected-artwork inspector with **Original** and **Transparent (remove white)** choices.
- Persist the choice per catalog item and default every existing and newly imported item to **Original**.
- Treat the operation as non-destructive. Keep the normalized managed image unchanged and derive transparency only when GM Gallery serves that image.
- Remove only white or near-white pixels connected to an image edge. Preserve enclosed white details, such as an eye or highlight surrounded by the subject.
- Use a fixed conservative white threshold for this release. Do not add tolerance sliders or manual masking.
- Show transparency over a checkerboard in gallery thumbnails and the controller preview. The audience window remains the existing clean black canvas, so transparent areas appear black on the TV.
- Apply the selected background mode when combining managed images, while continuing to preserve every source item.

## Approaches considered

### Recommended: virtual transparent asset

Store only `backgroundMode: "original" | "transparent"` in the catalog. For a transparent item, append a validated query parameter to its existing `gm-image:` URL. The main-process asset service reads the unchanged managed PNG and generates an edge-connected transparent PNG on demand with Sharp.

This avoids extra derivative files, deletion recovery changes, stale thumbnails, and migration work. The controller, audience window, and combination service all use the same transformation.

### Stored derivative files

Generate full-size and thumbnail variants beside every original. This makes repeated reads cheap, but introduces four-file transactional deletion, crash recovery, orphan cleanup, and cache invalidation for a feature that may be used on relatively few images.

### Renderer-only chroma key

Remove white in canvas code inside each renderer. This avoids main-process work, but duplicates behaviour between thumbnails, preview, audience, and combination, and weakens the existing renderer isolation boundary.

## Architecture and data flow

`Catalog` validates and persists `backgroundMode`, defaulting missing values to `original`, and exposes `setBackgroundMode(id, mode)` with rollback if persistence fails.

The controller preload exposes `setImageBackground(id, mode)`. The `catalog:set-background` IPC handler validates the item ID and mode, updates the catalog, refreshes the audience item without unblanking a blank screen, publishes the new catalog snapshot, and returns it.

Catalog serialization uses `buildAssetUrl(kind, filename, { backgroundMode })`. Transparent URLs include `?background=transparent`; original URLs remain unchanged. Asset request parsing accepts only `original` and `transparent` and continues to reject invalid kinds, filenames, and traversal.

The asset service owns `removeEdgeConnectedWhite(image, processor)`. It decodes RGBA pixels, flood-fills white or near-white pixels from every image edge using four-way connectivity, clears alpha only for that connected region, and emits PNG bytes. Existing transparent pixels are traversable background. Pixels enclosed by non-background artwork remain unchanged.

`ImageService.combineManaged(ids)` applies the transformation before rotation and composition when a source item uses transparent mode.

## Presentation behaviour

Changing the selected image background immediately reloads the inspector and gallery URLs. `AudienceWindow.refresh(item)` updates the current presentation only when the same item is showing and preserves its current blank state. A blank TV therefore stays blank; the next reveal uses the new background.

Rotation, renaming, searching, held-item review, import learning, and source-image safety remain unchanged.

## Error handling and safety

- Reject unsupported background-mode values at both IPC and catalog boundaries.
- Surface transformation or persistence failures through the existing controller status bar.
- Never modify source files or the normalized managed original.
- Do not add network access, uploads, telemetry, accounts, or new dependencies.
- Keep the existing black, control-free audience window.

## Testing and verification

Use red-green TDD for:

- edge-connected white and near-white pixels becoming transparent;
- enclosed white detail remaining opaque;
- existing transparent pixels remaining transparent;
- asset URL/query validation and on-demand processing;
- catalog defaulting, persistence, invalid-mode rejection, and rollback;
- preload and IPC contracts;
- inspector selection and checkerboard presentation;
- audience refresh preserving blank state;
- combination applying a source item's transparent mode.

Then run the focused tests, `npm run verify`, `npm run smoke`, syntax checks, and the macOS controller-window workflow from `docs/LOCAL_TESTING.md`. Physical HDMI behaviour is unchanged and must not be claimed as tested without a real TV.

## Release

- Bump the user-facing feature release from `0.3.0` to `0.4.0`.
- Update the README and local test checklist.
- Produce a fresh unsigned Apple Silicon DMG at `release/GM-Gallery-0.4.0-arm64.dmg`.
- Preserve the unrelated local PDFs and exclude them from every commit and package.
