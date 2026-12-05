/*
 * Sons de l'overlay (partagé overlay + panneau de contrôle).
 * - Si un fichier sounds/<nom>.mp3|ogg|wav|m4a existe, il est joué.
 * - Sinon, un son de remplacement est synthétisé (WebAudio, aucun fichier requis).
 */
(function () {
  const SLOTS = [
    { key: 'transition', label: 'Transition de scène', hint: 'Changement d\'écran (hexagones)' },
    { key: 'open', label: 'Ouverture de fenêtre', hint: 'Annonce système, demande de duel' },
    { key: 'close', label: 'Bouton ○ / fermeture', hint: 'Validation d\'une fenêtre' },
    { key: 'notify', label: 'Notification', hint: 'Petites notifications' },
    { key: 'warning', label: 'Alerte', hint: 'Annonce rouge, écran Pause' },
    { key: 'point', label: 'Manche gagnée', hint: '+1 au score' },
    { key: 'match', label: 'Match remporté', hint: 'Score gagnant atteint' },
    { key: 'duel', label: 'Début du duel', hint: 'Écran Duel (VS)' },
    { key: 'victory', label: 'Victoire', hint: 'Écran Vainqueur, annonce dorée' },
    { key: 'linkstart', label: 'Link Start', hint: 'Écran « Bientôt »' }
  ];
  const KEYS = SLOTS.map((s) => s.key);
  const EXTS = (window.SAO && SAO.SOUND_EXTS) || ['mp3', 'ogg', 'wav', 'm4a'];
  const LOCAL = location.protocol === 'file:';
  const clamp = (v) => Math.min(1, Math.max(0, +v || 0));

  let enabled = true, vol = 0.35;
  let files = {};            // key -> { url, name }
  const buffers = {};        // key -> AudioBuffer (mode serveur)
  const elements = {};       // key -> HTMLAudioElement (mode fichier local)
  const listeners = [];

  /* ---------- WebAudio : bus principal + léger écho cristallin ---------- */
  let ctx = null, master = null;
  function ac() {
    if (!ctx) {
      try { ctx = new (window.AudioContext || window.webkitAudioContext)(); } catch (e) { return null; }
      master = ctx.createGain();
      const delay = ctx.createDelay(1), fb = ctx.createGain(), wet = ctx.createGain(), lp = ctx.createBiquadFilter();
      delay.delayTime.value = 0.12; fb.gain.value = 0.3; wet.gain.value = 0.28;
      lp.type = 'lowpass'; lp.frequency.value = 5200;
      master.connect(ctx.destination);
      master.connect(delay); delay.connect(lp); lp.connect(fb); fb.connect(delay); lp.connect(wet); wet.connect(ctx.destination);
    }
    if (ctx.state === 'suspended') ctx.resume().catch(() => {});
    return ctx;
  }
  /* Débloque l'audio au premier clic (navigateurs classiques ; OBS n'en a pas besoin). */
  ['pointerdown', 'keydown'].forEach((ev) => addEventListener(ev, () => { if (ctx && ctx.state === 'suspended') ctx.resume().catch(() => {}); }, { capture: true }));

  function tone(v, freq, t0, dur, type, gain, freqEnd) {
    const c = ac(); if (!c) return;
    const t = c.currentTime + t0;
    const o = c.createOscillator(), g = c.createGain();
    o.type = type || 'sine';
    o.frequency.setValueAtTime(freq, t);
    if (freqEnd) o.frequency.exponentialRampToValueAtTime(freqEnd, t + dur);
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(Math.max(0.0002, v * (gain || 1) * 0.5), t + 0.012);
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    o.connect(g); g.connect(master);
    o.start(t); o.stop(t + dur + 0.05);
  }
  let noiseBuf = null;
  function whoosh(v, t0, dur, gain, f0, f1) {
    const c = ac(); if (!c) return;
    if (!noiseBuf) {
      noiseBuf = c.createBuffer(1, c.sampleRate, c.sampleRate);
      const d = noiseBuf.getChannelData(0);
      for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
    }
    const t = c.currentTime + t0;
    const src = c.createBufferSource(), bp = c.createBiquadFilter(), g = c.createGain();
    src.buffer = noiseBuf; src.loop = true;
    bp.type = 'bandpass'; bp.Q.value = 1.4;
    bp.frequency.setValueAtTime(f0, t); bp.frequency.exponentialRampToValueAtTime(f1, t + dur);
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(Math.max(0.0002, v * gain * 0.5), t + dur * 0.45);
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    src.connect(bp); bp.connect(g); g.connect(master);
    src.start(t); src.stop(t + dur + 0.05);
  }

  /* Sons de remplacement inspirés des menus d'Aincrad */
  const SYNTH = {
    transition(v) { whoosh(v, 0, 0.42, 0.9, 380, 3600); tone(v, 2637, 0.26, 0.4, 'sine', 0.22); tone(v, 3520, 0.32, 0.36, 'sine', 0.12); },
    open(v) { tone(v, 1046, 0, 0.16, 'sine', 0.8); tone(v, 1568, 0.06, 0.26, 'sine', 0.6); tone(v, 2093, 0.12, 0.34, 'triangle', 0.22); },
    close(v) { tone(v, 1318, 0, 0.1, 'sine', 0.6); tone(v, 880, 0.05, 0.18, 'sine', 0.5); },
    notify(v) { tone(v, 1760, 0, 0.1, 'sine', 0.45); tone(v, 2349, 0.07, 0.22, 'sine', 0.38); },
    warning(v) { [0, 0.3].forEach((t) => { tone(v, 622, t, 0.2, 'square', 0.18); tone(v, 466, t + 0.12, 0.22, 'square', 0.18); }); },
    point(v) { whoosh(v, 0, 0.18, 0.5, 1800, 5200); tone(v, 1318, 0.04, 0.14, 'triangle', 0.5); tone(v, 1760, 0.11, 0.3, 'sine', 0.45); tone(v, 2637, 0.17, 0.42, 'sine', 0.16); },
    match(v) { [784, 988, 1175, 1568].forEach((f, i) => tone(v, f, i * 0.08, 0.42, 'triangle', 0.4)); tone(v, 2093, 0.34, 0.8, 'sine', 0.26); tone(v, 3136, 0.4, 0.7, 'sine', 0.1); },
    duel(v) { tone(v, 330, 0, 0.55, 'sawtooth', 0.14, 990); tone(v, 1320, 0.5, 0.6, 'triangle', 0.38); tone(v, 1976, 0.58, 0.7, 'sine', 0.28); },
    victory(v) { [523, 659, 784, 1046].forEach((f, i) => tone(v, f, i * 0.12, 0.5, 'triangle', 0.42)); tone(v, 1568, 0.5, 1, 'sine', 0.32); tone(v, 2093, 0.62, 1, 'sine', 0.2); },
    linkstart(v) { whoosh(v, 0, 0.9, 0.7, 200, 4200); tone(v, 262, 0, 0.9, 'sine', 0.25, 2093); tone(v, 1046, 0.78, 0.9, 'sine', 0.3); tone(v, 1568, 0.84, 0.9, 'sine', 0.22); tone(v, 2093, 0.9, 1, 'triangle', 0.14); }
  };

  /* ---------- Fichiers personnalisés ---------- */
  function emit() { listeners.forEach((fn) => { try { fn(status()); } catch (e) { console.error(e); } }); }

  function status() {
    const out = {};
    KEYS.forEach((k) => {
      const f = files[k];
      out[k] = { custom: !!f, name: f ? f.name : '', ready: !!(buffers[k] || (elements[k] && elements[k]._ok)), error: !!(f && f.error) };
    });
    return out;
  }

  function setFiles(map) {
    const next = map || {};
    KEYS.forEach((k) => {
      const f = next[k], prev = files[k];
      if (!f) { delete buffers[k]; delete elements[k]; return; }
      if (prev && prev.url === f.url && !prev.error) { next[k] = prev; return; }
      delete buffers[k];
      loadServerFile(k, f);
    });
    files = next;
    emit();
  }

  function loadServerFile(key, f) {
    const c = ac();
    if (!c) return;
    fetch(f.url)
      .then((r) => { if (!r.ok) throw new Error(r.status); return r.arrayBuffer(); })
      .then((b) => new Promise((res, rej) => c.decodeAudioData(b, res, rej)))
      .then((buf) => { if (files[key] === f) { buffers[key] = buf; f.error = false; emit(); } })
      .catch(() => { f.error = true; emit(); });
  }

  /* Mode fichier local (sans serveur) : on teste sounds/<nom>.<ext> avec un élément audio. */
  function probeLocal() {
    KEYS.forEach((k) => {
      let i = 0;
      const tryNext = () => {
        if (i >= EXTS.length) return;
        const name = k + '.' + EXTS[i++];
        const a = new Audio();
        a.preload = 'auto';
        a.addEventListener('canplaythrough', () => { if (a._ok) return; a._ok = true; elements[k] = a; files[k] = { url: a.src, name }; emit(); }, { once: true });
        a.addEventListener('error', tryNext, { once: true });
        a.src = 'sounds/' + name;
      };
      tryNext();
    });
  }

  function refresh() {
    if (LOCAL) return probeLocal();
    fetch('api/sounds', { cache: 'no-store' })
      .then((r) => (r.ok ? r.json() : { files: {} }))
      .then((j) => setFiles(j.files || {}))
      .catch(() => {});
  }

  /* ---------- Lecture ---------- */
  function play(key, opts) {
    const o = opts || {};
    if (!o.force && !enabled) return;
    const v = clamp(o.volume != null ? o.volume : vol);
    if (v <= 0) return;
    const c = ac();
    if (!o.synth && buffers[key] && c) {
      const src = c.createBufferSource(), g = c.createGain();
      src.buffer = buffers[key]; g.gain.value = v;
      src.connect(g); g.connect(c.destination);
      src.start();
      return;
    }
    if (!o.synth && elements[key] && elements[key]._ok) {
      const a = elements[key].cloneNode();
      a.volume = v;
      a.play().catch(() => {});
      return;
    }
    if (SYNTH[key] && c) SYNTH[key](v);
  }

  window.SAOSfx = {
    SLOTS,
    EXTS,
    config(on, volume) { enabled = !!on; vol = clamp(volume); },
    play,
    refresh,
    setFiles,
    status,
    onChange(fn) { listeners.push(fn); }
  };

  if (window.SAOSync) {
    SAOSync.on('fx', (fx) => { if (fx && fx.type === 'sounds') setFiles(fx.files); });
    let wasOk = null;
    SAOSync.on('status', (s) => { if (s.ok && wasOk === false) refresh(); wasOk = s.ok; }); // reconnexion au serveur
  }
  refresh();
})();
