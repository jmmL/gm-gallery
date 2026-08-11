const { edgeFor } = require('./domain/import-rules');
const { validateBackgroundMode } = require('./app-config');

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

function validateId(value) {
  const id = String(value || '');
  if (!UUID.test(id)) throw new TypeError('invalid item identifier');
  return id;
}

function validateOptionalId(value) {
  return value === null || value === undefined ? null : validateId(value);
}

function validateIds(values) {
  if (!Array.isArray(values) || !values.length || values.length > 10_000) throw new TypeError('one or more item identifiers are required');
  return [...new Set(values.map(validateId))];
}

function validateTitle(value) {
  const title = String(value || '').replace(/\s+/g, ' ').trim();
  if (!title || title.length > 200) throw new TypeError('title must be 1–200 characters');
  return title;
}

function validateFolderName(value) {
  const name = String(value || '').replace(/\s+/g, ' ').trim();
  if (!name || name.length > 80) throw new TypeError('folder name must be 1–80 characters');
  return name;
}

function decorateItem(catalog, assetUrl, item) {
  const options = { backgroundMode: item.backgroundMode };
  return {
    ...item,
    folderPath: item.folderId ? catalog.folderPath(item.folderId) : '',
    imageUrl: assetUrl('images', item.imageFile, options),
    thumbUrl: assetUrl('thumbs', item.thumbFile, options),
  };
}

function serializeCatalog(catalog, assetUrl, ruleStore = null, importing = false) {
  const warnings = [catalog.warning, ruleStore?.warning].filter(Boolean);
  const items = catalog.list().map((item) => decorateItem(catalog, assetUrl, item));
  return {
    warning: warnings.join(' '),
    items,
    folders: catalog.listFolders(),
    batches: catalog.listBatches(),
    rules: ruleStore?.list() || [],
    importing: Boolean(importing),
    counts: {
      images: items.length,
      active: items.filter((item) => item.state === 'active').length,
      held: items.filter((item) => item.state === 'held').length,
      folders: catalog.listFolders().length,
    },
  };
}

function validateRemovalIntent(value) {
  if (!value || !['remove-only', 'remove-and-learn'].includes(value.mode)) throw new TypeError('invalid removal intent');
  if (value.mode === 'remove-only') return { mode: value.mode };
  if (!['size', 'empty', 'decoration'].includes(value.ruleType)) throw new TypeError('invalid learned rule type');
  const scope = value.scope?.type === 'source'
    ? { type: 'source', source: String(value.scope.source || '') }
    : { type: 'global' };
  return { mode: value.mode, ruleType: value.ruleType, scope, parameters: value.parameters || {} };
}

function learnedRuleFor(item, intent) {
  const kind = item.sourceKind || (item.page ? 'pdf' : 'loose');
  const scope = intent.scope.type === 'source' ? { type: 'source', source: intent.scope.source || item.source } : { type: 'global' };
  if (intent.ruleType === 'size') {
    const maxShortEdge = Number(intent.parameters.maxShortEdge ?? Math.min(item.width, item.height));
    const maxArea = Number(intent.parameters.maxArea ?? item.width * item.height);
    if (!Number.isInteger(maxShortEdge) || maxShortEdge < 1 || !Number.isInteger(maxArea) || maxArea < 1) {
      throw new TypeError('invalid learned size thresholds');
    }
    return {
      name: `Small images up to ${maxShortEdge}px`,
      type: 'size', enabled: true, scope, kinds: [kind], parameters: { maxShortEdge, maxArea },
    };
  }
  if (intent.ruleType === 'empty') {
    const maxContentCoverage = Number(intent.parameters.maxContentCoverage ?? item.contentCoverage);
    if (!Number.isFinite(maxContentCoverage) || maxContentCoverage < 0 || maxContentCoverage > 1) {
      throw new TypeError('invalid learned content coverage threshold');
    }
    const percentage = Math.round(maxContentCoverage * 1000) / 10;
    return {
      name: `Empty images up to ${percentage}% content`,
      type: 'empty', enabled: true, scope, kinds: [kind], parameters: { maxContentCoverage },
    };
  }
  if (!item.perceptualHash) throw new TypeError('this image has no visual fingerprint');
  const maxHammingDistance = Number(intent.parameters.maxHammingDistance ?? 8);
  const aspectTolerance = Number(intent.parameters.aspectTolerance ?? 0.1);
  if (!Number.isInteger(maxHammingDistance) || maxHammingDistance < 0 || maxHammingDistance > 64
    || !Number.isFinite(aspectTolerance) || aspectTolerance < 0 || aspectTolerance > 1) {
    throw new TypeError('invalid learned decoration thresholds');
  }
  return {
    name: `Decorations like ${item.title}`.slice(0, 100),
    type: 'decoration', enabled: true, scope, kinds: [kind],
    parameters: {
      perceptualHash: item.perceptualHash,
      aspectRatio: item.width / item.height,
      maxHammingDistance,
      aspectTolerance,
      edge: edgeFor(item.pdfPlacement),
    },
  };
}

function registerIpc({
  ipcMain,
  dialog,
  controllerWindow,
  audience,
  catalog,
  ruleStore = null,
  imageService,
  pdfImporter,
  importQueue,
  assetUrl,
}) {
  const isBusy = () => Boolean(importQueue?.isBusy?.());
  const send = (channel, payload) => {
    if (controllerWindow && !controllerWindow.isDestroyed?.()) controllerWindow.webContents.send(channel, payload);
  };
  const changed = () => {
    const value = serializeCatalog(catalog, assetUrl, ruleStore, isBusy());
    send('catalog:changed', value);
    return value;
  };
  const decoratedItem = (id) => {
    const item = catalog.find(validateId(id));
    if (item.state !== 'active') throw new TypeError('held images cannot be presented');
    return decorateItem(catalog, assetUrl, item);
  };
  const requireIdle = () => { if (isBusy()) throw new Error('Wait for the current import to finish.'); };

  ipcMain.handle('catalog:get', () => serializeCatalog(catalog, assetUrl, ruleStore, isBusy()));
  ipcMain.handle('catalog:rename', async (_event, id, title) => { await catalog.rename(validateId(id), validateTitle(title)); return changed(); });
  ipcMain.handle('catalog:move-items', async (_event, ids, folderId) => { await catalog.moveItems(validateIds(ids), validateOptionalId(folderId)); return changed(); });
  ipcMain.handle('catalog:set-starred', async (_event, ids, starred) => {
    for (const id of validateIds(ids)) await catalog.setStarred(id, Boolean(starred));
    return changed();
  });
  ipcMain.handle('catalog:set-tags', async (_event, id, tags) => { await catalog.setTags(validateId(id), tags); return changed(); });
  ipcMain.handle('catalog:set-background', async (_event, id, mode) => {
    const item = await catalog.setBackgroundMode(validateId(id), validateBackgroundMode(mode));
    audience.refresh(decorateItem(catalog, assetUrl, item));
    return changed();
  });

  ipcMain.handle('folder:create', async (_event, name, parentId) => { await catalog.createFolder(validateFolderName(name), validateOptionalId(parentId)); return changed(); });
  ipcMain.handle('folder:rename', async (_event, id, name) => { await catalog.renameFolder(validateId(id), validateFolderName(name)); return changed(); });
  ipcMain.handle('folder:move', async (_event, id, parentId) => { await catalog.moveFolder(validateId(id), validateOptionalId(parentId)); return changed(); });
  ipcMain.handle('folder:delete', async (_event, id) => { requireIdle(); await catalog.deleteFolderAndUnfile(validateId(id)); return changed(); });

  ipcMain.handle('review:mark-reviewed', async (_event, ids) => { await catalog.markReviewed(validateIds(ids)); return changed(); });
  ipcMain.handle('review:keep-held', async (_event, id) => {
    const item = catalog.find(validateId(id));
    if (item.heldByRuleId && ruleStore) await ruleStore.addException(item.heldByRuleId, item.hash);
    await catalog.activateHeld(item.id);
    return changed();
  });
  ipcMain.handle('review:discard-held', async (_event, id) => { requireIdle(); await catalog.remove(validateId(id)); audience.blank(); return changed(); });

  ipcMain.handle('catalog:remove', async (_event, id, rawIntent) => {
    requireIdle();
    let item = catalog.find(validateId(id));
    const intent = validateRemovalIntent(rawIntent);
    let addedRule = null;
    if (intent.mode === 'remove-and-learn') {
      if (!ruleStore) throw new Error('import learning is unavailable');
      if (intent.ruleType === 'decoration' && !item.perceptualHash) {
        if (!imageService?.ensurePerceptualHash) throw new Error('visual fingerprinting is unavailable');
        item = await imageService.ensurePerceptualHash(item.id);
      }
      if (intent.ruleType === 'empty' && !Number.isFinite(item.contentCoverage)) {
        if (!imageService?.ensureContentCoverage) throw new Error('content measurement is unavailable');
        item = await imageService.ensureContentCoverage(item.id);
      }
      addedRule = await ruleStore.add(learnedRuleFor(item, intent));
    }
    try {
      await catalog.remove(item.id);
    } catch (error) {
      if (addedRule) await ruleStore.remove(addedRule.id);
      throw error;
    }
    audience.blank();
    return changed();
  });

  ipcMain.handle('catalog:remove-many', async (_event, ids) => {
    requireIdle();
    await catalog.removeMany(validateIds(ids));
    audience.blank();
    return changed();
  });

  ipcMain.handle('catalog:combine', async (_event, ids) => {
    requireIdle();
    const validIds = validateIds(ids);
    if (validIds.length < 2) throw new TypeError('at least two images are required');
    const items = validIds.map((id) => catalog.find(id));
    if (items.some((item) => item.state !== 'active')) throw new TypeError('only active images can be combined');
    const result = await imageService.combineManaged(validIds);
    return {
      ...changed(),
      combinedId: result.item?.id || null,
      combinationStatus: result.status,
    };
  });

  ipcMain.handle('catalog:clear', async (_event, confirmation) => {
    requireIdle();
    if (confirmation !== 'CLEAR') throw new TypeError('Type CLEAR to confirm.');
    audience.blank();
    await catalog.clearContent();
    return changed();
  });

  ipcMain.handle('rules:update', async (_event, id, changes) => { await ruleStore.update(validateId(id), changes); return changed(); });
  ipcMain.handle('rules:delete', async (_event, id) => { await ruleStore.remove(validateId(id)); return changed(); });
  ipcMain.handle('rules:reset', async () => { await ruleStore.reset(); return changed(); });

  ipcMain.handle('presentation:present', (_event, id) => { const item = decoratedItem(id); audience.present(item); return item; });
  ipcMain.handle('presentation:rotate', async (_event, id) => { await catalog.rotate(validateId(id)); const item = decoratedItem(id); audience.present(item); changed(); return item; });
  ipcMain.handle('presentation:blank', () => audience.blank());
  ipcMain.handle('audience:reopen', () => audience.reopen());

  ipcMain.handle('import:pdf', async (_event, parentFolderId) => {
    const selection = await dialog.showOpenDialog({
      title: 'Import artwork from PDF', properties: ['openFile'], filters: [{ name: 'PDF documents', extensions: ['pdf'] }],
    });
    if (selection.canceled || !selection.filePaths.length) return null;
    try {
      const summary = await importQueue.add(() => pdfImporter.import(
        selection.filePaths[0],
        (progress) => send('import:progress', { kind: 'pdf', ...progress }),
        { parentFolderId: validateOptionalId(parentFolderId) },
      ));
      changed();
      send('app:notice', { type: 'success', message: 'PDF import complete.', summary });
      return summary;
    } catch (error) {
      send('app:notice', { type: 'error', message: `Could not import PDF: ${error.message}` });
      throw error;
    }
  });

  ipcMain.handle('import:images', async (_event, parentFolderId) => {
    const selection = await dialog.showOpenDialog({
      title: 'Add images', properties: ['openFile', 'multiSelections'],
      filters: [{ name: 'Images', extensions: ['png', 'jpg', 'jpeg', 'webp', 'gif', 'avif'] }],
    });
    if (selection.canceled || !selection.filePaths.length) return null;
    try {
      const summary = await importQueue.add(() => imageService.importLoose(
        selection.filePaths,
        (progress) => send('import:progress', { kind: 'images', ...progress }),
        { parentFolderId: validateOptionalId(parentFolderId) },
      ));
      changed();
      send('app:notice', { type: 'success', message: 'Image import complete.', summary });
      return summary;
    } catch (error) {
      send('app:notice', { type: 'error', message: `Could not import images: ${error.message}` });
      throw error;
    }
  });
}

module.exports = {
  learnedRuleFor,
  decorateItem,
  registerIpc,
  serializeCatalog,
  validateId,
  validateIds,
  validateRemovalIntent,
  validateTitle,
};
