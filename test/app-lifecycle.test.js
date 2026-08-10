const test = require('node:test');
const assert = require('node:assert/strict');
const { EventEmitter } = require('node:events');

const { wireControllerClose } = require('../src/app-lifecycle');

test('closing the controller closes audience output and quits exactly once', () => {
  const controller = new EventEmitter();
  const calls = [];
  wireControllerClose(controller, {
    closeAudience: () => calls.push('closeAudience'),
    quit: () => calls.push('quit'),
  });

  controller.emit('closed');
  controller.emit('closed');

  assert.deepEqual(calls, ['closeAudience', 'quit']);
});
