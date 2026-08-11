const test = require('node:test');
const assert = require('node:assert/strict');
const { mkdtemp, readdir, readFile, rm } = require('node:fs/promises');
const os = require('node:os');
const path = require('node:path');

const { ImportRuleStore } = require('../src/services/import-rules');

async function tempDirectory(t) {
  const directory = await mkdtemp(path.join(os.tmpdir(), 'gm-gallery-rules-'));
  t.after(() => rm(directory, { recursive: true, force: true }));
  return directory;
}

test('new rule stores seed a reversible PDF-only small-image rule', async (t) => {
  const directory = await tempDirectory(t);
  const store = await ImportRuleStore.open(directory);
  const candidate = { kind: 'pdf', source: 'Book.pdf', width: 120, height: 120, hash: 'a'.repeat(64) };

  assert.equal(store.list().length, 1);
  assert.equal((await store.match(candidate)).type, 'size');
  assert.equal(await store.match({ ...candidate, kind: 'loose' }), null);
  assert.equal(store.list()[0].matchCount, 1);
});

test('rule store persists learned rules, edits, and exact exceptions', async (t) => {
  const directory = await tempDirectory(t);
  const store = await ImportRuleStore.open(directory);
  const added = await store.add({
    name: 'Book ornaments',
    type: 'decoration',
    enabled: true,
    scope: { type: 'source', source: 'Book.pdf' },
    kinds: ['pdf'],
    parameters: {
      perceptualHash: '0000000000000000', aspectRatio: 1,
      maxHammingDistance: 8, aspectTolerance: 0.1, edge: 'top',
    },
  });
  await store.update(added.id, { enabled: false });
  await store.addException(added.id, 'b'.repeat(64));

  const reopened = await ImportRuleStore.open(directory);
  const saved = reopened.list().find(({ id }) => id === added.id);
  assert.equal(saved.enabled, false);
  assert.deepEqual(saved.exceptions, ['b'.repeat(64)]);
  assert.equal(JSON.parse(await readFile(path.join(directory, 'import-rules.json'), 'utf8')).version, 1);
});

test('empty-image rules persist and reject invalid coverage thresholds', async (t) => {
  const directory = await tempDirectory(t);
  const store = await ImportRuleStore.open(directory);
  const added = await store.add({
    name: 'Empty images up to 2% content', type: 'empty', enabled: true,
    scope: { type: 'global' }, kinds: ['pdf'], parameters: { maxContentCoverage: 0.02 },
  });

  assert.equal((await store.match({
    kind: 'pdf', source: 'Book.pdf', width: 800, height: 600,
    hash: 'a'.repeat(64), contentCoverage: 0.01,
  })).id, added.id);
  assert.equal(await store.match({
    kind: 'pdf', source: 'Book.pdf', width: 800, height: 600,
    hash: 'b'.repeat(64), contentCoverage: 0.03,
  }), null);
  for (const maxContentCoverage of [-0.01, 1.01, undefined]) {
    await assert.rejects(store.add({
      name: 'Invalid empty rule', type: 'empty', enabled: true,
      scope: { type: 'global' }, kinds: ['pdf'], parameters: { maxContentCoverage },
    }), /coverage/i);
  }
});

test('reset removes learned rules but restores the seeded PDF rule', async (t) => {
  const directory = await tempDirectory(t);
  const store = await ImportRuleStore.open(directory);
  await store.add({
    name: 'Small things', type: 'size', enabled: true,
    scope: { type: 'global' }, kinds: ['pdf', 'loose'],
    parameters: { maxShortEdge: 220, maxArea: 50_000 },
  });

  await store.reset();

  assert.equal(store.list().length, 1);
  assert.equal(store.list()[0].system, true);
});

test('malformed rule files are quarantined without affecting the catalog', async (t) => {
  const directory = await tempDirectory(t);
  const { writeFile } = require('node:fs/promises');
  await writeFile(path.join(directory, 'import-rules.json'), '{broken');

  const store = await ImportRuleStore.open(directory);
  const files = await readdir(directory);

  assert.equal(store.list().length, 1);
  assert.match(store.warning, /preserved/i);
  assert.ok(files.some((name) => name.startsWith('import-rules.corrupt-')));
});
