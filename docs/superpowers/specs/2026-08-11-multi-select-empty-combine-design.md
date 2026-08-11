# GM Gallery — multi-select, empty-image learning, and image combination

## Goal

Let the GM act on several gallery images at once, teach imports to hold empty or nearly empty artwork, and turn separately extracted pieces of a page spread into one presentable managed image.

## Product decisions

- Build on the existing checkbox selection and batch-action interface.
- Keep all combination operations non-destructive: combining creates a new managed image and preserves every original.
- Combine selected images from left to right in selection order. Display numbered selection markers so the result is predictable.
- Apply each source item's saved rotation before composing it.
- Treat empty-image removal as a learnable and reversible import rule, not merely an audit label.
- Learned matches go to **Held from Imports**. They are never deleted automatically.
- Keep all processing local and use the existing Sharp dependency.

## Multi-selection

Each visible active image retains its selection checkbox. The batch bar exposes **Select all**, **Clear**, existing metadata actions, **Combine**, and **Remove**. Selection order is recorded and shown on selected cards. Select all appends the currently visible images in gallery order without disturbing already selected items.

Batch removal presents one confirmation containing the exact number of images. It uses a single validated IPC command, removes only managed images and thumbnails, blanks the audience if necessary, publishes one refreshed catalog snapshot, and clears removed IDs from the renderer selection. Source PDFs and loose-image files remain untouched.

Held items may be selected for ordinary batch curation but cannot be combined. Combine is enabled only when at least two active images are selected.

## Empty and near-empty learning

The image service measures `contentCoverage` for every normalized image. It downsamples the image to a bounded RGBA sample, finds the dominant quantized colour including transparency, and reports the fraction of pixels whose colour or opacity differs meaningfully from that background. The measurement is colour-independent, so white, black, coloured, and transparent blanks behave consistently.

Catalog items persist `contentCoverage` as a number from `0` to `1`. Existing items use a nullable field and are measured lazily when the user learns from them, so current libraries remain compatible.

The removal sheet adds **Remove + learn empty/near-empty** and an editable maximum meaningful-content percentage. The default threshold is the selected image's measured coverage rounded up conservatively. The rule retains the existing global/source scope choice and applies only to the selected item's source kind.

Import-rule validation adds an `empty` rule type with `maxContentCoverage` in the inclusive range `0`–`1`. A candidate matches when its measured coverage is at or below that threshold. Rule management displays and edits the threshold. As with existing rules, users can disable, delete, reset, or create exact-image exceptions by keeping a held match.

## Image combination

The batch bar's **Combine** action sends the ordered active IDs to one IPC command. The image service:

1. reads only the managed copies;
2. applies each saved quarter-turn rotation;
3. joins the images edge-to-edge on a transparent canvas, left to right, vertically centred without stretching;
4. stores one normalized PNG and thumbnail through the existing atomic managed-file path;
5. creates a normal active catalog item titled `<first title> — combined`.

The combined item inherits the common folder when every source shares one, otherwise it is Unfiled. Its tags are the case-insensitive union of source tags, its source is `Combined from <n> images`, and its rotation starts at zero. It is immediately searchable, editable, rotatable, removable, and presentable like any other active image. Import learning is skipped for this deliberate derived image.

Duplicate output is reported without adding a second catalog item. Any read, processing, write, or catalog failure removes temporary output and leaves the originals and catalog unchanged.

## Interfaces

- Preload adds `removeItems(ids)` and `combineItems(ids)`.
- IPC adds `catalog:remove-many` and `catalog:combine` with the existing UUID-array validation and idle-import guard.
- `ImageService.combineManaged(ids)` returns the newly added item or a duplicate result.
- `ImageService.ensureContentCoverage(id)` lazily measures and persists legacy items.
- `Catalog` adds persisted coverage updates and a batch-removal entry point while retaining single-item crash recovery.

## Error handling and safety

- Reject fewer than two combine IDs, held items, missing items, and oversized ID lists at IPC validation.
- Disable destructive and combination actions during imports.
- Show operation failures in the existing status bar.
- Never modify or remove source PDFs or loose images.
- Preserve the originals after successful combination.

## Testing and verification

Use red-green TDD for each behavior. Automated coverage includes ordered selection, select-all/clear, one-command batch removal, removal confirmation, coverage measurement, empty-rule validation and matching, held import behavior, lazy measurement, composition geometry and rotation, metadata inheritance, duplicate handling, preload/IPC contracts, and cleanup after failure.

Run focused tests after each feature, then `npm run verify`, JavaScript syntax checks, Electron smoke mode, and a fresh native controller-window check. Physical HDMI behavior is unchanged and must not be claimed as newly tested without real hardware.

## Version control

- Preserve the existing uncommitted curation implementation in a dedicated baseline commit, excluding the two local source PDFs.
- Commit multi-select and batch removal, empty-image learning, image combination, and documentation/version changes separately.
- Bump the backwards-compatible feature release from `0.1.2` to `0.2.0`.
