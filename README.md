# GM Gallery

GM Gallery is an offline Mac app for presenting RPG maps, clues, and monster artwork on a second display. The MacBook shows a searchable thumbnail library and controls; the connected TV shows only the selected image against black.

## Open this as a Codex project

This folder is a ready-to-use Git repository with project guidance in `AGENTS.md`. In Codex, choose **Open folder** and select this folder. Codex will automatically load the app's architecture, constraints, verification commands, and definition of done.

For the quickest hands-on Mac test, double-click **Setup and Test GM Gallery.command**. It installs exact locked dependencies, runs the automated checks, creates a small sample PDF, and launches the app. The sample is written to `test/fixtures/GM-Gallery-Test.pdf`.

The equivalent Terminal workflow is:

```bash
npm ci
npm run test:local
npm start
```

See `docs/LOCAL_TESTING.md` for the external-TV acceptance checklist and useful prompts to give Codex.

## What the prototype does

- Extracts embedded raster images from PDFs without uploading the PDF.
- Suggests each image's name from nearby text on its source page.
- Imports loose PNG, JPEG, WebP, GIF, and AVIF files.
- Searches titles, source filenames, and page numbers.
- Presents an image on the first connected non-primary display.
- Rotates the selected image in 90-degree steps.
- Blanks the player screen instantly.
- Keeps the managed library, renamed titles, and rotations between sessions.

## Install the supplied Apple Silicon app

1. Unzip `GM-Gallery-0.1.0-arm64.zip`.
2. Move **GM Gallery.app** into Applications.
3. On first launch, Control-click the app, choose **Open**, then confirm.

The prototype is unsigned and not notarised. If macOS still reports that it cannot be opened, either build it locally using the instructions below or remove the downloaded-file quarantine once in Terminal:

```bash
xattr -dr com.apple.quarantine "/Applications/GM Gallery.app"
```

After installation, GM Gallery is an ordinary double-clickable app and does not require Terminal or an internet connection.

## Build the app locally

The supplied project builds an unsigned Apple Silicon application for macOS 13 or later. The build needs internet access once to download its dependencies; the finished app works offline.

1. Install the current [Node.js LTS](https://nodejs.org/) if it is not already installed.
2. Double-click **Build GM Gallery.command**. If macOS blocks the script, Control-click it and choose **Open**.
3. When the `release` folder opens, install `GM-Gallery-0.1.0-arm64.dmg`, or unzip the corresponding ZIP.
4. On first launch, Control-click **GM Gallery.app**, choose **Open**, then confirm. This is necessary because the prototype is not signed or notarised.

You can instead build from Terminal:

```bash
npm install
npm run dist:mac
```

During play, GM Gallery is an ordinary double-clickable app and does not require Terminal.

## At the table

1. Connect the TV by HDMI, USB-C, or AirPlay.
2. In **System Settings → Displays**, choose **Use as Extended Display**, not mirroring.
3. Open GM Gallery. Its black audience window moves to the first external display automatically.
4. Choose **Import PDF** or **Add images**.
5. Search and click a thumbnail to show it to the players.
6. Click the large preview or press `R` to rotate clockwise.
7. Press `B` or `Esc` to blank the TV. **TV window** reopens or repositions the audience output.

## PDF limitations

This prototype deliberately extracts embedded raster artwork only. It will not extract:

- vector illustrations;
- complete rendered pages;
- maps assembled from several PDF objects;
- image masks without their parent artwork;
- images smaller than 128 pixels on either side or 40,000 pixels in total.

PDF internals are inconsistent. The import summary reports how many images were added, duplicated, filtered as small, or unsupported. Automatic names are best-effort and can be edited in the inspector.

## Privacy and data

All processing is local. Source files are never modified. GM Gallery copies accepted artwork to:

`~/Library/Application Support/GM Gallery/library`

Deleting an item removes only GM Gallery's managed copy. It does not delete the source PDF or image.

## Development

```bash
npm ci
npm run verify
npm start
```

`npm run build` bundles sandbox-compatible preload and renderer scripts. `npm run smoke` starts Electron, opens the local catalog and image protocol, and exits without creating windows. `npm run pack` builds an unpacked app for the host platform.
