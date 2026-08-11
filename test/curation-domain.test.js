const test = require('node:test');
const assert = require('node:assert/strict');

const {
  buildDocumentContexts,
  buildPageTextModel,
  cleanLooseTitle,
  findRepeatedFurniture,
  inferPdfMetadata,
  figureBoundsFromStructTree,
  matchFigureBounds,
} = require('../src/domain/metadata');
const {
  hammingDistance64,
  matchImportRules,
  ruleMatches,
} = require('../src/domain/import-rules');
const { filterItems } = require('../src/domain/search');

function item(str, x, y, width, fontSize = 12, extra = {}) {
  return { str, x, y, width, height: fontSize, fontSize, ...extra };
}

test('empty-image rules match only candidates at or below learned content coverage', () => {
  const rule = {
    id: '123e4567-e89b-42d3-a456-426614174000',
    name: 'Empty images up to 2% content',
    type: 'empty', enabled: true, scope: { type: 'global' }, kinds: ['pdf'],
    parameters: { maxContentCoverage: 0.02 }, exceptions: [],
  };
  const candidate = { kind: 'pdf', source: 'Book.pdf', hash: 'a'.repeat(64), width: 800, height: 600 };

  assert.equal(ruleMatches(rule, { ...candidate, contentCoverage: 0.01 }), true);
  assert.equal(ruleMatches(rule, { ...candidate, contentCoverage: 0.02 }), true);
  assert.equal(ruleMatches(rule, { ...candidate, contentCoverage: 0.03 }), false);
  assert.equal(ruleMatches(rule, { ...candidate, contentCoverage: null }), false);
});

test('PDF metadata rebuilds fragmented text into a confident complete caption', () => {
  const page = buildPageTextModel([
    item('The', 50, 82, 20, 14),
    item('Clockwork', 74, 82, 68, 14),
    item('Knight', 146, 82, 42, 14, { hasEOL: true }),
  ], { width: 414, height: 630 });

  const metadata = inferPdfMetadata({
    page,
    imageBounds: { x: 40, y: 100, width: 160, height: 120 },
    documentName: 'Bestiary.pdf',
    pageNumber: 4,
    imageNumber: 2,
    repeatedFurniture: new Set(),
  });

  assert.equal(metadata.title, 'The Clockwork Knight');
  assert.equal(metadata.titleOrigin, 'caption');
  assert.equal(metadata.reviewState, 'reviewed');
  assert.equal(metadata.titleCandidates[0].value, 'The Clockwork Knight');
});

test('PDF metadata rejects nearby body prose and uses a reviewable fallback', () => {
  const page = buildPageTextModel([
    item('Deals 1d8 Normal-type damage to the target.', 36, 82, 310, 10, { hasEOL: true }),
  ], { width: 414, height: 630 });

  const metadata = inferPdfMetadata({
    page,
    imageBounds: { x: 40, y: 100, width: 300, height: 160 },
    documentName: 'ExampleMountain_Hyperlinked.pdf',
    pageNumber: 25,
    imageNumber: 2,
    repeatedFurniture: new Set(),
  });

  assert.equal(metadata.title, 'ExampleMountain_Hyperlinked — page 25 — image 2');
  assert.equal(metadata.titleOrigin, 'fallback');
  assert.equal(metadata.reviewState, 'needs-metadata');
});

test('ordinary prose above an image is not promoted to a heading', () => {
  const page = buildPageTextModel([
    item('Here, I replaced it with Sudowoodo,', 30, 220, 180, 8, { fontName: 'Body' }),
  ], { width: 414, height: 630 });

  const metadata = inferPdfMetadata({
    page,
    imageBounds: { x: 25, y: 100, width: 200, height: 100 },
    documentName: 'Book.pdf', pageNumber: 9, imageNumber: 1, repeatedFurniture: new Set(),
  });

  assert.equal(metadata.title, 'Book — page 9 — image 1');
  assert.equal(metadata.reviewState, 'needs-metadata');
});

test('long body-style caption text stays reviewable even without terminal punctuation', () => {
  const page = buildPageTextModel([
    item('A long description of the creature and everything it normally does during an encounter', 30, 82, 350, 8, { fontName: 'Body' }),
  ], { width: 414, height: 630 });

  const metadata = inferPdfMetadata({
    page,
    imageBounds: { x: 25, y: 100, width: 360, height: 180 },
    documentName: 'Book.pdf', pageNumber: 22, imageNumber: 1, repeatedFurniture: new Set(),
  });

  assert.equal(metadata.title, 'Book — page 22 — image 1');
  assert.equal(metadata.reviewState, 'needs-metadata');
  assert.equal(metadata.titleCandidates[0].value.startsWith('A long description'), true);
});

test('rules fields and colon-led prose are candidates but never automatic titles', () => {
  for (const [index, text] of [
    'Resistances: None',
    'Vulnerabilities: Fighting',
    'Immunities: Ground',
    'Effect: User has Advantage on Willpower saves',
    'Headbutt: Deals 1d8 Normal-type damage to the target',
    'New Moves',
    '1d20 Move',
    'Level 7 AC 19 HP 7d8 (31) Saves D8 R9 H10 B11 S12',
    'Medium Undead—Sentient—Chaotic',
    'Small Animal—Animal Intelligence—Neutral',
    'Part Three',
    '(Blast damage). If rolling multiple damage dice',
    'They wait here.',
  ].entries()) {
    const page = buildPageTextModel([
      item(text, 30, 82, 350, 8, { fontName: 'Body' }),
    ], { width: 414, height: 630 });
    const metadata = inferPdfMetadata({
      page,
      imageBounds: { x: 25, y: 100, width: 360, height: 180 },
      documentName: 'Book.pdf', pageNumber: 20 + index, imageNumber: 1, repeatedFurniture: new Set(),
    });

    assert.equal(metadata.titleOrigin, 'fallback');
    assert.equal(metadata.reviewState, 'needs-metadata');
    assert.equal(metadata.titleCandidates[0].value, text);
  }
});

test('mixed-font lines keep a bold heading separate from adjacent body copy', () => {
  const page = buildPageTextModel([
    item('8: Koffing’s Lair', 30, 220, 90, 12, { fontName: 'Heading-Bold' }),
    item('Another normal, water-covered room with', 125, 220, 190, 8, { fontName: 'Body' }),
    item('ordinary text', 30, 200, 80, 8, { fontName: 'Body' }),
  ], { width: 414, height: 630 });

  const metadata = inferPdfMetadata({
    page,
    imageBounds: { x: 25, y: 100, width: 290, height: 100 },
    documentName: 'Book.pdf', pageNumber: 11, imageNumber: 1, repeatedFurniture: new Set(),
  });

  assert.equal(metadata.title, '8: Koffing’s Lair');
});

test('page layout keeps same-baseline text in separate columns', () => {
  const page = buildPageTextModel([
    item('ENCHANTER', 36, 500, 86, 16, { fontName: 'Heading-Bold' }),
    item('FIGHTER', 301, 500, 61, 16, { fontName: 'Heading-Bold' }),
  ], { width: 595, height: 842 });

  assert.deepEqual(page.lines.map(({ text }) => text), ['ENCHANTER', 'FIGHTER']);
});

test('dominant page heading beats a nearby table label for a one-image page', () => {
  const page = buildPageTextModel([
    item('Antler Wraith', 191, 766, 202, 34, { fontName: 'Display-Bold' }),
    item('Sinister spirits made manifest as looming humanoids.', 42, 734, 500, 13, { fontName: 'Body' }),
    item('MUTATIONS', 190, 690, 90, 14, { fontName: 'Heading-Bold' }),
    item('TRAITS', 402, 323, 46, 14, { fontName: 'Heading-Bold' }),
  ], { width: 595, height: 842 });

  const metadata = inferPdfMetadata({
    page,
    imageBounds: { x: 299, y: 346, width: 259, height: 362 },
    documentName: 'Example Monster Book.pdf', pageNumber: 14, imageNumber: 1,
    significantImageCount: 1,
    contextTags: ['Bestiary'],
  });

  assert.equal(metadata.title, 'Antler Wraith');
  assert.equal(metadata.titleOrigin, 'page-heading');
  assert.equal(metadata.titleConfidence, 0.82);
  assert.deepEqual(metadata.tags, ['Bestiary']);
  assert.equal(metadata.reviewState, 'reviewed');
  assert.equal(
    new Set(metadata.titleCandidates.map(({ value }) => value)).size,
    metadata.titleCandidates.length,
  );
});

test('explicit caption wins while the page heading becomes searchable context', () => {
  const page = buildPageTextModel([
    item('Wyrm—Overview', 170, 766, 243, 34, { fontName: 'Display-Bold' }),
    item('Long, limbless, wingless monsters related to dragons.', 72, 734, 439, 13, { fontName: 'Body' }),
    item('Yellow Bile Wyrm Hatchling', 350, 30, 125, 7, { fontName: 'Caption-Italic' }),
  ], { width: 595, height: 842 });

  const metadata = inferPdfMetadata({
    page,
    imageBounds: { x: 290, y: 47, width: 269, height: 177 },
    documentName: 'Example Monster Book.pdf', pageNumber: 98, imageNumber: 1,
    significantImageCount: 1,
    contextTags: ['Bestiary'],
  });

  assert.equal(metadata.title, 'Yellow Bile Wyrm Hatchling');
  assert.equal(metadata.titleOrigin, 'caption');
  assert.equal(metadata.titleConfidence, 0.95);
  assert.deepEqual(metadata.tags, ['Bestiary', 'Wyrm—Overview']);
  assert.equal(metadata.reviewState, 'reviewed');
});

test('intervening section heading blocks lower text from becoming a caption', () => {
  const page = buildPageTextModel([
    item('Kingler', 225, 579, 29, 8, { fontName: 'Section' }),
    item('It wears a Focus Band which allows it', 232, 569, 155, 8, { fontName: 'Body' }),
    item('Further descriptive text continues in this column', 232, 550, 155, 8, { fontName: 'Body' }),
    item('More descriptive text continues in this column', 232, 530, 155, 8, { fontName: 'Body' }),
    item('18: Hall Pit', 280, 236, 52, 9.5, { fontName: 'Section' }),
    item('A long, wet corridor.', 225, 227, 80, 8, { fontName: 'Italic' }),
    item('Corridor', 225, 207, 34, 8, { fontName: 'Section' }),
    item('Midway through the corridor is a ten-foot pit.', 232, 198, 155, 8, { fontName: 'Body' }),
  ], { width: 414, height: 630 });

  const metadata = inferPdfMetadata({
    page,
    imageBounds: { x: 225, y: 258, width: 162, height: 211 },
    documentName: 'Example Mountain.pdf', pageNumber: 14, imageNumber: 1,
    significantImageCount: 1,
  });

  assert.equal(metadata.title, '18: Hall Pit');
  assert.equal(metadata.titleOrigin, 'region-heading');
});

test('side-by-side layout associates an image with its owning region heading', () => {
  const page = buildPageTextModel([
    item('HONEY BADGER', 314, 779, 140, 16, { fontName: 'Heading-Bold' }),
    item('INSECT SWARM', 314, 630, 136, 16, { fontName: 'Heading-Bold' }),
    item('HAWK, GIANT', 48, 399, 126, 16, { fontName: 'Heading-Bold' }),
    item('HEADHOG', 48, 205, 89, 16, { fontName: 'Heading-Bold' }),
    item('Squat, white-furred badgers that are slick with honey.', 314, 766, 246, 9.5, { fontName: 'Body' }),
  ], { width: 595, height: 842 });

  const metadata = inferPdfMetadata({
    page,
    imageBounds: { x: 48, y: 426, width: 246, height: 365 },
    documentName: 'Example Monster Book.pdf', pageNumber: 117, imageNumber: 1,
    significantImageCount: 2,
    contextTags: ['Appendices'],
  });

  assert.equal(metadata.title, 'HONEY BADGER');
  assert.equal(metadata.titleOrigin, 'region-heading');
  assert.equal(metadata.titleConfidence, 0.88);
  assert.deepEqual(metadata.tags, ['Appendices']);
  assert.equal(metadata.reviewState, 'reviewed');
});

test('opposite-column image uses the sole heading in its vertical band', () => {
  const page = buildPageTextModel([
    item('HONEY BADGER', 314, 779, 140, 16, { fontName: 'Heading-Bold' }),
    item('INSECT SWARM', 314, 630, 136, 16, { fontName: 'Heading-Bold' }),
    item('HAWK, GIANT', 48, 399, 126, 16, { fontName: 'Heading-Bold' }),
    item('HEADHOG', 48, 205, 89, 16, { fontName: 'Heading-Bold' }),
    item('Black-spined flea-ridden hedgehogs with long pink tongues.', 48, 192, 246, 9.5, { fontName: 'Body' }),
    item('Ordinary entry text fills this column.', 314, 500, 246, 9.5, { fontName: 'Body' }),
    item('More ordinary entry text fills this column.', 314, 450, 246, 9.5, { fontName: 'Body' }),
    item('Further ordinary rules text appears here.', 314, 430, 246, 9.5, { fontName: 'Body' }),
    item('Another descriptive line appears here.', 48, 380, 246, 9.5, { fontName: 'Body' }),
    item('The entries contain several lines of prose.', 48, 350, 246, 9.5, { fontName: 'Body' }),
    item('The final line keeps the body font representative.', 48, 320, 246, 9.5, { fontName: 'Body' }),
  ], { width: 595, height: 842 });

  const metadata = inferPdfMetadata({
    page,
    imageBounds: { x: 314, y: 58, width: 246, height: 220 },
    documentName: 'Example Monster Book.pdf', pageNumber: 117, imageNumber: 2,
    significantImageCount: 2,
    contextTags: ['Appendices'],
  });

  assert.equal(metadata.title, 'HEADHOG');
  assert.equal(metadata.titleOrigin, 'region-heading');
  assert.equal(metadata.reviewState, 'reviewed');
});

test('single illustration on a multi-entry page stays reviewable', () => {
  const page = buildPageTextModel([
    item('FROG, GIANT', 302, 779, 114, 16, { fontName: 'Heading-Bold' }),
    item('GELATINOUS APE', 302, 641, 150, 16, { fontName: 'Heading-Bold' }),
    item('GOBBLE', 302, 504, 69, 16, { fontName: 'Heading-Bold' }),
    item('FIRE BEETLE, GIANT', 36, 414, 173, 16, { fontName: 'Heading-Bold' }),
    item('GRIFFON', 302, 364, 77, 16, { fontName: 'Heading-Bold' }),
    item('FLY, GIANT', 36, 250, 96, 16, { fontName: 'Heading-Bold' }),
    item('HAWK', 302, 188, 59, 16, { fontName: 'Heading-Bold' }),
    item('2-foot long mutant frogs with vicious talons and teeth.', 302, 766, 246, 9.5, { fontName: 'Body' }),
    item('Highly aggressive and voraciously carnivorous.', 302, 754, 246, 9.5, { fontName: 'Body' }),
    item('Hairless brightly coloured translucent apes.', 302, 628, 246, 9.5, { fontName: 'Body' }),
    item('Fluffy purple arboreal primates.', 302, 491, 246, 9.5, { fontName: 'Body' }),
    item('Large rapacious predators with wings.', 302, 351, 246, 9.5, { fontName: 'Body' }),
    item('Long bluebottles that subsist on carrion.', 36, 237, 200, 9.5, { fontName: 'Body' }),
    item('Small birds of prey trained as guards.', 302, 175, 246, 9.5, { fontName: 'Body' }),
    item('These entries continue with ordinary rules text.', 36, 150, 200, 9.5, { fontName: 'Body' }),
  ], { width: 595, height: 842 });

  const metadata = inferPdfMetadata({
    page,
    imageBounds: { x: 35, y: 447, width: 248, height: 347 },
    documentName: 'Example Monster Book.pdf', pageNumber: 116, imageNumber: 1,
    significantImageCount: 1,
    contextTags: ['Appendices'],
  });

  assert.equal(metadata.title, 'Example Monster Book — page 116 — image 1');
  assert.equal(metadata.titleOrigin, 'fallback');
  assert.equal(metadata.titleCandidates[0].value, 'FROG, GIANT');
  assert.equal(metadata.reviewState, 'needs-metadata');
});

test('document context confirms section tags but carries content headings as suggestions', () => {
  const pages = [
    buildPageTextModel([
      item('Part Two', 80, 300, 460, 130, { fontName: 'Display' }),
      item('Bestiary', 170, 180, 378, 76, { fontName: 'Display-Bold' }),
    ], { width: 595, height: 842 }),
    buildPageTextModel([
      item('p a r t t w o | B e s t i a r y', 200, 818, 196, 6, { fontName: 'Header-Bold' }),
      item('An excessively long repeated running header that cannot be a catalog tag', 50, 805, 400, 6, { fontName: 'Header' }),
      item('Banshee', 243, 766, 121, 34, { fontName: 'Display-Bold' }),
      item('Ordinary body text describing the monster.', 65, 734, 477, 13, { fontName: 'Body' }),
      item('Repeated rules paragraph that is not document context.', 50, 30, 400, 9, { fontName: 'Body' }),
    ], { width: 595, height: 842 }),
    buildPageTextModel([
      item('p a r t t w o | B e s t i a r y', 200, 818, 196, 6, { fontName: 'Header-Bold' }),
      item('An excessively long repeated running header that cannot be a catalog tag', 50, 805, 400, 6, { fontName: 'Header' }),
      item('1. BLACK SPRITE', 48, 779, 140, 16, { fontName: 'Heading-Bold' }),
      item('2. BLUE SPRITE', 48, 560, 140, 16, { fontName: 'Heading-Bold' }),
      item('Repeated rules paragraph that is not document context.', 50, 30, 400, 9, { fontName: 'Body' }),
    ], { width: 595, height: 842 }),
  ];
  const repeated = new Set([
    'p a r t t w o | b e s t i a r y',
    'an excessively long repeated running header that cannot be a catalog tag',
    'repeated rules paragraph that is not document context.',
  ]);

  const contexts = buildDocumentContexts(pages, repeated);

  assert.deepEqual(contexts[0], { tags: ['Bestiary'], inheritedContext: [] });
  assert.deepEqual(contexts[1], { tags: ['Bestiary'], inheritedContext: [] });
  assert.deepEqual(contexts[2], { tags: ['Bestiary'], inheritedContext: ['Banshee'] });
});

test('confident local title suppresses carried content suggestions', () => {
  const page = buildPageTextModel([
    item('Banshee', 243, 766, 121, 34, { fontName: 'Display-Bold' }),
    item('Drifting incorporeal shades of frost elf ladies.', 65, 734, 477, 13, { fontName: 'Body' }),
  ], { width: 595, height: 842 });

  const metadata = inferPdfMetadata({
    page,
    imageBounds: { x: 303, y: 354, width: 267, height: 351 },
    documentName: 'Example Monster Book.pdf', pageNumber: 15, imageNumber: 1,
    significantImageCount: 1,
    contextTags: ['Bestiary'],
    inheritedContext: ['Antler Wraith'],
  });

  assert.equal(metadata.title, 'Banshee');
  assert.deepEqual(metadata.tagSuggestions, []);
});

test('unresolved continuation image surfaces carried context before local subheadings', () => {
  const page = buildPageTextModel([
    item('1. BLACK SPRITE', 48, 779, 140, 16, { fontName: 'Heading-Bold' }),
    item('2. BLUE SPRITE', 48, 560, 140, 16, { fontName: 'Heading-Bold' }),
    item('6. PURPLE SPRITE', 314, 779, 160, 16, { fontName: 'Heading-Bold' }),
    item('7. RED SPRITE', 314, 560, 140, 16, { fontName: 'Heading-Bold' }),
    item('Ordinary descriptive copy for the first entry.', 48, 760, 246, 9.5, { fontName: 'Body' }),
    item('Ordinary descriptive copy for the second entry.', 48, 540, 246, 9.5, { fontName: 'Body' }),
    item('Ordinary descriptive copy for the third entry.', 314, 760, 246, 9.5, { fontName: 'Body' }),
    item('Ordinary descriptive copy for the fourth entry.', 314, 540, 246, 9.5, { fontName: 'Body' }),
    item('More body copy keeps typography representative.', 48, 500, 246, 9.5, { fontName: 'Body' }),
  ], { width: 595, height: 842 });

  const metadata = inferPdfMetadata({
    page,
    imageBounds: { x: 390, y: 50, width: 170, height: 250 },
    documentName: 'Example Monster Book.pdf', pageNumber: 83, imageNumber: 1,
    significantImageCount: 1,
    contextTags: ['Bestiary'],
    inheritedContext: ['Sprite'],
  });

  assert.equal(metadata.reviewState, 'needs-metadata');
  assert.deepEqual(metadata.tagSuggestions, ['Sprite']);
});

test('tagged PDF figures are extracted and matched to image placements by overlap', () => {
  const tree = {
    role: 'Document',
    children: [
      { role: 'Sect', children: [{ role: 'Figure', bbox: [40, 100, 200, 220], children: [] }] },
      { role: 'Figure', bbox: [300, 350, 560, 710], children: [] },
    ],
  };

  const figures = figureBoundsFromStructTree(tree);
  const matched = matchFigureBounds(
    { x: 295, y: 345, width: 270, height: 370 },
    figures,
  );

  assert.deepEqual(figures, [
    { x: 40, y: 100, width: 160, height: 120 },
    { x: 300, y: 350, width: 260, height: 360 },
  ]);
  assert.deepEqual(matched, { x: 300, y: 350, width: 260, height: 360 });
});

test('repeated page-edge furniture is excluded from title candidates', () => {
  const pages = [1, 2, 3].map(() => buildPageTextModel([
    item('Example Mountain', 140, 612, 130, 10, { hasEOL: true }),
  ], { width: 414, height: 630 }));
  const repeated = findRepeatedFurniture(pages);

  const metadata = inferPdfMetadata({
    page: pages[0],
    imageBounds: { x: 120, y: 500, width: 170, height: 100 },
    documentName: 'Book.pdf',
    pageNumber: 1,
    imageNumber: 1,
    repeatedFurniture: repeated,
  });

  assert.equal(repeated.has('example mountain'), true);
  assert.equal(metadata.title, 'Book — page 1 — image 1');
});

test('loose-image titles remove technical filename noise', () => {
  assert.equal(cleanLooseTitle('/maps/moonlit_keep-v2-1920x1080-copy.jpg'), 'Moonlit Keep');
  assert.equal(cleanLooseTitle('/portraits/The Pale Widow.png'), 'The Pale Widow');
});

test('search covers confirmed tags and complete folder paths but not tag suggestions', () => {
  const items = [{
    id: '1',
    title: 'Moonlit Keep',
    source: 'keep.png',
    page: 0,
    tags: ['night', 'fortress'],
    tagSuggestions: ['undead'],
    folderPath: 'Campaign One / Northern Marches',
  }];

  assert.deepEqual(filterItems(items, 'fortress').map(({ id }) => id), ['1']);
  assert.deepEqual(filterItems(items, 'northern').map(({ id }) => id), ['1']);
  assert.deepEqual(filterItems(items, 'undead'), []);
});

test('size rules honor scope, disabled state, thresholds, and exact exceptions', () => {
  const candidate = {
    source: 'Book.pdf', width: 210, height: 193, hash: 'a'.repeat(64),
  };
  const base = {
    id: 'rule-1', type: 'size', enabled: true, scope: { type: 'global' },
    parameters: { maxShortEdge: 193, maxArea: 40_530 }, exceptions: [],
  };

  assert.equal(matchImportRules([base], candidate)?.id, 'rule-1');
  assert.equal(matchImportRules([{ ...base, enabled: false }], candidate), null);
  assert.equal(matchImportRules([{ ...base, scope: { type: 'source', source: 'Other.pdf' } }], candidate), null);
  assert.equal(matchImportRules([{ ...base, exceptions: [candidate.hash] }], candidate), null);
  assert.equal(matchImportRules([base], { ...candidate, width: 800, height: 600 }), null);
});

test('decoration rules match near perceptual variants with aspect and edge guards', () => {
  assert.equal(hammingDistance64('0000000000000000', '000000000000000f'), 4);
  const rule = {
    id: 'rule-2', type: 'decoration', enabled: true, scope: { type: 'global' }, exceptions: [],
    parameters: {
      perceptualHash: '0000000000000000', aspectRatio: 1, maxHammingDistance: 8,
      aspectTolerance: 0.1, edge: 'top',
    },
  };
  const candidate = {
    source: 'Other.pdf', width: 200, height: 202, hash: 'b'.repeat(64),
    perceptualHash: '000000000000000f',
    pdfPlacement: { x: 100, y: 560, width: 200, height: 50, pageWidth: 414, pageHeight: 630 },
  };

  assert.equal(matchImportRules([rule], candidate)?.id, 'rule-2');
  assert.equal(matchImportRules([rule], { ...candidate, width: 300, height: 100 }), null);
  assert.equal(matchImportRules([rule], {
    ...candidate,
    pdfPlacement: { ...candidate.pdfPlacement, y: 250 },
  }), null);
});
