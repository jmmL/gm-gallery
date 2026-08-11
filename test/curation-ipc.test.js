const test = require('node:test');
const assert = require('node:assert/strict');
const { mkdtemp, rm } = require('node:fs/promises');
const os = require('node:os');
const path = require('node:path');

const { createControllerApi } = require('../src/preload/controller-api');
const { buildAssetUrl } = require('../src/app-config');
const { Catalog } = require('../src/services/catalog');
const { ImportRuleStore } = require('../src/services/import-rules');
const { registerIpc } = require('../src/ipc');

const ITEM_ID = '123e4567-e89b-42d3-a456-426614174000';

function item(overrides = {}) {
  return {
    id: ITEM_ID, title: 'Old Map', source: 'Book.pdf', sourceKind: 'pdf', page: 2, imageNumber: 1,
    imageFile: `${ITEM_ID}.png`, thumbFile: `${ITEM_ID}.png`, width: 210, height: 193,
    hash: 'a'.repeat(64), mime: 'image/png', rotation: 0, createdAt: '2026-08-09T12:00:00.000Z',
    perceptualHash: '0000000000000000', pdfPlacement: null, ...overrides,
  };
}

test('controller preload exposes the complete curation command surface', async () => {
  const calls = [];
  const api = createControllerApi(async (channel, ...args) => { calls.push([channel, ...args]); }, () => {});
  const secondId = '123e4567-e89b-42d3-a456-426614174001';

  await api.createFolder('Campaign', null);
  await api.setStarred([ITEM_ID], true);
  await api.setImageBackground(ITEM_ID, 'transparent');
  await api.removeItem(ITEM_ID, { mode: 'remove-only' });
  await api.removeItems([ITEM_ID, secondId]);
  await api.combineItems([ITEM_ID, secondId]);
  await api.clearLibrary('CLEAR');
  await api.resetImportLearning();

  assert.deepEqual(calls, [
    ['folder:create', 'Campaign', null],
    ['catalog:set-starred', [ITEM_ID], true],
    ['catalog:set-background', ITEM_ID, 'transparent'],
    ['catalog:remove', ITEM_ID, { mode: 'remove-only' }],
    ['catalog:remove-many', [ITEM_ID, secondId]],
    ['catalog:combine', [ITEM_ID, secondId]],
    ['catalog:clear', 'CLEAR'],
    ['rules:reset'],
  ]);
});

test('background IPC persists a validated mode, refreshes the current item, and serializes virtual URLs', async (t) => {
  const root = await mkdtemp(path.join(os.tmpdir(), 'gm-gallery-background-ipc-'));
  t.after(() => rm(root, { recursive: true, force: true }));
  const catalog = await Catalog.open(root);
  await catalog.add(item());
  const handlers = new Map();
  const refreshed = [];
  registerIpc({
    ipcMain: { handle: (channel, handler) => handlers.set(channel, handler) },
    dialog: {}, controllerWindow: { webContents: { send() {} } },
    audience: { present() {}, refresh: (value) => refreshed.push(value), blank() {}, reopen() {} },
    catalog,
    ruleStore: await ImportRuleStore.open(root),
    imageService: {}, pdfImporter: {}, importQueue: { isBusy: () => false },
    assetUrl: buildAssetUrl,
  });

  const original = await handlers.get('catalog:get')();
  assert.equal(original.items[0].imageUrl, `gm-image://images/${ITEM_ID}.png`);
  const result = await handlers.get('catalog:set-background')({}, ITEM_ID, 'transparent');

  assert.equal(catalog.list()[0].backgroundMode, 'transparent');
  assert.equal(result.items[0].imageUrl, `gm-image://images/${ITEM_ID}.png?background=transparent`);
  assert.equal(result.items[0].thumbUrl, `gm-image://thumbs/${ITEM_ID}.png?background=transparent`);
  assert.equal(refreshed.length, 1);
  assert.equal(refreshed[0].imageUrl, result.items[0].imageUrl);
  await assert.rejects(handlers.get('catalog:set-background')({}, ITEM_ID, 'sepia'), /background/i);
  assert.equal(catalog.list()[0].backgroundMode, 'transparent');
});

test('combine IPC validates active ordered IDs and returns the combined item identifier', async (t) => {
  const root = await mkdtemp(path.join(os.tmpdir(), 'gm-gallery-combine-ipc-'));
  t.after(() => rm(root, { recursive: true, force: true }));
  const catalog = await Catalog.open(root);
  const secondId = '123e4567-e89b-42d3-a456-426614174001';
  const combinedId = '123e4567-e89b-42d3-a456-426614174002';
  await catalog.add(item());
  await catalog.add(item({ id: secondId, hash: 'b'.repeat(64), imageFile: `${secondId}.png`, thumbFile: `${secondId}.png` }));
  const handlers = new Map();
  const combinations = [];
  registerIpc({
    ipcMain: { handle: (channel, handler) => handlers.set(channel, handler) },
    dialog: {}, controllerWindow: { webContents: { send() {} } },
    audience: { present() {}, blank() {}, reopen() {} }, catalog,
    ruleStore: await ImportRuleStore.open(root),
    imageService: {
      async combineManaged(ids) {
        combinations.push(ids);
        return { status: 'added', item: { id: combinedId } };
      },
    },
    pdfImporter: {}, importQueue: { isBusy: () => false },
    assetUrl: (kind, filename) => `gm-image://${kind}/${filename}`,
  });

  const result = await handlers.get('catalog:combine')({}, [secondId, ITEM_ID]);

  assert.deepEqual(combinations, [[secondId, ITEM_ID]]);
  assert.equal(result.combinedId, combinedId);
  assert.equal(result.combinationStatus, 'added');
  await assert.rejects(handlers.get('catalog:combine')({}, [ITEM_ID]), /two images/i);
});

test('batch-removal IPC validates all IDs, removes them, blanks once, and refreshes once', async (t) => {
  const root = await mkdtemp(path.join(os.tmpdir(), 'gm-gallery-batch-remove-ipc-'));
  t.after(() => rm(root, { recursive: true, force: true }));
  const catalog = await Catalog.open(root);
  const secondId = '123e4567-e89b-42d3-a456-426614174001';
  await catalog.add(item());
  await catalog.add(item({ id: secondId, hash: 'b'.repeat(64), imageFile: `${secondId}.png`, thumbFile: `${secondId}.png` }));
  const handlers = new Map();
  const sent = [];
  let blanks = 0;
  registerIpc({
    ipcMain: { handle: (channel, handler) => handlers.set(channel, handler) },
    dialog: {},
    controllerWindow: { webContents: { send: (channel, payload) => sent.push([channel, payload]) } },
    audience: { present() {}, blank: () => { blanks += 1; }, reopen() {} },
    catalog,
    ruleStore: await ImportRuleStore.open(root),
    imageService: {},
    pdfImporter: {},
    importQueue: { isBusy: () => false },
    assetUrl: (kind, filename) => `gm-image://${kind}/${filename}`,
  });

  const result = await handlers.get('catalog:remove-many')({}, [ITEM_ID, secondId]);

  assert.deepEqual(result.items, []);
  assert.equal(blanks, 1);
  assert.equal(sent.filter(([channel]) => channel === 'catalog:changed').length, 1);
  await assert.rejects(handlers.get('catalog:remove-many')({}, [ITEM_ID, '../../bad']), /identifier/i);
});

test('curation IPC validates and persists folders, metadata, learning, and clearing', async (t) => {
  const root = await mkdtemp(path.join(os.tmpdir(), 'gm-gallery-curation-ipc-'));
  t.after(() => rm(root, { recursive: true, force: true }));
  const catalog = await Catalog.open(root);
  const ruleStore = await ImportRuleStore.open(root);
  await catalog.add(item({ reviewState: 'needs-metadata' }));
  const handlers = new Map();
  const sent = [];
  const audienceCalls = [];
  const measuredCoverage = [];
  registerIpc({
    ipcMain: { handle: (channel, handler) => handlers.set(channel, handler) },
    dialog: {},
    controllerWindow: { webContents: { send: (channel, payload) => sent.push([channel, payload]) } },
    audience: { present() {}, blank: () => audienceCalls.push('blank'), reopen() {} },
    catalog,
    ruleStore,
    imageService: {
      async ensureContentCoverage(id) {
        measuredCoverage.push(id);
        return catalog.setContentCoverage(id, 0.014);
      },
    },
    pdfImporter: {},
    importQueue: { isBusy: () => false },
    assetUrl: (kind, filename) => `gm-image://${kind}/${filename}`,
  });

  const folderPayload = await handlers.get('folder:create')({}, 'Campaign', null);
  const folderId = folderPayload.folders[0].id;
  await handlers.get('catalog:move-items')({}, [ITEM_ID], folderId);
  await handlers.get('catalog:set-starred')({}, [ITEM_ID], true);
  await handlers.get('catalog:set-tags')({}, ITEM_ID, ['Map', 'night', 'map']);
  await handlers.get('review:mark-reviewed')({}, [ITEM_ID]);

  assert.equal(catalog.list()[0].folderId, folderId);
  assert.equal(catalog.list()[0].starred, true);
  assert.deepEqual(catalog.list()[0].tags, ['Map', 'night']);
  assert.equal(catalog.list()[0].reviewState, 'reviewed');

  await handlers.get('catalog:remove')({}, ITEM_ID, {
    mode: 'remove-and-learn', ruleType: 'size', scope: { type: 'global' },
    parameters: { maxShortEdge: 193, maxArea: 40_530 },
  });
  assert.equal(catalog.list().length, 0);
  assert.equal(ruleStore.list().length, 2);
  assert.equal(ruleStore.list()[1].type, 'size');

  const secondId = '123e4567-e89b-42d3-a456-426614174001';
  await catalog.add(item({ id: secondId, hash: 'b'.repeat(64), imageFile: `${secondId}.png`, thumbFile: `${secondId}.png` }));
  await handlers.get('catalog:remove')({}, secondId, {
    mode: 'remove-and-learn', ruleType: 'decoration', scope: { type: 'source', source: 'Book.pdf' },
    parameters: { maxHammingDistance: 4, aspectTolerance: 0.05 },
  });
  const decorationRule = ruleStore.list().at(-1);
  assert.equal(decorationRule.type, 'decoration');
  assert.equal(decorationRule.scope.type, 'source');
  assert.equal(decorationRule.parameters.maxHammingDistance, 4);
  assert.equal(decorationRule.parameters.aspectTolerance, 0.05);

  const thirdId = '123e4567-e89b-42d3-a456-426614174002';
  await catalog.add(item({ id: thirdId, hash: 'c'.repeat(64), imageFile: `${thirdId}.png`, thumbFile: `${thirdId}.png` }));
  await handlers.get('catalog:remove')({}, thirdId, {
    mode: 'remove-and-learn', ruleType: 'empty', scope: { type: 'global' },
    parameters: { maxContentCoverage: 0.02 },
  });
  const emptyRule = ruleStore.list().at(-1);
  assert.deepEqual(measuredCoverage, [thirdId]);
  assert.equal(emptyRule.type, 'empty');
  assert.equal(emptyRule.name, 'Empty images up to 2% content');
  assert.equal(emptyRule.parameters.maxContentCoverage, 0.02);

  const fourthId = '123e4567-e89b-42d3-a456-426614174003';
  await catalog.add(item({ id: fourthId, hash: 'd'.repeat(64), imageFile: `${fourthId}.png`, thumbFile: `${fourthId}.png` }));
  await assert.rejects(handlers.get('catalog:clear')({}, 'delete'), /CLEAR/);
  await handlers.get('catalog:clear')({}, 'CLEAR');

  assert.equal(catalog.list().length, 0);
  assert.equal(catalog.listFolders().length, 0);
  assert.equal(ruleStore.list().length, 4);
  assert.ok(audienceCalls.length >= 2);
  assert.ok(sent.some(([channel]) => channel === 'catalog:changed'));
});
