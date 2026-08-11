const test = require('node:test');
const assert = require('node:assert/strict');
const { readFile } = require('node:fs/promises');
const { JSDOM } = require('jsdom');

const { createControllerApp } = require('../src/renderer/controller');

const ACTIVE_ID = '123e4567-e89b-42d3-a456-426614174000';
const HELD_ID = '123e4567-e89b-42d3-a456-426614174001';
const FOLDER_ID = '123e4567-e89b-42d3-a456-426614174010';

async function dom() {
  return new JSDOM(await readFile('src/renderer/controller.html', 'utf8'), { url: 'file:///controller.html' });
}

function payload() {
  return {
    warning: '', importing: false,
    folders: [{ id: FOLDER_ID, name: 'Campaign', parentId: null, sourceKey: null, createdAt: '2026-08-10' }],
    rules: [{
      id: '00000000-0000-4000-8000-000000000128', name: 'Small PDF assets', type: 'size',
      system: true, enabled: true, matchCount: 3, scope: { type: 'global' }, kinds: ['pdf'],
      parameters: { maxShortEdge: 127, maxArea: 39_999 }, exceptions: [], createdAt: '2026-08-10',
    }],
    batches: [],
    counts: { images: 2, active: 1, held: 1, folders: 1 },
    items: [
      {
        id: ACTIVE_ID, title: 'Moon Map', source: 'Book.pdf', page: 2, imageNumber: 1,
        width: 210, height: 193, rotation: 0, imageUrl: 'gm-image://images/map.png',
        thumbUrl: 'gm-image://thumbs/map.png', folderId: FOLDER_ID, folderPath: 'Campaign',
        starred: false, tags: ['night'], tagSuggestions: ['dungeon'], titleCandidates: [],
        reviewState: 'needs-metadata', state: 'active',
      },
      {
        id: HELD_ID, title: 'Small ornament', source: 'Book.pdf', page: 3, imageNumber: 2,
        width: 100, height: 100, rotation: 0, imageUrl: 'gm-image://images/held.png',
        thumbUrl: 'gm-image://thumbs/held.png', folderId: null, folderPath: '',
        starred: false, tags: [], tagSuggestions: [], titleCandidates: [],
        reviewState: 'reviewed', state: 'held', heldByRuleId: '00000000-0000-4000-8000-000000000128',
      },
    ],
  };
}

function api(calls) {
  const listeners = {};
  return {
    listeners,
    getCatalog: async () => payload(),
    onCatalog: (callback) => { listeners.catalog = callback; return () => {}; },
    onImportProgress: () => () => {}, onNotice: () => () => {},
    present: async (id) => calls.push(['present', id]), rotate: async () => {}, blank: async () => {},
    reopenAudience: async () => {}, importPdf: async () => {}, addImages: async () => {}, rename: async () => {},
    createFolder: async () => {}, renameFolder: async () => {}, moveFolder: async () => {}, deleteFolder: async () => {},
    moveItems: async (...args) => calls.push(['moveItems', ...args]),
    setStarred: async (...args) => calls.push(['setStarred', ...args]),
    setTags: async (...args) => calls.push(['setTags', ...args]),
    markReviewed: async (...args) => calls.push(['markReviewed', ...args]),
    removeItem: async (...args) => calls.push(['removeItem', ...args]),
    keepHeld: async (...args) => calls.push(['keepHeld', ...args]),
    discardHeld: async (...args) => calls.push(['discardHeld', ...args]),
    clearLibrary: async (...args) => calls.push(['clearLibrary', ...args]),
    updateRule: async (...args) => calls.push(['updateRule', ...args]),
    deleteRule: async (...args) => calls.push(['deleteRule', ...args]),
    resetImportLearning: async () => calls.push(['resetImportLearning']),
  };
}

test('controller renders smart views, nested folders, and one-click stars', async () => {
  const window = await dom();
  const calls = [];
  await createControllerApp({ document: window.window.document, api: api(calls), confirm: () => true, prompt: () => null }).start();

  assert.equal(window.window.document.querySelectorAll('.folder-node').length, 1);
  assert.equal(window.window.document.querySelectorAll('.image-card').length, 1);
  assert.equal(window.window.document.querySelector('#view-held .nav-count').textContent, '1');

  window.window.document.querySelector('.card-star').click();
  await Promise.resolve();
  assert.deepEqual(calls.at(-1), ['setStarred', [ACTIVE_ID], true]);
});

test('suggested tags stay distinct until explicitly accepted', async () => {
  const window = await dom();
  const calls = [];
  await createControllerApp({ document: window.window.document, api: api(calls), confirm: () => true, prompt: () => null }).start();
  window.window.document.querySelector('.image-card').click();
  await Promise.resolve();

  const suggestion = window.window.document.querySelector('.tag-suggestion');
  assert.equal(suggestion.textContent, '+ dungeon');
  suggestion.click();
  await Promise.resolve();
  assert.deepEqual(calls.at(-1), ['setTags', ACTIVE_ID, ['night', 'dungeon']]);
});

test('import rules expose editable thresholds as well as enable and delete controls', async () => {
  const window = await dom();
  const calls = [];
  const answers = ['160', '50000'];
  await createControllerApp({
    document: window.window.document,
    api: api(calls), confirm: () => true, prompt: () => answers.shift(),
  }).start();

  window.window.document.querySelector('.rule-edit').click();
  await Promise.resolve();
  assert.deepEqual(calls.at(-1), ['updateRule', '00000000-0000-4000-8000-000000000128', {
    parameters: { maxShortEdge: 160, maxArea: 50_000 },
  }]);
});

test('individual removal defaults to no learning and offers explicit size learning', async () => {
  const window = await dom();
  const calls = [];
  await createControllerApp({ document: window.window.document, api: api(calls), confirm: () => true, prompt: () => null }).start();
  window.window.document.querySelector('.image-card').click();
  await Promise.resolve();

  window.window.document.querySelector('#delete').click();
  assert.equal(window.window.document.querySelector('#remove-sheet').hidden, false);
  assert.equal(window.window.document.querySelector('#learn-short-edge').value, '193');
  assert.equal(window.window.document.querySelector('#learn-area').value, '40530');
  window.window.document.querySelector('#remove-only').click();
  await Promise.resolve();
  assert.deepEqual(calls.at(-1), ['removeItem', ACTIVE_ID, { mode: 'remove-only' }]);

  window.window.document.querySelector('#delete').click();
  window.window.document.querySelector('#learn-short-edge').value = '180';
  window.window.document.querySelector('#learn-area').value = '36000';
  window.window.document.querySelector('#remove-learn-size').click();
  await Promise.resolve();
  assert.deepEqual(calls.at(-1), ['removeItem', ACTIVE_ID, {
    mode: 'remove-and-learn', ruleType: 'size', scope: { type: 'global' },
    parameters: { maxShortEdge: 180, maxArea: 36_000 },
  }]);
});

test('held view keeps false-positive matches without presenting them', async () => {
  const window = await dom();
  const calls = [];
  await createControllerApp({ document: window.window.document, api: api(calls), confirm: () => true, prompt: () => null }).start();

  window.window.document.querySelector('#view-held').click();
  window.window.document.querySelector('.image-card').click();
  await Promise.resolve();
  assert.equal(calls.some(([name]) => name === 'present'), false);
  window.window.document.querySelector('#keep-held').click();
  await Promise.resolve();
  assert.deepEqual(calls.at(-1), ['keepHeld', HELD_ID]);
});

test('clear library requires the exact typed confirmation', async () => {
  const window = await dom();
  const calls = [];
  await createControllerApp({ document: window.window.document, api: api(calls), confirm: () => true, prompt: () => null }).start();

  window.window.document.querySelector('#library-settings').click();
  window.window.document.querySelector('#clear-library').click();
  assert.equal(window.window.document.querySelector('#clear-counts').textContent,
    'This removes 2 managed images (1 held), 1 folder, 0 stars, 1 confirmed tag, and 0 import batches.');
  const confirmation = window.window.document.querySelector('#clear-confirmation');
  const submit = window.window.document.querySelector('#confirm-clear');
  assert.equal(submit.disabled, true);
  confirmation.value = 'CLEAR';
  confirmation.dispatchEvent(new window.window.Event('input', { bubbles: true }));
  assert.equal(submit.disabled, false);
  submit.click();
  await Promise.resolve();
  assert.deepEqual(calls.at(-1), ['clearLibrary', 'CLEAR']);
});
