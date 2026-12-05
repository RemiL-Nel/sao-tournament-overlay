/* Prépare cloud/dist : les fichiers statiques publiés avec le Worker (pages, scripts, polices). */
const fs = require('fs');
const path = require('path');

const ROOT = path.join(__dirname, '..');
const DIST = path.join(__dirname, 'dist');
const COPY = ['overlay.html', 'control.html', 'assets', 'fonts'];

fs.rmSync(DIST, { recursive: true, force: true });
fs.mkdirSync(DIST, { recursive: true });
for (const item of COPY) fs.cpSync(path.join(ROOT, item), path.join(DIST, item), { recursive: true });
fs.cpSync(path.join(__dirname, 'public'), DIST, { recursive: true });
console.log('cloud/dist prêt');
