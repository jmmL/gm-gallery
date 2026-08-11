const test = require('node:test');
const assert = require('node:assert/strict');
const { mkdtemp, access, mkdir, readFile, rename, rm, writeFile } = require('node:fs/promises');
const os = require('node:os');
const path = require('node:path');

const { Catalog, VERSION } = require('../src/services/catalog');

const ID = '123e4567-e89b-42d3-a456-426614174000';
const LEGACY_ITEM = {
  id: ID,
  title: 'Trusted old title',
  source: 'Old Book.pdf',
  page: 4,
  imageNumber: 2,
  imageFile: `${ID}.png`,
  thumbFile: `${ID}.png`,
  width: 1200,
  height: 900,
  hash: 'a'.repeat(64),
  mime: 'image/png',
  rotation: 0,
  createdAt: '2026-08-09T12:00:00.000Z',
};

async function directory(t) {
  const value = await mkdtemp(path.join(os.tmpdir(), 'gm-gallery-catalog-v2-'));
  t.after(() => rm(value, { recursive: true, force: true }));
  return value;
}

async function exists(filePath) {
  try { await access(filePath); return true; } catch { return false; }
}

test('Catalog migrates version 1 without changing trusted titles or filing legacy images', async (t) => {
  const root = await directory(t);
  await writeFile(path.join(root, 'catalog.json'), `${JSON.stringify({ version: 1, items: [LEGACY_ITEM] })}\n`);

  const catalog = await Catalog.open(root);
  const [item] = catalog.list();

  assert.equal(VERSION, 2);
  assert.equal(item.title, 'Trusted old title');
  assert.equal(item.titleOrigin, 'legacy');
  assert.equal(item.reviewState, 'reviewed');
  assert.equal(item.folderId, null);
  assert.equal(item.starred, false);
  assert.deepEqual(item.tags, []);
  assert.equal(JSON.parse(await readFile(path.join(root, 'catalog.json'), 'utf8')).version, 2);
});

test('nested folders reject cycles and deleting a subtree unfiles rather than deletes images', async (t) => {
  const root = await directory(t);
  const catalog = await Catalog.open(root);
  const campaign = await catalog.createFolder('Campaign One');
  const adventure = await catalog.createFolder('The Northern Marches', campaign.id);
  await catalog.add({ ...LEGACY_ITEM, folderId: adventure.id });

  await assert.rejects(catalog.moveFolder(campaign.id, adventure.id), /cycle/i);
  const result = await catalog.deleteFolderAndUnfile(campaign.id);

  assert.deepEqual(result, { foldersRemoved: 2, imagesUnfiled: 1 });
  assert.deepEqual(catalog.listFolders(), []);
  assert.equal(catalog.list()[0].folderId, null);
  assert.equal(catalog.list().length, 1);
});

test('stars, tags, review state, and held activation persist across restarts', async (t) => {
  const root = await directory(t);
  let catalog = await Catalog.open(root);
  const folder = await catalog.createFolder('Bestiary');
  await catalog.add({
    ...LEGACY_ITEM,
    state: 'held',
    folderId: null,
    intendedFolderId: folder.id,
    heldByRuleId: '00000000-0000-4000-8000-000000000128',
    reviewState: 'needs-metadata',
    tagSuggestions: ['creature'],
  });
  await catalog.activateHeld(ID);
  await catalog.setStarred(ID, true);
  await catalog.setTags(ID, ['Undead', 'boss', 'undead']);
  await catalog.markReviewed([ID]);

  catalog = await Catalog.open(root);
  const [item] = catalog.list();
  assert.equal(item.state, 'active');
  assert.equal(item.folderId, folder.id);
  assert.equal(item.starred, true);
  assert.deepEqual(item.tags, ['Undead', 'boss']);
  assert.equal(item.reviewState, 'reviewed');
  assert.equal(item.heldByRuleId, null);
});

test('clearContent removes managed content and organisation while preserving rules and sources', async (t) => {
  const root = await directory(t);
  const source = path.join(root, 'source.pdf');
  const rules = path.join(root, 'import-rules.json');
  await writeFile(source, 'source');
  await writeFile(rules, '{"version":1,"rules":[]}\n');
  const catalog = await Catalog.open(root);
  await writeFile(catalog.assetPath('images', LEGACY_ITEM.imageFile), 'image');
  await writeFile(catalog.assetPath('thumbs', LEGACY_ITEM.thumbFile), 'thumb');
  const folder = await catalog.createFolder('Book');
  await catalog.add({ ...LEGACY_ITEM, folderId: folder.id, starred: true, tags: ['map'] });

  const counts = await catalog.clearContent();

  assert.deepEqual(counts, { images: 1, folders: 1, held: 0 });
  assert.deepEqual(catalog.list(), []);
  assert.deepEqual(catalog.listFolders(), []);
  assert.equal(await exists(source), true);
  assert.equal(await exists(rules), true);
  assert.equal(await exists(catalog.assetPath('images', LEGACY_ITEM.imageFile)), false);
});

test('Catalog rolls back an interrupted staged clear instead of losing content', async (t) => {
  const root = await directory(t);
  const images = path.join(root, 'images');
  const thumbs = path.join(root, 'thumbs');
  const imageStage = path.join(root, 'images.clear-test');
  const thumbStage = path.join(root, 'thumbs.clear-test');
  await mkdir(imageStage, { recursive: true });
  await mkdir(thumbStage, { recursive: true });
  await writeFile(path.join(imageStage, LEGACY_ITEM.imageFile), 'image');
  await writeFile(path.join(thumbStage, LEGACY_ITEM.thumbFile), 'thumb');
  await mkdir(images, { recursive: true });
  await mkdir(thumbs, { recursive: true });
  const previousDocument = { version: 2, items: [{
    ...LEGACY_ITEM,
    folderId: null, starred: false, tags: [], tagSuggestions: [], titleOrigin: 'legacy',
    titleConfidence: null, titleCandidates: [], reviewState: 'reviewed', state: 'active',
    heldByRuleId: null, intendedFolderId: null, importBatchId: null,
    perceptualHash: null, pdfPlacement: null,
  }], folders: [], batches: [] };
  await writeFile(path.join(root, 'catalog.json'), '{"version":2,"items":[],"folders":[],"batches":[]}\n');
  await writeFile(path.join(root, 'clear-operation.json'), JSON.stringify({
    phase: 'staged', imageStage: path.basename(imageStage), thumbStage: path.basename(thumbStage), previousDocument,
  }));

  const catalog = await Catalog.open(root);

  assert.equal(catalog.list().length, 1);
  assert.equal(await readFile(catalog.assetPath('images', LEGACY_ITEM.imageFile), 'utf8'), 'image');
  assert.equal(await exists(path.join(root, 'clear-operation.json')), false);
});

test('Catalog rolls back an interrupted staged item removal', async (t) => {
  const root = await directory(t);
  let catalog = await Catalog.open(root);
  await writeFile(catalog.assetPath('images', LEGACY_ITEM.imageFile), 'image');
  await writeFile(catalog.assetPath('thumbs', LEGACY_ITEM.thumbFile), 'thumb');
  await catalog.add(LEGACY_ITEM);
  const previousDocument = JSON.parse(await readFile(path.join(root, 'catalog.json'), 'utf8'));
  const imageStage = `${LEGACY_ITEM.imageFile}.remove-test`;
  const thumbStage = `${LEGACY_ITEM.thumbFile}.remove-test`;
  await rename(catalog.assetPath('images', LEGACY_ITEM.imageFile), catalog.assetPath('images', imageStage));
  await rename(catalog.assetPath('thumbs', LEGACY_ITEM.thumbFile), catalog.assetPath('thumbs', thumbStage));
  await writeFile(path.join(root, 'catalog.json'), '{"version":2,"items":[],"folders":[],"batches":[]}\n');
  await writeFile(path.join(root, 'remove-operation.json'), JSON.stringify({
    phase: 'staged', imageFile: LEGACY_ITEM.imageFile, thumbFile: LEGACY_ITEM.thumbFile,
    imageStage, thumbStage, previousDocument,
  }));

  catalog = await Catalog.open(root);

  assert.equal(catalog.list().length, 1);
  assert.equal(await readFile(catalog.assetPath('images', LEGACY_ITEM.imageFile), 'utf8'), 'image');
  assert.equal(await exists(path.join(root, 'remove-operation.json')), false);
});

test('Catalog completes cleanup after a committed item removal is interrupted', async (t) => {
  const root = await directory(t);
  const catalog = await Catalog.open(root);
  await writeFile(catalog.assetPath('images', LEGACY_ITEM.imageFile), 'image');
  await writeFile(catalog.assetPath('thumbs', LEGACY_ITEM.thumbFile), 'thumb');
  const imageStage = `${LEGACY_ITEM.imageFile}.remove-test`;
  const thumbStage = `${LEGACY_ITEM.thumbFile}.remove-test`;
  await rename(catalog.assetPath('images', LEGACY_ITEM.imageFile), catalog.assetPath('images', imageStage));
  await rename(catalog.assetPath('thumbs', LEGACY_ITEM.thumbFile), catalog.assetPath('thumbs', thumbStage));
  await writeFile(path.join(root, 'remove-operation.json'), JSON.stringify({
    phase: 'committed', imageFile: LEGACY_ITEM.imageFile, thumbFile: LEGACY_ITEM.thumbFile,
    imageStage, thumbStage, previousDocument: { version: 2, items: [], folders: [], batches: [] },
  }));

  const reopened = await Catalog.open(root);

  assert.deepEqual(reopened.list(), []);
  assert.equal(await exists(reopened.assetPath('images', imageStage)), false);
  assert.equal(await exists(reopened.assetPath('thumbs', thumbStage)), false);
  assert.equal(await exists(path.join(root, 'remove-operation.json')), false);
});

test('removeMany deletes selected managed copies while preserving source files', async (t) => {
  const root = await directory(t);
  const catalog = await Catalog.open(root);
  const secondId = '123e4567-e89b-42d3-a456-426614174001';
  const source = path.join(root, 'source.pdf');
  await writeFile(source, 'source');
  for (const current of [LEGACY_ITEM, {
    ...LEGACY_ITEM,
    id: secondId,
    imageFile: `${secondId}.png`,
    thumbFile: `${secondId}.png`,
    hash: 'b'.repeat(64),
  }]) {
    await writeFile(catalog.assetPath('images', current.imageFile), 'image');
    await writeFile(catalog.assetPath('thumbs', current.thumbFile), 'thumb');
    await catalog.add(current);
  }

  const result = await catalog.removeMany([ID, secondId, ID]);

  assert.deepEqual(result, { removed: 2 });
  assert.deepEqual(catalog.list(), []);
  assert.equal(await exists(catalog.assetPath('images', LEGACY_ITEM.imageFile)), false);
  assert.equal(await exists(catalog.assetPath('thumbs', `${secondId}.png`)), false);
  assert.equal(await exists(source), true);
});
