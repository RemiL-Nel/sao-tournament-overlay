/* ==========================================================================
   MUSIQUES YOUTUBE — jouées par l'overlay (donc par OBS), pilotées depuis le panneau.
   Deux lecteurs YouTube invisibles se relaient : au changement de musique, la nouvelle
   démarre à volume nul puis monte pendant que l'ancienne descend (fondu à puissance
   constante). La musique tourne en boucle. Le fondu ne commence qu'une fois la nouvelle
   vidéo réellement lancée, pour qu'il n'y ait pas de blanc pendant le chargement.

   Pas de musique dans l'aperçu du panneau, ni avec ?mute=1 ou ?music=0 (sources OBS en double).
   ========================================================================== */
(() => {
  const params = new URLSearchParams(location.search);
  if (location.protocol === 'file:' || params.has('preview') || params.has('mute') || params.get('music') === '0') return;

  const TICK = 50;               // ms entre deux pas de volume
  const VOL_RAMP = 0.4;          // s pour aller de 0 à 100 % quand on bouge le curseur de volume
  const decks = [];              // { player, ready, level, fade, key, track, waiting, resume }
  let active = -1;               // lecteur qui joue (ou qui monte) en dernier
  let wantKey = null;            // musique demandée par le panneau (null = silence)
  let target = 0.4, vol = 0.4;   // volume demandé / volume appliqué (lissé)
  let fadeSec = 3;
  let firstState = true;
  let timer = null;

  /* ---------- Chargement de l'API YouTube ---------- */
  let apiPromise = null;
  function loadApi() {
    if (apiPromise) return apiPromise;
    apiPromise = new Promise((resolve, reject) => {
      if (window.YT && window.YT.Player) return resolve(window.YT);
      const prev = window.onYouTubeIframeAPIReady;
      window.onYouTubeIframeAPIReady = () => { if (prev) prev(); resolve(window.YT); };
      const s = document.createElement('script');
      s.src = 'https://www.youtube.com/iframe_api';
      s.onerror = () => { apiPromise = null; reject(new Error('API YouTube injoignable')); };
      document.head.appendChild(s);
    });
    return apiPromise;
  }

  function box() {
    let el = document.getElementById('music-players');
    if (!el) {
      el = document.createElement('div');
      el.id = 'music-players';
      el.setAttribute('aria-hidden', 'true');
      // Dans la fenêtre (un lecteur hors écran peut être mis en pause par le navigateur) mais invisible
      el.style.cssText = 'position:fixed;left:0;bottom:0;width:320px;height:180px;opacity:0;pointer-events:none;z-index:-1;overflow:hidden';
      document.body.appendChild(el);
    }
    return el;
  }

  function makeDeck(YT, i) {
    const d = { level: 0, fade: null, key: null, track: null, waiting: null, resume: 0, applied: -1 };
    const host = document.createElement('div');
    box().appendChild(host);
    d.ready = new Promise((resolve) => {
      d.player = new YT.Player(host, {
        width: 320, height: 180,
        playerVars: { autoplay: 0, controls: 0, disablekb: 1, fs: 0, iv_load_policy: 3, rel: 0, playsinline: 1, origin: location.origin },
        events: {
          onReady: () => { d.player.setVolume(0); d.player.unMute(); resolve(); },
          onStateChange: (e) => onState(d, e.data),
          onError: (e) => onError(d, e.data)
        }
      });
    });
    decks[i] = d;
    return d;
  }

  let decksPromise = null;
  function getDecks() {
    if (!decksPromise) {
      decksPromise = loadApi().then((YT) => Promise.all([makeDeck(YT, 0).ready, makeDeck(YT, 1).ready]));
      decksPromise.catch((e) => { console.warn('[musique]', e.message); decksPromise = null; });
    }
    return decksPromise;
  }

  /* ---------- Volume et fondus ---------- */
  // Courbes à puissance constante : pas de creux de volume au milieu du fondu enchaîné
  const curve = (from, to, t) => (to > from ? from + (to - from) * Math.sin(t * Math.PI / 2) : to + (from - to) * Math.cos(t * Math.PI / 2));

  function fadeTo(d, to, sec, done) {
    if (sec <= 0) { d.level = to; d.fade = null; apply(d); if (done) done(); return; }
    d.fade = { from: d.level, to, t0: performance.now(), dur: sec * 1000, done };
    run();
  }

  function apply(d) {
    if (!d.player || !d.player.setVolume) return;
    const v = Math.round(Math.max(0, Math.min(1, d.level * vol)) * 100);
    if (v !== d.applied) { d.applied = v; try { d.player.setVolume(v); } catch (e) { /* lecteur pas prêt */ } }
  }

  function step() {
    const now = performance.now();
    const maxStep = TICK / 1000 / VOL_RAMP;
    vol = Math.abs(target - vol) <= maxStep ? target : vol + Math.sign(target - vol) * maxStep;
    let busy = vol !== target;
    decks.forEach((d) => {
      if (d.fade) {
        const t = Math.min(1, (now - d.fade.t0) / d.fade.dur);
        d.level = curve(d.fade.from, d.fade.to, t);
        if (t >= 1) { const done = d.fade.done; d.fade = null; if (done) done(); }
        else busy = true;
      }
      apply(d);
    });
    if (!busy) { clearInterval(timer); timer = null; }
  }
  function run() { if (!timer) timer = setInterval(step, TICK); }

  /* ---------- Lecture ---------- */
  function silence(d) {
    fadeTo(d, 0, fadeSec, () => { if (d.key !== wantKey || !wantKey) { try { d.player.pauseVideo(); } catch (e) { /* déjà arrêté */ } d.key = null; } });
  }

  async function playTrack(track, key, resume) {
    await getDecks();
    if (wantKey !== key) return;                         // une autre musique a été demandée entre-temps
    const cur = decks[active];
    if (cur && cur.key === key) { fadeTo(cur, 1, fadeSec); return; }   // déjà en cours (ex : retour arrière pendant un fondu)
    const next = decks[active === 0 ? 1 : 0];
    next.fade = null; next.level = 0; next.applied = -1; apply(next);
    next.key = key; next.track = track; next.waiting = key; next.resume = resume;
    next.player.loadVideoById({ videoId: track.id, startSeconds: track.start });
  }

  function onState(d, st) {
    const YT = window.YT;
    if (st === YT.PlayerState.PLAYING && d.waiting && d.waiting === wantKey) {
      d.waiting = null;
      if (d.resume > 0) {   // la source OBS vient d'être (re)chargée : reprendre où en est la musique
        const dur = d.player.getDuration() || 0, len = dur - d.track.start;
        if (len > 5) d.player.seekTo(d.track.start + (d.resume % len), true);
        d.resume = 0;
      }
      const old = decks.filter((o) => o !== d && o.key);
      active = decks.indexOf(d);
      fadeTo(d, 1, fadeSec);
      old.forEach(silence);
    } else if (st === YT.PlayerState.PLAYING && !d.waiting && !d.fade && d.level === 0 && (!wantKey || d.key !== wantKey)) {
      d.player.pauseVideo();                         // démarrée après un « Arrêter » : on la coupe
      d.key = null;
    } else if (st === YT.PlayerState.ENDED && d.key && d.key === wantKey) {
      d.player.seekTo(d.track.start || 0, true);    // boucle
      d.player.playVideo();
    }
  }

  function onError(d, code) {
    const why = { 2: 'lien invalide', 5: 'lecture HTML5 impossible', 100: 'vidéo introuvable ou privée', 101: 'intégration refusée par l\'auteur', 150: 'intégration refusée par l\'auteur', 153: 'configuration du lecteur refusée' }[code] || 'erreur ' + code;
    console.warn('[musique] lecture impossible :', why, d.track && d.track.id);
    if (d.key) {   // prévenir le panneau (il revient à la musique précédente)
      const [index, , , at] = d.key.split('|');
      SAOSync.report({ kind: 'music', index: +index, video: d.track && d.track.id, code, at: +at });
    }
    d.waiting = null;
    if (d.key && decks[active] !== d) d.key = null;   // on garde la musique précédente
  }

  function stopAll() { decks.forEach((d) => { d.waiting = null; if (d.key) silence(d); }); }

  /* ---------- Synchronisation avec le panneau ---------- */
  SAOSync.on('state', (st) => {
    const m = st.music || {};
    target = Math.max(0, Math.min(1, m.volume == null ? 0.4 : +m.volume));
    fadeSec = Math.max(0, Math.min(15, m.fade == null ? 3 : +m.fade));
    const t = m.playing && Array.isArray(m.tracks) ? m.tracks[m.current] : null;
    const info = t ? SAO.youtubeInfo(t.url) : null;
    const key = info ? `${m.current}|${info.id}|${info.start}|${m.startedAt}` : null;
    const resume = firstState && info ? Math.max(0, (SAOSync.now() - (+m.startedAt || 0)) / 1000) : 0;
    firstState = false;
    if (key !== wantKey) {
      wantKey = key;
      if (key) playTrack(info, key, resume > 3 ? resume : 0).catch((e) => console.warn('[musique]', e.message));
      else stopAll();
    }
    run();
  });

  window.SAOMusic = { get decks() { return decks; }, get active() { return active; }, get wantKey() { return wantKey; } };
})();
