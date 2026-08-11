const { createHash, randomUUID } = require('node:crypto');
const { readFile, rename, unlink, writeFile } = require('node:fs/promises');
const path = require('node:path');
const sharp = require('sharp');
const { cleanLooseTitle } = require('../domain/metadata');

function isDecorative(width, height) {
  return width < 128 || height < 128 || width * height < 40_000;
}

function isTooTiny(width, height) {
  return width < 16 || height < 16 || width * height < 256;
}

function unpackOneBit(data, width, height) {
  const rowBytes = Math.ceil(width / 8);
  const output = Buffer.alloc(width * height);
  for (let y = 0; y < height; y += 1) {
    for (let x = 0; x < width; x += 1) {
      const byte = data[y * rowBytes + Math.floor(x / 8)];
      output[y * width + x] = byte & (1 << (7 - (x % 8))) ? 255 : 0;
    }
  }
  return output;
}

function decodedRawImage(image) {
  const width = Number(image?.width);
  const height = Number(image?.height);
  if (!Number.isInteger(width) || !Number.isInteger(height) || !image?.data) return null;
  const data = Buffer.from(image.data);
  const pixels = width * height;
  if (data.length === pixels * 4) return { data, width, height, channels: 4 };
  if (data.length === pixels * 3) return { data, width, height, channels: 3 };
  if (data.length === pixels) return { data, width, height, channels: 1 };
  if (data.length === Math.ceil(width / 8) * height) {
    return { data: unpackOneBit(data, width, height), width, height, channels: 1 };
  }
  return null;
}

async function unlinkIfPresent(filePath) {
  try { await unlink(filePath); } catch (error) { if (error.code !== 'ENOENT') throw error; }
}

function emptySummary() {
  return { added: 0, needsReview: 0, held: 0, duplicates: 0, unsupported: 0 };
}

function countStatus(summary, status) {
  const field = status === 'duplicate' ? 'duplicates' : status;
  if (!Object.hasOwn(summary, field)) return false;
  summary[field] += 1;
  return true;
}

async function perceptualHash(image, processor = sharp) {
  const pixels = await processor(image)
    .resize({ width: 9, height: 8, fit: 'fill' })
    .greyscale()
    .raw()
    .toBuffer();
  let value = 0n;
  for (let y = 0; y < 8; y += 1) {
    for (let x = 0; x < 8; x += 1) {
      value <<= 1n;
      if (pixels[y * 9 + x] > pixels[y * 9 + x + 1]) value |= 1n;
    }
  }
  return value.toString(16).padStart(16, '0');
}

async function contentCoverage(image, processor = sharp) {
  const { data, info } = await processor(image)
    .resize({ width: 128, height: 128, fit: 'inside', withoutEnlargement: true })
    .ensureAlpha()
    .raw()
    .toBuffer({ resolveWithObject: true });
  const pixels = info.width * info.height;
  if (!pixels) return 0;
  const buckets = new Map();
  for (let offset = 0; offset < data.length; offset += 4) {
    const key = `${data[offset] >> 5},${data[offset + 1] >> 5},${data[offset + 2] >> 5},${data[offset + 3] >> 5}`;
    buckets.set(key, (buckets.get(key) || 0) + 1);
  }
  const [dominant] = [...buckets].sort((left, right) => right[1] - left[1])[0];
  const background = dominant.split(',').map((value) => Number(value) * 32 + 16);
  let meaningful = 0;
  for (let offset = 0; offset < data.length; offset += 4) {
    const alphaDiff = Math.abs(data[offset + 3] - background[3]);
    const visible = Math.max(data[offset + 3], background[3]) > 24;
    const colourDiff = Math.max(
      Math.abs(data[offset] - background[0]),
      Math.abs(data[offset + 1] - background[1]),
      Math.abs(data[offset + 2] - background[2]),
    );
    if (alphaDiff > 24 || (visible && colourDiff > 24)) meaningful += 1;
  }
  return meaningful / pixels;
}

function isEdgeBackgroundPixel(data, offset) {
  if (data[offset + 3] <= 16) return true;
  const minimum = Math.min(data[offset], data[offset + 1], data[offset + 2]);
  const maximum = Math.max(data[offset], data[offset + 1], data[offset + 2]);
  return minimum >= 235 && maximum - minimum <= 20;
}

async function removeEdgeConnectedWhite(image, processor = sharp) {
  const { data, info } = await processor(image)
    .ensureAlpha()
    .raw()
    .toBuffer({ resolveWithObject: true });
  const { width, height } = info;
  const pixelCount = width * height;
  const visited = new Uint8Array(pixelCount);
  const queue = new Uint32Array(pixelCount);
  let head = 0;
  let tail = 0;

  const forEachNeighbour = (index, callback) => {
    const x = index % width;
    const y = Math.floor(index / width);
    for (let dy = -1; dy <= 1; dy += 1) {
      for (let dx = -1; dx <= 1; dx += 1) {
        if ((!dx && !dy) || x + dx < 0 || y + dy < 0 || x + dx >= width || y + dy >= height) continue;
        callback((y + dy) * width + x + dx);
      }
    }
  };

  const enqueue = (index) => {
    if (visited[index] || !isEdgeBackgroundPixel(data, index * 4)) return;
    visited[index] = 1;
    queue[tail] = index;
    tail += 1;
  };

  for (let x = 0; x < width; x += 1) {
    enqueue(x);
    enqueue((height - 1) * width + x);
  }
  for (let y = 1; y < height - 1; y += 1) {
    enqueue(y * width);
    enqueue(y * width + width - 1);
  }

  while (head < tail) {
    const index = queue[head];
    head += 1;
    data[index * 4 + 3] = 0;
    forEachNeighbour(index, enqueue);
  }

  const backgroundCount = tail;
  const fringeDistance = new Uint8Array(pixelCount);
  const enqueueFringe = (index, distance) => {
    if (visited[index] || fringeDistance[index]) return;
    fringeDistance[index] = distance;
    queue[tail] = index;
    tail += 1;
  };
  for (let index = 0; index < backgroundCount; index += 1) {
    forEachNeighbour(queue[index], (neighbour) => enqueueFringe(neighbour, 1));
  }

  head = backgroundCount;
  while (head < tail) {
    const index = queue[head];
    head += 1;
    const distance = fringeDistance[index];
    const offset = index * 4;
    const minimum = Math.min(data[offset], data[offset + 1], data[offset + 2]);
    if (minimum < 64) continue;

    const matteAlpha = 1 - minimum / 255;
    if (matteAlpha <= 0) {
      data.fill(0, offset, offset + 4);
    } else {
      const whiteContribution = 255 * (1 - matteAlpha);
      for (let channel = 0; channel < 3; channel += 1) {
        data[offset + channel] = Math.max(0, Math.min(255, Math.round(
          (data[offset + channel] - whiteContribution) / matteAlpha,
        )));
      }
      data[offset + 3] = Math.round(data[offset + 3] * matteAlpha);
    }

    if (distance < 3) {
      forEachNeighbour(index, (neighbour) => enqueueFringe(neighbour, distance + 1));
    }
  }

  return processor(data, { raw: { width, height, channels: 4 } }).png().toBuffer();
}

function pdfPlacement(meta) {
  if (!meta.bounds || !meta.pageDimensions) return null;
  return {
    x: meta.bounds.x,
    y: meta.bounds.y,
    width: meta.bounds.width,
    height: meta.bounds.height,
    pageWidth: meta.pageDimensions.width,
    pageHeight: meta.pageDimensions.height,
  };
}

function looseBatchName(paths) {
  const directories = [...new Set(paths.map((filePath) => path.dirname(filePath)))];
  if (directories.length === 1) return { name: path.basename(directories[0]) || 'Loose images', sourceKey: `loose:${directories[0]}` };
  const stamp = new Date().toISOString().slice(0, 10);
  return { name: `Loose images — ${stamp}`, sourceKey: `loose-batch:${Date.now()}` };
}

class ImageService {
  constructor(catalog, processor = sharp, ruleStore = null) {
    this.catalog = catalog;
    this.processor = processor;
    this.ruleStore = ruleStore;
  }

  async ensurePerceptualHash(id) {
    const item = this.catalog.find(id);
    if (item.perceptualHash) return { ...item };
    const managedImage = await readFile(this.catalog.assetPath('images', item.imageFile));
    const hash = await perceptualHash(managedImage, this.processor);
    return this.catalog.setPerceptualHash(id, hash);
  }

  async ensureContentCoverage(id) {
    const item = this.catalog.find(id);
    if (item.contentCoverage !== null && item.contentCoverage !== undefined) return { ...item };
    const managedImage = await readFile(this.catalog.assetPath('images', item.imageFile));
    const coverage = await contentCoverage(managedImage, this.processor);
    return this.catalog.setContentCoverage(id, coverage);
  }

  async importPdfImage(image, meta) {
    const width = Number(image?.width);
    const height = Number(image?.height);
    if (!Number.isInteger(width) || !Number.isInteger(height) || isTooTiny(width, height)) return { status: 'unsupported' };
    const raw = decodedRawImage(image);
    if (!raw) return { status: 'unsupported' };
    const normalized = await this.processor(raw.data, {
      raw: { width: raw.width, height: raw.height, channels: raw.channels },
    }).png().toBuffer();
    return this.storeNormalized(normalized, { ...meta, kind: 'pdf' });
  }

  async importLoose(paths, onProgress = () => {}, options = {}) {
    const summary = emptySummary();
    if (!paths.length) return summary;
    const destination = looseBatchName(paths);
    const folder = await this.catalog.ensureSourceFolder(
      destination.name,
      options.parentFolderId ?? null,
      destination.sourceKey,
    );
    const batch = await this.catalog.createBatch({ kind: 'loose', source: destination.name, folderId: folder.id });
    for (let index = 0; index < paths.length; index += 1) {
      const filePath = paths[index];
      try {
        const pipeline = this.processor(await readFile(filePath), { animated: false }).rotate();
        const metadata = await pipeline.metadata();
        if (isTooTiny(metadata.width || 0, metadata.height || 0)) {
          summary.unsupported += 1;
        } else {
          const normalized = await pipeline.png().toBuffer();
          const result = await this.storeNormalized(normalized, {
            kind: 'loose',
            source: path.basename(filePath),
            page: 0,
            imageNumber: 0,
            title: cleanLooseTitle(filePath),
            titleOrigin: 'filename',
            titleConfidence: 1,
            titleCandidates: [],
            tagSuggestions: [],
            reviewState: 'reviewed',
            folderId: folder.id,
            importBatchId: batch.id,
          });
          if (!countStatus(summary, result.status)) summary.unsupported += 1;
        }
      } catch {
        summary.unsupported += 1;
      }
      onProgress({ phase: 'extracting', index: index + 1, total: paths.length, summary: { ...summary } });
    }
    return summary;
  }

  async combineManaged(ids) {
    if (!Array.isArray(ids) || ids.length < 2) throw new TypeError('at least two images are required');
    const items = ids.map((id) => this.catalog.find(id));
    if (items.some((item) => item.state !== 'active')) throw new TypeError('only active images can be combined');
    const images = [];
    for (const item of items) {
      const managedImage = await readFile(this.catalog.assetPath('images', item.imageFile));
      const source = item.backgroundMode === 'transparent'
        ? await removeEdgeConnectedWhite(managedImage, this.processor)
        : managedImage;
      const { data, info } = await this.processor(source)
        .rotate(item.rotation || 0)
        .ensureAlpha()
        .png()
        .toBuffer({ resolveWithObject: true });
      images.push({ data, width: info.width, height: info.height });
    }
    const width = images.reduce((sum, image) => sum + image.width, 0);
    const height = Math.max(...images.map((image) => image.height));
    let left = 0;
    const composite = images.map((image) => {
      const placement = { input: image.data, left, top: Math.floor((height - image.height) / 2) };
      left += image.width;
      return placement;
    });
    const combined = await this.processor({
      create: { width, height, channels: 4, background: { r: 0, g: 0, b: 0, alpha: 0 } },
    }).composite(composite).png().toBuffer();
    const commonFolderId = items.every((item) => item.folderId === items[0].folderId)
      ? items[0].folderId : null;
    return this.storeNormalized(combined, {
      kind: 'combined',
      source: `Combined from ${items.length} images`,
      page: 0,
      imageNumber: 0,
      title: `${items[0].title.slice(0, 189)} — combined`,
      titleOrigin: 'manual',
      titleConfidence: 1,
      titleCandidates: [],
      tags: items.flatMap((item) => item.tags || []),
      tagSuggestions: [],
      reviewState: 'reviewed',
      folderId: commonFolderId,
      importBatchId: null,
    }, { skipRules: true });
  }

  async storeNormalized(normalized, meta, options = {}) {
    const hash = createHash('sha256').update(normalized).digest('hex');
    if (this.catalog.hasHash(hash)) return { status: 'duplicate' };
    const imageMetadata = await this.processor(normalized).metadata();
    const visualHash = await perceptualHash(normalized, this.processor);
    const coverage = await contentCoverage(normalized, this.processor);
    const placement = pdfPlacement(meta);
    const candidate = {
      kind: meta.kind || 'loose',
      source: String(meta.source || 'Imported image'),
      width: imageMetadata.width,
      height: imageMetadata.height,
      hash,
      perceptualHash: visualHash,
      contentCoverage: coverage,
      pdfPlacement: placement,
    };
    const matchedRule = !options.skipRules && this.ruleStore ? await this.ruleStore.match(candidate) : null;
    const id = randomUUID();
    const filename = `${id}.png`;
    const imagePath = this.catalog.assetPath('images', filename);
    const thumbPath = this.catalog.assetPath('thumbs', filename);
    const imageTemp = `${imagePath}.tmp`;
    const thumbTemp = `${thumbPath}.tmp`;
    const thumbnail = await this.processor(normalized)
      .resize({ width: 480, height: 480, fit: 'inside', withoutEnlargement: true })
      .png()
      .toBuffer();

    await writeFile(imageTemp, normalized);
    await writeFile(thumbTemp, thumbnail);
    await rename(imageTemp, imagePath);
    await rename(thumbTemp, thumbPath);

    const held = Boolean(matchedRule);
    const item = {
      id,
      title: String(meta.title || '').trim() || 'Untitled image',
      source: String(meta.source || 'Imported image'),
      sourceKind: meta.kind || 'loose',
      page: Number.isInteger(meta.page) ? meta.page : 0,
      imageNumber: Number.isInteger(meta.imageNumber) ? meta.imageNumber : 0,
      imageFile: filename,
      thumbFile: filename,
      width: imageMetadata.width,
      height: imageMetadata.height,
      hash,
      mime: 'image/png',
      rotation: 0,
      createdAt: new Date().toISOString(),
      folderId: held ? null : (meta.folderId ?? null),
      starred: false,
      tags: meta.tags || [],
      tagSuggestions: meta.tagSuggestions || [],
      titleOrigin: meta.titleOrigin || 'filename',
      titleConfidence: meta.titleConfidence ?? null,
      titleCandidates: meta.titleCandidates || [],
      reviewState: meta.reviewState || 'reviewed',
      state: held ? 'held' : 'active',
      heldByRuleId: matchedRule?.id || null,
      intendedFolderId: held ? (meta.folderId ?? null) : null,
      importBatchId: meta.importBatchId ?? null,
      perceptualHash: visualHash,
      contentCoverage: coverage,
      pdfPlacement: placement,
    };

    try {
      const added = await this.catalog.add(item);
      if (!added) {
        await Promise.all([unlinkIfPresent(imagePath), unlinkIfPresent(thumbPath)]);
        return { status: 'duplicate' };
      }
      const status = held ? 'held' : item.reviewState === 'needs-metadata' ? 'needsReview' : 'added';
      return { status, item, rule: matchedRule };
    } catch (error) {
      await Promise.all([unlinkIfPresent(imagePath), unlinkIfPresent(thumbPath)]);
      throw error;
    }
  }
}

module.exports = {
  ImageService,
  countStatus,
  contentCoverage,
  decodedRawImage,
  emptySummary,
  isDecorative,
  isTooTiny,
  perceptualHash,
  removeEdgeConnectedWhite,
  unpackOneBit,
};
