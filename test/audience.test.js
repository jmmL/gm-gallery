const test = require('node:test');
const assert = require('node:assert/strict');

const {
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
