const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');
const { readFile } = require('node:fs/promises');

const {
  buildAssetUrl,
  controllerWindowOptions,
  resolveAssetRequest,
} = require('../src/app-config');
const { buildIcns } = require('../scripts/make-icon');

test('controller window keeps renderer code isolated', () => {
  const options = controllerWindowOptions('/app/controller-preload.js');
  assert.equal(options.width, 1280);
  assert.equal(options.height, 820);
  assert.equal(options.backgroundColor, '#11171a');
  assert.deepEqual(options.webPreferences, {
    preload: '/app/controller-preload.js',
    contextIsolation: true,
    nodeIntegration: false,
    sandbox: true,
  });
});

test('managed asset URLs round-trip without permitting traversal', () => {
  const catalog = {
    assetPath: (kind, filename) => path.join('/library', kind, filename),
  };
  assert.equal(buildAssetUrl('images', 'moon map.png'), 'gm-image://images/moon%20map.png');
  assert.equal(
    resolveAssetRequest('gm-image://thumbs/moon%20map.png', catalog),
    path.join('/library', 'thumbs', 'moon map.png'),
  );
  assert.throws(() => resolveAssetRequest('gm-image://images/..%2Fsecret', catalog), /asset/i);
  assert.throws(() => resolveAssetRequest('gm-image://other/map.png', catalog), /asset/i);
});

test('package configuration produces unsigned Apple Silicon DMG and ZIP artifacts', () => {
  const pkg = require('../package.json');
  assert.equal(pkg.main, 'src/main.js');
  assert.equal(pkg.build.appId, 'uk.co.gmgallery.prototype');
  assert.equal(pkg.build.productName, 'GM Gallery');
  assert.equal(pkg.build.mac.identity, null);
  assert.equal(pkg.build.mac.icon, 'assets/icon.icns');
  assert.deepEqual(pkg.files, ['src/**/*', '.build/**/*', 'assets/**/*', 'README.md']);
  assert.deepEqual(pkg.build.mac.target, [
    { target: 'dmg', arch: ['arm64'] },
    { target: 'zip', arch: ['arm64'] },
  ]);
});

test('generated app icon is a length-valid multi-resolution ICNS container', async () => {
  const icns = await buildIcns(await readFile('assets/icon.svg'));
  assert.equal(icns.subarray(0, 4).toString('ascii'), 'icns');
  assert.equal(icns.readUInt32BE(4), icns.length);
  const types = [];
  for (let offset = 8; offset < icns.length;) {
    types.push(icns.subarray(offset, offset + 4).toString('ascii'));
    offset += icns.readUInt32BE(offset + 4);
  }
  assert.deepEqual(types, ['ic11', 'ic12', 'ic07', 'ic08', 'ic09', 'ic10']);
});
