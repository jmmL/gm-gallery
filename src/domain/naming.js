const path = require('node:path');

function cleanDocumentName(documentName) {
  return path.basename(String(documentName || 'Document'), path.extname(String(documentName || '')));
}

function fallbackTitle(documentName, pageNumber, imageNumber) {
  return `${cleanDocumentName(documentName)} — page ${pageNumber} — image ${imageNumber}`;
}

function isUsefulText(value) {
  const text = String(value || '').replace(/\s+/g, ' ').trim();
  return text.length >= 3 && text.length <= 100 && !/^\d+[\s./-]*$/.test(text);
}

function distanceScore(textItem, imageBounds) {
  const imageX = imageBounds.x + imageBounds.width / 2;
  const imageY = imageBounds.y + imageBounds.height / 2;
  const x = Number(textItem.x) || 0;
  const y = Number(textItem.y) || 0;
  const distance = Math.hypot(x - imageX, y - imageY);
  const belowBonus = y <= imageBounds.y && imageBounds.y - y <= 80 ? 30 : 0;
  return distance - belowBonus;
}

function suggestTitle({ textItems, imageBounds, documentName, pageNumber, imageNumber }) {
  if (!imageBounds) return fallbackTitle(documentName, pageNumber, imageNumber);

  const candidates = (textItems || [])
    .filter((item) => isUsefulText(item.str))
    .map((item) => ({ item, score: distanceScore(item, imageBounds) }))
    .filter(({ score }) => score <= 600)
    .sort((left, right) => left.score - right.score);

  return candidates.length
    ? String(candidates[0].item.str).replace(/\s+/g, ' ').trim()
    : fallbackTitle(documentName, pageNumber, imageNumber);
}

module.exports = {
  fallbackTitle,
  isUsefulText,
  suggestTitle,
};
