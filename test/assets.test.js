const test = require('node:test');
const assert = require('node:assert/strict');
const sharp = require('sharp');

const { removeEdgeConnectedWhite } = require('../src/services/images');
const { readManagedAsset } = require('../src/services/assets');

async function rgbaPng(width, height, pixels) {
  return sharp(Buffer.from(pixels), { raw: { width, height, channels: 4 } }).png().toBuffer();
}

async function rgbaPixels(image) {
  return sharp(image).ensureAlpha().raw().toBuffer({ resolveWithObject: true });
}

test('transparent background removes edge-connected near-white but preserves enclosed white detail', async () => {
  const width = 5;
  const height = 5;
  const pixels = Buffer.alloc(width * height * 4);
  for (let index = 0; index < width * height; index += 1) {
    pixels.set([245, 244, 243, 255], index * 4);
  }
  for (let y = 1; y <= 3; y += 1) {
    for (let x = 1; x <= 3; x += 1) pixels.set([15, 20, 25, 255], (y * width + x) * 4);
  }
  pixels.set([255, 255, 255, 255], (2 * width + 2) * 4);

  const output = await removeEdgeConnectedWhite(await rgbaPng(width, height, pixels));
  const { data, info } = await rgbaPixels(output);

  assert.equal(info.width, width);
  assert.equal(info.height, height);
  assert.equal(data[3], 0);
  assert.equal(data[(2 * width + 2) * 4 + 3], 255);
  assert.deepEqual([...data.subarray((1 * width + 1) * 4, (1 * width + 1) * 4 + 4)], [15, 20, 25, 255]);
});

test('existing transparent pixels remain background and connect adjacent white pixels to the edge', async () => {
  const pixels = Buffer.from([
    0, 0, 0, 255, 255, 255, 255, 0, 0, 0, 0, 255,
    0, 0, 0, 255, 250, 250, 250, 255, 0, 0, 0, 255,
    0, 0, 0, 255, 0, 0, 0, 255, 0, 0, 0, 255,
  ]);

  const output = await removeEdgeConnectedWhite(await rgbaPng(3, 3, pixels));
  const { data } = await rgbaPixels(output);

  assert.equal(data[(0 * 3 + 1) * 4 + 3], 0);
  assert.equal(data[(1 * 3 + 1) * 4 + 3], 0);
});

test('white-matte fringe becomes decontaminated transparency without erasing enclosed white detail', async () => {
  const width = 13;
  const height = 13;
  const pixels = Buffer.alloc(width * height * 4);
  for (let index = 0; index < width * height; index += 1) {
    pixels.set([250, 250, 250, 255], index * 4);
  }
  for (let y = 1; y < height - 1; y += 1) {
    for (let x = 1; x < width - 1; x += 1) {
      const rim = x === 1 || y === 1 || x === width - 2 || y === height - 2;
      pixels.set(rim ? [200, 200, 200, 255] : [15, 20, 25, 255], (y * width + x) * 4);
    }
  }
  pixels.set([255, 255, 255, 255], (6 * width + 6) * 4);

  const output = await removeEdgeConnectedWhite(await rgbaPng(width, height, pixels));
  const { data } = await rgbaPixels(output);
  const rimOffset = (1 * width + 6) * 4;
  const darkOffset = (2 * width + 6) * 4;
  const centreOffset = (6 * width + 6) * 4;

  assert.deepEqual([...data.subarray(rimOffset, rimOffset + 3)], [0, 0, 0]);
  assert.ok(data[rimOffset + 3] >= 40 && data[rimOffset + 3] <= 70);
  assert.ok(data[darkOffset + 3] >= 230);
  assert.equal(data[centreOffset + 3], 255);
});

test('managed asset delivery transforms only transparent background requests', async () => {
  const input = await rgbaPng(2, 1, [
    255, 255, 255, 255,
    10, 20, 30, 255,
  ]);
  const catalog = { assetPath: (kind, filename) => `/library/${kind}/${filename}` };
  const reads = [];
  const readAsset = async (filePath) => { reads.push(filePath); return input; };

  const original = await readManagedAsset('gm-image://images/peryton.png', catalog, { readAsset });
  const transparent = await readManagedAsset(
    'gm-image://images/peryton.png?background=transparent',
    catalog,
    { readAsset },
  );
  const { data } = await rgbaPixels(transparent);

  assert.deepEqual(original, input);
  assert.equal(data[3], 0);
  assert.equal(data[7], 255);
  assert.deepEqual(reads, ['/library/images/peryton.png', '/library/images/peryton.png']);
});
