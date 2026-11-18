// Signature ad-hoc (anonyme, gratuite) du .app après packaging.
// Sans elle, la signature d'Electron est cassée par le packaging et macOS
// affiche « l'app est endommagée » chez ceux qui la téléchargent.
const { execFileSync } = require('child_process');
const path = require('path');

exports.default = async function (context) {
  if (context.electronPlatformName !== 'darwin') return;
  // Build universel : on ne signe pas les deux moitiés intermédiaires (x64, arm64), seulement l'app fusionnée.
  if (/-temp$/.test(context.appOutDir)) return;
  const app = path.join(context.appOutDir, `${context.packager.appInfo.productFilename}.app`);
  execFileSync('codesign', ['--force', '--deep', '--sign', '-', app], { stdio: 'inherit' });
};
