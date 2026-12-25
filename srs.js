(function (root, factory) {
  if (typeof module !== 'undefined' && module.exports) module.exports = factory();
  else root.SRS = factory();
}(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  var KEY = 'fr-lessons-progress-v1';
  var SESSION_KEY = 'fr-lessons-session';
  var LAST_KEY = 'fr-lessons-sync-last';
  var VISIT_KEY = 'fr-last-visit';
  var DAY = 86400000;
  var MIN = 60000;
  var MAX_ACTIVITY = 800;
  var MAX_EXO = 10;

  function now() { return Date.now(); }

  function emptyDoc() {
    return { v: 1, created: now(), lastOpen: now(), items: {}, removed: {}, activity: [], priv: {}, exo: {} };
  }

  function load() {
    try {
      var raw = (typeof localStorage !== 'undefined') && localStorage.getItem(KEY);
      var d = raw ? JSON.parse(raw) : emptyDoc();
      if (!d.items) d.items = {};
      if (!d.removed) d.removed = {};
      if (!d.activity) d.activity = [];
      if (!d.priv) d.priv = {};
      var clean = dedupeActivity(d.activity);
      if (clean.length !== d.activity.length) d.activity = clean;
      backfillExo(d);
      d.v = 1;
      return d;
    } catch (e) {
      return emptyDoc();
    }
  }

  function persist(doc) {
    doc.lastOpen = now();
    try { localStorage.setItem(KEY, JSON.stringify(doc)); } catch (e) {}
    return doc;
  }

  function save(doc) {
    persist(doc);
    scheduleSync(doc);
    return doc;
  }

  function reset() {
    var doc = emptyDoc();
    doc.wipedAt = now();
    persist(doc);
    scheduleSync(doc);
    return doc;
  }

  function newItem(meta) {
    return { st: 0, due: 0, ivl: 0, ease: 2.5, reps: 0, lapses: 0, last: 0, meta: meta || null };
  }

  function grade(item, g, t) {
    if (t == null) t = now();
    if (item.st === 0 || item.st === 1) {
      if (g === 0) { item.st = 1; item.due = t + 10 * MIN; }
      else if (g === 1) { item.st = 1; item.due = t + 15 * MIN; }
      else if (g === 2) { item.st = 2; item.ivl = 1; item.reps++; item.due = t + DAY; }
      else { item.st = 2; item.ivl = 4; item.reps++; item.due = t + 4 * DAY; }
    } else {
      if (g === 0) {
        item.lapses++;
        item.st = 1;
        item.ease = Math.max(1.3, item.ease - 0.2);
        item.ivl = Math.max(1, Math.round(item.ivl * 0.5));
        item.due = t + 10 * MIN;
      } else if (g === 1) {
        item.ease = Math.max(1.3, item.ease - 0.15);
        item.ivl = Math.max(1, Math.round(item.ivl * 1.2));
        item.reps++;
        item.due = t + item.ivl * DAY;
      } else if (g === 2) {
        item.ivl = Math.max(1, Math.round(item.ivl * item.ease));
        item.reps++;
        item.due = t + item.ivl * DAY;
      } else {
        item.ease = Math.min(2.8, item.ease + 0.15);
        item.ivl = Math.max(2, Math.round(item.ivl * item.ease * 1.3));
        item.reps++;
        item.due = t + item.ivl * DAY;
      }
      if (item.ivl > 365) item.ivl = 365;
    }
    item.last = t;
    return item;
  }

  function itemKey(lesson, key) { return lesson + '|' + key; }

  function removeItem(doc, key) {
    if (!doc.items[key]) return false;
    delete doc.items[key];
    if (!doc.removed) doc.removed = {};
    doc.removed[key] = now();
    return true;
  }

  function registerItems(doc, lesson, list) {
    var added = 0;
    list.forEach(function (it) {
      var k = itemKey(lesson, it.key);
      if (doc.removed && doc.removed[k]) delete doc.removed[k];
      if (!doc.items[k]) {
        doc.items[k] = newItem({
          lesson: lesson, key: it.key, type: it.type, term: it.term,
          gloss: it.gloss, example: it.example, audio: it.audio, level: it.level
        });
        doc.items[k].last = now();
        added++;
      } else {
        var m = doc.items[k].meta || {};
        m.lesson = lesson; m.key = it.key; m.type = it.type; m.term = it.term;
        m.gloss = it.gloss; m.example = it.example; m.audio = it.audio; m.level = it.level;
        doc.items[k].meta = m;
      }
    });
    return added;
  }

  // ---- Leçons privées (cours particuliers) -------------------------------
  // doc.priv[id] = { id, name, url, date, notes, created, updated, deleted? }
  // Leurs cartes vivent dans doc.items sous la leçon « prive:<id> ».
  // Fusion : la version la plus récente (updated) gagne ; une suppression est
  // un tombstone (deleted) qui se propage entre appareils.
  var PRIV_PREFIX = 'prive:';

  function privLessonId(id) { return PRIV_PREFIX + id; }

  function isPrivLesson(lesson) { return String(lesson || '').indexOf(PRIV_PREFIX) === 0; }

  function safeUrl(u) {
    u = String(u || '').trim();
    if (!u) return '';
    if (!/^[a-z][a-z0-9+.-]*:/i.test(u)) u = 'https://' + u.replace(/^\/+/, '');
    return /^https?:\/\/[^\s]+$/i.test(u) ? u : '';
  }

  function newPrivId() {
    return now().toString(36) + Math.random().toString(36).slice(2, 7);
  }

  function privateLessons(doc) {
    var p = (doc && doc.priv) || {};
    return Object.keys(p).map(function (k) { return p[k]; })
      .filter(function (L) { return L && !L.deleted; })
      .sort(function (a, b) {
        return String(b.date || '').localeCompare(String(a.date || '')) || (b.created || 0) - (a.created || 0);
      });
  }

  function savePrivateLesson(doc, data) {
    if (!doc.priv) doc.priv = {};
    var name = String((data && data.name) || '').trim();
    if (!name) return null;
    var id = data.id && doc.priv[data.id] && !doc.priv[data.id].deleted ? data.id : newPrivId();
    var t = now();
    var prev = doc.priv[id] || { id: id, created: t };
    var L = {
      id: id, name: name.slice(0, 120), url: safeUrl(data.url),
      date: /^\d{4}-\d{2}-\d{2}$/.test(data.date || '') ? data.date : '',
      notes: String(data.notes || '').trim().slice(0, 2000),
      created: prev.created || t, updated: t
    };
    doc.priv[id] = L;
    return L;
  }

  function privateCards(doc, id) {
    var lesson = privLessonId(id);
    return Object.keys(doc.items).filter(function (k) {
      var m = doc.items[k].meta;
      return m && m.lesson === lesson;
    });
  }

  function deletePrivateLesson(doc, id) {
    if (!doc.priv || !doc.priv[id]) return false;
    var t = now();
    privateCards(doc, id).forEach(function (k) { removeItem(doc, k); });
    doc.priv[id] = { id: id, deleted: t, updated: t };
    return true;
  }

  // Une carte par ligne : « français = traduction » (option : « = exemple »).
  // Séparateurs acceptés : =, tabulation, « ; », « — » / « - » entourés d'espaces.
  function parseCardLines(text) {
    var out = [];
    String(text || '').split(/\r?\n/).forEach(function (line) {
      line = line.trim();
      if (!line) return;
      var parts = line.split(/\s*(?:=|\t|;|\s[\u2014\u2013-]\s)\s*/).map(function (x) { return x.trim(); });
      var term = parts[0];
      if (!term) return;
      out.push({
        key: term, term: term,
        type: term.split(/\s+/).length > 2 ? 'expression' : 'mot',
        gloss: parts[1] || '', example: parts.slice(2).join(' — '), audio: '', level: null
      });
    });
    return out;
  }

  function addPrivateCards(doc, id, list) {
    var L = doc.priv && doc.priv[id];
    if (!L || L.deleted) return 0;
    return registerItems(doc, privLessonId(id), list);
  }

  function activityKey(e) {
    return [e.t, e.k || '', e.lesson || '', e.term || '', e.g == null ? '' : e.g,
      e.id || '', e.score == null ? '' : e.score, e.total == null ? '' : e.total].join('|');
  }

  function dedupeActivity(list) {
    var seen = {};
    return (list || []).filter(function (e) {
      var k = activityKey(e);
      if (seen[k]) return false;
      seen[k] = 1;
      return true;
    });
  }

  // Game answers feed the same scheduler as flashcard reviews.
  // Recognition in a mini-game is weaker evidence than unaided recall:
  //  - a mistake always reschedules soon (gameReview quality 0 = Encore);
  //  - new / learning cards move forward on a first-try success (quality 2);
  //  - a review card that is due only gets a gentle « Difficile » step (quality 1);
  //  - a correct answer on a review card that is not due yet changes nothing
  //    (early recognition must not push the next review further away).
  // A played card missing from the deck joins it (unless the learner removed it).
  function gameReview(doc, lesson, meta, ok, t) {
    if (!doc || !lesson || !meta) return null;
    t = t == null ? now() : t;
    if (!doc.items) doc.items = {};
    var rawKey = meta.key || meta.term || '';
    if (!rawKey) return null;
    var key = itemKey(lesson, rawKey);
    var card = doc.items[key];
    var added = false;
    if (!card && meta.docKey && doc.items[meta.docKey]) {
      key = meta.docKey;
      card = doc.items[key];
    }
    if (!card) {
      if (!meta.term || !meta.gloss) return null;
      if (doc.removed && doc.removed[key]) return null;
      registerItems(doc, lesson, [{
        key: rawKey, type: meta.type || 'mot', term: meta.term, gloss: meta.gloss,
        example: meta.example || '', audio: meta.audio || '', level: meta.level || ''
      }]);
      card = doc.items[key];
      if (!card) return null;
      added = true;
    }
    var st = card.st || 0;
    var due = (card.due || 0) <= t;
    var q = null;
    if (!ok) q = 0;
    else if (st < 2) q = 2;
    else if (due) q = 1;
    if (q != null) grade(card, q, t);
    return { key: key, added: added, graded: q != null, grade: q, card: card };
  }

  function recordActivity(doc, entry) {
    if (entry.t == null) entry.t = now();
    doc.activity.push(entry);
    if (doc.activity.length > MAX_ACTIVITY) doc.activity = doc.activity.slice(-MAX_ACTIVITY);
    return doc;
  }

  // Exercise attempts, kept per exercise (last MAX_EXO) outside the capped
  // activity log so mastery survives long review histories.
  // doc.exo = { "<lessonFile>|<exoId>": [attempt, …] } where one attempt = one
  // sitting: {t (first event), last (latest event folded in), round?, score,
  // total, almost, partial?: 1, retries?: n}.
  // Sitting = an exos.js "round" (page load or « Recommencer » → next reset),
  // extended by any further event on that exercise less than EXO_SESSION after
  // the sitting's latest event. Score = items right on the FIRST try of the
  // sitting's first round (exos.js `first`: an item's verdict is fixed when its
  // answer is first revealed), so peeking — then completing, or resetting and
  // redoing — never raises it; those count as `retries`. `partial` until every
  // item's answer has been revealed (fill/match: first check; choice: each pick).
  // Events without a round (older pages) use the window alone, and the first
  // complete answer freezes the score.
  var EXO_SESSION = 15 * MIN;

  function exoKey(lesson, id) { return lesson + '|' + id; }

  function mergeAttempts(a, b, wiped) {
    var byT = {};
    (a || []).concat(b || []).forEach(function (r) {
      if (!r || r.t == null || (wiped && r.t <= wiped)) return;
      var cur = byT[r.t];
      if (!cur || (r.last || r.t) > (cur.last || cur.t) ||
          ((r.last || r.t) === (cur.last || cur.t) && cur.partial && !r.partial)) byT[r.t] = r;
    });
    var out = Object.keys(byT).map(function (k) { return byT[k]; });
    out.sort(function (x, y) { return x.t - y.t; });
    return out.slice(-MAX_EXO);
  }

  function foldExo(list, rec) {
    var t = rec.t == null ? now() : rec.t;
    var total = rec.total || 0;
    var hasFirst = rec.first != null;
    var score = hasFirst ? rec.first : (rec.score || 0);
    var almost = hasFirst ? (rec.firstAlmost || 0) : (rec.almost || 0);
    var legacy = rec.answered == null && rec.revealed == null;
    var done = rec.revealed != null ? rec.revealed : rec.answered;
    var complete = legacy || done >= total;
    var last = list.length ? list[list.length - 1] : null;
    var lastT = last ? (last.last || last.t) : 0;
    var sameRound = !!(rec.round && last && last.round === rec.round);
    var inWindow = !!(last && t >= last.t && t - lastT < EXO_SESSION);
    if (sameRound || inWindow) {
      last.last = Math.max(lastT, t);
      var wasComplete = !last.partial;
      // A new round right after the previous one (reset and redo with the
      // corrections fresh in mind) is a retry: it never replaces the score.
      var update = sameRound || (!rec.round && !last.round && (last.partial || legacy));
      if (update) {
        last.score = score; last.total = total; last.almost = almost;
        if (complete) delete last.partial;
        if (wasComplete && !legacy) last.retries = (last.retries || 0) + 1;
      } else {
        last.retries = (last.retries || 0) + 1;
      }
      return list;
    }
    var a = { t: t, last: t, score: score, total: total, almost: almost };
    if (rec.round) a.round = rec.round;
    if (!complete) a.partial = 1;
    list.push(a);
    return list;
  }

  function recordExo(doc, lesson, id, rec) {
    if (!id) return doc;
    if (!doc.exo) doc.exo = {};
    var k = exoKey(lesson, id);
    doc.exo[k] = foldExo((doc.exo[k] || []).slice(), rec).slice(-MAX_EXO);
    return doc;
  }

  function backfillExo(doc) {
    if (!doc.exo) doc.exo = {};
    var wiped = doc.wipedAt || 0;
    (doc.activity || []).slice().sort(function (x, y) { return x.t - y.t; }).forEach(function (e) {
      if (e.k !== 'exo' || !e.id || !e.lesson || (wiped && e.t <= wiped)) return;
      var k = exoKey(e.lesson, e.id);
      var list = doc.exo[k] || [];
      var covered = list.some(function (a) { return a.t <= e.t && e.t <= (a.last || a.t); });
      if (covered) return;
      if (list.length && e.t < list[list.length - 1].t) return; // older than what we keep
      doc.exo[k] = foldExo(list.slice(), { t: e.t, score: e.score, total: e.total, almost: e.almost,
        answered: e.answered, first: e.first, firstAlmost: e.firstAlmost, revealed: e.revealed, round: e.round })
        .slice(-MAX_EXO);
    });
    return doc;
  }

  // ---- Mastery of curriculum concepts (parcours.html) ----------------------
  // map = { exo: {"<lesson>|<exoId>": [conceptId…]}, cards: {"<lesson>|gram:<lv>:<G#>": [conceptId…]} }
  // Evidence per concept: complete exercise attempts (first-try score of each
  // sitting) and grammar review cards. States:
  //   0 Non commencé · 1 Découvert · 2 En cours · 3 Acquis · 4 Maîtrisé
  var MASTERY_LABELS = ['Non commencé', 'Découvert', 'En cours', 'Acquis', 'Maîtrisé'];
  var ACC_WEIGHTS = [1, 0.8, 0.6, 0.4, 0.2];
  var STALE_DAYS = 90;

  function masteryOf(ev, t) {
    var att = ev.attempts.slice().sort(function (x, y) { return y.t - x.t; });
    var done = att.filter(function (a) { return !a.partial && a.total > 0; });
    var recent = done.slice(0, ACC_WEIGHTS.length);
    var wsum = 0, acc = null;
    if (recent.length) {
      acc = 0;
      recent.forEach(function (a, i) {
        acc += ACC_WEIGHTS[i] * Math.min(1, (a.score + 0.5 * (a.almost || 0)) / a.total);
        wsum += ACC_WEIGHTS[i];
      });
      acc = acc / wsum;
    }
    var n = done.length;
    var span = recent.length > 1 ? (recent[0].t - recent[recent.length - 1].t) / DAY : 0;
    var ivl = 0, reviewed = false, last = 0;
    ev.cards.forEach(function (c) {
      if (c.st === 2) ivl = Math.max(ivl, c.ivl || 0);
      if (c.st > 0 || c.reps > 0) reviewed = true;
      if (c.st > 0 || c.reps > 0) last = Math.max(last, c.last || 0);
    });
    att.forEach(function (a) { last = Math.max(last, a.last || a.t); });

    var state = 0;
    if ((n >= 2 && acc >= 0.85 && ivl >= 21) || (n >= 3 && acc >= 0.9 && span >= 7)) state = 4;
    else if ((n >= 2 && acc >= 0.8) || ivl >= 7) state = 3;
    else if (att.length || reviewed) state = 2;
    else if (ev.cards.length) state = 1;

    var stale = false;
    if (state >= 3 && last && (t - last) > STALE_DAYS * DAY) { state--; stale = true; }
    return {
      state: state, label: stale ? 'À revoir' : MASTERY_LABELS[state], stale: stale,
      attempts: n, partial: att.length - n, acc: acc, cards: ev.cards.length, ivl: ivl, last: last
    };
  }

  function mastery(doc, map, t) {
    if (t == null) t = now();
    doc = doc || emptyDoc();
    map = map || {};
    var ev = {};
    function bucket(c) { return ev[c] || (ev[c] = { attempts: [], cards: [] }); }
    Object.keys(map.exo || {}).forEach(function (k) {
      var list = (doc.exo || {})[k];
      if (!list || !list.length) return;
      map.exo[k].forEach(function (c) { bucket(c).attempts = bucket(c).attempts.concat(list); });
    });
    Object.keys(map.cards || {}).forEach(function (k) {
      var it = (doc.items || {})[k];
      if (!it) return;
      map.cards[k].forEach(function (c) { bucket(c).cards.push(it); });
    });
    var out = {};
    Object.keys(ev).forEach(function (c) { out[c] = masteryOf(ev[c], t); });
    return out;
  }

  function hasProgress(doc) {
    doc = doc || {};
    return Object.keys(doc.items || {}).length > 0 || Object.keys(doc.exo || {}).length > 0;
  }

  function lastVisit() {
    try {
      var raw = localStorage.getItem(VISIT_KEY);
      var v = raw ? JSON.parse(raw) : null;
      return v && typeof v === 'object' && v.f ? v : null;
    } catch (e) { return null; }
  }

  function saveLastVisit(v) {
    try {
      if (v && v.f) localStorage.setItem(VISIT_KEY, JSON.stringify(v));
      else localStorage.removeItem(VISIT_KEY);
    } catch (e) {}
  }

  function lessonProgress(doc, file, exoTotal) {
    doc = doc || emptyDoc();
    var done = {}, exos = {}, attempts = 0, cards = 0;
    Object.keys(doc.exo || {}).forEach(function (k) {
      if (k.indexOf(file + '|') !== 0) return;
      var list = doc.exo[k] || [];
      if (!list.length) return;
      var id = k.slice(file.length + 1);
      exos[id] = 1;
      attempts += list.length;
      if (list.some(function (a) { return a && !a.partial && a.total > 0; })) done[id] = 1;
    });
    Object.keys(doc.items || {}).forEach(function (k) {
      var it = doc.items[k];
      if (it && it.meta && it.meta.lesson === file) cards++;
    });
    var total = exoTotal || 0;
    var doneCount = Object.keys(done).length;
    var status = 'new';
    if (doneCount > 0 && total > 0 && doneCount >= total) status = 'done';
    else if (attempts > 0 || cards > 0) status = 'doing';
    return { status: status, done: doneCount, total: total, started: Object.keys(exos).length,
             attempts: attempts, cards: cards };
  }

  function pad2(n) { return n < 10 ? '0' + n : '' + n; }
  function dateKey(t) {
    var d = new Date(t == null ? now() : t);
    return d.getFullYear() + '-' + pad2(d.getMonth() + 1) + '-' + pad2(d.getDate());
  }
  function dayStart(t) {
    var d = new Date(t == null ? now() : t);
    return new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime();
  }
  function dailyQuests(doc, game, t) {
    doc = doc || emptyDoc(); game = game || {};
    if (t == null) t = now();
    var start = dayStart(t), end = start + DAY;
    var revs = 0, exoOk = false;
    (doc.activity || []).forEach(function (e) {
      if (!e || e.t < start || e.t >= end) return;
      if (e.k === 'rev') revs++;
      else if (e.k === 'exo' && e.total > 0 && ((e.score || 0) / e.total) >= 0.8) exoOk = true;
    });
    var quizDone = !!(game.quiz && game.quiz.date === dateKey(t) && typeof game.quiz.score === 'number');
    var items = [
      { id: 'rev', label: 'Réviser 10 cartes', value: Math.min(revs, 10), goal: 10 },
      { id: 'exo', label: 'Réussir un exercice à 80 %', value: exoOk ? 1 : 0, goal: 1 },
      { id: 'quiz', label: 'Terminer le Défi éclair', value: quizDone ? 1 : 0, goal: 1 }
    ];
    items.forEach(function (it) { it.done = it.value >= it.goal; });
    var d = new Date(t);
    var dow = (d.getDay() + 6) % 7;
    var wstart = start - dow * DAY;
    var days = {};
    (doc.activity || []).forEach(function (e) {
      if (e && e.t >= wstart && e.t < wstart + 7 * DAY) days[dateKey(e.t)] = 1;
    });
    var doneCount = items.filter(function (it) { return it.done; }).length;
    return {
      date: dateKey(t), items: items, doneCount: doneCount, allDone: doneCount === items.length,
      streak: game.questStreak || 0, weekDays: Object.keys(days).length, weekGoal: 3
    };
  }
  function markQuestComplete(game, allDone, t) {
    game = game || {};
    if (!allDone) return false;
    if (t == null) t = now();
    var key = dateKey(t);
    if (game.questDone === key) return false;
    var d = new Date(t);
    var y = new Date(d.getFullYear(), d.getMonth(), d.getDate() - 1);
    var ykey = dateKey(y.getTime());
    game.questStreak = (game.questLast === ykey) ? (game.questStreak || 1) + 1 : 1;
    game.questLast = key;
    game.questDone = key;
    return true;
  }

  function dueItems(doc, lessonFilter) {
    var t = now();
    var out = [];
    Object.keys(doc.items).forEach(function (k) {
      var it = doc.items[k];
      if (lessonFilter && it.meta && it.meta.lesson !== lessonFilter) return;
      if (it.due <= t) out.push(k);
    });
    out.sort(function (a, b) { return doc.items[a].due - doc.items[b].due; });
    return out;
  }

  function stats(doc, lessonFilter) {
    var t = now();
    var s = { total: 0, fresh: 0, learning: 0, known: 0, due: 0, reviews: 0 };
    Object.keys(doc.items).forEach(function (k) {
      var it = doc.items[k];
      if (lessonFilter && it.meta && it.meta.lesson !== lessonFilter) return;
      s.total++;
      if (it.st === 0) s.fresh++;
      else if (it.st === 1) s.learning++;
      else s.known++;
      if (it.due <= t) s.due++;
    });
    s.reviews = doc.activity.filter(function (e) { return e.k === 'rev'; }).length;
    return s;
  }

  function streak(doc) {
    var days = {};
    doc.activity.forEach(function (e) {
      var d = new Date(e.t);
      days[d.getFullYear() + '-' + d.getMonth() + '-' + d.getDate()] = 1;
    });
    var n = 0;
    var d = new Date();
    for (;;) {
      var key = d.getFullYear() + '-' + d.getMonth() + '-' + d.getDate();
      if (days[key]) { n++; d.setDate(d.getDate() - 1); }
      else break;
    }
    return n;
  }

  function merge(a, b) {
    a = a || emptyDoc();
    b = b || emptyDoc();
    var wiped = Math.max(a.wipedAt || 0, b.wipedAt || 0);
    var out = {
      v: 1,
      created: Math.min(a.created || now(), b.created || now()),
      lastOpen: Math.max(a.lastOpen || 0, b.lastOpen || 0),
      items: {},
      removed: {},
      activity: [],
      priv: {},
      exo: {}
    };
    if (wiped) out.wipedAt = wiped;
    [a, b].forEach(function (d) {
      Object.keys(d.priv || {}).forEach(function (id) {
        var L = d.priv[id];
        if (!L || (wiped && (L.updated || 0) <= wiped)) return;
        var cur = out.priv[id];
        var tu = L.updated || 0, cu = cur ? (cur.updated || 0) : -1;
        if (!cur || tu > cu || (tu === cu && L.deleted && !cur.deleted)) out.priv[id] = L;
      });
    });
    [a, b].forEach(function (d) {
      Object.keys(d.exo || {}).forEach(function (k) {
        var m = mergeAttempts(out.exo[k], d.exo[k], wiped);
        if (m.length) out.exo[k] = m;
        else delete out.exo[k];
      });
    });
    [a, b].forEach(function (d) {
      Object.keys(d.removed || {}).forEach(function (k) {
        var t = d.removed[k] || 0;
        if (t <= wiped) return;
        if (t > (out.removed[k] || 0)) out.removed[k] = t;
      });
    });
    [a, b].forEach(function (d) {
      Object.keys(d.items || {}).forEach(function (k) {
        var it = d.items[k];
        if (wiped && (it.last || 0) <= wiped) return;
        if ((it.last || 0) <= (out.removed[k] || 0)) return;
        if (!out.items[k] || (it.last || 0) > (out.items[k].last || 0)) out.items[k] = it;
      });
    });
    var acts = dedupeActivity((a.activity || []).concat(b.activity || []).filter(function (e) {
      return !wiped || e.t > wiped;
    }));
    acts.sort(function (x, y) { return x.t - y.t; });
    out.activity = acts.slice(-MAX_ACTIVITY);
    backfillExo(out);
    return out;
  }

  function exportJSON(doc) { return JSON.stringify(doc || load(), null, 1); }

  function importJSON(text, doc) {
    var incoming = JSON.parse(text);
    var merged = merge(doc || load(), incoming);
    return save(merged);
  }

  function config() {
    var c = (typeof window !== 'undefined' && window.FR_CONFIG) || {};
    return {
      url: String(c.workerUrl || '').replace(/\/+$/, ''),
      clientId: c.googleClientId || ''
    };
  }

  function b64urlDecode(str) {
    var s = String(str || '').replace(/-/g, '+').replace(/_/g, '/');
    while (s.length % 4) s += '=';
    if (typeof atob !== 'function') return '';
    var bin = atob(s);
    try { return decodeURIComponent(escape(bin)); } catch (e) { return bin; }
  }

  function decodeJwt(token) {
    var parts = String(token || '').split('.');
    if (parts.length !== 3) return null;
    try { return JSON.parse(b64urlDecode(parts[1])); } catch (e) { return null; }
  }

  function session() {
    try {
      var raw = (typeof localStorage !== 'undefined') && localStorage.getItem(SESSION_KEY);
      var s = raw ? JSON.parse(raw) : null;
      if (!s || !(s.token || s.idToken)) return null;
      return s;
    } catch (e) { return null; }
  }

  // Legacy Google ID token session (kept for old sessions and direct callers).
  function setSession(idToken) {
    var payload = decodeJwt(idToken);
    if (!payload || !payload.sub) return null;
    var s = { idToken: idToken, sub: payload.sub, email: payload.email || '', exp: payload.exp || 0, picture: payload.picture || '' };
    try { localStorage.setItem(SESSION_KEY, JSON.stringify(s)); } catch (e) {}
    return s;
  }

  // 30-day sliding Worker session returned by POST /session.
  function setAppSession(data, payload) {
    if (!data || !data.token) return null;
    var exp = parseInt(data.exp, 10) || 0;
    if (!exp) return null;
    payload = payload || {};
    var s = {
      token: String(data.token), sub: data.sub || payload.sub || '', email: data.email || payload.email || '',
      exp: exp, picture: payload.picture || '', touched: now()
    };
    try { localStorage.setItem(SESSION_KEY, JSON.stringify(s)); } catch (e) {}
    return s;
  }

  function touchSession(exp, extra) {
    exp = parseInt(exp, 10) || 0;
    var s = session();
    if (!exp || !s || !s.token) return false;
    s.exp = exp;
    if (extra) {
      if (extra.sub) s.sub = extra.sub;
      if (extra.email) s.email = extra.email;
    }
    s.touched = now();
    try { localStorage.setItem(SESSION_KEY, JSON.stringify(s)); } catch (e) {}
    return true;
  }

  function sessionToken(s) { return (s && (s.token || s.idToken)) || ''; }

  function touchFromResponse(r) {
    try {
      var h = r && r.headers && typeof r.headers.get === 'function' ? r.headers.get('X-Session-Expires') : null;
      if (h) touchSession(h);
    } catch (e) {}
  }

  function clearSession() {
    try { localStorage.removeItem(SESSION_KEY); } catch (e) {}
  }

  function auth() {
    var c = config();
    var s = session();
    var token = sessionToken(s);
    if (!c.url || !c.clientId || !token) return null;
    if (s.exp && s.exp * 1000 <= now()) return null;
    return { url: c.url, token: token, email: s.email || '' };
  }

  function dispatchAuth(signedIn) {
    try {
      document.dispatchEvent(new CustomEvent('srs-auth', { detail: { signedIn: signedIn, session: signedIn ? session() : null } }));
    } catch (e) {}
  }

  var syncState = 'idle'; // idle | pending | syncing | ok | error

  function tw(key, fallback, vars) {
    var v = null;
    try {
      if (typeof I18N !== 'undefined' && I18N && typeof I18N.t === 'function') {
        var got = I18N.t(key, vars || {});
        if (got && got !== key) v = got;
      }
    } catch (e) {}
    if (v == null) v = fallback || key;
    if (vars) Object.keys(vars).forEach(function (k) { v = v.split('{' + k + '}').join(String(vars[k])); });
    return v;
  }
  function widgetLocale() {
    try {
      if (typeof I18N !== 'undefined' && I18N && I18N.getLang) {
        var l = I18N.getLang();
        return l === 'zh' ? 'zh-CN' : (l === 'en' ? 'en-GB' : 'fr-FR');
      }
    } catch (e) {}
    return 'fr-FR';
  }
  function widgetGsiLocale() {
    try {
      if (typeof I18N !== 'undefined' && I18N && I18N.getLang) {
        var l = I18N.getLang();
        return l === 'zh' ? 'zh_CN' : (l === 'en' ? 'en' : 'fr');
      }
    } catch (e) {}
    return 'fr';
  }

  function syncEl(tag, cls, text) {
    var e = document.createElement(tag);
    if (cls) e.className = cls;
    if (text != null) e.textContent = text;
    return e;
  }

  var SYNC_STYLE = [
    'html.has-sync-widget header { padding-top: 3.6rem !important; }',
    '#sync-widget { position: absolute; top: 10px; right: 12px; z-index: 100; font-family: system-ui, -apple-system, "Segoe UI", Roboto, sans-serif; color: #1c2742; text-align: left; line-height: 1.25; }',
    '#sync-widget * { box-sizing: border-box; }',
    '#sync-widget [hidden] { display: none !important; }',
    '#sync-widget .sync-pill { display: flex; align-items: center; gap: .45rem; background: #fffdf7; border: 2px solid #1c2742; border-radius: 999px; padding: 4px 10px 4px 5px; box-shadow: 0 3px 0 rgba(28,39,66,.16), 0 5px 14px rgba(20,40,90,.16); cursor: pointer; font: inherit; color: #1c2742; min-height: 38px; max-width: 230px; }',
    '#sync-widget .sync-pill:hover { background: #fff6d6; }',
    '#sync-widget .sync-pill:focus-visible { outline: 3px solid #5b8def; outline-offset: 2px; }',
    '#sync-widget .sync-avatar { width: 28px; height: 28px; border-radius: 50%; flex: 0 0 auto; display: grid; place-items: center; background: #e8f0ff; border: 1.5px solid #1c2742; overflow: hidden; font-family: ui-rounded, "SF Pro Rounded", "Arial Rounded MT Bold", "Trebuchet MS", system-ui, sans-serif; font-weight: 800; font-size: .78rem; color: #16357a; }',
    '#sync-widget .sync-avatar img { width: 100%; height: 100%; object-fit: cover; display: block; }',
    '#sync-widget .sync-avatar svg { width: 17px; height: 17px; display: block; }',
    '#sync-widget .sync-copy { display: flex; flex-direction: column; min-width: 0; gap: 1px; }',
    '#sync-widget .sync-label { font-family: ui-rounded, "SF Pro Rounded", "Arial Rounded MT Bold", "Trebuchet MS", system-ui, sans-serif; font-size: .72rem; font-weight: 800; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }',
    '#sync-widget .sync-sub { font-size: .58rem; font-weight: 700; color: #5c6470; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; max-width: 132px; }',
    '#sync-widget .sync-dot { width: 8px; height: 8px; border-radius: 50%; flex: 0 0 auto; background: #9aa6b8; border: 1px solid rgba(28,39,66,.25); }',
    '#sync-widget .sync-pill.connected .sync-dot { background: #5b8def; }',
    '#sync-widget .sync-pill.ok .sync-dot { background: #1e9e63; }',
    '#sync-widget .sync-pill.syncing .sync-dot, #sync-widget .sync-pill.pending .sync-dot { background: #f0b429; animation: sync-pulse 1s ease-in-out infinite; }',
    '#sync-widget .sync-pill.error .sync-dot { background: #e63946; }',
    '#sync-widget .sync-pill.signin .sync-dot, #sync-widget .sync-pill.local .sync-dot { display: none; }',
    '@keyframes sync-pulse { 0%, 100% { opacity: 1; transform: scale(1); } 50% { opacity: .45; transform: scale(.8); } }',
    '#sync-widget .sync-panel { position: absolute; top: calc(100% + 8px); right: 0; width: 286px; max-width: calc(100vw - 16px); background: #fffdf7; border: 2px solid #1c2742; border-radius: 16px; padding: .75rem .8rem .8rem; box-shadow: 0 5px 0 rgba(28,39,66,.16), 0 12px 28px rgba(20,40,90,.22); }',
    '#sync-widget .sync-panel-head { display: flex; align-items: center; gap: .55rem; margin-bottom: .4rem; }',
    '#sync-widget .sync-panel .sync-avatar { width: 38px; height: 38px; font-size: .95rem; }',
    '#sync-widget .sync-id { min-width: 0; }',
    '#sync-widget .sync-email { font-family: ui-rounded, "SF Pro Rounded", "Arial Rounded MT Bold", "Trebuchet MS", system-ui, sans-serif; font-weight: 800; font-size: .78rem; overflow-wrap: anywhere; }',
    '#sync-widget .sync-status-line { font-size: .68rem; color: #5c6470; font-weight: 700; }',
    '#sync-widget .sync-note { font-size: .72rem; color: #4d5b73; margin: .35rem 0 .55rem; line-height: 1.4; }',
    '#sync-widget .sync-note.warn { color: #a3081f; font-weight: 700; }',
    '#sync-widget .sync-actions { display: flex; flex-wrap: wrap; gap: .4rem; align-items: center; }',
    '#sync-widget .sync-btn { font: inherit; font-family: ui-rounded, "SF Pro Rounded", "Arial Rounded MT Bold", "Trebuchet MS", system-ui, sans-serif; font-size: .72rem; font-weight: 800; border-radius: 10px; padding: .32rem .65rem; cursor: pointer; border: 2px solid #1c2742; background: #fff; color: #1c2742; box-shadow: 0 2px 0 #c8d4ea; text-decoration: none; display: inline-flex; align-items: center; justify-content: center; min-height: 34px; }',
    '#sync-widget .sync-btn:hover { background: #eef5ff; }',
    '#sync-widget .sync-btn.primary { background: #ffc93c; box-shadow: 0 2px 0 #b37800; }',
    '#sync-widget .sync-btn.primary:hover { background: #ffd75e; }',
    '#sync-widget .sync-btn:disabled { opacity: .55; cursor: default; }',
    '#sync-widget .sync-link { font-size: .7rem; font-weight: 700; color: #16357a; text-decoration: underline; }',
    '#sync-widget .sync-gsi { min-height: 40px; margin: .25rem 0 .4rem; }',
    '#sync-widget .sync-gsi-error { font-size: .7rem; color: #a3081f; font-weight: 700; }',
    '#sync-widget .sync-last { font-size: .65rem; color: #5c6470; font-weight: 600; margin-top: .3rem; }',
    '@media (max-width: 560px) {',
    '  html.has-sync-widget header { padding-top: 3.25rem !important; }',
    '  #sync-widget { top: 8px; right: 8px; }',
    '  #sync-widget .sync-pill { min-height: 34px; padding: 3px 8px 3px 4px; gap: .35rem; max-width: 172px; }',
    '  #sync-widget .sync-avatar { width: 25px; height: 25px; }',
    '  #sync-widget .sync-sub { display: none; }',
    '  #sync-widget .sync-label { font-size: .68rem; }',
    '  #sync-widget .sync-panel { width: 256px; }',
    '}'
  ].join('\n');

  function ensureSyncStyle() {
    if (document.getElementById('sync-widget-style')) return;
    var st = document.createElement('style');
    st.id = 'sync-widget-style';
    st.textContent = SYNC_STYLE;
    document.head.appendChild(st);
  }

  function syncInitial(s) {
    var v = (s && (s.email || s.sub)) || 'G';
    return String(v).trim().charAt(0).toUpperCase() || 'G';
  }

  function fillSyncAvatar(el, s) {
    el.textContent = '';
    if (!s) {
      el.innerHTML = '<svg viewBox="0 0 24 24" aria-hidden="true" focusable="false"><circle cx="12" cy="8" r="4" fill="none" stroke="currentColor" stroke-width="2"/><path d="M4 21c1-4.5 4-7 8-7s7 2.5 8 7" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"/></svg>';
      return;
    }
    var pic = s.picture || '';
    if (!pic && s.idToken) {
      var pl = decodeJwt(s.idToken);
      if (pl && pl.picture) pic = pl.picture;
    }
    if (!pic) { el.textContent = syncInitial(s); return; }
    var img = document.createElement('img');
    img.alt = '';
    img.referrerPolicy = 'no-referrer';
    img.src = pic;
    img.onerror = function () { if (img.parentNode) img.parentNode.textContent = syncInitial(s); };
    el.appendChild(img);
  }

  function syncSnapshot() {
    var c = config();
    var s = session();
    var valid = !!(s && (!s.exp || s.exp * 1000 > now()));
    var a = auth();
    return { c: c, s: s, configured: !!(c.url && c.clientId), signedIn: !!(a && valid) };
  }

  function closeSyncPanel() {
    var panel = document.getElementById('sync-widget-panel');
    var btn = document.getElementById('sync-widget-btn');
    if (panel) panel.hidden = true;
    if (btn) btn.setAttribute('aria-expanded', 'false');
  }

  function syncStateLabel(snap) {
    if (syncState === 'syncing') return { cls: 'syncing', label: tw('syncw.syncing', 'Synchronisation…'), line: tw('syncw.syncingLine', 'Envoi et réception de vos progrès…') };
    if (syncState === 'pending') return { cls: 'pending', label: tw('syncw.pending', 'À synchroniser'), line: tw('syncw.pendingLine', 'Modifications en attente d’envoi.') };
    if (syncState === 'error') return { cls: 'error', label: tw('syncw.error', 'Synchro impossible'), line: tw('syncw.errorLine', 'La synchronisation a échoué — vos progrès restent enregistrés ici.') };
    if (lastSync()) return { cls: 'ok', label: tw('syncw.synced', 'Synchronisé'), line: tw('syncw.syncedLine', 'Vos progrès sont synchronisés sur tous vos appareils.') };
    return { cls: 'connected', label: tw('syncw.connected', 'Connecté'), line: tw('syncw.connectedLine', 'Connecté — lancez une synchronisation pour envoyer vos progrès.') };
  }

  function renderSyncPanel() {
    var panel = document.getElementById('sync-widget-panel');
    if (!panel) return;
    panel.textContent = '';
    var snap = syncSnapshot();
    if (snap.signedIn) {
      var st = syncStateLabel(snap);
      var head = syncEl('div', 'sync-panel-head');
      var av = syncEl('span', 'sync-avatar');
      fillSyncAvatar(av, snap.s);
      var id = syncEl('div', 'sync-id');
      id.appendChild(syncEl('div', 'sync-email', snap.s.email || snap.s.sub || tw('syncw.googleAccount', 'Compte Google')));
      id.appendChild(syncEl('div', 'sync-status-line', st.label));
      head.appendChild(av); head.appendChild(id); panel.appendChild(head);
      var note = syncEl('p', 'sync-note' + (syncState === 'error' ? ' warn' : ''), st.line);
      panel.appendChild(note);
      var actions = syncEl('div', 'sync-actions');
      var btn = syncEl('button', 'sync-btn primary', syncState === 'syncing' ? tw('syncw.syncing', 'Synchronisation…') : tw('syncw.syncNow', 'Synchroniser maintenant'));
      btn.type = 'button';
      btn.setAttribute('data-sync-action', 'sync');
      btn.disabled = syncState === 'syncing';
      actions.appendChild(btn);
      var link = syncEl('a', 'sync-link', tw('syncw.progressLink', 'Mes progrès →'));
      link.href = 'progres.html';
      actions.appendChild(link);
      var out = syncEl('button', 'sync-btn', tw('syncw.logout', 'Se déconnecter'));
      out.type = 'button';
      out.setAttribute('data-sync-action', 'logout');
      actions.appendChild(out);
      panel.appendChild(actions);
      var ls = lastSync();
      panel.appendChild(syncEl('div', 'sync-last', ls
        ? tw('syncw.lastSync', 'Dernière synchro : {date}', {
            date: new Date(ls).toLocaleString(widgetLocale(), { day: '2-digit', month: 'short', hour: '2-digit', minute: '2-digit' })
          })
        : tw('syncw.never', 'Aucune synchronisation effectuée pour le moment.')));
      return;
    }
    if (snap.configured) {
      panel.appendChild(syncEl('p', 'sync-note', tw('syncw.signinNote', 'Connectez-vous avec Google pour synchroniser vos progrès sur tous vos appareils.')));
      var gsi = syncEl('div', 'sync-gsi'); gsi.id = 'sync-widget-gsi';
      panel.appendChild(gsi);
      mountGoogleButton(gsi, { theme: 'outline', size: 'large', text: 'signin_with', locale: widgetGsiLocale(), shape: 'pill' });
      var row = syncEl('div', 'sync-actions');
      var plink = syncEl('a', 'sync-link', tw('syncw.progressLink', 'Mes progrès →'));
      plink.href = 'progres.html';
      row.appendChild(plink);
      panel.appendChild(row);
      panel.appendChild(syncEl('div', 'sync-last', tw('syncw.localNote', 'Vos progrès restent dans ce navigateur tant que vous n’êtes pas connecté.')));
    } else {
      panel.appendChild(syncEl('p', 'sync-note', tw('syncw.unconfiguredNote', 'Synchronisation non configurée — vos progrès restent dans ce navigateur.')));
      var row2 = syncEl('div', 'sync-actions');
      var l2 = syncEl('a', 'sync-link', tw('syncw.progressLink', 'Mes progrès →'));
      l2.href = 'progres.html';
      row2.appendChild(l2);
      panel.appendChild(row2);
    }
  }

  function getSyncWidget() {
    if (typeof document === 'undefined' || !document.body) return null;
    ensureSyncStyle();
    var root = document.getElementById('sync-widget');
    if (root) return root;
    try { document.documentElement.classList.add('has-sync-widget'); } catch (e) {}
    root = syncEl('div'); root.id = 'sync-widget';
    var btn = syncEl('button', 'sync-pill'); btn.type = 'button'; btn.id = 'sync-widget-btn';
    btn.setAttribute('aria-expanded', 'false'); btn.setAttribute('aria-controls', 'sync-widget-panel');
    var avatar = syncEl('span', 'sync-avatar'); avatar.id = 'sync-widget-avatar';
    var copy = syncEl('span', 'sync-copy');
    var label = syncEl('span', 'sync-label'); label.id = 'sync-widget-label';
    var sub = syncEl('span', 'sync-sub'); sub.id = 'sync-widget-sub';
    copy.appendChild(label); copy.appendChild(sub);
    btn.appendChild(avatar); btn.appendChild(copy); btn.appendChild(syncEl('span', 'sync-dot'));
    var panel = syncEl('div', 'sync-panel'); panel.id = 'sync-widget-panel'; panel.hidden = true;
    root.appendChild(btn); root.appendChild(panel);
    document.body.appendChild(root);
    btn.addEventListener('click', function (e) {
      e.stopPropagation();
      var open = panel.hidden;
      panel.hidden = !open;
      btn.setAttribute('aria-expanded', open ? 'true' : 'false');
      if (open) renderSyncPanel();
    });
    panel.addEventListener('click', function (e) {
      var t = e.target && e.target.closest ? e.target.closest('[data-sync-action]') : null;
      if (!t) return;
      var action = t.getAttribute('data-sync-action');
      if (action === 'sync') syncFromWidget();
      else if (action === 'logout') signOutWidget();
    });
    document.addEventListener('click', function (e) {
      if (!panel.hidden && root && !root.contains(e.target)) closeSyncPanel();
    });
    document.addEventListener('keydown', function (e) {
      if (e.key === 'Escape' && !panel.hidden) closeSyncPanel();
    });
    return root;
  }

  function renderAccountChip() {
    if (typeof document === 'undefined' || !document.body) return;
    var old = document.getElementById('account-chip');
    if (old && old.parentNode) old.parentNode.removeChild(old);
    var root = getSyncWidget();
    if (!root) return;
    var btn = root.querySelector('#sync-widget-btn');
    var avatar = root.querySelector('#sync-widget-avatar');
    var label = root.querySelector('#sync-widget-label');
    var sub = root.querySelector('#sync-widget-sub');
    var panel = root.querySelector('#sync-widget-panel');
    var snap = syncSnapshot();
    var cls = 'sync-pill';
    if (snap.signedIn) {
      var st = syncStateLabel(snap);
      cls += ' ' + st.cls;
      fillSyncAvatar(avatar, snap.s);
      label.textContent = st.label;
      sub.textContent = snap.s.email || tw('syncw.googleAccount', 'Compte Google');
      btn.title = (snap.s.email || snap.s.sub || tw('syncw.googleAccount', 'Compte Google')) + ' — ' + st.label;
      btn.setAttribute('aria-label', (snap.s.email || tw('syncw.googleAccount', 'Compte Google')) + ' — ' + st.label);
    } else {
      fillSyncAvatar(avatar, null);
      if (snap.configured) {
        cls += ' signin';
        label.textContent = tw('syncw.login', 'Se connecter');
        sub.textContent = tw('syncw.loginSub', 'Synchroniser mes progrès');
        btn.title = tw('syncw.titleLogin', 'Se connecter avec Google pour synchroniser vos progrès');
      } else {
        cls += ' local';
        label.textContent = tw('syncw.local', 'Progrès locaux');
        sub.textContent = tw('syncw.localSub', 'Synchronisation indisponible');
        btn.title = tw('syncw.titleLocal', 'Synchronisation non configurée — progrès stockés dans ce navigateur');
      }
      btn.setAttribute('aria-label', label.textContent + ' — ' + sub.textContent);
    }
    btn.className = cls;
    if (panel && !panel.hidden) renderSyncPanel();
  }

  var gsiState = 0, gsiQueue = [];
  function withGis(cb) {
    var c = config();
    if (!c.clientId) { cb(false); return; }
    if (gsiState === 2) { cb(true); return; }
    gsiQueue.push(cb);
    if (gsiState === 1) return;
    gsiState = 1;
    function flush(ok) {
      var q = gsiQueue.slice();
      gsiQueue = [];
      q.forEach(function (fn) { try { fn(ok); } catch (e) {} });
    }
    function ready() {
      if (typeof google === 'undefined' || !google.accounts || !google.accounts.id) {
        gsiState = 0; flush(false); return;
      }
      try {
        google.accounts.id.initialize({
          client_id: config().clientId,
          callback: handleCredential,
          auto_select: false
        });
        gsiState = 2;
        flush(true);
      } catch (e) { gsiState = 0; flush(false); }
    }
    function fail() { gsiState = 0; flush(false); }
    if (typeof google !== 'undefined' && google.accounts && google.accounts.id) { ready(); return; }
    var sc = document.createElement('script');
    sc.src = 'https://accounts.google.com/gsi/client';
    sc.async = true; sc.defer = true;
    sc.onload = ready;
    sc.onerror = fail;
    document.head.appendChild(sc);
  }

  function mountGoogleButton(container, opts) {
    if (!container) return;
    container.textContent = '';
    var c = config();
    if (!c.clientId) return;
    withGis(function (ok) {
      if (!container.parentNode) return;
      if (!ok) {
        container.innerHTML = '<span class="sync-gsi-error"></span>';
        container.firstChild.textContent = tw('syncw.gsiError', 'Connexion Google indisponible (script bloqué ?).');
        return;
      }
      try {
        var o = {};
        var base = opts || { theme: 'outline', size: 'large', text: 'signin_with', locale: widgetGsiLocale(), shape: 'pill' };
        Object.keys(base).forEach(function (k) { o[k] = base[k]; });
        if (!opts) o.locale = widgetGsiLocale();
        google.accounts.id.renderButton(container, o);
      } catch (e) {
        container.innerHTML = '<span class="sync-gsi-error"></span>';
        container.firstChild.textContent = tw('syncw.gsiErrorShort', 'Connexion Google indisponible.');
      }
    });
  }

  function syncFromWidget() {
    if (!auth()) return;
    runSync(load(), function (doc, err, changed) {
      if (err === 'auth') { clearSession(); }
      renderAccountChip();
      try {
        document.dispatchEvent(new CustomEvent('srs-sync', { detail: { doc: doc, err: err, changed: changed } }));
      } catch (e) {}
    });
  }

  function handleCredential(resp) {
    if (!resp || !resp.credential) return;
    var idToken = resp.credential;
    var payload = decodeJwt(idToken) || {};
    setSession(idToken); // temporary Google ID token while exchanging for a 30-day session
    syncState = 'syncing';
    renderAccountChip();
    var c = config();
    if (typeof fetch !== 'function' || !c.url) {
      dispatchAuth(true);
      syncFromWidget();
      return;
    }
    fetch(c.url + '/session', {
      method: 'POST',
      headers: { 'Authorization': 'Bearer ' + idToken }
    }).then(function (r) {
      if (!r.ok) throw new Error('session');
      return r.json();
    }).then(function (data) {
      var s = setAppSession(data, payload);
      if (!s) throw new Error('session');
      renderAccountChip();
      dispatchAuth(true);
      syncFromWidget();
    }).catch(function () {
      // Worker sans /session ou échec passager : repli sur le jeton Google (~1 h).
      if (auth()) {
        dispatchAuth(true);
        syncFromWidget();
      } else {
        syncState = 'idle';
        renderAccountChip();
      }
    });
  }

  // Renouvelle la session glissante (30 jours) sans échanger de progrès.
  function renewSession(cb) {
    var c = config();
    var s = session();
    if (!c.url || !c.clientId || !s || !s.token || typeof fetch !== 'function') {
      if (cb) cb(false);
      return;
    }
    if (s.exp && s.exp * 1000 <= now()) {
      if (cb) cb(false);
      return;
    }
    fetch(c.url + '/session', { headers: { 'Authorization': 'Bearer ' + s.token } })
      .then(function (r) {
        if (r.status === 401) {
          clearSession();
          renderAccountChip();
          dispatchAuth(false);
          return null;
        }
        if (!r.ok) return null;
        return r.json();
      })
      .then(function (data) {
        var updated = !!(data && data.exp && touchSession(data.exp, data));
        if (cb) cb(updated);
      })
      .catch(function () {
        if (cb) cb(false);
      });
  }

  function signOut() {
    var s = session();
    var c = config();
    if (s && s.token && c.url && typeof fetch === 'function') {
      try {
        var p = fetch(c.url + '/session', {
          method: 'DELETE',
          headers: { 'Authorization': 'Bearer ' + s.token }
        });
        if (p && typeof p.catch === 'function') p.catch(function () {});
      } catch (e) {}
    }
    clearSession();
  }

  function signOutWidget() {
    signOut();
    syncState = 'idle';
    renderAccountChip();
    dispatchAuth(false);
  }

  var syncTimer = null;
  var syncing = false;
  var syncQueued = null;

  function setLastSync() {
    try { localStorage.setItem(LAST_KEY, String(now())); } catch (e) {}
  }

  function lastSync() {
    try { return parseInt(localStorage.getItem(LAST_KEY) || '0', 10) || 0; } catch (e) { return 0; }
  }

  function scheduleSync(doc) {
    if (!auth() || typeof fetch === 'undefined') return;
    if (syncState !== 'syncing') { syncState = 'pending'; renderAccountChip(); }
    clearTimeout(syncTimer);
    syncTimer = setTimeout(function () { runSync(doc, null); }, 2500);
  }

  function runSync(doc, cb) {
    var a = auth();
    if (!a || typeof fetch === 'undefined') {
      if (cb) cb(doc || load(), null, false);
      return;
    }
    if (syncing) { syncQueued = { doc: doc, cb: cb }; return; }
    syncing = true;
    syncState = 'syncing';
    renderAccountChip();
    fetch(a.url + '/progress', { headers: { 'Authorization': 'Bearer ' + a.token } })
      .then(function (r) {
        touchFromResponse(r);
        if (r.status === 401) throw { code: 'auth' };
        if (!r.ok) throw { code: 'http' };
        return r.json();
      })
      .then(function (remote) {
        var merged = doc;
        var changed = false;
        var remoteHasData = remote && ((remote.items && Object.keys(remote.items).length) ||
          (remote.priv && Object.keys(remote.priv).length) ||
          (remote.exo && Object.keys(remote.exo).length) ||
          (remote.wipedAt || 0) > ((doc && doc.wipedAt) || 0));
        if (remoteHasData) {
          merged = merge(doc, remote);
          changed = true;
        }
        persist(merged);
        return fetch(a.url + '/progress', {
          method: 'PUT',
          headers: { 'Authorization': 'Bearer ' + a.token, 'Content-Type': 'application/json' },
          body: JSON.stringify(merged)
        }).then(function (r2) {
          touchFromResponse(r2);
          if (r2.status === 401) throw { code: 'auth' };
          if (!r2.ok) throw { code: 'http' };
          setLastSync();
          syncState = 'ok';
          finish(merged, cb, null, changed);
        });
      })
      .catch(function (e) {
        var code = (e && e.code) || 'err';
        if (code === 'auth') { clearSession(); syncState = 'idle'; }
        else syncState = 'error';
        finish(doc, cb, code, false);
      });
  }

  function finish(doc, cb, err, changed) {
    syncing = false;
    renderAccountChip();
    if (cb) cb(doc, err, changed);
    if (syncQueued) {
      var q = syncQueued;
      syncQueued = null;
      setTimeout(function () { runSync(q.doc, q.cb); }, 300);
    }
  }

  function syncNow(cb) { runSync(load(), cb); }

  function pull(cb) {
    var a = auth();
    if (!a || typeof fetch === 'undefined') { if (cb) cb(null); return; }
    fetch(a.url + '/progress', { headers: { 'Authorization': 'Bearer ' + a.token } })
      .then(function (r) { touchFromResponse(r); return r.ok ? r.json() : null; })
      .then(function (remote) { if (cb) cb(remote); })
      .catch(function () { if (cb) cb(null); });
  }

  function lessonFile() {
    if (typeof location === 'undefined') return 'unknown';
    return (location.pathname.split('/').pop() || 'index.html');
  }

  function sectionOf(el) {
    var s = el.closest ? el.closest('section') : null;
    return s ? s.id : '';
  }

  function itemFromRow(tr, level) {
    var btn = tr.querySelector('.say[data-say]');
    if (!btn) return null;
    var tds = tr.querySelectorAll('td');
    return {
      key: btn.getAttribute('data-say'), type: 'mot',
      term: btn.getAttribute('data-say'),
      gloss: tds[1] ? tds[1].textContent.trim() : '',
      example: btn.getAttribute('data-say2') || (tds[2] ? tds[2].textContent.trim() : ''),
      audio: btn.getAttribute('data-audio') || '',
      level: level || null
    };
  }

  function itemFromCard(card, level) {
    var btn = card.querySelector('.say[data-say]');
    if (!btn) return null;
    var sens = card.querySelector('.sens');
    var usage = card.querySelector('.usage');
    return {
      key: btn.getAttribute('data-say'), type: 'expression',
      term: btn.getAttribute('data-say'),
      gloss: sens ? sens.textContent.trim() : '',
      example: usage ? usage.textContent.trim() : (btn.getAttribute('data-say2') || ''),
      audio: btn.getAttribute('data-audio') || '',
      level: level || null
    };
  }

  function gramText(box) {
    var out = [];
    function push(s) { s = (s || '').replace(/\s+/g, ' ').trim(); if (s) out.push(s); }
    function walk(node) {
      Array.prototype.forEach.call(node.children, function (ch) {
        var tag = ch.tagName;
        if (tag === 'UL' || tag === 'OL') {
          Array.prototype.forEach.call(ch.querySelectorAll('li'), function (li) { push('• ' + li.textContent); });
        } else if (tag === 'TABLE') {
          Array.prototype.forEach.call(ch.querySelectorAll('tr'), function (tr) {
            var cells = Array.prototype.map.call(tr.querySelectorAll('th,td'), function (c) {
              return (c.textContent || '').replace(/\s+/g, ' ').trim();
            }).filter(Boolean);
            if (cells.length) push(cells.join(' — '));
          });
        } else if (tag === 'P' || tag === 'DIV') {
          if (ch.querySelector('p,div,ul,ol,table')) walk(ch);
          else push(ch.textContent);
        } else {
          push(ch.textContent);
        }
      });
    }
    walk(box);
    return out.join('\n');
  }

  function itemFromGram(h3, box, level) {
    var title = (h3.textContent || '').replace(/\s+/g, ' ').trim();
    var label = (title.match(/^(G\d+)/) || [])[1];
    if (!label) return null;
    return {
      key: 'gram:' + (level || '?') + ':' + label, type: 'grammaire',
      term: title,
      gloss: '',
      example: gramText(box),
      audio: '',
      level: level || null
    };
  }

  function itemFromButton(btn) {
    var blk = btn.closest ? btn.closest('[data-lv]') : null;
    var level = blk ? blk.getAttribute('data-lv') : null;
    if (btn.closest('#vocabulaire')) {
      var tr = btn.closest('tr');
      return tr ? itemFromRow(tr, level) : null;
    }
    if (btn.closest('#expressions')) {
      var card = btn.closest('.expr');
      return card ? itemFromCard(card, level) : null;
    }
    return null;
  }

  function elementsOfRoot(blk) {
    var out = [];
    var lv = blk.getAttribute('data-lv');
    var sec = sectionOf(blk);
    if (sec === 'vocabulaire') {
      Array.prototype.forEach.call(blk.querySelectorAll('tr'), function (tr) {
        var it = itemFromRow(tr, lv);
        if (it && it.key) out.push({ item: it, target: tr.querySelector('td') || tr });
      });
    } else if (sec === 'expressions') {
      Array.prototype.forEach.call(blk.querySelectorAll('.expr'), function (card) {
        var it = itemFromCard(card, lv);
        if (it && it.key) out.push({ item: it, target: card.querySelector('.titre-row') || card });
      });
    } else if (sec === 'grammaire') {
      Array.prototype.forEach.call(blk.querySelectorAll('h3'), function (h3) {
        var box = h3.nextElementSibling;
        if (!box || !box.classList || !box.classList.contains('gram-box')) return;
        var it = itemFromGram(h3, box, lv);
        if (it && it.key) out.push({ item: it, target: h3 });
      });
    }
    return out;
  }

  function collectFromRoot(blk) {
    var out = [];
    var seen = {};
    elementsOfRoot(blk).forEach(function (p) {
      if (!seen[p.item.key]) { seen[p.item.key] = 1; out.push(p.item); }
    });
    return out;
  }

  function collectFromDom() {
    var out = [];
    Array.prototype.forEach.call(
      document.querySelectorAll('#vocabulaire [data-lv], #expressions [data-lv], #grammaire [data-lv]'),
      function (blk) {
        if (blk.hidden) return;
        out = out.concat(collectFromRoot(blk));
      });
    return out;
  }

  var STYLE = '.add-deck{background:#ffc93c;border:2px solid #1c2742;color:#1c2742;border-radius:10px;' +
    'padding:.18rem .7rem;font-family:ui-rounded,"SF Pro Rounded","Arial Rounded MT Bold","Trebuchet MS",system-ui,sans-serif;' +
    'font-size:.78rem;font-weight:800;cursor:pointer;margin-left:.35rem;line-height:1.4;' +
    'white-space:normal;text-align:left;max-width:100%;vertical-align:middle;box-shadow:0 3px 0 #b37800;' +
    'transition:transform .08s ease,box-shadow .08s ease,background .12s ease}' +
    '.add-deck:hover{background:#ffd75e;transform:translateY(-1px);box-shadow:0 4px 0 #b37800}' +
    '.add-deck:active{transform:translateY(2px);box-shadow:0 1px 0 #b37800}' +
    '.add-deck:disabled{opacity:1;cursor:default;background:#e7f8ee;border-color:#1e9e63;color:#0e5a37;box-shadow:none;transform:none}' +
    '.pick{margin-right:.45rem;accent-color:#16357a;cursor:pointer;width:16px;height:16px;vertical-align:-2px}' +
    '.add-deck-cancel{background:#fff;border:2px solid #1c2742;border-radius:10px;color:#1c2742;font:inherit;' +
    'font-family:ui-rounded,"SF Pro Rounded","Arial Rounded MT Bold","Trebuchet MS",system-ui,sans-serif;' +
    'font-size:.74rem;font-weight:800;cursor:pointer;padding:.08rem .55rem;margin-left:.4rem;box-shadow:0 2px 0 #c8d4ea}' +
    '.add-deck-cancel:hover{background:#eef5ff}' +
    '.gram-add{margin:.15rem 0 1rem}' +
    '.lesson-progress{background:#fffaf0;border:2px solid #1c2742;border-radius:16px;padding:.75rem .95rem;' +
    'margin:0 0 1rem;box-shadow:0 4px 0 rgba(28,39,66,.12);font-family:ui-rounded,"SF Pro Rounded",' +
    '"Arial Rounded MT Bold","Trebuchet MS",system-ui,sans-serif}' +
    '.lesson-progress .lp-head{display:flex;justify-content:space-between;align-items:center;gap:.5rem;flex-wrap:wrap;' +
    'font-size:.76rem;font-weight:800;color:#1c2742;text-transform:uppercase;letter-spacing:.06em}' +
    '.lesson-progress .lp-state{font-size:.64rem;border:1.5px solid #1c2742;border-radius:999px;padding:.08rem .55rem;' +
    'background:#fff;color:#4d5b73;letter-spacing:.02em}' +
    '.lesson-progress .lp-state.doing{background:#fff6d6;color:#5b4300;border-color:#e3bf57}' +
    '.lesson-progress .lp-state.done{background:#e7f8ee;color:#0e6a43;border-color:#1e9e63}' +
    '.lesson-progress .lp-bar{height:10px;border-radius:999px;background:#edf1f8;border:1.5px solid #d7e1f2;' +
    'overflow:hidden;margin:.45rem 0 .35rem}' +
    '.lesson-progress .lp-bar i{display:block;height:100%;background:repeating-linear-gradient(115deg,#ffd95a 0 10px,#ffc93c 10px 20px);border-radius:999px}' +
    '.lesson-progress .lp-meta{font-size:.78rem;font-weight:600;color:#5c6470;display:flex;gap:.35rem .8rem;flex-wrap:wrap}' +
    '.lesson-progress .lp-meta a{color:#16357a;font-weight:800;text-decoration:none}' +
    '.lesson-progress .lp-meta a:hover{text-decoration:underline}';

  function initLessonPage() {
    if (typeof document === 'undefined') return;
    var lesson = lessonFile();
    var active = null;

    var st = document.createElement('style');
    st.textContent = STYLE;
    document.head.appendChild(st);

    var progBox = null;
    function renderLessonProgress() {
      var main = document.querySelector('main');
      if (!main) return;
      if (!progBox) {
        progBox = document.createElement('div');
        progBox.id = 'srs-lesson-progress';
        progBox.className = 'lesson-progress';
        main.insertBefore(progBox, main.firstChild);
      }
      var doc = load();
      var total = document.querySelectorAll('.exo').length;
      var lp = lessonProgress(doc, lesson, total);
      var label = lp.status === 'done' ? 'Leçon terminée' : lp.status === 'doing' ? 'En cours' : 'Pas commencée';
      var pct = total ? Math.round(100 * Math.min(lp.done, total) / total) : (lp.status === 'done' ? 100 : 0);
      progBox.innerHTML = '';
      var head = document.createElement('div'); head.className = 'lp-head';
      var title = document.createElement('span'); title.textContent = 'Progression de la leçon';
      var state = document.createElement('span'); state.className = 'lp-state' + (lp.status === 'new' ? '' : ' ' + lp.status);
      state.textContent = label;
      head.appendChild(title); head.appendChild(state); progBox.appendChild(head);
      var bar = document.createElement('div'); bar.className = 'lp-bar';
      var fill = document.createElement('i'); fill.style.width = pct + '%'; bar.appendChild(fill); progBox.appendChild(bar);
      var meta = document.createElement('div'); meta.className = 'lp-meta';
      var m1 = document.createElement('span'); m1.textContent = lp.done + '/' + lp.total + ' exercice' + (lp.total > 1 ? 's' : '') + ' terminé' + (lp.done > 1 ? 's' : '');
      var m2 = document.createElement('span'); m2.textContent = lp.cards + ' carte' + (lp.cards > 1 ? 's' : '') + ' en révision';
      var link = document.createElement('a'); link.href = 'progres.html'; link.textContent = 'Mes progrès →';
      meta.appendChild(m1); meta.appendChild(m2); meta.appendChild(link); progBox.appendChild(meta);
    }

    function trackLessonVisit() {
      var sections = Array.prototype.slice.call(document.querySelectorAll('main section[id]'));
      if (!sections.length) return;
      var labels = {};
      Array.prototype.forEach.call(document.querySelectorAll('.sidepanel a[href^="#"]'), function (a) {
        var id = a.getAttribute('href').slice(1);
        if (labels[id] == null) labels[id] = a.textContent.replace(/\s+/g, ' ').trim();
      });
      var lastId = '', lastSave = 0;
      var titleEl = document.querySelector('header h1');
      var title = titleEl ? titleEl.textContent.replace(/\s+/g, ' ').trim() : lesson;
      function saveSection(sec, force) {
        if (!sec) return;
        var t = now();
        if (!force && sec.id === lastId && t - lastSave < 15000) return;
        saveLastVisit({ f: lesson, t: title, s: sec.id, sl: labels[sec.id] || sec.id, ts: t });
        lastId = sec.id; lastSave = t;
      }
      function sectionFromHash() {
        var h = location.hash && location.hash.slice(1);
        if (!h) return null;
        var el = document.getElementById(h);
        if (!el) return null;
        var s = el.closest ? el.closest('section[id]') : null;
        return s;
      }
      function currentSection() {
        var hs = sectionFromHash();
        if (hs) return hs;
        if ((window.scrollY || 0) < 40) return sections[0];
        var cur = sections[0];
        for (var i = 0; i < sections.length; i++) {
          var r = sections[i].getBoundingClientRect();
          if (r.top <= 140) cur = sections[i];
        }
        return cur;
      }
      saveSection(currentSection(), true);
      var ticking = false;
      function onScroll() {
        if (ticking) return; ticking = true;
        var run = function () { ticking = false; saveSection(currentSection(), false); };
        if (window.requestAnimationFrame) window.requestAnimationFrame(run); else setTimeout(run, 100);
      }
      window.addEventListener('scroll', onScroll, { passive: true });
      window.addEventListener('hashchange', function () { saveSection(sectionFromHash() || currentSection(), true); });
      Array.prototype.forEach.call(document.querySelectorAll('.sidepanel a[href^="#"]'), function (a) {
        a.addEventListener('click', function () {
          var s = sectionFromHash() || document.getElementById(a.getAttribute('href').slice(1));
          if (s && !/^SECTION$/i.test(s.tagName) && s.closest) s = s.closest('section[id]') || s;
          saveSection(s, true);
        });
      });
      window.addEventListener('pagehide', function () { saveSection(currentSection(), true); });
      document.addEventListener('visibilitychange', function () {
        if (document.visibilityState === 'hidden') saveSection(currentSection(), true);
      });
    }

    function addToDeck(list) {
      var doc = load();
      var added = registerItems(doc, lesson, list);
      save(doc);
      renderLessonProgress();
      return added;
    }

    function inDeck(key) {
      return !!load().items[itemKey(lesson, key)];
    }

    function kindOf(blk) {
      var sec = sectionOf(blk);
      if (sec === 'grammaire') return 'point(s) de grammaire';
      return sec === 'expressions' ? 'expression(s)' : 'mot(s)';
    }

    function remainingIn(blk) {
      return collectFromRoot(blk).filter(function (it) { return !inDeck(it.key); }).length;
    }

    function refreshLabel(blk, btn) {
      if (active && active.blk === blk) return;
      var n = remainingIn(blk);
      if (n === 0) {
        btn.textContent = 'Déjà dans vos révisions';
        btn.disabled = true;
      } else {
        btn.textContent = '+ Ajouter ces ' + n + ' ' + kindOf(blk) + ' à mes révisions';
        btn.disabled = false;
      }
    }

    function exitSelect() {
      if (!active) return;
      var a = active;
      active = null;
      a.rows.forEach(function (r) { if (r.cb.parentNode) r.cb.parentNode.removeChild(r.cb); });
      if (a.cancelBtn.parentNode) a.cancelBtn.parentNode.removeChild(a.cancelBtn);
      refreshLabel(a.blk, a.btn);
    }

    function enterSelect(blk, btn) {
      exitSelect();
      var pairs = elementsOfRoot(blk);
      if (!pairs.length) return;
      var rows = [];
      pairs.forEach(function (p) {
        var exists = inDeck(p.item.key);
        var cb = document.createElement('input');
        cb.type = 'checkbox';
        cb.className = 'pick';
        cb.checked = true;
        cb.setAttribute('aria-label', p.item.term);
        if (exists) { cb.disabled = true; cb.title = 'Déjà dans vos révisions'; }
        rows.push({ cb: cb, item: p.item });
        p.target.insertBefore(cb, p.target.firstChild);
      });

      var cancelBtn = document.createElement('button');
      cancelBtn.type = 'button';
      cancelBtn.className = 'add-deck-cancel';
      cancelBtn.textContent = 'Annuler';
      cancelBtn.addEventListener('click', function () { exitSelect(); });

      function update() {
        var n = rows.filter(function (r) { return r.cb.checked && !r.cb.disabled; }).length;
        btn.textContent = 'Ajouter la sélection (' + n + ')';
        btn.disabled = n === 0;
      }
      function confirm() {
        var list = rows.filter(function (r) { return r.cb.checked && !r.cb.disabled; })
          .map(function (r) { return r.item; });
        var added = addToDeck(list);
        var rem = remainingIn(blk);
        exitSelect();
        if (rem === 0) {
          btn.textContent = '+' + added + ' carte(s) ajoutée(s) — bonne révision !';
          btn.disabled = true;
        }
      }
      rows.forEach(function (r) { r.cb.addEventListener('change', update); });

      active = { blk: blk, btn: btn, rows: rows, cancelBtn: cancelBtn, update: update, confirm: confirm };
      btn.parentNode.insertBefore(cancelBtn, btn.nextSibling);
      update();
    }

    document.addEventListener('click', function (e) {
      var btn = e.target && e.target.closest ? e.target.closest('.say') : null;
      if (!btn) return;
      var it = itemFromButton(btn);
      if (!it) return;
      addToDeck([it]);
      var blk = btn.closest('[data-lv]');
      if (!blk) return;
      if (active && active.blk === blk) {
        active.rows.forEach(function (r) {
          if (r.item.key === it.key && !r.cb.disabled) {
            r.cb.disabled = true;
            r.cb.title = 'Déjà dans vos révisions';
          }
        });
        active.update();
      } else {
        var bulk = blk.querySelector('.add-deck');
        if (bulk) refreshLabel(blk, bulk);
      }
    });

    document.addEventListener('keydown', function (e) {
      if (e.key === 'Escape') exitSelect();
    });

    function injectAddButtons() {
      Array.prototype.forEach.call(
        document.querySelectorAll('#vocabulaire [data-lv], #expressions [data-lv], #grammaire [data-lv]'),
        function (blk) {
          if (blk.hidden) return;
          if (!collectFromRoot(blk).length) return;
          var gram = sectionOf(blk) === 'grammaire';
          var holder;
          if (gram) {
            holder = blk.querySelector('.gram-add');
            if (!holder) {
              holder = document.createElement('div');
              holder.className = 'gram-add';
              blk.insertBefore(holder, blk.firstChild);
            }
          } else {
            holder = blk.querySelector('.lead');
            if (!holder) return;
          }
          if (holder.querySelector('.add-deck')) { refreshLabel(blk, holder.querySelector('.add-deck')); return; }
          var b = document.createElement('button');
          b.type = 'button';
          b.className = 'add-deck';
          b.addEventListener('click', function () {
            if (active && active.blk === blk) active.confirm();
            else enterSelect(blk, b);
          });
          if (!gram) holder.appendChild(document.createTextNode(' '));
          holder.appendChild(b);
          refreshLabel(blk, b);
        });
    }
    injectAddButtons();
    document.addEventListener('change', function (e) {
      if (e.target && e.target.name === 'niveau') {
        exitSelect();
        setTimeout(injectAddButtons, 0);
      }
    });

    renderLessonProgress();
    trackLessonVisit();
    renderAccountChip();
    if (typeof window !== 'undefined') {
      window.addEventListener('focus', function () {
        renderAccountChip();
        renderLessonProgress();
        if (auth()) runSync(load(), null);
      });
    }

    document.addEventListener('exo-graded', function (e) {
      var d = e.detail || {};
      var doc = load();
      var t = now();
      var entry = { t: t, k: 'exo', lesson: lesson, id: d.id, score: d.score, total: d.total };
      if (d.answered != null) entry.answered = d.answered;
      if (d.almost) entry.almost = d.almost;
      if (d.first != null) entry.first = d.first;
      if (d.firstAlmost) entry.firstAlmost = d.firstAlmost;
      if (d.round) entry.round = d.round;
      if (d.revealed != null) entry.revealed = d.revealed;
      recordActivity(doc, entry);
      recordExo(doc, lesson, d.id, { t: t, score: d.score, total: d.total, almost: d.almost, answered: d.answered,
        first: d.first, firstAlmost: d.firstAlmost, revealed: d.revealed, round: d.round });
      save(doc);
      renderLessonProgress();
    });
  }

  if (typeof document !== 'undefined' && /^lecon-/.test(lessonFile())) {
    if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', initLessonPage);
    else initLessonPage();
  }
  if (typeof document !== 'undefined') {
    var syncWidgetBooted = false;
    function bootSyncWidget() {
      if (syncWidgetBooted) return;
      syncWidgetBooted = true;
      renderAccountChip();
      document.addEventListener('i18n-change', function () { renderAccountChip(); });
      var s = session();
      if (s && s.token && (!s.touched || now() - s.touched > 3600000)) {
        renewSession(function () { renderAccountChip(); });
      }
    }
    if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', bootSyncWidget);
    else bootSyncWidget();
  }

  return {
    KEY: KEY,
    load: load, save: save, emptyDoc: emptyDoc, reset: reset,
    newItem: newItem, grade: grade,
    itemKey: itemKey, registerItems: registerItems,
    privLessonId: privLessonId, isPrivLesson: isPrivLesson, safeUrl: safeUrl,
    privateLessons: privateLessons, savePrivateLesson: savePrivateLesson,
    deletePrivateLesson: deletePrivateLesson, privateCards: privateCards,
    parseCardLines: parseCardLines, addPrivateCards: addPrivateCards, removeItem: removeItem, recordActivity: recordActivity,
    mastery: mastery, hasProgress: hasProgress, MASTERY_LABELS: MASTERY_LABELS,
    lessonProgress: lessonProgress, lastVisit: lastVisit, saveLastVisit: saveLastVisit,
    dailyQuests: dailyQuests, markQuestComplete: markQuestComplete, dateKey: dateKey, gameReview: gameReview,
    exoKey: exoKey, recordExo: recordExo, backfillExo: backfillExo, MAX_EXO: MAX_EXO, EXO_SESSION: EXO_SESSION,
    dueItems: dueItems, stats: stats, streak: streak, merge: merge,
    exportJSON: exportJSON, importJSON: importJSON,
    config: config, session: session, setSession: setSession, setAppSession: setAppSession,
    clearSession: clearSession, auth: auth, decodeJwt: decodeJwt, pull: pull, syncNow: syncNow,
    renewSession: renewSession, signOut: signOut, handleCredential: handleCredential,
    lastSync: lastSync, mountGoogleButton: mountGoogleButton, renderAccountChip: renderAccountChip,
    itemFromButton: itemFromButton, elementsOfRoot: elementsOfRoot,
    collectFromRoot: collectFromRoot, collectFromDom: collectFromDom,
    initLessonPage: initLessonPage
  };
}));
