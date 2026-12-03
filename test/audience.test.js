const test = require('node:test');
const assert = require('node:assert/strict');
const { EventEmitter } = require('node:events');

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

function startAudience(displays = [primary]) {
  const calls = [];
  class FakeBrowserWindow extends EventEmitter {
    constructor({ x, y, width, height }) {
      super();
      this.bounds = { x, y, width, height };
      this.webContents = { isLoading: () => false, send() {} };
      this.visible = false;
    }
    loadFile() {}
    isDestroyed() { return false; }
    isVisible() { return this.visible; }
    show() { this.visible = true; }
    getBounds() { return this.bounds; }
    isFullScreen() { return false; }
    setBounds(bounds) {
      calls.push(['bounds', bounds]);
      this.bounds = bounds;
    }
    setFullScreen(value) { calls.push(['fullscreen', value]); }
  }
  const audience = new AudienceWindow({
    BrowserWindow: FakeBrowserWindow,
    screen: { getPrimaryDisplay: () => primary, getAllDisplays: () => displays },
  });
  const window = audience.create();
  window.emit('ready-to-show');
  return { audience, window, calls };
}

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
  assert.equal(options.fullscreen, undefined);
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

  assert.equal(options.fullscreen, undefined);
  assert.equal(options.frame, true);
  assert.equal(options.width, 960);
  assert.equal(options.height, 540);
  assert.equal(options.x, 276);
  assert.equal(options.y, 233);
});

test('metrics updates on the same TV do not cycle native fullscreen', () => {
  const displays = [primary, television];
  const { audience, window, calls } = startAudience(displays);
  window.emit('enter-full-screen');
  calls.length = 0;

  for (let count = 0; count < 25; count++) audience.reposition();
  displays[1] = { ...television, bounds: { ...television.bounds, width: 1280, height: 720 } };
  audience.reposition();
  audience.reopen();

  assert.deepEqual(calls, []);
});

test('HDMI event bursts settle on the final display configuration', (t) => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const displays = [primary];
  const { audience, calls } = startAudience(displays);
  calls.length = 0;
  displays.push(television);
  audience.scheduleReposition('display-added', television);
  t.mock.timers.tick(20);
  displays.pop();
  audience.scheduleReposition('display-removed', television);
  t.mock.timers.tick(200);
  assert.deepEqual(calls, []);

  displays.push(television);
  for (let count = 0; count < 25; count++) audience.scheduleReposition('display-metrics-changed', television, ['bounds']);
  assert.deepEqual(calls, []);
  t.mock.timers.tick(200);
  assert.deepEqual(calls, [['bounds', television.bounds], ['fullscreen', true]]);
});

test('display loss waits for fullscreen transitions and restores the rehearsal window', () => {
  const displays = [primary, television];
  const { audience, window, calls } = startAudience(displays);
  assert.deepEqual(calls, [['fullscreen', true]]);

  displays.pop();
  audience.reposition();
  assert.deepEqual(calls, [['fullscreen', true]]);
  window.emit('enter-full-screen');
  assert.deepEqual(calls, [['fullscreen', true], ['fullscreen', false]]);
  audience.reposition();
  assert.equal(calls.length, 2);
  window.emit('leave-full-screen');
  assert.deepEqual(calls[2], ['bounds', { x: 276, y: 233, width: 960, height: 540 }]);

  displays.push(television);
  audience.reposition();
  window.emit('enter-full-screen');
  assert.deepEqual(calls.slice(3), [['bounds', television.bounds], ['fullscreen', true]]);
});

test('switching TVs waits until fullscreen has exited and uses the latest target', () => {
  const displays = [primary, television];
  const { audience, window, calls } = startAudience(displays);
  window.emit('enter-full-screen');
  calls.length = 0;

  const secondTv = { ...television, id: 3, bounds: { ...television.bounds, x: -1920 } };
  displays[1] = secondTv;
  audience.reposition();
  displays[1] = { ...secondTv, bounds: { ...secondTv.bounds, x: -2560, width: 2560 } };
  audience.reposition();
  assert.deepEqual(calls, [['fullscreen', false]]);
  window.emit('leave-full-screen');
  assert.deepEqual(calls, [['fullscreen', false], ['bounds', displays[1].bounds], ['fullscreen', true]]);
  window.emit('enter-full-screen');
});

test('TV window can retry after a fullscreen request receives no callback', (t) => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const { audience, calls, window } = startAudience([primary, television]);
  assert.deepEqual(calls, [['fullscreen', true]]);
  audience.reopen();
  assert.equal(calls.length, 1);
  t.mock.timers.tick(3000);
  audience.reopen();
  assert.deepEqual(calls, [['fullscreen', true], ['fullscreen', true]]);
  window.emit('enter-full-screen');
});

test('AudienceWindow refreshes only the current item and preserves blank state', () => {
  const sent = [];
  class FakeBrowserWindow extends EventEmitter {
    constructor({ x, y, width, height }) {
      super();
      this.bounds = { x, y, width, height };
      this.webContents = {
        isLoading: () => false,
        send: (channel, payload) => sent.push([channel, payload]),
      };
    }
    loadFile() {}
    show() {}
    isDestroyed() { return false; }
    getBounds() { return this.bounds; }
  }
  const audience = new AudienceWindow({
    BrowserWindow: FakeBrowserWindow,
    screen: { getPrimaryDisplay: () => primary, getAllDisplays: () => [primary] },
    htmlPath: '/app/audience.html',
    preloadPath: '/app/preload.js',
  });
  audience.create().emit('ready-to-show');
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
