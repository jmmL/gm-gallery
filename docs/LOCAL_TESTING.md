# Local testing on your Mac

## Fast path

1. Install Node.js 24. If you use nvm, run `nvm install` and `nvm use` in the project folder.
2. Double-click `Setup and Test GM Gallery.command`. If macOS blocks it, Control-click it and choose **Open**.
3. Wait for the automated checks to finish and GM Gallery to launch.
4. Import `test/fixtures/GM-Gallery-Test.pdf`, then `test/fixtures/GM-Gallery-Curation-Test.pdf` for the curation checks.

The simple fixture contains one 200×200 embedded image and nearby caption text. A successful end-to-end import adds one red-square image titled **The Red Square**. The three-page curation fixture contains a fragmented caption, nearby body prose, repeated page furniture, three full-size images, and one small ornament.

## Terminal path

```bash
npm ci
npm run test:local
npm start
```

`npm ci` installs the versions locked in `package-lock.json`. `npm run test:local` runs every automated test, builds the renderer/preload bundles and icon, and generates the PDF fixture.

## MacBook-only check

- Launch with no TV attached. The controller opens and remains usable.
- Import the test fixture. Confirm one item appears as **The Red Square**.
- Search for `red`; confirm that item remains.
- Click the thumbnail. Confirm the controller preview shows it.
- Press `R`; confirm the image rotates by 90 degrees.
- Press `B`, then `Esc`; confirm the presentation becomes blank without deleting the item.
- Rename the item, quit, and relaunch. Confirm the title and rotation persist.

## Library curation check

- Select **All Images**, import `GM-Gallery-Curation-Test.pdf`, and confirm a source-named folder is created.
- Confirm **The Clockwork Knight** is reconstructed as a complete title.
- Confirm the page-two image uses a source/page fallback and appears in **Needs Review**, rather than using the nearby damage sentence.
- Accept one dashed suggested-tag chip in the inspector and confirm it becomes a normal confirmed tag and is then searchable.
- Open **Held from Imports**. Confirm the 80×80 ornament is held by **Small PDF assets** and is absent from All Images.
- Keep the ornament. Confirm it moves into the source folder and remains available after relaunch.
- Create a campaign folder with a nested adventure folder, move an image into it, and confirm folder search, stars, and confirmed tags survive relaunch.
- Remove an ordinary image with **Remove only** and confirm no import rule is created.
- Remove a disposable small image with **Remove + learn small**. Adjust the proposed pixel thresholds, confirm the global or source-only scope, then verify the rule appears under **Library → Import rules**.
- Remove a blank or nearly blank disposable image with **Remove + learn empty/near-empty**. Adjust the meaningful-content percentage and verify a later matching import goes to **Held from Imports**, not the bin.
- Edit that rule's thresholds, disable and re-enable it, and confirm its match count persists after relaunch.
- Import the curation fixture again after first removing its managed copies. Confirm learned matches are held and that keeping one creates an exception.
- In a disposable test library, open **Library → Clear library**, verify the exact counts, type `CLEAR`, and confirm All Images, folders, stars, tags, and held items are empty while Import Rules remain.
- Use **Reset import learning** and confirm only the default **Small PDF assets** rule remains.

## Multi-select and combination check

- Import or add at least three disposable images, including two differently coloured pieces that can be read left to right.
- Select the right piece and then the left piece. Confirm their numbered markers show that selection order, then use **Clear**.
- Click **Select all**, confirm every visible image is selected, and clear again.
- Select the left piece first and the right piece second. Click **Combine** and confirm one new image shows the pieces left to right.
- Confirm each saved source rotation was applied to the combined pixels, the combined image is editable and presentable, and every original remains in the library.
- Select two disposable images, click **Remove**, verify the confirmation contains the exact count, and confirm their managed copies disappear while their source files remain untouched.

## Transparent image background check

- Add a disposable image with a white or near-white backdrop connected to its edges and at least one enclosed white detail inside a dark subject.
- Select the image and choose **Image background → Transparent (remove white)**.
- Confirm the thumbnail and inspector preview show a checkerboard through the former edge background while the enclosed white detail remains opaque.
- Confirm the audience rehearsal window remains a clean black canvas and its black background shows through the transparent pixels.
- With detailed artwork containing fine feathers, hair, or antlers, inspect the silhouette on black. Confirm anti-aliased white specks are gone while fine dark tips remain visible and enclosed pale details stay opaque.
- Press `R` and confirm rotation still works, then press `B` and change the background mode while blanked. Confirm the rehearsal window stays blank until the image is presented again.
- Select **Original** and confirm the completely unchanged white-backed artwork returns without reimporting the image.
- Set the image back to **Transparent**, quit, and relaunch. Confirm the choice persists.
- Combine the transparent item with another disposable image and confirm the new combined image contains transparent pixels while both originals remain unchanged.

## HDMI TV check

1. Connect the TV by HDMI.
2. In **System Settings → Displays**, use it as an extended display, not a mirror.
3. Launch GM Gallery. Confirm a borderless black audience window fills the TV while the controller stays on the MacBook.
4. Click the fixture thumbnail. Confirm only the artwork appears on the TV—no controls or filename.
5. Leave the fixture on screen for a minute. Press `R` and confirm both preview and TV rotate together. Press `B` or `Esc` and leave the black screen up for another minute. Record any flashes and whether the whole TV output or just the artwork was affected.
6. With an image showing, disconnect and reconnect the TV. Repeat while the audience is blank. The window should return to the TV after the display settles and preserve the previous presentation state. Click **TV window** with the TV already connected and confirm this does not restart fullscreen.
7. Try launching without the TV, then connecting it. If macOS offers a second refresh rate for the TV, change it once while an image is showing and check that the output settles without repeated fullscreen transitions.

### Capture HDMI strobing

Run the app from the project folder with display tracing enabled:

```bash
npm start -- --trace-displays 2>&1 | tee /tmp/gm-gallery-display.log
```

The trace stays local and records timestamps, display changes, window moves, and fullscreen requests and completions. It includes neither library contents nor filenames. Note the approximate time of each flash and whether it happened while idle, while changing the selected artwork, or during a reconnect. Repeated fullscreen requests at that time point to the app's window handling. If the macOS desktop also flashes on the TV with GM Gallery quit, reproduce that separately.

If the issue happens only when selecting artwork, try the small test fixture and then the affected image with its background set first to **Original** and then to **Transparent (remove white)**. This helps isolate image processing from display placement.

## Representative game-book check

Import a PDF you are permitted to use. Record the added, needs-review, held, duplicate, unsupported, and page-error counts. Inspect several caption-derived, page-heading-derived, and multi-image titles; confirm document context appears as searchable tags; then inspect every Needs Review item and its candidates. The app intentionally skips vector art, full pages, masks without parent artwork, and maps assembled from multiple PDF objects; small or learned decorative matches should appear under Held from Imports.

## Offline check

After dependencies are installed, disable Wi-Fi and relaunch the app. Import the test fixture, present it, rotate it, blank the TV, and relaunch once more. Those operations should require no network access.

## Useful Codex prompts

- `Run the repository verification gate and explain any failure.`
- `Review the current diff against AGENTS.md and the GM Gallery invariants.`
- `Help me diagnose this Mac acceptance-test result: <paste what happened>.`
- `Add a regression test for this bug first, then implement the smallest fix: <describe it>.`

When reporting a display bug, include whether the TV was connected before launch, the connection type, whether Displays was set to extended or mirrored, and which display held the controller.
