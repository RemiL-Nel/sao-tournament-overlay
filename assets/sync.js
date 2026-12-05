/*
 * Synchronisation temps réel overlay <-> panneau de contrôle.
 * - Mode serveur (http://localhost:7700/...) : SSE + POST vers server.js
 * - Mode en ligne (https://…/r/<salle>/...) : WebSocket + POST vers le Worker Cloudflare (cloud/worker.js).
 *   Les modifications exigent la clé d'admin, passée dans l'URL du panneau (#key=…) et retenue par le navigateur.
 * - Mode local (fichier ouvert directement) : localStorage + BroadcastChannel (même navigateur uniquement)
 */
(function () {
  const LS_KEY = 'sao-overlay-state';
  const local = location.protocol === 'file:';
  const roomMatch = location.pathname.match(/\/r\/([a-z0-9]{6,32})\//);
  const room = !local && roomMatch ? roomMatch[1] : null;
  const cloud = !!room;
  let key = null;
  if (cloud) {
    const fromHash = new URLSearchParams(location.hash.slice(1)).get('key');
    try {
      if (fromHash) localStorage.setItem('sao-key-' + room, fromHash);
      key = fromHash || localStorage.getItem('sao-key-' + room);
    } catch (e) { key = fromHash; }
  }
  const authHeaders = () => (key ? { 'X-Overlay-Key': key } : {});
  const listeners = { state: [], fx: [], status: [] };
  let state = SAO.clone(SAO_DEFAULT_STATE);
  let clockOffset = 0; // heure serveur - heure locale
  let channel = null;
  let received = false;      // un état a déjà été reçu
  let lastStatus = null;

  const emit = (type, data) => {
    if (type === 'state') received = true;
    if (type === 'status') lastStatus = data;
    listeners[type].forEach((fn) => { try { fn(data); } catch (e) { console.error(e); } });
  };

  function setStatus(ok, label) { emit('status', { ok, label, local, cloud }); }

  function applyServerState(msg) {
    clockOffset = msg.now - Date.now();
    state = SAO.withDefaults(SAO_DEFAULT_STATE, msg.state);
    emit('state', state);
  }

  /* ---------- Mode en ligne (WebSocket vers la salle) ---------- */
  function connectCloud() {
    const wsUrl = new URL('api/ws', location.href);
    wsUrl.protocol = location.protocol === 'https:' ? 'wss:' : 'ws:';
    wsUrl.hash = '';
    let retry = 0, pingTimer = null;
    const okLabel = key ? 'En ligne' : 'En ligne (lecture seule)';
    function open() {
      let opened = false;
      const ws = new WebSocket(wsUrl.href);
      ws.onopen = () => {
        opened = true; retry = 0;
        setStatus(true, okLabel);
        clearInterval(pingTimer);
        pingTimer = setInterval(() => { if (ws.readyState === 1) ws.send('ping'); }, 25000);
      };
      ws.onmessage = (e) => {
        if (e.data === 'pong') return;
        let msg;
        try { msg = JSON.parse(e.data); } catch (err) { return; }
        if (msg.type === 'state') applyServerState(msg);
        else if (msg.type === 'fx') emit('fx', msg.fx);
      };
      ws.onclose = () => {
        clearInterval(pingTimer);
        const again = (ms) => setTimeout(open, ms);
        if (opened) { setStatus(false, 'Reconnexion…'); again(500); return; }
        // Échec dès la connexion : salle supprimée / lien faux, ou simple coupure réseau ?
        fetch('api/state', { cache: 'no-store' }).then((r) => {
          if (r.status === 404) { setStatus(false, 'Overlay introuvable : vérifie le lien'); again(30000); }
          else { setStatus(false, 'Reconnexion…'); again(Math.min(10000, 800 * 2 ** retry++)); }
        }, () => { setStatus(false, 'Hors ligne, reconnexion…'); again(Math.min(10000, 800 * 2 ** retry++)); });
      };
    }
    open();
  }

  /* ---------- Mode serveur ---------- */
  function connectServer() {
    // URL unique par page : évite que le navigateur (ou OBS) mette en attente une 2e connexion au même flux
    const es = new EventSource('api/events?c=' + Date.now().toString(36) + Math.random().toString(36).slice(2, 8));
    es.addEventListener('open', () => setStatus(true, 'Connecté'));
    es.addEventListener('error', () => setStatus(false, 'Reconnexion…'));
    es.addEventListener('state', (e) => applyServerState(JSON.parse(e.data)));
    es.addEventListener('fx', (e) => emit('fx', JSON.parse(e.data)));
  }

  function post(url, body) {
    return fetch(url, {
      method: 'POST',
      headers: Object.assign({ 'Content-Type': 'application/json' }, authHeaders()),
      body: JSON.stringify(body)
    }).then((r) => {
      if (r.status === 403) setStatus(false, 'Lecture seule : clé d\'admin absente de ce lien');
      return r;
    }, () => setStatus(false, 'Serveur injoignable'));
  }

  /* ---------- Mode local ---------- */
  function connectLocal() {
    try { const s = localStorage.getItem(LS_KEY); if (s) state = SAO.withDefaults(SAO_DEFAULT_STATE, JSON.parse(s)); } catch (e) {}
    try {
      channel = new BroadcastChannel('sao-overlay');
      channel.onmessage = (e) => {
        if (e.data.type === 'state') { state = e.data.state; emit('state', state); }
        if (e.data.type === 'fx') emit('fx', e.data.fx);
      };
    } catch (e) {}
    window.addEventListener('storage', (e) => {
      if (e.key === LS_KEY && e.newValue) { state = JSON.parse(e.newValue); emit('state', state); }
    });
    setStatus(true, 'Mode local (sans serveur)');
    setTimeout(() => emit('state', state), 0);
  }

  function commitLocal() {
    try { localStorage.setItem(LS_KEY, JSON.stringify(state)); } catch (e) {}
    if (channel) channel.postMessage({ type: 'state', state });
    emit('state', state);
  }

  /* ---------- API publique ---------- */
  window.SAOSync = {
    local,
    cloud,
    room,
    get key() { return key; },
    get canEdit() { return !cloud || !!key; },
    authHeaders,
    get state() { return state; },
    now: () => Date.now() + clockOffset,
    /* Un abonné tardif (script chargé après l'arrivée du premier état) reçoit aussitôt l'état courant. */
    on(type, fn) {
      listeners[type].push(fn);
      const call = (d) => setTimeout(() => { try { fn(d); } catch (e) { console.error(e); } }, 0);
      if (type === 'state' && received) call(state);
      if (type === 'status' && lastStatus) call(lastStatus);
    },

    /* set('p1.score', 2)  ou  set([{path, value}, ...]) */
    set(pathOrChanges, value) {
      const changes = Array.isArray(pathOrChanges) ? pathOrChanges : [{ path: pathOrChanges, value }];
      changes.forEach((c) => SAO.setPath(state, c.path, c.value));
      if (local) return commitLocal();
      emit('state', state); // réponse immédiate dans l'UI, le serveur confirmera
      return post('api/set', { changes });
    },

    replace(newState) {
      state = SAO.withDefaults(SAO_DEFAULT_STATE, newState);
      if (local) return commitLocal();
      emit('state', state);
      return post('api/state', { state });
    },

    /* Rapport d'un overlay vers les panneaux (ex : musique refusée par YouTube). Pas besoin de clé. */
    report(data) {
      if (local) { emit('fx', SAO.cleanReport(data)); return; }
      return fetch('api/report', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(data) }).catch(() => {});
    },

    fx(effect) {
      const fx = Object.assign({ id: Date.now() + Math.random() }, effect);
      if (local) {
        if (channel) channel.postMessage({ type: 'fx', fx });
        emit('fx', fx);
        return;
      }
      return post('api/fx', effect);
    }
  };

  if (local) connectLocal(); else if (cloud) connectCloud(); else connectServer();
})();
