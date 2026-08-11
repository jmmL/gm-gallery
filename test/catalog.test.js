const test = require('node:test');
const assert = require('node:assert/strict');
const { mkdtemp, readFile, readdir, rm, writeFile, access } = require('node:fs/promises');
const os = require('node:os');
const path = require('node:path');

const { Catalog } = require('../src/services/catalog');

const SAMPLE_ITEM = Object.freeze({
  id: '123e4567-e89b-42d3-a456-426614174000',
  title: 'The Pale Widow',
  source: 'Bestiary.pdf',
  page: 4,
  imageNumber: 2,
  imageFile: '123e4567.png',
  thumbFile: '123e4567.png',
  width: 1200,
  height: 900,
  hash: 'a'.repeat(64),
  mime: 'image/png',
  rotation: 0,
  createdAt: '2026-08-09T12:00:00.000Z',
});

async function tempCatalog() {
  const directory = await mkdtemp(path.join(os.tmpdir(), 'gm-gallery-catalog-'));
  return {
    directory,
    cleanup: () => rm(directory, { recursive: true, force: true }),
  };
}

async function exists(filePath) {
  try {
    await access(filePath);
    return true;
  } catch {
    return false;
  }
}

test('Catalog persists additions, renames, and wrapped rotation atomically', async (t) => {
  const { directory, cleanup } = await tempCatalog();
  t.after(cleanup);
  const catalog = await Catalog.open(directory);

  assert.equal(await catalog.add({ ...SAMPLE_ITEM }), true);
  await catalog.rename(SAMPLE_ITEM.id, '  Widow of the Mere  ');
  await catalog.rotate(SAMPLE_ITEM.id);
  await catalog.rotate(SAMPLE_ITEM.id);
  await catalog.rotate(SAMPLE_ITEM.id);
  await catalog.rotate(SAMPLE_ITEM.id);

  const reopened = await Catalog.open(directory);
  assert.equal(reopened.list()[0].title, 'Widow of the Mere');
  assert.equal(reopened.list()[0].rotation, 0);
  assert.equal(await exists(path.join(directory, 'catalog.json.tmp')), false);
  assert.equal(JSON.parse(await readFile(path.join(directory, 'catalog.json'), 'utf8')).version, 2);
});

test('Catalog defaults, persists, validates, and rolls back image background mode', async (t) => {
  const { directory, cleanup } = await tempCatalog();
  t.after(cleanup);
  const catalog = await Catalog.open(directory);
  await catalog.add({ ...SAMPLE_ITEM });

  assert.equal(catalog.list()[0].backgroundMode, 'original');
  await catalog.setBackgroundMode(SAMPLE_ITEM.id, 'transparent');
  const reopened = await Catalog.open(directory);
  assert.equal(reopened.list()[0].backgroundMode, 'transparent');
  await assert.rejects(reopened.setBackgroundMode(SAMPLE_ITEM.id, 'blue'), /background/i);

  reopened.persist = async () => { throw new Error('disk unavailable'); };
  await assert.rejects(reopened.setBackgroundMode(SAMPLE_ITEM.id, 'original'), /disk unavailable/);
  assert.equal(reopened.list()[0].backgroundMode, 'transparent');
});

test('Catalog rejects a duplicate content hash without changing storage', async (t) => {
  const { directory, cleanup } = await tempCatalog();
  t.after(cleanup);
  const catalog = await Catalog.open(directory);

  assert.equal(await catalog.add({ ...SAMPLE_ITEM }), true);
  assert.equal(await catalog.add({ ...SAMPLE_ITEM, id: '123e4567-e89b-42d3-a456-426614174001' }), false);
  assert.equal(catalog.hasHash(SAMPLE_ITEM.hash), true);
  assert.equal(catalog.list().length, 1);
});

test('Catalog quarantines invalid JSON and preserves it byte-for-byte', async (t) => {
  const { directory, cleanup } = await tempCatalog();
  t.after(cleanup);
  const invalid = '{definitely broken';
  await writeFile(path.join(directory, 'catalog.json'), invalid);

  const catalog = await Catalog.open(directory);
  const files = await readdir(directory);
  const quarantined = files.find((name) => name.startsWith('catalog.corrupt-'));

  assert.equal(catalog.list().length, 0);
  assert.match(catalog.warning, /preserved/i);
  assert.ok(quarantined);
  assert.equal(await readFile(path.join(directory, quarantined), 'utf8'), invalid);
});

test('Catalog refuses malformed items before writing them', async (t) => {
  const { directory, cleanup } = await tempCatalog();
  t.after(cleanup);
  const catalog = await Catalog.open(directory);

  await assert.rejects(
    catalog.add({ ...SAMPLE_ITEM, rotation: 45 }),
    /rotation/i,
  );
  assert.equal(catalog.list().length, 0);
});

test('Catalog removal deletes only managed image and thumbnail copies', async (t) => {
  const { directory, cleanup } = await tempCatalog();
  t.after(cleanup);
  const source = path.join(directory, 'source.png');
  await writeFile(source, 'source');
  const catalog = await Catalog.open(directory);
  await writeFile(catalog.assetPath('images', SAMPLE_ITEM.imageFile), 'managed');
  await writeFile(catalog.assetPath('thumbs', SAMPLE_ITEM.thumbFile), 'thumb');
  await catalog.add({ ...SAMPLE_ITEM });

  assert.equal(await catalog.remove(SAMPLE_ITEM.id), true);
  assert.equal(await exists(source), true);
  assert.equal(await exists(catalog.assetPath('images', SAMPLE_ITEM.imageFile)), false);
  assert.equal(await exists(catalog.assetPath('thumbs', SAMPLE_ITEM.thumbFile)), false);
});
