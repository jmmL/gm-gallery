const { readFile, writeFile } = require('node:fs/promises');
const path = require('node:path');
const sharp = require('sharp');

const ICON_ENTRIES = Object.freeze([
  ['ic11', 64],
  ['ic12', 128],
  ['ic07', 128],
  ['ic08', 256],
  ['ic09', 512],
  ['ic10', 1024],
]);

async function buildIcns(svg) {
  const entries = [];
  for (const [type, size] of ICON_ENTRIES) {
    const png = await sharp(svg).resize(size, size).png().toBuffer();
    const header = Buffer.alloc(8);
    header.write(type, 0, 4, 'ascii');
    header.writeUInt32BE(png.length + 8, 4);
    entries.push(header, png);
  }
  const body = Buffer.concat(entries);
  const header = Buffer.alloc(8);
  header.write('icns', 0, 4, 'ascii');
  header.writeUInt32BE(body.length + 8, 4);
  return Buffer.concat([header, body]);
}

async function main() {
  const assets = path.join(__dirname, '../assets');
  await writeFile(path.join(assets, 'icon.icns'), await buildIcns(await readFile(path.join(assets, 'icon.svg'))));
}

if (require.main === module) {
  main().catch((error) => {
    console.error(error);
    process.exitCode = 1;
  });
}

module.exports = { ICON_ENTRIES, buildIcns };
