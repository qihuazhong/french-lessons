/* Dialogue audio: lecture du dialogue (officiel) ou d'une réplique,
   boucle, vitesse, et mode récitation (masquer les répliques d'un rôle).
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
      return {
        el: li,
        btn: btn,
        speaker: li.getAttribute('data-speaker') || '',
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
      l.btn.addEventListener('click', function () { playLine(i); });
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
      highlight(-1);
      stopTicker();
    });
    audio.addEventListener('ended', function () {
      root.classList.remove('is-playing');
      highlight(-1);
      stopTicker();
    });
    audio.addEventListener('error', showError);

    if (playBtn) {
      playBtn.addEventListener('click', function () {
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

    updateTime();
    refreshMask();
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', init);
  } else {
    init();
  }
})();
