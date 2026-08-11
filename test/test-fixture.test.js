const test = require('node:test');
const assert = require('node:assert/strict');

const { createCurationPdf, createEmbeddedImagePdf } = require('../scripts/lib/fixture-pdf');

test('local acceptance fixture contains an embedded image and nearby caption', () => {
  const pdf = createEmbeddedImagePdf();

  assert.equal(pdf.subarray(0, 8).toString(), '%PDF-1.7');
  assert.match(pdf.toString('latin1'), /The Red Square/);
  assert.match(pdf.toString('latin1'), /\/Subtype \/Image/);
  assert.ok(pdf.length > 500);
});

test('curation fixture contains multiple pages, fragmented captions, body prose, and an ornament', () => {
  const pdf = createCurationPdf().toString('latin1');

  assert.match(pdf, /\/Count 3/);
  assert.match(pdf, /Adventure Header/);
  assert.match(pdf, /Clockwork/);
  assert.match(pdf, /Deals 1d8 Normal-type damage/);
  assert.match(pdf, /\/Orn 13 0 R/);
});
