const { readFile } = require('node:fs/promises');
const { resolveAssetRequestDetails } = require('../app-config');
const { removeEdgeConnectedWhite } = require('./images');

async function readManagedAsset(requestUrl, catalog, { readAsset = readFile, processor } = {}) {
  const { filePath, backgroundMode } = resolveAssetRequestDetails(requestUrl, catalog);
  const bytes = await readAsset(filePath);
  return backgroundMode === 'transparent'
    ? removeEdgeConnectedWhite(bytes, processor)
    : bytes;
}

module.exports = { readManagedAsset };
