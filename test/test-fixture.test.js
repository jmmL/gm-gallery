const test = require('node:test');
const assert = require('node:assert/strict');

const { createEmbeddedImagePdf } = require('../scripts/lib/fixture-pdf');

test('local acceptance fixture contains an embedded image and nearby caption', () => {
  const pdf = createEmbeddedImagePdf();

  assert.equal(pdf.subarray(0, 8).toString(), '%PDF-1.7');
  assert.match(pdf.toString('latin1'), /The Red Square/);
  assert.match(pdf.toString('latin1'), /\/Subtype \/Image/);
  assert.ok(pdf.length > 500);
});
