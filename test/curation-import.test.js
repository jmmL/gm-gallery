const test = require('node:test');
const assert = require('node:assert/strict');
const { mkdtemp, mkdir, readFile, rm, writeFile } = require('node:fs/promises');
const os = require('node:os');
const path = require('node:path');
const sharp = require('sharp');

const { Catalog } = require('../src/services/catalog');
const { ImportRuleStore } = require('../src/services/import-rules');
const { contentCoverage, ImageService, perceptualHash } = require('../src/services/images');
const { PdfImporter } = require('../src/services/pdf-import');
const { createCurationPdf } = require('../scripts/lib/fixture-pdf');

const OPS = Object.freeze({
  save: 1, restore: 2, transform: 3, paintImageXObject: 4,
  paintInlineImageXObject: 5, paintImageMaskXObject: 6, paintSolidColorImageMask: 7,
});

async function tempRoot(t) {
  const root = await mkdtemp(path.join(os.tmpdir(), 'gm-gallery-curation-import-'));
  t.after(() => rm(root, { recursive: true, force: true }));
  return root;
}

test('perceptualHash creates stable 64-bit visual fingerprints', async () => {
  const image = await sharp({
    create: { width: 40, height: 40, channels: 3, background: '#456789' },
  }).png().toBuffer();

  const first = await perceptualHash(image);
  const second = await perceptualHash(image);

  assert.match(first, /^[0-9a-f]{16}$/);
  assert.equal(second, first);
});

test('contentCoverage measures pixels that differ meaningfully from a dominant background', async () => {
  const uniform = await sharp({
    create: { width: 4, height: 4, channels: 4, background: { r: 245, g: 245, b: 245, alpha: 1 } },
  }).png().toBuffer();
  const quarterBlack = Buffer.alloc(4 * 4 * 4, 255);
  for (let pixel = 0; pixel < 4; pixel += 1) {
    quarterBlack[pixel * 4] = 0;
    quarterBlack[pixel * 4 + 1] = 0;
    quarterBlack[pixel * 4 + 2] = 0;
  }
  const quarterImage = await sharp(quarterBlack, { raw: { width: 4, height: 4, channels: 4 } }).png().toBuffer();
  const mostlyTransparent = Buffer.alloc(4 * 4 * 4, 0);
  mostlyTransparent[0] = 200;
  mostlyTransparent[1] = 20;
  mostlyTransparent[2] = 20;
  mostlyTransparent[3] = 255;
  const transparentImage = await sharp(mostlyTransparent, { raw: { width: 4, height: 4, channels: 4 } }).png().toBuffer();

  assert.equal(await contentCoverage(uniform), 0);
  assert.equal(await contentCoverage(quarterImage), 0.25);
  assert.equal(await contentCoverage(transparentImage), 0.0625);
});

test('ImageService lazily fingerprints a migrated managed image', async (t) => {
  const root = await tempRoot(t);
  const catalog = await Catalog.open(root);
  const id = '123e4567-e89b-42d3-a456-426614174000';
  const filename = `${id}.png`;
  const image = await sharp({
    create: { width: 240, height: 180, channels: 3, background: '#456789' },
  }).png().toBuffer();
  await writeFile(catalog.assetPath('images', filename), image);
  await writeFile(catalog.assetPath('thumbs', filename), image);
  await catalog.add({
    id, title: 'Legacy image', source: 'Old Book.pdf', page: 2, imageNumber: 1,
    imageFile: filename, thumbFile: filename, width: 240, height: 180,
    hash: 'a'.repeat(64), mime: 'image/png', rotation: 0, createdAt: '2026-08-10T12:00:00.000Z',
    perceptualHash: null,
  });

  const service = new ImageService(catalog, sharp);
  const item = await service.ensurePerceptualHash(id);

  assert.match(item.perceptualHash, /^[0-9a-f]{16}$/);
  assert.equal(catalog.list()[0].perceptualHash, item.perceptualHash);
});

test('ImageService lazily measures content coverage for a migrated managed image', async (t) => {
  const root = await tempRoot(t);
  const catalog = await Catalog.open(root);
  const id = '123e4567-e89b-42d3-a456-426614174009';
  const filename = `${id}.png`;
  const image = await sharp({
    create: { width: 40, height: 40, channels: 4, background: { r: 255, g: 255, b: 255, alpha: 1 } },
  }).png().toBuffer();
  await writeFile(catalog.assetPath('images', filename), image);
  await writeFile(catalog.assetPath('thumbs', filename), image);
  await catalog.add({
    id, title: 'Legacy blank', source: 'Old Book.pdf', page: 3, imageNumber: 1,
    imageFile: filename, thumbFile: filename, width: 40, height: 40,
    hash: 'c'.repeat(64), mime: 'image/png', rotation: 0, createdAt: '2026-08-10T12:00:00.000Z',
    contentCoverage: null,
  });

  const item = await new ImageService(catalog, sharp).ensureContentCoverage(id);

  assert.equal(item.contentCoverage, 0);
  assert.equal(catalog.list()[0].contentCoverage, 0);
});

test('ImageService stores learned-rule matches as held managed images', async (t) => {
  const root = await tempRoot(t);
  const catalog = await Catalog.open(root);
  const rules = await ImportRuleStore.open(root);
  await rules.add({
    name: 'Small artwork', type: 'size', enabled: true,
    scope: { type: 'global' }, kinds: ['pdf'],
    parameters: { maxShortEdge: 220, maxArea: 50_000 },
  });
  const folder = await catalog.createFolder('Book');
  const batch = await catalog.createBatch({ kind: 'pdf', source: 'Book.pdf', folderId: folder.id });
  const service = new ImageService(catalog, sharp, rules);
  const pixels = Buffer.alloc(200 * 200 * 4, 200);

  const result = await service.importPdfImage({ width: 200, height: 200, data: pixels }, {
    source: 'Book.pdf', page: 2, imageNumber: 1, title: 'Book — page 2 — image 1',
    titleOrigin: 'fallback', titleConfidence: 0, titleCandidates: [], tagSuggestions: [],
    reviewState: 'needs-metadata', folderId: folder.id, importBatchId: batch.id,
    bounds: { x: 20, y: 30, width: 100, height: 100 },
    pageDimensions: { width: 414, height: 630 },
  });

  assert.equal(result.status, 'held');
  assert.equal(catalog.list()[0].state, 'held');
  assert.equal(catalog.list()[0].folderId, null);
  assert.equal(catalog.list()[0].intendedFolderId, folder.id);
  assert.match(catalog.list()[0].perceptualHash, /^[0-9a-f]{16}$/);
  assert.deepEqual(catalog.list()[0].pdfPlacement, {
    x: 20, y: 30, width: 100, height: 100, pageWidth: 414, pageHeight: 630,
  });
});

test('ImageService sends empty-rule matches to Held from Imports', async (t) => {
  const root = await tempRoot(t);
  const catalog = await Catalog.open(root);
  const rules = await ImportRuleStore.open(root);
  const rule = await rules.add({
    name: 'Empty images up to 1% content', type: 'empty', enabled: true,
    scope: { type: 'global' }, kinds: ['pdf'], parameters: { maxContentCoverage: 0.01 },
  });
  const service = new ImageService(catalog, sharp, rules);
  const pixels = Buffer.alloc(200 * 200 * 4, 255);

  const result = await service.importPdfImage({ width: 200, height: 200, data: pixels }, {
    source: 'Book.pdf', page: 8, imageNumber: 1, title: 'Blank page asset',
    titleOrigin: 'fallback', titleConfidence: 0, titleCandidates: [], tagSuggestions: [],
    reviewState: 'needs-metadata', folderId: null, importBatchId: null,
  });

  assert.equal(result.status, 'held');
  assert.equal(result.rule.id, rule.id);
  assert.equal(catalog.list()[0].contentCoverage, 0);
  assert.equal(catalog.list()[0].heldByRuleId, rule.id);
});

test('ImageService combines rotated managed images left to right and preserves originals', async (t) => {
  const root = await tempRoot(t);
  const catalog = await Catalog.open(root);
  const folder = await catalog.createFolder('Page spreads');
  const service = new ImageService(catalog, sharp);
  const leftId = '123e4567-e89b-42d3-a456-426614174020';
  const rightId = '123e4567-e89b-42d3-a456-426614174021';
  const left = await sharp({ create: { width: 2, height: 1, channels: 4, background: '#ff0000' } }).png().toBuffer();
  const right = await sharp({ create: { width: 1, height: 2, channels: 4, background: '#0000ff' } }).png().toBuffer();
  for (const current of [
    { id: leftId, title: 'Left', image: left, width: 2, height: 1, rotation: 0, hash: 'd'.repeat(64), tags: ['Map', 'Night'] },
    { id: rightId, title: 'Right', image: right, width: 1, height: 2, rotation: 90, hash: 'e'.repeat(64), tags: ['night', 'Dungeon'] },
  ]) {
    const filename = `${current.id}.png`;
    await writeFile(catalog.assetPath('images', filename), current.image);
    await writeFile(catalog.assetPath('thumbs', filename), current.image);
    await catalog.add({
      id: current.id, title: current.title, source: 'Book.pdf', sourceKind: 'pdf', page: 4, imageNumber: 1,
      imageFile: filename, thumbFile: filename, width: current.width, height: current.height,
      hash: current.hash, mime: 'image/png', rotation: current.rotation, createdAt: '2026-08-11T12:00:00.000Z',
      folderId: folder.id, tags: current.tags, titleOrigin: 'manual', reviewState: 'reviewed', state: 'active',
    });
  }

  const result = await service.combineManaged([leftId, rightId]);
  const items = catalog.list();
  const combined = items.find(({ id }) => id === result.item.id);
  const { data, info } = await sharp(await readFile(catalog.assetPath('images', combined.imageFile)))
    .ensureAlpha().raw().toBuffer({ resolveWithObject: true });

  assert.equal(result.status, 'added');
  assert.equal(items.length, 3);
  assert.ok(items.some(({ id }) => id === leftId));
  assert.ok(items.some(({ id }) => id === rightId));
  assert.deepEqual({ width: info.width, height: info.height }, { width: 4, height: 1 });
  assert.deepEqual([...data], [
    255, 0, 0, 255, 255, 0, 0, 255,
    0, 0, 255, 255, 0, 0, 255, 255,
  ]);
  assert.equal(combined.title, 'Left — combined');
  assert.equal(combined.source, 'Combined from 2 images');
  assert.equal(combined.folderId, folder.id);
  assert.deepEqual(combined.tags, ['Map', 'Night', 'Dungeon']);
  assert.equal(combined.rotation, 0);

  const duplicate = await service.combineManaged([leftId, rightId]);
  assert.equal(duplicate.status, 'duplicate');
  assert.equal(catalog.list().length, 3);

  const otherFolder = await catalog.createFolder('Other folder');
  const otherId = '123e4567-e89b-42d3-a456-426614174024';
  const otherImage = await sharp({ create: { width: 1, height: 1, channels: 4, background: '#00ff00' } }).png().toBuffer();
  await writeFile(catalog.assetPath('images', `${otherId}.png`), otherImage);
  await writeFile(catalog.assetPath('thumbs', `${otherId}.png`), otherImage);
  await catalog.add({
    id: otherId, title: 'Other', source: 'Other.pdf', page: 1, imageNumber: 1,
    imageFile: `${otherId}.png`, thumbFile: `${otherId}.png`, width: 1, height: 1,
    hash: '1'.repeat(64), mime: 'image/png', rotation: 0, createdAt: '2026-08-11T12:00:00.000Z',
    folderId: otherFolder.id, titleOrigin: 'manual', reviewState: 'reviewed', state: 'active',
  });
  const mixedFolderResult = await service.combineManaged([leftId, otherId]);
  assert.equal(mixedFolderResult.item.folderId, null);
});

test('ImageService applies transparent background mode during combination without changing originals', async (t) => {
  const root = await tempRoot(t);
  const catalog = await Catalog.open(root);
  const service = new ImageService(catalog, sharp);
  const subjectId = '123e4567-e89b-42d3-a456-426614174026';
  const panelId = '123e4567-e89b-42d3-a456-426614174027';
  const subjectPixels = Buffer.from([
    255, 255, 255, 255, 255, 255, 255, 255, 255, 255, 255, 255,
    255, 255, 255, 255, 0, 0, 0, 255, 255, 255, 255, 255,
    255, 255, 255, 255, 255, 255, 255, 255, 255, 255, 255, 255,
  ]);
  const subject = await sharp(subjectPixels, { raw: { width: 3, height: 3, channels: 4 } }).png().toBuffer();
  const panel = await sharp({ create: { width: 1, height: 3, channels: 4, background: '#ff0000' } }).png().toBuffer();
  for (const current of [
    { id: subjectId, image: subject, width: 3, hash: '3'.repeat(64), backgroundMode: 'transparent' },
    { id: panelId, image: panel, width: 1, hash: '4'.repeat(64), backgroundMode: 'original' },
  ]) {
    const filename = `${current.id}.png`;
    await writeFile(catalog.assetPath('images', filename), current.image);
    await writeFile(catalog.assetPath('thumbs', filename), current.image);
    await catalog.add({
      id: current.id, title: current.id === subjectId ? 'Peryton' : 'Panel', source: 'Book.pdf',
      page: 1, imageNumber: 1, imageFile: filename, thumbFile: filename, width: current.width, height: 3,
      hash: current.hash, mime: 'image/png', rotation: 0, createdAt: '2026-08-11T12:00:00.000Z',
      titleOrigin: 'manual', reviewState: 'reviewed', state: 'active', backgroundMode: current.backgroundMode,
    });
  }

  const result = await service.combineManaged([subjectId, panelId]);
  const combined = catalog.find(result.item.id);
  const { data, info } = await sharp(await readFile(catalog.assetPath('images', combined.imageFile)))
    .ensureAlpha().raw().toBuffer({ resolveWithObject: true });

  assert.deepEqual({ width: info.width, height: info.height }, { width: 4, height: 3 });
  assert.equal(data[(0 * 4 + 0) * 4 + 3], 0);
  assert.deepEqual([...data.subarray((1 * 4 + 1) * 4, (1 * 4 + 1) * 4 + 4)], [0, 0, 0, 255]);
  assert.deepEqual([...data.subarray((1 * 4 + 3) * 4, (1 * 4 + 3) * 4 + 4)], [255, 0, 0, 255]);
  assert.deepEqual(await readFile(catalog.assetPath('images', `${subjectId}.png`)), subject);
  assert.deepEqual(await readFile(catalog.assetPath('images', `${panelId}.png`)), panel);
});

test('ImageService rejects held combination inputs without changing managed content', async (t) => {
  const root = await tempRoot(t);
  const catalog = await Catalog.open(root);
  const service = new ImageService(catalog, sharp);
  const activeId = '123e4567-e89b-42d3-a456-426614174022';
  const heldId = '123e4567-e89b-42d3-a456-426614174023';
  const image = await sharp({ create: { width: 2, height: 2, channels: 4, background: '#ffffff' } }).png().toBuffer();
  for (const [id, state, hash] of [[activeId, 'active', 'f'.repeat(64)], [heldId, 'held', '0'.repeat(64)]]) {
    const filename = `${id}.png`;
    await writeFile(catalog.assetPath('images', filename), image);
    await writeFile(catalog.assetPath('thumbs', filename), image);
    await catalog.add({
      id, title: state, source: 'Book.pdf', page: 2, imageNumber: 1, imageFile: filename, thumbFile: filename,
      width: 2, height: 2, hash, mime: 'image/png', rotation: 0, createdAt: '2026-08-11T12:00:00.000Z', state,
    });
  }

  await assert.rejects(service.combineManaged([activeId, heldId]), /active images/i);
  assert.equal(catalog.list().length, 2);

  const missingId = '123e4567-e89b-42d3-a456-426614174025';
  await catalog.add({
    id: missingId, title: 'Missing', source: 'Book.pdf', page: 2, imageNumber: 2,
    imageFile: `${missingId}.png`, thumbFile: `${missingId}.png`, width: 2, height: 2,
    hash: '2'.repeat(64), mime: 'image/png', rotation: 0, createdAt: '2026-08-11T12:00:00.000Z', state: 'active',
  });
  await assert.rejects(service.combineManaged([activeId, missingId]), /ENOENT/);
  assert.equal(catalog.list().length, 3);
});

test('ImageService preserves confirmed PDF context as searchable tags', async (t) => {
  const root = await tempRoot(t);
  const catalog = await Catalog.open(root);
  const folder = await catalog.createFolder('Bestiary Book');
  const batch = await catalog.createBatch({ kind: 'pdf', source: 'Bestiary.pdf', folderId: folder.id });
  const service = new ImageService(catalog, sharp);
  const pixels = Buffer.alloc(200 * 200 * 4, 180);

  await service.importPdfImage({ width: 200, height: 200, data: pixels }, {
    source: 'Bestiary.pdf', page: 14, imageNumber: 1, title: 'Antler Wraith',
    titleOrigin: 'page-heading', titleConfidence: 0.82, titleCandidates: [],
    tags: ['Bestiary'], tagSuggestions: [], reviewState: 'reviewed',
    folderId: folder.id, importBatchId: batch.id,
    bounds: { x: 30, y: 40, width: 200, height: 200 },
    pageDimensions: { width: 414, height: 630 },
  });

  assert.deepEqual(catalog.list()[0].tags, ['Bestiary']);
});

test('loose image batches use cleaned titles and a shared source folder', async (t) => {
  const root = await tempRoot(t);
  const sourceDirectory = path.join(root, 'Moon Maps');
  await mkdir(sourceDirectory);
  const source = path.join(sourceDirectory, 'moonlit_keep-v2-1920x1080-copy.jpg');
  await sharp({ create: { width: 320, height: 240, channels: 3, background: '#34506e' } }).jpeg().toFile(source);
  const catalog = await Catalog.open(path.join(root, 'library'));
  const rules = await ImportRuleStore.open(path.join(root, 'library'));
  const service = new ImageService(catalog, sharp, rules);

  const summary = await service.importLoose([source]);

  assert.deepEqual(summary, { added: 1, needsReview: 0, held: 0, duplicates: 0, unsupported: 0 });
  assert.equal(catalog.list()[0].title, 'Moonlit Keep');
  assert.equal(catalog.list()[0].titleOrigin, 'filename');
  assert.equal(catalog.listFolders()[0].name, 'Moon Maps');
  assert.equal(catalog.folderPath(catalog.list()[0].folderId), 'Moon Maps');
});

test('PdfImporter analyzes all page text before extracting complete caption metadata', async () => {
  const seen = [];
  const progress = [];
  const page = {
    view: [0, 0, 414, 630],
    objs: { get(_id, callback) { callback({ width: 200, height: 200, data: Buffer.alloc(160_000) }); } },
    commonObjs: { get() {} },
    async getTextContent() {
      return { items: [
        { str: 'The', width: 20, height: 14, transform: [14, 0, 0, 14, 50, 82] },
        { str: 'Clockwork', width: 68, height: 14, transform: [14, 0, 0, 14, 74, 82] },
        { str: 'Knight', width: 42, height: 14, hasEOL: true, transform: [14, 0, 0, 14, 146, 82] },
      ] };
    },
    async getOperatorList() {
      return { fnArray: [OPS.transform, OPS.paintImageXObject], argsArray: [[160, 0, 0, 120, 40, 100], ['hero']] };
    },
  };
  const importer = new PdfImporter({
    imageService: { async importPdfImage(_image, meta) { seen.push(meta); return { status: 'added' }; } },
    ops: OPS,
    readPdf: async () => Buffer.from('%PDF-fake'),
    pdfLoader: async () => ({ numPages: 1, getPage: async () => page }),
  });

  const summary = await importer.import('/books/Clockwork.pdf', (value) => progress.push(value));

  assert.deepEqual(summary, { added: 1, needsReview: 0, held: 0, duplicates: 0, unsupported: 0, pageErrors: 0 });
  assert.equal(seen[0].title, 'The Clockwork Knight');
  assert.equal(seen[0].titleOrigin, 'caption');
  assert.deepEqual(seen[0].pageDimensions, { width: 414, height: 630 });
  assert.deepEqual(progress.map(({ phase }) => phase), ['analysing', 'extracting']);
});

test('PdfImporter passes document context and tagged figure layout into metadata', async () => {
  const seen = [];
  let structTreeReads = 0;
  const header = { str: 'PART TWO | BESTIARY', width: 196, height: 6, transform: [6, 0, 0, 6, 200, 818] };
  const pages = [1, 2, 3].map((pageNumber) => ({
    view: [0, 0, 595, 842],
    objs: { get(_id, callback) { callback({ width: 300, height: 400, data: Buffer.alloc(480_000) }); } },
    commonObjs: { get() {} },
    async getTextContent() {
      return { items: pageNumber === 2 ? [
        header,
        { str: 'Banshee', width: 121, height: 34, fontName: 'Display-Bold', transform: [34, 0, 0, 34, 243, 766] },
        { str: 'Drifting incorporeal shades.', width: 300, height: 13, fontName: 'Body', transform: [13, 0, 0, 13, 65, 734] },
      ] : [header] };
    },
    async getStructTree() {
      structTreeReads += 1;
      return pageNumber === 2
        ? { role: 'Document', children: [{ role: 'Figure', bbox: [303, 354, 570, 705], children: [] }] }
        : { role: 'Document', children: [] };
    },
    async getOperatorList() {
      return pageNumber === 2
        ? { fnArray: [OPS.transform, OPS.paintImageXObject], argsArray: [[267, 0, 0, 351, 303, 354], ['hero']] }
        : { fnArray: [], argsArray: [] };
    },
  }));
  const importer = new PdfImporter({
    imageService: { async importPdfImage(_image, meta) { seen.push(meta); return { status: 'added' }; } },
    ops: OPS,
    readPdf: async () => Buffer.from('%PDF-fake'),
    pdfLoader: async () => ({ numPages: pages.length, getPage: async (number) => pages[number - 1] }),
  });

  const summary = await importer.import('/books/Example Monster Book.pdf');

  assert.equal(structTreeReads, 3);
  assert.deepEqual(summary, { added: 1, needsReview: 0, held: 0, duplicates: 0, unsupported: 0, pageErrors: 0 });
  assert.equal(seen[0].title, 'Banshee');
  assert.equal(seen[0].titleOrigin, 'page-heading');
  assert.deepEqual(seen[0].tags, ['Bestiary']);
  assert.deepEqual(seen[0].bounds, { x: 303, y: 354, width: 267, height: 351 });
});

test('real multi-page curation fixture separates confident, review, and held images', async (t) => {
  const { writeFile } = require('node:fs/promises');
  const root = await tempRoot(t);
  const pdfPath = path.join(root, 'Curation Book.pdf');
  await writeFile(pdfPath, createCurationPdf());
  const catalog = await Catalog.open(path.join(root, 'library'));
  const rules = await ImportRuleStore.open(path.join(root, 'library'));
  const importer = new PdfImporter({ imageService: new ImageService(catalog, sharp, rules) });

  const summary = await importer.import(pdfPath);
  const items = catalog.list();

  assert.deepEqual(summary, { added: 2, needsReview: 1, held: 1, duplicates: 0, unsupported: 0, pageErrors: 0 });
  assert.equal(items.find(({ page, imageNumber }) => page === 1 && imageNumber === 1).title, 'The Clockwork Knight');
  assert.equal(items.find(({ page, imageNumber }) => page === 1 && imageNumber === 1).titleOrigin, 'caption');
  assert.equal(items.find(({ page }) => page === 2).reviewState, 'needs-metadata');
  assert.equal(items.find(({ state }) => state === 'held').width, 80);
});
