const { app, BrowserWindow, WebContentsView, Tray, Menu, shell, nativeImage, ipcMain } = require('electron');
const path = require('path');
const fs = require('fs');

const SITE = app.isPackaged ? 'https://lorkygaming.github.io/planner/' : (process.env.PLANNER_URL || 'https://lorkygaming.github.io/planner/');
const BAR = 34, BAR_COLOR = '#080b14';
const SITE_HOST = 'lorkygaming.github.io';
const AUTH_HOSTS = [/(^|\.)google\.com$/, /(^|\.)gstatic\.com$/, /(^|\.)firebaseapp\.com$/, /(^|\.)googleapis\.com$/];

app.userAgentFallback = app.userAgentFallback.replace(/ planner-desktop\/\S+/i, '').replace(/ Electron\/\S+/, '');

let cfg = { tray: false, closeToTray: false, startup: false, bounds: { width: 1400, height: 900 } };
const cfgFile = () => path.join(app.getPath('userData'), 'options.json');
const loadCfg = () => { try { cfg = Object.assign(cfg, JSON.parse(fs.readFileSync(cfgFile(), 'utf8'))); } catch (e) {} };
const saveCfg = () => { try { fs.writeFileSync(cfgFile(), JSON.stringify(cfg)); } catch (e) {} };

let win = null, view = null, tray = null, quitting = false;
const hidden = process.argv.includes('--hidden');

if (!app.requestSingleInstanceLock()) { app.quit(); } else {
  app.on('second-instance', () => showWin());
}

function showWin() {
  if (!win) return;
  if (win.isMinimized()) win.restore();
  win.show(); win.focus();
}

function applyStartup() {
  if (!app.isPackaged) return;
  app.setLoginItemSettings({ openAtLogin: !!cfg.startup, args: ['--hidden'] });
}

function applyTray() {
  if (cfg.tray && !tray) {
    const img = nativeImage.createFromPath(path.join(__dirname, 'icon.png')).resize({ width: 16, height: 16 });
    tray = new Tray(img);
    tray.setToolTip('Planner 2027');
    tray.on('click', () => (win && win.isVisible() && !win.isMinimized() ? win.hide() : showWin()));
    tray.setContextMenu(Menu.buildFromTemplate([
      { label: 'Ouvrir le planner', click: showWin },
      { type: 'separator' },
      { label: 'Quitter', click: () => { quitting = true; app.quit(); } }
    ]));
  } else if (!cfg.tray && tray) {
    tray.destroy(); tray = null;
    if (win && !win.isVisible()) showWin();
  }
}

function menuTemplate() {
  const set = (k, v) => { cfg[k] = v; if (k === 'tray' && !v) cfg.closeToTray = false; saveCfg(); applyTray(); applyStartup(); buildMenu(); };
  return [
    { label: 'Planner', submenu: [
      { label: 'Recharger', accelerator: 'F5', click: () => view && view.webContents.loadURL(SITE) },
      { role: 'togglefullscreen', label: 'Plein écran' },
      { type: 'separator' },
      { label: 'Quitter', click: () => { quitting = true; app.quit(); } }
    ] },
    { label: 'Options', submenu: [
      { label: 'Afficher une icône dans la zone de notification', type: 'checkbox', checked: !!cfg.tray, click: m => set('tray', m.checked) },
      { label: 'La croix réduit dans cette zone au lieu de quitter', type: 'checkbox', enabled: !!cfg.tray, checked: !!cfg.closeToTray, click: m => set('closeToTray', m.checked) },
      { label: 'Lancer au démarrage de Windows', type: 'checkbox', checked: !!cfg.startup, click: m => set('startup', m.checked) }
    ] },
    { label: 'Affichage', submenu: [
      { role: 'zoomIn', label: 'Agrandir' }, { role: 'zoomOut', label: 'Réduire' }, { role: 'resetZoom', label: 'Taille normale' }
    ] }
  ];
}
function buildMenu() { Menu.setApplicationMenu(Menu.buildFromTemplate(menuTemplate())); }
function layout() {
  if (!win || !view) return;
  const [w, h] = win.getContentSize();
  const top = win.isFullScreen() ? 0 : BAR;
  view.setBounds({ x: 0, y: top, width: w, height: Math.max(0, h - top) });
}

function createWin() {
  win = new BrowserWindow({
    width: cfg.bounds.width || 1400, height: cfg.bounds.height || 900, x: cfg.bounds.x, y: cfg.bounds.y,
    minWidth: 420, minHeight: 600, show: false, backgroundColor: BAR_COLOR,
    title: 'Planner 2027', icon: path.join(__dirname, 'icon.png'),
    titleBarStyle: 'hidden', titleBarOverlay: { color: BAR_COLOR, symbolColor: '#cfd8e6', height: BAR },
    webPreferences: { preload: path.join(__dirname, 'preload.js'), contextIsolation: true, nodeIntegration: false, sandbox: true }
  });
  win.setMenuBarVisibility(false);
  win.loadFile(path.join(__dirname, 'titlebar.html'));
  view = new WebContentsView({ webPreferences: { contextIsolation: true, nodeIntegration: false, sandbox: true } });
  win.contentView.addChildView(view);
  view.setBackgroundColor(BAR_COLOR);
  layout();
  ['resize', 'maximize', 'unmaximize', 'enter-full-screen', 'leave-full-screen', 'restore'].forEach(ev => win.on(ev, layout));
  if (cfg.bounds.max) win.maximize();
  const wc = view.webContents;
  wc.loadURL(SITE);
  win.once('ready-to-show', () => {
    layout();
    if (!hidden) win.show();
    else if (!cfg.tray) win.minimize();
  });
  win.on('focus', () => { if (view) view.webContents.focus(); });
  wc.on('did-fail-load', (e, code, desc, url, isMain) => {
    if (isMain && code !== -3) wc.loadFile(path.join(__dirname, 'offline.html'), { query: { u: SITE } });
  });
  wc.setWindowOpenHandler(({ url }) => {
    let host = '';
    try { host = new URL(url).hostname; } catch (e) {}
    if (AUTH_HOSTS.some(r => r.test(host))) return { action: 'allow' };
    if (/^https?:/i.test(url)) shell.openExternal(url);
    return { action: 'deny' };
  });
  wc.on('will-navigate', (e, url) => {
    let host = '';
    try { host = new URL(url).hostname; } catch (er) {}
    if (url.startsWith('file:')) return;
    if (host && host !== SITE_HOST && !AUTH_HOSTS.some(r => r.test(host))) { e.preventDefault(); shell.openExternal(url); }
  });
  win.on('close', e => {
    const b = win.getNormalBounds();
    cfg.bounds = { x: b.x, y: b.y, width: b.width, height: b.height, max: win.isMaximized() };
    saveCfg();
    if (!quitting && cfg.tray && cfg.closeToTray) { e.preventDefault(); win.hide(); }
  });
  win.on('closed', () => { win = null; view = null; });
}

ipcMain.on('options-menu', (e, x, y) => {
  if (!win) return;
  const opts = menuTemplate().find(m => m.label === 'Options');
  Menu.buildFromTemplate(opts.submenu).popup({ window: win, x: Math.round(x), y: Math.round(y) });
});

app.whenReady().then(() => {
  loadCfg();
  buildMenu();
  createWin();
  applyTray();
  applyStartup();
  if (app.isPackaged) {
    try {
      const { autoUpdater } = require('electron-updater');
      autoUpdater.on('error', () => {});
      autoUpdater.checkForUpdatesAndNotify().catch(() => {});
    } catch (e) {}
  }
});
app.on('before-quit', () => { quitting = true; });
app.on('window-all-closed', () => { if (!(cfg.tray && cfg.closeToTray)) app.quit(); });
