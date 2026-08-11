# Smart Background Fringe Removal Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Remove white-matte specks from the edge of transparently presented artwork without modifying managed originals or enclosed pale details.

**Architecture:** Extend the pure image transform in `src/services/images.js`. The existing conservative edge flood-fill remains the source of truth for background; an eight-connected, three-pixel distance pass then converts white-matted fringe pixels into decontaminated partial transparency. Every existing consumer automatically receives the improved virtual PNG.

**Tech Stack:** Node.js 20+, Sharp 0.35.3, Node test runner, Electron 43, electron-builder 26.

## Global Constraints

- Keep processing local, offline, and deterministic.
- Never modify the managed original, source PDF, or source image.
- Keep **Original** as an unprocessed fallback.
- Limit white-matte cleanup to the first three pixels beside confirmed background.
- Do not add dependencies or a new user-facing sensitivity control.
- Release this backwards-compatible correction as GM Gallery 0.4.1 with an unsigned Apple Silicon DMG.

---

### Task 1: Anti-aliased fringe transform

**Files:**
- Modify: `test/assets.test.js`
- Modify: `src/services/images.js`

**Interfaces:**
- Consumes: `removeEdgeConnectedWhite(image: Buffer, processor?: typeof sharp): Promise<Buffer>`.
- Produces: the same function signature and PNG return type, with eight-connected background detection and a maximum three-pixel white-matte cleanup band.

- [ ] **Step 1: Write the failing regression test**

Add a 13×13 fixture whose outer background is `[250, 250, 250, 255]`, whose subject has a one-pixel `[200, 200, 200, 255]` anti-aliased rim, whose interior is `[15, 20, 25, 255]`, and whose centre is an enclosed `[255, 255, 255, 255]` detail. Assert that the transformed rim has alpha between 40 and 70 with RGB `[0, 0, 0]`, the adjacent dark subject remains at least 230 alpha, and the enclosed centre remains fully opaque.

```js
test('white-matte fringe becomes decontaminated transparency without erasing enclosed white detail', async () => {
  const width = 13;
  const height = 13;
  const pixels = Buffer.alloc(width * height * 4);
  for (let index = 0; index < width * height; index += 1) {
    pixels.set([250, 250, 250, 255], index * 4);
  }
  for (let y = 1; y < height - 1; y += 1) {
    for (let x = 1; x < width - 1; x += 1) {
      const rim = x === 1 || y === 1 || x === width - 2 || y === height - 2;
      pixels.set(rim ? [200, 200, 200, 255] : [15, 20, 25, 255], (y * width + x) * 4);
    }
  }
  pixels.set([255, 255, 255, 255], (6 * width + 6) * 4);

  const output = await removeEdgeConnectedWhite(await rgbaPng(width, height, pixels));
  const { data } = await rgbaPixels(output);
  const rimOffset = (1 * width + 6) * 4;
  const darkOffset = (2 * width + 6) * 4;
  const centreOffset = (6 * width + 6) * 4;

  assert.deepEqual([...data.subarray(rimOffset, rimOffset + 3)], [0, 0, 0]);
  assert.ok(data[rimOffset + 3] >= 40 && data[rimOffset + 3] <= 70);
  assert.ok(data[darkOffset + 3] >= 230);
  assert.equal(data[centreOffset + 3], 255);
});
```

- [ ] **Step 2: Run the focused test and confirm the expected failure**

Run: `node --test test/assets.test.js`

Expected: FAIL because the rim remains `[200, 200, 200, 255]` under the 0.4.0 transform.

- [ ] **Step 3: Implement the bounded white-matte cleanup**

In `removeEdgeConnectedWhite`:

1. Replace the four explicit flood neighbours with an eight-neighbour loop.
2. Retain the flood-fill `visited` array as the confirmed background mask.
3. Add `fringeDistance = new Uint8Array(pixelCount)` and enqueue each non-background neighbour of the confirmed mask at distance 1.
4. Breadth-first traverse only distances 1 through 3.
5. For each fringe pixel whose minimum RGB channel is at least 64, let `matteAlpha = 1 - min(r, g, b) / 255`. Set its output alpha to `round(originalAlpha * matteAlpha)`. Recover each RGB channel with `round((channel - 255 * (1 - matteAlpha)) / matteAlpha)`, clamped to 0–255. If `matteAlpha` is zero, clear RGBA. A pixel below the 64 threshold remains unchanged and does not enqueue a deeper fringe layer.

Use the existing fixed-size `Uint32Array` queue: background and fringe pixels are disjoint and each is enqueued once, so the total never exceeds `pixelCount`.

- [ ] **Step 4: Run focused and full tests**

Run: `node --test test/assets.test.js`

Expected: all asset tests PASS.

Run: `npm test`

Expected: all tests PASS without warnings or failures.

- [ ] **Step 5: Commit the transform**

```bash
git add test/assets.test.js src/services/images.js
git commit -m "fix: clean white-matte image fringes"
```

---

### Task 2: Patch release and acceptance evidence

**Files:**
- Modify: `package.json`
- Modify: `package-lock.json`
- Modify: `README.md`
- Modify: `docs/LOCAL_TESTING.md`
- Create: `docs/RELEASE_VERIFICATION_0.4.1.md`

**Interfaces:**
- Consumes: improved `removeEdgeConnectedWhite` from Task 1.
- Produces: GM Gallery 0.4.1 release metadata and `release/GM-Gallery-0.4.1-arm64.dmg`.

- [ ] **Step 1: Bump the patch version**

Run: `npm version 0.4.1 --no-git-tag-version`

Expected: `package.json` and `package-lock.json` both report `0.4.1`.

- [ ] **Step 2: Update user and acceptance documentation**

Update `README.md` to name `GM-Gallery-0.4.1-arm64.dmg` and describe the transparent option as removing anti-aliased white fringe. Extend `docs/LOCAL_TESTING.md` to require inspection of a detailed silhouette on black for white specks, preserved fine tips, preserved enclosed white detail, and unchanged **Original** mode.

- [ ] **Step 3: Verify the real Peryton in isolation**

Copy `/Users/jamielawler/Library/Application Support/gm-gallery/library` to a newly created `/private/tmp/gm-gallery-smart-background.XXXXXX/user-data/library`. Launch the development app with that isolated `--user-data-dir`, select Peryton, and inspect **Transparent (remove white)** on the controller preview and black audience window. Confirm the white halo is removed, fine dark feather and antler edges remain, and **Original** restores the unchanged white-backed image. Do not modify the live library.

- [ ] **Step 4: Run the complete verification gate**

Run: `npm run verify`

Expected: all tests PASS and the production build completes.

Run `npm run smoke` with normal macOS GUI access if the sandbox prevents Electron launch.

Expected: exit 0.

- [ ] **Step 5: Build and validate the release**

Run: `npm run dist:mac`

Expected: unsigned ARM64 `release/GM-Gallery-0.4.1-arm64.dmg`.

Run: `hdiutil verify release/GM-Gallery-0.4.1-arm64.dmg`

Expected: disk image is VALID.

Run the packaged app with `--smoke-test` and verify its executable with `file`.

Expected: packaged smoke exits 0 and executable reports `arm64`.

- [ ] **Step 6: Record evidence and commit the release metadata**

Create `docs/RELEASE_VERIFICATION_0.4.1.md` with exact automated counts, real-Peryton observations, DMG architecture/signing/verification, SHA-256, and the explicit physical-HDMI caveat.

```bash
git add package.json package-lock.json README.md docs/LOCAL_TESTING.md docs/RELEASE_VERIFICATION_0.4.1.md
git commit -m "docs: release GM Gallery 0.4.1"
```
