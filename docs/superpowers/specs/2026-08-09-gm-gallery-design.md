# GM Gallery — prototype design

## Goal

GM Gallery is a local, double-clickable macOS application for presenting RPG artwork and maps on a horizontally placed second display. The GM searches and controls a persistent image library on the MacBook while players see only the selected image on a clean black screen.

The prototype succeeds when a GM can import a PDF, find an extracted illustration by an automatically suggested name, click it to display it on the TV, rotate it in 90-degree increments, and blank the TV without exposing the control interface.

## Product decisions

- Package the prototype as an Electron macOS application. This trades a larger app bundle for dependable multi-display control, local PDF processing, and a straightforward path to a double-clickable `.app`.
- Work entirely offline. PDFs, extracted images, titles, and library metadata never leave the Mac.
- Extract embedded raster artwork only. Do not render complete PDF pages and do not attempt to reconstruct vector or composite page artwork.
- Suggest names from the nearest useful text on the source page. Always allow manual renaming. Fall back to `<document> — page <n> — image <n>`.
- Keep the MVP focused: no accounts, cloud sync, AI recognition, campaigns, annotations, tokens, initiative, fog-of-war, or map grids.

## Operator experience

The controller window has a compact toolbar, search field, thumbnail grid, and selected-image inspector. The primary actions are:

1. **Import PDF** extracts embedded images into the persistent library.
2. **Add Images** copies ordinary PNG, JPEG, WebP, GIF, or AVIF files into the same library.
3. Typing in **Search** filters immediately across title, source document, and page number.
4. Clicking a thumbnail selects and immediately presents it.
5. Clicking the selected-image preview, clicking **Rotate**, or pressing `R` rotates it clockwise by 90 degrees on both the controller and audience display.
6. Clicking **Blank** or pressing `B` clears the audience display to black.
7. The inspector allows manual renaming. Rotation and titles persist between launches.

An import progress strip reports the current page and final counts for extracted, duplicate, decorative/small, and unsupported images. Errors identify the source document without blocking access to the existing library.

## Audience experience

The audience window contains only a black background and the current image, scaled to fit without cropping. It opens full-screen on the first non-primary display. Display connection changes are monitored; if a TV appears later, the audience window moves to it automatically.

If no second display exists, the app opens the audience output as a normal movable window for rehearsal. A controller action reopens or repositions it. The audience window never exposes filenames, controls, mouse chrome, notifications, or import state.

## Architecture

### Electron main process

Owns application lifecycle, native file pickers, display discovery, the audience `BrowserWindow`, catalog persistence, import jobs, and inter-process messages. Both renderer windows use isolated preload bridges; renderer code has no direct filesystem or Node access.

### Catalog service

Stores a versioned `catalog.json` plus `images/` and `thumbs/` beneath Electron's per-user application-data directory. Catalog writes use a temporary file followed by atomic replacement. Each item records:

- stable UUID;
- title and normalized search text;
- source PDF or source filename;
- one-based PDF page and image occurrence;
- image and thumbnail filenames;
- width, height, content hash, MIME type;
- rotation (`0`, `90`, `180`, or `270` degrees);
- creation timestamp.

Imported files are copied into the managed library so later movement of the source PDF or image cannot break a session. SHA-256 hashes prevent duplicate storage.

### PDF extraction service

Uses PDF.js locally to inspect each page's operator list. It accepts image and inline-image paint operators, skips masks, converts supported decoded pixel buffers to PNG, and records the image occurrence's approximate page transform. Images below 128 pixels on either side or 40,000 total pixels are treated as decorative and skipped. Identical decoded artwork is deduplicated across the document and existing catalog.

The naming service reads text items from the same page, rejects page numbers and implausible fragments, and scores remaining text by geometric distance from the image occurrence. The nearest useful string becomes the suggested title; otherwise the deterministic fallback is used. Suggested names are best-effort and never overwrite manual names.

Individual unsupported PDF image encodings are counted and skipped. A malformed page does not abort later pages; a PDF that cannot be opened fails as one import job without changing the catalog.

### Image processing service

Uses Sharp to normalize extracted and loose images, read dimensions, generate 480-pixel thumbnails, and encode PDF imagery as PNG. Animated loose images are imported as static first frames for the prototype.

### Renderer interfaces

The controller receives catalog snapshots and import progress, sends explicit commands, and renders local assets through a restricted custom protocol. The audience receives only present, rotate, and blank state. Shared presentation-state helpers ensure both windows apply the same fit and rotation rules.

## Data flow

1. The user chooses a PDF through the native picker.
2. The main process starts a single queued import job and streams progress to the controller.
3. PDF.js yields image buffers, placement data, and page text.
4. The importer filters, names, hashes, converts, and writes each accepted image and thumbnail.
5. The catalog commits after each completed page so an application interruption loses at most one page's work.
6. The controller receives the updated item list.
7. Selecting an item sends its managed image URL and saved rotation to the audience window.

## Reliability and safety

- Only one PDF import runs at a time; additional imports queue.
- Catalog parsing validates the schema. A corrupt catalog is preserved with a timestamped name and the app starts with an empty catalog plus a visible warning.
- Partial image files are written with temporary names and renamed only after successful conversion.
- Delete is available from the inspector only after confirmation and removes only the app-managed copy; source documents are never modified.
- PDF processing and all user data remain local.

## Testing

Automated tests cover title scoring and fallback naming, transform tracking, image-size filtering, search normalization, catalog validation/migration, deduplication, atomic catalog writes, presentation rotation, and blank/present state transitions.

Integration tests use generated fixture PDFs containing repeated images, inline images, nearby captions, masks, small decorations, and malformed data. Electron smoke tests verify that controller commands update a separate audience window and that reconnecting a mocked external display repositions it.

Manual macOS acceptance checks cover Apple Silicon packaging, PDF import, persistence after relaunch, external HDMI/AirPlay display selection, full-screen audience output, rotation, blanking, and operation with networking disabled.

## Prototype distribution

The project includes development and test commands plus an Electron Builder configuration that produces an unsigned Apple Silicon `.dmg` and `.zip` when run on a Mac. The prototype does not request Apple code signing or notarization; macOS may require the normal first-launch right-click/Open confirmation for an unsigned application.
