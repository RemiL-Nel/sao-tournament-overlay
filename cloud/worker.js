/*
 * Version hébergée de l'overlay (Cloudflare Workers + Durable Objects).
 *
 * Chaque overlay est une « salle » isolée, identifiée par un code :
 *   /                          page d'accueil : créer un overlay / retrouver les siens
 *   POST /api/rooms            crée une salle -> { room, key }
 *   /r/<salle>/control.html    panneau de contrôle (la clé d'admin est dans le #key=… de l'URL)
 *   /r/<salle>/overlay.html    overlay pour OBS (lecture seule, sans clé)
 *   /r/<salle>/api/...         même API que server.js, servie par le Durable Object de la salle
 *                              (écriture avec la clé, sauf /api/report : rapport d'un overlay vers les panneaux)
 *   /r/<salle>/sounds/...      sons personnalisés de la salle
 *
 * Les pages utilisent des URL relatives (api/…, sounds/…, assets/…) : elles fonctionnent
 * à l'identique avec le serveur local (server.js) et ici.
 */
import { DurableObject } from 'cloudflare:workers';
import DEFAULT_STATE from '../assets/default-state.js';
import SAO from '../assets/common.js';

const { clone, withDefaults, setPath, cleanState, cleanReport, SOUND_SLOTS, SOUND_EXTS } = SAO;

const ROOM_RE = /^[a-z0-9]{6,32}$/;
const MAX_JSON = 256 * 1024;            // corps JSON max (état complet)
const MAX_SOUND = 5 * 1024 * 1024;      // 5 Mo par son en ligne
const CHUNK = 1024 * 1024;              // découpage des sons dans le stockage (2 Mo max par valeur)
const EXPIRE_MS = 180 * 24 * 3600e3;    // salle supprimée après 180 jours sans aucune modification
const SOUND_MIME = { mp3: 'audio/mpeg', ogg: 'audio/ogg', wav: 'audio/wav', m4a: 'audio/mp4' };

const json = (data, status = 200) => new Response(JSON.stringify(data), {
  status, headers: { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' }
});

function randomId(len) {
  const abc = 'abcdefghijkmnpqrstuvwxyz23456789'; // sans 0/o/1/l pour se recopier facilement
  const bytes = crypto.getRandomValues(new Uint8Array(len));
  return Array.from(bytes, (b) => abc[b % abc.length]).join('');
}

function sameKey(a, b) {
  if (typeof a !== 'string' || typeof b !== 'string' || a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return diff === 0;
}

/* ==========================================================================
   Une salle = un Durable Object : état, clé d'admin, sons, connexions temps réel
   ========================================================================== */
export class Room extends DurableObject {
  constructor(ctx, env) {
    super(ctx, env);
    // Répond aux « ping » des pages sans réveiller l'objet (WebSocket Hibernation)
    ctx.setWebSocketAutoResponse(new WebSocketRequestResponsePair('ping', 'pong'));
    this.loaded = null;
  }

  load() {
    if (!this.loaded) {
      this.loaded = (async () => {
        const [state, key, sounds] = await Promise.all([
          this.ctx.storage.get('state'), this.ctx.storage.get('key'), this.ctx.storage.get('sounds')
        ]);
        this.key = key || null;
        this.state = state ? withDefaults(DEFAULT_STATE, cleanState(state)) : clone(DEFAULT_STATE);
        this.sounds = sounds || {};
      })();
    }
    return this.loaded;
  }

  /* Appelé par le Worker à la création de la salle (RPC). */
  async init(key) {
    await this.load();
    if (this.key) return false; // code déjà pris
    this.key = key;
    await this.ctx.storage.put({ key, state: this.state, created: Date.now() });
    await this.touch(true);
    return true;
  }

  async touch(force) {
    const now = Date.now();
    if (!force && this.lastTouch && now - this.lastTouch < 3600e3) return;
    this.lastTouch = now;
    await this.ctx.storage.setAlarm(now + EXPIRE_MS);
  }

  async alarm() {
    if (this.ctx.getWebSockets().length) { await this.touch(true); return; }
    await this.ctx.storage.deleteAll();
    this.loaded = null;
  }

  broadcast(type, data) {
    const msg = JSON.stringify(Object.assign({ type }, data));
    for (const ws of this.ctx.getWebSockets()) { try { ws.send(msg); } catch (e) { /* fermée */ } }
  }

  broadcastState() { this.broadcast('state', { state: this.state, now: Date.now() }); }

  async saveState() {
    await this.ctx.storage.put('state', this.state);
    await this.touch(false);
  }

  soundFiles() {
    const files = {};
    for (const slot of SOUND_SLOTS) {
      const s = this.sounds[slot];
      if (s) files[slot] = { url: `sounds/${slot}.${s.ext}?v=${s.v}`, name: s.name || `${slot}.${s.ext}` };
    }
    return files;
  }

  async removeSound(slot) {
    const s = this.sounds[slot];
    if (!s) return;
    const keys = [];
    for (let i = 0; i < s.chunks; i++) keys.push(`snd:${slot}:${i}`);
    if (keys.length) await this.ctx.storage.delete(keys);
    delete this.sounds[slot];
  }

  async fetch(request) {
    await this.load();
    if (!this.key) return json({ ok: false, error: 'Overlay introuvable (lien invalide ou supprimé)' }, 404);

    const url = new URL(request.url);
    const p = url.pathname;
    const method = request.method;

    /* ----- Lecture (overlay, sans clé) ----- */
    if (p === '/api/ws') {
      if (request.headers.get('Upgrade') !== 'websocket') return json({ ok: false, error: 'WebSocket attendu' }, 426);
      const [client, server] = Object.values(new WebSocketPair());
      this.ctx.acceptWebSocket(server);
      server.send(JSON.stringify({ type: 'state', state: this.state, now: Date.now() }));
      return new Response(null, { status: 101, webSocket: client });
    }
    if (p === '/api/state' && method === 'GET') return json({ state: this.state, now: Date.now() });
    if (p === '/api/sounds' && method === 'GET') return json({ ok: true, files: this.soundFiles() });

    const file = p.match(/^\/sounds\/([a-z]+)\.([a-z0-9]+)$/);
    if (file && (method === 'GET' || method === 'HEAD')) {
      const s = this.sounds[file[1]];
      if (!s || s.ext !== file[2]) return new Response('Introuvable', { status: 404 });
      const headers = {
        'Content-Type': SOUND_MIME[s.ext] || 'application/octet-stream',
        'Content-Length': String(s.size),
        'Cache-Control': 'public, max-age=31536000, immutable'
      };
      if (method === 'HEAD') return new Response(null, { headers });
      const keys = Array.from({ length: s.chunks }, (_, i) => `snd:${file[1]}:${i}`);
      const parts = await this.ctx.storage.get(keys);
      const out = new Uint8Array(s.size);
      let off = 0;
      for (const k of keys) { const c = new Uint8Array(parts.get(k) || new ArrayBuffer(0)); out.set(c, off); off += c.byteLength; }
      return new Response(out, { headers });
    }

    /* Rapport d'un overlay (sans clé, limité) : relayé aux panneaux, ne modifie rien */
    if (p === '/api/report' && method === 'POST') {
      const now = Date.now();
      if (!this.reports || now - this.reports.t > 60000) this.reports = { t: now, n: 0 };
      if (++this.reports.n > 30) return json({ ok: false, error: 'Trop de rapports' }, 429);
      let body = {};
      try { body = JSON.parse((await request.text()).slice(0, 2000)); } catch (e) { /* ignoré */ }
      this.broadcast('fx', { fx: Object.assign({ id: now + Math.random() }, cleanReport(body)) });
      return json({ ok: true });
    }

    /* ----- Écriture (panneau de contrôle, clé obligatoire) ----- */
    if (method === 'GET' || method === 'HEAD') return new Response('Introuvable', { status: 404 });
    if (!sameKey(request.headers.get('X-Overlay-Key'), this.key)) {
      return json({ ok: false, error: 'Clé d\'admin manquante ou invalide : ce lien est en lecture seule' }, 403);
    }

    const snd = p.match(/^\/api\/sounds\/([a-z]+)$/);
    if (snd && (method === 'PUT' || method === 'DELETE')) {
      const slot = snd[1];
      if (!SOUND_SLOTS.includes(slot)) return json({ ok: false, error: 'Emplacement de son inconnu' }, 400);
      if (method === 'PUT') {
        const ext = String(url.searchParams.get('ext') || '').toLowerCase();
        if (!SOUND_EXTS.includes(ext)) return json({ ok: false, error: 'Format non pris en charge (mp3, ogg, wav, m4a)' }, 400);
        if (+request.headers.get('Content-Length') > MAX_SOUND) return json({ ok: false, error: 'Fichier trop lourd (5 Mo max en ligne)' }, 413);
        const buf = new Uint8Array(await request.arrayBuffer());
        if (!buf.byteLength) return json({ ok: false, error: 'Fichier vide' }, 400);
        if (buf.byteLength > MAX_SOUND) return json({ ok: false, error: 'Fichier trop lourd (5 Mo max en ligne)' }, 413);
        await this.removeSound(slot);
        const entries = {};
        let chunks = 0;
        for (let off = 0; off < buf.byteLength; off += CHUNK) entries[`snd:${slot}:${chunks++}`] = buf.slice(off, off + CHUNK).buffer;
        await this.ctx.storage.put(entries);
        const name = (url.searchParams.get('name') || '').replace(/[^\w .()-]/g, '').slice(0, 80);
        this.sounds[slot] = { ext, size: buf.byteLength, chunks, v: Date.now(), name: name || `${slot}.${ext}` };
      } else {
        await this.removeSound(slot);
      }
      await this.ctx.storage.put('sounds', this.sounds);
      await this.touch(false);
      const files = this.soundFiles();
      this.broadcast('fx', { fx: { type: 'sounds', files } });
      return json({ ok: true, files });
    }

    if (method !== 'POST') return json({ ok: false, error: 'Méthode non prise en charge' }, 405);
    const raw = await request.text();
    if (raw.length > MAX_JSON) return json({ ok: false, error: 'Données trop volumineuses' }, 413);
    let body;
    try { body = raw ? JSON.parse(raw) : {}; } catch (e) { return json({ ok: false, error: 'JSON invalide' }, 400); }

    if (p === '/api/set') {
      const changes = Array.isArray(body.changes) ? body.changes : [body];
      for (const c of changes) if (c && typeof c.path === 'string') setPath(this.state, c.path, c.value);
      await this.saveState();
      this.broadcastState();
      return json({ ok: true });
    }
    if (p === '/api/state') {
      this.state = withDefaults(DEFAULT_STATE, cleanState(body.state || {}));
      await this.saveState();
      this.broadcastState();
      return json({ ok: true });
    }
    if (p === '/api/fx') {
      this.broadcast('fx', { fx: Object.assign({ id: Date.now() + Math.random() }, body) });
      return json({ ok: true });
    }
    return json({ ok: false, error: 'Introuvable' }, 404);
  }

  webSocketMessage() { /* les pages n'envoient que des « ping » (réponse automatique) */ }

  webSocketClose(ws, code) {
    try { ws.close(code === 1005 || code === 1006 ? 1000 : code, 'fermeture'); } catch (e) { /* déjà fermée */ }
  }

  webSocketError(ws) {
    try { ws.close(1011, 'erreur'); } catch (e) { /* déjà fermée */ }
  }
}

/* ==========================================================================
   Routage
   ========================================================================== */
export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    const path = url.pathname;

    if (path === '/api/rooms' && request.method === 'POST') {
      for (let attempt = 0; attempt < 5; attempt++) {
        const room = randomId(10), key = randomId(24);
        const stub = env.ROOMS.get(env.ROOMS.idFromName(room));
        if (await stub.init(key)) return json({ ok: true, room, key });
      }
      return json({ ok: false, error: 'Création impossible, réessaie' }, 500);
    }

    const m = path.match(/^\/r\/([^/]+)(\/.*)?$/);
    if (m) {
      const room = m[1].toLowerCase();
      if (!ROOM_RE.test(room)) return new Response('Code d\'overlay invalide', { status: 404 });
      const rest = m[2] || '';
      // /r/<salle> et /r/<salle>/ -> panneau (le #key=… de l'URL est conservé par le navigateur)
      if (rest === '' || rest === '/') return Response.redirect(`${url.origin}/r/${room}/control.html`, 302);
      if (rest.startsWith('/api/') || rest.startsWith('/sounds/')) {
        const target = new URL(url);
        target.pathname = rest;
        return env.ROOMS.get(env.ROOMS.idFromName(room)).fetch(new Request(target, request));
      }
      const asset = new URL(url);
      asset.pathname = rest;
      return env.ASSETS.fetch(new Request(asset, request));
    }

    if (path === '/' || path === '/index.html') {
      const home = new URL(url);
      home.pathname = '/index.html';
      return env.ASSETS.fetch(new Request(home, request));
    }
    return env.ASSETS.fetch(request);
  }
};
