// Génère les petites captures du panneau « Nouveautés » (whatsnew/*.png), en français et en anglais.
// Usage : npx electron scripts/whatsnew-shots.js   (lancé deux fois, une par langue, automatiquement)
const { app, BrowserWindow } = require('electron');
const path = require('path');
const fs = require('fs');
const os = require('os');
const { execFileSync } = require('child_process');

const LANG = process.env.CALQUE_LANG;
if (!LANG) { // relance le script pour chaque langue
  for (const l of ['fr', 'en']) execFileSync(process.execPath, [__filename], { env: { ...process.env, CALQUE_LANG: l }, stdio: 'inherit' });
  process.exit(0);
}

const ROOT = path.join(__dirname, '..');
const OUT = path.join(ROOT, 'whatsnew');
const ud = fs.mkdtempSync(path.join(os.tmpdir(), 'calque-shots-'));
app.setPath('userData', ud);
// La démo est servie en http://localhost pour n'afficher aucun chemin du disque dans les captures.
const http = require('http');
http.createServer((req, res) => {
  const file = path.join(ROOT, 'demo', req.url.includes('wordpress') ? 'wordpress.html' : 'maquette.html');
  res.setHeader('content-type', 'text/html; charset=utf-8');
  res.end(fs.readFileSync(file));
}).listen(8099);
const demo = (f) => `http://localhost:8099/${f === 'maquette.html' ? 'collections' : 'collections/noel?wordpress'}`;
fs.writeFileSync(path.join(ud, 'settings.json'), JSON.stringify({
  leftUrl: demo('maquette.html'), rightUrl: demo('wordpress.html'), linkedNav: true, checkUpdates: false, stats: false, lastWhatsNew: '1.1',
  projects: [{ name: LANG === 'fr' ? 'Boutique Fève' : 'Fève shop', left: demo('maquette.html'), right: demo('wordpress.html') }],
  currentProject: LANG === 'fr' ? 'Boutique Fève' : 'Fève shop',
}));
require(path.join(ROOT, 'main.js'));
const wait = (ms) => new Promise((r) => setTimeout(r, ms));

app.whenReady().then(async () => {
  await wait(2000);
  const win = BrowserWindow.getAllWindows().find((w) => w.webContents.getURL().endsWith('index.html'));
  win.setContentSize(1440, 900);
  const L = win.contentView.children.find((v) => v.webContents.getURL().endsWith('/collections'));
  // Une navigation dans l'écran 1, pour que « Précédent » soit actif sur la capture
  await L.webContents.loadURL('http://localhost:8099/collections/noel');
  await wait(1500);
  const tb = (js) => win.webContents.executeJavaScript(js);
  const back = await tb(`document.querySelector('.nav-back[data-side=left]').disabled`);
  if (back) throw new Error('Précédent devrait être actif');
  const rect = (sel, pad = 6, width) => tb(`(() => { const r = document.querySelector(${JSON.stringify(sel)}).getBoundingClientRect();
    return { x: Math.max(0, Math.round(r.left - ${pad})), y: Math.max(0, Math.round(r.top - ${pad})), width: Math.round(${width ?? 'r.width'} + ${pad * 2}), height: Math.round(r.height + ${pad * 2}) }; })()`);
  const shots = {
    // Boutons + nom de l'écran + début de l'URL
    nav: await rect('.url[data-n="1"]', 6, 215),
    linked: await rect('#linked', 8),
    project: await rect('#projects', 6),
  };
  for (const [name, r] of Object.entries(shots)) {
    const img = await win.webContents.capturePage(r);
    fs.writeFileSync(path.join(OUT, `${name}-${LANG}.png`), img.toPNG());
    console.log('✓', `${name}-${LANG}.png`, `${r.width}×${r.height}`);
  }
  app.quit();
});
