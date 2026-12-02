const { app, BrowserWindow, WebContentsView, ipcMain, Menu, net, shell } = require('electron');
const path = require('path');
const fs = require('fs');
const { fileURLToPath } = require('url');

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
  linkedNav: false,   // un écran change de page → l'autre ouvre la page équivalente
  autoReload: true,   // recharger un écran quand son fichier local (ou son dossier) change
  checkUpdates: true, // chercher une nouvelle version sur GitHub au lancement
  stats: true,        // statistiques d'usage anonymes (installation, lancement, comparaison)
  installSent: false, // l'événement « installation » n'est envoyé qu'une fois
  lastWhatsNew: '',   // dernière version dont le panneau « Nouveautés » a été montré
  projects: [],       // paires d'URL enregistrées : { name, left, right }
  currentProject: '',
  leftBase: '',       // racine de chaque écran pour les pages liées (dossier ou origine du site)
  rightBase: '',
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

// ---------------------------------------------------------------------------
// Historique de navigation de chaque écran (boutons Précédent / Suivant)
// ---------------------------------------------------------------------------
let activeSide = 'left'; // dernier écran cliqué : cible des raccourcis Précédent / Suivant

function sendNavState(side) {
  const history = panes[side]?.webContents.navigationHistory;
  if (history) sendToolbar('nav-state', { side, back: history.canGoBack(), forward: history.canGoForward() });
}

// ---------------------------------------------------------------------------
// Pages liées : « contact.html » dans la maquette ↔ « /contact/ » sur le site
// ---------------------------------------------------------------------------
// Racine d'un écran : dossier du fichier (file://) ou origine du site (http).
function baseOf(url) {
  try {
    const u = new URL(url);
    if (u.protocol === 'file:') return url.slice(0, url.split(/[?#]/)[0].lastIndexOf('/') + 1);
    if (u.protocol === 'http:' || u.protocol === 'https:') return u.origin + '/';
  } catch { /* URL invalide */ }
  return '';
}

// Clé commune à deux pages équivalentes : « contact.html » et « contact/ » donnent « contact ».
function pageKey(url, base) {
  if (!base || !url.startsWith(base)) return null;
  const rest = url.slice(base.length);
  const cut = rest.search(/[?#]/);
  const tail = cut === -1 ? '' : rest.slice(cut);
  const slug = (cut === -1 ? rest : rest.slice(0, cut))
    .replace(/\/+$/, '')
    .replace(/(^|\/)index\.(html?|php)$/i, '')
    .replace(/\.(html?|php)$/i, '');
  return { slug, tail };
}

// Adresse de la page équivalente sur l'autre écran.
// Deux sites web : même chemin exact. Fichier local ↔ site : contact.html ↔ /contact,
// avec ou sans « / » final selon ce qu'affiche déjà le site cible (WordPress : /contact/, Nuxt : /contact).
function pageUrl(sourceUrl, sourceBase, targetBase, targetCurrentUrl) {
  const isFile = (b) => b.startsWith('file:');
  if (!isFile(sourceBase) && !isFile(targetBase)) return targetBase + sourceUrl.slice(sourceBase.length);
  const key = pageKey(sourceUrl, sourceBase);
  if (!key) return null;
  const { slug, tail } = key;
  if (isFile(targetBase)) return `${targetBase}${slug || 'index'}.html${tail}`;
  let trailingSlash = true;
  try {
    const current = new URL(targetCurrentUrl).pathname;
    if (current !== '/') trailingSlash = current.endsWith('/');
  } catch { /* pas encore de page : convention WordPress par défaut */ }
  return `${targetBase}${slug}${slug && trailingSlash ? '/' : ''}${tail}`;
}

const withoutHash = (url) => url.split('#')[0];

const lastUrl = { left: '', right: '' };
const silentNav = { left: false, right: false }; // navigation déclenchée par l'autre écran ou par « Charger »
function markSilent(side) {
  silentNav[side] = true;
  setTimeout(() => { silentNav[side] = false; }, 5000);
}

function followLinkedPage(side, url) {
  const previous = lastUrl[side];
  lastUrl[side] = url;
  if (silentNav[side]) { silentNav[side] = false; return; }
  // Même page (rechargement, ou simple ancre #section) : rien à suivre.
  if (!state.linkedNav || withoutHash(url) === withoutHash(previous)) return;
  const target = other(side);
  const sourceBase = state[side + 'Base'];
  const targetBase = state[target + 'Base'];
  if (!sourceBase || !targetBase || !url.startsWith(sourceBase)) return;
  const targetCurrent = panes[target].webContents.getURL();
  const targetUrl = pageUrl(url, sourceBase, targetBase, targetCurrent);
  if (!targetUrl || withoutHash(targetUrl) === withoutHash(targetCurrent)) return;
  markSilent(target);
  panes[target].webContents.loadURL(targetUrl).catch(() => {});
}

// ---------------------------------------------------------------------------
// Rechargement automatique : un fichier du dossier de la page locale change → on recharge
// ---------------------------------------------------------------------------
const watchers = { left: null, right: null };
function watchLocal(side, url) {
  let dir = null;
  if (state.autoReload && url && url.startsWith('file:')) {
    try { dir = path.dirname(fileURLToPath(url)); } catch { /* chemin invalide */ }
  }
  if ((watchers[side]?.dir ?? null) === dir) return;
  watchers[side]?.watcher.close();
  watchers[side] = null;
  if (!dir) return;
  // Pas de surveillance récursive à la racine du disque ou du dossier personnel : trop large.
  const broad = dir === path.parse(dir).root || dir === app.getPath('home');
  try {
    let timer;
    const watcher = fs.watch(dir, { recursive: !broad }, (_event, file) => {
      if (file && /(^|[\\/])(node_modules|\.git)([\\/]|$)|\.DS_Store$/.test(file)) return;
      clearTimeout(timer);
      timer = setTimeout(() => panes[side]?.webContents.reload(), 250);
    });
    watcher.on('error', () => {});
    watchers[side] = { dir, watcher };
  } catch { /* dossier illisible : pas de rechargement automatique */ }
}

function goHistory(side, dir) {
  const history = panes[side]?.webContents.navigationHistory;
  if (!history) return;
  if (dir === 'back' && history.canGoBack()) history.goBack();
  if (dir === 'forward' && history.canGoForward()) history.goForward();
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
    sendNavState(side);
    followLinkedPage(side, url);
    watchLocal(side, url);
  });
  wc.on('did-navigate-in-page', (_e, url, isMainFrame) => {
    if (!isMainFrame) return;
    sendToolbar('url-changed', { side, url });
    sendNavState(side);
    followLinkedPage(side, url); // sites Nuxt, Next, React… : changement de page sans rechargement
  });
  wc.on('focus', () => { activeSide = side; });
  wc.on('did-fail-load', (_e, code, desc, url, isMainFrame) => {
    if (isMainFrame) silentNav[side] = false;
    if (isMainFrame && code !== -3) setStatus(side, `${side === 'left' ? T.screen1 : T.screen2}${lang === 'fr' ? ' : ' : ': '}${desc} (${url})`);
  });
  wc.on('dom-ready', () => {
    view.rendererReady = true;
    syncEmulation(view);
  });
  wc.on('render-process-gone', () => { view.rendererReady = false; view.emuOn = false; });
  wc.on('did-start-loading', () => setStatus(side, ''));
  wc.on('did-finish-load', () => {
    maybeSendCompare();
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
  if (whatsNewView) whatsNewView.setBounds({ x: 0, y: 0, width: w, height: h });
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
    if (whatsNewView) win.contentView.addChildView(whatsNewView); // le panneau « Nouveautés » reste au-dessus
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
  state[side + 'Base'] = baseOf(url); // racine utilisée par les pages liées
  markSilent(side);
  panes[side].webContents.loadURL(url).catch(() => {}); // l'erreur est remontée par did-fail-load
}

// ---------------------------------------------------------------------------
// Projets : paires d'URL enregistrées sous un nom
// ---------------------------------------------------------------------------
function saveProject(name) {
  name = String(name || '').trim().slice(0, 80);
  if (!name) return state;
  const projects = state.projects.filter((p) => p.name !== name);
  projects.push({ name, left: state.leftUrl, right: state.rightUrl });
  projects.sort((a, b) => a.name.localeCompare(b.name));
  return updateState({ projects, currentProject: name });
}

function openProject(name) {
  const project = state.projects.find((p) => p.name === name);
  if (!project) return updateState({ currentProject: '' });
  loadPane('left', project.left);
  loadPane('right', project.right);
  return updateState({ currentProject: name });
}

function deleteProject(name) {
  return updateState({
    projects: state.projects.filter((p) => p.name !== name),
    currentProject: state.currentProject === name ? '' : state.currentProject,
  });
}

// ---------------------------------------------------------------------------
// Mises à jour : compare la version installée à la dernière release GitHub
// ---------------------------------------------------------------------------
const REPO = (require('./package.json').repository?.url || '').match(/github\.com\/([^/]+\/[^/.]+)/)?.[1];
let updateInfo = null;

function isNewer(latest, current) {
  const a = latest.split('.').map(Number);
  const b = current.split('.').map(Number);
  for (let i = 0; i < 3; i++) if ((a[i] || 0) !== (b[i] || 0)) return (a[i] || 0) > (b[i] || 0);
  return false;
}

// ---------------------------------------------------------------------------
// Statistiques d'usage anonymes (Umami) : 3 événements, jamais d'URL ni de contenu.
// Envoyées seulement par l'app compilée, pas en développement ni pendant les tests.
// ---------------------------------------------------------------------------
const STATS = {
  endpoint: process.env.CALQUE_STATS_ENDPOINT || 'https://cloud.umami.is/api/send',
  website: '640207be-c054-4931-bc41-3a0415f33cfe',
  hostname: 'calque.julienbudin.fr',
};
const statsActive = () => state.stats && (app.isPackaged || !!process.env.CALQUE_STATS_ENDPOINT);
const OS_NAME = { darwin: 'mac', win32: 'windows', linux: 'linux' };

async function sendStat(name) {
  if (!statsActive()) return false;
  try {
    const res = await net.fetch(STATS.endpoint, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'User-Agent': app.userAgentFallback },
      body: JSON.stringify({
        type: 'event',
        payload: {
          website: STATS.website,
          hostname: STATS.hostname,
          url: '/app',
          language: lang,
          name,
          data: { os: OS_NAME[process.platform] || process.platform, arch: process.arch, version: app.getVersion() },
        },
      }),
    });
    return res.ok;
  } catch { return false; } // hors ligne : tant pis
}

async function sendLaunchStats() {
  if (!state.installSent && await sendStat('app-install')) updateState({ installSent: true });
  sendStat('app-launch');
}

// « app-compare » : une fois par session, quand les deux écrans affichent une page.
let compareSent = false;
function maybeSendCompare() {
  if (compareSent || !panes.left?.webContents.getURL() || !panes.right?.webContents.getURL()) return;
  compareSent = true;
  sendStat('app-compare');
}

// ---------------------------------------------------------------------------
// Panneau « Nouveautés » : affiché une fois après une mise à jour qui en apporte
// ---------------------------------------------------------------------------
const WHATS_NEW = '1.1'; // à changer quand whatsnew.html décrit une nouvelle version
let whatsNewView = null;

function showWhatsNew() {
  if (whatsNewView || !win) return;
  whatsNewView = new WebContentsView({
    webPreferences: { preload: path.join(__dirname, 'preload.js'), contextIsolation: true, nodeIntegration: false, sandbox: true },
  });
  whatsNewView.setBackgroundColor('#00000000');
  win.contentView.addChildView(whatsNewView);
  layout();
  whatsNewView.webContents.loadFile(path.join(__dirname, 'whatsnew.html'));
  whatsNewView.webContents.once('did-finish-load', () => whatsNewView?.webContents.focus());
}

function closeWhatsNew() {
  if (!whatsNewView) return;
  win?.contentView.removeChildView(whatsNewView);
  whatsNewView.webContents.close();
  whatsNewView = null;
  if (state.lastWhatsNew !== WHATS_NEW) updateState({ lastWhatsNew: WHATS_NEW });
}

async function checkForUpdate() {
  if (!state.checkUpdates || !REPO) return;
  try {
    const res = await net.fetch(`https://api.github.com/repos/${REPO}/releases/latest`, {
      headers: { Accept: 'application/vnd.github+json', 'User-Agent': 'Calque' },
    });
    if (!res.ok) return;
    const release = await res.json();
    const latest = String(release.tag_name || '').replace(/^v/, '');
    if (latest && isNewer(latest, app.getVersion())) {
      updateInfo = { version: latest, url: release.html_url };
      sendToolbar('update', updateInfo);
    }
  } catch { /* hors ligne : on réessaiera au prochain lancement */ }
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
  // Boutons latéraux de la souris (Windows, Linux) : précédent / suivant sur l'écran actif.
  win.on('app-command', (_e, cmd) => {
    if (cmd === 'browser-backward') goHistory(activeSide, 'back');
    if (cmd === 'browser-forward') goHistory(activeSide, 'forward');
  });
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
        { label: T.menuBack, accelerator: isMac ? 'Cmd+[' : 'Alt+Left', click: () => goHistory(activeSide, 'back') },
        { label: T.menuForward, accelerator: isMac ? 'Cmd+]' : 'Alt+Right', click: () => goHistory(activeSide, 'forward') },
        { type: 'separator' },
        { label: T.menuReload, accelerator: 'CmdOrCtrl+R', click: reloadBoth },
        { label: T.menuSync, accelerator: 'CmdOrCtrl+S', click: () => updateState({ syncEnabled: !state.syncEnabled }) },
        { label: T.menuOverlay, accelerator: 'CmdOrCtrl+O', click: () => updateState({ overlay: !state.overlay }) },
        { type: 'separator' },
        { label: T.menuAutoReload, type: 'checkbox', checked: state.autoReload, click: (item) => updateState({ autoReload: item.checked }) },
        { label: T.menuCheckUpdates, type: 'checkbox', checked: state.checkUpdates, click: (item) => { updateState({ checkUpdates: item.checked }); if (item.checked) checkForUpdate(); } },
        { label: T.menuStats, type: 'checkbox', checked: state.stats, click: (item) => updateState({ stats: item.checked }) },
        { type: 'separator' },
        { label: `${T.menuDevtools} — ${T.screen1}`, accelerator: 'Alt+CmdOrCtrl+1', click: () => panes.left.webContents.openDevTools({ mode: 'detach' }) },
        { label: `${T.menuDevtools} — ${T.screen2}`, accelerator: 'Alt+CmdOrCtrl+2', click: () => panes.right.webContents.openDevTools({ mode: 'detach' }) },
        { type: 'separator' },
        { role: 'togglefullscreen' },
      ],
    },
    { role: 'windowMenu' },
    {
      role: 'help',
      label: T.menuHelp,
      submenu: [
        { label: T.menuWhatsNew, click: showWhatsNew },
        { label: T.menuWebsite, click: () => shell.openExternal('https://calque.julienbudin.fr') },
      ],
    },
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
  if (state.autoReload !== before.autoReload) for (const side of ['left', 'right']) watchLocal(side, panes[side].webContents.getURL());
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
  updateState({ currentProject: '' });
});
ipcMain.on('reload-pane', (_e, { side, hard }) => {
  const wc = panes[side]?.webContents;
  if (!wc) return;
  if (!wc.getURL()) loadPane(side, state[side + 'Url']);
  else if (hard) wc.reloadIgnoringCache();
  else wc.reload();
});
ipcMain.handle('project-save', (_e, name) => saveProject(name));
ipcMain.handle('project-open', (_e, name) => openProject(name));
ipcMain.handle('project-delete', (_e, name) => deleteProject(name));
ipcMain.handle('get-update', () => updateInfo);
ipcMain.on('open-update', () => { if (updateInfo) shell.openExternal(updateInfo.url); });
ipcMain.on('whatsnew-close', closeWhatsNew);
ipcMain.on('reload-both', reloadBoth);
ipcMain.on('navigate', (_e, { side, dir }) => { activeSide = side; goHistory(side, dir); });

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
  setTimeout(checkForUpdate, 3000);
  setTimeout(sendLaunchStats, 2000);
  if (state.lastWhatsNew !== WHATS_NEW) win.webContents.once('did-finish-load', () => setTimeout(showWhatsNew, 600));
});
app.on('window-all-closed', () => app.quit());
