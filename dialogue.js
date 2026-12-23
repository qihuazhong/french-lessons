/* Dialogue audio: lecture du dialogue (officiel) ou d'une réplique,
   boucle, vitesse, mode récitation (masquer les répliques d'un rôle)
   et mode jeu de rôle / shadowing (pauses guidées pour parler).
   S'active sur tout élément .dlg contenant un <audio id="...">. */
(function () {
  'use strict';

  function init() {
    var root = document.getElementById('dlg');
    if (!root) return;
    var audio = document.getElementById('dlgAudio');
    if (!audio) return;

    var items = Array.prototype.slice.call(root.querySelectorAll('.dlg-item')).map(function (li) {
      var btn = li.querySelector('.dlg-line');
      var whoEl = li.querySelector('.dlg-who');
      return {
        el: li,
        btn: btn,
        speaker: li.getAttribute('data-speaker') || '',
        who: whoEl ? whoEl.textContent.replace(/\s+/g, ' ').trim() : '',
        didascalie: li.hasAttribute('data-didascalie'),
        start: parseFloat(li.getAttribute('data-start')),
        end: parseFloat(li.getAttribute('data-end'))
      };
    }).filter(function (l) {
      return l.btn && isFinite(l.start) && isFinite(l.end);
    });
    if (!items.length) return;

    var fullStart = parseFloat(root.getAttribute('data-start'));
    var fullEnd = parseFloat(root.getAttribute('data-end'));
    if (!isFinite(fullStart)) fullStart = 0;

    var playBtn = document.getElementById('dlgPlay');
    var playLbl = document.getElementById('dlgPlayLbl');
    var seek = document.getElementById('dlgSeek');
    var timeEl = document.getElementById('dlgTime');
    var rateBtn = document.getElementById('dlgRate');
    var loopBtn = document.getElementById('dlgLoop');
    var hideBtns = Array.prototype.slice.call(root.querySelectorAll('.dlg-hide'));
    var showAll = document.getElementById('dlgShowAll');
    var errorEl = document.getElementById('dlgError');

    var mode = null;          // 'line' | 'full' | null
    var activeIdx = -1;       // line being played / last line clicked
    var shownIdx = -1;        // row currently highlighted
    var loop = false;
    var rates = [1, 0.85, 0.7];
    var rateLabels = ['1×', '0,85×', '0,7×'];
    var rateIdx = 0;
    var hiddenRoles = {};
    var pendingSeek = null;
    var pendingPlay = false;
    var seekBusy = false;

    function fullEndTime() {
      if (isFinite(fullEnd) && fullEnd > 0) return fullEnd;
      return isFinite(audio.duration) && audio.duration > 0 ? audio.duration : 0;
    }

    function fmt(sec) {
      if (!isFinite(sec) || sec < 0) return '0:00';
      var t = Math.floor(sec);
      var m = Math.floor(t / 60);
      var s = t % 60;
      return m + ':' + (s < 10 ? '0' + s : s);
    }

    function updateTime() {
      var dur = isFinite(audio.duration) && audio.duration > 0 ? audio.duration : fullEndTime();
      if (timeEl) timeEl.textContent = fmt(audio.currentTime) + ' / ' + fmt(dur || 0);
      if (seek && !seekBusy && dur > 0) {
        seek.value = Math.round(1000 * audio.currentTime / dur);
      }
    }

    function highlight(idx) {
      if (idx === shownIdx) return;
      if (shownIdx >= 0 && items[shownIdx]) items[shownIdx].el.classList.remove('playing');
      shownIdx = idx;
      if (idx >= 0 && items[idx]) items[idx].el.classList.add('playing');
    }

    function showError() {
      if (errorEl) errorEl.hidden = false;
    }

    function applyPending() {
      if (pendingSeek == null) return;
      var t = pendingSeek;
      pendingSeek = null;
      try { audio.currentTime = t; } catch (e) {}
      if (pendingPlay) {
        pendingPlay = false;
        var p = audio.play();
        if (p && p.catch) p.catch(showError);
      }
      updateTime();
    }

    function startAt(t, autoplay) {
      if (audio.readyState >= 1) {
        try { audio.currentTime = t; } catch (e) {}
        if (autoplay) {
          var p = audio.play();
          if (p && p.catch) p.catch(showError);
        }
        updateTime();
      } else {
        pendingSeek = t;
        pendingPlay = !!autoplay;
        if (audio.networkState === 0) audio.load();
      }
    }

    function playLine(i) {
      var l = items[i];
      if (!l) return;
      if (mode === 'line' && activeIdx === i && !audio.paused) {
        audio.pause();
        return;
      }
      mode = 'line';
      activeIdx = i;
      highlight(i);
      startAt(l.start, true);
    }

    items.forEach(function (l, i) {
      l.btn.addEventListener('click', function () {
        if (rpState && rpState.running) return;
        playLine(i);
      });
    });

    var ticker = null;
    function startTicker() {
      if (!ticker) ticker = setInterval(onTime, 60);
    }
    function stopTicker() {
      if (ticker) { clearInterval(ticker); ticker = null; }
    }

    function onTime() {
      var t = audio.currentTime;
      updateTime();

      if (rpState && rpState.running) {
        if (rpState.phase === 'listen' || rpState.phase === 'model') {
          var rl = items[rpState.idx];
          if (rl) {
            var span = Math.max(0.01, rl.end - rl.start);
            rpSetBar(Math.max(0, Math.min(100, 100 * (t - rl.start) / span)));
            if (t >= rl.end - 0.01) rpAudioLineDone();
          }
        }
        return;
      }

      if (mode === 'line') {
        var l = items[activeIdx];
        if (l && t >= l.end) {
          if (loop) {
            try { audio.currentTime = l.start; } catch (e) {}
            return;
          }
          audio.pause();
          try { audio.currentTime = l.end; } catch (e) {}
          updateTime();
        }
        return;
      }

      if (mode === 'full') {
        var endT = fullEndTime();
        if (endT > 0 && t >= endT) {
          if (loop) {
            try { audio.currentTime = fullStart; } catch (e) {}
            var pr = audio.play();
            if (pr && pr.catch) pr.catch(showError);
            return;
          }
          audio.pause();
          try { audio.currentTime = endT; } catch (e) {}
          updateTime();
          return;
        }
        var found = -1;
        for (var i = 0; i < items.length; i++) {
          if (t >= items[i].start && t <= items[i].end) { found = i; break; }
        }
        highlight(found);
      }
    }

    audio.addEventListener('loadedmetadata', function () {
      applyPending();
      updateTime();
    });
    audio.addEventListener('durationchange', updateTime);
    audio.addEventListener('timeupdate', onTime);
    audio.addEventListener('play', function () {
      root.classList.add('is-playing');
      startTicker();
    });
    audio.addEventListener('pause', function () {
      root.classList.remove('is-playing');
      if (rpState && rpState.running && rpState.idx >= 0) highlight(rpState.idx);
      else highlight(-1);
      stopTicker();
    });
    audio.addEventListener('ended', function () {
      root.classList.remove('is-playing');
      if (rpState && rpState.running) {
        if (rpState.phase === 'listen' || rpState.phase === 'model') rpAudioLineDone();
        return;
      }
      highlight(-1);
      stopTicker();
    });
    audio.addEventListener('error', showError);

    if (playBtn) {
      playBtn.addEventListener('click', function () {
        if (rpState && rpState.running) rpClose();
        if (!audio.paused) {
          audio.pause();
          return;
        }
        var endT = fullEndTime();
        var restart = mode !== 'full' || audio.currentTime < fullStart ||
          (endT > 0 && audio.currentTime >= endT - 0.05);
        mode = 'full';
        activeIdx = -1;
        if (restart) {
          highlight(-1);
          startAt(fullStart, true);
        } else {
          var p = audio.play();
          if (p && p.catch) p.catch(showError);
        }
      });
    }

    if (playLbl) playLbl.textContent = 'Écouter le dialogue';

    if (seek) {
      seek.addEventListener('pointerdown', function () { seekBusy = true; });
      window.addEventListener('pointerup', function () { seekBusy = false; });
      window.addEventListener('pointercancel', function () { seekBusy = false; });
      seek.addEventListener('input', function () {
        if (rpState && rpState.running) rpClose();
        mode = 'full';
        activeIdx = -1;
        highlight(-1);
        var dur = isFinite(audio.duration) && audio.duration > 0 ? audio.duration : fullEndTime();
        if (dur > 0) {
          var t = dur * (parseInt(seek.value, 10) / 1000);
          if (audio.readyState >= 1) {
            try { audio.currentTime = t; } catch (e) {}
          } else {
            pendingSeek = t;
            if (audio.networkState === 0) audio.load();
          }
          updateTime();
        }
      });
    }

    if (rateBtn) {
      rateBtn.addEventListener('click', function () {
        rateIdx = (rateIdx + 1) % rates.length;
        audio.playbackRate = rates[rateIdx];
        rateBtn.textContent = rateLabels[rateIdx];
        rateBtn.setAttribute('aria-label', 'Vitesse de lecture : ' + rateLabels[rateIdx]);
      });
    }

    if (loopBtn) {
      loopBtn.addEventListener('click', function () {
        loop = !loop;
        loopBtn.setAttribute('aria-pressed', loop ? 'true' : 'false');
      });
    }

    function refreshMask() {
      items.forEach(function (l) {
        if (l.didascalie) {
          l.el.classList.remove('masked');
          return;
        }
        l.el.classList.toggle('masked', !!hiddenRoles[l.speaker]);
      });
      var any = Object.keys(hiddenRoles).some(function (k) { return hiddenRoles[k]; });
      if (showAll) showAll.hidden = !any;
      hideBtns.forEach(function (b) {
        var r = b.getAttribute('data-hide');
        b.setAttribute('aria-pressed', hiddenRoles[r] ? 'true' : 'false');
      });
    }

    hideBtns.forEach(function (b) {
      b.addEventListener('click', function () {
        var r = b.getAttribute('data-hide');
        hiddenRoles[r] = !hiddenRoles[r];
        refreshMask();
      });
    });
    if (showAll) {
      showAll.addEventListener('click', function () {
        hiddenRoles = {};
        refreshMask();
      });
    }

    // ---- Jeu de rôle & shadowing ------------------------------------------
    // Guided speaking practice layered on the same audio and transcript:
    //  - Jeu de rôle : the learner picks a speaker; partner lines play from the
    //    audio, the learner's lines are masked and get a timed speaking pause;
    //  - Shadowing : each line plays, then a timed pause to repeat it.
    // Completions are stored locally under fr-dialogue-roleplay-v1.
    var RP_KEY = 'fr-dialogue-roleplay-v1';
    var rpState = {
      running: false, phase: 'idle', mode: 'role', role: null, idx: -1,
      paused: false, until: 0, remain: 0, speakTotal: 0, spoken: 0, turns: 0,
      timer: null
    };
    var rpRoleOrder = [];
    var rpRoleLabels = {};
    items.forEach(function (l) {
      if (l.didascalie) return;
      if (!rpRoleLabels[l.speaker]) {
        rpRoleLabels[l.speaker] = l.who || l.speaker;
        rpRoleOrder.push(l.speaker);
      }
    });
    var rpSetupMode = 'role';
    var rpSetupRole = rpRoleOrder[1] || rpRoleOrder[0] || null;

    function rpNow() { return Date.now(); }
    function rpPageKey() {
      try {
        var p = location.pathname.split('/').pop();
        return p || 'dialogue';
      } catch (e) { return 'dialogue'; }
    }
    function rpLoadStore() {
      try {
        var s = JSON.parse(localStorage.getItem(RP_KEY) || '{}');
        return s && typeof s === 'object' ? s : {};
      } catch (e) { return {}; }
    }
    function rpPageRecords() {
      var all = rpLoadStore();
      var p = all[rpPageKey()];
      return p && typeof p === 'object' ? p : {};
    }
    function rpRecordFor(rm, role) {
      var p = rpPageRecords();
      return p[rm === 'shadow' ? 'shadow' : role] || null;
    }
    function rpRecordDone(rm, role, spoken) {
      var all = rpLoadStore();
      var key = rpPageKey();
      var p = all[key] && typeof all[key] === 'object' ? all[key] : (all[key] = {});
      var id = rm === 'shadow' ? 'shadow' : role;
      var rec = p[id] && typeof p[id] === 'object' ? p[id] : { count: 0, lines: 0, last: 0 };
      rec.count = (rec.count || 0) + 1;
      rec.lines = spoken;
      rec.last = rpNow();
      p[id] = rec;
      try { localStorage.setItem(RP_KEY, JSON.stringify(all)); } catch (e) {}
      try {
        document.dispatchEvent(new CustomEvent('dialogue-roleplay-complete', {
          detail: { lesson: key, mode: rm, role: rm === 'shadow' ? null : role, lines: spoken }
        }));
      } catch (e) {}
    }
    function rpRememberPrefs() {
      try {
        var all = rpLoadStore();
        all.prefs = { mode: rpSetupMode, role: rpSetupRole };
        localStorage.setItem(RP_KEY, JSON.stringify(all));
      } catch (e) {}
    }
    try {
      var rpPrefs = rpLoadStore().prefs;
      if (rpPrefs && (rpPrefs.mode === 'role' || rpPrefs.mode === 'shadow')) rpSetupMode = rpPrefs.mode;
      if (rpPrefs && rpPrefs.role && rpRoleLabels[rpPrefs.role]) rpSetupRole = rpPrefs.role;
    } catch (e) {}

    var RP_STYLE = [
      '.dlg-rp{margin:.65rem 0 .2rem}',
      '#dlgRp [hidden]{display:none !important}',
      '.rp-bar{display:flex;flex-wrap:wrap;align-items:center;gap:.5rem}',
      '.rp-toggle{white-space:normal}',
      '.rp-toggle[aria-expanded="true"]{background:var(--bleu);color:#fff;border-color:var(--encre)}',
      '.rp-note{font-size:.73rem;font-weight:700;color:var(--gris)}',
      '.rp-panel{margin-top:.6rem;background:#fff;border:2px solid var(--encre);border-radius:14px;padding:.8rem .9rem;box-shadow:0 3px 0 rgba(28,39,66,.12)}',
      '.rp-row{display:flex;flex-wrap:wrap;align-items:center;gap:.4rem;margin:.35rem 0}',
      '.rp-label{font-family:var(--round);font-size:.67rem;font-weight:800;text-transform:uppercase;letter-spacing:.07em;color:var(--gris);min-width:3.9rem}',
      '.rp-opt{font:inherit;font-family:var(--round);font-size:.78rem;font-weight:800;color:var(--encre);background:#fff;border:2px solid var(--encre);border-radius:10px;padding:.26rem .62rem;cursor:pointer;box-shadow:0 2px 0 #c8d4ea;line-height:1.35}',
      '.rp-opt:hover{background:#eef5ff}',
      '.rp-opt:active{transform:translateY(1px);box-shadow:0 1px 0 #c8d4ea}',
      '.rp-opt[aria-pressed="true"]{background:var(--bleu);color:#fff;box-shadow:0 2px 0 #0b214f}',
      '.rp-opt[aria-pressed="true"]:hover{background:#102a63}',
      '.rp-help{margin:.4rem 0 .55rem;font-size:.78rem;line-height:1.45;color:var(--gris)}',
      '.rp-actions{display:flex;flex-wrap:wrap;align-items:center;gap:.45rem}',
      '.rp-start{font:inherit;font-family:var(--round);font-size:.84rem;font-weight:800;color:var(--encre);background:var(--jaune);border:2px solid var(--encre);border-radius:12px;padding:.38rem .85rem;cursor:pointer;box-shadow:0 4px 0 var(--jaune-fonce)}',
      '.rp-start:hover{background:#ffd75e;transform:translateY(-1px);box-shadow:0 5px 0 var(--jaune-fonce)}',
      '.rp-start:active{transform:translateY(2px);box-shadow:0 1px 0 var(--jaune-fonce)}',
      '.rp-link{font:inherit;font-size:.76rem;font-weight:700;color:var(--bleu);background:none;border:none;padding:.2rem .3rem;cursor:pointer;text-decoration:underline}',
      '.rp-link:hover{color:#102a63}',
      '.rp-link[aria-pressed="true"]{color:var(--encre)}',
      '.rp-done-note{margin:.5rem 0 0;font-size:.73rem;font-weight:700;color:var(--gris)}',
      '.rp-run-head{display:flex;align-items:center;gap:.5rem;flex-wrap:wrap;margin-bottom:.45rem}',
      '.rp-badge{font-family:var(--round);font-size:.66rem;font-weight:800;background:var(--encre);color:#fff;border-radius:999px;padding:.12rem .55rem;white-space:nowrap}',
      '.rp-progress{font-size:.73rem;font-weight:700;color:var(--gris);margin-right:auto;white-space:nowrap}',
      '.rp-prompt{display:flex;justify-content:space-between;align-items:baseline;gap:.5rem;font-family:var(--round);font-weight:800;font-size:.92rem;color:var(--encre)}',
      '.rp-count{font-size:.76rem;font-weight:800;color:var(--violet);font-variant-numeric:tabular-nums;white-space:nowrap}',
      '.rp-bar-track{height:9px;border-radius:999px;background:#edf1f8;border:1.5px solid #d7e1f2;overflow:hidden;margin:.35rem 0 .55rem}',
      '.rp-bar-track i{display:block;height:100%;width:0%;background:repeating-linear-gradient(115deg,#ffd95a 0 9px,#ffc93c 9px 18px);transition:width .1s linear}',
      '.rp-run.is-listen .rp-bar-track i{background:repeating-linear-gradient(115deg,#9cc4ff 0 9px,#5b8def 9px 18px)}',
      '.rp-run.is-speak .rp-prompt{color:var(--violet)}',
      '.rp-run.is-speak .rp-count{color:var(--bleu)}',
      '.rp-done-title{font-family:var(--round);font-weight:800;font-size:1rem;color:var(--encre)}',
      '.rp-done-txt{margin:.3rem 0 .65rem;font-size:.84rem;line-height:1.45;color:#4d5b73}',
      '.dlg-item.rp-current .dlg-line{border-color:var(--encre);background:#fff4d6;border-left-color:var(--jaune-fonce);box-shadow:0 3px 0 #e5c368;transform:none}',
      '.dlg-item.rp-current .dlg-line:hover{transform:none}',
      '.dlg-item.rp-masked.rp-current .dlg-line{background:repeating-linear-gradient(135deg,#f7f9fd,#f7f9fd 8px,#eef3fb 8px,#eef3fb 16px);border-color:var(--violet);border-left-color:var(--violet);box-shadow:0 3px 0 #d8c9f0}',
      '.rp-mask{display:none;font-family:var(--round);font-weight:800;font-size:.86rem;color:var(--violet)}',
      '.dlg-item.rp-masked:not(.rp-peek) .dlg-text{display:none}',
      '.dlg-item.rp-masked:not(.rp-peek) .rp-mask{display:inline}',
      '.dlg-item.rp-masked.rp-peek .dlg-line{border-left-color:var(--violet)}',
      '.dlg-item.rp-masked.rp-hearing .dlg-text{display:inline;visibility:visible;font-weight:600}',
      '.dlg-item.rp-masked.rp-hearing .rp-mask{display:none}',
      '.dlg-item.rp-masked.rp-hearing .dlg-line{background:#eef5ff;border-left-color:var(--violet)}',
      '@media (max-width:540px){.rp-panel{padding:.7rem .6rem}.rp-label{min-width:100%}.rp-run-head{display:grid;grid-template-columns:1fr auto;gap:.3rem .5rem;align-items:center}.rp-badge{grid-column:1;grid-row:1;justify-self:start;font-size:.62rem}.rp-progress{grid-column:2;grid-row:1;margin-right:0;text-align:right;font-size:.68rem}.rp-pause{grid-column:1;grid-row:2;justify-self:start}.rp-stop{grid-column:2;grid-row:2;justify-self:end}.rp-link{display:inline-flex;align-items:center;min-height:38px;padding:.35rem .45rem}.rp-prompt{font-size:.86rem}.rp-help{font-size:.77rem}.rp-actions{gap:.45rem}.rp-actions .rp-opt,.rp-actions .rp-start{min-height:40px;padding:.35rem .62rem;font-size:.79rem}.rp-toggle{min-height:40px}}'
    ].join('');
    function rpEl(tag, cls, text) {
      var n = document.createElement(tag);
      if (cls) n.className = cls;
      if (text != null) n.textContent = text;
      return n;
    }
    if (!document.getElementById('dlgRpStyle')) {
      var rpStyleEl = document.createElement('style');
      rpStyleEl.id = 'dlgRpStyle';
      rpStyleEl.textContent = RP_STYLE;
      document.head.appendChild(rpStyleEl);
    }
    items.forEach(function (l) {
      if (l.didascalie || !l.btn || l.btn.querySelector('.rp-mask')) return;
      var maskSpan = document.createElement('span');
      maskSpan.className = 'rp-mask';
      maskSpan.setAttribute('aria-hidden', 'true');
      maskSpan.textContent = '🎤 À vous de jouer';
      l.btn.appendChild(maskSpan);
    });

    var rpRoot = rpEl('div', 'dlg-rp'); rpRoot.id = 'dlgRp';
    var rpBar = rpEl('div', 'rp-bar');
    var rpToggle = rpEl('button', 'dlg-chip rp-toggle', '🎭 Jeu de rôle & shadowing');
    rpToggle.type = 'button'; rpToggle.id = 'dlgRpToggle';
    rpToggle.setAttribute('aria-expanded', 'false');
    rpToggle.setAttribute('aria-controls', 'dlgRpPanel');
    var rpNote = rpEl('span', 'rp-note'); rpNote.id = 'dlgRpNote';
    rpBar.appendChild(rpToggle); rpBar.appendChild(rpNote); rpRoot.appendChild(rpBar);

    var rpPanel = rpEl('div', 'rp-panel'); rpPanel.id = 'dlgRpPanel'; rpPanel.hidden = true;
    rpRoot.appendChild(rpPanel);

    var rpSetupEl = rpEl('div', 'rp-setup'); rpSetupEl.id = 'dlgRpSetup';
    var rpModeRow = rpEl('div', 'rp-row');
    rpModeRow.appendChild(rpEl('span', 'rp-label', 'Mode'));
    var rpModeRoleBtn = rpEl('button', 'rp-opt', 'Jeu de rôle');
    rpModeRoleBtn.type = 'button'; rpModeRoleBtn.id = 'dlgRpModeRole';
    var rpModeShadowBtn = rpEl('button', 'rp-opt', 'Shadowing (écho)');
    rpModeShadowBtn.type = 'button'; rpModeShadowBtn.id = 'dlgRpModeShadow';
    rpModeRow.appendChild(rpModeRoleBtn); rpModeRow.appendChild(rpModeShadowBtn);
    rpSetupEl.appendChild(rpModeRow);

    var rpRoleRow = rpEl('div', 'rp-row'); rpRoleRow.id = 'dlgRpRoleRow';
    rpRoleRow.appendChild(rpEl('span', 'rp-label', 'Je joue'));
    var rpRoleBtns = {};
    rpRoleOrder.forEach(function (sp) {
      var b = rpEl('button', 'rp-opt', rpRoleLabels[sp]);
      b.type = 'button';
      b.setAttribute('data-rp-role', sp);
      b.addEventListener('click', function () {
        rpSetupRole = sp;
        rpRememberPrefs();
        rpUpdateSetup();
      });
      rpRoleBtns[sp] = b;
      rpRoleRow.appendChild(b);
    });
    rpSetupEl.appendChild(rpRoleRow);

    var rpHelpEl = rpEl('p', 'rp-help'); rpHelpEl.id = 'dlgRpHelp';
    rpSetupEl.appendChild(rpHelpEl);
    var rpSetupActions = rpEl('div', 'rp-actions');
    var rpStartBtn = rpEl('button', 'rp-start', 'Lancer le jeu de rôle');
    rpStartBtn.type = 'button'; rpStartBtn.id = 'dlgRpStart';
    var rpCancelBtn = rpEl('button', 'rp-link', 'Fermer');
    rpCancelBtn.type = 'button'; rpCancelBtn.id = 'dlgRpCancel';
    rpSetupActions.appendChild(rpStartBtn); rpSetupActions.appendChild(rpCancelBtn);
    rpSetupEl.appendChild(rpSetupActions);
    var rpDoneNote = rpEl('p', 'rp-done-note'); rpDoneNote.id = 'dlgRpDoneNote'; rpDoneNote.hidden = true;
    rpSetupEl.appendChild(rpDoneNote);
    rpPanel.appendChild(rpSetupEl);

    var rpRunEl = rpEl('div', 'rp-run'); rpRunEl.id = 'dlgRpRun'; rpRunEl.hidden = true;
    var rpRunHead = rpEl('div', 'rp-run-head');
    var rpBadge = rpEl('span', 'rp-badge'); rpBadge.id = 'dlgRpRunBadge';
    var rpProgress = rpEl('span', 'rp-progress'); rpProgress.id = 'dlgRpProgress';
    var rpPauseBtn = rpEl('button', 'rp-link rp-pause', 'Pause');
    rpPauseBtn.type = 'button'; rpPauseBtn.id = 'dlgRpPause'; rpPauseBtn.setAttribute('aria-pressed', 'false');
    var rpStopBtn = rpEl('button', 'rp-link rp-stop', 'Arrêter');
    rpStopBtn.type = 'button'; rpStopBtn.id = 'dlgRpStop';
    rpRunHead.appendChild(rpBadge); rpRunHead.appendChild(rpProgress);
    rpRunHead.appendChild(rpPauseBtn); rpRunHead.appendChild(rpStopBtn);
    rpRunEl.appendChild(rpRunHead);
    var rpPromptRow = rpEl('div', 'rp-prompt');
    var rpPrompt = rpEl('span'); rpPrompt.id = 'dlgRpPrompt'; rpPrompt.setAttribute('aria-live', 'polite');
    var rpCount = rpEl('span', 'rp-count'); rpCount.id = 'dlgRpCount';
    rpPromptRow.appendChild(rpPrompt); rpPromptRow.appendChild(rpCount);
    rpRunEl.appendChild(rpPromptRow);
    var rpTrack = rpEl('div', 'rp-bar-track');
    var rpBarFill = rpEl('i'); rpBarFill.id = 'dlgRpBar';
    rpTrack.appendChild(rpBarFill); rpRunEl.appendChild(rpTrack);
    var rpRunActions = rpEl('div', 'rp-actions');
    var rpHearBtn = rpEl('button', 'rp-opt', '🔊 Écouter le modèle');
    rpHearBtn.type = 'button'; rpHearBtn.id = 'dlgRpHear';
    var rpPeekBtn = rpEl('button', 'rp-opt', '👁 Voir la réplique');
    rpPeekBtn.type = 'button'; rpPeekBtn.id = 'dlgRpPeek'; rpPeekBtn.setAttribute('aria-pressed', 'false');
    var rpSkipBtn = rpEl('button', 'rp-opt', 'Passer →');
    rpSkipBtn.type = 'button'; rpSkipBtn.id = 'dlgRpSkip';
    rpRunActions.appendChild(rpHearBtn); rpRunActions.appendChild(rpPeekBtn); rpRunActions.appendChild(rpSkipBtn);
    rpRunEl.appendChild(rpRunActions);
    var rpHint = rpEl('p', 'rp-help'); rpHint.id = 'dlgRpHint';
    rpRunEl.appendChild(rpHint);
    rpPanel.appendChild(rpRunEl);

    var rpDoneEl = rpEl('div', 'rp-done'); rpDoneEl.id = 'dlgRpDone'; rpDoneEl.hidden = true;
    var rpDoneTitle = rpEl('div', 'rp-done-title'); rpDoneTitle.id = 'dlgRpDoneTitle';
    var rpDoneTxt = rpEl('p', 'rp-done-txt'); rpDoneTxt.id = 'dlgRpDoneTxt';
    var rpDoneActions = rpEl('div', 'rp-actions');
    var rpReplayBtn = rpEl('button', 'rp-start', 'Rejouer');
    rpReplayBtn.type = 'button'; rpReplayBtn.id = 'dlgRpReplay';
    var rpChangeBtn = rpEl('button', 'rp-opt', 'Changer de rôle');
    rpChangeBtn.type = 'button'; rpChangeBtn.id = 'dlgRpChange';
    var rpDoneCloseBtn = rpEl('button', 'rp-link', 'Fermer');
    rpDoneCloseBtn.type = 'button'; rpDoneCloseBtn.id = 'dlgRpDoneClose';
    rpDoneActions.appendChild(rpReplayBtn); rpDoneActions.appendChild(rpChangeBtn); rpDoneActions.appendChild(rpDoneCloseBtn);
    rpDoneEl.appendChild(rpDoneTitle); rpDoneEl.appendChild(rpDoneTxt); rpDoneEl.appendChild(rpDoneActions);
    rpPanel.appendChild(rpDoneEl);

    var rpAnchor = root.querySelector('.dlg-tools');
    if (rpAnchor && rpAnchor.parentNode === root) root.insertBefore(rpRoot, rpAnchor.nextSibling);
    else {
      var rpLinesEl = root.querySelector('.dlg-lines');
      if (rpLinesEl && rpLinesEl.parentNode === root) root.insertBefore(rpRoot, rpLinesEl);
      else root.appendChild(rpRoot);
    }

    function rpClearPending() { pendingSeek = null; pendingPlay = false; }
    function rpSetBar(pct) {
      rpBarFill.style.width = Math.max(0, Math.min(100, pct)) + '%';
    }
    function rpStopTimer() {
      if (rpState.timer) { clearInterval(rpState.timer); rpState.timer = null; }
    }
    function rpClearItemMarks() {
      items.forEach(function (l) {
        l.el.classList.remove('rp-current', 'rp-peek', 'rp-hearing');
      });
    }
    function rpShowStage(name) {
      rpSetupEl.hidden = name !== 'setup';
      rpRunEl.hidden = name !== 'run';
      rpDoneEl.hidden = name !== 'done';
    }
    function rpScrollTo(el) {
      if (!el || !el.scrollIntoView) return;
      try { el.scrollIntoView({ block: 'nearest' }); }
      catch (e) { try { el.scrollIntoView(); } catch (e2) {} }
    }
    function rpUpdateNote() {
      var bits = [];
      rpRoleOrder.forEach(function (sp) {
        var rec = rpRecordFor('role', sp);
        if (rec && rec.count) bits.push(rpRoleLabels[sp] + ' ✓');
      });
      var sh = rpRecordFor('shadow', null);
      if (sh && sh.count) bits.push('Shadowing ✓');
      rpNote.textContent = bits.length ? 'Déjà joué : ' + bits.join(' · ') : 'Pauses guidées pour parler';
    }
    function rpUpdateSetup() {
      rpModeRoleBtn.setAttribute('aria-pressed', rpSetupMode === 'role' ? 'true' : 'false');
      rpModeShadowBtn.setAttribute('aria-pressed', rpSetupMode === 'shadow' ? 'true' : 'false');
      rpRoleRow.hidden = rpSetupMode !== 'role';
      rpRoleOrder.forEach(function (sp) {
        var b = rpRoleBtns[sp];
        if (!b) return;
        var rec = rpRecordFor('role', sp);
        b.textContent = rpRoleLabels[sp] + (rec && rec.count ? ' ✓' : '');
        b.setAttribute('aria-pressed', rpSetupRole === sp ? 'true' : 'false');
        b.title = rec && rec.count ? 'Terminé ' + rec.count + ' fois' : '';
      });
      if (rpSetupMode === 'role') {
        rpHelpEl.textContent = 'Choisissez votre rôle : l’audio joue l’autre personnage, s’arrête à chacune de vos répliques et vous laisse le temps de parler. Votre texte est masqué (aide possible en un clic).';
        rpStartBtn.textContent = 'Lancer le jeu de rôle';
      } else {
        rpHelpEl.textContent = 'Shadowing : chaque réplique est lue, puis l’audio marque une pause pour que vous la répétiez aussitôt avec la même intonation. Le texte reste visible.';
        rpStartBtn.textContent = 'Lancer le shadowing';
      }
      var bits = [];
      rpRoleOrder.forEach(function (sp) {
        var rec = rpRecordFor('role', sp);
        if (rec && rec.count) bits.push(rpRoleLabels[sp] + ' ×' + rec.count);
      });
      var sh = rpRecordFor('shadow', null);
      if (sh && sh.count) bits.push('Shadowing ×' + sh.count);
      rpDoneNote.textContent = bits.length ? 'Déjà terminé : ' + bits.join(' · ') : '';
      rpDoneNote.hidden = !bits.length;
    }
    function rpUpdateUI() {
      if (!rpState.running) return;
      var l = items[rpState.idx];
      if (!l) return;
      var isRole = rpState.mode === 'role';
      var phase = rpState.phase;
      var label = rpRoleLabels[l.speaker] || l.who || l.speaker;
      rpRunEl.classList.toggle('is-speak', phase === 'speak');
      rpRunEl.classList.toggle('is-listen', phase === 'listen' || phase === 'model');
      rpBadge.textContent = isRole ? 'Jeu de rôle · ' + (rpRoleLabels[rpState.role] || rpState.role) : 'Shadowing';
      rpProgress.textContent = 'Réplique ' + Math.min(rpState.idx + 1, items.length) + ' / ' + items.length;
      rpPrompt.textContent = phase === 'speak'
        ? (isRole ? '🎤 À vous de jouer' : '🎤 À vous de répéter')
        : (phase === 'model' ? '🔊 Écoutez le modèle' : '🔊 Écoutez ' + label);
      rpPauseBtn.textContent = rpState.paused ? 'Reprendre' : 'Pause';
      rpPauseBtn.setAttribute('aria-pressed', rpState.paused ? 'true' : 'false');
      var canHear = phase === 'speak' || phase === 'model';
      rpHearBtn.hidden = !canHear;
      if (canHear) {
        rpHearBtn.textContent = phase === 'model' ? '⏹ Arrêter le modèle' : '🔊 Écouter le modèle';
        rpHearBtn.setAttribute('aria-pressed', phase === 'model' ? 'true' : 'false');
      }
      var canPeek = isRole && phase === 'speak' && l.el.classList.contains('rp-masked');
      rpPeekBtn.hidden = !canPeek;
      if (canPeek) {
        var peeked = l.el.classList.contains('rp-peek');
        rpPeekBtn.textContent = peeked ? '🙈 Masquer la réplique' : '👁 Voir la réplique';
        rpPeekBtn.setAttribute('aria-pressed', peeked ? 'true' : 'false');
      }
      rpSkipBtn.textContent = rpState.idx >= items.length - 1 ? 'Terminer →' : 'Passer →';
      if (phase === 'speak') {
        rpHint.textContent = isRole
          ? 'Dites la réplique de ' + (rpRoleLabels[rpState.role] || rpState.role) + ' à voix haute. « Écouter le modèle » la rejoue ; « Voir la réplique » l’affiche.'
          : 'Répétez la réplique avec la même intonation, sans attendre.';
      } else if (phase === 'model') {
        rpHint.textContent = 'Le modèle rejoue votre réplique ; la pause pour parler recommence ensuite.';
      } else if (isRole) {
        rpHint.textContent = 'Écoutez ' + label + ' ; l’audio s’arrête à la fin de la réplique.';
      } else {
        rpHint.textContent = 'Écoutez la réplique, puis répétez-la pendant la pause.';
      }
    }
    function rpUpdateCountdown() {
      if (!rpState.running) return;
      if (rpState.paused) { rpCount.textContent = 'En pause'; return; }
      if (rpState.phase === 'speak') {
        var left = Math.max(0, rpState.until - rpNow());
        rpCount.textContent = 'Encore ' + Math.ceil(left / 1000) + ' s';
        var pct = rpState.speakTotal > 0 ? 100 * (1 - left / rpState.speakTotal) : 100;
        rpSetBar(pct);
      } else if (rpState.phase === 'model') {
        rpCount.textContent = 'Modèle';
      } else {
        rpCount.textContent = 'Écoute…';
      }
    }
    function rpTick() {
      if (!rpState.running || rpState.paused) return;
      if (rpState.phase === 'speak') {
        var left = rpState.until - rpNow();
        if (left <= 0) {
          rpState.spoken++;
          rpNext();
        } else {
          rpUpdateCountdown();
        }
      }
    }
    function rpStartSpeakCountdown(i) {
      var l = items[i];
      if (!l) { rpNext(); return; }
      rpState.phase = 'speak';
      rpState.paused = false;
      rpClearPending();
      var rate = rates[rateIdx] || 1;
      var dur = Math.max(2.2, Math.min(14, (l.end - l.start) / rate + 0.6));
      rpState.speakTotal = dur * 1000;
      rpState.until = rpNow() + rpState.speakTotal;
      rpState.remain = rpState.speakTotal;
      l.el.classList.remove('rp-hearing');
      rpSetBar(0);
      rpUpdateUI();
      rpUpdateCountdown();
    }
    function rpBeginListen(i) {
      rpState.phase = 'listen';
      rpState.paused = false;
      rpClearPending();
      mode = 'rp';
      activeIdx = i;
      highlight(i);
      rpSetBar(0);
      rpUpdateUI();
      rpUpdateCountdown();
      startAt(items[i].start, true);
    }
    function rpBeginSpeak(i) {
      try { if (!audio.paused) audio.pause(); } catch (e) {}
      mode = 'rp';
      activeIdx = i;
      highlight(i);
      rpStartSpeakCountdown(i);
    }
    function rpStartAt(i) {
      if (!rpState.running) return;
      if (i >= items.length) { rpFinish(); return; }
      rpClearItemMarks();
      rpState.idx = i;
      rpState.paused = false;
      var l = items[i];
      if (!l) { rpFinish(); return; }
      l.el.classList.add('rp-current');
      rpScrollTo(l.el);
      if (rpState.mode === 'shadow') rpBeginListen(i);
      else if (!l.didascalie && l.speaker === rpState.role) rpBeginSpeak(i);
      else rpBeginListen(i);
    }
    function rpNext() {
      if (!rpState.running) return;
      rpStartAt(rpState.idx + 1);
    }
    function rpAudioLineDone() {
      if (!rpState || !rpState.running) return;
      if (rpState.phase !== 'listen' && rpState.phase !== 'model') return;
      var wasModel = rpState.phase === 'model';
      rpState.phase = wasModel ? 'model-end' : 'listen-end';
      var l = items[rpState.idx];
      rpClearPending();
      try { audio.pause(); } catch (e) {}
      if (l) {
        try { audio.currentTime = l.end; } catch (e) {}
        if (wasModel) l.el.classList.remove('rp-hearing');
      }
      updateTime();
      if (!rpState.running) return;
      if (wasModel) {
        rpStartSpeakCountdown(rpState.idx);
      } else {
        var cur = items[rpState.idx];
        if (rpState.mode === 'shadow' && cur && !cur.didascalie) rpStartSpeakCountdown(rpState.idx);
        else rpNext();
      }
    }
    function rpHearModel() {
      if (!rpState.running) return;
      if (rpState.phase !== 'speak' && rpState.phase !== 'model') return;
      var l = items[rpState.idx];
      if (!l) return;
      if (rpState.phase === 'model') {
        rpState.phase = 'speak';
        rpClearPending();
        try { audio.pause(); } catch (e) {}
        l.el.classList.remove('rp-hearing');
        rpStartSpeakCountdown(rpState.idx);
        return;
      }
      rpState.paused = false;
      rpState.phase = 'model';
      rpClearPending();
      l.el.classList.add('rp-hearing');
      mode = 'rp';
      activeIdx = rpState.idx;
      highlight(rpState.idx);
      rpSetBar(0);
      rpUpdateUI();
      rpUpdateCountdown();
      startAt(l.start, true);
    }
    function rpPauseToggle() {
      if (!rpState.running) return;
      if (rpState.phase !== 'listen' && rpState.phase !== 'model' && rpState.phase !== 'speak') return;
      if (!rpState.paused) {
        rpState.paused = true;
        if (rpState.phase === 'speak') rpState.remain = Math.max(0, rpState.until - rpNow());
        else {
          if (pendingSeek != null) pendingPlay = false;
          try { audio.pause(); } catch (e) {}
        }
      } else {
        rpState.paused = false;
        if (rpState.phase === 'speak') {
          rpState.until = rpNow() + rpState.remain;
        } else if (pendingSeek != null) {
          pendingPlay = true;
          if (audio.readyState >= 1) applyPending();
          else if (audio.networkState === 0) audio.load();
        } else {
          var p = audio.play();
          if (p && p.catch) p.catch(showError);
        }
      }
      rpUpdateUI();
      rpUpdateCountdown();
    }
    function rpPeekToggle() {
      if (!rpState.running || rpState.phase !== 'speak') return;
      var l = items[rpState.idx];
      if (!l || !l.el.classList.contains('rp-masked')) return;
      l.el.classList.toggle('rp-peek');
      rpUpdateUI();
    }
    function rpSkip() {
      if (!rpState.running) return;
      if (rpState.phase === 'listen' || rpState.phase === 'model') {
        try { audio.pause(); } catch (e) {}
      }
      rpClearPending();
      rpNext();
    }
    function rpFinish() {
      if (!rpState.running) return;
      var rm = rpState.mode, rr = rpState.role, spoken = rpState.spoken, turns = rpState.turns;
      rpState.running = false;
      rpState.phase = 'done';
      rpState.paused = false;
      rpStopTimer();
      rpClearPending();
      try { audio.pause(); } catch (e) {}
      mode = null;
      activeIdx = -1;
      highlight(-1);
      rpClearItemMarks();
      items.forEach(function (l) { l.el.classList.remove('rp-masked'); });
      if (spoken > 0) rpRecordDone(rm, rr, spoken);
      rpDoneTitle.textContent = rm === 'shadow' ? '🎉 Shadowing terminé !' : '🎉 Jeu de rôle terminé !';
      if (spoken === 0) {
        rpDoneTxt.textContent = 'Aucune réplique jouée cette fois — relancez quand vous voulez.';
      } else if (rm === 'shadow') {
        rpDoneTxt.textContent = 'Vous avez répété ' + spoken + ' réplique' + (spoken > 1 ? 's' : '') + ' sur ' + turns + '.';
      } else {
        rpDoneTxt.textContent = 'Vous avez joué ' + spoken + ' réplique' + (spoken > 1 ? 's' : '') + ' sur ' + turns + ' en tant que ' + (rpRoleLabels[rr] || rr) + '.';
      }
      rpReplayBtn.textContent = rm === 'shadow' ? 'Refaire le shadowing' : 'Rejouer ce rôle';
      rpShowStage('done');
      rpUpdateNote();
    }
    function rpStart(runMode, role) {
      rpState.running = true;
      rpState.mode = runMode;
      rpState.role = runMode === 'role' ? (role || rpRoleOrder[0]) : null;
      rpState.idx = -1;
      rpState.phase = 'idle';
      rpState.paused = false;
      rpState.spoken = 0;
      rpState.until = 0;
      rpState.remain = 0;
      rpState.speakTotal = 0;
      var myRole = rpState.role;
      rpState.turns = items.filter(function (l) {
        return !l.didascalie && (runMode === 'shadow' || l.speaker === myRole);
      }).length;
      hiddenRoles = {};
      refreshMask();
      rpClearPending();
      try { if (!audio.paused) audio.pause(); } catch (e) {}
      if (!rpState.timer) rpState.timer = setInterval(rpTick, 100);
      items.forEach(function (l) {
        l.el.classList.remove('rp-current', 'rp-peek', 'rp-hearing');
        l.el.classList.toggle('rp-masked', runMode === 'role' && !l.didascalie && l.speaker === myRole);
      });
      rpShowStage('run');
      rpStartAt(0);
    }
    function rpStop(showSetup) {
      var wasRunning = rpState.running;
      rpStopTimer();
      if (wasRunning) {
        rpClearPending();
        try { if (!audio.paused) audio.pause(); } catch (e) {}
        mode = null;
        activeIdx = -1;
        highlight(-1);
      }
      rpState.running = false;
      rpState.phase = 'idle';
      rpState.paused = false;
      rpState.idx = -1;
      rpClearItemMarks();
      items.forEach(function (l) { l.el.classList.remove('rp-masked'); });
      if (showSetup) {
        if (rpState.mode) rpSetupMode = rpState.mode;
        if (rpState.role && rpRoleLabels[rpState.role]) rpSetupRole = rpState.role;
        rpShowStage('setup');
        rpUpdateSetup();
      }
    }
    function rpClose() {
      rpStop(false);
      rpPanel.hidden = true;
      rpToggle.setAttribute('aria-expanded', 'false');
    }

    rpToggle.addEventListener('click', function () {
      if (!rpPanel.hidden) { rpClose(); return; }
      rpPanel.hidden = false;
      rpToggle.setAttribute('aria-expanded', 'true');
      if (rpState.running) rpShowStage('run');
      else { rpShowStage('setup'); rpUpdateSetup(); }
    });
    rpModeRoleBtn.addEventListener('click', function () {
      rpSetupMode = 'role';
      if (!rpSetupRole) rpSetupRole = rpRoleOrder[0] || null;
      rpRememberPrefs();
      rpUpdateSetup();
    });
    rpModeShadowBtn.addEventListener('click', function () {
      rpSetupMode = 'shadow';
      rpRememberPrefs();
      rpUpdateSetup();
    });
    rpStartBtn.addEventListener('click', function () {
      if (rpSetupMode === 'role' && !rpSetupRole) return;
      rpRememberPrefs();
      rpStart(rpSetupMode, rpSetupRole);
    });
    rpCancelBtn.addEventListener('click', rpClose);
    rpPauseBtn.addEventListener('click', rpPauseToggle);
    rpStopBtn.addEventListener('click', function () { rpStop(true); });
    rpHearBtn.addEventListener('click', rpHearModel);
    rpPeekBtn.addEventListener('click', rpPeekToggle);
    rpSkipBtn.addEventListener('click', rpSkip);
    rpReplayBtn.addEventListener('click', function () { rpStart(rpState.mode, rpState.role); });
    rpChangeBtn.addEventListener('click', function () { rpStop(true); });
    rpDoneCloseBtn.addEventListener('click', rpClose);

    rpUpdateNote();
    rpUpdateSetup();
    rpShowStage('setup');

    updateTime();
    refreshMask();
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', init);
  } else {
    init();
  }
})();
