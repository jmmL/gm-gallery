const test = require('node:test');
const assert = require('node:assert/strict');
const { mkdtemp, rm } = require('node:fs/promises');
const os = require('node:os');
const path = require('node:path');

const { createAudienceApi } = require('../src/preload/audience-api');
const { createControllerApi } = require('../src/preload/controller-api');
const { Catalog } = require('../src/services/catalog');
const { registerIpc, validateId, validateTitle } = require('../src/ipc');

test('controller API exposes only allow-listed table commands', async () => {
  const invoked = [];
  const listeners = [];
  const api = createControllerApi(
    async (channel, ...args) => {
      invoked.push([channel, ...args]);
      return channel;
    },
    (channel, callback) => listeners.push([channel, callback]),
  );

  assert.deepEqual(Object.keys(api).sort(), [
    'addImages', 'blank', 'clearLibrary', 'combineItems', 'createFolder', 'deleteFolder', 'deleteItem',
    'deleteRule', 'discardHeld', 'getCatalog', 'importPdf', 'keepHeld', 'markReviewed',
    'moveFolder', 'moveItems', 'onCatalog', 'onImportProgress', 'onNotice', 'present',
    'removeItem', 'removeItems', 'rename', 'renameFolder', 'reopenAudience', 'resetImportLearning',
    'rotate', 'setImageBackground', 'setStarred', 'setTags', 'updateRule',
  ].sort());
  await api.present('item-id');
  await api.rename('item-id', 'New title');
  await api.setImageBackground('item-id', 'transparent');
  api.onCatalog(() => {});
  assert.deepEqual(invoked, [
    ['presentation:present', 'item-id'],
    ['catalog:rename', 'item-id', 'New title'],
    ['catalog:set-background', 'item-id', 'transparent'],
  ]);
  assert.equal(listeners[0][0], 'catalog:changed');
});

test('audience API unwraps Electron events and returns an unsubscribe function', () => {
  let registered;
  let removed;
  const api = createAudienceApi(
    (channel, callback) => { registered = { channel, callback }; },
    (channel, callback) => { removed = { channel, callback }; },
  );
  let received;
  const unsubscribe = api.onState((state) => { received = state; });
  registered.callback({ sender: 'electron' }, { blank: false, rotation: 90 });
  unsubscribe();

  assert.equal(registered.channel, 'audience:state');
  assert.deepEqual(received, { blank: false, rotation: 90 });
  assert.deepEqual(removed, registered);
});

test('IPC validators reject traversal-like identifiers and unusable titles', () => {
  assert.equal(validateId('123e4567-e89b-42d3-a456-426614174000'), '123e4567-e89b-42d3-a456-426614174000');
  assert.throws(() => validateId('../../secret'), /identifier/i);
  assert.equal(validateTitle('  Moon   Map  '), 'Moon Map');
  assert.throws(() => validateTitle('  '), /title/i);
  assert.throws(() => validateTitle('a'.repeat(201)), /title/i);
});

test('registered IPC handlers drive the real catalog and audience state', async (t) => {
  const directory = await mkdtemp(path.join(os.tmpdir(), 'gm-gallery-ipc-'));
  t.after(() => rm(directory, { recursive: true, force: true }));
  const catalog = await Catalog.open(directory);
  const id = '123e4567-e89b-42d3-a456-426614174000';
  await catalog.add({
    id,
    title: 'Old title',
    source: 'Book.pdf',
    page: 2,
    imageNumber: 1,
    imageFile: `${id}.png`,
    thumbFile: `${id}.png`,
    width: 800,
    height: 600,
    hash: 'b'.repeat(64),
    mime: 'image/png',
    rotation: 0,
    createdAt: '2026-08-09T12:00:00.000Z',
  });
  const handlers = new Map();
  const ipcMain = { handle: (channel, handler) => handlers.set(channel, handler) };
  const calls = [];
  const audience = {
    present: (item) => calls.push(['present', item]),
    blank: () => calls.push(['blank']),
    reopen: () => calls.push(['reopen']),
  };
  registerIpc({
    ipcMain,
    dialog: { showOpenDialog: async () => ({ canceled: true, filePaths: [] }) },
    controllerWindow: { webContents: { send: () => {} } },
    audience,
    catalog,
    imageService: {},
    pdfImporter: {},
    importQueue: {},
    assetUrl: (kind, filename) => `gm-image://${kind}/${filename}`,
  });

  const listed = await handlers.get('catalog:get')();
  assert.equal(listed.items[0].thumbUrl, `gm-image://thumbs/${id}.png`);
  await handlers.get('presentation:present')({}, id);
  await handlers.get('catalog:rename')({}, id, 'New title');
  await handlers.get('presentation:rotate')({}, id);
  await handlers.get('presentation:blank')();

  assert.equal(catalog.list()[0].title, 'New title');
  assert.equal(catalog.list()[0].rotation, 90);
  assert.deepEqual(calls.map(([name]) => name), ['present', 'present', 'blank']);
  assert.equal(calls[1][1].rotation, 90);
});
