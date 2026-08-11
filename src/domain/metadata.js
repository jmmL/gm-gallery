const path = require('node:path');

function normalizeText(value) {
  return String(value || '').replace(/\s+/g, ' ').trim();
}

function normalizedKey(value) {
  return normalizeText(value).normalize('NFKD').replace(/[\u0300-\u036f]/g, '').toLowerCase();
}

function median(values) {
  if (!values.length) return 0;
  const sorted = [...values].sort((left, right) => left - right);
  const middle = Math.floor(sorted.length / 2);
  return sorted.length % 2 ? sorted[middle] : (sorted[middle - 1] + sorted[middle]) / 2;
}

function joinLineItems(items) {
  const ordered = [...items].sort((left, right) => left.x - right.x);
  let text = '';
  let right = null;
  for (const item of ordered) {
    const value = String(item.str || '');
    const gap = right === null ? 0 : item.x - right;
    const needsSpace = text && !/\s$/.test(text) && !/^\s/.test(value)
      && gap > Math.max(0.5, item.fontSize * 0.04);
    text += `${needsSpace ? ' ' : ''}${value}`;
    right = item.x + item.width;
  }
  return normalizeText(text);
}

function isBoldFont(fontName) {
  return /bold|black|heavy/i.test(String(fontName || ''));
}

function hasCompatibleTypography(group, item) {
  const groupSize = median(group.items.map((entry) => entry.fontSize));
  const sizeRatio = Math.max(groupSize, item.fontSize) / Math.max(1, Math.min(groupSize, item.fontSize));
  const groupBold = group.items.some((entry) => isBoldFont(entry.fontName));
  return sizeRatio <= 1.15 && groupBold === isBoldFont(item.fontName);
}

function belongsToSameLine(group, item) {
  const left = Math.min(...group.items.map((entry) => entry.x));
  const right = Math.max(...group.items.map((entry) => entry.x + entry.width));
  const gap = item.x > right
    ? item.x - right
    : left > item.x + item.width
      ? left - (item.x + item.width)
      : 0;
  return gap <= Math.max(24, item.fontSize * 1.5);
}

function buildPageTextModel(items, dimensions = {}) {
  const normalized = (items || []).map((item) => ({
    str: String(item.str || ''),
    x: Number(item.x) || 0,
    y: Number(item.y) || 0,
    width: Math.max(0, Number(item.width) || 0),
    height: Math.max(1, Number(item.height) || Number(item.fontSize) || 10),
    fontSize: Math.max(1, Number(item.fontSize) || Number(item.height) || 10),
    fontName: String(item.fontName || ''),
    hasEOL: Boolean(item.hasEOL),
  })).filter((item) => normalizeText(item.str));

  const groups = [];
  for (const item of [...normalized].sort((left, right) => right.y - left.y || left.x - right.x)) {
    const group = groups.find((candidate) => (
      Math.abs(candidate.y - item.y) <= Math.max(2, item.fontSize * 0.25)
      && hasCompatibleTypography(candidate, item)
      && belongsToSameLine(candidate, item)
    ));
    if (group) {
      group.items.push(item);
      group.y = (group.y * (group.items.length - 1) + item.y) / group.items.length;
    } else {
      groups.push({ y: item.y, items: [item] });
    }
  }

  const lines = groups.map(({ items: lineItems }) => {
    const x = Math.min(...lineItems.map((item) => item.x));
    const right = Math.max(...lineItems.map((item) => item.x + item.width));
    return {
      text: joinLineItems(lineItems),
      x,
      y: lineItems.reduce((total, item) => total + item.y, 0) / lineItems.length,
      width: Math.max(0, right - x),
      height: Math.max(...lineItems.map((item) => item.height)),
      fontSize: Math.max(...lineItems.map((item) => item.fontSize)),
      bold: lineItems.some((item) => isBoldFont(item.fontName)),
    };
  }).filter((line) => line.text);

  return {
    width: Math.max(1, Number(dimensions.width) || 1),
    height: Math.max(1, Number(dimensions.height) || 1),
    medianFontSize: median(lines.map((line) => line.fontSize)) || 10,
    lines,
  };
}

function findRepeatedFurniture(pages) {
  const counts = new Map();
  for (const page of pages || []) {
    const seen = new Set();
    for (const line of page.lines || []) {
      if (line.y > page.height * 0.88 || line.y < page.height * 0.12) {
        const key = normalizedKey(line.text);
        if (key) seen.add(key);
      }
    }
    for (const key of seen) counts.set(key, (counts.get(key) || 0) + 1);
  }
  return new Set([...counts].filter(([, count]) => count >= 3).map(([key]) => key));
}

function cleanDocumentName(documentName) {
  const value = String(documentName || 'Document');
  return path.basename(value, path.extname(value));
}

function fallbackTitle(documentName, pageNumber, imageNumber) {
  return `${cleanDocumentName(documentName)} — page ${pageNumber} — image ${imageNumber}`;
}

function horizontalOverlap(line, bounds) {
  const overlap = Math.max(0, Math.min(line.x + line.width, bounds.x + bounds.width) - Math.max(line.x, bounds.x));
  return overlap / Math.max(1, Math.min(line.width || 1, bounds.width || 1));
}

function isGenericSectionHeading(text) {
  return /^(?:part\s+(?:one|two|three|four|\d+)|traits?|encounters?|lairs?|attacks?|moves?|special|statistics?|description|behaviou?r|treasure)$/i.test(text);
}

function prominentHeadingLines(page, repeatedFurniture) {
  return (page.lines || []).filter((line) => {
    const text = normalizeText(line.text);
    return text.length >= 3
      && text.length <= 80
      && text.split(/\s+/).length <= 10
      && !/[.!?]$/.test(text)
      && !repeatedFurniture?.has(normalizedKey(text))
      && !isGenericSectionHeading(text)
      && (line.fontSize >= Math.max(13, page.medianFontSize * 1.35)
        || (line.bold && line.fontSize >= page.medianFontSize * 1.15));
  });
}

function dominantPageHeading(page, repeatedFurniture) {
  const candidates = prominentHeadingLines(page, repeatedFurniture)
    .filter((line) => line.fontSize >= Math.max(15, page.medianFontSize * 1.6));
  if (!candidates.length) return null;
  const largest = Math.max(...candidates.map((line) => line.fontSize));
  const top = candidates.filter((line) => Math.abs(line.fontSize - largest) <= 0.5);
  if (top.length !== 1) return null;
  return {
    value: normalizeText(top[0].text),
    kind: 'page-heading',
    reason: 'unique dominant page heading',
    score: 0.82,
  };
}

function soleVerticalBandHeading(page, imageBounds, repeatedFurniture) {
  const imageTop = imageBounds.y + imageBounds.height;
  const candidates = prominentHeadingLines(page, repeatedFurniture)
    .filter((line) => line.y >= imageBounds.y - 4 && line.y <= imageTop + 4);
  if (candidates.length !== 1) return null;
  return {
    value: normalizeText(candidates[0].text),
    kind: 'region-heading',
    reason: 'sole heading in image vertical band',
    score: 0.84,
  };
}

function confirmedContextTags(values) {
  return [...new Set((values || []).map(normalizeText).filter(Boolean))]
    .filter((value) => !/^part\s*(?:one|two|three|four|\d+)$/i.test(value))
    .filter((value) => value.length <= 40)
    .slice(0, 3);
}

function hasInterveningHeading(line, page, imageBounds) {
  return (page.lines || []).some((other) => (
    other !== line
    && other.y > line.y + 2
    && other.y + other.height <= imageBounds.y + 4
    && horizontalOverlap(other, imageBounds) >= 0.25
    && (other.bold || other.fontSize >= Math.max(page.medianFontSize * 1.15, line.fontSize * 1.1))
    && normalizeText(other.text).length >= 3
    && !/[.!?]$/.test(normalizeText(other.text))
  ));
}

function displayContextValue(value) {
  const text = normalizeText(value);
  if (/^\p{L}+$/u.test(text)) {
    return text.toLowerCase().replace(/^\p{L}/u, (letter) => letter.toUpperCase());
  }
  if (text && text === text.toUpperCase()) {
    return text.toLowerCase().replace(/\b\p{L}/gu, (letter) => letter.toUpperCase());
  }
  return text;
}

function namedContextParts(value) {
  let parts = normalizeText(value).split(/\s*[|•]\s*/).filter(Boolean)
    .map((part) => {
      const tokens = part.split(/\s+/);
      const singleLetters = tokens.filter((token) => /^\p{L}$/u.test(token)).length;
      return tokens.length >= 3 && singleLetters / tokens.length >= 0.6 ? tokens.join('') : part;
    });
  if (parts.length === 1) {
    const withoutPart = parts[0].replace(/^part\s*(?:one|two|three|four|\d+)\s*[-—–:]?\s*/i, '');
    parts = withoutPart ? [withoutPart] : parts;
  }
  return confirmedContextTags(parts.map(displayContextValue));
}

function buildDocumentContexts(pages, repeatedFurniture = new Set()) {
  const contexts = [];
  let sectionTags = [];
  let lastContentHeading = null;
  for (const page of pages || []) {
    const partHeading = (page.lines || []).find((line) => (
      /^part\s+(?:one|two|three|four|\d+)$/i.test(normalizeText(line.text))
      && line.fontSize >= 30
    ));
    if (partHeading) {
      sectionTags = confirmedContextTags((page.lines || [])
        .filter((line) => line !== partHeading && line.fontSize >= 30)
        .flatMap((line) => namedContextParts(line.text)));
      lastContentHeading = null;
    }

    const runningTags = confirmedContextTags((page.lines || [])
      .filter((line) => line.y > page.height * 0.95)
      .filter((line) => repeatedFurniture.has(normalizedKey(line.text)))
      .flatMap((line) => namedContextParts(line.text)));
    const tags = runningTags.length ? runningTags : sectionTags;
    contexts.push({
      tags,
      inheritedContext: lastContentHeading ? [lastContentHeading] : [],
    });

    const pageHeading = dominantPageHeading(page, repeatedFurniture);
    if (pageHeading && !/^part\s+/i.test(pageHeading.value)) lastContentHeading = pageHeading.value;
  }
  return contexts;
}

function figureBoundsFromStructTree(tree) {
  const figures = [];
  const visit = (node) => {
    if (!node || typeof node !== 'object') return;
    if (node.role === 'Figure' && Array.isArray(node.bbox) && node.bbox.length >= 4) {
      const [x1, y1, x2, y2] = node.bbox.map(Number);
      if ([x1, y1, x2, y2].every(Number.isFinite) && x2 > x1 && y2 > y1) {
        figures.push({ x: x1, y: y1, width: x2 - x1, height: y2 - y1 });
      }
    }
    for (const child of node.children || []) visit(child);
  };
  visit(tree);
  return figures;
}

function boundsIntersection(left, right) {
  const width = Math.max(0, Math.min(left.x + left.width, right.x + right.width) - Math.max(left.x, right.x));
  const height = Math.max(0, Math.min(left.y + left.height, right.y + right.height) - Math.max(left.y, right.y));
  return width * height;
}

function matchFigureBounds(imageBounds, figures) {
  if (!imageBounds || !(figures || []).length) return null;
  const imageArea = Math.max(1, imageBounds.width * imageBounds.height);
  const ranked = figures.map((figure) => {
    const intersection = boundsIntersection(imageBounds, figure);
    const figureArea = Math.max(1, figure.width * figure.height);
    const union = imageArea + figureArea - intersection;
    return { figure, score: intersection / Math.max(1, union) };
  }).sort((left, right) => right.score - left.score);
  return ranked[0]?.score >= 0.25 ? ranked[0].figure : null;
}

function candidateForLine(line, page, imageBounds, repeatedFurniture) {
  const text = normalizeText(line.text);
  const key = normalizedKey(text);
  if (!text || text.length < 3 || text.length > 120 || /^\d+[\s./-]*$/.test(text)) return null;
  if (repeatedFurniture?.has(key)) return null;

  const overlap = horizontalOverlap(line, imageBounds);
  const lineTop = line.y + line.height;
  const imageTop = imageBounds.y + imageBounds.height;
  const belowGap = lineTop <= imageBounds.y + 4 ? Math.max(0, imageBounds.y - lineTop) : Infinity;
  const aboveGap = line.y >= imageTop - 4 ? Math.max(0, line.y - imageTop) : Infinity;
  const headingLike = line.bold || line.fontSize >= page.medianFontSize * 1.15;
  const imageRight = imageBounds.x + imageBounds.width;
  const lineRight = line.x + line.width;
  const sideGap = line.x > imageRight
    ? line.x - imageRight
    : imageBounds.x > lineRight
      ? imageBounds.x - lineRight
      : Infinity;
  const topAlignment = Math.abs(lineTop - imageTop);
  let score = 0;
  let kind = 'nearby';
  let reason = 'nearby text';
  let blockedCaption = false;
  if (headingLike && sideGap <= Math.max(36, page.width * 0.07)
    && line.y >= imageBounds.y - 4 && line.y <= imageTop + 4) {
    score = topAlignment <= 40 ? 0.88 : Math.max(0.62, 0.82 - topAlignment / Math.max(1, imageBounds.height) * 0.3);
    kind = 'region-heading';
    reason = 'heading paired with image region';
  } else if (belowGap <= 60 && overlap >= 0.25) {
    score = 0.62 + (1 - belowGap / 60) * 0.12 + Math.min(1, overlap) * 0.08;
    const tightCaption = belowGap <= 6;
    blockedCaption = !headingLike && hasInterveningHeading(line, page, imageBounds);
    kind = headingLike && !tightCaption ? 'region-heading' : blockedCaption ? 'nearby' : 'caption';
    reason = headingLike && !tightCaption
      ? 'heading below image region'
      : blockedCaption ? 'text below a section boundary' : 'caption below image';
    if (headingLike && !tightCaption) score = Math.min(score, 0.55);
  } else if (aboveGap <= 90 && overlap >= 0.25) {
    score = 0.48 + (1 - aboveGap / 90) * 0.1 + Math.min(1, overlap) * 0.08;
    kind = 'region-heading';
    reason = 'heading above image';
  } else {
    return null;
  }

  const words = text.split(/\s+/);
  const rulesField = /^(?:usage|effect|resistances?|vulnerabilit(?:y|ies)|immunit(?:y|ies)|weakness(?:es)?|hit protection|hp|armou?r|damage|moves?|special|attacks?|description)\s*:/i.test(text);
  const rulesHeading = /^(?:(?:new|available)\s+moves?|\d+d\d+\s+moves?)$/i.test(text);
  const colonProse = !/^\d+\s*:/.test(text) && /^[^:]{1,32}:\s+\S+(?:\s+\S+){3,}/.test(text);
  const sentenceFragment = /[.!?]\s+[A-Z]/.test(text);
  const statLine = /^level\b.*\bac\b.*\bhp\b.*\bsaves?\b/i.test(text);
  const taxonomyLine = /^(?:tiny|small|medium|large|huge|gargantuan)\b.*—.*(?:sentient|intelligence).*—/i.test(text);
  const resemblesRules = rulesField || rulesHeading || colonProse || sentenceFragment || statLine || taxonomyLine;
  const genericSection = isGenericSectionHeading(text);
  if (genericSection) {
    score = Math.min(score, 0.45);
    kind = 'region-heading';
    reason = 'generic nearby section heading';
  }
  if (text.length <= 60) score += 0.08;
  if (words.length <= 8) score += 0.04;
  if (headingLike) score += 0.08;
  if (kind === 'region-heading' && !headingLike) score -= 0.25;
  if ((text.length > 70 || words.length > 10) && !headingLike) score -= 0.25;
  if (resemblesRules) {
    score -= 0.35;
    reason += '; resembles rules or body text';
  }
  if (/[.!?]$/.test(text)) score -= words.length >= 7 ? 0.35 : 0.25;
  if (/^[a-z]|-$/.test(text)) score -= 0.25;
  if (kind === 'caption' && !blockedCaption && !resemblesRules && !/[.!?]$/.test(text) && words.length <= 8) score = 0.95;
  if (reason === 'heading paired with image region' && !resemblesRules) {
    score = topAlignment <= 40
      ? 0.88
      : Math.max(0.62, 0.82 - topAlignment / Math.max(1, imageBounds.height) * 0.3);
  }
  if (genericSection) score = Math.min(score, 0.55);
  if (blockedCaption) score = Math.min(score, 0.55);

  return { value: text, kind, reason, score: Math.max(0, Math.min(1, score)) };
}

function inferPdfMetadata({
  page,
  imageBounds,
  documentName,
  pageNumber,
  imageNumber,
  repeatedFurniture = new Set(),
  significantImageCount = 1,
  contextTags = [],
  inheritedContext = [],
}) {
  const fallback = fallbackTitle(documentName, pageNumber, imageNumber);
  let tags = confirmedContextTags(contextTags);
  if (!page || !imageBounds) {
    return {
      title: fallback,
      titleOrigin: 'fallback',
      titleConfidence: 0,
      titleCandidates: [],
      tags,
      tagSuggestions: [],
      reviewState: 'needs-metadata',
    };
  }

  const pageHeading = significantImageCount === 1 ? dominantPageHeading(page, repeatedFurniture) : null;
  const bandHeading = soleVerticalBandHeading(page, imageBounds, repeatedFurniture);
  const titleCandidates = (page.lines || [])
    .map((line) => candidateForLine(line, page, imageBounds, repeatedFurniture))
    .filter(Boolean)
    .concat([bandHeading, pageHeading].filter(Boolean))
    .map((candidate) => (
      pageHeading && candidate.kind === 'region-heading'
        ? { ...candidate, score: Math.min(candidate.score, 0.78) }
        : candidate
    ))
    .sort((left, right) => right.score - left.score)
    .filter((candidate, index, candidates) => (
      candidates.findIndex((other) => normalizedKey(other.value) === normalizedKey(candidate.value)) === index
    ))
    .slice(0, 3);
  const best = titleCandidates[0];
  const ambiguousMultiEntry = significantImageCount === 1
    && best?.kind !== 'caption'
    && !pageHeading
    && prominentHeadingLines(page, repeatedFurniture).length >= 3;
  const confident = Boolean(best && best.score >= 0.72 && !ambiguousMultiEntry);
  if (best && best.kind !== 'page-heading' && pageHeading && pageHeading.value !== best.value) {
    tags = confirmedContextTags([...tags, pageHeading.value]);
  }
  const tagSuggestions = [...new Set((confident ? [] : (inheritedContext || []))
    .map(normalizeText)
    .filter(Boolean)
    .filter((text) => !tags.includes(text))
    .filter((text) => text !== best?.value))].slice(0, 3);

  return {
    title: confident ? best.value : fallback,
    titleOrigin: confident ? best.kind : 'fallback',
    titleConfidence: best?.score || 0,
    titleCandidates,
    tags,
    tagSuggestions,
    reviewState: confident ? 'reviewed' : 'needs-metadata',
  };
}

function cleanLooseTitle(filePath) {
  const original = path.basename(String(filePath || ''), path.extname(String(filePath || '')));
  const tokens = original
    .replace(/[_-]+/g, ' ')
    .replace(/[()[\]]/g, ' ')
    .split(/\s+/)
    .filter(Boolean)
    .filter((token) => !/^(?:copy|final|v\d+|\d+x\d+|[0-9a-f]{8,})$/i.test(token));
  let title = normalizeText(tokens.join(' ')) || 'Untitled image';
  if (title === title.toLowerCase() || title === title.toUpperCase()) {
    title = title.toLowerCase().replace(/\b\p{L}/gu, (letter) => letter.toUpperCase());
  }
  return title;
}

module.exports = {
  buildDocumentContexts,
  buildPageTextModel,
  cleanLooseTitle,
  findRepeatedFurniture,
  figureBoundsFromStructTree,
  inferPdfMetadata,
  matchFigureBounds,
  normalizedKey,
};
