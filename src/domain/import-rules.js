function hammingDistance64(left, right) {
  if (!/^[0-9a-f]{16}$/i.test(left) || !/^[0-9a-f]{16}$/i.test(right)) return Infinity;
  let value = BigInt(`0x${left}`) ^ BigInt(`0x${right}`);
  let distance = 0;
  while (value) {
    distance += Number(value & 1n);
    value >>= 1n;
  }
  return distance;
}

function edgeFor(placement) {
  if (!placement) return null;
  const centerX = placement.x + placement.width / 2;
  const centerY = placement.y + placement.height / 2;
  if (centerY >= placement.pageHeight * 0.85) return 'top';
  if (centerY <= placement.pageHeight * 0.15) return 'bottom';
  if (centerX <= placement.pageWidth * 0.15) return 'left';
  if (centerX >= placement.pageWidth * 0.85) return 'right';
  return null;
}

function scopeMatches(scope, candidate) {
  if (!scope || scope.type === 'global') return true;
  return scope.type === 'source' && scope.source === candidate.source;
}

function ruleMatches(rule, candidate) {
  if (!rule?.enabled || !scopeMatches(rule.scope, candidate)) return false;
  if (Array.isArray(rule.kinds) && !rule.kinds.includes(candidate.kind)) return false;
  if ((rule.exceptions || []).includes(candidate.hash)) return false;
  if (rule.type === 'size') {
    const shortEdge = Math.min(candidate.width, candidate.height);
    const area = candidate.width * candidate.height;
    return shortEdge <= rule.parameters.maxShortEdge || area <= rule.parameters.maxArea;
  }
  if (rule.type === 'empty') {
    return Number.isFinite(candidate.contentCoverage)
      && candidate.contentCoverage <= rule.parameters.maxContentCoverage;
  }
  if (rule.type === 'decoration') {
    if (!candidate.perceptualHash) return false;
    const ratio = candidate.width / candidate.height;
    const ratioDelta = Math.abs(ratio - rule.parameters.aspectRatio) / rule.parameters.aspectRatio;
    if (ratioDelta > rule.parameters.aspectTolerance) return false;
    if (hammingDistance64(candidate.perceptualHash, rule.parameters.perceptualHash) > rule.parameters.maxHammingDistance) {
      return false;
    }
    return !rule.parameters.edge || edgeFor(candidate.pdfPlacement) === rule.parameters.edge;
  }
  return false;
}

function matchImportRules(rules, candidate) {
  return (rules || []).find((rule) => ruleMatches(rule, candidate)) || null;
}

module.exports = { edgeFor, hammingDistance64, matchImportRules, ruleMatches };
