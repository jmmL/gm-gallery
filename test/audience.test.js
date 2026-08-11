const test = require('node:test');
const assert = require('node:assert/strict');

const {
  AudienceWindow,
  audienceWindowOptions,
  chooseAudienceDisplay,
} = require('../src/windows/audience');

const primary = {
  id: 1,
  bounds: { x: 0, y: 0, width: 1512, height: 982 },
  workArea: { x: 0, y: 25, width: 1512, height: 957 },
};
const television = {
  id: 2,
  bounds: { x: 1512, y: 0, width: 1920, height: 1080 },
  workArea: { x: 1512, y: 0, width: 1920, height: 1080 },
};

test('chooseAudienceDisplay returns the first non-primary display', () => {
  assert.equal(chooseAudienceDisplay([primary, television], primary.id), television);
  assert.equal(chooseAudienceDisplay([primary], primary.id), null);
});

test('audienceWindowOptions fills an external display and isolates renderer code', () => {
  const options = audienceWindowOptions(television, primary, '/app/preload.js');

  assert.deepEqual(
    { x: options.x, y: options.y, width: options.width, height: options.height },
    television.bounds,
  );
  assert.equal(options.fullscreen, true);
  assert.equal(options.frame, false);
  assert.deepEqual(options.webPreferences, {
    preload: '/app/preload.js',
    contextIsolation: true,
    nodeIntegration: false,
    sandbox: true,
  });
});

test('audienceWindowOptions creates a movable rehearsal window without a TV', () => {
  const options = audienceWindowOptions(null, primary, '/app/preload.js');

  assert.equal(options.fullscreen, false);
  assert.equal(options.frame, true);
  assert.equal(options.width, 960);
  assert.equal(options.height, 540);
  assert.equal(options.x, 276);
  assert.equal(options.y, 233);
});

test('AudienceWindow refreshes only the current item and preserves blank state', () => {
  const sent = [];
  let ready;
  class FakeBrowserWindow {
    constructor() {
      this.webContents = {
        isLoading: () => false,
        send: (channel, payload) => sent.push([channel, payload]),
      };
    }
    loadFile() {}
    once(event, callback) { if (event === 'ready-to-show') ready = callback; }
    on() {}
    show() {}
    isDestroyed() { return false; }
  }
  const audience = new AudienceWindow({
    BrowserWindow: FakeBrowserWindow,
    screen: { getPrimaryDisplay: () => primary, getAllDisplays: () => [primary] },
    htmlPath: '/app/audience.html',
    preloadPath: '/app/preload.js',
  });
  audience.create();
  ready();
  audience.present({ id: 'art-1', imageUrl: 'gm-image://images/art.png', rotation: 0 });
  audience.blank();
  const beforeRefresh = sent.length;
  audience.refresh({
    id: 'art-1', imageUrl: 'gm-image://images/art.png?background=transparent', rotation: 90,
  });

  assert.equal(sent.length, beforeRefresh + 1);
  assert.deepEqual(sent.at(-1), ['audience:state', {
    itemId: 'art-1',
    url: 'gm-image://images/art.png?background=transparent',
    rotation: 90,
    blank: true,
  }]);
  audience.refresh({ id: 'art-2', imageUrl: 'gm-image://images/other.png', rotation: 0 });
  assert.equal(sent.length, beforeRefresh + 1);
});
