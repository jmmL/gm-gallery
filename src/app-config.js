const path = require('node:path');

function controllerWindowOptions(preload) {
  return {
    title: 'GM Gallery',
    width: 1280,
    height: 820,
    minWidth: 900,
    minHeight: 620,
    show: false,
    backgroundColor: '#11171a',
    autoHideMenuBar: true,
    webPreferences: {
      preload,
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
    },
  };
}

function validateAssetParts(kind, filename) {
  if (!['images', 'thumbs'].includes(kind)) throw new TypeError('invalid managed asset kind');
  if (!filename || path.basename(filename) !== filename || filename.includes('/') || filename.includes('\\')) {
    throw new TypeError('invalid managed asset filename');
  }
}

function buildAssetUrl(kind, filename) {
  validateAssetParts(kind, filename);
  return `gm-image://${kind}/${encodeURIComponent(filename)}`;
}

function resolveAssetRequest(requestUrl, catalog) {
  const url = new URL(requestUrl);
  const kind = url.hostname;
  const filename = decodeURIComponent(url.pathname.replace(/^\//, ''));
  validateAssetParts(kind, filename);
  return catalog.assetPath(kind, filename);
}

module.exports = { buildAssetUrl, controllerWindowOptions, resolveAssetRequest, validateAssetParts };
