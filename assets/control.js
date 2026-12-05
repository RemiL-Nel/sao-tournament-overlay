/* ==========================================================================
   PANNEAU DE CONTRÔLE
   ========================================================================== */
(() => {
  const $ = (s, r = document) => r.querySelector(s);
  const $$ = (s, r = document) => Array.from(r.querySelectorAll(s));
  const clamp = (v, a, b) => Math.min(b, Math.max(a, v));
  const esc = (s) => String(s == null ? '' : s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

  const ROUND_NAMES = ['Quarts de finale', 'Demi-finales', 'Finale'];
  const ROUND_LABEL = ['Quart de finale', 'Demi-finale', 'Finale'];
  const ROUND_SHORT = ['Quart', 'Demie', 'Finale'];
  const SCENE_NAMES = { game: 'En jeu', starting: 'Bientôt', versus: 'Duel', bracket: 'Bracket', brb: 'Pause', winner: 'Vainqueur', end: 'Fin' };

  let S = SAOSync.state;
  /* Saisie différée : une modification en attente n'est jamais écrasée par une mise à jour
     venue du serveur, et elle part immédiatement si le champ perd le focus. */
  const debTimers = {}, pendingFns = {};
  function debounce(key, fn, ms = 220) {
    clearTimeout(debTimers[key]);
    pendingFns[key] = fn;
    debTimers[key] = setTimeout(() => flush(key), ms);
  }
  function flush(key) {
    clearTimeout(debTimers[key]);
    const fn = pendingFns[key];
    delete pendingFns[key];
    delete debTimers[key];
    if (fn) fn();
  }
  document.addEventListener('focusout', (e) => {
    const d = e.target.dataset || {};
    const key = d.bind || d.lines;
    if (key && pendingFns[key]) flush(key);
  });

  function uiToast(msg) {
    const el = $('#uiToast');
    el.textContent = msg;
    el.classList.add('show');
    clearTimeout(el._t);
    el._t = setTimeout(() => el.classList.remove('show'), 2000);
  }

  /* ---------- Statut de connexion ---------- */
  SAOSync.on('status', ({ ok, label }) => {
    const st = $('#status');
    st.classList.toggle('ok', ok);
    st.classList.toggle('bad', !ok);
    st.querySelector('span').textContent = label;
  });

  /* ---------- Aperçu ---------- */
  const previewBox = $('#previewBox'), preview = $('#preview');
  let wantPreview = innerWidth > 900;
  try { const v = localStorage.getItem('sao-ctl-preview'); if (v !== null) wantPreview = v === '1'; } catch (e) {}
  previewBox.addEventListener('toggle', () => {
    if (previewBox.open && !preview.getAttribute('src')) preview.src = 'overlay.html?preview=1';
    try { localStorage.setItem('sao-ctl-preview', previewBox.open ? '1' : '0'); } catch (e) {}
  });
  previewBox.open = wantPreview;

  /* ---------- URL pour OBS ---------- */
  const overlayUrl = new URL('overlay.html', location.href);
  overlayUrl.hash = '';
  function copyText(text, msg) {
    const done = () => uiToast(msg || 'Copié');
    if (navigator.clipboard && window.isSecureContext) navigator.clipboard.writeText(text).then(done, () => fallbackCopy(text, done));
    else fallbackCopy(text, done);
  }
  $('#copyUrl').addEventListener('click', () => copyText(overlayUrl.href, 'URL copiée : ' + overlayUrl.href));

  /* ---------- Version en ligne : liens de la salle, mode lecture seule ---------- */
  if (SAOSync.cloud) {
    const ctlUrl = new URL('control.html', location.href);
    ctlUrl.hash = SAOSync.key ? 'key=' + SAOSync.key : '';
    $('#shareObs').value = overlayUrl.href;
    $('#shareCtl').value = SAOSync.key ? ctlUrl.href : 'Lien admin indisponible : ce navigateur n\'a pas la clé';
    $('#shareCard').hidden = false;
    $('#shareCard').addEventListener('click', (e) => {
      const b = e.target.closest('[data-copy]');
      if (b) copyText($('#' + b.dataset.copy).value, b.dataset.copy === 'shareObs' ? 'Lien OBS copié' : 'Lien admin copié (garde-le secret)');
    });
    $$('#shareCard input').forEach((i) => i.addEventListener('focus', () => i.select()));
    $('#saveHint').innerHTML = 'Tout est enregistré automatiquement en ligne. Exporte un <code>.json</code> pour garder une copie ou préparer un autre tournoi.';
    if (!SAOSync.canEdit) {
      document.body.classList.add('readonly');
      const ban = document.createElement('div');
      ban.className = 'readonly-banner';
      ban.textContent = 'Lecture seule : ce lien ne contient pas la clé d\'admin. Ouvre le lien du panneau complet (avec #key=…) pour pouvoir modifier l\'overlay.';
      $('main.grid').before(ban);
    }
    // Retenir cet overlay pour la page d'accueil (« Mes overlays »)
    const remember = (name) => {
      try {
        const list = JSON.parse(localStorage.getItem('sao-rooms') || '[]').filter((r) => r.room !== SAOSync.room);
        list.unshift({ room: SAOSync.room, name: name || '', admin: !!SAOSync.key, at: Date.now() });
        localStorage.setItem('sao-rooms', JSON.stringify(list.slice(0, 20)));
      } catch (e) { /* stockage indisponible */ }
    };
    let rememberedName = null;
    SAOSync.on('state', (st) => {
      const name = (st.event && st.event.name) || '';
      if (name !== rememberedName) { rememberedName = name; remember(name); }
    });
  }
  function fallbackCopy(text, done) {
    const ta = document.createElement('textarea');
    ta.value = text; document.body.appendChild(ta); ta.select();
    try { document.execCommand('copy'); done(); } catch (e) { uiToast(text); }
    ta.remove();
  }

  /* ==========================================================================
     SYNCHRO SCOREBOARD <-> BRACKET
     ========================================================================== */
  function liveInfo(st) {
    if (!st.live) return null;
    const [r, i] = st.live.split('.');
    const ri = parseInt(r.slice(1), 10), mi = parseInt(i, 10);
    const res = SAO.resolveBracket(st.bracket).rounds[ri];
    if (!res || !res[mi]) return null;
    const m = res[mi];
    let dir = 0;
    if (st.p1.name === m.a && st.p2.name === m.b) dir = 1;
    else if (st.p1.name === m.b && st.p2.name === m.a) dir = -1;
    return { r, i, ri, mi, m, dir };
  }

  /* Ajoute aux changements ce qu'il faut pour garder le match lié et le bracket alignés. */
  function withLiveSync(changes) {
    if (!S.live) return changes;
    const tmp = SAO.clone(S);
    changes.forEach((c) => SAO.setPath(tmp, c.path, c.value));
    const info = liveInfo(tmp);
    if (!info || !info.dir) return changes;
    const base = `bracket.${info.r}.${info.i}`;
    const touchesPlayers = changes.some((c) => /^p[12](\.|$)/.test(c.path));
    const touchesMatch = changes.some((c) => c.path.startsWith(base + '.s'));
    const p1s = +tmp.p1.score || 0, p2s = +tmp.p2.score || 0;
    if (touchesPlayers) {
      const sa = info.dir === 1 ? p1s : p2s, sb = info.dir === 1 ? p2s : p1s;
      changes.push({ path: base + '.sa', value: sa }, { path: base + '.sb', value: sb });
    } else if (touchesMatch) {
      const raw = tmp.bracket[info.r][info.mi];
      const sa = +raw.sa || 0, sb = +raw.sb || 0;
      changes.push({ path: 'p1.score', value: info.dir === 1 ? sa : sb }, { path: 'p2.score', value: info.dir === 1 ? sb : sa });
    }
    return changes;
  }

  function commit(changes) { SAOSync.set(withLiveSync(changes)); }

  /* ==========================================================================
     LIAISON DES CHAMPS (data-bind="chemin")
     ========================================================================== */
  function readInput(el) {
    if (el.type === 'checkbox') return el.checked;
    if (el.dataset.type === 'number') { const v = parseFloat(el.value); return isNaN(v) ? 0 : v; }
    return el.value;
  }

  function setOutput(el, v) {
    if (el.hasAttribute('data-dec')) { el.textContent = (+v || 0).toFixed(1).replace('.', ',') + ' ' + el.getAttribute('data-dec'); return; }
    el.textContent = el.hasAttribute('data-pct') ? Math.round((+v || 0) * 100) + ' %' : (v == null ? '' : Math.round(+v));
  }

  document.addEventListener('input', (e) => {
    const el = e.target;
    if (el.dataset.bind) {
      const path = el.dataset.bind;
      $$(`[data-out="${path}"]`).forEach((o) => setOutput(o, readInput(el)));
      const instant = el.type === 'checkbox' || el.tagName === 'SELECT';
      const send = () => commit([{ path, value: readInput(el) }]);
      instant ? send() : debounce(path, send, el.type === 'range' ? 60 : 220);
    } else if (el.dataset.lines) {
      const path = el.dataset.lines;
      debounce(path, () => SAOSync.set(path, el.value.split('\n').map((s) => s.trim()).filter(Boolean)));
    }
  });

  function fill(st) {
    renderLists(st);
    $$('[data-bind]').forEach((el) => {
      if (el === document.activeElement || pendingFns[el.dataset.bind]) return;
      const v = SAO.getPath(st, el.dataset.bind);
      if (el.type === 'checkbox') el.checked = !!v;
      else { const s = v == null ? '' : String(v); if (el.value !== s) el.value = s; }
    });
    $$('[data-lines]').forEach((el) => {
      if (el === document.activeElement || pendingFns[el.dataset.lines]) return;
      const s = (SAO.getPath(st, el.dataset.lines) || []).join('\n');
      if (el.value !== s) el.value = s;
    });
    $$('[data-out]').forEach((el) => setOutput(el, SAO.getPath(st, el.dataset.out)));

    $$('.scene-btn').forEach((b) => {
      const on = b.dataset.scene === st.scene;
      b.classList.toggle('active', on);
      b.querySelector('.sao-orb').classList.toggle('active', on);
    });
    $('#curScene').textContent = SCENE_NAMES[st.scene] || st.scene;
    $('#logoName').textContent = st.event.name || 'SAO OVERLAY';
    SAOSfx.config(st.display.sound, st.display.volume);
    updateCamCoords(st);
    updateBracketEd(st);
    updateLiveLink(st);
    updateTimerLive();
  }

  SAOSync.on('state', (st) => { S = st; fill(st); });

  /* ---------- Éditeurs de listes (casters, programme) ---------- */
  function renderLists(st) {
    $$('[data-list]').forEach((host) => {
      const key = host.dataset.list;
      const arr = SAO.getPath(st, key) || [];
      if (host.children.length === arr.length && host.dataset.ready) return;
      if (host.contains(document.activeElement)) return;
      const fields = host.dataset.fields.split(',').map((f) => { const [k, label] = f.split(':'); return { k, label }; });
      host.dataset.ready = '1';
      host.innerHTML = arr.map((_, i) => `
        <div class="list-row" style="--cols:${fields.length}">
          ${fields.map((f) => `<input data-bind="${key}.${i}.${f.k}" placeholder="${esc(f.label)}" autocomplete="off">`).join('')}
          <button class="btn small icon danger" data-remove="${key}" data-index="${i}" title="Supprimer">✕</button>
        </div>`).join('') || '<p class="hint">Aucun élément.</p>';
      if (!arr.length) host.dataset.ready = '';
    });
  }

  document.addEventListener('click', (e) => {
    const add = e.target.closest('[data-add]');
    if (add) {
      const key = add.dataset.add, host = $(`[data-list="${key}"]`);
      const arr = SAO.clone(SAO.getPath(S, key) || []);
      arr.push(JSON.parse(host.dataset.new));
      SAOSync.set(key, arr);
      setTimeout(() => {
        const rows = $$('.list-row', host);
        const input = rows.length && rows[rows.length - 1].querySelector('input');
        if (input) input.focus();
      }, 80);
      return;
    }
    const rm = e.target.closest('[data-remove]');
    if (rm) {
      const key = rm.dataset.remove;
      const arr = SAO.clone(SAO.getPath(S, key) || []);
      arr.splice(+rm.dataset.index, 1);
      SAOSync.set(key, arr);
    }
  });

  /* ==========================================================================
     SCÈNES
     ========================================================================== */
  $('#sceneGrid').addEventListener('click', (e) => {
    const b = e.target.closest('.scene-btn');
    if (b) SAOSync.set('scene', b.dataset.scene);
  });
  $('#replay').addEventListener('click', () => SAOSync.fx({ type: 'replay' }));

  /* ==========================================================================
     MATCH
     ========================================================================== */
  $$('[data-score]').forEach((b) => b.addEventListener('click', () => {
    const p = b.dataset.score;
    const v = Math.max(0, (+S[p].score || 0) + (+b.dataset.delta));
    commit([{ path: p + '.score', value: v }]);
  }));

  $('#swap').addEventListener('click', () => {
    commit([{ path: 'p1', value: SAO.clone(S.p2) }, { path: 'p2', value: SAO.clone(S.p1) }]);
  });

  $('#resetScores').addEventListener('click', () => {
    commit([{ path: 'p1.score', value: 0 }, { path: 'p2.score', value: 0 }]);
  });

  function updateLiveLink(st) {
    const host = $('#liveLink');
    const info = liveInfo(st);
    if (!info) { host.innerHTML = ''; return; }
    const label = `${ROUND_SHORT[info.ri]}${info.ri < 2 ? ' ' + (info.mi + 1) : ''}`;
    host.innerHTML = `<span class="${info.dir ? '' : 'warn'}">Lié au bracket : ${label}${info.dir ? '' : ' (pseudos différents, synchro en pause)'}</span>
      <button class="btn small icon" id="unlink" title="Délier du bracket">✕</button>`;
    $('#unlink').onclick = () => SAOSync.set('live', '');
  }

  /* ==========================================================================
     BRACKET
     ========================================================================== */
  (function buildBracketEd() {
    const counts = [4, 2, 1];
    $('#bracketEd').innerHTML = counts.map((n, r) => `
      <div class="be-round">
        <h3>${ROUND_NAMES[r]}</h3>
        ${Array.from({ length: n }, (_, i) => {
          const base = `bracket.r${r}.${i}`;
          const name = (side) => r === 0
            ? `<input class="bm-name" data-bind="${base}.${side}" placeholder="Joueur" autocomplete="off">`
            : `<input class="bm-name auto" data-auto="${r}.${i}.${side}" readonly placeholder="Vainqueur à venir">`;
          return `<div class="bm" data-m="r${r}.${i}">
            <span class="bm-idx">${r < 2 ? i + 1 : '★'}</span>
            ${name('a')}
            <input class="bm-s" type="number" min="0" data-bind="${base}.sa" data-type="number" aria-label="Score">
            <span class="bm-sep">-</span>
            <input class="bm-s" type="number" min="0" data-bind="${base}.sb" data-type="number" aria-label="Score">
            ${name('b')}
            <button class="btn small icon" data-load="r${r}.${i}" title="Charger dans le scoreboard">▶</button>
          </div>`;
        }).join('')}
      </div>`).join('') + '<div class="be-champ"><span class="sao-orb small"><svg><use href="#i-trophy"/></svg></span><span>Champion :</span><b id="beChamp">—</b></div>';
  })();

  function updateBracketEd(st) {
    const b = SAO.resolveBracket(st.bracket);
    $$('[data-auto]').forEach((el) => {
      const [r, i, side] = el.dataset.auto.split('.');
      el.value = b.rounds[r][i][side] || '';
    });
    $$('.bm').forEach((row) => {
      const [r, i] = row.dataset.m.slice(1).split('.');
      const m = b.rounds[r][i];
      row.classList.toggle('win-a', m.w === 'a');
      row.classList.toggle('win-b', m.w === 'b');
      row.classList.toggle('live', st.live === row.dataset.m);
    });
    $('#beChamp').textContent = b.champion || '—';
    $('.be-champ').classList.toggle('done', !!b.champion);
  }

  $('#bracketEd').addEventListener('click', (e) => {
    const btn = e.target.closest('[data-load]');
    if (!btn) return;
    const key = btn.dataset.load;
    const [r, i] = key.slice(1).split('.').map(Number);
    const b = SAO.resolveBracket(S.bracket);
    const m = b.rounds[r][i];
    if (!m.a || !m.b) { uiToast("Ce match n'a pas encore ses deux joueurs"); return; }
    SAOSync.set([
      { path: 'p1.name', value: m.a }, { path: 'p2.name', value: m.b },
      { path: 'p1.score', value: +m.sa || 0 }, { path: 'p2.score', value: +m.sb || 0 },
      { path: 'event.round', value: ROUND_LABEL[r] },
      { path: 'event.format', value: 'BO' + (b.firstTo * 2 - 1) },
      { path: 'live', value: key }
    ]);
    uiToast(`Match chargé : ${m.a} VS ${m.b}`);
  });

  $('#resetBracket').addEventListener('click', () => {
    if (!confirm('Remettre tous les scores du bracket à zéro ? (les noms sont conservés)')) return;
    const changes = [];
    [['r0', 4], ['r1', 2], ['r2', 1]].forEach(([r, n]) => {
      for (let i = 0; i < n; i++) changes.push({ path: `bracket.${r}.${i}.sa`, value: 0 }, { path: `bracket.${r}.${i}.sb`, value: 0 });
    });
    SAOSync.set(changes);
  });

  $('#schedFromBracket').addEventListener('click', () => {
    const b = SAO.resolveBracket(S.bracket);
    const list = [];
    b.rounds.forEach((ms) => ms.forEach((m) => { if (m.a && m.b && !m.w) list.push({ time: '', a: m.a, b: m.b }); }));
    if (!list.length) { uiToast('Aucun match en attente dans le bracket'); return; }
    SAOSync.set('schedule', list);
    uiToast(list.length + ' match(s) ajouté(s) au programme');
  });

  /* ==========================================================================
     VAINQUEUR
     ========================================================================== */
  $('#winFromBracket').addEventListener('click', () => {
    const c = SAO.resolveBracket(S.bracket).champion;
    if (!c) { uiToast("Le bracket n'a pas encore de champion"); return; }
    SAOSync.set('winner.name', c);
  });
  $('#winFromMatch').addEventListener('click', () => {
    const s1 = +S.p1.score || 0, s2 = +S.p2.score || 0;
    if (s1 === s2) { uiToast('Égalité : aucun vainqueur'); return; }
    SAOSync.set('winner.name', s1 > s2 ? S.p1.name : S.p2.name);
  });
  $('#winShow').addEventListener('click', () => SAOSync.set('scene', 'winner'));

  /* ==========================================================================
     COMPTE À REBOURS
     ========================================================================== */
  function startTimer(min) {
    const ms = Math.max(0, Math.round(min * 60000));
    SAOSync.set([{ path: 'timer.endsAt', value: SAOSync.now() + ms }, { path: 'timer.duration', value: ms }]);
  }
  $$('[data-timer]').forEach((b) => b.addEventListener('click', () => { $('#tmMin').value = b.dataset.timer; startTimer(+b.dataset.timer); }));
  $('#tmStart').addEventListener('click', () => startTimer(parseFloat($('#tmMin').value) || 0));
  $('#tmStop').addEventListener('click', () => SAOSync.set([{ path: 'timer.endsAt', value: 0 }, { path: 'timer.duration', value: 0 }]));
  $$('[data-tadd]').forEach((b) => b.addEventListener('click', () => {
    const d = +b.dataset.tadd * 60000, t = S.timer || {};
    if (!t.endsAt) { if (d > 0) startTimer(d / 60000); return; }
    const end = Math.max(SAOSync.now(), (+t.endsAt) + d);
    SAOSync.set([{ path: 'timer.endsAt', value: end }, { path: 'timer.duration', value: Math.max(1, (+t.duration || 0) + d) }]);
  }));
  function updateTimerLive() {
    const t = S.timer || {}, el = $('#timerLive');
    if (!+t.endsAt) { el.textContent = '--:--'; el.classList.remove('run'); return; }
    const sec = Math.ceil(Math.max(0, t.endsAt - SAOSync.now()) / 1000);
    el.textContent = `${String(Math.floor(sec / 60)).padStart(2, '0')}:${String(sec % 60).padStart(2, '0')}`;
    el.classList.toggle('run', sec > 0);
  }
  setInterval(updateTimerLive, 500);

  /* ==========================================================================
     ANNONCES
     ========================================================================== */
  const PRESETS = {
    pause: () => ({ style: 'warning', kind: 'alert', title: 'Pause technique', text: 'Un problème technique est en cours de résolution.\nMerci de votre patience !', dur: 8 }),
    next: () => ({ style: 'info', kind: 'alert', title: 'Prochain match', text: `${S.p1.name}  VS  ${S.p2.name}\nPréparez-vous !`, dur: 6 }),
    record: () => ({ style: 'success', kind: 'toast', title: 'Exploit !', text: 'Quelle action incroyable !', dur: 5 }),
    welcome: () => ({ style: 'info', kind: 'toast', title: 'Bienvenue !', text: `Bienvenue sur ${S.event.name}`, dur: 5 })
  };
  $('#alertPresets').addEventListener('click', (e) => {
    const b = e.target.closest('[data-preset]');
    if (!b) return;
    const p = PRESETS[b.dataset.preset]();
    $('#alStyle').value = p.style; $('#alKind').value = p.kind;
    $('#alTitle').value = p.title; $('#alText').value = p.text; $('#alDur').value = p.dur;
    uiToast('Modèle chargé : vérifie puis clique sur Envoyer');
  });
  $('#alSend').addEventListener('click', () => {
    const style = $('#alStyle').value;
    SAOSync.fx({
      type: $('#alKind').value,
      style: style === 'success' && $('#alKind').value === 'toast' ? 'gold' : style,
      icon: style === 'success' ? 'star' : style === 'warning' ? 'warning' : 'info',
      title: $('#alTitle').value,
      text: $('#alText').value,
      duration: parseFloat($('#alDur').value) || 6
    });
    uiToast('Annonce envoyée');
  });

  /* ==========================================================================
     CADRE CAMÉRA
     ========================================================================== */
  let camText = '';
  function updateCamCoords(st) {
    const r = SAO.camRect(st.cam);
    const cells = [['Position X', r.x], ['Position Y', r.y], ['Largeur', r.w], ['Hauteur', r.h]];
    const html = cells.map(([k, v]) => `<div><span>${k}</span><b>${v}</b></div>`).join('');
    const host = $('#camCoords');
    if (host.innerHTML !== html) host.innerHTML = html;
    camText = `Position : ${r.x} ; ${r.y} — Taille de la boîte englobante : ${r.w} × ${r.h}`;
  }
  $('#camCopy').addEventListener('click', () => {
    const done = () => uiToast('Copié : ' + camText);
    if (navigator.clipboard && window.isSecureContext) navigator.clipboard.writeText(camText).then(done, () => fallbackCopy(camText, done));
    else fallbackCopy(camText, done);
  });

  /* ==========================================================================
     SONS
     ========================================================================== */
  (function buildSounds() {
    $('#sndList').innerHTML = SAOSfx.SLOTS.map((s) => `
      <div class="snd" data-slot="${s.key}">
        <button class="btn small icon" data-snd-play="${s.key}" title="Écouter">▶</button>
        <div class="snd-main">
          <div class="snd-label">${esc(s.label)} <code>${s.key}</code></div>
          <div class="snd-file" data-snd-status="${s.key}">Son synthétisé</div>
        </div>
        <label class="btn small" title="Importer un fichier audio">Importer<input type="file" accept="audio/*,.mp3,.ogg,.wav,.m4a" hidden data-snd-file="${s.key}"></label>
        <button class="btn small icon danger" data-snd-del="${s.key}" title="Supprimer le fichier (retour au son synthétisé)">✕</button>
      </div>`).join('');
    if (SAOSync.local) {
      $$('#sndList [data-snd-file], #sndList [data-snd-del]').forEach((el) => { (el.closest('label') || el).classList.add('disabled'); });
      $('#sndHint').innerHTML = 'Mode sans serveur : copie tes fichiers dans le dossier <code>sounds/</code> (ex. <code>open.mp3</code>) puis recharge la page. Lance <code>start.bat</code> pour pouvoir les importer d\'ici.';
    }
    if (SAOSync.cloud) {
      $('#sndHint').textContent = 'Glisse un fichier audio (mp3, ogg, wav, m4a, 5 Mo max) sur une ligne ou clique sur « Importer » : il est envoyé en ligne et joué par l\'overlay, où qu\'il tourne. Sans fichier, un son synthétisé de remplacement est joué.';
    }
  })();
  const SOUND_MAX = SAOSync.cloud ? 5 : 10; // Mo

  function renderSoundStatus(stat) {
    SAOSfx.SLOTS.forEach(({ key }) => {
      const st = stat[key], row = $(`.snd[data-slot="${key}"]`);
      const label = !st.custom ? 'Son synthétisé' : st.error ? `${st.name} : fichier illisible` : st.ready ? st.name : `${st.name} (chargement…)`;
      const el = $(`[data-snd-status="${key}"]`);
      el.textContent = label;
      row.classList.toggle('custom', st.custom && !st.error);
      row.classList.toggle('error', st.error);
      $(`[data-snd-del="${key}"]`).disabled = !st.custom || SAOSync.local;
    });
  }
  SAOSfx.onChange(renderSoundStatus);
  renderSoundStatus(SAOSfx.status());

  function uploadSound(slot, file) {
    if (SAOSync.local) { uiToast('Lance start.bat pour importer des sons depuis le panneau'); return; }
    const ext = (file.name.split('.').pop() || '').toLowerCase();
    if (!SAOSfx.EXTS.includes(ext)) { uiToast('Format non pris en charge (mp3, ogg, wav, m4a)'); return; }
    if (file.size > SOUND_MAX * 1024 * 1024) { uiToast(`Fichier trop lourd (${SOUND_MAX} Mo max)`); return; }
    uiToast('Import de ' + file.name + '…');
    fetch(`api/sounds/${slot}?ext=${ext}&name=${encodeURIComponent(file.name)}`, { method: 'PUT', body: file, headers: SAOSync.authHeaders() })
      .then((r) => r.json().catch(() => { throw new Error('redémarre le serveur (start.bat) pour activer cette fonction'); }))
      .then((j) => { if (!j.ok) throw new Error(j.error); SAOSfx.setFiles(j.files); uiToast('Son importé : ' + slot); })
      .catch((e) => uiToast('Import impossible : ' + e.message));
  }

  $('#sndList').addEventListener('click', (e) => {
    const p = e.target.closest('[data-snd-play]');
    if (p) { SAOSfx.play(p.dataset.sndPlay, { force: true }); return; }
    const d = e.target.closest('[data-snd-del]');
    if (d) {
      const slot = d.dataset.sndDel;
      fetch(`api/sounds/${slot}`, { method: 'DELETE', headers: SAOSync.authHeaders() })
        .then((r) => r.json())
        .then((j) => { if (!j.ok) throw new Error(j.error); SAOSfx.setFiles(j.files); uiToast('Retour au son synthétisé : ' + slot); })
        .catch(() => uiToast('Suppression impossible'));
    }
  });
  $('#sndList').addEventListener('change', (e) => {
    const inp = e.target.closest('[data-snd-file]');
    if (inp && inp.files[0]) uploadSound(inp.dataset.sndFile, inp.files[0]);
    if (inp) inp.value = '';
  });
  ['dragenter', 'dragover'].forEach((ev) => $('#sndList').addEventListener(ev, (e) => {
    const row = e.target.closest('.snd');
    if (!row) return;
    e.preventDefault();
    $$('#sndList .snd.drop').forEach((r) => r !== row && r.classList.remove('drop'));
    row.classList.add('drop');
  }));
  $('#sndList').addEventListener('dragleave', (e) => { const row = e.target.closest('.snd'); if (row && !row.contains(e.relatedTarget)) row.classList.remove('drop'); });
  /* Un fichier lâché à côté d'une ligne ne doit pas ouvrir le fichier dans l'onglet */
  ['dragover', 'drop'].forEach((ev) => document.addEventListener(ev, (e) => {
    if (e.dataTransfer && Array.from(e.dataTransfer.types || []).includes('Files')) e.preventDefault();
  }));
  $('#sndList').addEventListener('drop', (e) => {
    const row = e.target.closest('.snd');
    if (!row) return;
    e.preventDefault();
    row.classList.remove('drop');
    const f = e.dataTransfer.files[0];
    if (f) uploadSound(row.dataset.slot, f);
  });

  /* ==========================================================================
     MUSIQUES YOUTUBE (jouées par l'overlay, voir assets/music.js)
     ========================================================================== */
  const TRACKS = SAO_DEFAULT_STATE.music.tracks.length;
  $('#trkList').innerHTML = Array.from({ length: TRACKS }, (_, i) => `
    <div class="trk" data-trk="${i}">
      <button class="btn small icon" data-mplay="${i}" title="Lancer cette musique">▶</button>
      <span class="trk-num">${i + 1}</span>
      <input data-bind="music.tracks.${i}.title" placeholder="Titre (rempli tout seul)" autocomplete="off">
      <input data-bind="music.tracks.${i}.url" data-role="url" placeholder="Lien YouTube" autocomplete="off" spellcheck="false">
      <div class="trk-stat" data-mstat="${i}"></div>
    </div>`).join('');

  /* Vérifie un lien via oEmbed (titre + vidéo intégrable ?), une fois par vidéo */
  const ytCache = {};
  function checkVideo(id) {
    if (!ytCache[id]) {
      ytCache[id] = fetch('https://www.youtube.com/oembed?format=json&url=' + encodeURIComponent('https://www.youtube.com/watch?v=' + id))
        .then((r) => {
          if (r.ok) return r.json().then((j) => ({ ok: true, title: j.title, author: j.author_name }));
          if (r.status === 401 || r.status === 403) return { ok: false, error: 'Intégration refusée par l\'auteur : cette vidéo ne jouera pas dans l\'overlay' };
          return { ok: false, error: 'Vidéo introuvable ou privée' };
        })
        .catch(() => { delete ytCache[id]; return { ok: null }; }); // hors ligne : impossible de vérifier
    }
    return ytCache[id];
  }
  const fmtTime = (s) => Math.floor(s / 60) + ':' + String(s % 60).padStart(2, '0');

  const trkSeen = {};
  function updateTrackStatus(i, url) {
    const el = $(`[data-mstat="${i}"]`);
    const set = (txt, cls) => { el.textContent = txt; el.className = 'trk-stat' + (cls ? ' ' + cls : ''); };
    if (!url) return set('');
    const info = SAO.youtubeInfo(url);
    if (!info) return set('Lien YouTube non reconnu', 'bad');
    set('Vérification…');
    checkVideo(info.id).then((r) => {
      if (trkSeen[i] !== url) return; // le lien a changé entre-temps
      if (r.ok === false) return set(r.error, 'bad');
      set(r.ok ? '✓ ' + (r.author || 'Vidéo trouvée') + (info.start ? ` · démarre à ${fmtTime(info.start)}` : '') : '', r.ok ? 'ok' : '');
      const cur = SAOSync.state.music.tracks[i] || {};
      const titlePath = `music.tracks.${i}.title`;
      if (r.ok && r.title && !String(cur.title || '').trim() && SAOSync.canEdit && !pendingFns[titlePath]) SAOSync.set(titlePath, r.title);
    });
  }

  SAOSync.on('state', (st) => {
    const m = st.music || {};
    let now = '';
    for (let i = 0; i < TRACKS; i++) {
      const t = (m.tracks || [])[i] || {};
      const row = $(`.trk[data-trk="${i}"]`);
      const playing = !!m.playing && m.current === i;
      row.classList.toggle('playing', playing);
      const btn = row.querySelector('[data-mplay]');
      btn.textContent = playing ? '■' : '▶';
      btn.title = playing ? 'Arrêter (avec fondu)' : 'Lancer cette musique (fondu enchaîné)';
      if (playing) now = t.title || 'Musique ' + (i + 1);
      const url = String(t.url || '').trim();
      if (trkSeen[i] !== url) { trkSeen[i] = url; updateTrackStatus(i, url); }
    }
    $('#musicNow').textContent = now;
  });

  $('#trkList').addEventListener('click', (e) => {
    const b = e.target.closest('[data-mplay]');
    if (!b) return;
    const i = +b.dataset.mplay;
    flush(`music.tracks.${i}.url`); // envoie le lien en cours de saisie avant de lancer
    const m = SAOSync.state.music;
    if (m.playing && m.current === i) { SAOSync.set('music.playing', false); return; }
    if (!SAO.youtubeInfo((m.tracks[i] || {}).url)) { uiToast('Colle d\'abord un lien YouTube valide'); return; }
    const at = SAOSync.now();
    lastLaunch = { at, prev: { current: m.current, playing: m.playing, startedAt: m.startedAt } };
    SAOSync.set([{ path: 'music.current', value: i }, { path: 'music.playing', value: true }, { path: 'music.startedAt', value: at }]);
  });

  /* L'overlay signale une vidéo que YouTube refuse de lire : on l'affiche et on revient à la musique d'avant */
  let lastLaunch = null;
  const reportsSeen = new Set();
  const MUSIC_ERR = {
    2: 'lien invalide', 5: 'lecture impossible dans le navigateur d\'OBS', 100: 'vidéo introuvable ou privée',
    101: 'YouTube refuse la lecture de cette vidéo hors de YouTube', 150: 'YouTube refuse la lecture de cette vidéo hors de YouTube',
    153: 'lecteur YouTube refusé'
  };
  SAOSync.on('fx', (fx) => {
    if (!fx || fx.type !== 'report' || fx.kind !== 'music') return;
    const tag = fx.index + '|' + fx.at;
    if (reportsSeen.has(tag)) return;   // un rapport par lancement, même avec plusieurs sources OBS
    reportsSeen.add(tag);
    const why = MUSIC_ERR[fx.code] || 'erreur YouTube ' + fx.code;
    if (fx.video) ytCache[fx.video] = Promise.resolve({ ok: false, error: '✕ ' + why + ' : choisis une autre vidéo' });
    const st = $(`[data-mstat="${fx.index}"]`);
    if (st) { st.textContent = '✕ ' + why + ' : choisis une autre vidéo'; st.className = 'trk-stat bad'; }
    uiToast(`Musique ${fx.index + 1} : ${why}`);
    const m = SAOSync.state.music;
    if (lastLaunch && lastLaunch.at === fx.at && m.playing && m.current === fx.index && +m.startedAt === +fx.at) {
      const p = lastLaunch.prev;
      lastLaunch = null;
      SAOSync.set([{ path: 'music.current', value: p.current }, { path: 'music.playing', value: !!p.playing }, { path: 'music.startedAt', value: p.startedAt }]);
    }
  });
  $('#musicStop').addEventListener('click', () => SAOSync.set('music.playing', false));

  /* ==========================================================================
     SAUVEGARDE
     ========================================================================== */
  $('#exportBtn').addEventListener('click', () => {
    const blob = new Blob([JSON.stringify(S, null, 2)], { type: 'application/json' });
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = `sao-overlay-${new Date().toISOString().slice(0, 10)}.json`;
    document.body.appendChild(a); a.click(); a.remove();
    setTimeout(() => URL.revokeObjectURL(a.href), 1000);
  });
  $('#importFile').addEventListener('change', (e) => {
    const f = e.target.files[0];
    if (!f) return;
    f.text().then((txt) => {
      const data = JSON.parse(txt);
      SAOSync.replace(data.state || data);
      uiToast('Configuration importée');
    }).catch(() => uiToast('Fichier invalide'));
    e.target.value = '';
  });
  $('#resetAll').addEventListener('click', () => {
    if (!confirm('Tout réinitialiser (joueurs, bracket, textes…) ?')) return;
    SAOSync.replace(SAO.clone(SAO_DEFAULT_STATE));
    uiToast('Configuration réinitialisée');
  });

  fill(S);
})();
