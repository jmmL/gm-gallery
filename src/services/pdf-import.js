const { readFile } = require('node:fs/promises');
const path = require('node:path');
const { MatrixStack } = require('../domain/matrix');
const {
  buildDocumentContexts,
  buildPageTextModel,
  figureBoundsFromStructTree,
  findRepeatedFurniture,
  inferPdfMetadata,
  matchFigureBounds,
} = require('../domain/metadata');
const { countStatus, emptySummary } = require('./images');

async function defaultPdfRuntime() {
  const pdfjs = await import('pdfjs-dist/legacy/build/pdf.mjs');
  const packageDir = path.dirname(require.resolve('pdfjs-dist/package.json'));
  return {
    getDocument: pdfjs.getDocument,
    ops: pdfjs.OPS,
    standardFontDataUrl: `${path.join(packageDir, 'standard_fonts')}${path.sep}`,
    cMapUrl: `${path.join(packageDir, 'cmaps')}${path.sep}`,
  };
}

async function resolvePageObject(objects, id) {
  return new Promise((resolve, reject) => {
    let settled = false;
    const finish = (value) => {
      if (!settled) { settled = true; resolve(value); }
    };
    try {
      const immediate = objects.get(id, finish);
      if (immediate !== undefined && immediate !== null) finish(immediate);
    } catch (error) { reject(error); }
  });
}

function textItemsFrom(content) {
  return (content?.items || []).map((item) => {
    const transform = item.transform || [];
    const fontSize = Math.hypot(Number(transform[2]) || 0, Number(transform[3]) || 0)
      || Math.hypot(Number(transform[0]) || 0, Number(transform[1]) || 0)
      || Number(item.height) || 10;
    return {
      str: item.str,
      x: Number(transform[4]) || 0,
      y: Number(transform[5]) || 0,
      width: Number(item.width) || String(item.str || '').length * fontSize * 0.55,
      height: Number(item.height) || fontSize,
      fontSize,
      fontName: item.fontName,
      hasEOL: item.hasEOL,
    };
  });
}

function dimensionsForPage(page) {
  if (Array.isArray(page?.view) && page.view.length >= 4) {
    return { width: Math.abs(page.view[2] - page.view[0]), height: Math.abs(page.view[3] - page.view[1]) };
  }
  try {
    const viewport = page.getViewport?.({ scale: 1 });
    if (viewport?.width && viewport?.height) return { width: viewport.width, height: viewport.height };
  } catch {}
  return { width: 1, height: 1 };
}

function isSignificantPlacement(bounds, dimensions) {
  if (!bounds || !dimensions) return false;
  const area = Math.max(0, bounds.width) * Math.max(0, bounds.height);
  const pageArea = Math.max(1, dimensions.width * dimensions.height);
  return bounds.width >= 12 && bounds.height >= 12 && area / pageArea >= 0.01;
}

class PdfImporter {
  constructor({ imageService, pdfLoader, ops, readPdf = readFile }) {
    this.imageService = imageService;
    this.pdfLoader = pdfLoader;
    this.ops = ops;
    this.readPdf = readPdf;
  }

  async runtime() {
    if (this.pdfLoader && this.ops) return { pdfLoader: this.pdfLoader, ops: this.ops };
    const runtime = await defaultPdfRuntime();
    return {
      pdfLoader: this.pdfLoader || (async (data) => runtime.getDocument({
        data,
        disableWorker: true,
        standardFontDataUrl: runtime.standardFontDataUrl,
        cMapUrl: runtime.cMapUrl,
        cMapPacked: true,
      }).promise),
      ops: this.ops || runtime.ops,
    };
  }

  async destination(source, options) {
    const catalog = this.imageService.catalog;
    if (!catalog?.ensureSourceFolder || !catalog?.createBatch) return { folderId: null, batchId: null };
    const name = path.basename(source, path.extname(source));
    const folder = await catalog.ensureSourceFolder(name, options.parentFolderId ?? null, `pdf:${source.toLowerCase()}`);
    const batch = await catalog.createBatch({ kind: 'pdf', source, folderId: folder.id });
    return { folderId: folder.id, batchId: batch.id };
  }

  async import(filePath, onProgress = () => {}, options = {}) {
    const { pdfLoader, ops } = await this.runtime();
    const data = new Uint8Array(await this.readPdf(filePath));
    const document = await pdfLoader(data);
    const summary = { ...emptySummary(), pageErrors: 0 };
    const source = path.basename(filePath);
    const destination = await this.destination(source, options);
    const pageModels = [];
    const failedPages = new Set();

    for (let pageNumber = 1; pageNumber <= document.numPages; pageNumber += 1) {
      try {
        const page = await document.getPage(pageNumber);
        const [content, structure] = await Promise.all([
          page.getTextContent(),
          typeof page.getStructTree === 'function' ? page.getStructTree().catch(() => null) : null,
        ]);
        pageModels[pageNumber] = buildPageTextModel(textItemsFrom(content), dimensionsForPage(page));
        pageModels[pageNumber].figureBounds = figureBoundsFromStructTree(structure);
      } catch {
        summary.pageErrors += 1;
        failedPages.add(pageNumber);
      }
      onProgress({ phase: 'analysing', page: pageNumber, pages: document.numPages, summary: { ...summary } });
    }
    const repeatedFurniture = findRepeatedFurniture(pageModels.filter(Boolean));
    const orderedPageModels = Array.from({ length: document.numPages }, (_, index) => (
      pageModels[index + 1] || { width: 1, height: 1, medianFontSize: 10, lines: [], figureBounds: [] }
    ));
    const documentContexts = buildDocumentContexts(orderedPageModels, repeatedFurniture);

    for (let pageNumber = 1; pageNumber <= document.numPages; pageNumber += 1) {
      if (!failedPages.has(pageNumber)) {
        try {
          const page = await document.getPage(pageNumber);
          const operatorList = await page.getOperatorList();
          const matrix = new MatrixStack();
          let imageNumber = 0;
          const imageOperations = [];
          for (let index = 0; index < operatorList.fnArray.length; index += 1) {
            const operator = operatorList.fnArray[index];
            const args = operatorList.argsArray[index] || [];
            if (operator === ops.save) {
              matrix.save();
            } else if (operator === ops.restore) {
              matrix.restore();
            } else if (operator === ops.transform) {
              matrix.transform(args);
            } else if (operator === ops.paintImageMaskXObject || operator === ops.paintSolidColorImageMask) {
              imageNumber += 1;
              summary.unsupported += 1;
            } else if (operator === ops.paintImageXObject || operator === ops.paintInlineImageXObject) {
              imageNumber += 1;
              imageOperations.push({ operator, args, imageNumber, bounds: matrix.imageBounds() });
            }
          }
          const dimensions = { width: pageModels[pageNumber].width, height: pageModels[pageNumber].height };
          const significantImageCount = imageOperations
            .filter(({ bounds }) => isSignificantPlacement(bounds, dimensions)).length || imageOperations.length;
          const context = documentContexts[pageNumber - 1] || { tags: [], inheritedContext: [] };
          for (const operation of imageOperations) {
            const objectId = operation.args[0];
            const image = operation.operator === ops.paintImageXObject
              ? await resolvePageObject(
                typeof objectId === 'string' && objectId.startsWith('g_') ? page.commonObjs : page.objs,
                objectId,
              )
              : objectId;
            if (!image) { summary.unsupported += 1; continue; }
            const bounds = operation.bounds;
            const classificationBounds = matchFigureBounds(bounds, pageModels[pageNumber].figureBounds) || bounds;
            const metadata = inferPdfMetadata({
              page: pageModels[pageNumber],
              imageBounds: classificationBounds,
              documentName: source,
              pageNumber,
              imageNumber: operation.imageNumber,
              repeatedFurniture,
              significantImageCount,
              contextTags: context.tags,
              inheritedContext: context.inheritedContext,
            });
            const result = await this.imageService.importPdfImage(image, {
              source,
              page: pageNumber,
              imageNumber: operation.imageNumber,
              ...metadata,
              bounds,
              pageDimensions: dimensions,
              folderId: destination.folderId,
              importBatchId: destination.batchId,
            });
            if (!countStatus(summary, result.status)) summary.unsupported += 1;
          }
        } catch {
          summary.pageErrors += 1;
        }
      }
      onProgress({ phase: 'extracting', page: pageNumber, pages: document.numPages, summary: { ...summary } });
    }
    return summary;
  }
}

module.exports = { PdfImporter, dimensionsForPage, resolvePageObject, textItemsFrom };
