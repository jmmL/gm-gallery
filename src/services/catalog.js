const { mkdir, open, readFile, rename, unlink } = require('node:fs/promises');
const path = require('node:path');
const { normalizeRotation } = require('../domain/presentation');

const VERSION = 1;
const ROTATIONS = new Set([0, 90, 180, 270]);

function requireString(item, field) {
  if (typeof item[field] !== 'string' || !item[field].trim()) {
    throw new TypeError(`${field} must be a non-empty string`);
  }
}

function validateItem(item) {
  if (!item || typeof item !== 'object' || Array.isArray(item)) {
    throw new TypeError('catalog item must be an object');
  }
  for (const field of ['id', 'title', 'source', 'imageFile', 'thumbFile', 'hash', 'mime', 'createdAt']) {
    requireString(item, field);
  }
  if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(item.id)) {
    throw new TypeError('id must be a UUID');
  }
  if (!/^[0-9a-f]{64}$/i.test(item.hash)) throw new TypeError('hash must be SHA-256');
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
  return { ...item };
}

function validateDocument(value) {
  if (!value || value.version !== VERSION || !Array.isArray(value.items)) {
    throw new TypeError('unsupported or malformed catalog');
  }
  const items = value.items.map(validateItem);
  const ids = new Set();
  for (const item of items) {
    if (ids.has(item.id)) throw new TypeError('duplicate catalog id');
    ids.add(item.id);
  }
  return items;
}

async function removeIfPresent(filePath) {
  try {
    await unlink(filePath);
  } catch (error) {
    if (error.code !== 'ENOENT') throw error;
  }
}

class Catalog {
  constructor(rootDir, items = [], warning = null) {
    this.rootDir = rootDir;
    this.items = items;
    this.warning = warning;
    this.catalogPath = path.join(rootDir, 'catalog.json');
    this.tempPath = path.join(rootDir, 'catalog.json.tmp');
  }

  static async open(rootDir) {
    await mkdir(path.join(rootDir, 'images'), { recursive: true });
    await mkdir(path.join(rootDir, 'thumbs'), { recursive: true });
    const catalogPath = path.join(rootDir, 'catalog.json');
    try {
      const parsed = JSON.parse(await readFile(catalogPath, 'utf8'));
      return new Catalog(rootDir, validateDocument(parsed));
    } catch (error) {
      if (error.code === 'ENOENT') return new Catalog(rootDir);

      const stamp = new Date().toISOString().replace(/[:.]/g, '-');
      const quarantine = path.join(rootDir, `catalog.corrupt-${stamp}.json`);
      await rename(catalogPath, quarantine);
      return new Catalog(
        rootDir,
        [],
        `The previous catalog was invalid and has been preserved as ${path.basename(quarantine)}.`,
      );
    }
  }

  list() {
    return this.items.map((item) => ({ ...item }));
  }

  hasHash(hash) {
    return this.items.some((item) => item.hash === hash);
  }

  assetPath(kind, filename) {
    if (!['images', 'thumbs'].includes(kind)) throw new TypeError('invalid asset kind');
    if (path.basename(filename) !== filename) throw new TypeError('invalid asset filename');
    return path.join(this.rootDir, kind, filename);
  }

  async add(item) {
    const checked = validateItem(item);
    if (this.hasHash(checked.hash)) return false;
    this.items.push(checked);
    try {
      await this.persist();
      return true;
    } catch (error) {
      this.items.pop();
      throw error;
    }
  }

  async rename(id, title) {
    const cleanTitle = String(title || '').replace(/\s+/g, ' ').trim();
    if (!cleanTitle || cleanTitle.length > 200) throw new TypeError('title must be 1–200 characters');
    const item = this.find(id);
    const previous = item.title;
    item.title = cleanTitle;
    try {
      await this.persist();
      return { ...item };
    } catch (error) {
      item.title = previous;
      throw error;
    }
  }

  async rotate(id) {
    const item = this.find(id);
    const previous = item.rotation;
    item.rotation = normalizeRotation(item.rotation + 90);
    try {
      await this.persist();
      return { ...item };
    } catch (error) {
      item.rotation = previous;
      throw error;
    }
  }

  async remove(id) {
    const index = this.items.findIndex((item) => item.id === id);
    if (index === -1) return false;
    const [item] = this.items.splice(index, 1);
    try {
      await this.persist();
    } catch (error) {
      this.items.splice(index, 0, item);
      throw error;
    }
    await Promise.all([
      removeIfPresent(this.assetPath('images', item.imageFile)),
      removeIfPresent(this.assetPath('thumbs', item.thumbFile)),
    ]);
    return true;
  }

  find(id) {
    const item = this.items.find((candidate) => candidate.id === id);
    if (!item) throw new Error('catalog item not found');
    return item;
  }

  async persist() {
    const content = `${JSON.stringify({ version: VERSION, items: this.items }, null, 2)}\n`;
    const handle = await open(this.tempPath, 'w');
    try {
      await handle.writeFile(content, 'utf8');
      await handle.sync();
    } finally {
      await handle.close();
    }
    await rename(this.tempPath, this.catalogPath);
  }
}

module.exports = { Catalog, VERSION, validateDocument, validateItem };
