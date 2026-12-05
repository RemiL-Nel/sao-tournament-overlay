/* ==========================================================================
   OVERLAY SAO — rendu et animations
   Paramètres d'URL :
     ?scene=game      verrouille une scène (ignore le panneau de contrôle)
     ?alerts=0        n'affiche ni annonces ni notifications
     ?ticker=0        masque le bandeau défilant
     ?mute=1          coupe les sons et la musique
     ?music=0         pas de musique YouTube (sources OBS en double, voir assets/music.js)
     ?preview=1       mode aperçu (utilisé par le panneau de contrôle)
   ========================================================================== */
(() => {
  const $ = (s, r = document) => r.querySelector(s);
  const $$ = (s, r = document) => Array.from(r.querySelectorAll(s));
  const clamp = (v, a, b) => Math.min(b, Math.max(a, v));
  const esc = (s) => String(s == null ? '' : s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

  const params = new URLSearchParams(location.search);
  const LOCK = params.get('scene');
  const PREVIEW = params.has('preview');
  const MUTE = params.has('mute') || PREVIEW;
  const NO_ALERTS = params.get('alerts') === '0';
  const NO_TICKER = params.get('ticker') === '0';

  const FULL_SCENES = new Set(['starting', 'brb', 'bracket', 'winner', 'end']);
  const THEMES = { starting: 'theme-blue', bracket: 'theme-blue', end: 'theme-blue', brb: 'theme-red', winner: 'theme-gold' };
  const TICKER_SCENES = new Set(['game', 'starting', 'brb', 'bracket']);
  const CAM_SCENES = new Set(['game', 'versus', 'bracket', 'winner', 'end']);

  const body = document.body;
  const stage = $('#stage');
  if (PREVIEW) body.classList.add('preview');

  let S = null;              // état courant
  let currentScene = null;

  /* ---------- Mise à l'échelle 1920x1080 ---------- */
  function fit() {
    const s = Math.min(innerWidth / 1920, innerHeight / 1080);
    stage.style.transform = `scale(${s})`;
    stage.style.left = (innerWidth - 1920 * s) / 2 + 'px';
    stage.style.top = (innerHeight - 1080 * s) / 2 + 'px';
  }
  addEventListener('resize', fit);
  fit();

  $$('#orbs .sao-orb').forEach((o, i) => o.style.setProperty('--i', i));

  /* Sons : fichiers du dossier sounds/ si présents, sinon sons synthétisés (assets/sfx.js) */
  const play = (key) => SAOSfx.play(key);

  /* ==========================================================================
     PARTICULES — éclats polygonaux qui flottent (écrans plein écran)
     ========================================================================== */
  const particles = (() => {
    const cv = $('#particles'), ctx = cv.getContext('2d');
    const PAL = {
      'theme-blue': ['#e2f4ff', '#a6d8ff', '#ffffff', '#7cc4ff'],
      'theme-red': ['#ffb3b3', '#ff5c5c', '#ffd9d9'],
      'theme-gold': ['#fff3c9', '#ffd56b', '#ffb020', '#ffffff']
    };
    let list = [], running = false, palette = PAL['theme-blue'], count = 80;
    const spawn = (anywhere) => ({
      x: Math.random() * 1920, y: anywhere ? Math.random() * 1080 : 1100 + Math.random() * 60,
      s: 3 + Math.random() * 9, vy: -(0.25 + Math.random() * 0.9), vx: (Math.random() - 0.5) * 0.35,
      r: Math.random() * 6.28, vr: (Math.random() - 0.5) * 0.04, t: 0, life: 500 + Math.random() * 600,
      c: palette[(Math.random() * palette.length) | 0], tri: Math.random() < 0.55
    });
    function frame() {
      if (!running) return;
      ctx.clearRect(0, 0, 1920, 1080);
      ctx.globalCompositeOperation = 'lighter';
      while (list.length < count) list.push(spawn(false));
      for (let i = list.length - 1; i >= 0; i--) {
        const p = list[i];
        p.t++; p.x += p.vx; p.y += p.vy; p.r += p.vr;
        if (p.t > p.life || p.y < -40) { list.splice(i, 1); continue; }
        const a = Math.min(1, p.t / 60, (p.life - p.t) / 80) * 0.75;
        ctx.save();
        ctx.translate(p.x, p.y); ctx.rotate(p.r);
        ctx.globalAlpha = a; ctx.fillStyle = p.c; ctx.shadowColor = p.c; ctx.shadowBlur = 10;
        ctx.beginPath();
        if (p.tri) { ctx.moveTo(0, -p.s); ctx.lineTo(p.s * 0.87, p.s * 0.5); ctx.lineTo(-p.s * 0.87, p.s * 0.5); }
        else { ctx.moveTo(0, -p.s); ctx.lineTo(p.s * 0.6, 0); ctx.lineTo(0, p.s); ctx.lineTo(-p.s * 0.6, 0); }
        ctx.closePath(); ctx.fill();
        ctx.restore();
      }
      requestAnimationFrame(frame);
    }
    return {
      start(theme) {
        palette = PAL[theme] || PAL['theme-blue'];
        count = theme === 'theme-gold' ? 130 : 80;
        list = Array.from({ length: count }, () => spawn(true));
        if (!running) { running = true; requestAnimationFrame(frame); }
      },
      stop() { running = false; ctx.clearRect(0, 0, 1920, 1080); }
    };
  })();

  /* ==========================================================================
     GRILLES HEXAGONALES (transition + fond de la pause)
     ========================================================================== */
  (function buildTransition() {
    const tx = $('#transition');
    const W = 170, H = 196, rowH = H * 0.75;
    const cx = 960, cy = 540, maxD = Math.hypot(cx, cy) + 200;
    const frag = document.createDocumentFragment();
    for (let r = -1; r * rowH < 1080 + H; r++) {
      for (let c = -1; c * W < 1920 + W; c++) {
        const x = c * W + (r % 2 ? W / 2 : 0) - 4, y = r * rowH - 4;
        const d = Math.hypot(x + W / 2 - cx, y + H / 2 - cy) / maxD;
        const el = document.createElement('div');
        const rnd = Math.random();
        el.className = 'tx' + (rnd < 0.1 ? ' o' : rnd < 0.35 ? ' g' : '');
        el.style.left = x + 'px'; el.style.top = y + 'px';
        el.style.setProperty('--d', (d * 0.38).toFixed(3) + 's');
        frag.appendChild(el);
      }
    }
    tx.appendChild(frag);
  })();

  (function buildHexWave() {
    const host = $('#hexwave');
    const W = 120, H = 138, rowH = H * 0.75;
    const frag = document.createDocumentFragment();
    for (let r = -1; r * rowH < 1080 + H; r++) {
      for (let c = -1; c * W < 1920 + W; c++) {
        const el = document.createElement('div');
        el.className = 'hw';
        el.style.left = c * W + (r % 2 ? W / 2 : 0) + 'px';
        el.style.top = r * rowH + 'px';
        el.style.setProperty('--d', (c * 0.11 + r * 0.06).toFixed(2) + 's');
        frag.appendChild(el);
      }
    }
    host.appendChild(frag);
  })();

  $$('[data-band]').forEach((band) => {
    const unit = '<span>ANNONCE SYSTÈME</span><span>◆</span><span>PAUSE</span><span>◆</span>';
    band.innerHTML = unit.repeat(12);
  });

  /* ==========================================================================
     CHANGEMENT DE SCÈNE
     ========================================================================== */
  let txBusy = false, pendingScene = null;
  function goScene(name, animate) {
    pendingScene = name;
    if (txBusy || name === currentScene) return;
    if (currentScene === null) return applyScene(name, true);
    if (!animate) return applyScene(name, false);
    txBusy = true;
    play('transition');
    const tx = $('#transition');
    tx.classList.add('cover');
    setTimeout(() => {
      applyScene(pendingScene, false);
      tx.classList.remove('cover');
      setTimeout(() => {
        txBusy = false;
        if (pendingScene !== currentScene) goScene(pendingScene, true);
      }, 760);
    }, 760);
  }

  /* initial = premier affichage de la page : pas de son d'entrée */
  function applyScene(name, initial) {
    if (!$('#scene-' + name)) name = 'game';
    currentScene = name;
    $$('.scene').forEach((s) => s.classList.toggle('active', s.dataset.scene === name));
    const full = FULL_SCENES.has(name);
    body.classList.toggle('full', full);
    body.classList.remove('theme-blue', 'theme-red', 'theme-gold');
    if (THEMES[name]) body.classList.add(THEMES[name]);
    if (full) particles.start(THEMES[name]); else particles.stop();
    updateTickerVisibility();
    updateCam();
    if (name === 'versus') playVersus(initial);
    if (name === 'bracket' && S) renderBracket(S, true);
    if (!initial) {
      if (name === 'winner') setTimeout(() => play('victory'), 350);
      if (name === 'starting') setTimeout(() => play('linkstart'), 150);
      if (name === 'brb') setTimeout(() => play('warning'), 300);
    }
  }

  function replayScene() {
    const sc = $('#scene-' + currentScene);
    if (!sc) return;
    sc.classList.remove('active');
    void sc.offsetWidth;
    camWasOn = false;
    applyScene(currentScene, false);
  }

  /* Source OBS par scène (?scene=…) : rejoue l'animation quand la source passe à l'antenne */
  addEventListener('obsSourceActiveChanged', (e) => { if (e.detail && e.detail.active && currentScene) replayScene(); });

  /* ==========================================================================
     TEXTES LIÉS (data-t="chemin.dans.l.etat")
     ========================================================================== */
  function bindTexts(st) {
    $$('[data-t]').forEach((el) => {
      const v = SAO.getPath(st, el.dataset.t);
      const s = v == null ? '' : String(v);
      if (el.textContent !== s) el.textContent = s;
    });
  }

  /* ==========================================================================
     HUD : SCORE / PIPS
     ========================================================================== */
  const last = { s1: null, s2: null, names: '' };

  function renderPips(el, ft, score, isNew) {
    const n = Math.min(ft, 12);
    if (el.children.length !== n) el.innerHTML = '<i class="pip"></i>'.repeat(n);
    Array.from(el.children).forEach((p, i) => {
      const on = i < score;
      if (on && !p.classList.contains('on') && isNew) { p.classList.add('new'); setTimeout(() => p.classList.remove('new'), 700); }
      p.classList.toggle('on', on);
    });
    el.style.display = ft > 12 ? 'none' : '';
  }

  function updateHud(st) {
    const ft = SAO.firstToFromFormat(st.event.format);
    const s1 = Math.max(0, +st.p1.score || 0), s2 = Math.max(0, +st.p2.score || 0);
    const names = st.p1.name + '\u0001' + st.p2.name;
    const sameMatch = last.s1 !== null && names === last.names;

    [[1, s1, last.s1], [2, s2, last.s2]].forEach(([n, s, prev]) => {
      const el = $('#sc' + n);
      if (el.textContent !== String(s)) {
        el.textContent = s;
        if (prev !== null) { el.classList.remove('bump'); void el.offsetWidth; el.classList.add('bump'); }
      }
      renderPips($('#pips' + n), ft, s, sameMatch);
    });

    if (sameMatch && currentScene === 'game') {
      const gained = [];
      if (s1 > last.s1) gained.push(st.p1);
      if (s2 > last.s2) gained.push(st.p2);
      if (gained.length) {
        const won = Math.max(s1, s2) >= ft && s1 !== s2;
        play(won ? 'match' : 'point');
        if (st.display.autoToasts && !NO_ALERTS) gained.forEach((p) => roundToast(p, s1, s2, ft));
      }
    }

    const hud = $('#hud');
    hud.classList.toggle('off', !st.display.showScore);
    hud.classList.toggle('bottom', st.display.hudPos === 'bottom');

    last.s1 = s1; last.s2 = s2; last.names = names;
  }

  function roundToast(p, s1, s2, ft) {
    const mine = p === S.p1 ? s1 : s2, other = p === S.p1 ? s2 : s1;
    const won = mine >= ft && mine > other;
    toast(won
      ? { title: `${p.name} remporte le match !`, text: `Score final ${s1} - ${s2}`, icon: 'trophy', style: 'gold' }
      : { title: `${p.name} remporte la manche`, text: `Score ${s1} - ${s2}`, icon: 'sword' }, true);
  }

  /* ---------- Casters ---------- */
  let castersKey = null;
  function updateCasters(st) {
    const list = (st.casters || []).filter((c) => c && (c.name || c.handle));
    const key = JSON.stringify(list);
    if (key !== castersKey) {
      castersKey = key;
      $('#partyList').innerHTML = list.map((c) => `
        <div class="party-row">
          <span class="pr-ico"><svg><use href="#i-mic"/></svg></span>
          <div class="pr-main">
            <div class="pr-top"><span class="pr-name">${esc(c.name)}</span><span class="pr-handle">${esc(c.handle)}</span></div>
          </div>
        </div>`).join('');
    }
    $('#party').classList.toggle('show', !!st.display.showCasters && list.length > 0);
  }

  /* ---------- Bandeau ---------- */
  let tickerKey = null;
  function updateTicker(st) {
    const items = (st.ticker || []).map((s) => String(s).trim()).filter(Boolean);
    const key = items.join('\u0001');
    if (key !== tickerKey) {
      tickerKey = key;
      const track = $('#tickerTrack');
      const unit = items.map((t) => `<span class="tk-item">${esc(t)}</span><i class="sao-diamond"></i>`).join('');
      track.innerHTML = `<span class="tk-run">${unit}</span>`;
      requestAnimationFrame(() => {
        const w = track.firstChild.offsetWidth || 1;
        const k = Math.max(1, Math.ceil(1800 / w));
        const run = `<span class="tk-run">${unit.repeat(k)}</span>`;
        track.innerHTML = run + run;
        track.style.setProperty('--dur', Math.max(12, (w * k) / 95).toFixed(1) + 's');
      });
    }
    updateTickerVisibility();
  }
  function updateTickerVisibility() {
    const show = !NO_TICKER && S && S.display.showTicker && tickerKey && TICKER_SCENES.has(currentScene);
    $('#ticker').classList.toggle('show', !!show);
  }

  /* ---------- Programme (écran d'attente) ---------- */
  let scheduleKey = null, scheduleIdx = 0;
  function updateSchedule(st) {
    const list = (st.schedule || []).filter((m) => m && (m.a || m.b || m.time));
    const key = JSON.stringify(list);
    if (key === scheduleKey) return;
    scheduleKey = key;
    $('#scheduleList').innerHTML = list.length
      ? list.map((m) => `<div class="sao-item"><span class="si-time">${esc(m.time)}</span><span class="si-match">${esc(m.a)}<em>VS</em>${esc(m.b)}</span></div>`).join('')
      : '<div class="sao-item"><span class="si-empty">Aucun match programmé</span></div>';
    scheduleIdx = 0;
    highlightSchedule();
  }
  function highlightSchedule() {
    const items = $$('#scheduleList .sao-item');
    items.forEach((it, i) => it.classList.toggle('active', i === scheduleIdx % Math.max(1, items.length)));
  }
  setInterval(() => { scheduleIdx++; highlightSchedule(); }, 2800);

  /* ---------- Compte à rebours ---------- */
  function fmtTime(ms) {
    const t = Math.ceil(ms / 1000), h = Math.floor(t / 3600), m = Math.floor((t % 3600) / 60), s = t % 60;
    const p = (n) => String(n).padStart(2, '0');
    return h ? `${h}:${p(m)}:${p(s)}` : `${p(m)}:${p(s)}`;
  }
  function setDigits(el, txt) {
    if (el.dataset.v === txt) return;
    el.dataset.v = txt;
    el.innerHTML = Array.from(txt).map((c) => (c === ':' ? '<i>:</i>' : `<span>${c}</span>`)).join('');
  }
  function updateTimer() {
    if (!S) return;
    const t = S.timer || {}, end = +t.endsAt || 0;
    const rem = end ? Math.max(0, end - SAOSync.now()) : 0;
    const txt = end ? fmtTime(rem) : '--:--';
    const prog = end && t.duration ? 1 - rem / t.duration : 0;
    $$('[data-timer]').forEach((el) => setDigits(el, txt));
    $$('[data-timer-bar]').forEach((el) => { el.style.width = clamp(prog, 0, 1) * 100 + '%'; });
    $('.timer-win').classList.toggle('timer-done', !!end && rem <= 0);
    $('.timer-win').classList.toggle('idle', !end);
    $('#brbTimer').style.visibility = end && rem > 0 ? 'visible' : 'hidden';
  }
  setInterval(updateTimer, 250);

  /* ==========================================================================
     CADRE CAMÉRA
     ========================================================================== */
  let camWasOn = false;
  const camVisible = () => !!(S && S.cam && S.cam.scenes && S.cam.scenes[currentScene] && CAM_SCENES.has(currentScene));
  /* Zone occupée par le cadre + son onglet, avec une marge */
  function camBox(r, m) {
    const tab = r.tab ? r.tab + 9 : 0;
    return { x: r.x - m, y: (r.top ? r.y : r.y - tab) - m, w: r.w + 2 * m, h: r.h + tab + 2 * m };
  }
  const overlap = (a, b) => a.x < b.x + b.w && a.x + a.w > b.x && a.y < b.y + b.h && a.y + a.h > b.y;

  function updateCam() {
    if (!S) return;
    const cam = S.cam || {}, r = SAO.camRect(cam), el = $('#camframe');
    const on = camVisible();
    Object.assign(el.style, { left: r.x + 'px', top: r.y + 'px', width: r.w + 'px', height: r.h + 'px' });
    el.classList.toggle('top', r.top);
    el.classList.toggle('left', r.left);
    el.classList.toggle('notab', !r.tab);
    el.classList.toggle('test', PREVIEW || !!cam.test);
    $('#camDims').textContent = `X ${r.x}  ·  Y ${r.y}  ·  ${r.w} × ${r.h}`;
    if (on && !camWasOn) { el.classList.remove('show'); void el.offsetWidth; }
    el.classList.toggle('show', on);
    camWasOn = on;

    body.classList.toggle('cam-on', on);
    body.classList.toggle('cam-top', r.top);
    body.classList.toggle('cam-left', r.left);
    const { x, y, w, h } = r;
    stage.style.setProperty('--cam-hole', on
      ? `polygon(evenodd, 0 0, 1920px 0, 1920px 1080px, 0 1080px, 0 0, ${x}px ${y}px, ${x}px ${y + h}px, ${x + w}px ${y + h}px, ${x + w}px ${y}px, ${x}px ${y}px)`
      : 'none');

    /* Tableau des scores : décalé s'il chevauche le cadre */
    const gameCam = on && currentScene === 'game';
    const hudBottom = S.display.hudPos === 'bottom';
    let dx = 0;
    if (gameCam && r.top !== hudBottom) {
      const box = camBox(r, 24);
      if (overlap({ x: 480, y: 0, w: 960, h: 1080 }, { x: box.x, y: 0, w: box.w, h: 1080 })) {
        const freeL = r.left ? box.x + box.w : 0, freeR = r.left ? 1920 : box.x;
        dx = Math.round((freeL + freeR) / 2 - 960);
      }
    }
    $('#hud').style.transform = dx ? `translateX(${dx}px)` : '';
    /* Casters : empilés au-dessus d'une caméra en bas à gauche */
    $('#party').style.bottom = gameCam && !r.top && r.left ? (1080 - camBox(r, 0).y + 20) + 'px' : '';
    /* Notifications : sous une caméra en haut à droite */
    $('#toasts').style.top = on && r.top && !r.left ? (camBox(r, 0).y + camBox(r, 0).h + 24) + 'px' : '';
  }

  /* ---------- Bracket ---------- */
  const BR = { W: 380, MH: 91, colX: [130, 600, 1070], champX: 1545, ys: [[270, 450, 630, 810], [360, 720], [540]], labels: ['QUARTS DE FINALE', 'DEMI-FINALES', 'FINALE'] };

  /* Place le bracket pour qu'il ne passe pas sous le cadre caméra */
  function bracketGeometry() {
    const g = { champY: 540, scale: 1, origin: '' };
    if (!S || !camVisible() || currentScene !== 'bracket') return g;
    const r = SAO.camRect(S.cam), cam = camBox(r, 16);
    const rects = (champY) => {
      const out = [];
      BR.ys.forEach((col, ri) => col.forEach((cy) => out.push({ x: BR.colX[ri], y: cy - BR.MH / 2, w: BR.W, h: BR.MH })));
      BR.labels.forEach((l, ri) => { const w = l.length * 15 + 20; out.push({ x: BR.colX[ri] + (BR.W - w) / 2, y: 196, w, h: 24 }); });
      out.push({ x: BR.champX, y: champY - 48, w: 300, h: 200, champ: true });
      return out;
    };
    let hits = rects(g.champY).filter((o) => overlap(o, cam));
    if (hits.length && hits.every((o) => o.champ) && !r.left) {
      g.champY = r.top ? 700 : 400;
      hits = rects(g.champY).filter((o) => overlap(o, cam));
    }
    if (hits.length) {
      g.champY = 540;
      g.scale = r.left ? (1845 - (r.x + r.w + 30)) / 1715 : (r.x - 30 - 130) / 1715;
      g.origin = r.left ? '1845px 560px' : '130px 560px';
    }
    return g;
  }

  let bracketKey = null;
  function renderBracket(st, force) {
    const b = SAO.resolveBracket(st.bracket);
    const geo = bracketGeometry();
    const key = JSON.stringify([b, geo]);
    if (!force && key === bracketKey) return;
    bracketKey = key;

    const board = $('#bracketBoard');
    board.style.transformOrigin = geo.origin;
    board.style.transform = geo.scale !== 1 ? `scale(${geo.scale.toFixed(3)})` : '';
    $$('.br-match, .br-col-label, .br-champ', board).forEach((e) => e.remove());
    const { W, MH, colX, champX, ys, labels } = BR;
    const champY = geo.champY;
    const html = [];
    const paths = [];

    labels.forEach((l, r) => html.push(`<div class="br-col-label" style="left:${colX[r]}px;top:196px">${l}</div>`));

    b.rounds.forEach((ms, r) => ms.forEach((m, i) => {
      const cy = ys[r][i], x = colX[r], top = cy - MH / 2;
      const row = (side) => {
        const name = m[side], other = side === 'a' ? 'b' : 'a';
        const cls = !name ? 'tbd' : m.w === side ? 'win' : m.w === other ? 'lose' : '';
        const sc = name && m[other] ? (+m['s' + side] || 0) : '–';
        return `<div class="br-row ${cls}"><span class="n">${name ? esc(name) : 'À déterminer'}</span><span class="s">${sc}</span></div>`;
      };
      html.push(`<div class="br-match" style="left:${x}px;top:${top}px;--d:${(r * 0.3 + i * 0.08 + 0.2).toFixed(2)}s">${row('a')}${row('b')}</div>`);
      // lignes vers le match suivant (ou le champion)
      const x1 = x + W, x2 = r < 2 ? colX[r + 1] : champX;
      const y2 = r < 2 ? ys[r + 1][i >> 1] : champY;
      const mid = x1 + (x2 - x1) / 2;
      paths.push(`<path class="${m.w ? 'win' : ''}" d="M${x1} ${cy} H${mid} V${y2} H${x2}"/>`);
    }));

    html.push(`<div class="br-champ" style="left:${champX}px;top:${champY - 48}px;--d:1.1s">
      <div class="sao-orb ${b.champion ? 'active' : ''}"><svg><use href="#i-crown"/></svg></div>
      <div class="lbl">VAINQUEUR</div>
      <div class="nm ${b.champion ? '' : 'tbd'}">${b.champion ? esc(b.champion) : '???'}</div>
    </div>`);

    $('#bracketLines').innerHTML = paths.join('');
    board.insertAdjacentHTML('beforeend', html.join(''));
  }

  /* ---------- Vainqueur ---------- */
  function winnerName(st) {
    if (st.winner && st.winner.name) return st.winner.name;
    const champ = SAO.resolveBracket(st.bracket).champion;
    if (champ) return champ;
    const s1 = +st.p1.score || 0, s2 = +st.p2.score || 0;
    return s1 > s2 ? st.p1.name : s2 > s1 ? st.p2.name : '???';
  }

  /* ---------- Duel ---------- */
  let vsTimers = [];
  function playVersus(silent) {
    vsTimers.forEach(clearTimeout); vsTimers = [];
    const win = $('#duelWin'), burst = $('#duelBurst'), ok = $('#duelOk');
    const snd = (k) => { if (!silent) play(k); };
    win.className = 'sao-window duel-win';
    burst.className = 'duel-burst';
    ok.classList.remove('pressed');
    void win.offsetWidth;
    win.classList.add('opening');
    vsTimers.push(setTimeout(() => snd('open'), 550));
    vsTimers.push(setTimeout(() => { ok.classList.add('pressed'); snd('close'); }, 2200));
    vsTimers.push(setTimeout(() => win.classList.add('folding'), 2650));
    vsTimers.push(setTimeout(() => { burst.classList.add('show'); snd('duel'); }, 3050));
  }

  /* ==========================================================================
     NOTIFICATIONS & ANNONCES
     ========================================================================== */
  const ICONS = { info: 'info', warning: 'warn', success: 'star', sword: 'sword', trophy: 'trophy', star: 'star', mic: 'mic', user: 'user', crown: 'crown' };

  function toast(t, silent) {
    const el = document.createElement('div');
    el.className = 'toast ' + (t.style || '');
    const icon = ICONS[t.icon] || ICONS[t.style] || 'info';
    el.innerHTML = `<span class="toast-ico"><svg><use href="#i-${icon}"/></svg></span>
      <div><div class="toast-title">${esc(t.title)}</div>${t.text ? `<div class="toast-text">${esc(t.text)}</div>` : ''}</div>`;
    const host = $('#toasts');
    host.appendChild(el);
    while (host.children.length > 4) host.firstChild.remove();
    if (!silent) play(t.style === 'warning' ? 'warning' : 'notify');
    const dur = clamp(+t.duration || 4.5, 2, 30) * 1000;
    setTimeout(() => { el.classList.add('out'); setTimeout(() => el.remove(), 500); }, dur);
  }

  const alertQ = [];
  let alertBusy = false;
  function showAlert(a) { alertQ.push(a); if (!alertBusy) nextAlert(); }
  function nextAlert() {
    const a = alertQ.shift();
    if (!a) { alertBusy = false; return; }
    alertBusy = true;
    const style = ['info', 'warning', 'success'].includes(a.style) ? a.style : 'info';
    const wrap = document.createElement('div');
    wrap.className = 'alert-wrap ' + style;
    wrap.innerHTML = `${style === 'warning' ? '<div class="alert-halo"></div>' : ''}
      <div class="sao-window alert-win">
        <div class="sao-window__head"><span class="alert-ico"><svg><use href="#i-${ICONS[style]}"/></svg></span>${esc(a.title || 'Message')}</div>
        <div class="sao-window__body"><div>${esc(a.text).replace(/\n/g, '<br>')}</div></div>
        <div class="sao-window__foot"><span class="sao-round ok"></span><span class="sao-round no"></span></div>
      </div>`;
    $('#alerts').appendChild(wrap);
    play(style === 'warning' ? 'warning' : style === 'success' ? 'victory' : 'open');
    const dur = clamp(+a.duration || 6, 2, 120) * 1000;
    setTimeout(() => {
      wrap.querySelector('.ok').classList.add('pressed');
      play('close');
      setTimeout(() => {
        wrap.classList.add('closing');
        setTimeout(() => { wrap.remove(); nextAlert(); }, 520);
      }, 420);
    }, dur);
  }

  /* ==========================================================================
     RENDU PRINCIPAL
     ========================================================================== */
  function render(st) {
    S = st;
    SAOSfx.config(st.display.sound && !MUTE, st.display.volume);
    bindTexts(st);
    updateHud(st);
    updateCasters(st);
    updateTicker(st);
    updateSchedule(st);
    updateTimer();
    updateCam();
    $('#winName').textContent = winnerName(st);
    if (currentScene === 'bracket') renderBracket(st, false);
    goScene(LOCK || st.scene || 'game', !!st.display.transitions);
  }

  SAOSync.on('state', render);
  SAOSync.on('fx', (fx) => {
    if (!fx || !fx.type) return;
    if (fx.type === 'alert' && !NO_ALERTS) showAlert(fx);
    else if (fx.type === 'toast' && !NO_ALERTS) toast(fx);
    else if (fx.type === 'replay') replayScene();
  });
})();
