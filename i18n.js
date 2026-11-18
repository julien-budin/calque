// Textes de l'interface, en anglais et en français.
// La langue suit celle du système (variable CALQUE_LANG=fr|en pour la forcer).
const { app } = require('electron');

const STRINGS = {
  en: {
    screen1: 'Screen 1',
    screen2: 'Screen 2',
    placeholderLeft: 'File, ~/ path or URL',
    placeholderRight: 'localhost:8080 or URL',
    load: 'Load',
    sync: 'Sync',
    modeTitle: 'Pixels: same position. %: same relative position, useful when pages differ in height.',
    reload: 'Reload',
    panes: 'Panes',
    panesTitle: 'Double-click: 50 / 50',
    overlay: 'Overlay',
    overlayTitle: 'Screen 1 shown see-through over Screen 2',
    opacity: 'Screen 1 opacity',
    screenSize: 'Screen size',
    paneWidth: 'Pane width',
    menuView: 'View',
    menuReload: 'Reload both screens',
    menuSync: 'Turn sync on or off',
    menuOverlay: 'Toggle overlay',
    menuDevtools: 'Developer tools',
  },
  fr: {
    screen1: 'Écran 1',
    screen2: 'Écran 2',
    placeholderLeft: 'Fichier, chemin ~/… ou URL',
    placeholderRight: 'localhost:8080 ou URL',
    load: 'Charger',
    sync: 'Synchro',
    modeTitle: 'Pixels : même position. % : même position relative, utile si les pages n\'ont pas la même hauteur.',
    reload: 'Recharger',
    panes: 'Volets',
    panesTitle: 'Double-clic : 50 / 50',
    overlay: 'Superposition',
    overlayTitle: 'Écran 1 en transparence sur l\'Écran 2',
    opacity: 'Opacité de l\'Écran 1',
    screenSize: 'Taille de l\'écran',
    paneWidth: 'Largeur du volet',
    menuView: 'Affichage',
    menuReload: 'Recharger les deux écrans',
    menuSync: 'Activer / désactiver la synchro',
    menuOverlay: 'Basculer la superposition',
    menuDevtools: 'Outils de développement',
  },
};

// À appeler une fois l'app prête (la langue du système n'est connue qu'à ce moment).
function detectLang() {
  const forced = process.env.CALQUE_LANG;
  if (forced && STRINGS[forced]) return forced;
  const prefs = app.getPreferredSystemLanguages?.() || [];
  const first = (prefs[0] || app.getLocale() || 'en').toLowerCase();
  return first.startsWith('fr') ? 'fr' : 'en';
}

module.exports = { STRINGS, detectLang };
