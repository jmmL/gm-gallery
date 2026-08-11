const zlib = require('node:zlib');

function assemblePdf(objects) {
  const chunks = [Buffer.from('%PDF-1.7\n%GMGallery\n')];
  const offsets = [0];
  let size = chunks[0].length;
  objects.forEach((object, index) => {
    offsets.push(size);
    const wrapped = Buffer.concat([Buffer.from(`${index + 1} 0 obj\n`), object, Buffer.from('\nendobj\n')]);
    chunks.push(wrapped);
    size += wrapped.length;
  });
  const xref = [
    'xref', `0 ${objects.length + 1}`, '0000000000 65535 f ',
    ...offsets.slice(1).map((offset) => `${String(offset).padStart(10, '0')} 00000 n `),
    'trailer', `<< /Size ${objects.length + 1} /Root 1 0 R >>`,
    'startxref', String(size), '%%EOF', '',
  ].join('\n');
  chunks.push(Buffer.from(xref));
  return Buffer.concat(chunks);
}

function streamObject(content) {
  return Buffer.concat([Buffer.from(`<< /Length ${content.length} >>\nstream\n`), content, Buffer.from('endstream')]);
}

function imageObject(width, height, [red, green, blue]) {
  const pixels = Buffer.alloc(width * height * 3);
  for (let index = 0; index < pixels.length; index += 3) {
    pixels[index] = red; pixels[index + 1] = green; pixels[index + 2] = blue;
  }
  const compressed = zlib.deflateSync(pixels);
  return Buffer.concat([
    Buffer.from(`<< /Type /XObject /Subtype /Image /Width ${width} /Height ${height} /ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter /FlateDecode /Length ${compressed.length} >>\nstream\n`),
    compressed,
    Buffer.from('\nendstream'),
  ]);
}

function createEmbeddedImagePdf() {
  const pixels = Buffer.alloc(200 * 200 * 3);
  for (let index = 0; index < pixels.length; index += 3) {
    pixels[index] = 180;
    pixels[index + 1] = 35;
    pixels[index + 2] = 45;
  }

  const compressed = zlib.deflateSync(pixels);
  const content = Buffer.from(
    'q\n200 0 0 200 50 100 cm\n/Im0 Do\nQ\n' +
    'BT\n/F1 14 Tf\n50 90 Td\n(The Red Square) Tj\nET\n',
  );
  const objects = [
    Buffer.from('<< /Type /Catalog /Pages 2 0 R >>'),
    Buffer.from('<< /Type /Pages /Kids [3 0 R] /Count 1 >>'),
    Buffer.from('<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Resources << /XObject << /Im0 5 0 R >> /Font << /F1 6 0 R >> >> /Contents 4 0 R >>'),
    Buffer.concat([
      Buffer.from(`<< /Length ${content.length} >>\nstream\n`),
      content,
      Buffer.from('endstream'),
    ]),
    Buffer.concat([
      Buffer.from(`<< /Type /XObject /Subtype /Image /Width 200 /Height 200 /ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter /FlateDecode /Length ${compressed.length} >>\nstream\n`),
      compressed,
      Buffer.from('\nendstream'),
    ]),
    Buffer.from('<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>'),
  ];

  return assemblePdf(objects);
}

function createCurationPdf() {
  const header = 'BT\n/F1 10 Tf\n50 760 Td\n(Adventure Header) Tj\nET\n';
  const pageOne = Buffer.from(
    `${header}q\n200 0 0 200 50 100 cm\n/Im0 Do\nQ\n` +
    'BT\n/F1 14 Tf\n50 90 Td\n(The ) Tj\n25 0 Td\n(Clockwork ) Tj\n75 0 Td\n(Knight) Tj\nET\n',
  );
  const pageTwo = Buffer.from(
    `${header}q\n200 0 0 200 50 100 cm\n/Im1 Do\nQ\n` +
    'BT\n/F1 10 Tf\n50 90 Td\n(Deals 1d8 Normal-type damage to the target.) Tj\nET\n',
  );
  const pageThree = Buffer.from(
    `${header}q\n200 0 0 200 50 100 cm\n/Im2 Do\nQ\n` +
    'BT\n/F1 18 Tf\n50 320 Td\n(Chapter Three) Tj\nET\n' +
    'q\n80 0 0 80 10 700 cm\n/Orn Do\nQ\n',
  );
  const objects = [
    Buffer.from('<< /Type /Catalog /Pages 2 0 R >>'),
    Buffer.from('<< /Type /Pages /Kids [3 0 R 7 0 R 10 0 R] /Count 3 >>'),
    Buffer.from('<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Resources << /XObject << /Im0 5 0 R >> /Font << /F1 6 0 R >> >> /Contents 4 0 R >>'),
    streamObject(pageOne),
    imageObject(200, 200, [180, 35, 45]),
    Buffer.from('<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>'),
    Buffer.from('<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Resources << /XObject << /Im1 9 0 R >> /Font << /F1 6 0 R >> >> /Contents 8 0 R >>'),
    streamObject(pageTwo),
    imageObject(200, 200, [45, 80, 180]),
    Buffer.from('<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Resources << /XObject << /Im2 12 0 R /Orn 13 0 R >> /Font << /F1 6 0 R >> >> /Contents 11 0 R >>'),
    streamObject(pageThree),
    imageObject(200, 200, [45, 160, 80]),
    imageObject(80, 80, [230, 190, 40]),
  ];
  return assemblePdf(objects);
}

module.exports = { createCurationPdf, createEmbeddedImagePdf };
