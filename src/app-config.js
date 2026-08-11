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

function validateBackgroundMode(value) {
  const mode = value ?? 'original';
  if (!['original', 'transparent'].includes(mode)) throw new TypeError('invalid image background mode');
  return mode;
}

function buildAssetUrl(kind, filename, { backgroundMode = 'original' } = {}) {
  validateAssetParts(kind, filename);
  const base = `gm-image://${kind}/${encodeURIComponent(filename)}`;
  return validateBackgroundMode(backgroundMode) === 'transparent' ? `${base}?background=transparent` : base;
}

function resolveAssetRequestDetails(requestUrl, catalog) {
  const url = new URL(requestUrl);
  const kind = url.hostname;
  const filename = decodeURIComponent(url.pathname.replace(/^\//, ''));
  validateAssetParts(kind, filename);
  const backgroundMode = validateBackgroundMode(url.searchParams.get('background') || 'original');
  return { filePath: catalog.assetPath(kind, filename), backgroundMode };
}

function resolveAssetRequest(requestUrl, catalog) {
  return resolveAssetRequestDetails(requestUrl, catalog).filePath;
}

module.exports = {
  buildAssetUrl,
  controllerWindowOptions,
  resolveAssetRequest,
  resolveAssetRequestDetails,
  validateAssetParts,
  validateBackgroundMode,
};
