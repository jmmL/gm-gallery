# Multi-select, Empty-image Learning, and Image Combination Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Add reliable multi-image actions, a learnable empty/near-empty import rule, and non-destructive left-to-right image composition.

**Architecture:** Extend the existing renderer batch-selection state through narrow preload and IPC commands. Keep visual measurement and Sharp composition in `ImageService`, persistence and managed-file deletion in `Catalog`, and pure rule matching in `src/domain/import-rules.js`.

**Tech Stack:** Electron 43, CommonJS JavaScript, Sharp 0.35, vanilla HTML/CSS, Node.js test runner, JSDOM.

## Global Constraints

- All processing remains local and offline.
- Never modify or delete source PDFs or source image files.
- Learned matches go to Held from Imports and are never silently deleted.
- Combining creates one new managed image and preserves every original.
- Combine left to right in visible selection order and apply saved rotations.
- Keep renderer filesystem access behind validated preload and IPC boundaries.
- Do not commit `Example_Monster_Book.pdf` or `ExampleMountain_Hyperlinked.pdf`.
- Use separate commits for the existing curation baseline, batch selection/removal, empty-image learning, combination, and release documentation.

---

### Task 1: Preserve the curation baseline and isolate feature work

**Files:**
- Commit existing tracked curation changes and their new source/tests/fixture.
- Exclude: `Example_Monster_Book.pdf`
- Exclude: `ExampleMountain_Hyperlinked.pdf`

**Interfaces:**
- Consumes: the current 78-test curation working tree.
- Produces: a clean committed baseline from which a feature worktree can be created.

- [ ] **Step 1: Run the baseline gate**

Run: `npm run verify`

Expected: 78 tests pass and the build exits zero.

- [ ] **Step 2: Stage only the curation implementation**

Stage the tracked changes plus these new project files:

```text
src/domain/import-rules.js
src/domain/metadata.js
src/services/import-rules.js
test/catalog-curation.test.js
test/curation-domain.test.js
test/curation-import.test.js
test/curation-ipc.test.js
test/curation-renderer.test.js
test/fixtures/GM-Gallery-Curation-Test.pdf
test/import-rules-store.test.js
```

Confirm with `git diff --cached --name-only` that neither source PDF is staged.

- [ ] **Step 3: Commit the baseline**

```bash
git commit -m "feat: add library curation and import learning"
```

- [ ] **Step 4: Create an isolated feature worktree**

Use the `superpowers:using-git-worktrees` procedure and create branch `feature/multi-select-empty-combine` beneath the repository's ignored `.worktrees/` directory.

- [ ] **Step 5: Verify the worktree baseline**

Run: `npm test`

Expected: 78 tests pass with zero failures.

### Task 2: Complete multi-selection and one-command batch removal

**Files:**
- Modify: `src/renderer/controller.html`
- Modify: `src/renderer/controller.css`
- Modify: `src/renderer/controller.js`
- Modify: `src/preload/controller-api.js`
- Modify: `src/ipc.js`
- Modify: `src/services/catalog.js`
- Test: `test/curation-renderer.test.js`
- Test: `test/curation-ipc.test.js`
- Test: `test/catalog-curation.test.js`

**Interfaces:**
- Consumes: ordered `state.marked: Set<string>` and `validateIds(values)`.
- Produces: `Catalog.removeMany(ids: string[]): Promise<{ removed: number }>` and `api.removeItems(ids: string[]): Promise<CatalogPayload>`.

- [ ] **Step 1: Write failing renderer tests**

Add tests that select the first and second cards in that order, assert visible markers `1` and `2`, click **Clear**, and observe no selection. Add a second test that selects both cards, clicks **Remove**, confirms once with `Remove 2 selected images?`, and asserts one API call:

```js
assert.deepEqual(calls.at(-1), ['removeItems', [ACTIVE_ID, SECOND_ACTIVE_ID]]);
```

The mock catalog payload must include a second complete active item and the mock API must expose `removeItems`.

- [ ] **Step 2: Verify the renderer tests fail for missing controls and API**

Run: `npm test -- test/curation-renderer.test.js`

Expected: FAIL because selection markers, Clear, and one-command removal do not exist.

- [ ] **Step 3: Write failing Catalog and IPC tests**

Add two real managed items, call `catalog.removeMany([firstId, secondId])`, and assert both managed image/thumbnail pairs disappear while unrelated source files remain. Extend the preload/IPC contract test with:

```js
await api.removeItems([ITEM_ID, secondId]);
assert.deepEqual(calls.at(-1), ['catalog:remove-many', [ITEM_ID, secondId]]);
```

Invoke the registered handler and assert it blanks once, returns one refreshed catalog, and leaves no selected items.

- [ ] **Step 4: Verify the service tests fail for missing methods**

Run: `npm test -- test/catalog-curation.test.js test/curation-ipc.test.js`

Expected: FAIL because `removeMany`, `removeItems`, and `catalog:remove-many` are absent.

- [ ] **Step 5: Implement the minimal batch command**

Add `Catalog.removeMany(ids)` that deduplicates IDs, resolves every item before deletion, calls the existing crash-safe `remove(id)` for each, and returns `{ removed }`. Add preload forwarding and this IPC handler:

```js
ipcMain.handle('catalog:remove-many', async (_event, ids) => {
  requireIdle();
  const validIds = validateIds(ids);
  await catalog.removeMany(validIds);
  audience.blank();
  return changed();
});
```

Add `#batch-select-all` and `#batch-clear`. Render `.selection-order` from the Set insertion index, append visible IDs for Select all, clear the Set for Clear, and replace the renderer's removal loop with one `api.removeItems([...state.marked])` call after exact-count confirmation.

- [ ] **Step 6: Run focused tests and the full test suite**

Run: `npm test -- test/catalog-curation.test.js test/curation-ipc.test.js test/curation-renderer.test.js`

Run: `npm test`

Expected: all tests pass.

- [ ] **Step 7: Commit batch behavior**

```bash
git add src/renderer/controller.html src/renderer/controller.css src/renderer/controller.js src/preload/controller-api.js src/ipc.js src/services/catalog.js test/curation-renderer.test.js test/curation-ipc.test.js test/catalog-curation.test.js
git commit -m "feat: complete multi-image batch removal"
```

### Task 3: Measure meaningful content and learn empty-image rules

**Files:**
- Modify: `src/services/images.js`
- Modify: `src/services/catalog.js`
- Modify: `src/domain/import-rules.js`
- Modify: `src/services/import-rules.js`
- Modify: `src/ipc.js`
- Modify: `src/renderer/controller.html`
- Modify: `src/renderer/controller.js`
- Test: `test/curation-domain.test.js`
- Test: `test/import-rules-store.test.js`
- Test: `test/curation-import.test.js`
- Test: `test/catalog-curation.test.js`
- Test: `test/curation-ipc.test.js`
- Test: `test/curation-renderer.test.js`

**Interfaces:**
- Produces: `contentCoverage(image, processor): Promise<number>` in `[0, 1]`.
- Produces: `ImageService.ensureContentCoverage(id): Promise<CatalogItem>`.
- Produces: `Catalog.setContentCoverage(id, coverage): Promise<CatalogItem>`.
- Extends: rule type `empty` with `{ maxContentCoverage: number }`.

- [ ] **Step 1: Write failing pure rule and measurement tests**

Add literal fixtures showing a uniform image has coverage `0`, a white image with one quarter black has coverage near `0.25`, and transparent pixels count as background. Add rule assertions:

```js
assert.equal(ruleMatches(emptyRule(0.02), { ...candidate, contentCoverage: 0.01 }), true);
assert.equal(ruleMatches(emptyRule(0.02), { ...candidate, contentCoverage: 0.03 }), false);
```

Validate that negative, greater-than-one, and missing thresholds are rejected.

- [ ] **Step 2: Verify red for missing measurement and rule type**

Run: `npm test -- test/curation-domain.test.js test/import-rules-store.test.js test/curation-import.test.js`

Expected: FAIL because `contentCoverage` and `empty` rules do not exist.

- [ ] **Step 3: Implement content coverage and candidate matching**

In `contentCoverage`, resize inside `128×128`, ensure alpha, read raw RGBA, quantize channels to 32-value buckets, find the dominant bucket, and count a pixel as meaningful when opacity differs by more than 24 or any visible RGB channel differs by more than 24. Return meaningful pixels divided by sampled pixels.

Calculate coverage beside `perceptualHash` in `storeNormalized`, include it in the rule candidate and catalog item, and validate nullable catalog coverage in `[0, 1]`. Add `setContentCoverage` and lazy `ensureContentCoverage` for existing items.

Extend `ruleMatches` and `validateRule` with:

```js
if (rule.type === 'empty') {
  return Number.isFinite(candidate.contentCoverage)
    && candidate.contentCoverage <= rule.parameters.maxContentCoverage;
}
```

- [ ] **Step 4: Run measurement and rule tests green**

Run: `npm test -- test/curation-domain.test.js test/import-rules-store.test.js test/curation-import.test.js test/catalog-curation.test.js`

Expected: all focused tests pass.

- [ ] **Step 5: Write failing removal IPC and renderer tests**

Extend removal-intent tests with `ruleType: 'empty'`. Assert learning lazily measures a legacy item, creates a rule named `Empty images up to 2% content`, then removes the managed item. In JSDOM, open removal and assert the sheet exposes coverage percentage and sends:

```js
{
  mode: 'remove-and-learn',
  ruleType: 'empty',
  scope: { type: 'global' },
  parameters: { maxContentCoverage: 0.02 },
}
```

- [ ] **Step 6: Verify red for the missing removal reason**

Run: `npm test -- test/curation-ipc.test.js test/curation-renderer.test.js`

Expected: FAIL because empty learning is not accepted or rendered.

- [ ] **Step 7: Implement empty learning and editable rule UI**

Allow `empty` in `validateRemovalIntent`. Before `learnedRuleFor`, call `imageService.ensureContentCoverage` when coverage is null. Create an empty rule with the selected kind, scope, and validated `maxContentCoverage`.

Add `#learn-coverage` and `#remove-learn-empty` to the sheet. Default the percentage to `Math.ceil(contentCoverage * 1000) / 10`, validate `0–100`, divide by 100 in the IPC payload, and label the action **Remove + learn empty/near-empty**. Extend rule editing to prompt for maximum meaningful-content percent.

- [ ] **Step 8: Run focused and full tests**

Run: `npm test -- test/curation-ipc.test.js test/curation-renderer.test.js test/curation-domain.test.js test/import-rules-store.test.js test/curation-import.test.js test/catalog-curation.test.js`

Run: `npm test`

Expected: all tests pass.

- [ ] **Step 9: Commit empty-image learning**

```bash
git add src/services/images.js src/services/catalog.js src/domain/import-rules.js src/services/import-rules.js src/ipc.js src/renderer/controller.html src/renderer/controller.js test/curation-domain.test.js test/import-rules-store.test.js test/curation-import.test.js test/catalog-curation.test.js test/curation-ipc.test.js test/curation-renderer.test.js
git commit -m "feat: learn empty and near-empty images"
```

### Task 4: Create non-destructive combined images

**Files:**
- Modify: `src/services/images.js`
- Modify: `src/preload/controller-api.js`
- Modify: `src/ipc.js`
- Modify: `src/renderer/controller.html`
- Modify: `src/renderer/controller.js`
- Modify: `src/renderer/controller.css`
- Test: `test/curation-import.test.js`
- Test: `test/curation-ipc.test.js`
- Test: `test/curation-renderer.test.js`

**Interfaces:**
- Produces: `ImageService.combineManaged(ids: string[]): Promise<{ status: string, item?: CatalogItem }>`.
- Produces: `api.combineItems(ids: string[]): Promise<CatalogPayload>`.
- Produces: IPC channel `catalog:combine`.

- [ ] **Step 1: Write failing real composition tests**

Create a `2×1` red PNG and a `1×2` blue PNG in the managed library. Store the blue item with rotation `90`. Call `combineManaged([redId, blueId])` and assert the output is `4×1`, its left two pixels are red, its right two pixels are blue, both originals remain, the title is `Left — combined`, the common folder is inherited, and tags are unioned case-insensitively.

Add tests for mixed folders becoming Unfiled, held-item rejection, duplicate output, and a processing failure leaving the catalog and original assets unchanged.

- [ ] **Step 2: Verify composition tests fail**

Run: `npm test -- test/curation-import.test.js`

Expected: FAIL because `combineManaged` is absent.

- [ ] **Step 3: Implement composition in ImageService**

Read each managed image, rotate by its saved rotation, convert to PNG with alpha and resolved dimensions, then compose into:

```js
{
  width: images.reduce((sum, image) => sum + image.width, 0),
  height: Math.max(...images.map((image) => image.height)),
  channels: 4,
  background: { r: 0, g: 0, b: 0, alpha: 0 },
}
```

Place each image at the cumulative left offset and `Math.floor((height - image.height) / 2)`. Pass the normalized PNG to `storeNormalized` with `skipRules: true`, common-folder inheritance, tag union, source `Combined from <n> images`, `kind: 'combined'`, and title `<first title> — combined`.

- [ ] **Step 4: Run composition tests green**

Run: `npm test -- test/curation-import.test.js`

Expected: all composition tests pass.

- [ ] **Step 5: Write failing IPC and renderer tests**

Assert preload invokes `catalog:combine` with ordered IDs. Assert IPC rejects one ID and held IDs, delegates two active IDs in order, and returns a refreshed catalog. Assert the renderer enables **Combine** only for two or more active selections and sends IDs in visible selection order.

- [ ] **Step 6: Verify UI/IPC tests fail**

Run: `npm test -- test/curation-ipc.test.js test/curation-renderer.test.js`

Expected: FAIL because the combine channel and control are absent.

- [ ] **Step 7: Implement preload, IPC, and renderer combine flow**

Add `combineItems`, `catalog:combine`, `#batch-combine`, busy-state disabling, and ordered Set forwarding. On success retain the originals, clear the marked Set, select the returned combined item when present, and show `Combined <n> images.` in the status bar.

- [ ] **Step 8: Run focused and full tests**

Run: `npm test -- test/curation-import.test.js test/curation-ipc.test.js test/curation-renderer.test.js`

Run: `npm test`

Expected: all tests pass.

- [ ] **Step 9: Commit combination**

```bash
git add src/services/images.js src/preload/controller-api.js src/ipc.js src/renderer/controller.html src/renderer/controller.js src/renderer/controller.css test/curation-import.test.js test/curation-ipc.test.js test/curation-renderer.test.js
git commit -m "feat: combine selected gallery images"
```

### Task 5: Document and version the feature release

**Files:**
- Modify: `README.md`
- Modify: `docs/LOCAL_TESTING.md`
- Modify: `VERIFICATION.md`
- Modify: `package.json`
- Modify: `package-lock.json`

**Interfaces:**
- Produces: user instructions for multi-select, learned empty-image rules, and combination.
- Produces: semantic version `0.2.0` and matching DMG artifact name.

- [ ] **Step 1: Update user and acceptance documentation**

Document checkbox selection, selection ordering, Select all/Clear, exact-count batch removal, left-to-right non-destructive combination, and empty/near-empty learned matches going to Held from Imports. Add manual checks using two coloured image fixtures and confirm originals remain.

- [ ] **Step 2: Bump the feature version**

Run: `npm version 0.2.0 --no-git-tag-version`

Expected: `package.json` and `package-lock.json` both report `0.2.0`.

- [ ] **Step 3: Verify documentation and package configuration**

Run: `git diff --check`

Run: `node -e "const p=require('./package.json'); if(p.version!=='0.2.0') process.exit(1)"`

Expected: both commands exit zero.

- [ ] **Step 4: Commit the release documentation**

```bash
git add README.md docs/LOCAL_TESTING.md VERIFICATION.md package.json package-lock.json
git commit -m "docs: describe gallery combination release"
```

### Task 6: Full verification and native smoke evidence

**Files:**
- Verify only; no planned source changes.

**Interfaces:**
- Consumes: every feature commit.
- Produces: fresh automated, startup, and controller-UI evidence.

- [ ] **Step 1: Run the complete repository gate**

Run: `npm run verify`

Expected: every test passes and build exits zero.

- [ ] **Step 2: Check every JavaScript file parses**

Run: `find src scripts test -name '*.js' -print0 | xargs -0 -n1 node --check`

Expected: exit zero with no syntax failures.

- [ ] **Step 3: Run Electron smoke mode**

Run: `npm run smoke`

Expected: Electron exits zero without creating application windows.

- [ ] **Step 4: Inspect version-control scope**

Run: `git status --short`

Run: `git log --oneline --decorate -8`

Expected: the feature worktree is clean and shows separate baseline, batch-removal, empty-learning, combination, and documentation commits.

- [ ] **Step 5: Perform the local controller check**

Launch with a temporary user-data directory, import two test images, select them in left/right order, combine them, confirm the combined preview order, confirm both originals remain, remove it using empty-image learning where applicable, and verify a subsequent matching import is held. Record physical HDMI as unchanged and untested unless real hardware is connected.
