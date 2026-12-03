const { INITIAL_PRESENTATION, reducePresentation } = require('../domain/presentation');

const DISPLAY_SETTLE_MS = 150;
const FULLSCREEN_TIMEOUT_MS = 3000;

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
  };
}

class AudienceWindow {
  constructor({ BrowserWindow, screen, htmlPath, preloadPath, traceDisplay }) {
    this.BrowserWindow = BrowserWindow;
    this.screen = screen;
    this.htmlPath = htmlPath;
    this.preloadPath = preloadPath;
    this.traceDisplay = traceDisplay;
    this.window = null;
    this.ready = false;
    this.repositionTimer = null;
    this.fullscreenDisplayId = null;
    this.fullscreenTransition = null;
    this.state = { ...INITIAL_PRESENTATION };
  }

  create() {
    if (this.window && !this.window.isDestroyed()) return this.window;
    const primary = this.screen.getPrimaryDisplay();
    const external = chooseAudienceDisplay(this.screen.getAllDisplays(), primary.id);
    const window = new this.BrowserWindow(audienceWindowOptions(external, primary, this.preloadPath));
    this.window = window;
    window.on('enter-full-screen', () => this.finishFullscreen(true));
    window.on('leave-full-screen', () => this.finishFullscreen(false));
    window.once('ready-to-show', () => {
      this.ready = true;
      this.traceDisplay?.('audience-ready', { bounds: window.getBounds() });
      window.show();
      this.sendState();
      this.reposition();
    });
    window.on('closed', () => {
      clearTimeout(this.repositionTimer);
      clearTimeout(this.fullscreenTransition?.timer);
      this.repositionTimer = null;
      this.fullscreenTransition = null;
      this.fullscreenDisplayId = null;
      this.ready = false;
      this.window = null;
    });
    window.loadFile(this.htmlPath);
    return window;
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
    const window = this.create();
    if (!this.ready) return;
    if (!window.isVisible()) window.show();
    this.reposition();
    this.sendState();
  }

  scheduleReposition(event, display, changedMetrics) {
    this.traceDisplay?.(event, {
      displayId: display.id,
      bounds: display.bounds,
      refreshRate: display.displayFrequency,
      changedMetrics,
    });
    if (!this.window || this.window.isDestroyed()) return;
    clearTimeout(this.repositionTimer);
    this.repositionTimer = setTimeout(() => {
      this.repositionTimer = null;
      this.reposition();
    }, DISPLAY_SETTLE_MS);
  }

  reposition() {
    const window = this.window;
    if (!this.ready || !window || window.isDestroyed() || this.fullscreenTransition) return;
    const primary = this.screen.getPrimaryDisplay();
    const external = chooseAudienceDisplay(this.screen.getAllDisplays(), primary.id);
    if (this.fullscreenDisplayId !== null) {
      // macOS adjusts the native fullscreen window when this display's metrics change.
      if (external?.id !== this.fullscreenDisplayId) this.requestFullscreen(null);
      return;
    }

    const { x, y, width, height } = audienceWindowOptions(external, primary, this.preloadPath);
    const bounds = { x, y, width, height };
    const current = window.getBounds();
    if (x !== current.x || y !== current.y || width !== current.width || height !== current.height) {
      this.traceDisplay?.('set-bounds', { displayId: external?.id ?? primary.id, bounds });
      window.setBounds(bounds);
    }
    if (external) this.requestFullscreen(external.id);
  }

  requestFullscreen(displayId) {
    const window = this.window;
    const entering = displayId !== null;
    if (entering) this.fullscreenDisplayId = displayId;
    this.traceDisplay?.('request-fullscreen', { entering, displayId: this.fullscreenDisplayId });
    // Electron delivers completion asynchronously on macOS. A failed transition
    // must leave the next screen change or TV window action able to retry.
    const timer = setTimeout(() => {
      this.fullscreenTransition = null;
      const fullscreen = window.isFullScreen();
      if (!fullscreen) this.fullscreenDisplayId = null;
      this.traceDisplay?.('fullscreen-timeout', { entering, fullscreen, displayId });
    }, FULLSCREEN_TIMEOUT_MS);
    this.fullscreenTransition = { entering, timer };
    window.setFullScreen(entering);
  }

  finishFullscreen(fullscreen) {
    const transition = this.fullscreenTransition;
    clearTimeout(transition?.timer);
    this.fullscreenTransition = null;
    const previousDisplayId = this.fullscreenDisplayId;
    if (!fullscreen) this.fullscreenDisplayId = null;
    if (fullscreen && this.fullscreenDisplayId === null) {
      this.fullscreenDisplayId = this.screen.getDisplayMatching(this.window.getBounds()).id;
    }
    this.traceDisplay?.(fullscreen ? 'entered-fullscreen' : 'left-fullscreen', {
      displayId: fullscreen ? this.fullscreenDisplayId : previousDisplayId,
    });
    if (transition?.entering === fullscreen && this.repositionTimer === null) this.reposition();
  }

  sendState() {
    if (!this.window || this.window.isDestroyed() || this.window.webContents.isLoading()) return;
    this.window.webContents.send('audience:state', { ...this.state });
  }
}

module.exports = { AudienceWindow, audienceWindowOptions, chooseAudienceDisplay };
