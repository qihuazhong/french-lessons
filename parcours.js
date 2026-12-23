// Personal mastery overlay + game layer for parcours.html.
// Reads the progress doc (srs.js, localStorage-first) and decorates each
// <article class="gp" data-gp="<id>"> with its mastery state. Shown whenever
// this browser has progress, signed in or not; signing in only adds sync.
// The game layer (XP, ranks, worlds, mission, Défi éclair, badges) derives its
// state from the same mastery evidence; only lightweight UI preferences and
// the daily quiz result live in localStorage (fr-parcours-game-v1).
(function (root) {
  'use strict';

  var HIDE_KEY = 'fr-parcours-hide-mastery';
  var GAME_KEY = 'fr-parcours-game-v1';
  var DAY = 86400000;
  var LEVELS = ['A1', 'A2', 'B1', 'B2', 'C1', 'C2'];
  var STATE_NAMES = ['Non commencé', 'Découvert', 'En cours', 'Acquis', 'Maîtrisé'];

  // XP gained per point according to its current mastery state.
  var XP_BY_STATE = [0, 5, 15, 30, 50];
  var RANKS = [
    { n: 1, name: 'Curieux', xp: 0 },
    { n: 2, name: 'Apprenti', xp: 30 },
    { n: 3, name: 'Explorateur', xp: 90 },
    { n: 4, name: 'Aventurier', xp: 200 },
    { n: 5, name: 'Conteur', xp: 380 },
    { n: 6, name: 'Stratège', xp: 650 },
    { n: 7, name: 'Éloquent', xp: 1000 },
    { n: 8, name: 'Maître', xp: 1450 }
  ];
  var STAR_SVG = '<svg viewBox="0 0 24 24" aria-hidden="true" focusable="false">' +
    '<path d="M12 2.6l2.8 5.9 6.4.8-4.7 4.4 1.2 6.4L12 17l-5.7 3.1 1.2-6.4L2.8 9.3l6.4-.8z" ' +
    'fill="currentColor"/></svg>';
  var WORLD_ICONS = {
    A1: '<svg viewBox="0 0 24 24" aria-hidden="true" focusable="false"><path d="M12 21v-8M12 13c0-4-3-6-7-6 0 4 3 6 7 6zm0-2c0-4 3-7 7-7 0 4-3 7-7 7z" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"/></svg>',
    A2: '<svg viewBox="0 0 24 24" aria-hidden="true" focusable="false"><path d="M4 11l8-7 8 7v9h-5v-6H9v6H4z" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linejoin="round"/></svg>',
    B1: '<svg viewBox="0 0 24 24" aria-hidden="true" focusable="false"><path d="M4 5c3-1 5-1 8 1 3-2 5-2 8-1v13c-3-1-5-1-8 1-3-2-5-2-8-1zM12 6v13" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linejoin="round"/></svg>',
    B2: '<svg viewBox="0 0 24 24" aria-hidden="true" focusable="false"><path d="M4 5h16v11H9l-5 4z" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linejoin="round"/><path d="M8 9h8M8 12h5" stroke="currentColor" stroke-width="2" stroke-linecap="round"/></svg>',
    C1: '<svg viewBox="0 0 24 24" aria-hidden="true" focusable="false"><path d="M20 4c-6 1-11 5-13 11l-2 5 5-2c6-2 10-7 10-14zM7 17l7-7" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"/></svg>',
    C2: '<svg viewBox="0 0 24 24" aria-hidden="true" focusable="false"><path d="M4 17h16l1-9-5 4-4-7-4 7-5-4z" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linejoin="round"/></svg>'
  };
  var CONFETTI_COLORS = ['#16357a', '#1e7a46', '#c8102e', '#b5530f', '#6b3fa0', '#0e6b62'];

  function T(key, vars) {
    return root.I18N ? root.I18N.t(key, vars) : key;
  }
  function TOr(key, fallback, vars) {
    var v = T(key, vars);
    return v === key && fallback != null ? fallback : v;
  }
  var PAGE_I18N = null;
  function langCode() { return root.I18N ? root.I18N.getLang() : 'fr'; }
  function locPoint(id) {
    if (!PAGE_I18N || langCode() === 'fr') return null;
    var c = PAGE_I18N.curriculum && PAGE_I18N.curriculum[langCode()];
    return c && c.points && c.points[id] || null;
  }
  function pointTitleOf(id, fallback) {
    var lp = locPoint(id);
    return (lp && lp.title) || fallback;
  }
  function stateLabel(m) {
    if (!m) return T('state.0');
    if (m.stale) return T('state.stale');
    return T('state.' + (m.state || 0));
  }
  function rankNameOf(r) { return TOr('rank.' + r.n, r.name); }
  function levelNameOf(meta) { return TOr('level.' + meta.id + '.name', meta.name); }
  function bossNameOf(meta) { return TOr('boss.' + meta.id + '.name', (meta.boss && meta.boss.name) || meta.id); }
  function bossDescOf(meta) { return TOr('boss.' + meta.id + '.desc', (meta.boss && meta.boss.desc) || ''); }
  function pct(x) { return Math.round(x * 100) + ' %'; }

  function ago(t, now) {
    if (!t) return '';
    var d = Math.floor((now - t) / DAY);
    if (d <= 0) return T('ev.today');
    if (d === 1) return T('ev.yesterday');
    if (d < 60) return T('ev.daysAgo', { n: d });
    return T('ev.monthsAgo', { n: Math.round(d / 30) });
  }

  function evidence(m, now) {
    var parts = [];
    if (m.attempts) parts.push(T('ev.exercises', { n: m.attempts, s: m.attempts > 1 ? 's' : '', pct: Math.round(m.acc * 100) }));
    else if (m.partial) parts.push(T('ev.partial'));
    if (m.cards) parts.push(m.ivl ? T('ev.cardIvl', { n: m.ivl }) : T('ev.card'));
    if (m.last) parts.push(ago(m.last, now));
    return parts.join(' · ');
  }

  // The learner's current level: the highest level with at least
  // LEVEL_MIN_POINTS points at « En cours » or beyond (or « À revoir »), so one
  // exploratory exercise at a higher level doesn't move it. null if none.
  var LEVEL_MIN_POINTS = 2;
  function currentLevel(points, ms) {
    var count = {};
    points.forEach(function (p) {
      var m = ms[p.id];
      if (m && (m.state >= 2 || m.stale)) count[p.lv] = (count[p.lv] || 0) + 1;
    });
    for (var i = LEVELS.length - 1; i >= 0; i--) {
      if ((count[LEVELS[i]] || 0) >= LEVEL_MIN_POINTS) return LEVELS[i];
    }
    return null;
  }

  // Up to `n` concepts to work on next, among points taught in a lesson and not
  // yet acquired (or due for review):
  //   1. points already in progress or « à revoir », at any level;
  //   2. points at the current level and above, lowest level first;
  //   3. untouched gaps below the current level (only if the list isn't full).
  // A prerequisite blocks a point unless it is acquired — except untouched
  // prerequisites below the current level, which are assumed known.
  function nextUp(points, ms, n) {
    var state = function (id) { return (ms[id] || { state: 0 }).state; };
    var cur = LEVELS.indexOf(currentLevel(points, ms) || 'A1');
    var lvOf = {}, taught = {};
    points.forEach(function (p) { lvOf[p.id] = LEVELS.indexOf(p.lv); if (p.href) taught[p.id] = 1; });
    var ranked = [];
    points.forEach(function (p, i) {
      if (!p.href) return;
      var m = ms[p.id];
      var st = state(p.id);
      if (st >= 3 && !(m && m.stale)) return;
      var ready = (p.pre || []).every(function (q) {
        return !taught[q] || state(q) >= 3 || (lvOf[q] < cur && state(q) === 0);
      });
      if (!ready) return;
      var rank = (st === 2 || (m && m.stale)) ? 0 : (lvOf[p.id] >= cur ? 1 : 2);
      ranked.push({ p: p, rank: rank, lv: lvOf[p.id], i: i });
    });
    ranked.sort(function (a, b) { return a.rank - b.rank || a.lv - b.lv || a.i - b.i; });
    return ranked.slice(0, n).map(function (x) { return x.p; });
  }

  // ---- Game calculations (pure) ---------------------------------------------

  function rankOf(xp) {
    xp = Math.max(0, xp || 0);
    var i = 0;
    for (var k = 0; k < RANKS.length; k++) {
      if (xp >= RANKS[k].xp) i = k;
    }
    var r = RANKS[i];
    var next = RANKS[i + 1] || null;
    var span = next ? next.xp - r.xp : 1;
    var into = next ? xp - r.xp : span;
    return {
      n: r.n, name: r.name, xp: xp, next: next,
      need: next ? next.xp - xp : 0,
      pct: Math.max(0, Math.min(100, Math.round(100 * into / span)))
    };
  }

  function streakOf(doc) {
    var SRS = root.SRS;
    if (SRS && typeof SRS.streak === 'function' && doc) {
      try { return SRS.streak(doc) || 0; } catch (e) {}
    }
    return 0;
  }

  function gameStats(points, ms, doc) {
    var taught = 0, acquired = 0, acquiredTaught = 0, mastered = 0, started = 0, stale = 0, xp = 0;
    var byLevel = {};
    LEVELS.forEach(function (lv) { byLevel[lv] = { taught: 0, total: 0, acquired: 0, acquiredTaught: 0, started: 0, xp: 0 }; });
    points.forEach(function (p) {
      var m = ms[p.id] || { state: 0 };
      var st = m.state || 0;
      var lv = byLevel[p.lv] || (byLevel[p.lv] = { taught: 0, total: 0, acquired: 0, acquiredTaught: 0, started: 0, xp: 0 });
      lv.total++;
      lv.xp += XP_BY_STATE[st] || 0;
      xp += XP_BY_STATE[st] || 0;
      if (st >= 1) { started++; lv.started++; }
      if (st >= 3) { acquired++; lv.acquired++; }
      if (st === 4) mastered++;
      if (m.stale) stale++;
      if (p.href) {
        taught++;
        lv.taught++;
        if (st >= 3) { acquiredTaught++; lv.acquiredTaught++; }
      }
    });
    return {
      taught: taught, started: started, acquired: acquired, acquiredTaught: acquiredTaught,
      mastered: mastered, stale: stale, xp: xp, rank: rankOf(xp), byLevel: byLevel,
      streak: streakOf(doc)
    };
  }

  function badgesOf(stats, game, levels) {
    var list = [];
    function add(id, name, desc, value, goal, color) {
      value = Math.max(0, value || 0);
      var nm = T('badge.' + id + '.name'), ds = T('badge.' + id + '.desc');
      list.push({
        id: id,
        name: nm === 'badge.' + id + '.name' ? name : nm,
        desc: ds === 'badge.' + id + '.desc' ? desc : ds,
        value: value, goal: goal, color: color,
        unlocked: value >= goal
      });
    }
    add('first-step', 'Premier pas', 'Commencer un premier point de grammaire', stats.started, 1, '#16357a');
    add('five-started', 'En route', 'Découvrir 5 points de grammaire', stats.started, 5, '#16357a');
    add('first-acquired', 'Premier acquis', 'Obtenir un point « Acquis » ou « Maîtrisé »', stats.acquired, 1, '#1e7a46');
    add('first-mastered', 'Sans faute', 'Maîtriser un point de grammaire', stats.mastered, 1, '#b5530f');
    add('three-mastered', 'Trio gagnant', 'Maîtriser 3 points de grammaire', stats.mastered, 3, '#6b3fa0');
    add('streak-3', 'Régulier', 'S’entraîner 3 jours de suite', stats.streak, 3, '#c8102e');
    add('quiz-ace', 'As du défi', 'Réussir un Défi éclair 3/3', (game && game.quizAce) ? 1 : 0, 1, '#16357a');
    var bossRecs = (game && game.bosses) || {};
    var bossesWon = Object.keys(bossRecs).filter(function (lv) {
      return bossRecs[lv] && bossRecs[lv].wins > 0;
    }).length;
    var bossTotal = (levels || []).filter(function (m) { return m.boss && !m.boss.soon && m.boss.questions > 0; }).length;
    add('boss-first', 'Tombeur de boss', 'Vaincre un boss de monde', bossesWon, 1, '#8a1c2b');
    if (bossTotal > 0) {
      add('boss-all', 'Grand vainqueur', 'Vaincre tous les boss des mondes', bossesWon, bossTotal, '#b5530f');
    }
    (levels || []).forEach(function (meta) {
      var b = stats.byLevel[meta.id];
      if (!b || !b.taught) return;
      add('world-' + meta.id.toLowerCase(), 'Monde ' + meta.id + ' conquis',
        'Acquérir tous les points ' + meta.id + ' qui ont une leçon',
        b.acquiredTaught, b.taught, meta.color || '#16357a');
    });
    if (stats.taught) {
      add('grand-tour', 'Grande traversée', 'Acquérir tous les points qui ont une leçon',
        stats.acquiredTaught, stats.taught, '#0e6b62');
    }
    var unlocked = list.filter(function (b) { return b.unlocked; }).length;
    return { list: list, unlocked: unlocked, total: list.length };
  }

  // ---- Local game state (UI preferences + daily quiz only) ------------------

  function loadGame() {
    try {
      var g = JSON.parse(localStorage.getItem(GAME_KEY) || '{}');
      return g && typeof g === 'object' ? g : {};
    } catch (e) { return {}; }
  }
  function saveGame(g) {
    try { localStorage.setItem(GAME_KEY, JSON.stringify(g)); } catch (e) {}
  }
  function pad2(n) { return n < 10 ? '0' + n : '' + n; }
  function todayKey() {
    var d = new Date();
    return d.getFullYear() + '-' + pad2(d.getMonth() + 1) + '-' + pad2(d.getDate());
  }
  function hashStr(s) {
    var h = 2166136261;
    for (var i = 0; i < s.length; i++) {
      h ^= s.charCodeAt(i);
      h = Math.imul(h, 16777619);
    }
    return h >>> 0;
  }
  function prng(seed) {
    var a = seed >>> 0;
    return function () {
      a |= 0; a = a + 0x6D2B79F5 | 0;
      var t = Math.imul(a ^ a >>> 15, 1 | a);
      t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t;
      return ((t ^ t >>> 14) >>> 0) / 4294967296;
    };
  }
  function shuffle(arr, rnd) {
    for (var i = arr.length - 1; i > 0; i--) {
      var j = Math.floor(rnd() * (i + 1));
      var tmp = arr[i]; arr[i] = arr[j]; arr[j] = tmp;
    }
    return arr;
  }

  function makeQuestion(q, bank, rnd) {
    var opts = [q.fr], used = {};
    used[q.fr] = 1;
    var lvIdx = function (lv) { return LEVELS.indexOf(lv); };
    var dist = bank.filter(function (x) { return x.p !== q.p && !used[x.fr]; });
    shuffle(dist, rnd);
    dist.sort(function (a, b) {
      return Math.abs(lvIdx(a.lv) - lvIdx(q.lv)) - Math.abs(lvIdx(b.lv) - lvIdx(q.lv));
    });
    for (var k = 0; k < dist.length && opts.length < 3; k++) {
      if (!used[dist[k].fr]) { used[dist[k].fr] = 1; opts.push(dist[k].fr); }
    }
    var correctText = q.fr;
    shuffle(opts, rnd);
    return { q: q, options: opts, correct: opts.indexOf(correctText) };
  }

  function quizPool(data, ms, has, seed) {
    var bank = (data.quiz || []).slice();
    if (!bank.length) return [];
    var pool;
    if (!has) {
      pool = bank.filter(function (q) { return q.lv === 'A1' || q.lv === 'A2'; });
      if (pool.length < 6) pool = bank;
    } else {
      pool = bank.filter(function (q) {
        var m = ms[q.p];
        return !m || m.state < 3 || m.stale;
      });
      if (pool.length < 6) pool = bank;
    }
    var rnd = prng(seed);
    var order = shuffle(pool.slice(), rnd);
    var picked = [], seen = {};
    for (var i = 0; i < order.length && picked.length < 3; i++) {
      if (!seen[order[i].p]) { seen[order[i].p] = 1; picked.push(order[i]); }
    }
    for (var j = 0; j < bank.length && picked.length < 3; j++) {
      if (!seen[bank[j].p]) { seen[bank[j].p] = 1; picked.push(bank[j]); }
    }
    return picked.map(function (q) { return makeQuestion(q, bank, rnd); });
  }

  // World boss helpers (pure, exported for tests).
  function bossProgress(stats, meta) {
    var b = (stats && stats.byLevel && stats.byLevel[meta.id]) || { taught: 0, acquiredTaught: 0 };
    var taught = b.taught || 0;
    var acquired = b.acquiredTaught || 0;
    var need = taught > 0 ? Math.ceil(taught / 2) : 0;
    var soon = !meta.boss || !!meta.boss.soon || !(meta.boss.questions > 0);
    return {
      taught: taught, acquired: acquired, need: need, soon: soon,
      ready: !soon && taught > 0 && acquired >= need
    };
  }

  function bossPool(data, lv, seed) {
    var bank = (data && data.quiz) || [];
    var pool = bank.filter(function (q) { return q.lv === lv; });
    if (!pool.length) return [];
    var rnd = prng(seed == null ? 1 : seed);
    var order = shuffle(pool.slice(), rnd);
    var n = Math.min(5, order.length);
    return order.slice(0, n).map(function (q) { return makeQuestion(q, bank, rnd); });
  }

  function hidden() {
    try { return localStorage.getItem(HIDE_KEY) === '1'; } catch (e) { return false; }
  }
  function setHidden(v) {
    try { localStorage.setItem(HIDE_KEY, v ? '1' : '0'); } catch (e) {}
  }

  function el(tag, cls, text) {
    var e = document.createElement(tag);
    if (cls) e.className = cls;
    if (text != null) e.textContent = text;
    return e;
  }

  function clearOverlay() {
    Array.prototype.forEach.call(document.querySelectorAll('.gp'), function (a) {
      a.className = a.className.replace(/\s*\bm-(\d|stale)\b/g, '');
      var chip = a.querySelector('.gp-state');
      if (chip) { chip.hidden = true; chip.textContent = ''; chip.removeAttribute('title'); }
      var ev = a.querySelector('.gp-evid');
      if (ev) ev.parentNode.removeChild(ev);
    });
    Array.prototype.forEach.call(document.querySelectorAll('.lv-prog'), function (p) { p.hidden = true; p.textContent = ''; });
    Array.prototype.forEach.call(document.querySelectorAll('.lv-medal'), function (m) { m.hidden = true; });
    Array.prototype.forEach.call(document.querySelectorAll('.level'), function (s) { s.classList.remove('world-done'); });
  }

  function paint(points, ms, now) {
    var byLevel = {};
    points.forEach(function (p) {
      var m = ms[p.id] || { state: 0, label: STATE_NAMES[0] };
      var a = document.getElementById('gp-' + p.id);
      if (!a) return;
      a.classList.add('m-' + m.state);
      if (m.stale) a.classList.add('m-stale');
      var chip = a.querySelector('.gp-state');
      chip.textContent = stateLabel(m);
      chip.hidden = !p.href && !ms[p.id]; // nothing to start yet: no lesson teaches it
      var ev = evidence(m, now);
      if (ev) {
        chip.title = ev;
        var line = el('p', 'gp-evid', ev);
        a.insertBefore(line, a.querySelector('.study'));
      }
      var b = byLevel[p.lv] || (byLevel[p.lv] = [0, 0, 0, 0, 0, 0]);
      b[m.stale ? 5 : m.state]++;
    });
    LEVELS.forEach(function (lv) {
      var sec = document.getElementById('niveau-' + lv.toLowerCase());
      var box = sec && sec.querySelector('.lv-prog');
      var b = byLevel[lv];
      if (!box || !b) return;
      var total = b.reduce(function (x, y) { return x + y; }, 0);
      var bar = el('div', 'lv-bar');
      bar.setAttribute('role', 'img');
      [[4, '--m4'], [3, '--m3'], [5, '--mr'], [2, '--m2'], [1, '--m1']].forEach(function (s) {
        if (!b[s[0]]) return;
        var seg = el('span');
        seg.style.width = (100 * b[s[0]] / total) + '%';
        seg.style.background = 'var(' + s[1] + ')';
        bar.appendChild(seg);
      });
      var acquired = b[3] + b[4];
      bar.setAttribute('aria-label', T('levels.progressAria', { acquired: acquired, total: total }));
      box.textContent = '';
      box.appendChild(bar);
      box.appendChild(el('span', null, acquired + '/' + total + ' ' + T('state.3').toLowerCase() +
        (b[5] ? ' · ' + b[5] + ' ' + T('panel.stale') : '')));
      box.hidden = false;
      if (sec) {
        var taught = 0, acq = 0;
        points.forEach(function (p) {
          if (p.lv !== lv || !p.href) return;
          taught++;
          var pm = ms[p.id];
          if (pm && pm.state >= 3) acq++;
        });
        var done = taught > 0 && acq === taught;
        sec.classList.toggle('world-done', done);
        var medal = sec.querySelector('.lv-medal');
        if (medal) medal.hidden = !done;
      }
    });
  }

  function renderPanel(box, opts) {
    box.textContent = '';
    box.hidden = false;
    var signed = opts.signed, ms = opts.ms;
    if (!opts.has) {
      box.className = 'me quiet';
      box.appendChild(document.createTextNode(T('panel.noProgress')));
      if (!signed) {
        var a = el('a', null, T('panel.signIn'));
        a.href = 'progres.html#sync';
        box.appendChild(a);
        box.appendChild(document.createTextNode(T('panel.signInSuffix')));
      }
      return;
    }
    if (opts.hide) {
      box.className = 'me quiet';
      var top0 = el('div', 'me-top');
      top0.appendChild(el('span', null, T('panel.hidden')));
      var show = el('button', 'me-btn', T('panel.show'));
      show.type = 'button';
      show.addEventListener('click', opts.onToggle);
      top0.appendChild(show);
      box.appendChild(top0);
      return;
    }
    box.className = 'me';
    var top = el('div', 'me-top');
    top.appendChild(el('h2', null, T('panel.title')));
    var hideBtn = el('button', 'me-btn', T('panel.hide'));
    hideBtn.type = 'button';
    hideBtn.addEventListener('click', opts.onToggle);
    top.appendChild(hideBtn);
    box.appendChild(top);

    var counts = [0, 0, 0, 0, 0], stale = 0;
    opts.points.forEach(function (p) {
      var m = ms[p.id];
      if (!m) { if (p.href) counts[0]++; return; }
      if (m.stale) stale++; else counts[m.state]++;
    });
    var legend = el('div', 'me-legend');
    [[4, '--m4'], [3, '--m3'], [2, '--m2'], [1, '--m1']].forEach(function (s) {
      var item = el('span');
      var dot = el('span', 'dot');
      dot.style.background = 'var(' + s[1] + ')';
      item.appendChild(dot);
      item.appendChild(el('b', null, String(counts[s[0]])));
      item.appendChild(document.createTextNode(' ' + T('state.' + s[0]).toLowerCase()));
      legend.appendChild(item);
    });
    if (stale) {
      var it = el('span');
      var d = el('span', 'dot');
      d.style.background = 'var(--mr)';
      it.appendChild(d);
      it.appendChild(el('b', null, String(stale)));
      it.appendChild(document.createTextNode(' ' + T('panel.stale')));
      legend.appendChild(it);
    }
    box.appendChild(legend);

    var next = nextUp(opts.points, ms, 3);
    if (next.length) {
      var cl = currentLevel(opts.points, ms);
      box.appendChild(el('p', 'me-sub', cl ? T('panel.nextCurrent', { lv: cl }) : T('panel.next')));
      var ul = el('ul', 'me-next');
      next.forEach(function (p) {
        var li = el('li');
        var a = el('a', null, pointTitleOf(p.id, p.title));
        a.href = p.href;
        li.appendChild(el('b', null, p.lv + ' · '));
        li.appendChild(a);
        var m = ms[p.id];
        li.appendChild(el('span', 'why', ' — ' + (m ? stateLabel(m).toLowerCase() : T('panel.notStarted'))));
        ul.appendChild(li);
      });
      box.appendChild(ul);
    }

    var sub = el('p', 'me-sub');
    sub.appendChild(document.createTextNode(T('panel.calc')));
    if (signed) {
      sub.appendChild(document.createTextNode(opts.syncText || T('panel.syncing')));
    } else {
      sub.appendChild(document.createTextNode(T('panel.localPrefix')));
      var link = el('a', null, T('panel.connect'));
      link.href = 'progres.html#sync';
      sub.appendChild(link);
      sub.appendChild(document.createTextNode(T('panel.localSuffix')));
    }
    box.appendChild(sub);
  }

  // ---- Game layer (installed by init when SRS.mastery exists) ----------------

  function init() {
    var SRS = root.SRS;
    var dataEl = document.getElementById('gp-data');
    var box = document.getElementById('me');
    // a cached older srs.js (no mastery yet) → keep the static generic roadmap
    if (!SRS || typeof SRS.mastery !== 'function' || typeof SRS.hasProgress !== 'function' || !dataEl || !box) return;
    var data = JSON.parse(dataEl.textContent);
    var i18nEl = document.getElementById('gp-i18n');
    try { PAGE_I18N = i18nEl ? JSON.parse(i18nEl.textContent) : null; } catch (e) { PAGE_I18N = null; }
    var frExplHtml = {};
    Array.prototype.forEach.call(document.querySelectorAll('.gp'), function (a) {
      var id = a.getAttribute('data-gp');
      var det = a.querySelector('details.gp-more');
      if (id && det) frExplHtml[id] = det.outerHTML;
    });
    var pointById = {};
    data.points.forEach(function (p) { pointById[p.id] = p; });
    var langReady = false;

    function escHtml(str) {
      return String(str == null ? '' : str).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
    }
    function inlineFmt(text) {
      return escHtml(text).replace(/\*\*(.+?)\*\*/g, '<b>$1</b>').replace(/~~(.+?)~~/g, '<s>$1</s>');
    }
    function explanationHtml(e, lng) {
      if (!e) return '';
      var parts = ['<p class="ex-intro">' + inlineFmt(e.intro) + '</p>'];
      parts.push('<h5>' + escHtml(T('ex.rules')) + '</h5><ul>' + (e.regles || []).map(function (r) {
        return '<li>' + inlineFmt(r) + '</li>';
      }).join('') + '</ul>');
      if (e.forme && e.forme.length) {
        parts.push('<h5>' + escHtml(T('ex.form')) + '</h5><div class="ex-forme">' + e.forme.map(function (f) {
          return '<div>' + inlineFmt(f) + '</div>';
        }).join('') + '</div>');
      }
      parts.push('<h5>' + escHtml(T('ex.examples')) + '</h5><ul class="ex-ex">' + (e.exemples || []).map(function (x) {
        var tr = lng === 'zh' ? (x.zh || x.en || '') : (x.en || x.zh || '');
        return '<li><span class="fr">' + inlineFmt(x.fr) + '</span><span class="en">' + inlineFmt(tr) + '</span></li>';
      }).join('') + '</ul>');
      parts.push('<h5>' + escHtml(T('ex.pitfalls')) + '</h5><ul class="ex-pieges">' + (e.pieges || []).map(function (x) {
        return '<li>' + inlineFmt(x) + '</li>';
      }).join('') + '</ul>');
      if (e.astuce) parts.push('<p class="ex-astuce"><b>' + escHtml(T('ex.tip')) + '</b> ' + inlineFmt(e.astuce) + '</p>');
      return '<details class="gp-more"><summary>' + escHtml(T('ex.summary')) + '</summary><div class="ex">' + parts.join('') + '</div></details>';
    }
    function applyContentLang() {
      var lng = langCode();
      var cur = PAGE_I18N && PAGE_I18N.curriculum && PAGE_I18N.curriculum[lng];
      var expls = PAGE_I18N && PAGE_I18N.explanations && PAGE_I18N.explanations[lng];
      Array.prototype.forEach.call(document.querySelectorAll('.gp'), function (a) {
        var id = a.getAttribute('data-gp');
        var p = pointById[id];
        if (!p) return;
        var lp = lng !== 'fr' && cur && cur.points && cur.points[id];
        var h4 = a.querySelector('h4');
        if (h4) h4.textContent = (lp && lp.title) || p.title;
        var sum = a.querySelector('.sum');
        if (sum) sum.textContent = (lp && lp.summary) || p.summary;
        Array.prototype.forEach.call(a.querySelectorAll('.pre a[href^="#gp-"]'), function (link) {
          var qid = link.getAttribute('href').slice(4);
          var q = pointById[qid];
          if (q) link.textContent = pointTitleOf(qid, q.title);
        });
        var lbl = a.querySelector('.study .lbl');
        if (lbl) lbl.textContent = T('point.studyIn');
        var soon = a.querySelector('.study .soon');
        if (soon) soon.textContent = T('point.soon');
        Array.prototype.forEach.call(a.querySelectorAll('.study .where span[data-lv]'), function (sp) {
          sp.textContent = T('point.path', { lv: sp.getAttribute('data-lv').toUpperCase() });
        });
        var det = a.querySelector('details.gp-more');
        if (!det) return;
        var html = '';
        if (lng === 'fr') html = frExplHtml[id] || '';
        else {
          var ex = expls && expls[id];
          if (ex) html = explanationHtml(ex, lng);
          if (!html) html = frExplHtml[id] || '';
        }
        if (html) {
          var tmp = document.createElement('div');
          tmp.innerHTML = html;
          var nd = tmp.firstElementChild;
          if (nd && nd.parentNode === tmp) {
            if (det.open) nd.open = true;
            det.parentNode.replaceChild(nd, det);
          }
        }
      });
    }
    var syncText = '';
    var gameEl = document.getElementById('game');
    var toastEl = document.getElementById('gToast');
    var confettiEl = document.getElementById('gConfetti');
    var game = loadGame();
    var ctx = null;
    var toastTimer = null;
    var quizState = { qs: null, idx: 0, answered: null, score: 0, results: [] };
    function emptyBossState() {
      return { lv: null, qs: null, idx: 0, answered: null, score: 0, hearts: 3, results: [],
               maxHp: 0, hp: 0, result: null };
    }
    var bossState = emptyBossState();

    function setText(id, txt) {
      var e = document.getElementById(id);
      if (e) e.textContent = txt;
    }

    function levelMeta(lv) {
      var ls = data.levels || [];
      for (var i = 0; i < ls.length; i++) if (ls[i].id === lv) return ls[i];
      return { id: lv, name: lv, color: '#16357a', num: LEVELS.indexOf(lv) + 1 };
    }

    function showToast(msg) {
      if (!toastEl) return;
      toastEl.textContent = msg;
      toastEl.hidden = false;
      if (toastTimer) clearTimeout(toastTimer);
      toastTimer = setTimeout(function () { toastEl.hidden = true; }, 4800);
    }

    function hideToast() {
      if (toastTimer) { clearTimeout(toastTimer); toastTimer = null; }
      if (toastEl) toastEl.hidden = true;
    }

    function celebrate() {
      if (!confettiEl) return;
      if (root.matchMedia && root.matchMedia('(prefers-reduced-motion: reduce)').matches) return;
      confettiEl.textContent = '';
      for (var i = 0; i < 28; i++) {
        var s = el('i');
        s.style.left = (Math.random() * 100) + '%';
        s.style.background = CONFETTI_COLORS[i % CONFETTI_COLORS.length];
        s.style.animationDelay = (Math.random() * 0.25) + 's';
        s.style.transform = 'rotate(' + Math.floor(Math.random() * 180) + 'deg)';
        confettiEl.appendChild(s);
      }
      setTimeout(function () { if (confettiEl) confettiEl.textContent = ''; }, 2200);
    }

    function openPoint(id) {
      var a = document.getElementById('gp-' + id);
      if (!a) return;
      var det = a.querySelector('details.gp-more');
      if (det) det.open = true;
      a.classList.remove('gp-pulse');
      void a.offsetWidth;
      a.classList.add('gp-pulse');
      try { if (a.scrollIntoView) a.scrollIntoView({ behavior: 'smooth', block: 'start' }); } catch (e) {}
      setTimeout(function () { a.classList.remove('gp-pulse'); }, 1300);
    }

    function syncSeen(stats, badges) {
      var notes = [];
      var hadRank = typeof game.seenRank === 'number';
      if (hadRank && stats.rank.n > game.seenRank) {
        notes.push(T('toast.newRank', { n: stats.rank.n, name: rankNameOf(stats.rank) }));
      }
      game.seenRank = Math.max(hadRank ? game.seenRank : 0, stats.rank.n);
      var hadBadges = Array.isArray(game.seenBadges);
      var seen = hadBadges ? game.seenBadges.slice() : [];
      var unlocked = badges.list.filter(function (b) { return b.unlocked; });
      if (hadBadges) {
        var fresh = unlocked.filter(function (b) { return seen.indexOf(b.id) < 0; });
        if (fresh.length) {
          notes.push(fresh.length > 1
            ? T('toast.badges', { list: fresh.map(function (b) { return b.name; }).join(', ') })
            : T('toast.badge', { name: fresh[0].name }));
        }
      }
      unlocked.forEach(function (b) { if (seen.indexOf(b.id) < 0) seen.push(b.id); });
      game.seenBadges = seen;
      saveGame(game);
      return notes;
    }

    function renderHud(stats, badges) {
      var r = stats.rank;
      setText('gSealLv', String(r.n));
      setText('gRank', T('hud.rank', { n: r.n, name: rankNameOf(r) }));
      setText('gXp', T('hud.xp', { xp: stats.xp }));
      setText('gNextRank', r.next
        ? T('hud.nextRank', { name: rankNameOf(r.next), xp: r.next.xp, need: r.need })
        : T('hud.maxRank'));
      var bar = document.getElementById('gXpBar');
      if (bar) bar.style.width = r.pct + '%';
      var wrap = document.getElementById('gXpWrap');
      if (wrap) wrap.setAttribute('aria-valuenow', String(r.pct));
      setText('gPoints', stats.acquiredTaught + '/' + stats.taught);
      var ptsEl = document.getElementById('gPoints');
      if (ptsEl && ptsEl.parentNode) ptsEl.parentNode.title = T('hud.pointsTitle', { taught: stats.taught, total: data.points.length });
      setText('gMastered', String(stats.mastered));
      setText('gStreak', T('hud.streakVal', { n: stats.streak }));
      setText('gBadges', badges.unlocked + '/' + badges.total);
    }

    function renderWorlds(stats, ms) {
      var wrap = document.getElementById('gWorlds');
      if (!wrap) return;
      wrap.textContent = '';
      var cur = currentLevel(data.points, ms);
      (data.levels || []).forEach(function (meta) {
        var lv = meta.id;
        var b = stats.byLevel[lv] || { taught: 0, acquiredTaught: 0, started: 0 };
        var p = b.taught ? Math.round(100 * b.acquiredTaught / b.taught) : 0;
        var done = b.taught > 0 && b.acquiredTaught === b.taught;
        var status = !b.taught ? T('world.soon') : done ? T('world.done')
          : (cur === lv ? T('world.current') : (b.started > 0 ? T('world.current') : T('world.explore')));
        var a = el('a', 'world' + (done ? ' done' : '') + (cur === lv ? ' here' : ''));
        a.href = '#niveau-' + lv.toLowerCase();
        if (meta.color) a.style.setProperty('--lv', meta.color);
        a.appendChild(el('span', 'world-num', T('world.num', { n: meta.num })));
        a.appendChild(el('span', 'world-lv', lv));
        a.appendChild(el('span', 'world-name', levelNameOf(meta)));
        var bar = el('span', 'world-bar');
        var fill = el('i');
        fill.style.width = p + '%';
        bar.appendChild(fill);
        a.appendChild(bar);
        a.appendChild(el('span', 'world-meta', b.taught
          ? T('world.meta', { a: b.acquiredTaught, t: b.taught, status: status })
          : status));
        var ico = el('span', 'world-ico');
        ico.innerHTML = WORLD_ICONS[lv] || WORLD_ICONS.A1;
        a.appendChild(ico);
        wrap.appendChild(a);
      });
    }

    function renderMission(ms) {
      var wrap = document.getElementById('gMission');
      if (!wrap) return;
      wrap.textContent = '';
      var next = nextUp(data.points, ms, 3);
      var head = el('div', 'g-card-head');
      head.appendChild(el('h3', null, T('mission.title')));
      if (next.length) {
        var m0 = ms[next[0].id];
        head.appendChild(el('span', 'g-tag', m0 ? stateLabel(m0) : T('mission.tagNew')));
      }
      wrap.appendChild(head);
      if (!next.length) {
        wrap.appendChild(el('div', 'mission-title', T('mission.allDone')));
        wrap.appendChild(el('p', 'mission-desc', T('mission.allDoneDesc')));
        return;
      }
      var p = next[0];
      var m = ms[p.id];
      var chips = el('div', 'mission-chips');
      var chip = el('span', 'g-lvchip', p.lv);
      chip.style.setProperty('--lv', levelMeta(p.lv).color);
      chips.appendChild(chip);
      var why = m
        ? (m.stale ? T('mission.whyStale') : (m.state === 2 ? T('mission.whyDoing') : stateLabel(m)))
        : T('mission.whyNew');
      chips.appendChild(el('span', 'g-why', why));
      wrap.appendChild(chips);
      wrap.appendChild(el('div', 'mission-title', pointTitleOf(p.id, p.title)));
      wrap.appendChild(el('p', 'mission-desc', T('mission.desc')));
      var actions = el('div', 'g-actions');
      var open = el('a', 'g-btn', T('mission.open'));
      open.href = p.href;
      actions.appendChild(open);
      var rule = el('button', 'g-btn ghost', T('mission.rule'));
      rule.type = 'button';
      rule.setAttribute('data-open', p.id);
      actions.appendChild(rule);
      wrap.appendChild(actions);
      if (next.length > 1) {
        var also = el('p', 'g-also');
        also.appendChild(document.createTextNode(T('mission.then')));
        next.slice(1).forEach(function (q) {
          var b = el('button', 'g-link', q.lv + ' · ' + pointTitleOf(q.id, q.title));
          b.type = 'button';
          b.setAttribute('data-open', q.id);
          also.appendChild(b);
        });
        wrap.appendChild(also);
      }
    }

    function renderBadges(badges) {
      var wrap = document.getElementById('gBadgesList');
      if (!wrap) return;
      wrap.textContent = '';
      setText('gBadgeCount', T('badge.count', { u: badges.unlocked, t: badges.total }));
      badges.list.forEach(function (b) {
        var d = el('div', 'bdg' + (b.unlocked ? ' on' : ''));
        if (b.color) d.style.setProperty('--bdg', b.color);
        d.title = b.name + ' — ' + b.desc + ' (' + Math.min(b.value, b.goal) + '/' + b.goal + ')';
        var seal = el('span', 'bdg-seal');
        seal.innerHTML = STAR_SVG;
        var info = el('span', 'bdg-info');
        info.appendChild(el('b', null, b.name));
        info.appendChild(el('small', null, b.unlocked ? T('badge.earned') : Math.min(b.value, b.goal) + '/' + b.goal));
        d.appendChild(seal);
        d.appendChild(info);
        wrap.appendChild(d);
      });
    }

    function startQuiz(reseed) {
      if (!ctx) return;
      var seed = hashStr(todayKey() + (reseed ? ':' + Date.now() + ':' + Math.random() : ''));
      quizState = {
        qs: quizPool(ctx.data, ctx.ms, ctx.has, seed),
        idx: 0, answered: null, score: 0, results: []
      };
      renderQuiz();
      var first = document.querySelector('#gQuiz .g-quiz-opt');
      if (first) { try { first.focus(); } catch (e) {} }
    }

    function finishQuiz() {
      var total = quizState.qs ? quizState.qs.length : 0;
      var score = quizState.score;
      game = loadGame();
      game.quiz = { date: todayKey(), score: score, total: total };
      if (score === total && total > 0) game.quizAce = true;
      saveGame(game);
      quizState = { qs: null, idx: 0, answered: null, score: 0, results: [] };
      if (ctx) {
        drawGame(ctx.data, ctx.ms, ctx.doc, ctx.has,
          T(score === total && total > 0 ? 'quiz.finishPerfect' : 'quiz.finish', { score: score, total: total }));
      }
    }

    function renderQuiz() {
      var wrap = document.getElementById('gQuiz');
      if (!wrap) return;
      wrap.textContent = '';
      if (!ctx || !ctx.data.quiz || !ctx.data.quiz.length) { wrap.hidden = true; return; }
      wrap.hidden = false;
      var head = el('div', 'g-card-head');
      head.appendChild(el('h3', null, T('quiz.title')));
      var active = quizState.qs && quizState.idx < quizState.qs.length;
      head.appendChild(el('span', 'g-muted', active
        ? T('quiz.questionCount', { i: quizState.idx + 1, n: quizState.qs.length })
        : T('quiz.threeQuestions')));
      wrap.appendChild(head);

      if (!active) {
        var saved = game.quiz;
        if (saved && saved.date === todayKey() && typeof saved.score === 'number') {
          wrap.appendChild(el('p', 'g-quiz-intro', saved.score === saved.total
            ? T('quiz.donePerfect')
            : T('quiz.done')));
          wrap.appendChild(el('div', 'g-quiz-score', saved.score + ' / ' + saved.total));
        } else {
          wrap.appendChild(el('p', 'g-quiz-intro', T('quiz.intro')));
        }
        var again = el('button', 'g-btn ghost',
          saved && saved.date === todayKey() ? T('quiz.replay') : T('quiz.start'));
        again.type = 'button';
        again.addEventListener('click', function () { startQuiz(!!(saved && saved.date === todayKey())); });
        wrap.appendChild(again);
        return;
      }

      var q = quizState.qs[quizState.idx];
      var steps = el('div', 'g-steps');
      for (var i = 0; i < quizState.qs.length; i++) {
        var cls = 'g-step';
        if (i === quizState.idx) cls += ' on';
        else if (quizState.results[i]) cls += quizState.results[i].ok ? ' ok' : ' ko';
        steps.appendChild(el('span', cls));
      }
      wrap.appendChild(steps);
      wrap.appendChild(el('p', 'g-quiz-intro', T('quiz.ask')));
      wrap.appendChild(el('p', 'g-quiz-en', '« ' + q.q.en + ' »'));
      var opts = el('div', 'g-quiz-opts');
      q.options.forEach(function (opt, oi) {
        var b = el('button', 'g-quiz-opt', opt);
        b.type = 'button';
        b.setAttribute('data-letter', 'ABC'.charAt(oi) || '?');
        b.disabled = quizState.answered !== null;
        if (quizState.answered !== null) {
          if (oi === q.correct) b.classList.add('correct');
          else if (oi === quizState.answered) b.classList.add('wrong');
          else b.classList.add('dim');
        }
        b.addEventListener('click', function () {
          if (quizState.answered !== null) return;
          quizState.answered = oi;
          var ok = oi === q.correct;
          quizState.results[quizState.idx] = { ok: ok };
          if (ok) quizState.score++;
          renderQuiz();
          var nb = document.querySelector('#gQuiz .g-quiz-next');
          if (nb) { try { nb.focus(); } catch (e) {} }
        });
        opts.appendChild(b);
      });
      wrap.appendChild(opts);

      if (quizState.answered !== null) {
        var good = quizState.answered === q.correct;
        var fb = el('p', 'g-quiz-fb ' + (good ? 'ok' : 'ko'));
        fb.appendChild(document.createTextNode(good ? T('quiz.correct') : T('quiz.wrong', { answer: q.options[q.correct] })));
        var topic = el('button', 'g-link g-quiz-topic', T('quiz.rule', { title: pointTitleOf(q.q.p, q.q.t) }));
        topic.type = 'button';
        topic.setAttribute('data-open', q.q.p);
        fb.appendChild(topic);
        wrap.appendChild(fb);
        var next = el('button', 'g-btn g-quiz-next',
          quizState.idx === quizState.qs.length - 1 ? T('quiz.seeScore') : T('quiz.next'));
        next.type = 'button';
        next.addEventListener('click', function () {
          if (quizState.idx < quizState.qs.length - 1) {
            quizState.idx++;
            quizState.answered = null;
            renderQuiz();
            var first = document.querySelector('#gQuiz .g-quiz-opt');
            if (first) { try { first.focus(); } catch (e) {} }
          } else {
            finishQuiz();
          }
        });
        wrap.appendChild(next);
      }
    }

    function bossTile(meta, stats, recs) {
      var boss = meta.boss || {};
      var bname = bossNameOf(meta), bdesc = bossDescOf(meta);
      var bp = bossProgress(stats, meta);
      var rec = recs[meta.id] || {};
      var done = (rec.wins || 0) > 0;
      var soon = bp.soon;
      var unlocked = bp.ready;
      var cls = 'boss' + (done ? ' done' : '') + (soon ? ' upcoming locked' : (unlocked ? ' ready' : ' locked'));
      var btn = el('button', cls);
      btn.type = 'button';
      btn.setAttribute('data-boss', meta.id);
      if (meta.color) btn.style.setProperty('--lv', meta.color);
      btn.disabled = soon || !unlocked;
      var top = el('span', 'boss-top');
      var chip = el('span', 'g-lvchip', meta.id);
      if (meta.color) chip.style.setProperty('--lv', meta.color);
      top.appendChild(chip);
      top.appendChild(el('span', 'boss-avatar', boss.emoji || '👾'));
      btn.appendChild(top);
      btn.appendChild(el('span', 'boss-name', bname));
      btn.appendChild(el('span', 'boss-desc', bdesc));
      var bar = el('span', 'boss-bar');
      var fill = el('i');
      var pct = done ? 100 : (bp.need > 0 ? Math.round(100 * Math.min(bp.acquired, bp.need) / bp.need) : 0);
      fill.style.width = pct + '%';
      bar.appendChild(fill);
      btn.appendChild(bar);
      var stateTxt;
      if (soon) stateTxt = T('boss.soon');
      else if (done) stateTxt = T('boss.done', { best: rec.best || boss.questions, q: boss.questions });
      else if (unlocked) stateTxt = rec.attempts
        ? T('boss.retry', { best: rec.best || 0, q: boss.questions })
        : T('boss.ready');
      else stateTxt = T('boss.locked', { a: bp.acquired, need: bp.need });
      btn.appendChild(el('span', 'boss-state', stateTxt));
      btn.title = bname + ' — ' + stateTxt;
      btn.addEventListener('click', function () {
        if (soon || !unlocked) return;
        startBoss(meta.id);
      });
      return btn;
    }

    function startBoss(lv) {
      if (!ctx) return;
      var meta = levelMeta(lv);
      if (!meta.boss || meta.boss.soon) return;
      var stats = ctx.stats || gameStats(ctx.data.points, ctx.ms, ctx.doc);
      if (!bossProgress(stats, meta).ready) return;
      var seed = hashStr(lv + ':' + Date.now() + ':' + Math.random());
      var qs = bossPool(ctx.data, lv, seed);
      if (!qs.length) return;
      bossState = emptyBossState();
      bossState.lv = lv;
      bossState.qs = qs;
      bossState.maxHp = qs.length * 20;
      bossState.hp = bossState.maxHp;
      renderBosses(stats, ctx.ms);
      var first = document.querySelector('#gBosses .g-quiz-opt');
      if (first) { try { first.focus(); } catch (e) {} }
    }

    function bossAnswer(oi) {
      if (!ctx || !bossState.qs || bossState.answered !== null) return;
      var q = bossState.qs[bossState.idx];
      bossState.answered = oi;
      var good = oi === q.correct;
      bossState.results[bossState.idx] = good;
      if (good) {
        bossState.score++;
        bossState.hp = Math.max(0, bossState.hp - 20);
      } else {
        bossState.hearts = Math.max(0, bossState.hearts - 1);
      }
      bossState.justHit = good;
      renderBosses(ctx.stats, ctx.ms);
      bossState.justHit = false;
      var nb = document.querySelector('#gBosses .g-boss-next');
      if (nb) { try { nb.focus(); } catch (e) {} }
    }

    function finishBoss() {
      if (!ctx || !bossState.qs) return;
      var lv = bossState.lv;
      var score = bossState.score;
      var total = bossState.qs.length;
      var hearts = bossState.hearts;
      var win = score === total && hearts > 0;
      var meta = levelMeta(lv);
      var boss = meta.boss || {};
      var bname = bossNameOf(meta);
      game = loadGame();
      if (!game.bosses || typeof game.bosses !== 'object') game.bosses = {};
      var rec = game.bosses[lv] && typeof game.bosses[lv] === 'object'
        ? game.bosses[lv] : { wins: 0, attempts: 0, best: 0, last: 0 };
      rec.attempts = (rec.attempts || 0) + 1;
      rec.best = Math.max(rec.best || 0, score);
      rec.last = Date.now();
      if (win) rec.wins = (rec.wins || 0) + 1;
      game.bosses[lv] = rec;
      saveGame(game);
      bossState = emptyBossState();
      bossState.lv = lv;
      bossState.result = {
        lv: lv, win: win, score: score, total: total, hearts: hearts,
        emoji: boss.emoji || '👾', best: rec.best, wins: rec.wins || 0, attempts: rec.attempts || 1
      };
      var note = win ? T('boss.toastWin', { name: bname }) : '';
      drawGame(ctx.data, ctx.ms, ctx.doc, ctx.has, note);
      if (!win) {
        showToast(hearts <= 0
          ? T('boss.toastLoseHearts')
          : T('boss.toastLose', { score: score, total: total }));
      }
    }

    function renderBossResult() {
      var r = bossState.result;
      var meta = levelMeta(r.lv);
      var bname = bossNameOf(meta);
      var box = el('div', 'boss-result ' + (r.win ? 'win' : 'lose'));
      if (meta.color) box.style.setProperty('--lv', meta.color);
      box.appendChild(el('span', 'boss-avatar', r.emoji));
      box.appendChild(el('div', 'boss-result-title', r.win ? T('boss.winTitle') : T('boss.loseTitle')));
      var msg;
      if (r.win) msg = T('boss.winMsg', { name: bname, score: r.score, total: r.total });
      else if (r.hearts <= 0) msg = T('boss.loseHearts', { score: r.score, total: r.total });
      else msg = T('boss.loseMsg', { name: bname, score: r.score, total: r.total });
      box.appendChild(el('p', null, msg));
      box.appendChild(el('p', 'boss-result-sub', T('boss.best', {
        best: r.best, total: r.total, wins: r.wins, attempts: r.attempts,
        ws: r.wins > 1 ? 's' : '', ts: r.attempts > 1 ? 's' : ''
      })));
      var actions = el('div', 'g-actions');
      var replay = el('button', 'g-btn', T('boss.replay'));
      replay.type = 'button';
      replay.addEventListener('click', function () { startBoss(r.lv); });
      actions.appendChild(replay);
      var back = el('button', 'g-btn ghost', T('boss.back'));
      back.type = 'button';
      back.addEventListener('click', function () {
        if (!ctx) return;
        bossState = emptyBossState();
        renderBosses(ctx.stats, ctx.ms);
      });
      actions.appendChild(back);
      box.appendChild(actions);
      return box;
    }

    function renderBossBattle(wrap, stats) {
      var bs = bossState;
      var meta = levelMeta(bs.lv);
      var boss = meta.boss || {};
      var bname = bossNameOf(meta);
      var q = bs.qs[bs.idx];
      var arena = el('div', 'boss-battle' + (bs.justHit ? ' hit' : ''));
      if (meta.color) arena.style.setProperty('--lv', meta.color);
      var top = el('div', 'boss-topline');
      var chip = el('span', 'g-lvchip', bs.lv);
      if (meta.color) chip.style.setProperty('--lv', meta.color);
      top.appendChild(chip);
      top.appendChild(el('span', 'boss-avatar', boss.emoji || '👾'));
      var id = el('div', 'boss-id');
      id.appendChild(el('div', 'boss-title', bname));
      var hpPct = Math.round(100 * bs.hp / Math.max(1, bs.maxHp));
      id.appendChild(el('div', 'boss-sub', T('boss.question', { i: bs.idx + 1, n: bs.qs.length, pct: hpPct })));
      top.appendChild(id);
      var hearts = el('span', 'boss-hearts', '❤️'.repeat(bs.hearts) + '🤍'.repeat(3 - bs.hearts));
      hearts.setAttribute('aria-label', T('boss.heartsAria', { n: bs.hearts }));
      hearts.title = T('boss.heartsTitle', { n: bs.hearts });
      top.appendChild(hearts);
      arena.appendChild(top);
      var hp = el('div', 'boss-hp');
      hp.setAttribute('role', 'progressbar');
      hp.setAttribute('aria-label', T('boss.hpAria'));
      hp.setAttribute('aria-valuemin', '0');
      hp.setAttribute('aria-valuemax', String(bs.maxHp));
      hp.setAttribute('aria-valuenow', String(bs.hp));
      var hpi = el('i');
      hpi.style.width = hpPct + '%';
      hp.appendChild(hpi);
      hp.appendChild(el('span', null, T('boss.hp', { hp: bs.hp, max: bs.maxHp })));
      arena.appendChild(hp);
      arena.appendChild(el('p', 'g-quiz-intro', T('boss.ask')));
      arena.appendChild(el('p', 'g-quiz-en', '« ' + q.q.en + ' »'));
      var opts = el('div', 'g-quiz-opts');
      q.options.forEach(function (opt, oi) {
        var b = el('button', 'g-quiz-opt', opt);
        b.type = 'button';
        b.setAttribute('data-letter', 'ABC'.charAt(oi) || '?');
        b.disabled = bs.answered !== null;
        if (bs.answered !== null) {
          if (oi === q.correct) b.classList.add('correct');
          else if (oi === bs.answered) b.classList.add('wrong');
          else b.classList.add('dim');
        }
        b.addEventListener('click', function () { bossAnswer(oi); });
        opts.appendChild(b);
      });
      arena.appendChild(opts);
      if (bs.answered !== null) {
        var good = bs.answered === q.correct;
        var fb = el('p', 'g-quiz-fb ' + (good ? 'ok' : 'ko'));
        fb.appendChild(document.createTextNode(good
          ? T('boss.hit')
          : T('boss.miss', { noHearts: bs.hearts <= 0 ? T('boss.noHearts') : '', answer: q.options[q.correct] })));
        var topic = el('button', 'g-link g-quiz-topic', T('boss.rule', { title: pointTitleOf(q.q.p, q.q.t) }));
        topic.type = 'button';
        topic.setAttribute('data-open', q.q.p);
        fb.appendChild(topic);
        arena.appendChild(fb);
        var last = bs.hearts <= 0 || bs.idx >= bs.qs.length - 1;
        var next = el('button', 'g-btn g-boss-next', last ? T('boss.seeResult') : T('boss.next'));
        next.type = 'button';
        next.addEventListener('click', function () {
          if (!ctx || !bossState.qs) return;
          if (bossState.hearts <= 0 || bossState.idx >= bossState.qs.length - 1) {
            finishBoss();
            return;
          }
          bossState.idx++;
          bossState.answered = null;
          renderBosses(ctx.stats, ctx.ms);
          var first = document.querySelector('#gBosses .g-quiz-opt');
          if (first) { try { first.focus(); } catch (e) {} }
        });
        arena.appendChild(next);
      }
      var flee = el('button', 'g-link g-boss-flee', T('boss.flee'));
      flee.type = 'button';
      flee.addEventListener('click', function () {
        if (!ctx) return;
        bossState = emptyBossState();
        renderBosses(ctx.stats, ctx.ms);
      });
      arena.appendChild(flee);
      wrap.appendChild(arena);
    }

    function renderBosses(stats, ms) {
      var wrap = document.getElementById('gBosses');
      if (!wrap) return;
      wrap.textContent = '';
      var bosses = (data.levels || []).filter(function (m) { return m.boss; });
      if (!bosses.length) { wrap.hidden = true; return; }
      wrap.hidden = false;
      var total = bosses.filter(function (m) { return !bossProgress(stats, m).soon; }).length;
      var recs = (game && game.bosses) || {};
      var won = bosses.filter(function (m) { return recs[m.id] && recs[m.id].wins > 0; }).length;
      var head = el('div', 'g-card-head');
      head.appendChild(el('h3', null, T('boss.title')));
      var count = el('span', 'g-muted', T('boss.count', { won: won, total: total }));
      count.id = 'gBossCount';
      head.appendChild(count);
      wrap.appendChild(head);
      if (bossState.result) { wrap.appendChild(renderBossResult()); return; }
      if (bossState.qs) { renderBossBattle(wrap, stats); return; }
      var grid = el('div', 'g-bosses');
      bosses.forEach(function (meta) { grid.appendChild(bossTile(meta, stats, recs)); });
      wrap.appendChild(grid);
    }

    function renderQuests(doc) {
      var wrap = document.getElementById('gQuests');
      if (!wrap) return null;
      if (!SRS || typeof SRS.dailyQuests !== 'function') {
        var card = wrap.parentNode;
        if (card) card.hidden = true;
        return null;
      }
      var q = SRS.dailyQuests(doc, game);
      var note = null;
      if (q.allDone && SRS.markQuestComplete(game, true)) {
        saveGame(game);
        note = T('quest.justDone', { s: game.questStreak });
      }
      wrap.textContent = '';
      q.items.forEach(function (it) {
        var d = el('div', 'quest' + (it.done ? ' done' : ''));
        var c = el('span', 'q-check', it.done ? '✓' : '');
        var b = el('div', 'q-body');
        var ql = TOr('quest.' + it.id, it.label);
        b.appendChild(el('div', 'q-label', ql));
        b.appendChild(el('div', 'q-meta', it.done ? T('quest.done') : it.value + '/' + it.goal));
        if (!it.done && it.goal > 0) {
          var bar = el('div', 'q-bar');
          var fill = el('i');
          fill.style.width = Math.round(100 * it.value / it.goal) + '%';
          bar.appendChild(fill);
          b.appendChild(bar);
        }
        d.appendChild(c); d.appendChild(b); wrap.appendChild(d);
      });
      var week = el('p', 'g-week');
      week.appendChild(document.createTextNode(T('quest.weekPrefix')));
      week.appendChild(el('b', null, T('quest.activeDays', { n: q.weekDays, goal: q.weekGoal })));
      var wb = el('span', 'g-week-bar');
      var wf = el('i');
      wf.style.width = Math.round(100 * Math.min(q.weekDays, q.weekGoal) / q.weekGoal) + '%';
      wb.appendChild(wf);
      week.appendChild(wb);
      wrap.appendChild(week);
      setText('gQuestStreak', q.allDone ? T('quest.allDone') :
        (T('quest.today', { done: q.doneCount }) + (q.streak ? T('quest.streakSuffix', { s: q.streak }) : '')));
      return note;
    }

    function drawGame(d, ms, doc, has, extraNote) {
      ctx = { data: d, ms: ms, doc: doc, has: has };
      var stats = gameStats(d.points, ms, doc);
      ctx.stats = stats;
      var badges = badgesOf(stats, game, d.levels || []);
      var notes = syncSeen(stats, badges);
      var qnote = renderQuests(doc);
      if (qnote) notes.push(qnote);
      if (extraNote) notes.push(extraNote);
      renderHud(stats, badges);
      renderWorlds(stats, ms);
      renderBosses(stats, ms);
      renderMission(ms);
      renderBadges(badges);
      renderQuiz();
      if (notes.length) {
        showToast(notes.join(' · '));
        if (extraNote || qnote) celebrate();
      }
    }

    if (gameEl) {
      gameEl.addEventListener('click', function (e) {
        var t = e.target && e.target.closest ? e.target.closest('[data-open]') : null;
        if (!t || !gameEl.contains(t)) return;
        openPoint(t.getAttribute('data-open'));
      });
    }

    function render(doc) {
      var now = Date.now();
      var signed = !!SRS.auth();
      var has = SRS.hasProgress(doc);
      var hide = hidden();
      var ms = has ? SRS.mastery(doc, data.map, now) : {};
      game = loadGame();
      clearOverlay();
      renderPanel(box, {
        has: has, hide: hide, signed: signed, ms: ms, points: data.points, syncText: syncText,
        onToggle: function () { setHidden(!hidden()); render(SRS.load()); }
      });
      if (has && !hide) paint(data.points, ms, now);
      if (gameEl) {
        if (hide) {
          gameEl.hidden = true;
          hideToast();
          if (confettiEl) confettiEl.textContent = '';
        } else {
          gameEl.hidden = false;
          drawGame(data, ms, doc, has);
        }
      }
    }

    function sync() {
      if (!SRS.auth()) return;
      SRS.syncNow(function (doc, err, changed) {
        syncText = err ? T('sync.err') : T('sync.ok');
        render(changed ? doc : SRS.load());
      });
    }

    if (root.I18N) {
      root.I18N.init((PAGE_I18N && PAGE_I18N.ui) || {}, function () {
        applyContentLang();
        if (langReady) render(SRS.load());
      }, (PAGE_I18N && PAGE_I18N.vars) || {});
    } else {
      applyContentLang();
    }
    langReady = true;
    render(SRS.load());
    sync();
    root.addEventListener('focus', function () { render(SRS.load()); sync(); });
    root.addEventListener('storage', function (e) {
      if (e.key === SRS.KEY || e.key === HIDE_KEY || e.key === GAME_KEY) render(SRS.load());
    });
  }

  root.Parcours = {
    nextUp: nextUp, currentLevel: currentLevel, evidence: evidence,
    LEVEL_MIN_POINTS: LEVEL_MIN_POINTS,
    rankOf: rankOf, gameStats: gameStats, badgesOf: badgesOf, RANKS: RANKS, XP_BY_STATE: XP_BY_STATE,
    bossProgress: bossProgress, bossPool: bossPool
  };
  if (typeof document !== 'undefined') {
    if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init);
    else init();
  }
}(typeof window !== 'undefined' ? window : this));
