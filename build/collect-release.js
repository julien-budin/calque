// Rassemble dans release/ uniquement les fichiers à publier sur GitHub,
// avec un fichier de sommes de contrôle SHA-256.
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');

const root = path.join(__dirname, '..');
const dist = path.join(root, 'dist');
const out = path.join(root, 'release');
const files = ['Calque-mac.dmg', 'Calque-windows-setup.exe', 'Calque-linux-x86_64.AppImage', 'Calque-linux-arm64.AppImage'];

fs.rmSync(out, { recursive: true, force: true });
fs.mkdirSync(out);
const sums = [];
for (const f of files) {
  const src = path.join(dist, f);
  if (!fs.existsSync(src)) { console.error(`✗ manquant : ${f}`); process.exitCode = 1; continue; }
  fs.copyFileSync(src, path.join(out, f));
  sums.push(`${crypto.createHash('sha256').update(fs.readFileSync(src)).digest('hex')}  ${f}`);
  console.log(`✓ ${f}  (${(fs.statSync(src).size / 1e6).toFixed(0)} Mo)`);
}
fs.writeFileSync(path.join(out, 'SHA256SUMS.txt'), sums.join('\n') + '\n');
