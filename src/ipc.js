function validateId(value) {
  const id = String(value || '');
  if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(id)) {
    throw new TypeError('invalid item identifier');
  }
  return id;
}

function validateTitle(value) {
  const title = String(value || '').replace(/\s+/g, ' ').trim();
  if (!title || title.length > 200) throw new TypeError('title must be 1–200 characters');
  return title;
}

function serializeCatalog(catalog, assetUrl) {
  return {
    warning: catalog.warning,
    items: catalog.list().map((item) => ({
      ...item,
      imageUrl: assetUrl('images', item.imageFile),
      thumbUrl: assetUrl('thumbs', item.thumbFile),
    })),
  };
}

function registerIpc({
  ipcMain,
  dialog,
  controllerWindow,
  audience,
  catalog,
  imageService,
  pdfImporter,
  importQueue,
  assetUrl,
}) {
  const send = (channel, payload) => {
    if (controllerWindow && !controllerWindow.isDestroyed?.()) {
      controllerWindow.webContents.send(channel, payload);
    }
  };
  const changed = () => {
    const value = serializeCatalog(catalog, assetUrl);
    send('catalog:changed', value);
    return value;
  };
  const decoratedItem = (id) => {
    const item = catalog.find(validateId(id));
    return { ...item, imageUrl: assetUrl('images', item.imageFile), thumbUrl: assetUrl('thumbs', item.thumbFile) };
  };

  ipcMain.handle('catalog:get', () => serializeCatalog(catalog, assetUrl));
  ipcMain.handle('catalog:rename', async (_event, id, title) => {
    await catalog.rename(validateId(id), validateTitle(title));
    return changed();
  });
  ipcMain.handle('catalog:delete', async (_event, id) => {
    await catalog.remove(validateId(id));
    audience.blank();
    return changed();
  });
  ipcMain.handle('presentation:present', (_event, id) => {
    const item = decoratedItem(id);
    audience.present(item);
    return item;
  });
  ipcMain.handle('presentation:rotate', async (_event, id) => {
    await catalog.rotate(validateId(id));
    const item = decoratedItem(id);
    audience.present(item);
    changed();
    return item;
  });
  ipcMain.handle('presentation:blank', () => audience.blank());
  ipcMain.handle('audience:reopen', () => audience.reopen());

  ipcMain.handle('import:pdf', async () => {
    const selection = await dialog.showOpenDialog({
      title: 'Import artwork from PDF',
      properties: ['openFile'],
      filters: [{ name: 'PDF documents', extensions: ['pdf'] }],
    });
    if (selection.canceled || !selection.filePaths.length) return null;
    try {
      const summary = await importQueue.add(() => pdfImporter.import(
        selection.filePaths[0],
        (progress) => send('import:progress', { kind: 'pdf', ...progress }),
      ));
      changed();
      send('app:notice', { type: 'success', message: 'PDF import complete.', summary });
      return summary;
    } catch (error) {
      send('app:notice', { type: 'error', message: `Could not import PDF: ${error.message}` });
      throw error;
    }
  });

  ipcMain.handle('import:images', async () => {
    const selection = await dialog.showOpenDialog({
      title: 'Add images',
      properties: ['openFile', 'multiSelections'],
      filters: [{ name: 'Images', extensions: ['png', 'jpg', 'jpeg', 'webp', 'gif', 'avif'] }],
    });
    if (selection.canceled || !selection.filePaths.length) return null;
    try {
      const summary = await importQueue.add(() => imageService.importLoose(
        selection.filePaths,
        (progress) => send('import:progress', { kind: 'images', ...progress }),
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

module.exports = { registerIpc, serializeCatalog, validateId, validateTitle };
