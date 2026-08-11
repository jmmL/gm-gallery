const test = require('node:test');
const assert = require('node:assert/strict');

const {
  fallbackTitle,
  suggestTitle,
} = require('../src/domain/naming');
const { MatrixStack } = require('../src/domain/matrix');
const {
  INITIAL_PRESENTATION,
  reducePresentation,
} = require('../src/domain/presentation');
const { filterItems, normalizeSearch } = require('../src/domain/search');

test('suggestTitle chooses a nearby useful caption', () => {
  const title = suggestTitle({
    textItems: [
      { str: '42', x: 90, y: 15 },
      { str: 'The Pale Widow', x: 75, y: 78 },
      { str: 'A distant chapter heading', x: 600, y: 700 },
    ],
    imageBounds: { x: 40, y: 20, width: 120, height: 50 },
    documentName: 'Bestiary',
    pageNumber: 4,
    imageNumber: 2,
  });

  assert.equal(title, 'The Pale Widow');
});

test('suggestTitle rejects noise and falls back deterministically', () => {
  const title = suggestTitle({
    textItems: [
      { str: '7', x: 10, y: 10 },
      { str: ' x ', x: 20, y: 20 },
      { str: 'a'.repeat(101), x: 30, y: 30 },
    ],
    imageBounds: { x: 0, y: 0, width: 100, height: 100 },
    documentName: 'Under Hill',
    pageNumber: 9,
    imageNumber: 3,
  });

  assert.equal(title, 'Under Hill — page 9 — image 3');
  assert.equal(fallbackTitle('Book.pdf', 2, 1), 'Book — page 2 — image 1');
});

test('MatrixStack applies PDF transforms and restores saved state', () => {
  const stack = new MatrixStack();
  stack.transform([100, 0, 0, 80, 10, 20]);
  assert.deepEqual(stack.imageBounds(), { x: 10, y: 20, width: 100, height: 80 });

  stack.save();
  stack.transform([1, 0, 0, 1, 25, 35]);
  assert.deepEqual(stack.imageBounds(), { x: 2510, y: 2820, width: 100, height: 80 });
  stack.restore();
  assert.deepEqual(stack.imageBounds(), { x: 10, y: 20, width: 100, height: 80 });
});

test('MatrixStack finds the axis-aligned bounds of a rotated image', () => {
  const stack = new MatrixStack();
  stack.transform([0, 100, -50, 0, 60, 10]);
  assert.deepEqual(stack.imageBounds(), { x: 10, y: 10, width: 50, height: 100 });
});

test('presentation rotation wraps and blanking preserves selection', () => {
  const shown = reducePresentation(INITIAL_PRESENTATION, {
    type: 'present',
    item: { id: 'art-1', url: 'gm-image://image/art.png', rotation: 270 },
  });
  assert.deepEqual(shown, {
    itemId: 'art-1',
    url: 'gm-image://image/art.png',
    rotation: 270,
    blank: false,
  });

  assert.deepEqual(reducePresentation(shown, { type: 'rotate' }), {
    itemId: 'art-1',
    url: 'gm-image://image/art.png',
    rotation: 0,
    blank: false,
  });
  assert.deepEqual(reducePresentation(shown, { type: 'blank' }), {
    ...shown,
    blank: true,
  });
});

test('presentation refresh updates the current item without revealing a blank screen', () => {
  const shown = reducePresentation(INITIAL_PRESENTATION, {
    type: 'present',
    item: { id: 'art-1', url: 'gm-image://images/art.png', rotation: 0 },
  });
  const blanked = reducePresentation(shown, { type: 'blank' });
  const refreshed = reducePresentation(blanked, {
    type: 'refresh',
    item: {
      id: 'art-1',
      url: 'gm-image://images/art.png?background=transparent',
      rotation: 90,
    },
  });

  assert.deepEqual(refreshed, {
    itemId: 'art-1',
    url: 'gm-image://images/art.png?background=transparent',
    rotation: 90,
    blank: true,
  });
  assert.equal(reducePresentation(refreshed, {
    type: 'refresh',
    item: { id: 'art-2', url: 'gm-image://images/other.png', rotation: 0 },
  }), refreshed);
});

test('search is accent-insensitive and covers title, source, and page', () => {
  const items = [
    { id: '1', title: 'Café Sorcerer', source: 'Monsters.pdf', page: 12 },
    { id: '2', title: 'Moon Map', source: 'Adventure.pdf', page: 4 },
  ];

  assert.equal(normalizeSearch('  CAFÉ  '), 'cafe');
  assert.deepEqual(filterItems(items, 'cafe').map((item) => item.id), ['1']);
  assert.deepEqual(filterItems(items, 'adventure').map((item) => item.id), ['2']);
  assert.deepEqual(filterItems(items, 'page 12').map((item) => item.id), ['1']);
  assert.deepEqual(filterItems(items, '').map((item) => item.id), ['1', '2']);
});
