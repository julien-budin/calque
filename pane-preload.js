// Preload injecté dans chaque volet (maquette et WordPress).
// Écoute le scroll, envoie la position au processus principal, et applique
// les positions reçues de l'autre volet sans les renvoyer (anti-boucle).
const { ipcRenderer } = require('electron');

let ignoreUntil = 0;  // pendant ce délai, les scrolls sont ceux qu'on vient d'appliquer : on ne les renvoie pas
let pending = false;

function maxScroll() {
  const el = document.scrollingElement || document.documentElement;
  return {
    x: Math.max(0, el.scrollWidth - window.innerWidth),
    y: Math.max(0, el.scrollHeight - window.innerHeight),
  };
}

function report() {
  const max = maxScroll();
  ipcRenderer.send('pane-scroll', {
    x: window.scrollX,
    y: window.scrollY,
    px: max.x ? window.scrollX / max.x : 0,  // position en fraction de la page (0…1)
    py: max.y ? window.scrollY / max.y : 0,
  });
}

window.addEventListener('scroll', () => {
  if (Date.now() < ignoreUntil || pending) return;
  pending = true;
  requestAnimationFrame(() => {   // au plus un envoi par frame
    pending = false;
    if (Date.now() >= ignoreUntil) report();
  });
}, { passive: true });

ipcRenderer.on('apply-scroll', (_e, pos) => {
  let x = pos.x;
  let y = pos.y;
  if (pos.mode === 'pct') {
    const max = maxScroll();
    x = pos.px * max.x;
    y = pos.py * max.y;
  }
  ignoreUntil = Date.now() + 100;
  window.scrollTo({ left: x, top: y, behavior: 'instant' });
});

ipcRenderer.on('report-scroll', report);
