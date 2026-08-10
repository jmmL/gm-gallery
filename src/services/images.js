const { createHash, randomUUID } = require('node:crypto');
const { readFile, rename, unlink, writeFile } = require('node:fs/promises');
const path = require('node:path');
const sharp = require('sharp');

function isDecorative(width, height) {
  return width < 128 || height < 128 || width * height < 40_000;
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
  try {
    await unlink(filePath);
  } catch (error) {
    if (error.code !== 'ENOENT') throw error;
  }
}

function emptySummary() {
  return { extracted: 0, duplicates: 0, decorative: 0, unsupported: 0 };
}

function countStatus(summary, status) {
  const field = status === 'duplicate' ? 'duplicates' : status;
  if (!Object.hasOwn(summary, field)) return false;
  summary[field] += 1;
  return true;
}

class ImageService {
  constructor(catalog, processor = sharp) {
    this.catalog = catalog;
    this.processor = processor;
  }

  async importPdfImage(image, meta) {
    const width = Number(image?.width);
    const height = Number(image?.height);
    if (!Number.isInteger(width) || !Number.isInteger(height)) return { status: 'unsupported' };
    if (isDecorative(width, height)) return { status: 'decorative' };
    const raw = decodedRawImage(image);
    if (!raw) return { status: 'unsupported' };
    const normalized = await this.processor(raw.data, {
      raw: { width: raw.width, height: raw.height, channels: raw.channels },
    }).png().toBuffer();
    return this.storeNormalized(normalized, meta);
  }

  async importLoose(paths, onProgress = () => {}) {
    const summary = emptySummary();
    for (let index = 0; index < paths.length; index += 1) {
      const filePath = paths[index];
      try {
        const pipeline = this.processor(await readFile(filePath), { animated: false }).rotate();
        const metadata = await pipeline.metadata();
        if (isDecorative(metadata.width || 0, metadata.height || 0)) {
          summary.decorative += 1;
        } else {
          const normalized = await pipeline.png().toBuffer();
          const result = await this.storeNormalized(normalized, {
            source: path.basename(filePath),
            page: 0,
            imageNumber: 0,
            title: path.basename(filePath, path.extname(filePath)),
          });
          if (!countStatus(summary, result.status)) summary.unsupported += 1;
        }
      } catch {
        summary.unsupported += 1;
      }
      onProgress({ index: index + 1, total: paths.length, summary: { ...summary } });
    }
    return summary;
  }

  async storeNormalized(normalized, meta) {
    const hash = createHash('sha256').update(normalized).digest('hex');
    if (this.catalog.hasHash(hash)) return { status: 'duplicate' };
    const imageMetadata = await this.processor(normalized).metadata();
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

    const item = {
      id,
      title: String(meta.title || '').trim() || 'Untitled image',
      source: String(meta.source || 'Imported image'),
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
    };

    try {
      const added = await this.catalog.add(item);
      if (!added) {
        await Promise.all([unlinkIfPresent(imagePath), unlinkIfPresent(thumbPath)]);
        return { status: 'duplicate' };
      }
      return { status: 'extracted', item };
    } catch (error) {
      await Promise.all([unlinkIfPresent(imagePath), unlinkIfPresent(thumbPath)]);
      throw error;
    }
  }
}

module.exports = { ImageService, countStatus, decodedRawImage, emptySummary, isDecorative, unpackOneBit };
