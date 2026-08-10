const test = require('node:test');
const assert = require('node:assert/strict');
const { readFile } = require('node:fs/promises');
const { JSDOM } = require('jsdom');

const { createAudienceApp } = require('../src/renderer/audience');
const { createControllerApp } = require('../src/renderer/controller');

async function controllerDom() {
  const html = await readFile('src/renderer/controller.html', 'utf8');
  return new JSDOM(html, { url: 'file:///controller.html' });
}

async function styledControllerDom() {
  const [html, css] = await Promise.all([
    readFile('src/renderer/controller.html', 'utf8'),
    readFile('src/renderer/controller.css', 'utf8'),
  ]);
  const dom = new JSDOM(html, { url: 'file:///controller.html' });
  const style = dom.window.document.createElement('style');
  style.textContent = css;
  dom.window.document.head.append(style);
  return dom;
}

async function audienceDom() {
  const html = await readFile('src/renderer/audience.html', 'utf8');
  return new JSDOM(html, { url: 'file:///audience.html' });
}

function authorDisplayFor(element) {
  let display = null;
  for (const sheet of element.ownerDocument.styleSheets) {
    for (const rule of sheet.cssRules) {
      if (rule.selectorText && element.matches(rule.selectorText) && rule.style.display) {
        display = rule.style.display;
      }
    }
  }
  return display;
}

const ITEMS = [
  {
    id: '123e4567-e89b-42d3-a456-426614174000',
    title: 'Café Sorcerer',
    source: 'Bestiary.pdf',
    page: 12,
    imageNumber: 2,
    width: 1200,
    height: 900,
    rotation: 0,
    imageUrl: 'gm-image://images/sorcerer.png',
    thumbUrl: 'gm-image://thumbs/sorcerer.png',
  },
  {
    id: '123e4567-e89b-42d3-a456-426614174001',
    title: 'Moon Map',
    source: 'Adventure.pdf',
    page: 4,
    imageNumber: 1,
    width: 1600,
    height: 1000,
    rotation: 90,
    imageUrl: 'gm-image://images/map.png',
    thumbUrl: 'gm-image://thumbs/map.png',
  },
];

function fakeControllerApi(calls) {
  const listeners = {};
  return {
    listeners,
    getCatalog: async () => ({ warning: null, items: ITEMS }),
    importPdf: async () => calls.push(['importPdf']),
    addImages: async () => calls.push(['addImages']),
    present: async (id) => calls.push(['present', id]),
    rotate: async (id) => calls.push(['rotate', id]),
    blank: async () => calls.push(['blank']),
    rename: async (id, title) => calls.push(['rename', id, title]),
    deleteItem: async (id) => calls.push(['deleteItem', id]),
    reopenAudience: async () => calls.push(['reopenAudience']),
    onCatalog: (callback) => { listeners.catalog = callback; return () => {}; },
    onImportProgress: (callback) => { listeners.progress = callback; return () => {}; },
    onNotice: (callback) => { listeners.notice = callback; return () => {}; },
  };
}

test('controller searches, presents, rotates, blanks, and renames selected artwork', async () => {
  const dom = await controllerDom();
  const calls = [];
  const api = fakeControllerApi(calls);
  const app = createControllerApp({ document: dom.window.document, api, confirm: () => true });
  await app.start();

  assert.equal(dom.window.document.querySelectorAll('.image-card').length, 2);
  const search = dom.window.document.querySelector('#search');
  search.value = 'cafe';
  search.dispatchEvent(new dom.window.Event('input', { bubbles: true }));
  assert.equal(dom.window.document.querySelectorAll('.image-card').length, 1);

  dom.window.document.querySelector('.image-card').click();
  await Promise.resolve();
  dom.window.document.querySelector('#selected-preview').click();
  await Promise.resolve();
  dom.window.document.dispatchEvent(new dom.window.KeyboardEvent('keydown', { key: 'b', bubbles: true }));
  await Promise.resolve();

  const rename = dom.window.document.querySelector('#rename');
  rename.value = '  Sorcerer of the Café  ';
  dom.window.document.querySelector('#rename-form').dispatchEvent(new dom.window.Event('submit', { bubbles: true, cancelable: true }));
  await Promise.resolve();

  assert.deepEqual(calls, [
    ['present', ITEMS[0].id],
    ['rotate', ITEMS[0].id],
    ['blank'],
    ['rename', ITEMS[0].id, 'Sorcerer of the Café'],
  ]);
  assert.equal(dom.window.document.querySelector('#selected-title').textContent, 'Café Sorcerer');
});

test('selected artwork replaces the empty inspector in the real stylesheet', async () => {
  const dom = await styledControllerDom();
  const calls = [];
  const app = createControllerApp({
    document: dom.window.document,
    api: fakeControllerApi(calls),
    confirm: () => true,
  });
  await app.start();

  const empty = dom.window.document.querySelector('#inspector-empty');
  const content = dom.window.document.querySelector('#inspector-content');
  assert.equal(authorDisplayFor(empty), 'grid');

  dom.window.document.querySelector('.image-card').click();
  await Promise.resolve();

  assert.equal(empty.hidden, true);
  assert.equal(content.hidden, false);
  assert.equal(authorDisplayFor(empty), 'none');
  assert.notEqual(authorDisplayFor(content), 'none');
});

test('controller reports import counts and uses R only when an item is selected', async () => {
  const dom = await controllerDom();
  const calls = [];
  const api = fakeControllerApi(calls);
  const app = createControllerApp({ document: dom.window.document, api, confirm: () => true });
  await app.start();

  api.listeners.progress({ page: 4, pages: 10, summary: { extracted: 8, duplicates: 2, decorative: 3, unsupported: 1 } });
  assert.match(dom.window.document.querySelector('#status').textContent, /Page 4 of 10/);
  assert.match(dom.window.document.querySelector('#status').textContent, /8 added/);

  dom.window.document.dispatchEvent(new dom.window.KeyboardEvent('keydown', { key: 'r', bubbles: true }));
  assert.equal(calls.length, 0);
  dom.window.document.querySelectorAll('.image-card')[1].click();
  await Promise.resolve();
  dom.window.document.dispatchEvent(new dom.window.KeyboardEvent('keydown', { key: 'R', bubbles: true }));
  await Promise.resolve();
  assert.deepEqual(calls.at(-1), ['rotate', ITEMS[1].id]);
});

test('audience renders only the presented image, rotation, and blank state', async () => {
  const dom = await audienceDom();
  let stateListener;
  createAudienceApp({
    document: dom.window.document,
    api: { onState: (callback) => { stateListener = callback; return () => {}; } },
  }).start();
  const image = dom.window.document.querySelector('#audience-image');

  stateListener({ blank: false, url: 'gm-image://images/map.png', rotation: 90 });
  assert.equal(image.hidden, false);
  assert.match(image.src, /gm-image:\/\/images\/map\.png/);
  assert.equal(image.style.transform, 'rotate(90deg)');
  assert.equal(image.classList.contains('quarter-turn'), true);

  stateListener({ blank: true, url: 'gm-image://images/map.png', rotation: 90 });
  assert.equal(image.hidden, true);
  assert.equal(dom.window.document.querySelectorAll('button, input, [role="toolbar"]').length, 0);
});
