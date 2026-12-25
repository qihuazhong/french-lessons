// Tests for dialogue.js role-play & shadowing mode (jsdom).
// Run:  node tools/test_dialogue.js   (after: cd tools && npm i jsdom)
const path = require('path');
const fs = require('fs');
const PROJ = path.resolve(__dirname, '..');
const { JSDOM } = require('jsdom');

let passed = 0, failed = 0;
function ok(cond, msg) {
  if (cond) { passed++; console.log('  pass:', msg); }
  else { failed++; console.log('  FAIL:', msg); }
}
const delay = ms => new Promise(r => setTimeout(r, ms));
const RP_KEY = 'fr-dialogue-roleplay-v1';

function stubMedia(w) {
  Object.defineProperty(w.HTMLMediaElement.prototype, 'paused', {
    configurable: true, get() { return this._rpPaused !== false; }
  });
  Object.defineProperty(w.HTMLMediaElement.prototype, 'readyState', {
    configurable: true, get() { return 4; }
  });
  Object.defineProperty(w.HTMLMediaElement.prototype, 'networkState', {
    configurable: true, get() { return 1; }
  });
  Object.defineProperty(w.HTMLMediaElement.prototype, 'currentTime', {
    configurable: true, get() { return this._rpTime || 0; }, set(v) { this._rpTime = Number(v) || 0; }
  });
  Object.defineProperty(w.HTMLMediaElement.prototype, 'duration', {
    configurable: true, get() { return 80; }
  });
  w.HTMLMediaElement.prototype.play = function () {
    this._rpPaused = false;
    this.dispatchEvent(new w.Event('play'));
    return Promise.resolve();
  };
  w.HTMLMediaElement.prototype.pause = function () {
    if (this._rpPaused === false) {
      this._rpPaused = true;
      this.dispatchEvent(new w.Event('pause'));
    }
  };
  w.HTMLMediaElement.prototype.load = function () {};
}

function loadDialogue(file, before) {
  let html = fs.readFileSync(path.join(PROJ, file), 'utf8');
  const code = fs.readFileSync(path.join(PROJ, 'dialogue.js'), 'utf8');
  html = html.replace('<script src="dialogue.js"></script>', '<script>' + code + '</script>');
  const dom = new JSDOM(html, {
    runScripts: 'dangerously', url: 'https://example.test/' + file, pretendToBeVisual: true,
    beforeParse(w) { stubMedia(w); if (before) before(w); }
  });
  return new Promise(r => setTimeout(() => r(dom), 80));
}

function press(win, el) {
  el.dispatchEvent(new win.MouseEvent('click', { bubbles: true }));
}

async function waitFor(fn, timeout) {
  const start = Date.now();
  while (Date.now() - start < (timeout || 3500)) {
    if (fn()) return true;
    await delay(40);
  }
  return fn();
}

(async () => {
  console.log('== jeu de rôle & shadowing');
  const dom = await loadDialogue('lecon-accueil-client.html');
  const win = dom.window, doc = win.document;
  const audio = doc.getElementById('dlgAudio');
  const rows = [...doc.querySelectorAll('.dlg-item')];
  const toggle = doc.getElementById('dlgRpToggle');
  const panel = doc.getElementById('dlgRpPanel');
  const setup = doc.getElementById('dlgRpSetup');
  const run = doc.getElementById('dlgRpRun');
  const done = doc.getElementById('dlgRpDone');
  const txt = id => doc.getElementById(id).textContent.replace(/\s+/g, ' ').trim();

  ok(!!toggle && panel.hidden && !setup.hidden && run.hidden && done.hidden,
    'dialogue : bouton « Jeu de rôle & shadowing » et panneau replié');
  ok(/Pauses guidées/.test(txt('dlgRpNote')), 'dialogue : note initiale « Pauses guidées pour parler »');
  ok(doc.querySelectorAll('.dlg-item .rp-mask').length === 20,
    'dialogue : 20 répliques (hors didascalie) dotées d’un masque « À vous de jouer »');

  press(win, toggle);
  ok(!panel.hidden && toggle.getAttribute('aria-expanded') === 'true', 'ouverture du panneau de jeu de rôle');
  const roleBtns = [...doc.querySelectorAll('#dlgRpRoleRow [data-rp-role]')];
  ok(roleBtns.length === 2 && roleBtns.map(b => b.textContent.trim()).join('|') === 'Directrice|Sébastien',
    'rôles détectés depuis le dialogue (Directrice, Sébastien)');
  const sbBtn = doc.querySelector('#dlgRpRoleRow [data-rp-role="sebastien"]');
  ok(sbBtn.getAttribute('aria-pressed') === 'true', 'rôle par défaut : Sébastien (répondant)');
  ok(txt('dlgRpStart') === 'Lancer le jeu de rôle' && !doc.getElementById('dlgRpRoleRow').hidden,
    'mode par défaut : jeu de rôle');

  press(win, doc.getElementById('dlgRpModeShadow'));
  ok(doc.getElementById('dlgRpRoleRow').hidden && txt('dlgRpStart') === 'Lancer le shadowing' &&
    /répétiez/.test(txt('dlgRpHelp')), 'mode shadowing : sélecteur de rôle masqué et aide adaptée');
  press(win, doc.getElementById('dlgRpModeRole'));
  press(win, doc.querySelector('#dlgRpRoleRow [data-rp-role="directrice"]'));
  press(win, doc.getElementById('dlgRpStart'));

  ok(!run.hidden && setup.hidden && done.hidden, 'lancement : panneau en mode lecture');
  ok(txt('dlgRpRunBadge') === 'Jeu de rôle · Directrice' && txt('dlgRpProgress') === 'Réplique 1 / 21',
    'jeu de rôle : badge du rôle et progression 1 / 21');
  ok(rows[0].classList.contains('rp-current') && rows[0].classList.contains('rp-masked'),
    'réplique du joueur masquée et mise en évidence');
  ok(rows[3].classList.contains('rp-masked') && !rows[1].classList.contains('rp-masked') &&
    !rows[2].classList.contains('rp-masked'), 'toutes les répliques du rôle sont masquées, pas celles du partenaire');
  ok(txt('dlgRpPrompt') === '🎤 À vous de jouer' && /Encore \d s/.test(txt('dlgRpCount')),
    'réplique du joueur : invite « À vous de jouer » + compte à rebours');
  ok(!doc.getElementById('dlgRpPeek').hidden && !doc.getElementById('dlgRpHear').hidden && audio.paused,
    'réplique du joueur : audio en pause, boutons modèle et aide visibles');

  press(win, doc.getElementById('dlgRpPeek'));
  ok(rows[0].classList.contains('rp-peek') && /Masquer/.test(txt('dlgRpPeek')),
    '« Voir la réplique » dévoile le texte masqué');
  press(win, doc.getElementById('dlgRpPeek'));
  ok(!rows[0].classList.contains('rp-peek'), '« Masquer la réplique » re-masque le texte');

  press(win, doc.getElementById('dlgRpPause'));
  ok(txt('dlgRpCount') === 'En pause' && txt('dlgRpPause') === 'Reprendre', 'pause : compte à rebours figé');
  await delay(250);
  ok(rows[0].classList.contains('rp-current') && txt('dlgRpProgress') === 'Réplique 1 / 21',
    'pause : aucune progression pendant la pause');
  press(win, doc.getElementById('dlgRpPause'));
  ok(/Encore \d s/.test(txt('dlgRpCount')), 'reprise : compte à rebours relancé');

  press(win, doc.getElementById('dlgRpSkip'));
  ok(rows[1].classList.contains('rp-current') && !rows[0].classList.contains('rp-current'),
    '« Passer » avance à la réplique suivante');
  ok(txt('dlgRpPrompt') === '🔊 Écoutez Sébastien' && txt('dlgRpProgress') === 'Réplique 2 / 21',
    'réplique du partenaire : invite « Écoutez Sébastien »');
  ok(!audio.paused && Math.abs(audio.currentTime - 8.80) < 0.01 && doc.getElementById('dlgRpPeek').hidden &&
    doc.getElementById('dlgRpHear').hidden, 'réplique du partenaire : audio lancé au début, pas de boutons d’aide');
  ok(!rows[1].classList.contains('rp-masked'), 'réplique du partenaire : texte non masqué');

  audio.currentTime = 9.75;
  audio.dispatchEvent(new win.Event('timeupdate'));
  ok(rows[2].classList.contains('rp-current') && txt('dlgRpProgress') === 'Réplique 3 / 21' &&
    txt('dlgRpPrompt') === '🔊 Écoutez Sébastien' && !audio.paused,
    'fin de réplique : passage automatique à la didascalie (écoutée, pas répétée)');
  ok(rows[2].hasAttribute('data-didascalie') && !rows[2].classList.contains('rp-masked'),
    'didascalie : jamais masquée pour le joueur');

  audio.currentTime = 12.35;
  audio.dispatchEvent(new win.Event('timeupdate'));
  ok(rows[3].classList.contains('rp-current') && rows[3].classList.contains('rp-masked') &&
    txt('dlgRpPrompt') === '🎤 À vous de jouer' && audio.paused,
    'fin de la didascalie : la réplique suivante du joueur ouvre la pause');

  press(win, doc.getElementById('dlgRpHear'));
  ok(rows[3].classList.contains('rp-hearing') && txt('dlgRpPrompt') === '🔊 Écoutez le modèle' &&
    /Arrêter le modèle/.test(txt('dlgRpHear')) && !audio.paused && Math.abs(audio.currentTime - 12.40) < 0.01,
    '« Écouter le modèle » rejoue la réplique du joueur');
  audio.currentTime = 13.25;
  audio.dispatchEvent(new win.Event('timeupdate'));
  ok(!rows[3].classList.contains('rp-hearing') && txt('dlgRpPrompt') === '🎤 À vous de jouer' &&
    /Encore \d s/.test(txt('dlgRpCount')) && audio.paused,
    'fin du modèle : retour à la pause pour parler');
  press(win, doc.getElementById('dlgRpHear'));
  press(win, doc.getElementById('dlgRpHear'));
  ok(txt('dlgRpPrompt') === '🎤 À vous de jouer' && audio.paused, 'modèle interrompu : retour à la pause');

  let guard = 0;
  while (!run.hidden && done.hidden && guard < 40) {
    press(win, doc.getElementById('dlgRpSkip'));
    guard++;
  }
  ok(!done.hidden && txt('dlgRpDoneTitle') === '🎉 Jeu de rôle terminé !' && /Aucune réplique jouée/.test(txt('dlgRpDoneTxt')),
    'fin de session sans réplique parlée : écran de fin honnête');
  ok(!win.localStorage.getItem(RP_KEY) || !JSON.parse(win.localStorage.getItem(RP_KEY))['lecon-accueil-client.html'],
    'aucune réplique parlée : pas de session enregistrée');

  press(win, doc.getElementById('dlgRpChange'));
  ok(!setup.hidden && run.hidden && done.hidden, '« Changer de rôle » revient au réglage');
  press(win, doc.getElementById('dlgRpModeShadow'));
  press(win, doc.getElementById('dlgRpStart'));
  ok(rows[0].classList.contains('rp-current') && !rows[0].classList.contains('rp-masked') &&
    txt('dlgRpPrompt') === '🔊 Écoutez Directrice' && txt('dlgRpRunBadge') === 'Shadowing',
    'shadowing : la première réplique est lue, texte visible');
  audio.currentTime = 7.85;
  audio.dispatchEvent(new win.Event('timeupdate'));
  ok(txt('dlgRpPrompt') === '🎤 À vous de répéter' && /Encore \d s/.test(txt('dlgRpCount')) && audio.paused,
    'shadowing : pause « À vous de répéter » après chaque réplique');

  press(win, doc.getElementById('dlgRpSkip'));
  audio.currentTime = 9.75;
  audio.dispatchEvent(new win.Event('timeupdate'));
  ok(rows[1].classList.contains('rp-current') && txt('dlgRpPrompt') === '🎤 À vous de répéter',
    'shadowing : pause sur la réplique 2');
  press(win, doc.getElementById('dlgRpPause'));
  await delay(160);
  press(win, doc.getElementById('dlgRpPause'));
  const advanced = await waitFor(() => rows[2].classList.contains('rp-current'), 3200);
  ok(advanced && txt('dlgRpProgress') === 'Réplique 3 / 21' && txt('dlgRpPrompt') === '🔊 Écoutez Sébastien',
    'shadowing : la pause terminée avance automatiquement à la réplique suivante');

  const events = [];
  doc.addEventListener('dialogue-roleplay-complete', e => events.push(e.detail));
  guard = 0;
  while (done.hidden && guard < 40) {
    press(win, doc.getElementById('dlgRpSkip'));
    guard++;
  }
  ok(!done.hidden && txt('dlgRpDoneTitle') === '🎉 Shadowing terminé !' &&
    txt('dlgRpDoneTxt') === 'Vous avez répété 1 réplique sur 20.',
    'fin de shadowing : résumé 1 réplique sur 20');
  const store = JSON.parse(win.localStorage.getItem(RP_KEY) || '{}');
  const rec = store['lecon-accueil-client.html'] && store['lecon-accueil-client.html'].shadow;
  ok(rec && rec.count === 1 && rec.lines === 1 && rec.last > 0, 'shadowing terminé : session enregistrée localement');
  ok(events.length === 1 && events[0].mode === 'shadow' && events[0].lesson === 'lecon-accueil-client.html' &&
    events[0].lines === 1, 'événement dialogue-roleplay-complete émis');
  ok(/Shadowing ✓/.test(txt('dlgRpNote')) && txt('dlgRpReplay') === 'Refaire le shadowing',
    'note de session mise à jour et bouton « Refaire le shadowing »');
  press(win, doc.getElementById('dlgRpChange'));
  ok(/Shadowing ×1/.test(txt('dlgRpDoneNote')) && txt('dlgRpStart') === 'Lancer le shadowing' &&
    doc.getElementById('dlgRpRoleRow').hidden, 'réglage : session précédente rappelée, mode shadowing conservé');

  press(win, doc.getElementById('dlgRpCancel'));
  ok(panel.hidden && toggle.getAttribute('aria-expanded') === 'false', '« Fermer » replie le panneau');
  press(win, doc.querySelectorAll('.dlg-item .dlg-line')[0]);
  ok(!audio.paused && Math.abs(audio.currentTime - 5.25) < 0.01 && rows[0].classList.contains('playing'),
    'lecture normale : cliquer une réplique fonctionne toujours après le jeu de rôle');
  audio.currentTime = 7.85;
  audio.dispatchEvent(new win.Event('timeupdate'));
  ok(audio.paused && !rows[0].classList.contains('playing'), 'lecture normale : arrêt en fin de réplique');
  dom.window.close();

  console.log('== persistance & préférences');
  const seeded = await loadDialogue('lecon-accueil-client.html', w => {
    w.localStorage.setItem(RP_KEY, JSON.stringify({
      prefs: { mode: 'role', role: 'directrice' },
      'lecon-accueil-client.html': { directrice: { count: 2, lines: 13, last: 123 } }
    }));
  });
  const w2 = seeded.window, d2 = w2.document;
  ok(/Déjà joué : Directrice ✓/.test(d2.getElementById('dlgRpNote').textContent),
    'rechargement : note « Déjà joué : Directrice ✓ »');
  press(w2, d2.getElementById('dlgRpToggle'));
  const dirBtn = d2.querySelector('#dlgRpRoleRow [data-rp-role="directrice"]');
  ok(dirBtn.getAttribute('aria-pressed') === 'true' && /Directrice ✓/.test(dirBtn.textContent) &&
    /Directrice ×2/.test(d2.getElementById('dlgRpDoneNote').textContent),
    'rechargement : rôle préféré sélectionné et compteur de sessions affiché');
  press(w2, d2.getElementById('dlgRpStart'));
  ok(d2.getElementById('dlgRpRunBadge').textContent === 'Jeu de rôle · Directrice' &&
    d2.querySelectorAll('.dlg-item')[0].classList.contains('rp-masked'),
    'rechargement : le rôle mémorisé démarre directement');
  press(w2, d2.getElementById('dlgRpStop'));
  ok(!d2.getElementById('dlgRpSetup').hidden && d2.querySelectorAll('.rp-masked').length === 0,
    '« Arrêter » revient au réglage et retire les masques');
  seeded.window.close();

  console.log('== autres dialogues');
  for (const file of ['lecon-accueil-client-2.html', 'lecon-accueil-client-3.html', 'lecon-accueil-client-4.html', 'lecon-accueil-client-5.html', 'lecon-accueil-client-6.html', 'lecon-accueil-client-7.html']) {
    const d = await loadDialogue(file);
    const roles = [...d.window.document.querySelectorAll('#dlgRpRoleRow [data-rp-role]')].map(b => b.getAttribute('data-rp-role'));
    ok(!!d.window.document.getElementById('dlgRpToggle') && roles.length === 2,
      file + ' : mode jeu de rôle présent (' + roles.join(', ') + ')');
    d.window.close();
  }

  console.log(passed + ' passed, ' + failed + ' failed');
  process.exit(failed ? 1 : 0);
})();
