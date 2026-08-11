# Transparent Image Background Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Add a persistent, reversible per-image option that removes edge-connected white backgrounds from previews, thumbnails, combinations, and TV presentation.

**Architecture:** Persist only a validated `backgroundMode` on each catalog item. Serve a virtual transparent PNG from the unchanged managed original through the existing `gm-image:` protocol, using one Sharp-based edge flood-fill shared by asset serving and image combination.

**Tech Stack:** Electron 43, CommonJS JavaScript, Sharp 0.35, vanilla HTML/CSS, Node.js test runner, JSDOM.

## Global Constraints

- All processing remains local and offline.
- Never modify source PDFs, source image files, or the normalized managed original.
- Background modes are exactly `original` and `transparent`; missing values default to `original`.
- Transparency removes only white or near-white pixels connected to an image edge.
- The audience window stays black and contains no controls or filenames.
- Do not add dependencies or renderer filesystem access.
- Preserve and never stage `Example_Monster_Book.pdf` or `ExampleMountain_Hyperlinked.pdf`.
- Release version is `0.4.0`; the deliverable is an unsigned Apple Silicon DMG.

---

### Task 1: Edge-connected transparency and virtual asset delivery

**Files:**
- Modify: `src/services/images.js`
- Create: `src/services/assets.js`
- Modify: `src/app-config.js`
- Modify: `src/main.js`
- Modify: `test/app-config.test.js`
- Create: `test/assets.test.js`

**Interfaces:**
- Produces: `removeEdgeConnectedWhite(input: Buffer, processor = sharp): Promise<Buffer>`.
- Produces: `readManagedAsset(requestUrl: string, catalog, options?): Promise<Buffer>`.
- Produces: `buildAssetUrl(kind, filename, { backgroundMode } = {}): string`.
- Produces: `resolveAssetRequestDetails(requestUrl, catalog): { filePath, backgroundMode }`.

- [ ] **Step 1: Write failing pixel-behaviour tests**

Create literal `5×5` RGBA fixtures with Sharp. Assert that a near-white border becomes alpha `0`, a white centre enclosed by black pixels remains alpha `255`, and an already transparent border remains transparent while allowing the flood fill to reach connected white background.

```js
const output = await removeEdgeConnectedWhite(input);
const { data } = await sharp(output).ensureAlpha().raw().toBuffer({ resolveWithObject: true });
assert.equal(data[3], 0);
assert.equal(data[(2 * 5 + 2) * 4 + 3], 255);
```

- [ ] **Step 2: Run the pixel tests red**

Run: `npm test -- test/assets.test.js`

Expected: FAIL because `removeEdgeConnectedWhite` and `src/services/assets.js` do not exist.

- [ ] **Step 3: Implement the minimal transformation**

Decode with `.ensureAlpha().raw()`. A traversable background pixel has alpha at most `16`, or all RGB channels at least `235` with channel spread at most `20`. Seed a four-neighbour flood fill from every edge pixel, store visited indexes in a `Uint8Array`, store the queue in a `Uint32Array`, clear alpha for visited pixels, and encode the unchanged dimensions as PNG.

```js
function isBackgroundPixel(data, offset) {
  if (data[offset + 3] <= 16) return true;
  const minimum = Math.min(data[offset], data[offset + 1], data[offset + 2]);
  const maximum = Math.max(data[offset], data[offset + 1], data[offset + 2]);
  return minimum >= 235 && maximum - minimum <= 20;
}
```

- [ ] **Step 4: Run the pixel tests green**

Run: `npm test -- test/assets.test.js`

Expected: the edge, enclosed-detail, and existing-alpha cases pass.

- [ ] **Step 5: Write failing URL and asset-delivery tests**

Extend `test/app-config.test.js` to assert:

```js
assert.equal(
  buildAssetUrl('images', 'peryton.png', { backgroundMode: 'transparent' }),
  'gm-image://images/peryton.png?background=transparent',
);
assert.throws(() => resolveAssetRequestDetails(
  'gm-image://images/peryton.png?background=sepia', catalog,
), /background/i);
```

In `test/assets.test.js`, pass a real managed white-border PNG to `readManagedAsset` and assert transparent requests return cleared edge alpha while original requests return byte-identical content.

- [ ] **Step 6: Run the URL and delivery tests red**

Run: `npm test -- test/app-config.test.js test/assets.test.js`

Expected: FAIL because background query handling and managed-asset processing are absent.

- [ ] **Step 7: Implement validated virtual asset delivery**

Keep `resolveAssetRequest()` returning the file path for compatibility. Add `resolveAssetRequestDetails()` to parse the optional query, reject unknown values, and return `original` by default. Add `readManagedAsset()` with injectable `readAsset` and `processor`, and update `registerAssetProtocol()` to use it before returning `image/png`.

- [ ] **Step 8: Run focused tests and commit**

Run: `npm test -- test/app-config.test.js test/assets.test.js`

Expected: all focused tests pass.

```bash
git add src/services/images.js src/services/assets.js src/app-config.js src/main.js test/app-config.test.js test/assets.test.js
git commit -m "feat: serve edge-transparent image variants"
```

### Task 2: Persist and expose each image's background mode

**Files:**
- Modify: `src/services/catalog.js`
- Modify: `src/preload/controller-api.js`
- Modify: `src/ipc.js`
- Modify: `test/catalog.test.js`
- Modify: `test/ipc-contract.test.js`
- Modify: `test/curation-ipc.test.js`

**Interfaces:**
- Consumes: `buildAssetUrl(kind, filename, { backgroundMode })`.
- Produces: `Catalog.setBackgroundMode(id, mode): Promise<CatalogItem>`.
- Produces: `api.setImageBackground(id, mode)` through `catalog:set-background`.

- [ ] **Step 1: Write failing catalog tests**

Assert an item without the field reads as `backgroundMode: 'original'`, a transparent value survives reopen, invalid values are rejected, and a forced `persist()` failure restores the previous mode.

```js
await catalog.setBackgroundMode(SAMPLE_ITEM.id, 'transparent');
assert.equal((await Catalog.open(directory)).list()[0].backgroundMode, 'transparent');
await assert.rejects(catalog.setBackgroundMode(SAMPLE_ITEM.id, 'blue'), /background/i);
```

- [ ] **Step 2: Run the catalog tests red**

Run: `npm test -- test/catalog.test.js`

Expected: FAIL because catalog items have no background mode or setter.

- [ ] **Step 3: Implement catalog defaulting, validation, and rollback**

Add `backgroundMode: item.backgroundMode ?? 'original'` in `itemDefaults`, validate against `new Set(['original', 'transparent'])`, and mirror the rollback pattern used by `setStarred` and `setContentCoverage`.

- [ ] **Step 4: Run the catalog tests green**

Run: `npm test -- test/catalog.test.js`

Expected: all catalog tests pass.

- [ ] **Step 5: Write failing preload and IPC tests**

Assert the preload invokes the exact channel and payload:

```js
await api.setImageBackground(ITEM_ID, 'transparent');
assert.deepEqual(invoked.at(-1), ['catalog:set-background', ITEM_ID, 'transparent']);
```

Register real IPC handlers, set the mode, assert serialized `imageUrl` and `thumbUrl` contain `background=transparent`, assert invalid modes reject, and assert `audience.refresh()` receives the decorated item.

- [ ] **Step 6: Run preload and IPC tests red**

Run: `npm test -- test/ipc-contract.test.js test/curation-ipc.test.js`

Expected: FAIL because the allow-listed API and IPC command are absent.

- [ ] **Step 7: Implement the narrow command boundary**

Add `validateBackgroundMode(value)`, `setImageBackground`, and the handler:

```js
ipcMain.handle('catalog:set-background', async (_event, id, mode) => {
  const item = await catalog.setBackgroundMode(validateId(id), validateBackgroundMode(mode));
  const decorated = decorateItem(item);
  audience.refresh(decorated);
  return changed();
});
```

Refactor serialization and presentation decoration through one `decorateItem(item)` helper so both use the selected URL mode.

- [ ] **Step 8: Run focused tests and commit**

Run: `npm test -- test/catalog.test.js test/ipc-contract.test.js test/curation-ipc.test.js`

Expected: all focused tests pass.

```bash
git add src/services/catalog.js src/preload/controller-api.js src/ipc.js test/catalog.test.js test/ipc-contract.test.js test/curation-ipc.test.js
git commit -m "feat: persist image background choices"
```

### Task 3: Add the inspector control and safe audience refresh

**Files:**
- Modify: `src/domain/presentation.js`
- Modify: `src/windows/audience.js`
- Modify: `src/renderer/controller.html`
- Modify: `src/renderer/controller.js`
- Modify: `src/renderer/controller.css`
- Modify: `test/domain.test.js`
- Modify: `test/audience.test.js`
- Modify: `test/renderer.test.js`
- Modify: `test/curation-renderer.test.js`

**Interfaces:**
- Consumes: `api.setImageBackground(id, mode)` and transparent asset URLs.
- Produces: presentation action `{ type: 'refresh', item }` that preserves `blank`.
- Produces: `AudienceWindow.refresh(item)`.

- [ ] **Step 1: Write failing presentation and audience tests**

Assert refreshing the current item replaces its URL and preserves both a revealed and blank state. Refreshing a different item must return the same state object.

```js
assert.deepEqual(reducePresentation(blanked, {
  type: 'refresh', item: { id: 'art-1', url: 'gm-image://images/art.png?background=transparent', rotation: 90 },
}), { ...blanked, url: 'gm-image://images/art.png?background=transparent', rotation: 90 });
```

Assert `AudienceWindow.refresh()` sends state only for the current item and does not unblank.

- [ ] **Step 2: Run presentation tests red**

Run: `npm test -- test/domain.test.js test/audience.test.js`

Expected: FAIL because refresh behaviour is absent.

- [ ] **Step 3: Implement safe audience refresh**

Add a `refresh` reducer branch that matches `itemId`, updates URL and normalized rotation, and carries `blank` forward. Add `AudienceWindow.refresh(item)` that dispatches it and sends state only when the reducer returns a changed object.

- [ ] **Step 4: Run presentation tests green**

Run: `npm test -- test/domain.test.js test/audience.test.js`

Expected: all focused tests pass.

- [ ] **Step 5: Write failing controller tests**

Select an item and assert `#background-mode` defaults to `original`. Change it to `transparent` and assert:

```js
assert.deepEqual(calls.at(-1), ['setImageBackground', ACTIVE_ID, 'transparent']);
assert.equal(document.querySelector('.preview').classList.contains('transparent-background'), true);
```

Reload the catalog with a transparent URL and assert the preview and gallery frame expose the checkerboard class and use the new URL.

- [ ] **Step 6: Run controller tests red**

Run: `npm test -- test/renderer.test.js test/curation-renderer.test.js`

Expected: FAIL because the control, API call, and state classes do not exist.

- [ ] **Step 7: Implement the control and checkerboard state**

Add a labelled select after the preview:

```html
<label class="field-label" for="background-mode">Image background</label>
<select id="background-mode" class="wide-select">
  <option value="original">Original</option>
  <option value="transparent">Transparent (remove white)</option>
</select>
```

Bind it through `action()`, render the persisted value, and toggle `transparent-background` on the preview and card image frame. Define a subtle two-colour checkerboard with CSS gradients while leaving audience CSS unchanged.

- [ ] **Step 8: Run focused tests and commit**

Run: `npm test -- test/domain.test.js test/audience.test.js test/renderer.test.js test/curation-renderer.test.js`

Expected: all focused tests pass.

```bash
git add src/domain/presentation.js src/windows/audience.js src/renderer/controller.html src/renderer/controller.js src/renderer/controller.css test/domain.test.js test/audience.test.js test/renderer.test.js test/curation-renderer.test.js
git commit -m "feat: control image backgrounds in the inspector"
```

### Task 4: Honour transparency during image combination

**Files:**
- Modify: `src/services/images.js`
- Modify: `test/curation-import.test.js`

**Interfaces:**
- Consumes: `removeEdgeConnectedWhite(input, processor)` and catalog `backgroundMode`.
- Preserves: `ImageService.combineManaged(ids)` return contract and original source items.

- [ ] **Step 1: Write a failing real composition test**

Create a white-backed source with a black subject, store it with `backgroundMode: 'transparent'`, combine it with a coloured image on the existing transparent canvas, and inspect raw output alpha. Assert the source's edge pixels remain transparent in the combined PNG and both managed originals remain byte-identical.

- [ ] **Step 2: Run the composition test red**

Run: `npm test -- test/curation-import.test.js`

Expected: FAIL because combination reads original pixels without applying background mode.

- [ ] **Step 3: Apply the shared transform before rotation**

```js
const managed = await readFile(this.catalog.assetPath('images', item.imageFile));
const source = item.backgroundMode === 'transparent'
  ? await removeEdgeConnectedWhite(managed, this.processor)
  : managed;
```

Keep all existing rotation, ordering, metadata inheritance, duplicate handling, and original-preservation behaviour.

- [ ] **Step 4: Run focused tests and commit**

Run: `npm test -- test/curation-import.test.js test/assets.test.js`

Expected: all focused tests pass.

```bash
git add src/services/images.js test/curation-import.test.js
git commit -m "feat: combine transparent image backgrounds"
```

### Task 5: Document, verify, and package release 0.4.0

**Files:**
- Modify: `package.json`
- Modify: `package-lock.json`
- Modify: `README.md`
- Modify: `docs/LOCAL_TESTING.md`
- Create: `docs/RELEASE_VERIFICATION_0.4.0.md`

**Interfaces:**
- Consumes: completed background-mode feature.
- Produces: `release/GM-Gallery-0.4.0-arm64.dmg`.

- [ ] **Step 1: Update user-facing documentation and version**

Run: `npm version 0.4.0 --no-git-tag-version`

Update the README feature list, at-table instructions, and DMG names. Add a local check that imports or adds a disposable white-backed image, switches to transparent, verifies the checkerboard preview, verifies enclosed white detail remains, confirms the black TV backdrop shows through, switches back to original, and relaunches to confirm persistence.

- [ ] **Step 2: Run syntax and full automated verification**

Run: `node --check src/services/assets.js && node --check src/services/images.js && node --check src/services/catalog.js && node --check src/ipc.js && node --check src/renderer/controller.js && node --check src/windows/audience.js`

Run: `npm run verify`

Expected: zero syntax errors, zero failing tests, and a successful build.

- [ ] **Step 3: Run Electron smoke mode**

Run: `npm run smoke`

Expected: Electron exits `0` after opening the catalog and custom image protocol without creating app windows.

- [ ] **Step 4: Perform the macOS controller-window check**

Launch the app without a TV, import or add a disposable white-backed image, switch **Image background** between both modes, inspect the checkerboard preview, rotate it, blank it, and reopen the TV window. Record that this is a MacBook rehearsal check, not physical HDMI evidence.

- [ ] **Step 5: Build and verify the Apple Silicon DMG**

Run: `npm run dist:mac`

Run: `hdiutil verify release/GM-Gallery-0.4.0-arm64.dmg`

Expected: the unsigned ARM64 DMG is created and `hdiutil` reports it valid.

- [ ] **Step 6: Record evidence and inspect release scope**

Write exact test counts, smoke result, manual UI observations, DMG path, DMG verification, and the physical-TV caveat to `docs/RELEASE_VERIFICATION_0.4.0.md`. Confirm the package and Git changes exclude the two local PDFs.

Run: `git diff --check && git status --short`

- [ ] **Step 7: Commit release documentation**

```bash
git add package.json package-lock.json README.md docs/LOCAL_TESTING.md docs/RELEASE_VERIFICATION_0.4.0.md
git commit -m "docs: release GM Gallery 0.4.0"
```
