const { app, BrowserWindow, WebContentsView, ipcMain, Menu } = require('electron');
const path = require('path');
const fs = require('fs');

const isMac = process.platform === 'darwin';
const { STRINGS, detectLang } = require('./i18n');
let lang = 'en';
let T = STRINGS.en; // textes de l'interface dans la langue du système

// ---------------------------------------------------------------------------
// Réglages persistés (dernières URL, mode de synchro, largeur des volets…)
// ---------------------------------------------------------------------------
const DEFAULTS = {
  leftUrl: '',
  rightUrl: '',
  syncEnabled: true,
  syncMode: 'px',     // 'px' = même scrollY, 'pct' = même pourcentage de la page
  ratio: 50,          // largeur du volet gauche en % (20…80)
  overlay: false,     // écran 1 superposé à l'écran 2
  opacity: 50,        // opacité de l'écran 1 en superposition (0…100)
  simWidth: 0,        // largeur d'écran simulée en px (0 = largeur réelle du volet)
};
let settingsFile;
let state = { ...DEFAULTS };
let saveTimer;

function loadSettings() {
  settingsFile = path.join(app.getPath('userData'), 'settings.json');
  // Reprend les réglages de l'ancien nom de l'app (DualScreen) au premier lancement de Calque.
  const legacyFile = path.join(app.getPath('appData'), 'DualScreen', 'settings.json');
  for (const file of [settingsFile, legacyFile]) {
    try {
      state = { ...DEFAULTS, ...JSON.parse(fs.readFileSync(file, 'utf8')) };
      break;
    } catch { /* fichier absent : on essaie le suivant */ }
  }
}

function saveSettings() {
  clearTimeout(saveTimer);
  saveTimer = setTimeout(() => {
    try { fs.writeFileSync(settingsFile, JSON.stringify(state, null, 2)); } catch (e) { console.error(e); }
  }, 300);
}

// ---------------------------------------------------------------------------
// Fenêtre et volets
// ---------------------------------------------------------------------------
const GAP = 2;               // séparation entre les volets
let toolbarHeight = 84;      // mis à jour par la barre de contrôle
let win;
const panes = {};            // { left: WebContentsView, right: WebContentsView }
const other = (side) => (side === 'left' ? 'right' : 'left');
let overlayCssKey = null;

const statusMsg = { left: '', right: '' };
function setStatus(side, msg) {
  statusMsg[side] = msg;
  sendToolbar('status', [statusMsg.left, statusMsg.right].filter(Boolean).join('  ·  '));
}

function sendToolbar(channel, payload) {
  if (win && !win.isDestroyed()) win.webContents.send(channel, payload);
}

function createPane(side) {
  const view = new WebContentsView({
    webPreferences: {
      preload: path.join(__dirname, 'pane-preload.js'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
    },
  });
  const wc = view.webContents;
  win.contentView.addChildView(view);

  // Les liens target="_blank" s'ouvrent dans le même volet.
  wc.setWindowOpenHandler(({ url }) => { wc.loadURL(url).catch(() => {}); return { action: 'deny' }; });

  wc.on('did-navigate', (_e, url) => {
    state[side + 'Url'] = url;
    saveSettings();
    sendToolbar('url-changed', { side, url });
  });
  wc.on('did-navigate-in-page', (_e, url, isMainFrame) => {
    if (isMainFrame) sendToolbar('url-changed', { side, url });
  });
  wc.on('did-fail-load', (_e, code, desc, url, isMainFrame) => {
    if (isMainFrame && code !== -3) setStatus(side, `${side === 'left' ? T.screen1 : T.screen2}${lang === 'fr' ? ' : ' : ': '}${desc} (${url})`);
  });
  wc.on('dom-ready', () => {
    view.rendererReady = true;
    syncEmulation(view);
  });
  wc.on('render-process-gone', () => { view.rendererReady = false; view.emuOn = false; });
  wc.on('did-start-loading', () => setStatus(side, ''));
  wc.on('did-finish-load', () => {
    if (side === 'left') applyOverlayCss();
  });
  return view;
}

// Largeur d'écran simulée : si le volet est plus large on centre la vue,
// s'il est plus étroit on émule la largeur demandée et on réduit l'échelle.
function placeView(view, region) {
  const target = state.simWidth;
  if (!target) {
    view.emu = null;
    view.setBounds(region);
  } else if (target <= region.width) {
    view.emu = null;
    view.setBounds({ ...region, x: region.x + Math.floor((region.width - target) / 2), width: target });
  } else {
    const scale = region.width / target;
    const height = Math.round(region.height / scale);
    view.setBounds(region);
    view.emu = {
      screenPosition: 'desktop',
      screenSize: { width: target, height },
      viewPosition: { x: 0, y: 0 },
      viewSize: { width: target, height },
      deviceScaleFactor: 0,
      scale,
    };
  }
  syncEmulation(view);
}

// L'émulation ne peut être appliquée qu'une fois le renderer de la page créé
// (sinon Electron plante) : on la (ré)applique aussi à chaque dom-ready.
function syncEmulation(view) {
  if (!view.rendererReady) return;
  const wc = view.webContents;
  if (view.emu) {
    wc.enableDeviceEmulation(view.emu);
    view.emuOn = true;
  } else if (view.emuOn) {
    wc.disableDeviceEmulation();
    view.emuOn = false;
  }
}

function layout() {
  if (!win || win.isDestroyed()) return;
  const [w, h] = win.getContentSize();
  const y = toolbarHeight;
  const height = Math.max(0, h - y);
  if (state.overlay) {
    // Écran 1 au-dessus de l'écran 2, même zone.
    const full = { x: 0, y, width: w, height };
    placeView(panes.right, full);
    placeView(panes.left, full);
  } else {
    const leftW = Math.round(((w - GAP) * state.ratio) / 100);
    placeView(panes.left, { x: 0, y, width: leftW, height });
    placeView(panes.right, { x: leftW + GAP, y, width: w - leftW - GAP, height });
  }
}

// Fond « canvas » de la page : celui de <html>, sinon celui de <body>, sinon blanc.
const PAGE_BG_JS = `(() => {
  const empty = (s) => !s || (s.backgroundColor === 'rgba(0, 0, 0, 0)' && s.backgroundImage === 'none');
  const h = getComputedStyle(document.documentElement);
  const b = document.body && getComputedStyle(document.body);
  const s = !empty(h) ? h : !empty(b) ? b : null;
  return s ? { color: s.backgroundColor, image: s.backgroundImage } : { color: '#fff', image: 'none' };
})()`;

// Les appels sont mis en file : deux exécutions simultanées perdraient une clé de CSS injecté.
let overlayQueue = Promise.resolve();
function applyOverlayCss() {
  overlayQueue = overlayQueue.then(doApplyOverlayCss, doApplyOverlayCss);
  return overlayQueue;
}

async function doApplyOverlayCss() {
  const view = panes.left;
  const wc = view.webContents;
  if (overlayCssKey) {
    await wc.removeInsertedCSS(overlayCssKey).catch(() => {});
    overlayCssKey = null;
  }
  if (state.overlay) {
    view.setBackgroundColor('#00000000');
    win.contentView.addChildView(view); // remet l'écran 1 au premier plan
    // Chromium peint le fond de la page (html/body) hors du calque d'opacité :
    // on le recopie dans un calque fixe sous le contenu pour qu'il soit aussi translucide.
    const bg = await wc.executeJavaScript(PAGE_BG_JS).catch(() => null) || { color: '#fff', image: 'none' };
    overlayCssKey = await wc.insertCSS(`
      html, body { background: transparent !important; }
      html { opacity: ${state.opacity / 100} !important; }
      html::before { content: ""; position: fixed; inset: 0; z-index: -2147483647; pointer-events: none;
        background-color: ${bg.color}; background-image: ${bg.image}; }
    `).catch(() => null);
  } else {
    view.setBackgroundColor('#ffffff');
  }
}

function normalizeUrl(input) {
  let s = (input || '').trim();
  if (!s) return null;
  if (s.startsWith('~/')) s = path.join(app.getPath('home'), s.slice(2));
  if (/^[a-z][a-z0-9+.-]*:/i.test(s)) return s;               // http:, https:, file:…
  if (s.startsWith('/')) return 'file://' + encodeURI(s);       // chemin local absolu
  return 'http://' + s;                                          // localhost:8080, exemple.com…
}

function loadPane(side, input) {
  const url = normalizeUrl(input);
  if (!url) return;
  state[side + 'Url'] = url;
  panes[side].webContents.loadURL(url).catch(() => {}); // l'erreur est remontée par did-fail-load
}

function reloadBoth() {
  for (const side of ['left', 'right']) {
    const wc = panes[side].webContents;
    if (wc.getURL()) wc.reload(); else loadPane(side, state[side + 'Url']);
  }
}

function createWindow() {
  win = new BrowserWindow({
    width: 1600,
    height: 1000,
    minWidth: 700,
    minHeight: 400,
    title: 'Calque',
    backgroundColor: '#1d2029',
    // Barre de titre intégrée à la barre de contrôle :
    // feux tricolores à gauche sur macOS, boutons de fenêtre natifs à droite sur Windows et Linux.
    ...(isMac
      ? { titleBarStyle: 'hiddenInset', trafficLightPosition: { x: 14, y: 16 } }
      : { titleBarStyle: 'hidden', titleBarOverlay: { color: '#252935', symbolColor: '#e6e8ee', height: 46 } }),
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
    },
  });
  win.loadFile(path.join(__dirname, 'index.html'));
  panes.right = createPane('right');
  panes.left = createPane('left');
  layout();
  applyOverlayCss();
  win.on('resize', layout);
  win.on('closed', () => { win = null; });
  loadPane('left', state.leftUrl);
  loadPane('right', state.rightUrl);
}

function buildMenu() {
  Menu.setApplicationMenu(Menu.buildFromTemplate([
    isMac ? { role: 'appMenu' } : { role: 'fileMenu' },
    { role: 'editMenu' },  // copier / coller dans les champs d'URL
    {
      label: T.menuView,
      submenu: [
        { label: T.menuReload, accelerator: 'CmdOrCtrl+R', click: reloadBoth },
        { label: T.menuSync, accelerator: 'CmdOrCtrl+S', click: () => updateState({ syncEnabled: !state.syncEnabled }) },
        { label: T.menuOverlay, accelerator: 'CmdOrCtrl+O', click: () => updateState({ overlay: !state.overlay }) },
        { type: 'separator' },
        { label: `${T.menuDevtools} — ${T.screen1}`, accelerator: 'Alt+CmdOrCtrl+1', click: () => panes.left.webContents.openDevTools({ mode: 'detach' }) },
        { label: `${T.menuDevtools} — ${T.screen2}`, accelerator: 'Alt+CmdOrCtrl+2', click: () => panes.right.webContents.openDevTools({ mode: 'detach' }) },
        { type: 'separator' },
        { role: 'togglefullscreen' },
      ],
    },
    { role: 'windowMenu' },
  ]));
}

// Applique un changement de réglage venant de la barre ou du menu.
function updateState(patch) {
  const before = { ...state };
  Object.assign(state, patch);
  if (patch.ratio !== undefined) state.ratio = Math.min(80, Math.max(20, Number(state.ratio)));
  if (state.overlay !== before.overlay || state.opacity !== before.opacity) applyOverlayCss();
  layout();
  // Réactivation de la synchro : on aligne le volet droit sur le gauche.
  if (state.syncEnabled && !before.syncEnabled) panes.left.webContents.send('report-scroll');
  saveSettings();
  sendToolbar('state', state);
  return state;
}

// ---------------------------------------------------------------------------
// IPC
// ---------------------------------------------------------------------------
ipcMain.handle('get-state', () => state);
ipcMain.handle('get-i18n', () => ({ lang, strings: T }));
ipcMain.handle('update-state', (_e, patch) => updateState(patch));
ipcMain.on('toolbar-height', (_e, h) => { toolbarHeight = Math.ceil(h); layout(); });
ipcMain.on('load-urls', (_e, { left, right }) => {
  loadPane('left', left);
  loadPane('right', right);
  saveSettings();
});
ipcMain.on('reload-both', reloadBoth);

// Défilement synchronisé : un volet signale sa position, on la répercute sur l'autre.
ipcMain.on('pane-scroll', (e, pos) => {
  if (!state.syncEnabled || !panes.left) return;
  const source = e.sender === panes.left.webContents ? 'left' : e.sender === panes.right.webContents ? 'right' : null;
  if (!source) return;
  panes[other(source)].webContents.send('apply-scroll', { ...pos, mode: state.syncMode });
});

// ---------------------------------------------------------------------------
// Certificats auto-signés : acceptés uniquement pour localhost.
// ---------------------------------------------------------------------------
function isLocalhost(url) {
  try {
    const host = new URL(url).hostname;
    return host === 'localhost' || host === '127.0.0.1' || host === '[::1]' || host.endsWith('.localhost');
  } catch { return false; }
}
app.on('certificate-error', (event, _wc, url, _error, _cert, callback) => {
  if (isLocalhost(url)) {
    event.preventDefault();
    callback(true);
  } else {
    callback(false);
  }
});

app.whenReady().then(() => {
  lang = detectLang();
  T = STRINGS[lang];
  // En développement (npm start), afficher l'icône de l'app dans le Dock.
  if (!app.isPackaged && process.platform === 'darwin') app.dock.setIcon(path.join(__dirname, 'build', 'icon.png'));
  loadSettings();
  buildMenu();
  createWindow();
});
app.on('window-all-closed', () => app.quit());
