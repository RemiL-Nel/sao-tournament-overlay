/* Utilitaires partagés (serveur Node + navigateur). */
(function (root) {
  const isObj = (v) => v && typeof v === 'object' && !Array.isArray(v);

  function clone(v) { return JSON.parse(JSON.stringify(v)); }

  /* Fusion profonde : les objets sont fusionnés, les tableaux et valeurs remplacés. */
  function deepMerge(base, patch) {
    if (!isObj(base) || !isObj(patch)) return clone(patch);
    const out = clone(base);
    for (const k of Object.keys(patch)) {
      out[k] = isObj(out[k]) && isObj(patch[k]) ? deepMerge(out[k], patch[k]) : clone(patch[k]);
    }
    return out;
  }

  /* Complète un état chargé avec les champs par défaut manquants (sans écraser). */
  function withDefaults(defaults, state) {
    if (!isObj(defaults)) return state === undefined ? clone(defaults) : state;
    const out = isObj(state) ? clone(state) : {};
    for (const k of Object.keys(defaults)) {
      if (!(k in out)) out[k] = clone(defaults[k]);
      else if (isObj(defaults[k])) out[k] = withDefaults(defaults[k], out[k]);
    }
    return out;
  }

  function getPath(obj, path) {
    return String(path).split('.').reduce((o, k) => (o == null ? undefined : o[k]), obj);
  }

  function setPath(obj, path, value) {
    const keys = String(path).split('.');
    if (keys.some((k) => k === '__proto__' || k === 'constructor' || k === 'prototype')) return obj;
    let o = obj;
    keys.forEach((k, i) => {
      if (i === keys.length - 1) { o[k] = value; return; }
      if (o[k] == null || typeof o[k] !== 'object') o[k] = /^\d+$/.test(keys[i + 1]) ? [] : {};
      o = o[k];
    });
    return obj;
  }

  /* "BO5" -> 3 manches gagnantes, "FT10" -> 10, "BO1" -> 1. */
  function firstToFromFormat(format) {
    const f = String(format || '').toUpperCase().replace(/\s/g, '');
    let m = f.match(/^BO(\d+)$/);
    if (m) return Math.max(1, Math.ceil(parseInt(m[1], 10) / 2));
    m = f.match(/^(FT|PREMIERA|FIRSTTO)(\d+)$/);
    if (m) return Math.max(1, parseInt(m[2], 10));
    m = f.match(/(\d+)/);
    return m ? Math.max(1, parseInt(m[1], 10)) : 3;
  }

  /* Renvoie 'a', 'b' ou '' selon le vainqueur d'un match du bracket. */
  function matchWinner(m, firstTo) {
    if (!m || !m.a || !m.b) return '';
    const sa = +m.sa || 0, sb = +m.sb || 0;
    if (sa >= firstTo && sa > sb) return 'a';
    if (sb >= firstTo && sb > sa) return 'b';
    return '';
  }

  /* Calcule le bracket complet : les tours 2 et 3 reçoivent les vainqueurs automatiquement. */
  function resolveBracket(bracket) {
    const b = clone(bracket || {});
    const ft = Math.max(1, +b.firstTo || 1);
    const rounds = [b.r0 || [], b.r1 || [], b.r2 || []];
    for (let r = 1; r < rounds.length; r++) {
      rounds[r] = rounds[r].map((m, i) => {
        const left = rounds[r - 1][i * 2], right = rounds[r - 1][i * 2 + 1];
        const wl = matchWinner(left, ft), wr = matchWinner(right, ft);
        return Object.assign({}, m, {
          a: wl ? left[wl] : '',
          b: wr ? right[wr] : ''
        });
      });
    }
    const final = rounds[2][0];
    const fw = matchWinner(final, ft);
    return {
      title: b.title || 'BRACKET',
      firstTo: ft,
      rounds: rounds.map((ms) => ms.map((m) => Object.assign({}, m, { w: matchWinner(m, ft) }))),
      champion: fw ? final[fw] : ''
    };
  }

  /* Emplacements de sons (fichiers sounds/<nom>.mp3|ogg|wav|m4a). */
  const SOUND_SLOTS = ['transition', 'open', 'close', 'notify', 'warning', 'point', 'match', 'duel', 'victory', 'linkstart'];
  const SOUND_EXTS = ['mp3', 'ogg', 'wav', 'm4a'];

  /* Rectangle du cadre caméra sur le canevas 1920x1080 (identique pour toutes les scènes). */
  const CAM_WIDTHS = { '16:9': [400, 480, 560], '4:3': [360, 420, 500], '1:1': [270, 320, 380] };
  function camRect(cam) {
    const c = cam || {};
    const ratio = CAM_WIDTHS[c.ratio] ? c.ratio : '16:9';
    const i = { s: 0, m: 1, l: 2 }[c.size];
    const w = CAM_WIDTHS[ratio][i == null ? 1 : i];
    const [rw, rh] = ratio.split(':').map(Number);
    const h = Math.round((w * rh) / rw);
    const pos = ['tl', 'tr', 'bl', 'br'].includes(c.pos) ? c.pos : 'br';
    const top = pos[0] === 't', left = pos[1] === 'l';
    const tab = c.tab === false ? 0 : 36;          // onglet nom + LIVE (au-dessus, ou dessous si en haut)
    const x = left ? 36 : 1920 - 36 - w;
    const y = top ? 36 : 1080 - 72 - h;            // en bas : laisse la place au bandeau défilant
    return { x, y, w, h, pos, top, left, tab };
  }

  /* Retire les champs des anciennes versions (barres de vie, équipes, niveaux). */
  function cleanState(st) {
    if (!isObj(st)) return st;
    ['p1', 'p2'].forEach((p) => { if (isObj(st[p])) { delete st[p].team; delete st[p].lv; delete st[p].hp; delete st[p].color; } });
    if (isObj(st.display)) { delete st.display.hpMode; delete st.display.showHp; }
    return st;
  }

  const api = { clone, deepMerge, withDefaults, getPath, setPath, firstToFromFormat, matchWinner, resolveBracket, SOUND_SLOTS, SOUND_EXTS, camRect, cleanState };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.SAO = api;
})(typeof self !== 'undefined' ? self : this);
