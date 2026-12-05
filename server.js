/*
 * Serveur local de l'overlay SAO — aucune dépendance (Node 18+).
 *   node server.js          -> http://localhost:7700 (uniquement ce PC)
 *   node server.js --lan    -> accessible depuis le réseau local (téléphone / tablette)
 *   --port 8080             change le port      --data <dossier>   autre dossier de sauvegarde
 *
 * API :
 *   GET  /api/state           état complet
 *   POST /api/set   {path, value} | {changes:[{path,value}]}
 *   POST /api/state {state}   remplace tout l'état (import / reset)
 *   POST /api/fx    {type, ...} effet ponctuel (annonce, animation...) diffusé aux overlays
 *   POST /api/report {kind, index, video, code, at} rapport d'un overlay (musique refusée...) relayé aux panneaux
 *   GET  /api/events          flux temps réel (Server-Sent Events)
 *   GET  /api/sounds          sons personnalisés présents dans sounds/
 *   PUT  /api/sounds/<nom>?ext=mp3   importe un son (corps = fichier brut)
 *   DELETE /api/sounds/<nom>  supprime un son personnalisé
 */
const http = require('http');
const fs = require('fs');
const path = require('path');
const os = require('os');
const DEFAULT_STATE = require('./assets/default-state.js');
const { clone, withDefaults, setPath, cleanState, cleanReport, SOUND_SLOTS, SOUND_EXTS } = require('./assets/common.js');

const ROOT = __dirname;
const DATA_DIR = path.resolve(argValue('--data') || path.join(ROOT, 'data'));
const SOUNDS_DIR = path.join(ROOT, 'sounds');
const STATE_FILE = path.join(DATA_DIR, 'state.json');
const LAN = process.argv.includes('--lan');
const HOST = LAN ? '0.0.0.0' : '127.0.0.1';
const PORT = parseInt(process.env.PORT || argValue('--port') || '7700', 10);

function argValue(name) {
  const i = process.argv.indexOf(name);
  return i > -1 ? process.argv[i + 1] : null;
}

/* ---------- État ---------- */
let state = clone(DEFAULT_STATE);
try {
  if (fs.existsSync(STATE_FILE)) state = withDefaults(DEFAULT_STATE, cleanState(JSON.parse(fs.readFileSync(STATE_FILE, 'utf8'))));
} catch (e) {
  console.warn('[!] state.json illisible, état par défaut utilisé :', e.message);
}

let saveTimer = null;
function saveSoon() {
  clearTimeout(saveTimer);
  saveTimer = setTimeout(() => {
    try {
      fs.mkdirSync(DATA_DIR, { recursive: true });
      fs.writeFileSync(STATE_FILE, JSON.stringify(state, null, 2));
    } catch (e) { console.warn('[!] Sauvegarde impossible :', e.message); }
  }, 250);
}

/* ---------- Temps réel (SSE) ---------- */
const clients = new Set();
function send(res, event, data) { res.write(`event: ${event}\ndata: ${JSON.stringify(data)}\n\n`); }
function broadcast(event, data) { for (const c of clients) send(c, event, data); }
function broadcastState() { broadcast('state', { state, now: Date.now() }); }
setInterval(() => { for (const c of clients) c.write(': ping\n\n'); }, 15000);

/* ---------- Sons personnalisés (dossier sounds/) ---------- */
const SOUND_NAME = /^([a-z]+)\.([a-z0-9]+)$/;
function listSounds() {
  const files = {};
  let names = [];
  try { names = fs.readdirSync(SOUNDS_DIR); } catch (e) { return files; }
  for (const n of names.sort()) {
    const m = n.toLowerCase().match(SOUND_NAME);
    if (!m || !SOUND_SLOTS.includes(m[1]) || !SOUND_EXTS.includes(m[2]) || files[m[1]]) continue;
    try {
      const st = fs.statSync(path.join(SOUNDS_DIR, n));
      if (st.isFile() && st.size > 0) files[m[1]] = { url: 'sounds/' + encodeURIComponent(n) + '?v=' + Math.round(st.mtimeMs), name: n };
    } catch (e) { /* fichier en cours d'écriture */ }
  }
  return files;
}
function removeSlotFiles(slot) {
  let names = [];
  try { names = fs.readdirSync(SOUNDS_DIR); } catch (e) { return; }
  for (const n of names) {
    const m = n.toLowerCase().match(SOUND_NAME);
    if (m && m[1] === slot && SOUND_EXTS.includes(m[2])) fs.unlinkSync(path.join(SOUNDS_DIR, n));
  }
}
let lastSounds = '';
function broadcastSounds(force) {
  const files = listSounds(), key = JSON.stringify(files);
  if (!force && key === lastSounds) return;
  lastSounds = key;
  broadcast('fx', { type: 'sounds', files });
}
try {
  fs.mkdirSync(SOUNDS_DIR, { recursive: true });
  lastSounds = JSON.stringify(listSounds());
  let watchTimer = null;
  fs.watch(SOUNDS_DIR, () => { clearTimeout(watchTimer); watchTimer = setTimeout(() => broadcastSounds(false), 400); });
} catch (e) { console.warn('[!] Dossier sounds/ non surveillé :', e.message); }

/* ---------- Fichiers statiques ---------- */
const MIME = {
  '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8', '.json': 'application/json; charset=utf-8',
  '.ttf': 'font/ttf', '.otf': 'font/otf', '.woff': 'font/woff', '.woff2': 'font/woff2',
  '.png': 'image/png', '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.gif': 'image/gif',
  '.svg': 'image/svg+xml', '.webp': 'image/webp', '.ico': 'image/x-icon',
  '.mp3': 'audio/mpeg', '.ogg': 'audio/ogg', '.wav': 'audio/wav', '.m4a': 'audio/mp4', '.webm': 'video/webm', '.mp4': 'video/mp4',
  '.txt': 'text/plain; charset=utf-8'
};

function serveStatic(req, res, pathname) {
  if (pathname === '/') pathname = '/control.html';
  const file = path.normalize(path.join(ROOT, decodeURIComponent(pathname)));
  if (!file.startsWith(ROOT + path.sep) || file.startsWith(DATA_DIR)) return notFound(res);
  fs.stat(file, (err, st) => {
    if (err || !st.isFile()) return notFound(res);
    res.writeHead(200, {
      'Content-Type': MIME[path.extname(file).toLowerCase()] || 'application/octet-stream',
      'Cache-Control': 'no-cache'
    });
    fs.createReadStream(file).pipe(res);
  });
}

function notFound(res) { res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' }); res.end('Introuvable'); }

function json(res, code, data) {
  res.writeHead(code, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' });
  res.end(JSON.stringify(data));
}

function readBody(req) {
  return new Promise((resolve, reject) => {
    let raw = '';
    req.on('data', (c) => { raw += c; if (raw.length > 2e6) { reject(new Error('trop gros')); req.destroy(); } });
    req.on('end', () => { try { resolve(raw ? JSON.parse(raw) : {}); } catch (e) { reject(e); } });
  });
}

function readRaw(req, limit) {
  return new Promise((resolve, reject) => {
    const chunks = [];
    let size = 0;
    req.on('data', (c) => {
      size += c.length;
      if (size > limit) { reject(new Error('Fichier trop lourd (10 Mo max)')); req.destroy(); return; }
      chunks.push(c);
    });
    req.on('end', () => resolve(Buffer.concat(chunks)));
    req.on('error', reject);
  });
}

/* ---------- Routes ---------- */
const server = http.createServer(async (req, res) => {
  const { pathname, searchParams } = new URL(req.url, 'http://localhost');
  try {
    if (pathname === '/api/events') {
      res.writeHead(200, {
        'Content-Type': 'text/event-stream; charset=utf-8',
        // no-store : sinon Chrome/OBS met le flux en cache et bloque les autres pages qui s'y connectent
        'Cache-Control': 'no-store', Connection: 'keep-alive', 'X-Accel-Buffering': 'no'
      });
      res.write('retry: 1500\n\n');
      clients.add(res);
      send(res, 'state', { state, now: Date.now() });
      req.on('close', () => clients.delete(res));
      return;
    }
    if (pathname === '/api/state' && req.method === 'GET') return json(res, 200, { state, now: Date.now() });
    if (pathname === '/api/sounds' && req.method === 'GET') return json(res, 200, { ok: true, files: listSounds() });

    const snd = pathname.match(/^\/api\/sounds\/([a-z]+)$/);
    if (snd && (req.method === 'PUT' || req.method === 'DELETE')) {
      const slot = snd[1];
      if (!SOUND_SLOTS.includes(slot)) return json(res, 400, { ok: false, error: 'Emplacement de son inconnu' });
      if (req.method === 'PUT') {
        const ext = String(searchParams.get('ext') || '').toLowerCase();
        if (!SOUND_EXTS.includes(ext)) return json(res, 400, { ok: false, error: 'Format non pris en charge (mp3, ogg, wav, m4a)' });
        const buf = await readRaw(req, 10 * 1024 * 1024);
        if (!buf.length) return json(res, 400, { ok: false, error: 'Fichier vide' });
        fs.mkdirSync(SOUNDS_DIR, { recursive: true });
        removeSlotFiles(slot);
        fs.writeFileSync(path.join(SOUNDS_DIR, slot + '.' + ext), buf);
      } else {
        removeSlotFiles(slot);
      }
      broadcastSounds(true);
      return json(res, 200, { ok: true, files: listSounds() });
    }

    if (req.method === 'POST') {
      const body = await readBody(req);
      if (pathname === '/api/set') {
        const changes = Array.isArray(body.changes) ? body.changes : [body];
        for (const c of changes) if (c && typeof c.path === 'string') setPath(state, c.path, c.value);
        saveSoon(); broadcastState();
        return json(res, 200, { ok: true });
      }
      if (pathname === '/api/state') {
        state = withDefaults(DEFAULT_STATE, cleanState(body.state || {}));
        saveSoon(); broadcastState();
        return json(res, 200, { ok: true });
      }
      if (pathname === '/api/report') {
        broadcast('fx', Object.assign({ id: Date.now() + Math.random() }, cleanReport(body)));
        return json(res, 200, { ok: true });
      }
      if (pathname === '/api/fx') {
        broadcast('fx', Object.assign({ id: Date.now() + Math.random() }, body));
        return json(res, 200, { ok: true });
      }
    }
    if (req.method === 'GET' || req.method === 'HEAD') return serveStatic(req, res, pathname);
    notFound(res);
  } catch (e) {
    json(res, 400, { ok: false, error: e.message });
  }
});

server.on('error', (e) => {
  if (e.code === 'EADDRINUSE') console.error(`\n[!] Le port ${PORT} est déjà utilisé. Le serveur tourne peut-être déjà ?\n`);
  else console.error(e);
  process.exit(1);
});

server.listen(PORT, HOST, () => {
  const line = '═'.repeat(58);
  console.log(`\n╔${line}╗`);
  console.log('   SAO TOURNAMENT OVERLAY  —  SYSTEM ONLINE');
  console.log(`╚${line}╝\n`);
  console.log(`  Panneau de contrôle : http://localhost:${PORT}/control.html`);
  console.log(`  Overlay OBS         : http://localhost:${PORT}/overlay.html   (1920x1080)`);
  if (LAN) {
    for (const list of Object.values(os.networkInterfaces())) {
      for (const n of list || []) {
        if (n.family === 'IPv4' && !n.internal) console.log(`  Depuis le réseau    : http://${n.address}:${PORT}/control.html`);
      }
    }
  }
  console.log('\n  Laisse cette fenêtre ouverte pendant le stream. Ctrl+C pour arrêter.\n');
});
