/* Shared FR / EN / 中文 runtime for parcours.html and progres.html.
   - Stores the preference locally in fr-lang (optional ?lang=en|zh override).
   - Translates static nodes marked data-i18n / data-i18n-html / data-i18n-attr.
   - Exposes I18N.t(key, vars), I18N.getLang(), I18N.setLang(lang), I18N.init(dict, onChange, vars). */
(function (root) {
  'use strict';

  var KEY = 'fr-lang';
  var LANGS = ['fr', 'en', 'zh'];
  var dict = null;
  var baseVars = {};
  var listeners = [];
  var current = 'fr';

  function normalize(l) {
    l = String(l == null ? '' : l).toLowerCase().replace(/_/g, '-');
    if (l === 'cn' || l === 'zh' || l === 'zh-cn' || l === 'zh-hans' || l === 'chinese') return 'zh';
    if (l === 'en' || l === 'en-us' || l === 'en-gb' || l === 'english') return 'en';
    if (l === 'fr' || l === 'fr-fr' || l === 'french' || l === 'francais' || l === 'français') return 'fr';
    return null;
  }

  function stored() {
    try { return normalize(localStorage.getItem(KEY)); } catch (e) { return null; }
  }

  function queryLang() {
    try {
      var m = /[?&]lang=([^&]+)/.exec(root.location.search || '');
      return m ? normalize(decodeURIComponent(m[1])) : null;
    } catch (e) { return null; }
  }

  function getLang() { return current; }

  function lookup(key) {
    var table = (dict && dict[current]) || {};
    var val = table[key];
    if (val == null && dict && dict.fr) val = dict.fr[key];
    return val == null ? key : val;
  }

  function interpolate(val, vars) {
    if (typeof val !== 'string') return val;
    if (vars) {
      Object.keys(vars).forEach(function (k) {
        val = val.split('{' + k + '}').join(String(vars[k]));
      });
    }
    return val;
  }

  function t(key, vars) {
    var merged = vars || baseVars;
    if (vars && baseVars) {
      merged = {};
      Object.keys(baseVars).forEach(function (k) { merged[k] = baseVars[k]; });
      Object.keys(vars).forEach(function (k) { merged[k] = vars[k]; });
    }
    return interpolate(lookup(key), merged);
  }

  function applyStatic() {
    Array.prototype.forEach.call(document.querySelectorAll('[data-i18n]'), function (el) {
      var key = el.getAttribute('data-i18n');
      var val = t(key);
      if (val !== key) el.textContent = val;
    });
    Array.prototype.forEach.call(document.querySelectorAll('[data-i18n-html]'), function (el) {
      var key = el.getAttribute('data-i18n-html');
      var val = t(key);
      if (val !== key) el.innerHTML = val;
    });
    Array.prototype.forEach.call(document.querySelectorAll('[data-i18n-attr]'), function (el) {
      el.getAttribute('data-i18n-attr').split(';').forEach(function (pair) {
        var i = pair.indexOf(':');
        if (i < 1) return;
        var attr = pair.slice(0, i).trim();
        var key = pair.slice(i + 1).trim();
        var val = t(key);
        if (val !== key) el.setAttribute(attr, val);
      });
    });
    Array.prototype.forEach.call(document.querySelectorAll('[data-lang-btn]'), function (b) {
      var on = b.getAttribute('data-lang-btn') === current;
      b.classList.toggle('on', on);
      b.setAttribute('aria-pressed', on ? 'true' : 'false');
    });
    try { document.documentElement.lang = current === 'zh' ? 'zh-CN' : (current === 'en' ? 'en' : 'fr'); } catch (e) {}
  }

  function apply(lang) {
    current = lang;
    applyStatic();
    listeners.forEach(function (fn) { try { fn(current); } catch (e) {} });
    try { document.dispatchEvent(new CustomEvent('i18n-change', { detail: { lang: current } })); } catch (e) {}
  }

  function setLang(lang) {
    var n = normalize(lang) || 'fr';
    try { localStorage.setItem(KEY, n); } catch (e) {}
    apply(n);
  }

  function init(d, onChange, vars) {
    dict = d || {};
    baseVars = vars || {};
    var q = queryLang();
    var s = stored();
    current = q || s || 'fr';
    if (q) { try { localStorage.setItem(KEY, q); } catch (e) {} }
    if (onChange) listeners.push(onChange);
    document.addEventListener('click', function (e) {
      var b = e.target && e.target.closest ? e.target.closest('[data-lang-btn]') : null;
      if (!b) return;
      var l = normalize(b.getAttribute('data-lang-btn'));
      if (l) setLang(l);
    });
    if (typeof root.addEventListener === 'function') {
      root.addEventListener('storage', function (e) {
        if (e.key === KEY) {
          var l = normalize(e.newValue) || 'fr';
          if (l !== current) apply(l);
        }
      });
    }
    apply(current);
    return current;
  }

  root.I18N = {
    KEY: KEY, LANGS: LANGS, normalize: normalize, getLang: getLang, t: t,
    setLang: setLang, init: init, applyStatic: applyStatic
  };
}(typeof window !== 'undefined' ? window : this));
