const test = require('node:test');
const assert = require('node:assert/strict');
const { readFile } = require('node:fs/promises');
const { JSDOM } = require('jsdom');

const { createControllerApp } = require('../src/renderer/controller');

const ACTIVE_ID = '123e4567-e89b-42d3-a456-426614174000';
const HELD_ID = '123e4567-e89b-42d3-a456-426614174001';
const SECOND_ACTIVE_ID = '123e4567-e89b-42d3-a456-426614174002';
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
        reviewState: 'needs-metadata', state: 'active', contentCoverage: 0.014, backgroundMode: 'original',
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

function payloadWithSecondActive() {
  const value = payload();
  value.items.splice(1, 0, {
    id: SECOND_ACTIVE_ID, title: 'Sun Map', source: 'Book.pdf', page: 4, imageNumber: 2,
    width: 240, height: 180, rotation: 0, imageUrl: 'gm-image://images/sun.png',
    thumbUrl: 'gm-image://thumbs/sun.png', folderId: FOLDER_ID, folderPath: 'Campaign',
    starred: false, tags: ['day'], tagSuggestions: [], titleCandidates: [],
    reviewState: 'reviewed', state: 'active',
  });
  value.counts = { images: 3, active: 2, held: 1, folders: 1 };
  return value;
}

function api(calls, catalogPayload = payload()) {
  const listeners = {};
  return {
    listeners,
    getCatalog: async () => catalogPayload,
    onCatalog: (callback) => { listeners.catalog = callback; return () => {}; },
    onImportProgress: () => () => {}, onNotice: () => () => {},
    present: async (id) => calls.push(['present', id]), rotate: async () => {}, blank: async () => {},
    reopenAudience: async () => {}, importPdf: async () => {}, addImages: async () => {}, rename: async () => {},
    createFolder: async () => {}, renameFolder: async () => {}, moveFolder: async () => {}, deleteFolder: async () => {},
    moveItems: async (...args) => calls.push(['moveItems', ...args]),
    setStarred: async (...args) => calls.push(['setStarred', ...args]),
    setTags: async (...args) => calls.push(['setTags', ...args]),
    setImageBackground: async (...args) => calls.push(['setImageBackground', ...args]),
    markReviewed: async (...args) => calls.push(['markReviewed', ...args]),
    removeItem: async (...args) => calls.push(['removeItem', ...args]),
    removeItems: async (...args) => calls.push(['removeItems', ...args]),
    combineItems: async (...args) => { calls.push(['combineItems', ...args]); return { ...catalogPayload, combinedId: null, combinationStatus: 'added' }; },
    keepHeld: async (...args) => calls.push(['keepHeld', ...args]),
    discardHeld: async (...args) => calls.push(['discardHeld', ...args]),
    clearLibrary: async (...args) => calls.push(['clearLibrary', ...args]),
    updateRule: async (...args) => calls.push(['updateRule', ...args]),
    deleteRule: async (...args) => calls.push(['deleteRule', ...args]),
    resetImportLearning: async () => calls.push(['resetImportLearning']),
  };
}

test('multi-selection shows its order and can select all or clear', async () => {
  const window = await dom();
  const calls = [];
  const document = window.window.document;
  await createControllerApp({ document, api: api(calls, payloadWithSecondActive()), confirm: () => true, prompt: () => null }).start();

  const checkboxes = [...document.querySelectorAll('.card-select')];
  checkboxes[1].checked = true;
  checkboxes[1].dispatchEvent(new window.window.Event('change', { bubbles: true }));
  checkboxes[0].checked = true;
  checkboxes[0].dispatchEvent(new window.window.Event('change', { bubbles: true }));

  assert.deepEqual([...document.querySelectorAll('.selection-order')].map((node) => node.textContent), ['2', '1']);
  document.querySelector('#batch-clear').click();
  assert.equal(document.querySelector('#batch-actions').hidden, true);

  document.querySelector('#batch-select-all').click();
  assert.equal(document.querySelector('#batch-count').textContent, '2 selected');
});

test('batch removal confirms once and sends the ordered selection in one command', async () => {
  const window = await dom();
  const calls = [];
  const confirmations = [];
  const document = window.window.document;
  await createControllerApp({
    document,
    api: api(calls, payloadWithSecondActive()),
    confirm: (message) => { confirmations.push(message); return true; },
    prompt: () => null,
  }).start();

  const checkboxes = [...document.querySelectorAll('.card-select')];
  for (const checkbox of checkboxes) {
    checkbox.checked = true;
    checkbox.dispatchEvent(new window.window.Event('change', { bubbles: true }));
  }
  document.querySelector('#batch-remove').click();
  await new Promise(setImmediate);

  assert.deepEqual(confirmations, ['Remove 2 selected images?']);
  assert.deepEqual(calls.at(-1), ['removeItems', [ACTIVE_ID, SECOND_ACTIVE_ID]]);
});

test('combine enables for two active images and sends them in selection order', async () => {
  const window = await dom();
  const calls = [];
  const document = window.window.document;
  await createControllerApp({ document, api: api(calls, payloadWithSecondActive()), confirm: () => true, prompt: () => null }).start();
  const checkboxes = [...document.querySelectorAll('.card-select')];

  assert.equal(document.querySelector('#batch-combine').disabled, true);
  checkboxes[1].checked = true;
  checkboxes[1].dispatchEvent(new window.window.Event('change', { bubbles: true }));
  assert.equal(document.querySelector('#batch-combine').disabled, true);
  checkboxes[0].checked = true;
  checkboxes[0].dispatchEvent(new window.window.Event('change', { bubbles: true }));
  assert.equal(document.querySelector('#batch-combine').disabled, false);
  document.querySelector('#batch-combine').click();
  await new Promise(setImmediate);

  assert.deepEqual(calls.at(-1), ['combineItems', [SECOND_ACTIVE_ID, ACTIVE_ID]]);
});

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

test('inspector changes image background and renders transparent assets over a checkerboard', async () => {
  const window = await dom();
  const calls = [];
  const catalogPayload = payload();
  const client = api(calls, catalogPayload);
  const document = window.window.document;
  await createControllerApp({ document, api: client, confirm: () => true, prompt: () => null }).start();
  document.querySelector('.image-card').click();
  await Promise.resolve();

  const background = document.querySelector('#background-mode');
  assert.equal(background.value, 'original');
  background.value = 'transparent';
  background.dispatchEvent(new window.window.Event('change', { bubbles: true }));
  await new Promise(setImmediate);
  assert.deepEqual(calls.at(-1), ['setImageBackground', ACTIVE_ID, 'transparent']);

  const updated = payload();
  updated.items[0].backgroundMode = 'transparent';
  updated.items[0].imageUrl = 'gm-image://images/map.png?background=transparent';
  updated.items[0].thumbUrl = 'gm-image://thumbs/map.png?background=transparent';
  client.listeners.catalog(updated);

  assert.equal(document.querySelector('#selected-preview').classList.contains('transparent-background'), true);
  assert.equal(document.querySelector('.card-image').classList.contains('transparent-background'), true);
  assert.match(document.querySelector('#selected-image').src, /background=transparent/);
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

  window.window.document.querySelector('#delete').click();
  assert.equal(window.window.document.querySelector('#learn-coverage').value, '1.4');
  window.window.document.querySelector('#learn-coverage').value = '2';
  window.window.document.querySelector('#remove-learn-empty').click();
  await Promise.resolve();
  assert.deepEqual(calls.at(-1), ['removeItem', ACTIVE_ID, {
    mode: 'remove-and-learn', ruleType: 'empty', scope: { type: 'global' },
    parameters: { maxContentCoverage: 0.02 },
  }]);
});

test('empty-image import rules expose an editable meaningful-content percentage', async () => {
  const window = await dom();
  const calls = [];
  const catalogPayload = payload();
  catalogPayload.rules.push({
    id: '00000000-0000-4000-8000-000000000129', name: 'Empty images up to 2% content', type: 'empty',
    system: false, enabled: true, matchCount: 2, scope: { type: 'global' }, kinds: ['pdf'],
    parameters: { maxContentCoverage: 0.02 }, exceptions: [], createdAt: '2026-08-11',
  });
  await createControllerApp({
    document: window.window.document,
    api: api(calls, catalogPayload), confirm: () => true, prompt: () => '2.5',
  }).start();

  window.window.document.querySelectorAll('.rule-edit')[1].click();
  await Promise.resolve();

  assert.deepEqual(calls.at(-1), ['updateRule', '00000000-0000-4000-8000-000000000129', {
    parameters: { maxContentCoverage: 0.025 },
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
