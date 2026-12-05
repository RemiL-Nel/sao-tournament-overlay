/*
 * Synchronisation temps réel overlay <-> panneau de contrôle.
 * - Mode serveur (http://localhost:7700/...) : SSE + POST vers server.js
 * - Mode local (fichier ouvert directement) : localStorage + BroadcastChannel (même navigateur uniquement)
 */
(function () {
  const LS_KEY = 'sao-overlay-state';
  const local = location.protocol === 'file:';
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

  function setStatus(ok, label) { emit('status', { ok, label, local }); }

  /* ---------- Mode serveur ---------- */
  function connectServer() {
    // URL unique par page : évite que le navigateur (ou OBS) mette en attente une 2e connexion au même flux
    const es = new EventSource('api/events?c=' + Date.now().toString(36) + Math.random().toString(36).slice(2, 8));
    es.addEventListener('open', () => setStatus(true, 'Connecté'));
    es.addEventListener('error', () => setStatus(false, 'Reconnexion…'));
    es.addEventListener('state', (e) => {
      const msg = JSON.parse(e.data);
      clockOffset = msg.now - Date.now();
      state = SAO.withDefaults(SAO_DEFAULT_STATE, msg.state);
      emit('state', state);
    });
    es.addEventListener('fx', (e) => emit('fx', JSON.parse(e.data)));
  }

  function post(url, body) {
    return fetch(url, {
      method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body)
    }).catch(() => setStatus(false, 'Serveur injoignable'));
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

  if (local) connectLocal(); else connectServer();
})();
