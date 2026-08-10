# GM Gallery HDMI Fixes Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Fix the selected-artwork inspector, restrict npm source-package contents, and make HDMI the only physical second-display acceptance target.

**Architecture:** Preserve the existing renderer state and Electron display code. Correct the inspector at the CSS cascade boundary, control npm packaging with its own top-level allow-list, and update documentation without introducing connection-type-specific runtime logic.

**Tech Stack:** Electron 43, vanilla HTML/CSS/JavaScript, Node.js test runner, JSDOM, npm, Electron Builder 26.

## Global Constraints

- Work entirely offline at runtime and never modify source PDFs or loose images.
- Keep renderer windows sandboxed and isolated from Node and the filesystem.
- Keep the audience output limited to selected artwork on black.
- Physical second-display support and manual acceptance are HDMI-only.
- Preserve the single-display movable rehearsal window.
- Target an unsigned Apple Silicon macOS application.

---

### Task 1: Make selected inspector controls visible

**Files:**
- Modify: `test/renderer.test.js`
- Modify: `src/renderer/controller.css:135-140`

**Interfaces:**
- Consumes: `createControllerApp({ document, api, confirm })` and the existing `#inspector-empty` / `#inspector-content` elements.
- Produces: stylesheet behavior where the empty prompt computes to `display: none` after artwork selection.

- [ ] **Step 1: Write the failing renderer regression test**

Load `src/renderer/controller.css` into the JSDOM document, start the controller, click the first `.image-card`, and assert:

```js
assert.equal(dom.window.getComputedStyle(dom.window.document.querySelector('#inspector-empty')).display, 'none');
assert.notEqual(dom.window.getComputedStyle(dom.window.document.querySelector('#inspector-content')).display, 'none');
```

- [ ] **Step 2: Run the focused test and verify the expected failure**

Run: `npm test -- test/renderer.test.js`

Expected: FAIL because `#inspector-empty` computes to `display: grid` after selection.

- [ ] **Step 3: Add the minimal scoped CSS rule**

Add:

```css
.inspector-empty[hidden] { display: none; }
```

- [ ] **Step 4: Run the focused test and verify it passes**

Run: `npm test -- test/renderer.test.js`

Expected: all renderer tests pass.

- [ ] **Step 5: Commit the inspector regression fix**

```bash
git add test/renderer.test.js src/renderer/controller.css
git commit -m "fix: reveal selected artwork inspector"
```

### Task 2: Restrict npm source-package contents

**Files:**
- Modify: `test/app-config.test.js`
- Modify: `package.json:4-34`

**Interfaces:**
- Consumes: npm's package-level `files` field.
- Produces: an npm tarball containing runtime source, built bundles, assets, README, and automatically included package metadata only.

- [ ] **Step 1: Write the failing package-configuration test**

Extend the package test with:

```js
assert.deepEqual(pkg.files, ['src/**/*', '.build/**/*', 'assets/**/*', 'README.md']);
```

- [ ] **Step 2: Run the focused test and verify the expected failure**

Run: `npm test -- test/app-config.test.js`

Expected: FAIL because `pkg.files` is currently undefined.

- [ ] **Step 3: Add the minimal npm allow-list**

Add this top-level package field:

```json
"files": [
  "src/**/*",
  ".build/**/*",
  "assets/**/*",
  "README.md"
]
```

- [ ] **Step 4: Verify the focused test and real package preview**

Run: `npm test -- test/app-config.test.js`

Run: `npm run build && npm pack --dry-run --json`

Expected: the test passes and the package preview contains no `test/`, `docs/`, `scripts/`, `.command`, or fixture files.

- [ ] **Step 5: Commit the packaging fix**

```bash
git add test/app-config.test.js package.json
git commit -m "fix: restrict npm package contents"
```

### Task 3: Narrow display documentation to HDMI

**Files:**
- Modify: `README.md`
- Modify: `docs/LOCAL_TESTING.md`
- Modify: `docs/superpowers/specs/2026-08-09-gm-gallery-design.md`
- Modify: `docs/superpowers/plans/2026-08-09-gm-gallery.md`
- Modify: `VERIFICATION.md`

**Interfaces:**
- Consumes: the existing non-primary-display Electron behavior.
- Produces: public and internal acceptance instructions that claim physical-display support only for HDMI.

- [ ] **Step 1: Confirm the documentation currently contains out-of-scope connection claims**

Run: `rg -n -i "AirPlay|USB-C" README.md VERIFICATION.md docs/LOCAL_TESTING.md docs/superpowers/specs/2026-08-09-gm-gallery-design.md docs/superpowers/plans/2026-08-09-gm-gallery.md`

Expected: matches in the README, local testing guide, product design, implementation plan, and verification caveat.

- [ ] **Step 2: Replace those claims with HDMI-only wording**

Use `Connect the TV by HDMI` for table instructions, `HDMI TV check` for the manual section heading, and `external HDMI display selection` for spec and verification language.

- [ ] **Step 3: Verify no out-of-scope connection claims remain**

Run: `rg -n -i "AirPlay|USB-C" README.md VERIFICATION.md docs/LOCAL_TESTING.md docs/superpowers/specs/2026-08-09-gm-gallery-design.md docs/superpowers/plans/2026-08-09-gm-gallery.md`

Expected: no matches.

- [ ] **Step 4: Commit the HDMI scope update**

```bash
git add README.md VERIFICATION.md docs/LOCAL_TESTING.md docs/superpowers/specs/2026-08-09-gm-gallery-design.md docs/superpowers/plans/2026-08-09-gm-gallery.md
git commit -m "docs: scope external display support to HDMI"
```

### Task 4: Final verification

**Files:**
- Verify only; no planned source changes.

**Interfaces:**
- Consumes: all completed fixes.
- Produces: fresh automated, packaging, and Mac UI evidence.

- [ ] **Step 1: Run the complete repository gate**

Run: `npm run verify`

Expected: every test passes and the build exits zero.

- [ ] **Step 2: Run supporting static and startup checks**

Run: `find src scripts test -name '*.js' -print0 | xargs -0 -n1 node --check`

Run: `npm run smoke`

Expected: both commands exit zero.

- [ ] **Step 3: Verify runtime advisories and distribution artifacts**

Run: `npm audit --omit=dev`

Run: `npm run dist:mac`

Expected: zero runtime vulnerabilities and successful ARM64 DMG/ZIP output.

- [ ] **Step 4: Repeat the local UI regression path**

Launch the built app with a temporary user-data directory, import `test/fixtures/GM-Gallery-Test.pdf`, click `The Red Square`, and confirm the empty prompt disappears while the selected preview and controls are immediately visible.

- [ ] **Step 5: Record the final repository state**

Run: `git status --short`

Expected: no uncommitted tracked changes.
