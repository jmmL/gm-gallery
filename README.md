# GM Gallery

GM Gallery is an offline Mac app for presenting RPG maps, clues, and monster artwork on a second display. The MacBook shows a searchable thumbnail library and controls; the connected TV shows only the selected image against black.

## Open this as a Codex project

This folder is a ready-to-use Git repository with project guidance in `AGENTS.md`. In Codex, choose **Open folder** and select this folder. Codex will automatically load the app's architecture, constraints, verification commands, and definition of done.

For the quickest hands-on Mac test, double-click **Setup and Test GM Gallery.command**. It installs exact locked dependencies, runs the automated checks, creates simple and multi-page sample PDFs, and launches the app. The samples are written beneath `test/fixtures`.

The equivalent Terminal workflow is:

```bash
npm ci
npm run test:local
npm start
```

See `docs/LOCAL_TESTING.md` for the external-TV acceptance checklist and useful prompts to give Codex.

## What the prototype does

- Extracts embedded raster images from PDFs without uploading the PDF.
- Analyses PDF figures, columns, captions, and heading hierarchy locally, then sends uncertain names to a persistent review view.
- Imports loose PNG, JPEG, WebP, GIF, and AVIF files.
- Organises artwork into nested source folders, with stars and editable tags.
- Searches titles, confirmed tags, folder paths, source filenames, and page numbers.
- Holds small or learned decorative matches for review instead of silently discarding them.
- Selects several images for batch filing, tagging, starring, review, or removal.
- Learns to hold empty or near-empty images using an editable meaningful-content threshold.
- Combines selected image pieces from left to right into a new managed image while preserving every original.
- Uses an edge-aware white-screen key to remove connected white backgrounds and anti-aliased edge fringe without changing the managed original or source file.
- Removes individual managed copies with an explicit optional learning signal.
- Clears all managed library content without deleting source files or learned import rules.
- Presents an image on the first connected non-primary display.
- Rotates the selected image in 90-degree steps.
- Blanks the player screen instantly.
- Keeps the managed library, renamed titles, and rotations between sessions.

## Install the supplied Apple Silicon app

1. Open `GM-Gallery-0.4.1-arm64.dmg`.
2. Drag **GM Gallery.app** into Applications.
3. On first launch, Control-click the installed app, choose **Open**, then confirm.

The prototype is unsigned and not notarised. If macOS still reports that it cannot be opened, either build it locally using the instructions below or remove the downloaded-file quarantine once in Terminal:

```bash
xattr -dr com.apple.quarantine "/Applications/GM Gallery.app"
```

After installation, GM Gallery is an ordinary double-clickable app and does not require Terminal or an internet connection.

## Build the app locally

The supplied project builds an unsigned Apple Silicon application for macOS 13 or later. The build needs internet access once to download its dependencies; the finished app works offline.

1. Install the current [Node.js LTS](https://nodejs.org/) if it is not already installed.
2. Double-click **Build GM Gallery.command**. If macOS blocks the script, Control-click it and choose **Open**.
3. When the `release` folder opens, install `GM-Gallery-0.4.1-arm64.dmg`.
4. On first launch, Control-click **GM Gallery.app**, choose **Open**, then confirm. This is necessary because the prototype is not signed or notarised.

You can instead build from Terminal:

```bash
npm install
npm run dist:mac
```

During play, GM Gallery is an ordinary double-clickable app and does not require Terminal.

## At the table

1. Connect the TV by HDMI.
2. In **System Settings → Displays**, choose **Use as Extended Display**, not mirroring.
3. Open GM Gallery. Its black audience window moves to the first external display automatically.
4. Select a parent folder if required, then choose **Import PDF** or **Add images**. A source-named child folder is created automatically.
5. Use **Needs Review** to correct uncertain names and **Held from Imports** to keep or discard filtered artwork.
6. Search or browse folders, then click a thumbnail to show it to the players. Star useful table images and add confirmed tags in the inspector.
7. Use thumbnail checkboxes to select several images. The numbered markers show their order; **Select all**, **Clear**, and the batch bar provide multi-image actions.
8. For artwork extracted as separate parts of a page spread, select the left piece first and each following piece in order, then click **Combine**. The new combined image is added to the library and the originals remain.
9. Use **Image background → Transparent (remove white)** to apply an edge-aware white-screen key. It removes white or near-white background connected to the image edges, including the white fringe blended into anti-aliased silhouettes, without globally erasing enclosed pale details. The checkerboard preview shows the transparent area; **Original** restores the unchanged artwork.
10. Click the large preview or press `R` to rotate clockwise.
11. Press `B` or `Esc` to blank the TV. **TV window** reopens or repositions the audience output.

## PDF limitations

This prototype deliberately extracts embedded raster artwork only. It will not extract:

- vector illustrations;
- complete rendered pages;
- maps assembled from several PDF objects;
- image masks without their parent artwork;
- unreadable or extremely tiny raster objects below 16 pixels on an edge or 256 total pixels.

The default **Small PDF assets** rule holds images below 128 pixels on an edge or 40,000 total pixels in **Held from Imports**. Keeping one creates an exception; removing an image with **Remove + learn** can add an explainable size, empty/near-empty, or near-decoration rule. Empty-image learning measures meaningful pixels against the dominant background colour, and future matches are held for review rather than deleted. PDF internals are inconsistent, so the import summary separates added, needs-review, held, duplicate, unsupported, and failed-page counts.

Automatic names are confidence-based. An authored figure caption takes priority; otherwise the importer uses the owning layout-region heading or a unique page heading. Body prose, ambiguous multi-entry pages, and continuation artwork receive a source/page fallback and enter **Needs Review**. Confident document context becomes a searchable tag, while carried or uncertain context remains a suggested tag until you accept it. Classification is deterministic, local, and does not require an AI model.

## Privacy and data

All processing is local. Source files are never modified. GM Gallery copies accepted artwork to:

`~/Library/Application Support/GM Gallery/library`

Deleting an item or clearing the library removes only GM Gallery's managed copies. It does not delete source PDFs or images. **Clear library** removes images, thumbnails, folders, stars, tags, review batches, and held items after typed confirmation, while preserving import rules. **Reset import learning** is a separate action.

## Development

```bash
npm ci
npm run verify
npm start
```

`npm run build` bundles sandbox-compatible preload and renderer scripts. `npm run smoke` starts Electron, opens the local catalog and image protocol, and exits without creating windows. `npm run pack` builds an unpacked app for the host platform.
