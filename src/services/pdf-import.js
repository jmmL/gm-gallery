const { readFile } = require('node:fs/promises');
const path = require('node:path');
const { MatrixStack } = require('../domain/matrix');
const { suggestTitle } = require('../domain/naming');
const { countStatus } = require('./images');

async function defaultPdfRuntime() {
  const pdfjs = await import('pdfjs-dist/legacy/build/pdf.mjs');
  const standardFontDataUrl = `${path.join(path.dirname(require.resolve('pdfjs-dist/package.json')), 'standard_fonts')}${path.sep}`;
  return { getDocument: pdfjs.getDocument, ops: pdfjs.OPS, standardFontDataUrl };
}

async function resolvePageObject(objects, id) {
  return new Promise((resolve, reject) => {
    let settled = false;
    const finish = (value) => {
      if (!settled) {
        settled = true;
        resolve(value);
      }
    };
    try {
      const immediate = objects.get(id, finish);
      if (immediate !== undefined && immediate !== null) finish(immediate);
    } catch (error) {
      reject(error);
    }
  });
}

function textItemsFrom(content) {
  return (content?.items || []).map((item) => ({
    str: item.str,
    x: Number(item.transform?.[4]) || 0,
    y: Number(item.transform?.[5]) || 0,
  }));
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
      }).promise),
      ops: this.ops || runtime.ops,
    };
  }

  async import(filePath, onProgress = () => {}) {
    const { pdfLoader, ops } = await this.runtime();
    const data = new Uint8Array(await this.readPdf(filePath));
    const document = await pdfLoader(data);
    const summary = { extracted: 0, duplicates: 0, decorative: 0, unsupported: 0, pageErrors: 0 };
    const source = path.basename(filePath);

    for (let pageNumber = 1; pageNumber <= document.numPages; pageNumber += 1) {
      try {
        const page = await document.getPage(pageNumber);
        const [operatorList, textContent] = await Promise.all([
          page.getOperatorList(),
          page.getTextContent(),
        ]);
        const textItems = textItemsFrom(textContent);
        const matrix = new MatrixStack();
        let imageNumber = 0;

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
            const image = operator === ops.paintImageXObject
              ? await resolvePageObject(page.objs, args[0])
              : args[0];
            if (!image) {
              summary.unsupported += 1;
              continue;
            }
            const bounds = matrix.imageBounds();
            const title = suggestTitle({
              textItems,
              imageBounds: bounds,
              documentName: source,
              pageNumber,
              imageNumber,
            });
            const result = await this.imageService.importPdfImage(image, {
              source,
              page: pageNumber,
              imageNumber,
              title,
              bounds,
            });
            if (!countStatus(summary, result.status)) summary.unsupported += 1;
          }
        }
      } catch {
        summary.pageErrors += 1;
      }
      onProgress({ page: pageNumber, pages: document.numPages, summary: { ...summary } });
    }
    return summary;
  }
}

module.exports = { PdfImporter, resolvePageObject, textItemsFrom };
