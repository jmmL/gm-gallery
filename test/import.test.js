const test = require('node:test');
const assert = require('node:assert/strict');
const { mkdtemp, readdir, rm, writeFile } = require('node:fs/promises');
const os = require('node:os');
const path = require('node:path');
const zlib = require('node:zlib');

const { Catalog } = require('../src/services/catalog');
const { ImageService, isDecorative } = require('../src/services/images');
const { ImportQueue } = require('../src/services/import-queue');
const { PdfImporter, resolvePageObject } = require('../src/services/pdf-import');

const OPS = Object.freeze({
  save: 1,
  restore: 2,
  transform: 3,
  paintImageXObject: 4,
  paintInlineImageXObject: 5,
  paintImageMaskXObject: 6,
  paintSolidColorImageMask: 7,
});

async function tempCatalog() {
  const directory = await mkdtemp(path.join(os.tmpdir(), 'gm-gallery-import-'));
  return {
    directory,
    catalog: await Catalog.open(directory),
    cleanup: () => rm(directory, { recursive: true, force: true }),
  };
}

function embeddedImagePdf() {
  const pixels = Buffer.alloc(200 * 200 * 3);
  for (let index = 0; index < pixels.length; index += 3) {
    pixels[index] = 180;
    pixels[index + 1] = 35;
    pixels[index + 2] = 45;
  }
  const compressed = zlib.deflateSync(pixels);
  const content = Buffer.from('q\n200 0 0 200 50 100 cm\n/Im0 Do\nQ\nBT\n/F1 14 Tf\n50 90 Td\n(The Red Square) Tj\nET\n');
  const objects = [
    Buffer.from('<< /Type /Catalog /Pages 2 0 R >>'),
    Buffer.from('<< /Type /Pages /Kids [3 0 R] /Count 1 >>'),
    Buffer.from('<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Resources << /XObject << /Im0 5 0 R >> /Font << /F1 6 0 R >> >> /Contents 4 0 R >>'),
    Buffer.concat([Buffer.from(`<< /Length ${content.length} >>\nstream\n`), content, Buffer.from('endstream')]),
    Buffer.concat([
      Buffer.from(`<< /Type /XObject /Subtype /Image /Width 200 /Height 200 /ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter /FlateDecode /Length ${compressed.length} >>\nstream\n`),
      compressed,
      Buffer.from('\nendstream'),
    ]),
    Buffer.from('<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>'),
  ];
  const chunks = [Buffer.from('%PDF-1.7\n%GMGallery\n')];
  const offsets = [0];
  let size = chunks[0].length;
  objects.forEach((object, index) => {
    offsets.push(size);
    const wrapped = Buffer.concat([Buffer.from(`${index + 1} 0 obj\n`), object, Buffer.from('\nendobj\n')]);
    chunks.push(wrapped);
    size += wrapped.length;
  });
  const xrefOffset = size;
  const xref = [
    'xref',
    `0 ${objects.length + 1}`,
    '0000000000 65535 f ',
    ...offsets.slice(1).map((offset) => `${String(offset).padStart(10, '0')} 00000 n `),
    'trailer',
    `<< /Size ${objects.length + 1} /Root 1 0 R >>`,
    'startxref',
    String(xrefOffset),
    '%%EOF',
    '',
  ].join('\n');
  chunks.push(Buffer.from(xref));
  return Buffer.concat(chunks);
}

test('decorative filtering enforces both dimension and area boundaries', () => {
  assert.equal(isDecorative(127, 1000), true);
  assert.equal(isDecorative(200, 199), true);
  assert.equal(isDecorative(200, 200), false);
  assert.equal(isDecorative(128, 313), false);
});

test('ImportQueue never overlaps jobs and continues after a failed job', async () => {
  const queue = new ImportQueue();
  const events = [];
  const job = (name, shouldFail = false) => async () => {
    events.push(`${name}:start`);
    await new Promise((resolve) => setTimeout(resolve, 5));
    events.push(`${name}:end`);
    if (shouldFail) throw new Error(`${name} failed`);
    return name;
  };

  const results = await Promise.allSettled([
    queue.add(job('a', true)),
    queue.add(job('b')),
  ]);

  assert.deepEqual(events, ['a:start', 'a:end', 'b:start', 'b:end']);
  assert.equal(results[0].status, 'rejected');
  assert.deepEqual(results[1], { status: 'fulfilled', value: 'b' });
});

test('ImportQueue reports busy state until every queued job settles', async () => {
  const queue = new ImportQueue();
  let release;
  const gate = new Promise((resolve) => { release = resolve; });

  const job = queue.add(() => gate);
  await Promise.resolve();
  assert.equal(queue.isBusy(), true);
  release();
  await job;
  assert.equal(queue.isBusy(), false);
});

test('ImageService stores normalized artwork and detects duplicate decoded content', async (t) => {
  const { directory, catalog, cleanup } = await tempCatalog();
  t.after(cleanup);
  const service = new ImageService(catalog);
  const width = 200;
  const height = 200;
  const rgba = Buffer.alloc(width * height * 4, 0);
  for (let index = 0; index < rgba.length; index += 4) {
    rgba[index] = 80;
    rgba[index + 1] = 160;
    rgba[index + 2] = 220;
    rgba[index + 3] = 255;
  }
  const meta = {
    source: 'Bestiary.pdf',
    page: 3,
    imageNumber: 1,
    title: 'Blue Ooze',
  };

  const first = await service.importPdfImage({ width, height, data: rgba }, meta);
  const second = await service.importPdfImage({ width, height, data: rgba }, { ...meta, imageNumber: 2 });

  assert.equal(first.status, 'added');
  assert.equal(second.status, 'duplicate');
  assert.equal(catalog.list().length, 1);
  assert.deepEqual(await readdir(path.join(directory, 'images')), [`${first.item.id}.png`]);
  assert.deepEqual(await readdir(path.join(directory, 'thumbs')), [`${first.item.id}.png`]);
});

test('ImageService imports a loose image using its filename as the title', async (t) => {
  const { directory, catalog, cleanup } = await tempCatalog();
  t.after(cleanup);
  const sharp = require('sharp');
  const source = path.join(directory, 'Moonlit Keep.jpg');
  await sharp({
    create: { width: 320, height: 240, channels: 3, background: '#34506e' },
  }).jpeg().toFile(source);
  const service = new ImageService(catalog);

  const summary = await service.importLoose([source], () => {});

  assert.deepEqual(summary, { added: 1, needsReview: 0, held: 0, duplicates: 0, unsupported: 0 });
  assert.equal(catalog.list()[0].title, 'Moonlit Keep');
  assert.equal(catalog.list()[0].source, 'Moonlit Keep.jpg');
});

test('PdfImporter tracks transforms, names nearby artwork, and counts skipped operators', async () => {
  const seen = [];
  const imageService = {
    async importPdfImage(image, meta) {
      seen.push({ image, meta });
      if (image.width < 128) return { status: 'held' };
      if (seen.length === 3) return { status: 'duplicate' };
      return { status: 'added', item: { id: `item-${seen.length}` } };
    },
  };
  const page = {
    objs: {
      get(id, callback) {
        const images = {
          hero: { width: 400, height: 300, data: Buffer.alloc(400 * 300 * 4) },
          icon: { width: 64, height: 64, data: Buffer.alloc(64 * 64 * 4) },
        };
        if (callback) callback(images[id]);
        return images[id];
      },
    },
    async getOperatorList() {
      return {
        fnArray: [OPS.save, OPS.transform, OPS.paintImageXObject, OPS.restore, OPS.paintImageXObject, OPS.paintImageMaskXObject, OPS.paintInlineImageXObject],
        argsArray: [[], [200, 0, 0, 150, 20, 30], ['hero'], [], ['icon'], [{ width: 500, height: 500 }], [{ width: 400, height: 300, data: Buffer.alloc(400 * 300 * 4) }]],
      };
    },
    async getTextContent() {
      return {
        items: [
          { str: 'The Clockwork Knight', transform: [1, 0, 0, 1, 80, 25] },
          { str: '91', transform: [1, 0, 0, 1, 10, 10] },
        ],
      };
    },
  };
  const progress = [];
  const importer = new PdfImporter({
    imageService,
    ops: OPS,
    pdfLoader: async () => ({ numPages: 1, getPage: async () => page }),
    readPdf: async () => Buffer.from('%PDF-fake'),
  });

  const summary = await importer.import('/books/Clockwork.pdf', (event) => progress.push(event));

  assert.deepEqual(summary, {
    added: 1,
    needsReview: 0,
    held: 1,
    duplicates: 1,
    unsupported: 1,
    pageErrors: 0,
  });
  assert.equal(seen[0].meta.title, 'The Clockwork Knight');
  assert.deepEqual(seen[0].meta.bounds, { x: 20, y: 30, width: 200, height: 150 });
  assert.equal(seen[2].meta.imageNumber, 4);
  assert.equal(progress.at(-1).page, 1);
  assert.equal(progress.at(-1).pages, 1);
});

test('PdfImporter continues after an individual page fails', async () => {
  let calls = 0;
  const importer = new PdfImporter({
    imageService: { async importPdfImage() { return { status: 'extracted' }; } },
    ops: OPS,
    readPdf: async () => Buffer.from('%PDF-fake'),
    pdfLoader: async () => ({
      numPages: 2,
      async getPage(pageNumber) {
        if (pageNumber === 1) throw new Error('bad page');
        return {
          objs: { get() {} },
          async getOperatorList() {
            calls += 1;
            return { fnArray: [], argsArray: [] };
          },
          async getTextContent() { return { items: [] }; },
        };
      },
    }),
  });

  const summary = await importer.import('/books/Broken.pdf', () => {});
  assert.equal(summary.pageErrors, 1);
  assert.equal(calls, 1);
});

test('resolvePageObject waits when PDF.js returns its pending null sentinel', async () => {
  const expected = { width: 200, height: 200, data: Buffer.alloc(120_000) };
  const objects = {
    get(_id, callback) {
      setImmediate(() => callback(expected));
      return null;
    },
  };

  assert.equal(await resolvePageObject(objects, 'img_p0_1'), expected);
});

test('PdfImporter resolves global PDF.js images from the common object cache', async () => {
  const expected = { width: 200, height: 200, data: Buffer.alloc(120_000) };
  const seen = [];
  const importer = new PdfImporter({
    imageService: {
      async importPdfImage(image) {
        seen.push(image);
        return { status: 'added' };
      },
    },
    ops: OPS,
    readPdf: async () => Buffer.from('%PDF-fake'),
    pdfLoader: async () => ({
      numPages: 1,
      async getPage() {
        return {
          objs: {
            get() {
              throw new Error('global image requested from page-local cache');
            },
          },
          commonObjs: {
            get(_id, callback) {
              callback(expected);
              return null;
            },
          },
          async getOperatorList() {
            return {
              fnArray: [OPS.paintImageXObject],
              argsArray: [['g_d0_img_p21_3']],
            };
          },
          async getTextContent() { return { items: [] }; },
        };
      },
    }),
  });

  const summary = await importer.import('/books/Global-image.pdf');

  assert.deepEqual(summary, {
    added: 1,
    needsReview: 0,
    held: 0,
    duplicates: 0,
    unsupported: 0,
    pageErrors: 0,
  });
  assert.deepEqual(seen, [expected]);
});

test('PdfImporter extracts and captions a real embedded PDF image through PDF.js', async (t) => {
  const { directory, catalog, cleanup } = await tempCatalog();
  t.after(cleanup);
  const pdfPath = path.join(directory, 'Red Bestiary.pdf');
  await writeFile(pdfPath, embeddedImagePdf());
  const importer = new PdfImporter({ imageService: new ImageService(catalog) });

  const summary = await importer.import(pdfPath, () => {});

  assert.deepEqual(summary, {
    added: 1,
    needsReview: 0,
    held: 0,
    duplicates: 0,
    unsupported: 0,
    pageErrors: 0,
  });
  assert.equal(catalog.list()[0].title, 'The Red Square');
  assert.equal(catalog.list()[0].source, 'Red Bestiary.pdf');
});
