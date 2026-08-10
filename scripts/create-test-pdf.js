const { mkdir, writeFile } = require('node:fs/promises');
const path = require('node:path');

const { createEmbeddedImagePdf } = require('./lib/fixture-pdf');

async function main() {
  const fixtureDirectory = path.join(__dirname, '..', 'test', 'fixtures');
  const fixturePath = path.join(fixtureDirectory, 'GM-Gallery-Test.pdf');
  await mkdir(fixtureDirectory, { recursive: true });
  await writeFile(fixturePath, createEmbeddedImagePdf());
  console.log(`Created ${fixturePath}`);
}

main().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
