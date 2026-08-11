function subscribe(on, removeListener, channel, callback) {
  if (typeof callback !== 'function') throw new TypeError('listener must be a function');
  const handler = (_event, payload) => callback(payload);
  on(channel, handler);
  return () => removeListener(channel, handler);
}

function createControllerApi(invoke, on, removeListener = () => {}) {
  return Object.freeze({
    getCatalog: () => invoke('catalog:get'),
    importPdf: (parentFolderId = null) => invoke('import:pdf', parentFolderId),
    addImages: (parentFolderId = null) => invoke('import:images', parentFolderId),
    present: (id) => invoke('presentation:present', id),
    rotate: (id) => invoke('presentation:rotate', id),
    blank: () => invoke('presentation:blank'),
    rename: (id, title) => invoke('catalog:rename', id, title),
    removeItem: (id, intent) => invoke('catalog:remove', id, intent),
    removeItems: (ids) => invoke('catalog:remove-many', ids),
    combineItems: (ids) => invoke('catalog:combine', ids),
    deleteItem: (id) => invoke('catalog:remove', id, { mode: 'remove-only' }),
    createFolder: (name, parentId = null) => invoke('folder:create', name, parentId),
    renameFolder: (id, name) => invoke('folder:rename', id, name),
    moveFolder: (id, parentId = null) => invoke('folder:move', id, parentId),
    deleteFolder: (id) => invoke('folder:delete', id),
    moveItems: (ids, folderId = null) => invoke('catalog:move-items', ids, folderId),
    setStarred: (ids, starred) => invoke('catalog:set-starred', ids, starred),
    setTags: (id, tags) => invoke('catalog:set-tags', id, tags),
    setImageBackground: (id, mode) => invoke('catalog:set-background', id, mode),
    markReviewed: (ids) => invoke('review:mark-reviewed', ids),
    keepHeld: (id) => invoke('review:keep-held', id),
    discardHeld: (id) => invoke('review:discard-held', id),
    clearLibrary: (confirmation) => invoke('catalog:clear', confirmation),
    updateRule: (id, changes) => invoke('rules:update', id, changes),
    deleteRule: (id) => invoke('rules:delete', id),
    resetImportLearning: () => invoke('rules:reset'),
    reopenAudience: () => invoke('audience:reopen'),
    onCatalog: (callback) => subscribe(on, removeListener, 'catalog:changed', callback),
    onImportProgress: (callback) => subscribe(on, removeListener, 'import:progress', callback),
    onNotice: (callback) => subscribe(on, removeListener, 'app:notice', callback),
  });
}

module.exports = { createControllerApi, subscribe };
