const path = require('node:path');
const {
  app,
  BrowserWindow,
  dialog,
  ipcMain,
  protocol,
  screen,
} = require('electron');
const { buildAssetUrl, controllerWindowOptions } = require('./app-config');
const { wireControllerClose } = require('./app-lifecycle');
const { registerIpc } = require('./ipc');
const { readManagedAsset } = require('./services/assets');
const { Catalog } = require('./services/catalog');
const { ImageService } = require('./services/images');
const { ImportQueue } = require('./services/import-queue');
const { ImportRuleStore } = require('./services/import-rules');
const { PdfImporter } = require('./services/pdf-import');
const { AudienceWindow } = require('./windows/audience');

protocol.registerSchemesAsPrivileged([{
  scheme: 'gm-image',
  privileges: { standard: true, secure: true, supportFetchAPI: true },
}]);

let controllerWindow = null;
let audience = null;

async function registerAssetProtocol(catalog) {
  protocol.handle('gm-image', async (request) => {
    try {
      const bytes = await readManagedAsset(request.url, catalog);
      return new Response(bytes, { headers: { 'content-type': 'image/png', 'cache-control': 'private, max-age=3600' } });
    } catch {
      return new Response('Not found', { status: 404 });
    }
  });
}

async function boot() {
  const root = path.join(app.getPath('userData'), 'library');
  const catalog = await Catalog.open(root);
  const ruleStore = await ImportRuleStore.open(root);
  await registerAssetProtocol(catalog);

  if (process.argv.includes('--smoke-test')) {
    app.exit(0);
    return;
  }

  const controllerPreload = path.join(__dirname, '../.build/preload/controller.js');
  const audiencePreload = path.join(__dirname, '../.build/preload/audience.js');
  controllerWindow = new BrowserWindow(controllerWindowOptions(controllerPreload));
  controllerWindow.loadFile(path.join(__dirname, 'renderer/controller.html'));
  controllerWindow.once('ready-to-show', () => controllerWindow.show());

  audience = new AudienceWindow({
    BrowserWindow,
    screen,
    htmlPath: path.join(__dirname, 'renderer/audience.html'),
    preloadPath: audiencePreload,
    traceDisplay: process.argv.includes('--trace-displays')
      ? (event, details) => console.info('[gm-gallery display]', new Date().toISOString(), event, JSON.stringify(details))
      : undefined,
  });
  audience.create();
  wireControllerClose(controllerWindow, {
    closeAudience: () => {
      if (audience?.window && !audience.window.isDestroyed()) audience.window.close();
      audience = null;
      controllerWindow = null;
    },
    quit: () => app.quit(),
  });

  const imageService = new ImageService(catalog, undefined, ruleStore);
  const pdfImporter = new PdfImporter({ imageService });
  registerIpc({
    ipcMain,
    dialog,
    controllerWindow,
    audience,
    catalog,
    ruleStore,
    imageService,
    pdfImporter,
    importQueue: new ImportQueue(),
    assetUrl: buildAssetUrl,
  });

  for (const event of ['display-added', 'display-removed', 'display-metrics-changed']) {
    screen.on(event, (_event, display, changedMetrics) => {
      audience?.scheduleReposition(event, display, changedMetrics);
    });
  }
}

app.whenReady().then(boot).catch((error) => {
  console.error(error);
  app.exit(1);
});

app.on('window-all-closed', () => app.quit());
