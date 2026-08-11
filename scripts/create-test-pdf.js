const { mkdir, writeFile } = require('node:fs/promises');
const path = require('node:path');

const { createCurationPdf, createEmbeddedImagePdf } = require('./lib/fixture-pdf');

async function main() {
  const fixtureDirectory = path.join(__dirname, '..', 'test', 'fixtures');
  const fixturePath = path.join(fixtureDirectory, 'GM-Gallery-Test.pdf');
  const curationPath = path.join(fixtureDirectory, 'GM-Gallery-Curation-Test.pdf');
  await mkdir(fixtureDirectory, { recursive: true });
  await writeFile(fixturePath, createEmbeddedImagePdf());
  await writeFile(curationPath, createCurationPdf());
  console.log(`Created ${fixturePath}`);
  console.log(`Created ${curationPath}`);
}

main().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
