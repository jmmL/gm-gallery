const path = require('node:path');
const { INITIAL_PRESENTATION, reducePresentation } = require('../domain/presentation');

function chooseAudienceDisplay(displays, primaryId) {
  return displays.find((display) => display.id !== primaryId) || null;
}

function audienceWindowOptions(display, primaryDisplay, preload) {
  const shared = {
    title: 'GM Gallery — Audience',
    backgroundColor: '#000000',
    show: false,
    autoHideMenuBar: true,
    webPreferences: {
      preload,
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
    },
  };
  if (display) {
    return {
      ...shared,
      ...display.bounds,
      frame: false,
      fullscreen: true,
    };
  }
  const width = 960;
  const height = 540;
  const workArea = primaryDisplay.workArea;
  return {
    ...shared,
    x: Math.floor(workArea.x + (workArea.width - width) / 2),
    y: Math.floor(workArea.y + (workArea.height - height) / 2),
    width,
    height,
    frame: true,
    fullscreen: false,
  };
}

class AudienceWindow {
  constructor({ BrowserWindow, screen, htmlPath, preloadPath }) {
    this.BrowserWindow = BrowserWindow;
    this.screen = screen;
    this.htmlPath = htmlPath;
    this.preloadPath = preloadPath;
    this.window = null;
    this.state = { ...INITIAL_PRESENTATION };
  }

  create() {
    if (this.window && !this.window.isDestroyed()) return this.window;
    const primary = this.screen.getPrimaryDisplay();
    const external = chooseAudienceDisplay(this.screen.getAllDisplays(), primary.id);
    this.window = new this.BrowserWindow(audienceWindowOptions(external, primary, this.preloadPath));
    this.window.loadFile(this.htmlPath);
    this.window.once('ready-to-show', () => {
      this.window.show();
      this.sendState();
    });
    this.window.on('closed', () => { this.window = null; });
    return this.window;
  }

  present(item) {
    this.state = reducePresentation(this.state, {
      type: 'present',
      item: { id: item.id, url: item.imageUrl || item.url, rotation: item.rotation },
    });
    this.sendState();
  }

  refresh(item) {
    const previous = this.state;
    this.state = reducePresentation(this.state, {
      type: 'refresh',
      item: { id: item.id, url: item.imageUrl || item.url, rotation: item.rotation },
    });
    if (this.state !== previous) this.sendState();
  }

  blank() {
    this.state = reducePresentation(this.state, { type: 'blank' });
    this.sendState();
  }

  reopen() {
    this.create();
    this.reposition();
    this.window.show();
    this.sendState();
  }

  reposition() {
    if (!this.window || this.window.isDestroyed()) return;
    const primary = this.screen.getPrimaryDisplay();
    const external = chooseAudienceDisplay(this.screen.getAllDisplays(), primary.id);
    const options = audienceWindowOptions(external, primary, this.preloadPath);
    this.window.setFullScreen(false);
    this.window.setBounds({ x: options.x, y: options.y, width: options.width, height: options.height });
    this.window.setFullScreen(Boolean(external));
    this.window.setMenuBarVisibility(false);
  }

  sendState() {
    if (!this.window || this.window.isDestroyed() || this.window.webContents.isLoading()) return;
    this.window.webContents.send('audience:state', { ...this.state });
  }
}

module.exports = { AudienceWindow, audienceWindowOptions, chooseAudienceDisplay };
