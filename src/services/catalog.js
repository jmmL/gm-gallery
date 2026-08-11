const { randomUUID } = require('node:crypto');
const {
  access,
  mkdir,
  open,
  readFile,
  rename,
  rm,
  unlink,
} = require('node:fs/promises');
const path = require('node:path');
const { normalizeRotation } = require('../domain/presentation');

const VERSION = 2;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const SHA256 = /^[0-9a-f]{64}$/i;
const PHASH = /^[0-9a-f]{16}$/i;
const ROTATIONS = new Set([0, 90, 180, 270]);
const BACKGROUND_MODES = new Set(['original', 'transparent']);

function clone(value) {
  return JSON.parse(JSON.stringify(value));
}

function requireString(item, field) {
  if (typeof item[field] !== 'string' || !item[field].trim()) {
    throw new TypeError(`${field} must be a non-empty string`);
  }
}

function optionalUuid(value, field) {
  if (value !== null && value !== undefined && !UUID.test(value)) throw new TypeError(`${field} must be a UUID or null`);
  return value ?? null;
}

function normalizeTags(values) {
  if (!Array.isArray(values)) throw new TypeError('tags must be an array');
  const result = [];
  const seen = new Set();
  for (const value of values) {
    const tag = String(value || '').replace(/\s+/g, ' ').trim();
    if (!tag || tag.length > 40) throw new TypeError('tags must be 1–40 characters');
    const key = tag.normalize('NFKD').replace(/[\u0300-\u036f]/g, '').toLowerCase();
    if (!seen.has(key)) {
      seen.add(key);
      result.push(tag);
    }
  }
  if (result.length > 30) throw new TypeError('an item can have at most 30 tags');
  return result;
}

function itemDefaults(item) {
  return {
    ...item,
    folderId: item.folderId ?? null,
    starred: item.starred ?? false,
    tags: item.tags ?? [],
    tagSuggestions: item.tagSuggestions ?? [],
    titleOrigin: item.titleOrigin ?? 'legacy',
    titleConfidence: item.titleConfidence ?? null,
    titleCandidates: item.titleCandidates ?? [],
    reviewState: item.reviewState ?? 'reviewed',
    state: item.state ?? 'active',
    heldByRuleId: item.heldByRuleId ?? null,
    intendedFolderId: item.intendedFolderId ?? null,
    importBatchId: item.importBatchId ?? null,
    perceptualHash: item.perceptualHash ?? null,
    contentCoverage: item.contentCoverage ?? null,
    pdfPlacement: item.pdfPlacement ?? null,
    backgroundMode: item.backgroundMode ?? 'original',
  };
}

function validatePlacement(value) {
  if (value === null) return null;
  if (!value || typeof value !== 'object') throw new TypeError('pdfPlacement must be an object or null');
  const result = {};
  for (const field of ['x', 'y', 'width', 'height', 'pageWidth', 'pageHeight']) {
    const number = Number(value[field]);
    if (!Number.isFinite(number) || (['width', 'height', 'pageWidth', 'pageHeight'].includes(field) && number <= 0)) {
      throw new TypeError(`invalid PDF placement ${field}`);
    }
    result[field] = number;
  }
  return result;
}

function validateItem(input) {
  if (!input || typeof input !== 'object' || Array.isArray(input)) throw new TypeError('catalog item must be an object');
  const item = itemDefaults(clone(input));
  for (const field of ['id', 'title', 'source', 'imageFile', 'thumbFile', 'hash', 'mime', 'createdAt']) requireString(item, field);
  if (!UUID.test(item.id)) throw new TypeError('id must be a UUID');
  if (!SHA256.test(item.hash)) throw new TypeError('hash must be SHA-256');
  if (!item.mime.startsWith('image/')) throw new TypeError('mime must be an image type');
  for (const field of ['page', 'imageNumber', 'width', 'height']) {
    if (!Number.isInteger(item[field]) || item[field] < (field === 'page' || field === 'imageNumber' ? 0 : 1)) {
      throw new TypeError(`${field} must be a valid integer`);
    }
  }
  if (!ROTATIONS.has(item.rotation)) throw new TypeError('rotation must be 0, 90, 180, or 270');
  if (path.basename(item.imageFile) !== item.imageFile || path.basename(item.thumbFile) !== item.thumbFile) {
    throw new TypeError('asset filenames cannot contain directories');
  }
  optionalUuid(item.folderId, 'folderId');
  optionalUuid(item.heldByRuleId, 'heldByRuleId');
  optionalUuid(item.intendedFolderId, 'intendedFolderId');
  optionalUuid(item.importBatchId, 'importBatchId');
  if (typeof item.starred !== 'boolean') throw new TypeError('starred must be boolean');
  item.tags = normalizeTags(item.tags);
  item.tagSuggestions = normalizeTags(item.tagSuggestions);
  if (!['legacy', 'manual', 'caption', 'heading', 'region-heading', 'page-heading', 'filename', 'fallback'].includes(item.titleOrigin)) {
    throw new TypeError('invalid title origin');
  }
  if (item.titleConfidence !== null && (!(item.titleConfidence >= 0) || item.titleConfidence > 1)) {
    throw new TypeError('title confidence must be between 0 and 1');
  }
  if (!Array.isArray(item.titleCandidates) || item.titleCandidates.length > 3) throw new TypeError('invalid title candidates');
  item.titleCandidates = item.titleCandidates.map((candidate) => {
    if (!candidate || typeof candidate.value !== 'string' || !candidate.value.trim()
      || typeof candidate.reason !== 'string' || !(candidate.score >= 0) || candidate.score > 1) {
      throw new TypeError('invalid title candidate');
    }
    return {
      value: candidate.value.trim(),
      kind: String(candidate.kind || 'nearby'),
      reason: candidate.reason,
      score: candidate.score,
    };
  });
  if (!['reviewed', 'needs-metadata'].includes(item.reviewState)) throw new TypeError('invalid review state');
  if (!['active', 'held'].includes(item.state)) throw new TypeError('invalid item state');
  if (item.perceptualHash !== null && !PHASH.test(item.perceptualHash)) throw new TypeError('invalid perceptual hash');
  if (item.contentCoverage !== null && (!Number.isFinite(item.contentCoverage)
    || item.contentCoverage < 0 || item.contentCoverage > 1)) {
    throw new TypeError('content coverage must be between 0 and 1');
  }
  if (!BACKGROUND_MODES.has(item.backgroundMode)) throw new TypeError('invalid image background mode');
  item.pdfPlacement = validatePlacement(item.pdfPlacement);
  if (item.state === 'held') item.folderId = null;
  return item;
}

function validateFolder(input) {
  if (!input || typeof input !== 'object') throw new TypeError('folder must be an object');
  const folder = clone(input);
  if (!UUID.test(folder.id)) throw new TypeError('folder id must be a UUID');
  folder.name = String(folder.name || '').replace(/\s+/g, ' ').trim();
  if (!folder.name || folder.name.length > 80) throw new TypeError('folder name must be 1–80 characters');
  folder.parentId = optionalUuid(folder.parentId, 'folder parent');
  folder.sourceKey = folder.sourceKey === null || folder.sourceKey === undefined ? null : String(folder.sourceKey);
  requireString(folder, 'createdAt');
  return folder;
}

function validateBatch(input) {
  const batch = clone(input);
  if (!UUID.test(batch.id)) throw new TypeError('batch id must be a UUID');
  if (!['pdf', 'loose'].includes(batch.kind)) throw new TypeError('invalid batch kind');
  requireString(batch, 'source');
  requireString(batch, 'createdAt');
  batch.folderId = optionalUuid(batch.folderId, 'batch folder');
  return batch;
}

function assertFolderGraph(folders) {
  const byId = new Map(folders.map((folder) => [folder.id, folder]));
  if (byId.size !== folders.length) throw new TypeError('duplicate folder id');
  for (const folder of folders) {
    if (folder.parentId && !byId.has(folder.parentId)) throw new TypeError('folder parent not found');
    const visited = new Set([folder.id]);
    let parentId = folder.parentId;
    while (parentId) {
      if (visited.has(parentId)) throw new TypeError('folder cycle detected');
      visited.add(parentId);
      parentId = byId.get(parentId)?.parentId || null;
    }
    const key = folder.name.normalize('NFKD').replace(/[\u0300-\u036f]/g, '').toLowerCase();
    if (folders.some((other) => other.id !== folder.id && other.parentId === folder.parentId
      && other.name.normalize('NFKD').replace(/[\u0300-\u036f]/g, '').toLowerCase() === key)) {
      throw new TypeError('folder names must be unique within their parent');
    }
  }
}

function validateDocument(value) {
  if (!value || value.version !== VERSION || !Array.isArray(value.items)
    || !Array.isArray(value.folders) || !Array.isArray(value.batches)) {
    throw new TypeError('unsupported or malformed catalog');
  }
  const folders = value.folders.map(validateFolder);
  const batches = value.batches.map(validateBatch);
  const items = value.items.map(validateItem);
  assertFolderGraph(folders);
  const folderIds = new Set(folders.map(({ id }) => id));
  const batchIds = new Set(batches.map(({ id }) => id));
  if (new Set(items.map(({ id }) => id)).size !== items.length) throw new TypeError('duplicate catalog id');
  for (const item of items) {
    if (item.folderId && !folderIds.has(item.folderId)) throw new TypeError('item folder not found');
    if (item.intendedFolderId && !folderIds.has(item.intendedFolderId)) throw new TypeError('intended folder not found');
    if (item.importBatchId && !batchIds.has(item.importBatchId)) throw new TypeError('item batch not found');
  }
  for (const batch of batches) if (batch.folderId && !folderIds.has(batch.folderId)) throw new TypeError('batch folder not found');
  return { items, folders, batches };
}

function migrateVersion1(value) {
  if (!value || value.version !== 1 || !Array.isArray(value.items)) throw new TypeError('unsupported or malformed catalog');
  return {
    version: VERSION,
    items: value.items.map((item) => validateItem(itemDefaults(item))),
    folders: [],
    batches: [],
  };
}

async function exists(filePath) {
  try { await access(filePath); return true; } catch { return false; }
}

async function removeIfPresent(filePath) {
  try { await unlink(filePath); } catch (error) { if (error.code !== 'ENOENT') throw error; }
}

async function renameIfPresent(source, destination) {
  try { await rename(source, destination); return true; } catch (error) {
    if (error.code === 'ENOENT') return false;
    throw error;
  }
}

async function writeJsonAtomic(filePath, document) {
  const tempPath = `${filePath}.tmp`;
  const handle = await open(tempPath, 'w');
  try {
    await handle.writeFile(`${JSON.stringify(document, null, 2)}\n`, 'utf8');
    await handle.sync();
  } finally {
    await handle.close();
  }
  await rename(tempPath, filePath);
}

async function recoverClearOperation(rootDir) {
  const markerPath = path.join(rootDir, 'clear-operation.json');
  let marker;
  try { marker = JSON.parse(await readFile(markerPath, 'utf8')); } catch (error) {
    if (error.code === 'ENOENT') return;
    throw error;
  }
  for (const field of ['imageStage', 'thumbStage']) {
    if (path.basename(marker[field] || '') !== marker[field] || !marker[field].includes('.clear-')) {
      throw new TypeError('invalid clear recovery marker');
    }
  }
  const stages = [
    [path.join(rootDir, marker.imageStage), path.join(rootDir, 'images')],
    [path.join(rootDir, marker.thumbStage), path.join(rootDir, 'thumbs')],
  ];
  if (marker.phase === 'committed') {
    await Promise.all(stages.map(([stage]) => rm(stage, { recursive: true, force: true })));
  } else {
    for (const [stage, live] of stages) {
      if (await exists(stage)) {
        await rm(live, { recursive: true, force: true });
        await rename(stage, live);
      } else {
        await mkdir(live, { recursive: true });
      }
    }
    validateDocument(marker.previousDocument);
    await writeJsonAtomic(path.join(rootDir, 'catalog.json'), marker.previousDocument);
  }
  await removeIfPresent(markerPath);
}

async function recoverRemoveOperation(rootDir) {
  const markerPath = path.join(rootDir, 'remove-operation.json');
  let marker;
  try { marker = JSON.parse(await readFile(markerPath, 'utf8')); } catch (error) {
    if (error.code === 'ENOENT') return;
    throw error;
  }
  if (!['prepared', 'staged', 'committed'].includes(marker.phase)) throw new TypeError('invalid remove recovery phase');
  for (const field of ['imageFile', 'thumbFile', 'imageStage', 'thumbStage']) {
    if (path.basename(marker[field] || '') !== marker[field]) throw new TypeError('invalid remove recovery marker');
  }
  if (!marker.imageStage.includes('.remove-') || !marker.thumbStage.includes('.remove-')) {
    throw new TypeError('invalid remove recovery marker');
  }
  const assets = [
    [path.join(rootDir, 'images', marker.imageStage), path.join(rootDir, 'images', marker.imageFile)],
    [path.join(rootDir, 'thumbs', marker.thumbStage), path.join(rootDir, 'thumbs', marker.thumbFile)],
  ];
  if (marker.phase === 'committed') {
    await Promise.all(assets.map(([stage]) => removeIfPresent(stage)));
  } else {
    for (const [stage, live] of assets) if (await exists(stage)) {
      await removeIfPresent(live);
      await rename(stage, live);
    }
    validateDocument(marker.previousDocument);
    await writeJsonAtomic(path.join(rootDir, 'catalog.json'), marker.previousDocument);
  }
  await removeIfPresent(markerPath);
}

class Catalog {
  constructor(rootDir, items = [], folders = [], batches = [], warning = null) {
    this.rootDir = rootDir;
    this.items = items;
    this.folders = folders;
    this.batches = batches;
    this.warning = warning;
    this.catalogPath = path.join(rootDir, 'catalog.json');
    this.tempPath = path.join(rootDir, 'catalog.json.tmp');
  }

  static async open(rootDir) {
    await mkdir(rootDir, { recursive: true });
    await recoverClearOperation(rootDir);
    await mkdir(path.join(rootDir, 'images'), { recursive: true });
    await mkdir(path.join(rootDir, 'thumbs'), { recursive: true });
    await recoverRemoveOperation(rootDir);
    const catalogPath = path.join(rootDir, 'catalog.json');
    try {
      const parsed = JSON.parse(await readFile(catalogPath, 'utf8'));
      const document = parsed.version === 1 ? migrateVersion1(parsed) : { version: VERSION, ...validateDocument(parsed) };
      const catalog = new Catalog(rootDir, document.items, document.folders, document.batches);
      if (parsed.version === 1) await catalog.persist();
      return catalog;
    } catch (error) {
      if (error.code === 'ENOENT') return new Catalog(rootDir);
      const stamp = new Date().toISOString().replace(/[:.]/g, '-');
      const quarantine = path.join(rootDir, `catalog.corrupt-${stamp}.json`);
      await rename(catalogPath, quarantine);
      return new Catalog(rootDir, [], [], [], `The previous catalog was invalid and has been preserved as ${path.basename(quarantine)}.`);
    }
  }

  document() {
    return { version: VERSION, items: this.items, folders: this.folders, batches: this.batches };
  }

  list() { return clone(this.items); }
  listFolders() { return clone(this.folders); }
  listBatches() { return clone(this.batches); }
  hasHash(hash) { return this.items.some((item) => item.hash === hash); }

  assetPath(kind, filename) {
    if (!['images', 'thumbs'].includes(kind)) throw new TypeError('invalid asset kind');
    if (path.basename(filename) !== filename) throw new TypeError('invalid asset filename');
    return path.join(this.rootDir, kind, filename);
  }

  find(id) {
    const item = this.items.find((candidate) => candidate.id === id);
    if (!item) throw new Error('catalog item not found');
    return item;
  }

  findFolder(id) {
    const folder = this.folders.find((candidate) => candidate.id === id);
    if (!folder) throw new Error('folder not found');
    return folder;
  }

  assertFolder(id) {
    if (id !== null && !this.folders.some((folder) => folder.id === id)) throw new Error('folder not found');
  }

  folderPath(id) {
    const parts = [];
    let current = id ? this.findFolder(id) : null;
    while (current) {
      parts.unshift(current.name);
      current = current.parentId ? this.findFolder(current.parentId) : null;
    }
    return parts.join(' / ');
  }

  async add(item) {
    const checked = validateItem(item);
    this.assertFolder(checked.folderId);
    this.assertFolder(checked.intendedFolderId);
    if (checked.importBatchId && !this.batches.some((batch) => batch.id === checked.importBatchId)) throw new Error('batch not found');
    if (this.hasHash(checked.hash)) return false;
    this.items.push(checked);
    try { await this.persist(); return true; } catch (error) { this.items.pop(); throw error; }
  }

  async rename(id, title) {
    const cleanTitle = String(title || '').replace(/\s+/g, ' ').trim();
    if (!cleanTitle || cleanTitle.length > 200) throw new TypeError('title must be 1–200 characters');
    const item = this.find(id);
    const previous = clone(item);
    item.title = cleanTitle;
    item.titleOrigin = 'manual';
    item.reviewState = 'reviewed';
    try { await this.persist(); return clone(item); } catch (error) { Object.assign(item, previous); throw error; }
  }

  async rotate(id) {
    const item = this.find(id);
    const previous = item.rotation;
    item.rotation = normalizeRotation(item.rotation + 90);
    try { await this.persist(); return clone(item); } catch (error) { item.rotation = previous; throw error; }
  }

  async setBackgroundMode(id, mode) {
    if (!BACKGROUND_MODES.has(mode)) throw new TypeError('invalid image background mode');
    const item = this.find(id);
    const previous = item.backgroundMode;
    item.backgroundMode = mode;
    try { await this.persist(); return clone(item); } catch (error) { item.backgroundMode = previous; throw error; }
  }

  async createFolder(name, parentId = null, sourceKey = null) {
    this.assertFolder(parentId);
    const folder = validateFolder({ id: randomUUID(), name, parentId, sourceKey, createdAt: new Date().toISOString() });
    assertFolderGraph([...this.folders, folder]);
    this.folders.push(folder);
    try { await this.persist(); return clone(folder); } catch (error) { this.folders.pop(); throw error; }
  }

  async ensureSourceFolder(name, parentId = null, sourceKey = null) {
    this.assertFolder(parentId);
    const existing = sourceKey && this.folders.find((folder) => folder.parentId === parentId && folder.sourceKey === sourceKey);
    return existing ? clone(existing) : this.createFolder(name, parentId, sourceKey);
  }

  async renameFolder(id, name) {
    const folder = this.findFolder(id);
    const previous = folder.name;
    folder.name = String(name || '').replace(/\s+/g, ' ').trim();
    try { assertFolderGraph(this.folders); await this.persist(); return clone(folder); } catch (error) { folder.name = previous; throw error; }
  }

  descendants(id) {
    const result = new Set([id]);
    let changed = true;
    while (changed) {
      changed = false;
      for (const folder of this.folders) if (folder.parentId && result.has(folder.parentId) && !result.has(folder.id)) {
        result.add(folder.id); changed = true;
      }
    }
    return result;
  }

  async moveFolder(id, parentId) {
    const folder = this.findFolder(id);
    this.assertFolder(parentId);
    if (parentId && this.descendants(id).has(parentId)) throw new TypeError('folder cycle detected');
    const previous = folder.parentId;
    folder.parentId = parentId;
    try { assertFolderGraph(this.folders); await this.persist(); return clone(folder); } catch (error) { folder.parentId = previous; throw error; }
  }

  async deleteFolderAndUnfile(id) {
    this.findFolder(id);
    const removedIds = this.descendants(id);
    const previous = this.document();
    let imagesUnfiled = 0;
    for (const item of this.items) {
      const affected = (item.folderId && removedIds.has(item.folderId)) || (item.intendedFolderId && removedIds.has(item.intendedFolderId));
      if (affected) imagesUnfiled += 1;
      if (item.folderId && removedIds.has(item.folderId)) item.folderId = null;
      if (item.intendedFolderId && removedIds.has(item.intendedFolderId)) item.intendedFolderId = null;
    }
    for (const batch of this.batches) if (batch.folderId && removedIds.has(batch.folderId)) batch.folderId = null;
    this.folders = this.folders.filter((folder) => !removedIds.has(folder.id));
    try {
      await this.persist();
      return { foldersRemoved: removedIds.size, imagesUnfiled };
    } catch (error) {
      this.items = previous.items; this.folders = previous.folders; this.batches = previous.batches; throw error;
    }
  }

  async moveItems(ids, folderId) {
    this.assertFolder(folderId);
    const items = ids.map((id) => this.find(id));
    const previous = items.map(({ folderId: value }) => value);
    items.forEach((item) => { item.folderId = folderId; });
    try { await this.persist(); return items.map(clone); } catch (error) { items.forEach((item, index) => { item.folderId = previous[index]; }); throw error; }
  }

  async setStarred(id, starred) {
    const item = this.find(id);
    const previous = item.starred;
    item.starred = Boolean(starred);
    try { await this.persist(); return clone(item); } catch (error) { item.starred = previous; throw error; }
  }

  async setTags(id, tags) {
    const item = this.find(id);
    const previous = item.tags;
    item.tags = normalizeTags(tags);
    try { await this.persist(); return clone(item); } catch (error) { item.tags = previous; throw error; }
  }

  async setPerceptualHash(id, hash) {
    if (!PHASH.test(String(hash || ''))) throw new TypeError('perceptual hash must be 64-bit hexadecimal');
    const item = this.find(id);
    const previous = item.perceptualHash;
    item.perceptualHash = hash.toLowerCase();
    try { await this.persist(); return clone(item); } catch (error) { item.perceptualHash = previous; throw error; }
  }

  async setContentCoverage(id, coverage) {
    if (!Number.isFinite(coverage) || coverage < 0 || coverage > 1) {
      throw new TypeError('content coverage must be between 0 and 1');
    }
    const item = this.find(id);
    const previous = item.contentCoverage;
    item.contentCoverage = coverage;
    try { await this.persist(); return clone(item); } catch (error) { item.contentCoverage = previous; throw error; }
  }

  async markReviewed(ids) {
    const items = ids.map((id) => this.find(id));
    const previous = items.map(({ reviewState }) => reviewState);
    items.forEach((item) => { item.reviewState = 'reviewed'; });
    try { await this.persist(); return items.map(clone); } catch (error) { items.forEach((item, index) => { item.reviewState = previous[index]; }); throw error; }
  }

  async activateHeld(id) {
    const item = this.find(id);
    if (item.state !== 'held') throw new TypeError('item is not held');
    const previous = clone(item);
    item.state = 'active';
    item.folderId = item.intendedFolderId;
    item.intendedFolderId = null;
    item.heldByRuleId = null;
    try { await this.persist(); return clone(item); } catch (error) { Object.assign(item, previous); throw error; }
  }

  async createBatch({ kind, source, folderId = null }) {
    this.assertFolder(folderId);
    const batch = validateBatch({ id: randomUUID(), kind, source, folderId, createdAt: new Date().toISOString() });
    this.batches.push(batch);
    try { await this.persist(); return clone(batch); } catch (error) { this.batches.pop(); throw error; }
  }

  async remove(id) {
    const index = this.items.findIndex((item) => item.id === id);
    if (index === -1) return false;
    const previousDocument = clone(this.document());
    const item = this.items[index];
    const token = randomUUID();
    const imageStage = `${item.imageFile}.remove-${token}`;
    const thumbStage = `${item.thumbFile}.remove-${token}`;
    const markerPath = path.join(this.rootDir, 'remove-operation.json');
    const marker = {
      phase: 'prepared', imageFile: item.imageFile, thumbFile: item.thumbFile,
      imageStage, thumbStage, previousDocument,
    };
    await writeJsonAtomic(markerPath, marker);
    try {
      await renameIfPresent(this.assetPath('images', item.imageFile), this.assetPath('images', imageStage));
      await renameIfPresent(this.assetPath('thumbs', item.thumbFile), this.assetPath('thumbs', thumbStage));
      marker.phase = 'staged';
      await writeJsonAtomic(markerPath, marker);
      this.items.splice(index, 1);
      await this.persist();
      marker.phase = 'committed';
      await writeJsonAtomic(markerPath, marker);
    } catch (error) {
      await recoverRemoveOperation(this.rootDir);
      this.items = previousDocument.items; this.folders = previousDocument.folders; this.batches = previousDocument.batches;
      throw error;
    }
    try {
      await Promise.all([
        removeIfPresent(this.assetPath('images', imageStage)),
        removeIfPresent(this.assetPath('thumbs', thumbStage)),
      ]);
      await removeIfPresent(markerPath);
    } catch {}
    return true;
  }

  async removeMany(ids) {
    const uniqueIds = [...new Set(ids)];
    uniqueIds.forEach((id) => this.find(id));
    let removed = 0;
    for (const id of uniqueIds) if (await this.remove(id)) removed += 1;
    return { removed };
  }

  async clearContent() {
    const previousDocument = clone(this.document());
    const counts = {
      images: this.items.length,
      folders: this.folders.length,
      held: this.items.filter((item) => item.state === 'held').length,
    };
    const token = randomUUID();
    const imageStage = `images.clear-${token}`;
    const thumbStage = `thumbs.clear-${token}`;
    const markerPath = path.join(this.rootDir, 'clear-operation.json');
    const marker = { phase: 'prepared', imageStage, thumbStage, previousDocument };
    await writeJsonAtomic(markerPath, marker);
    try {
      await rename(path.join(this.rootDir, 'images'), path.join(this.rootDir, imageStage));
      await rename(path.join(this.rootDir, 'thumbs'), path.join(this.rootDir, thumbStage));
      await mkdir(path.join(this.rootDir, 'images'));
      await mkdir(path.join(this.rootDir, 'thumbs'));
      marker.phase = 'staged';
      await writeJsonAtomic(markerPath, marker);
      this.items = []; this.folders = []; this.batches = [];
      await this.persist();
      marker.phase = 'committed';
      await writeJsonAtomic(markerPath, marker);
    } catch (error) {
      await recoverClearOperation(this.rootDir);
      this.items = previousDocument.items; this.folders = previousDocument.folders; this.batches = previousDocument.batches;
      throw error;
    }
    try {
      await Promise.all([
        rm(path.join(this.rootDir, imageStage), { recursive: true, force: true }),
        rm(path.join(this.rootDir, thumbStage), { recursive: true, force: true }),
      ]);
      await removeIfPresent(markerPath);
    } catch {}
    return counts;
  }

  async persist() {
    await writeJsonAtomic(this.catalogPath, this.document());
  }
}

module.exports = {
  Catalog,
  VERSION,
  migrateVersion1,
  normalizeTags,
  recoverClearOperation,
  recoverRemoveOperation,
  validateDocument,
  validateItem,
};
