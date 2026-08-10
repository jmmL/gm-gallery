# GM Gallery Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Build an offline Electron macOS prototype that extracts embedded PDF artwork into a searchable library and presents selected images on a clean second display with rotation and blanking controls.

**Architecture:** The Electron main process owns files, catalog state, PDF/image imports, and audience-window placement. Isolated controller and audience renderers communicate only through narrow preload APIs. Pure CommonJS domain modules keep naming, transforms, search, presentation state, and catalog validation independently testable under Node's built-in test runner.

**Tech Stack:** Electron 37, PDF.js 5, Sharp 0.34, vanilla HTML/CSS/JavaScript, Node.js test runner, Electron Builder 26.

## Global Constraints

- Target Apple Silicon macOS 13 or later; build an unsigned `.dmg` and `.zip`.
- Work entirely offline and never modify source PDFs or loose images.
- Extract embedded raster artwork only; never render full PDF pages.
- Skip image masks and images smaller than 128 pixels on either side or 40,000 total pixels.
- Persist titles and rotation values locally; rotation values are exactly `0`, `90`, `180`, or `270`.
- Use nearby page text for suggested names and `<document> — page <n> — image <n>` as fallback.
- Use context isolation and expose no filesystem or unrestricted IPC access to renderers.

---

## File map

- `package.json`: commands, runtime dependencies, and macOS packaging.
- `src/main.js`: Electron lifecycle and composition root.
- `src/preload/controller.js`: allow-listed controller API.
- `src/preload/audience.js`: one-way audience presentation API.
- `src/domain/naming.js`: caption selection and fallback names.
- `src/domain/matrix.js`: PDF transform stack and image bounds.
- `src/domain/presentation.js`: present, rotate, and blank state transitions.
- `src/domain/search.js`: normalized catalog filtering.
- `src/services/catalog.js`: validation, atomic persistence, edits, and deduplication.
- `src/services/images.js`: Sharp normalization and thumbnails.
- `src/services/pdf-import.js`: PDF.js operator extraction and progress.
- `src/services/import-queue.js`: serialize imports.
- `src/windows/audience.js`: display placement and audience window lifecycle.
- `src/ipc.js`: validated controller command handlers.
- `src/renderer/controller.*`: operator UI.
- `src/renderer/audience.*`: clean player output.
- `test/*.test.js`: unit and service tests.
- `README.md`: build, run, and table-use instructions.

### Task 1: Domain rules and project shell

**Files:**
- Create: `package.json`
- Create: `src/domain/naming.js`
- Create: `src/domain/matrix.js`
- Create: `src/domain/presentation.js`
- Create: `src/domain/search.js`
- Test: `test/domain.test.js`

**Interfaces:**
- Produces: `suggestTitle({ textItems, imageBounds, documentName, pageNumber, imageNumber }) -> string`
- Produces: `MatrixStack` with `save()`, `restore()`, `transform(matrix)`, and `imageBounds()`.
- Produces: `reducePresentation(state, action) -> { itemId, url, rotation, blank }`.
- Produces: `filterItems(items, query) -> CatalogItem[]`.

- [ ] **Step 1: Write failing domain tests**

```js
test('uses nearby useful caption and deterministic fallback', () => {
  assert.equal(suggestTitle({ textItems: [{ str: 'The Pale Widow', x: 50, y: 80 }], imageBounds: { x: 40, y: 20, width: 100, height: 50 }, documentName: 'Book', pageNumber: 4, imageNumber: 2 }), 'The Pale Widow');
  assert.equal(suggestTitle({ textItems: [], imageBounds: null, documentName: 'Book', pageNumber: 4, imageNumber: 2 }), 'Book — page 4 — image 2');
});

test('rotation wraps and blank preserves the selected item', () => {
  const shown = reducePresentation(INITIAL_PRESENTATION, { type: 'present', item: { id: 'a', url: 'gm://image/a', rotation: 270 } });
  assert.deepEqual(reducePresentation(shown, { type: 'rotate' }), { itemId: 'a', url: 'gm://image/a', rotation: 0, blank: false });
  assert.equal(reducePresentation(shown, { type: 'blank' }).blank, true);
});
```

- [ ] **Step 2: Run tests and confirm missing-module failure**

Run: `npm test -- test/domain.test.js`
Expected: FAIL because the domain modules do not exist.

- [ ] **Step 3: Implement the minimal pure domain modules**

Implement affine multiplication as `[a,b,c,d,e,f]`, reject text that is blank, numeric-only, longer than 100 characters, or shorter than 3 characters, and score caption candidates by Euclidean distance to the image centre with a small preference for text immediately below the image. Normalize search using lower-case Unicode NFKD text with combining marks removed.

- [ ] **Step 4: Run the domain tests**

Run: `npm test -- test/domain.test.js`
Expected: PASS.

- [ ] **Step 5: Record the task checkpoint**

Run: `git add package.json src/domain test/domain.test.js && git commit -m "feat: add GM Gallery domain rules"`
If repository metadata remains read-only, record the successful test output and continue without a commit.

### Task 2: Persistent catalog

**Files:**
- Create: `src/services/catalog.js`
- Test: `test/catalog.test.js`

**Interfaces:**
- Consumes: catalog item fields defined in the design.
- Produces: `Catalog.open(rootDir)`, `list()`, `add(item)`, `rename(id, title)`, `rotate(id)`, `remove(id)`, `hasHash(hash)`, and `assetPath(kind, filename)`.

- [ ] **Step 1: Write failing catalog tests**

```js
test('persists additions and rotation atomically', async () => {
  const catalog = await Catalog.open(tempDir);
  await catalog.add(sampleItem);
  await catalog.rotate(sampleItem.id);
  const reopened = await Catalog.open(tempDir);
  assert.equal(reopened.list()[0].rotation, 90);
  assert.equal(await exists(path.join(tempDir, 'catalog.json.tmp')), false);
});

test('quarantines corrupt JSON instead of overwriting it', async () => {
  await writeFile(path.join(tempDir, 'catalog.json'), '{broken');
  const catalog = await Catalog.open(tempDir);
  assert.equal(catalog.list().length, 0);
  assert.match(catalog.warning, /preserved/i);
});
```

- [ ] **Step 2: Run the catalog test and confirm failure**

Run: `npm test -- test/catalog.test.js`
Expected: FAIL because `Catalog` is not implemented.

- [ ] **Step 3: Implement versioned validation and atomic writes**

Use schema `{ version: 1, items: [] }`; validate UUID/string/integer fields, MIME type, and allowed rotations. Write JSON to `catalog.json.tmp`, `fsync`, and rename. On parse or validation failure rename the original to `catalog.corrupt-<ISO timestamp>.json` and expose a warning.

- [ ] **Step 4: Run catalog and domain tests**

Run: `npm test -- test/catalog.test.js test/domain.test.js`
Expected: PASS.

- [ ] **Step 5: Record the task checkpoint**

Run: `git add src/services/catalog.js test/catalog.test.js && git commit -m "feat: persist the image catalog safely"`, or continue with recorded test output when commits are unavailable.

### Task 3: Image and PDF import pipeline

**Files:**
- Create: `src/services/images.js`
- Create: `src/services/pdf-import.js`
- Create: `src/services/import-queue.js`
- Test: `test/import.test.js`
- Create: `test/fixtures/create-fixture.js`

**Interfaces:**
- Consumes: `Catalog`, `suggestTitle`, and `MatrixStack`.
- Produces: `ImageService.importLoose(paths, onProgress) -> ImportSummary`.
- Produces: `PdfImporter.import(filePath, onProgress) -> ImportSummary` where summary contains `extracted`, `duplicates`, `decorative`, and `unsupported`.
- Produces: `ImportQueue.add(() => Promise<ImportSummary>)`.

- [ ] **Step 1: Write failing filter, dedupe, and queue tests**

```js
test('skips small artwork and deduplicates decoded pixels', async () => {
  const summary = await importer.import(fixturePdf, () => {});
  assert.equal(summary.extracted, 2);
  assert.equal(summary.duplicates, 1);
  assert.equal(summary.decorative, 1);
});

test('runs imports serially', async () => {
  const events = [];
  await Promise.all([queue.add(job('a', events)), queue.add(job('b', events))]);
  assert.deepEqual(events, ['a:start', 'a:end', 'b:start', 'b:end']);
});
```

- [ ] **Step 2: Run the import test and confirm failure**

Run: `npm test -- test/import.test.js`
Expected: FAIL because the import services do not exist.

- [ ] **Step 3: Implement managed image conversion**

Use Sharp metadata to reject undersized images, `rotate()` to honor source EXIF, `png()` for managed originals extracted from PDFs, and `resize({ width: 480, height: 480, fit: 'inside', withoutEnlargement: true })` for thumbnails. Hash normalized output bytes with SHA-256 before atomic placement.

- [ ] **Step 4: Implement PDF.js operator extraction**

Load `pdfjs-dist/legacy/build/pdf.mjs` with `disableWorker: true`. Track `save`, `restore`, and `transform` operators. Handle `paintImageXObject` and `paintInlineImageXObject`, skip mask operators, retrieve resolved page objects, convert `GRAYSCALE_1BPP`, `RGB_24BPP`, and `RGBA_32BPP` buffers, and count unsupported representations without aborting the page. Commit accepted items after each page and emit `{ page, pages, summary }` progress.

- [ ] **Step 5: Run import tests and all existing tests**

Run: `npm test`
Expected: PASS.

- [ ] **Step 6: Record the task checkpoint**

Run: `git add src/services test/import.test.js test/fixtures && git commit -m "feat: extract and import local artwork"`, or continue with recorded test output when commits are unavailable.

### Task 4: Audience window and controller IPC

**Files:**
- Create: `src/windows/audience.js`
- Create: `src/ipc.js`
- Create: `src/preload/controller.js`
- Create: `src/preload/audience.js`
- Test: `test/audience.test.js`
- Test: `test/ipc-contract.test.js`

**Interfaces:**
- Consumes: Electron `screen`, `BrowserWindow`, catalog, import queue, and presentation reducer.
- Produces: `chooseAudienceDisplay(displays, primaryId) -> Display | null`.
- Produces: `AudienceWindow.present(item)`, `rotate(rotation)`, `blank()`, and `reposition()`.
- Produces: allow-listed `window.gmGallery` controller API and `window.gmAudience.onState(callback)`.

- [ ] **Step 1: Write failing display-choice and IPC-contract tests**

```js
test('chooses the first non-primary display', () => {
  assert.equal(chooseAudienceDisplay([{ id: 1 }, { id: 2 }], 1).id, 2);
  assert.equal(chooseAudienceDisplay([{ id: 1 }], 1), null);
});

test('controller preload exposes only documented commands', () => {
  assert.deepEqual(Object.keys(controllerApi).sort(), ['addImages','blank','deleteItem','getCatalog','getDisplays','importPdf','onCatalog','onImportProgress','present','rename','reopenAudience','rotate'].sort());
});
```

- [ ] **Step 2: Run tests and confirm failure**

Run: `npm test -- test/audience.test.js test/ipc-contract.test.js`
Expected: FAIL because window and preload modules are missing.

- [ ] **Step 3: Implement audience placement and narrow preload bridges**

Create a frameless black window at the external display bounds with `fullscreenable: true`, `contextIsolation: true`, `sandbox: true`, and `nodeIntegration: false`. In single-display mode use an 800×500 movable rehearsal window. Validate every IPC payload type and item identifier before acting.

- [ ] **Step 4: Run the complete test suite**

Run: `npm test`
Expected: PASS.

- [ ] **Step 5: Record the task checkpoint**

Run: `git add src/windows src/ipc.js src/preload test/audience.test.js test/ipc-contract.test.js && git commit -m "feat: control a clean audience display"`, or continue with recorded test output when commits are unavailable.

### Task 5: Controller and audience interfaces

**Files:**
- Create: `src/renderer/controller.html`
- Create: `src/renderer/controller.css`
- Create: `src/renderer/controller.js`
- Create: `src/renderer/audience.html`
- Create: `src/renderer/audience.css`
- Create: `src/renderer/audience.js`
- Test: `test/renderer-contract.test.js`

**Interfaces:**
- Consumes: preload APIs and catalog item shape.
- Produces: searchable thumbnail grid, selection inspector, progress/status UI, shortcuts, and clean audience rendering.

- [ ] **Step 1: Write failing renderer contract tests**

```js
test('controller contains the core table controls', async () => {
  const html = await readFile('src/renderer/controller.html', 'utf8');
  for (const id of ['import-pdf', 'add-images', 'search', 'blank', 'reopen-audience', 'gallery', 'rotate', 'rename']) assert.match(html, new RegExp(`id="${id}"`));
});

test('audience markup contains no visible controls', async () => {
  const html = await readFile('src/renderer/audience.html', 'utf8');
  assert.doesNotMatch(html, /button|input|toolbar/i);
});
```

- [ ] **Step 2: Run the renderer tests and confirm failure**

Run: `npm test -- test/renderer-contract.test.js`
Expected: FAIL because renderer files are missing.

- [ ] **Step 3: Implement controller rendering and actions**

Render cards with lazy thumbnails and accessible title buttons. Search on every input event. A card click calls `present(id)`. The preview and Rotate button call `rotate(id)`. `R` rotates unless focus is in an input; `B` blanks; `Escape` also blanks without exiting the controller. Confirm deletion with an explicit item title.

- [ ] **Step 4: Implement audience rendering**

Apply `object-fit: contain`, black background, hidden cursor, and `transform: rotate(<rotation>deg)`. Swap width/height constraints for quarter turns so portrait maps use the available horizontal screen correctly. Render blank state by removing the image URL, not by overlaying controls.

- [ ] **Step 5: Run all tests**

Run: `npm test`
Expected: PASS.

- [ ] **Step 6: Record the task checkpoint**

Run: `git add src/renderer test/renderer-contract.test.js && git commit -m "feat: add GM and audience interfaces"`, or continue with recorded test output when commits are unavailable.

### Task 6: Application composition and packaging

**Files:**
- Create: `src/main.js`
- Modify: `package.json`
- Create: `assets/icon.svg`
- Create: `README.md`
- Test: `test/package.test.js`

**Interfaces:**
- Consumes: every earlier service/window module.
- Produces: runnable `npm start`, testable `npm test`, and macOS `npm run dist:mac` commands.

- [ ] **Step 1: Write failing package/configuration tests**

```js
test('package targets unsigned Apple Silicon macOS artifacts', async () => {
  const pkg = JSON.parse(await readFile('package.json', 'utf8'));
  assert.equal(pkg.main, 'src/main.js');
  assert.deepEqual(pkg.build.mac.target.map(target => target.target), ['dmg', 'zip']);
  assert.equal(pkg.build.mac.identity, null);
});
```

- [ ] **Step 2: Run the package test and confirm failure**

Run: `npm test -- test/package.test.js`
Expected: FAIL until composition and packaging fields exist.

- [ ] **Step 3: Compose the Electron application**

Register the restricted `gm-image://` protocol before readiness. Open the catalog under `app.getPath('userData')/library`, create controller and audience windows, register IPC, forward display-added/removed/metrics-changed events, and dispose listeners on quit.

- [ ] **Step 4: Add build configuration and operating instructions**

Configure product name `GM Gallery`, application id `uk.co.gmgallery.prototype`, hardened runtime off for the unsigned prototype, Apple Silicon targets, and files limited to runtime source/assets/package metadata. Document install, Gatekeeper first launch, HDMI/AirPlay extended-display setup, imports, shortcuts, limitations, data location, and local build commands.

- [ ] **Step 5: Run tests and a development smoke launch**

Run: `npm test`
Expected: PASS.

Run: `npm run smoke`
Expected: the Electron main process reaches ready state and exits successfully in automated smoke mode.

- [ ] **Step 6: Build available artifacts**

Run on this host: `npm run pack`
Expected: a host-runnable unpacked application or a clear platform-specific packaging limitation. The project must still include `npm run dist:mac` for the final Apple Silicon build on macOS.

- [ ] **Step 7: Record the final checkpoint**

Run: `git add . && git commit -m "feat: complete GM Gallery prototype"`, or preserve the full verified workspace when commits are unavailable.

### Task 7: Final acceptance and deliverable

**Files:**
- Modify: `README.md` only if verification reveals inaccurate instructions.
- Create: `VERIFICATION.md`
- Create: `GM-Gallery-prototype.zip`

**Interfaces:**
- Consumes: complete project.
- Produces: reproducible verification record and downloadable source bundle.

- [ ] **Step 1: Run static and automated verification**

Run: `npm test && npm audit --omit=dev && npm run smoke`
Expected: tests pass, no high/critical runtime vulnerabilities, and smoke mode exits zero.

- [ ] **Step 2: Inspect package contents**

Run: `npm pack --dry-run`
Expected: only `src/`, `assets/`, `README.md`, `package.json`, and required license metadata appear; test fixtures and user data do not ship.

- [ ] **Step 3: Write exact verification results**

Record commands, versions, pass/fail results, host limitation that macOS GUI/display behaviour cannot be exercised on Linux, and the manual macOS acceptance checklist.

- [ ] **Step 4: Create the source archive**

Use the system archive tool to include source, assets, tests, documentation, `package.json`, and lockfile while excluding `node_modules`, build output, `.git`, and pre-existing archives.

- [ ] **Step 5: Save and present the verified archive**

Upload the single archive as the persistent deliverable and link the exact local archive path in the final response.
