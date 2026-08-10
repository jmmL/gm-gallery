# Local testing on your Mac

## Fast path

1. Install the current Node.js LTS release. Node 20 or newer is required.
2. Double-click `Setup and Test GM Gallery.command`. If macOS blocks it, Control-click it and choose **Open**.
3. Wait for the automated checks to finish and GM Gallery to launch.
4. Import `test/fixtures/GM-Gallery-Test.pdf`.

That fixture contains one 200×200 embedded image and nearby caption text. A successful end-to-end import adds one red-square image titled **The Red Square**.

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

## External TV check

1. Connect the TV with HDMI, USB-C, or AirPlay.
2. In **System Settings → Displays**, use it as an extended display, not a mirror.
3. Launch GM Gallery. Confirm a borderless black audience window fills the TV while the controller stays on the MacBook.
4. Click the fixture thumbnail. Confirm only the artwork appears on the TV—no controls or filename.
5. Press `R`. Confirm both preview and TV rotate together.
6. Press `B` or `Esc`. Confirm the TV turns black immediately.
7. Disconnect and reconnect the TV, then use **TV window**. Confirm the audience window returns to the external display.

## Representative game-book check

Import a PDF you are permitted to use. Record the import summary and inspect several results. The prototype intentionally skips vector art, full pages, masks without parent artwork, small decorative images, and maps assembled from multiple PDF objects. Suggested names are best-effort and editable.

## Offline check

After dependencies are installed, disable Wi-Fi and relaunch the app. Import the test fixture, present it, rotate it, blank the TV, and relaunch once more. Those operations should require no network access.

## Useful Codex prompts

- `Run the repository verification gate and explain any failure.`
- `Review the current diff against AGENTS.md and the GM Gallery invariants.`
- `Help me diagnose this Mac acceptance-test result: <paste what happened>.`
- `Add a regression test for this bug first, then implement the smallest fix: <describe it>.`

When reporting a display bug, include whether the TV was connected before launch, the connection type, whether Displays was set to extended or mirrored, and which display held the controller.
