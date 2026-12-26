// Tests for srs.js (scheduler + lesson-page wiring) and progres.html (jsdom).
// Run:  cd tools && npm i jsdom && node test_srs.js
const path = require('path');
const fs = require('fs');
const PROJ = path.resolve(__dirname, '..');
const SRS = require(path.join(PROJ, 'srs.js'));

let passed = 0, failed = 0;
function ok(cond, msg) {
  if (cond) { passed++; console.log('  pass:', msg); }
  else { failed++; console.log('  FAIL:', msg); }
}
const keycaps = els => Array.prototype.map.call(els, b => {
  const k = b && b.querySelector ? b.querySelector('.keycap') : null;
  return k ? k.getAttribute('data-key') : '';
});
const DAY = 86400000, MIN = 60000;

console.log('== srs.js scheduler');
let it = SRS.newItem({});
SRS.grade(it, 2, 1000);
ok(it.st === 2 && it.due === 1000 + DAY && it.reps === 1, 'nouveau + Bien → révision à 1 jour');
it = SRS.newItem({});
SRS.grade(it, 0, 0);
ok(it.st === 1 && it.due === 10 * MIN, 'nouveau + Encore → apprentissage 10 min');
it = SRS.newItem({});
SRS.grade(it, 2, 0);
const ivl1 = it.ivl;
SRS.grade(it, 2, 0);
ok(it.ivl > ivl1 && it.st === 2, 'révision + Bien → intervalle qui grandit (' + ivl1 + ' → ' + it.ivl + ')');
it = SRS.newItem({});
SRS.grade(it, 2, 0); SRS.grade(it, 0, 0);
ok(it.st === 1 && it.lapses === 1 && it.ease < 2.5, 'Encore sur révision → lapses + ease qui baisse');
it = SRS.newItem({});
SRS.grade(it, 3, 0);
ok(it.ivl === 4, 'nouveau + Facile → 4 jours');

console.log('== doc operations');
let a = SRS.emptyDoc();
SRS.registerItems(a, 'lecon-x.html', [{ key: 'un truc', type: 'mot', term: 'un truc', gloss: 'a thing' }]);
SRS.registerItems(a, 'lecon-x.html', [{ key: 'un truc', type: 'mot', term: 'un truc', gloss: 'a thing' }]);
ok(Object.keys(a.items).length === 1, 'registerItems idempotent');
ok(SRS.dueItems(a).length === 1, 'les nouveaux sont dus immédiatement');
SRS.grade(a.items['lecon-x.html|un truc'], 2, 0);
ok(SRS.dueItems(a, 'lecon-y.html').length === 0, 'filtre par leçon');
ok(SRS.stats(a, 'lecon-x.html').known === 1, 'stats.known après un Bien');

console.log('== jeux et révisions (gameReview)');
{
  const L = 'lecon-x.html', T = 1000000;
  let d = SRS.emptyDoc();
  let r = SRS.gameReview(d, L, { key: 'mot', type: 'mot', term: 'mot', gloss: 'word' }, true, T);
  let it = d.items[L + '|mot'];
  ok(r && r.added && r.graded && r.grade === 2 && it && it.st === 2 && it.ivl === 1 && it.reps === 1 && it.due === T + DAY,
    'jeu : nouvelle carte juste → ajoutée au paquet et planifiée à 1 jour');
  let d2 = SRS.emptyDoc();
  r = SRS.gameReview(d2, L, { key: 'mot2', type: 'mot', term: 'mot2', gloss: 'word 2' }, false, T);
  it = d2.items[L + '|mot2'];
  ok(r && r.added && r.graded && r.grade === 0 && it.st === 1 && it.due === T + 10 * MIN,
    'jeu : nouvelle carte ratée → étape d’apprentissage (10 min)');
  let d3 = SRS.emptyDoc();
  d3.items[L + '|rev'] = { st: 2, due: T - 1000, ivl: 10, ease: 2.5, reps: 3, lapses: 0, last: T - 10 * DAY };
  r = SRS.gameReview(d3, L, { key: 'rev', type: 'mot', term: 'rev', gloss: 'reviewed' }, true, T);
  it = d3.items[L + '|rev'];
  ok(r.graded && r.grade === 1 && !r.added && it.st === 2 && it.ivl === 12 && Math.abs(it.ease - 2.35) < 1e-9 &&
    it.reps === 4 && it.due === T + 12 * DAY,
    'jeu : carte due réussie → revue « Difficile » prudente (×1,2, ease −0,15)');
  let d4 = SRS.emptyDoc();
  d4.items[L + '|rev'] = { st: 2, due: T + 5 * DAY, ivl: 10, ease: 2.5, reps: 3, lapses: 0, last: T - 10 * DAY };
  r = SRS.gameReview(d4, L, { key: 'rev', type: 'mot', term: 'rev', gloss: 'reviewed' }, true, T);
  it = d4.items[L + '|rev'];
  ok(!r.graded && r.grade === null && it.st === 2 && it.ivl === 10 && it.due === T + 5 * DAY && it.reps === 3,
    'jeu : carte non due réussie → simple exposition, planning inchangé');
  let d5 = SRS.emptyDoc();
  d5.items[L + '|rev'] = { st: 2, due: T + 5 * DAY, ivl: 10, ease: 2.5, reps: 3, lapses: 0, last: T - 10 * DAY };
  r = SRS.gameReview(d5, L, { key: 'rev', type: 'mot', term: 'rev', gloss: 'reviewed' }, false, T);
  it = d5.items[L + '|rev'];
  ok(r.graded && r.grade === 0 && it.st === 1 && it.lapses === 1 && it.ivl === 5 &&
    Math.abs(it.ease - 2.3) < 1e-9 && it.due === T + 10 * MIN,
    'jeu : erreur sur carte non due → lapsus signalé et revue rapprochée (10 min)');
  let d6 = SRS.emptyDoc();
  d6.items[L + '|learn'] = { st: 1, due: T - 1000, ivl: 0, ease: 2.5, reps: 0, lapses: 0, last: T - 10 * MIN };
  r = SRS.gameReview(d6, L, { key: 'learn', type: 'mot', term: 'learn', gloss: 'learning' }, true, T);
  it = d6.items[L + '|learn'];
  ok(r.graded && r.grade === 2 && it.st === 2 && it.ivl === 1 && it.due === T + DAY,
    'jeu : carte en apprentissage réussie → passe en révision à 1 jour');
  let d7 = SRS.emptyDoc();
  d7.removed[L + '|gone'] = T;
  r = SRS.gameReview(d7, L, { key: 'gone', type: 'mot', term: 'gone', gloss: 'removed' }, true, T);
  ok(r === null && !d7.items[L + '|gone'], 'jeu : carte retirée explicitement → jamais ré-ajoutée');
}

console.log('== merge');
let b = SRS.emptyDoc();
b.items['lecon-x.html|un truc'] = SRS.newItem({ term: 'un truc', lesson: 'lecon-x.html' });
b.items['lecon-x.html|un truc'].last = 9999999999999;
b.activity.push({ t: 1, k: 'exo', lesson: 'l', score: 1, total: 2 });
a.activity.push({ t: 2, k: 'rev', term: 'ut', g: 2 });
const m = SRS.merge(a, b);
ok(m.items['lecon-x.html|un truc'].last === 9999999999999, 'merge : dernière écriture gagne');
ok(m.activity.length === 2 && m.activity[0].t === 1, 'merge : activité fusionnée et triée');

console.log('== déduplication de l’activité');
const da = SRS.emptyDoc();
da.activity.push({ t: 10, k: 'rev', lesson: 'l', term: 'x', g: 2 });
da.activity.push({ t: 11, k: 'exo', lesson: 'l', id: 'e1', score: 1, total: 2 });
const dup = SRS.merge(da, da);
ok(dup.activity.length === 2, 'merge : activité identique non dupliquée (' + dup.activity.length + ')');
ok(SRS.merge(dup, dup).activity.length === 2, 'merge : idempotent après plusieurs cycles');
const sameT = SRS.emptyDoc();
sameT.activity.push({ t: 10, k: 'rev', lesson: 'l', term: 'x', g: 2 });
sameT.activity.push({ t: 10, k: 'rev', lesson: 'l', term: 'y', g: 2 });
ok(SRS.merge(sameT, SRS.emptyDoc()).activity.length === 2, 'merge : événements distincts au même instant conservés');

console.log('== Google session');
const mkJwt = (payload) => {
  const b64 = (o) => Buffer.from(JSON.stringify(o)).toString('base64url');
  return b64({ alg: 'RS256', kid: 'k1' }) + '.' + b64(payload) + '.sig';
};
const dec = SRS.decodeJwt(mkJwt({ email: 'a@example.com', sub: '123', exp: 9999999999 }));
ok(dec && dec.email === 'a@example.com' && dec.sub === '123', 'decodeJwt : charge utile décodée');
ok(SRS.decodeJwt('pas-un-jeton') === null, 'decodeJwt : jeton malformé → null');
const sPic = SRS.setSession(mkJwt({ sub: 's1', email: 'e@x.y', exp: 9999999999, picture: 'https://lh3.example/p.png' }));
ok(sPic && sPic.picture === 'https://lh3.example/p.png', 'setSession : photo de profil conservée');
ok(SRS.auth() === null, 'auth : null sans configuration (config.js vide)');
const r2 = SRS.reset();
ok(r2.wipedAt > 0 && Object.keys(r2.items).length === 0, 'reset : pose wipedAt et vide le paquet');
ok(SRS.lastSync() === 0 || typeof SRS.lastSync() === 'number', 'lastSync : horodatage numérique');

console.log('== merge avec effacement (wipedAt)');
const wa = SRS.emptyDoc();
wa.items['lecon-x.html|ancien'] = SRS.newItem({});
wa.items['lecon-x.html|ancien'].last = 100;
wa.items['lecon-x.html|recent'] = SRS.newItem({});
wa.items['lecon-x.html|recent'].last = 200;
wa.activity.push({ t: 150, k: 'rev' });
const wb = SRS.emptyDoc();
wb.wipedAt = 180;
const w = SRS.merge(wa, wb);
ok(!w.items['lecon-x.html|ancien'] && !!w.items['lecon-x.html|recent'], 'merge : cartes antérieures au reset écartées, récentes gardées');
ok(w.wipedAt === 180, 'merge : wipedAt conservé');
ok(w.activity.length === 0, 'merge : activité antérieure au reset écartée');
const reg = SRS.emptyDoc();
SRS.registerItems(reg, 'lecon-x.html', [{ key: 'neuf', type: 'mot' }]);
ok(reg.items['lecon-x.html|neuf'].last > 0, 'inscription : last horodaté (survit aux tombstones)');

console.log('== suppression de cartes (removed)');
const rd = SRS.emptyDoc();
SRS.registerItems(rd, 'lecon-x.html', [{ key: 'a', type: 'mot', term: 'a' }]);
SRS.removeItem(rd, 'lecon-x.html|a');
ok(!rd.items['lecon-x.html|a'] && rd.removed['lecon-x.html|a'] > 0, 'removeItem : carte retirée + tombstone horodaté');
const rd2 = SRS.emptyDoc();
rd2.items['lecon-x.html|a'] = SRS.newItem({ term: 'a' });
rd2.items['lecon-x.html|a'].last = 100;
const rem = SRS.emptyDoc();
rem.removed['lecon-x.html|a'] = 150;
ok(!SRS.merge(rd2, rem).items['lecon-x.html|a'], 'merge : carte retirée sur un autre appareil écartée');
const re = SRS.emptyDoc();
re.items['lecon-x.html|a'] = SRS.newItem({ term: 'a' });
re.items['lecon-x.html|a'].last = 200;
ok(!!SRS.merge(re, rem).items['lecon-x.html|a'], 'merge : ré-ajout postérieur au retrait conservé');
SRS.registerItems(rd, 'lecon-x.html', [{ key: 'a', type: 'mot', term: 'a' }]);
ok(!!rd.items['lecon-x.html|a'] && !rd.removed['lecon-x.html|a'], 'ré-ajout : tombstone effacé');
const legacy = { v: 1, items: {}, activity: [] };
ok(!!(SRS.merge(legacy, SRS.emptyDoc()).removed), 'merge : doc sans « removed » (ancien format) accepté');

console.log('== leçons privées');
const pv = SRS.emptyDoc();
const pl = SRS.savePrivateLesson(pv, { name: '  Cours avec Marie  ', url: 'meet.google.com/abc-defg', date: '2026-11-03', notes: 'subjonctif' });
ok(pl && pl.name === 'Cours avec Marie' && pl.url === 'https://meet.google.com/abc-defg', 'savePrivateLesson : nom nettoyé, lien complété en https://');
ok(SRS.savePrivateLesson(pv, { name: '   ' }) === null, 'savePrivateLesson : nom obligatoire');
ok(SRS.safeUrl('javascript:alert(1)') === '' && SRS.safeUrl('data:text/html,x') === '', 'safeUrl : schémas dangereux refusés');
ok(SRS.safeUrl('http://ex.org/a?b=1') === 'http://ex.org/a?b=1', 'safeUrl : http(s) conservé');
const parsed = SRS.parseCardLines('la veille = the day before = la veille de Noël\nun coup de main\tsome help\n\nrater ; to miss\npeut-être = maybe');
ok(parsed.length === 4 && parsed[0].gloss === 'the day before' && parsed[0].example === 'la veille de Noël', 'parseCardLines : « français = traduction = exemple »');
ok(parsed[1].term === 'un coup de main' && parsed[1].type === 'expression' && parsed[2].gloss === 'to miss', 'parseCardLines : tabulation / « ; », type expression si > 2 mots');
ok(parsed[3].term === 'peut-être', 'parseCardLines : le trait d’union d’un mot n’est pas un séparateur');
ok(SRS.addPrivateCards(pv, pl.id, parsed) === 4 && !!pv.items['prive:' + pl.id + '|rater'], 'addPrivateCards : cartes sous la leçon prive:<id>');
ok(SRS.dueItems(pv, SRS.privLessonId(pl.id)).length === 4, 'filtre par leçon privée');
const pl2 = SRS.savePrivateLesson(pv, { id: pl.id, name: 'Cours avec Marie (2)', url: '', date: '' });
ok(pl2.id === pl.id && pl2.created === pl.created && pl2.url === '' && SRS.privateLessons(pv).length === 1, 'savePrivateLesson : modification sur place');
const pOther = SRS.emptyDoc();
pOther.priv[pl.id] = { id: pl.id, name: 'ancienne version', updated: 1 };
pOther.priv.zz = { id: 'zz', name: 'Autre appareil', updated: 5, created: 5 };
const pm = SRS.merge(pv, pOther);
ok(pm.priv[pl.id].name === 'Cours avec Marie (2)' && pm.priv.zz.name === 'Autre appareil', 'merge : leçons privées fusionnées, la plus récente gagne');
const pd = JSON.parse(JSON.stringify(pv));
SRS.deletePrivateLesson(pd, pl.id);
ok(SRS.privateLessons(pd).length === 0 && SRS.privateCards(pd, pl.id).length === 0 && pd.removed['prive:' + pl.id + '|rater'] > 0, 'deletePrivateLesson : leçon + cartes retirées (tombstones)');
const pdm = SRS.merge(pv, pd);
ok(SRS.privateLessons(pdm).length === 0 && SRS.privateCards(pdm, pl.id).length === 0, 'merge : suppression propagée entre appareils');
ok(SRS.addPrivateCards(pd, pl.id, parsed) === 0, 'addPrivateCards : refusé sur une leçon supprimée');
const pw = SRS.emptyDoc(); pw.wipedAt = Date.now() + 1000;
ok(Object.keys(SRS.merge(pv, pw).priv).length === 0, 'merge : reset (wipedAt) efface aussi les leçons privées');
ok(!!SRS.merge({ v: 1, items: {}, activity: [] }, SRS.emptyDoc()).priv, 'merge : doc sans « priv » (ancien format) accepté');

console.log('== tentatives d’exercices (doc.exo)');
{
  const L = 'lecon-x.html', S = SRS.EXO_SESSION, K = L + '|e1';
  const at = (d, k) => d.exo[k] || [];
  let d = SRS.emptyDoc();
  ok(d.exo && Object.keys(d.exo).length === 0, 'emptyDoc a un magasin exo vide');

  // choix : corrigé à chaque changement → une seule séance, figée à la première réponse complète
  SRS.recordExo(d, L, 'e1', { t: 1000, score: 1, total: 5, answered: 1 });
  SRS.recordExo(d, L, 'e1', { t: 2000, score: 2, total: 5, answered: 3 });
  ok(at(d, K).length === 1 && at(d, K)[0].partial === 1 && at(d, K)[0].score === 2, 'réponses partielles : une tentative « partielle », score du dernier état');
  SRS.recordExo(d, L, 'e1', { t: 3000, score: 3, total: 5, answered: 5 });
  ok(at(d, K).length === 1 && !at(d, K)[0].partial && at(d, K)[0].score === 3, 'première réponse complète : score figé (3/5)');
  SRS.recordExo(d, L, 'e1', { t: 4000, score: 5, total: 5, answered: 5 });
  ok(at(d, K)[0].score === 3 && at(d, K)[0].retries === 1 && at(d, K)[0].last === 4000, 'nouvel essai après correction : compté en « retries », score inchangé');
  SRS.recordExo(d, L, 'e1', { t: 4000 + S + 1, score: 5, total: 5, answered: 5 });
  ok(at(d, K).length === 2 && at(d, K)[1].score === 5, (S / 60000) + ' min après la dernière action : nouvelle tentative');

  let d2 = SRS.emptyDoc();
  for (let i = 1; i <= 14; i++) SRS.recordExo(d2, L, 'e2', { t: i * 2 * S, score: i % 4, total: 4, answered: 4 });
  const xs = at(d2, L + '|e2');
  ok(xs.length === SRS.MAX_EXO && xs[0].t === 5 * 2 * S, 'au plus ' + SRS.MAX_EXO + ' tentatives par exercice, les plus récentes');
  SRS.recordExo(d2, L, null, { t: 1, score: 1, total: 1 });
  ok(Object.keys(d2.exo).length === 1, 'exercice sans id ignoré');

  // séances par « round » (exos.js) : score = premier essai, jamais rehaussé
  {
    const R = (round, t, first, score, revealed, total, extra) => Object.assign({ t, round, first, score, revealed, answered: revealed, total }, extra || {});
    const r = SRS.emptyDoc(), KR = L + '|r1';
    SRS.recordExo(r, L, 'r1', R('A', 1000, 0, 0, 1, 5));          // choix : 1er item faux (réponse affichée)
    SRS.recordExo(r, L, 'r1', R('A', 2000, 0, 1, 1, 5));          // … corrigé après coup
    ok(at(r, KR).length === 1 && at(r, KR)[0].partial === 1 && at(r, KR)[0].score === 0, 'choix : corriger un item après avoir vu la réponse ne compte pas');
    SRS.recordExo(r, L, 'r1', R('A', 3000, 4, 5, 5, 5));
    ok(at(r, KR)[0].score === 4 && !at(r, KR)[0].partial, 'feuille complète : score = premier essai (4/5), pas l’affichage (5/5)');
    SRS.recordExo(r, L, 'r1', R('A', 3000 + S + 60000, 4, 5, 5, 5));
    ok(at(r, KR).length === 1 && at(r, KR)[0].retries === 1, 'même round revérifié plus tard (sans « Recommencer ») : même séance, retry');
    SRS.recordExo(r, L, 'r1', R('B', 3000 + S + 120000, 5, 5, 5, 5));
    ok(at(r, KR).length === 1 && at(r, KR)[0].score === 4 && at(r, KR)[0].retries === 2,
      '« Recommencer » puis refaire juste après : retry, le score reste 4/5');
    SRS.recordExo(r, L, 'r1', R('C', 3000 + 3 * S, 5, 5, 5, 5));
    ok(at(r, KR).length === 2 && at(r, KR)[1].score === 5 && at(r, KR)[1].round === 'C', 'nouveau round longtemps après : nouvelle tentative');
    const f = SRS.emptyDoc(), KF = L + '|f1';
    SRS.recordExo(f, L, 'f1', R('F', 1000, 2, 2, 5, 5, { answered: 2 }));   // texte : vérifié avec 3 blancs
    ok(!at(f, KF)[0].partial && at(f, KF)[0].score === 2, 'texte vérifié avec des blancs : réponses dévoilées → tentative complète, blancs faux');
    SRS.recordExo(f, L, 'f1', R('F', 2000, 2, 5, 5, 5));
    ok(at(f, KF)[0].score === 2 && at(f, KF)[0].retries === 1, 'puis recopier les corrections : score inchangé (2/5)');
    const fa = SRS.emptyDoc();
    SRS.recordExo(fa, L, 'f2', R('G', 1000, 3, 3, 4, 4, { firstAlmost: 1, almost: 1 }));
    ok(at(fa, L + '|f2')[0].almost === 1, '« presque » du premier essai conservé');
  }

  // merge : identité = début de la tentative ; la version la plus avancée gagne
  const a1 = SRS.emptyDoc(), b1 = SRS.emptyDoc();
  SRS.recordExo(a1, L, 'e1', { t: 100, score: 1, total: 3, answered: 1 });
  const stale = JSON.parse(JSON.stringify(a1));
  SRS.recordExo(a1, L, 'e1', { t: 200, score: 2, total: 3, answered: 3 });
  SRS.recordExo(b1, L, 'e2', { t: 300, score: 2, total: 2, answered: 2 });
  const m1 = SRS.merge(SRS.merge(a1, b1), stale);
  ok(at(m1, K).length === 1 && at(m1, K)[0].score === 2 && !at(m1, K)[0].partial && at(m1, L + '|e2').length === 1,
    'merge : une copie périmée de la même tentative ne crée pas de doublon');
  ok(JSON.stringify(SRS.merge(m1, m1).exo) === JSON.stringify(m1.exo), 'merge idempotent sur exo');
  const w = SRS.emptyDoc();
  w.wipedAt = 250;
  const m2 = SRS.merge(m1, w);
  ok(!m2.exo[K] && at(m2, L + '|e2').length === 1, 'merge : les tentatives antérieures à une réinitialisation disparaissent');

  // reprise depuis l’ancien journal (événements sans « answered »)
  const old = SRS.emptyDoc();
  delete old.exo;
  old.activity = [
    { t: 10, k: 'exo', lesson: L, id: 'e1', score: 1, total: 5 },
    { t: 20, k: 'exo', lesson: L, id: 'e1', score: 4, total: 5 },
    { t: 30, k: 'rev', lesson: L, term: 'x', g: 2 },
    { t: 20 + S + 5, k: 'exo', lesson: L, id: 'e1', score: 5, total: 5 }
  ];
  SRS.backfillExo(old);
  ok(at(old, K).map(r => r.score).join() === '4,5', 'reprise : une tentative par séance (dernier score connu)');
  SRS.backfillExo(old); SRS.backfillExo(old);
  ok(at(old, K).length === 2 && !at(old, K).some(r => r.retries), 'reprise idempotente (rien n’est recompté)');
  const legacy = { v: 1, created: 1, items: {}, removed: {}, activity: old.activity };
  const m3 = SRS.merge(SRS.emptyDoc(), legacy);
  ok(at(m3, K).length === 2, 'merge avec un document distant ancien (sans exo) : reprise incluse');
  const live = SRS.emptyDoc();
  SRS.recordActivity(live, { t: 500, k: 'exo', lesson: L, id: 'e1', score: 2, total: 2, answered: 2 });
  SRS.recordExo(live, L, 'e1', { t: 500, score: 2, total: 2, answered: 2 });
  SRS.backfillExo(live);
  ok(at(live, K).length === 1 && !at(live, K)[0].retries, 'événement déjà enregistré en direct : pas recompté au chargement');
}

console.log('== maîtrise des points (SRS.mastery)');
{
  const T = 1e12, L = 'lecon-x.html';
  const map = { exo: { [L + '|e1']: ['c-a'], [L + '|e2']: ['c-a', 'c-b'] }, cards: { [L + '|gram:b1:G1']: ['c-a'], [L + '|gram:b1:G2']: ['c-c'] } };
  const att = (t, score, total, extra) => Object.assign({ t, last: t, score, total, almost: 0 }, extra || {});
  const docWith = (exo, items) => Object.assign(SRS.emptyDoc(), { exo: exo || {}, items: items || {} });
  const card = (st, ivl, last) => Object.assign(SRS.newItem({}), { st, ivl, reps: st ? 1 : 0, last: last || T });
  const st = (doc, id) => (SRS.mastery(doc, map, T)[id] || { state: 0 }).state;

  ok(Object.keys(SRS.mastery(SRS.emptyDoc(), map, T)).length === 0, 'aucune donnée → aucun point évalué');
  ok(st(docWith({}, { [L + '|gram:b1:G1']: card(0, 0) }), 'c-a') === 1, 'carte ajoutée jamais révisée → Découvert');
  ok(st(docWith({ [L + '|e1']: [att(T - 1000, 1, 5, { partial: 1 })] }), 'c-a') === 2, 'tentative partielle → En cours');
  ok(st(docWith({ [L + '|e1']: [att(T - 1000, 5, 5)] }), 'c-a') === 2, 'une seule tentative, même parfaite → En cours');
  ok(st(docWith({ [L + '|e1']: [att(T - 2e6, 4, 5), att(T - 1e6, 5, 5)] }), 'c-a') === 3, 'deux tentatives ≥ 80 % → Acquis');
  ok(st(docWith({ [L + '|e1']: [att(T - 2e6, 2, 5), att(T - 1e6, 3, 5)] }), 'c-a') === 2, 'deux tentatives faibles → En cours');
  ok(st(docWith({}, { [L + '|gram:b1:G1']: card(2, 9) }), 'c-a') === 3, 'carte à intervalle ≥ 7 j → Acquis');
  ok(st(docWith({}, { [L + '|gram:b1:G1']: card(2, 60) }), 'c-a') === 3, 'carte seule (même 60 j) plafonne à Acquis');
  ok(st(docWith({ [L + '|e1']: [att(T - 2e6, 5, 5), att(T - 1e6, 9, 10)] }, { [L + '|gram:b1:G1']: card(2, 25) }), 'c-a') === 4,
    'exercices ≥ 85 % + carte ≥ 21 j → Maîtrisé');
  const DAY = 86400000;
  ok(st(docWith({ [L + '|e1']: [att(T - 10 * DAY, 5, 5), att(T - 5 * DAY, 5, 5), att(T - 1e6, 5, 5)] }), 'c-a') === 4,
    '3 tentatives ≥ 90 % étalées sur ≥ 7 j → Maîtrisé sans carte');
  ok(st(docWith({ [L + '|e1']: [att(T - 3e6, 5, 5), att(T - 2e6, 5, 5), att(T - 1e6, 5, 5)] }), 'c-a') === 3,
    '3 tentatives parfaites le même jour → Acquis seulement');
  const recentBad = docWith({ [L + '|e1']: [att(T - 4e6, 5, 5), att(T - 3e6, 5, 5), att(T - 2e6, 1, 5), att(T - 1e6, 1, 5)] });
  ok(st(recentBad, 'c-a') === 2, 'les tentatives récentes pèsent plus (2 échecs récents → En cours)');
  const almost = SRS.mastery(docWith({ [L + '|e1']: [att(T - 2e6, 3, 4, { almost: 1 }), att(T - 1e6, 3, 4, { almost: 1 })] }), map, T)['c-a'];
  ok(Math.abs(almost.acc - 0.875) < 1e-9 && almost.state === 3, '« presque » compte pour moitié (87,5 % → Acquis)');
  const shared = SRS.mastery(docWith({ [L + '|e2']: [att(T - 2e6, 5, 5), att(T - 1e6, 5, 5)] }), map, T);
  ok(shared['c-a'].state === 3 && shared['c-b'].state === 3, 'un exercice multi-concepts nourrit chacun de ses points');
  const old = SRS.mastery(docWith({ [L + '|e1']: [att(T - 100 * DAY, 5, 5), att(T - 95 * DAY, 5, 5)] }), map, T)['c-a'];
  ok(old.state === 2 && old.stale && old.label === 'À revoir', 'acquis il y a plus de 90 j → À revoir (un cran plus bas)');
  const m = SRS.mastery(docWith({ [L + '|e1']: [att(T - 2e6, 4, 5), att(T - 1e6, 5, 5, { retries: 1 })] }, { [L + '|gram:b1:G1']: card(2, 3) }), map, T)['c-a'];
  ok(m.attempts === 2 && m.cards === 1 && m.ivl === 3 && m.last === T, 'résumé des preuves (tentatives, cartes, intervalle, dernière activité)');
  ok(!SRS.hasProgress(SRS.emptyDoc()) && SRS.hasProgress(docWith({ [L + '|e1']: [att(1, 1, 1)] })), 'hasProgress : vrai dès qu’il y a des cartes ou des exercices');
}

console.log('== progression des leçons');
{
  const L = 'lecon-x.html';
  const d = SRS.emptyDoc();
  let p = SRS.lessonProgress(d, L, 2);
  ok(p.status === 'new' && p.done === 0 && p.total === 2 && p.cards === 0, 'lessonProgress : leçon non commencée');
  d.exo[L + '|e1'] = [{ t: 1, last: 1, score: 1, total: 3, partial: 1 }];
  p = SRS.lessonProgress(d, L, 2);
  ok(p.status === 'doing' && p.done === 0 && p.started === 1, 'lessonProgress : exercice partiel → En cours, pas terminé');
  d.items[L + '|mot'] = SRS.newItem({ lesson: L, term: 'mot' });
  p = SRS.lessonProgress(d, L, 2);
  ok(p.status === 'doing' && p.cards === 1, 'lessonProgress : carte ajoutée comptée');
  d.exo[L + '|e1'] = [{ t: 1, last: 1, score: 3, total: 3 }];
  ok(SRS.lessonProgress(d, L, 2).status === 'doing' && SRS.lessonProgress(d, L, 2).done === 1,
    'lessonProgress : 1 exercice sur 2 → En cours');
  d.exo[L + '|e2'] = [{ t: 2, last: 2, score: 2, total: 2 }];
  p = SRS.lessonProgress(d, L, 2);
  ok(p.status === 'done' && p.done === 2, 'lessonProgress : tous les exercices terminés → Terminée');
  const other = SRS.lessonProgress(d, 'lecon-y.html', 2);
  ok(other.status === 'new' && other.done === 0 && other.cards === 0, 'lessonProgress : cloisonné par leçon');
}

console.log('== quêtes du jour');
{
  const T = new Date(2026, 11, 23, 12, 0, 0).getTime();
  const d = SRS.emptyDoc();
  let q = SRS.dailyQuests(d, {}, T);
  ok(q.items.length === 3 && q.doneCount === 0 && !q.allDone, 'dailyQuests : 3 quêtes à 0');
  for (let i = 0; i < 10; i++) d.activity.push({ t: T - 1000, k: 'rev', lesson: 'l', term: 'x', g: 2 });
  q = SRS.dailyQuests(d, {}, T);
  ok(q.items[0].done && q.items[0].value === 10 && q.doneCount === 1, 'dailyQuests : 10 révisions → quête terminée');
  d.activity.push({ t: T, k: 'exo', lesson: 'l', id: 'e1', score: 4, total: 5 });
  q = SRS.dailyQuests(d, {}, T);
  ok(q.items[1].done && !q.items[2].done && q.doneCount === 2, 'dailyQuests : exercice ≥ 80 % → 2/3');
  const g = { quiz: { date: SRS.dateKey(T), score: 3, total: 3 } };
  q = SRS.dailyQuests(d, g, T);
  ok(q.items[2].done && q.allDone, 'dailyQuests : Défi éclair du jour → 3/3');
  ok(SRS.markQuestComplete(g, true, T) === true && g.questStreak === 1 && g.questDone === SRS.dateKey(T),
    'markQuestComplete : série 1 + jour enregistré');
  ok(SRS.markQuestComplete(g, true, T) === false, 'markQuestComplete : pas de double comptage le même jour');
  const g2 = { questStreak: 1, questLast: SRS.dateKey(T), questDone: SRS.dateKey(T) };
  ok(SRS.markQuestComplete(g2, true, T + 86400000) === true && g2.questStreak === 2,
    'markQuestComplete : lendemain → série +1');
}

console.log('== jsdom integration');
const { JSDOM } = require('jsdom');
function loadPage(file, before) {
  let html = fs.readFileSync(path.join(PROJ, file), 'utf8');
  for (const lib of ['exos.js', 'i18n.js', 'srs.js', 'parcours.js']) {
    const code = fs.readFileSync(path.join(PROJ, lib), 'utf8');
    html = html.replace('<script src="' + lib + '"></script>', '<script>' + code + '</script>');
  }
  const dom = new JSDOM(html, { runScripts: 'dangerously', url: 'https://example.test/' + file, pretendToBeVisual: true, beforeParse: before });
  return new Promise(r => setTimeout(() => r(dom), 120));
}
const withSession = (w, session) => {
  w.FR_CONFIG = { workerUrl: 'https://w.example', googleClientId: 'c.apps.googleusercontent.com' };
  w.localStorage.setItem('fr-lessons-session', JSON.stringify(session));
};
const delay = ms => new Promise(r => setTimeout(r, ms));
const addSfxMock = w => {
  w.__sfx = [];
  w.AudioContext = function () {
    this.currentTime = 0;
    this.destination = {};
    this.state = 'running';
    this.resume = function () { return Promise.resolve(); };
    this.createOscillator = function () {
      const osc = { type: '', frequency: { value: 0 }, connect: function () {}, stop: function () {} };
      osc.start = function () { w.__sfx.push(osc.frequency.value); };
      return osc;
    };
    this.createGain = function () {
      return {
        gain: { value: 0, setValueAtTime: function () {}, exponentialRampToValueAtTime: function () {} },
        connect: function () {}
      };
    };
  };
};

(async () => {
  let dom = await loadPage('lecon-france.html');
  let win = dom.window, doc = win.document;
  const frCount = () => {
    const s = JSON.parse(win.localStorage.getItem(SRS.KEY) || '{}');
    return Object.keys(s.items || {}).filter(k => k.indexOf('lecon-france') === 0).length;
  };
  ok(frCount() === 0, 'page de leçon : aucune carte enregistrée à l\'ouverture');
  const lprog = doc.getElementById('srs-lesson-progress');
  ok(!!lprog && /Pas commencée/.test(lprog.textContent) && /0\/12 exercices/.test(lprog.textContent),
    'page de leçon : encart « Progression de la leçon » (Pas commencée)');
  let lv = null;
  try { lv = JSON.parse(win.localStorage.getItem('fr-last-visit')); } catch (e) {}
  ok(lv && lv.f === 'lecon-france.html' && lv.s === 'intro' && lv.sl === 'Votre parcours',
    'page de leçon : dernière visite mémorisée (leçon + section)');
  const sayBtn = doc.querySelector('#vocabulaire [data-lv]:not([hidden]) .say');
  ok(!!sayBtn, 'bouton 🔊 présent dans le niveau visible');
  sayBtn.dispatchEvent(new win.MouseEvent('click', { bubbles: true }));
  ok(frCount() === 1, 'clic 🔊 → 1 carte ajoutée (' + frCount() + ')');
  const addBtn = doc.querySelector('#vocabulaire [data-lv]:not([hidden]) .add-deck');
  ok(!!addBtn && /Ajouter ces 9 mot/.test(addBtn.textContent), 'bouton recalculé après ajout individuel (« ' + (addBtn ? addBtn.textContent : 'absent') + ' »)');
  addBtn.dispatchEvent(new win.MouseEvent('click', { bubbles: true }));
  let picks = doc.querySelectorAll('#vocabulaire [data-lv]:not([hidden]) .pick');
  ok(picks.length === 10, 'mode sélection : une case par mot (' + picks.length + ')');
  ok(doc.querySelectorAll('#vocabulaire [data-lv]:not([hidden]) .pick:disabled').length === 1, 'le mot déjà ajouté est coché/désactivé');
  ok(/Ajouter la sélection \(9\)/.test(addBtn.textContent), 'compteur de sélection = 9 (' + addBtn.textContent + ')');
  let free = Array.prototype.filter.call(picks, b => !b.disabled);
  free[0].click();
  ok(/Ajouter la sélection \(8\)/.test(addBtn.textContent), 'décocher un mot → compteur 8 (' + addBtn.textContent + ')');
  doc.querySelector('.add-deck-cancel').dispatchEvent(new win.MouseEvent('click', { bubbles: true }));
  ok(doc.querySelectorAll('.pick').length === 0, '« Annuler » retire les cases');
  ok(/Ajouter ces 9 mot/.test(addBtn.textContent), 'libellé restauré après Annuler (' + addBtn.textContent + ')');
  addBtn.dispatchEvent(new win.MouseEvent('click', { bubbles: true }));
  picks = doc.querySelectorAll('#vocabulaire [data-lv]:not([hidden]) .pick');
  Array.prototype.filter.call(picks, b => !b.disabled)[1].click();
  addBtn.dispatchEvent(new win.MouseEvent('click', { bubbles: true }));
  ok(frCount() === 9, 'sélection partielle : 1 individuel + 8 cochés = 9 cartes (' + frCount() + ')');
  ok(/Ajouter ces 1 mot/.test(addBtn.textContent) && !addBtn.disabled, 'le mot exclu reste proposé (' + addBtn.textContent + ')');
  addBtn.dispatchEvent(new win.MouseEvent('click', { bubbles: true }));
  addBtn.dispatchEvent(new win.MouseEvent('click', { bubbles: true }));
  ok(frCount() === 10, 'second passage : le mot exclu ajouté → 10 cartes (' + frCount() + ')');
  ok(addBtn.disabled && /carte\(s\) ajoutée/.test(addBtn.textContent), 'bouton finalisé (« ' + addBtn.textContent + ' »)');
  const gramBtn = doc.querySelector('#grammaire [data-lv]:not([hidden]) .add-deck');
  ok(!!gramBtn && /point\(s\) de grammaire/.test(gramBtn.textContent), 'grammaire : bouton d’ajout présent (« ' + (gramBtn ? gramBtn.textContent : 'absent') + ' »)');
  gramBtn.dispatchEvent(new win.MouseEvent('click', { bubbles: true }));
  const gpicks = doc.querySelectorAll('#grammaire [data-lv]:not([hidden]) .pick');
  ok(gpicks.length === 2, 'grammaire : une case par point du niveau visible (' + gpicks.length + ')');
  gramBtn.dispatchEvent(new win.MouseEvent('click', { bubbles: true }));
  const gst = JSON.parse(win.localStorage.getItem(SRS.KEY));
  const gItem = gst.items['lecon-france.html|gram:a2:G1'];
  ok(!!gItem && gItem.meta.type === 'grammaire', 'grammaire : carte enregistrée (gram:a2:G1)');
  ok(!!gItem && /pourquoi, comment/.test(gItem.meta.term) && /est-ce que/.test(gItem.meta.example), 'grammaire : titre et explication extraits');
  ok(gramBtn.disabled && /carte\(s\) ajoutée/.test(gramBtn.textContent), 'grammaire : bouton finalisé après ajout (« ' + gramBtn.textContent + ' »)');
  const exprBtn = doc.querySelector('#expressions [data-lv]:not([hidden]) .add-deck');
  exprBtn.dispatchEvent(new win.MouseEvent('click', { bubbles: true }));
  ok(doc.querySelectorAll('#expressions .pick').length > 0, 'mode sélection aussi pour les expressions (' + doc.querySelectorAll('#expressions .pick').length + ' cases)');
  doc.dispatchEvent(new win.KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
  ok(doc.querySelectorAll('.pick').length === 0, 'Échap annule la sélection (aucune carte expression ajoutée : ' + frCount() + ' vocab)');
  doc.dispatchEvent(new win.CustomEvent('exo-graded', { detail: { id: 'fr-a2-1', score: 3, total: 6 } }));
  ok(/En cours/.test(doc.querySelector('#srs-lesson-progress .lp-state').textContent) &&
    /1\/12 exercices/.test(doc.querySelector('#srs-lesson-progress .lp-meta').textContent),
    'page de leçon : progression mise à jour après un exercice (En cours, 1/12)');
  const stored2 = JSON.parse(win.localStorage.getItem(SRS.KEY) || '{}');
  ok(stored2.activity.some(e => e.k === 'exo' && e.id === 'fr-a2-1' && e.score === 3), 'événement exo-graded enregistré');
  const att = (stored2.exo || {})['lecon-france.html|fr-a2-1'] || [];
  ok(att.length === 1 && att[0].score === 3 && att[0].total === 6 &&
    att[0].t === stored2.activity.filter(e => e.k === 'exo').pop().t, 'exo-graded → tentative dans doc.exo (même horodatage que l’activité)');
  doc.dispatchEvent(new win.CustomEvent('exo-graded', { detail: { id: 'fr-a2-1', score: 6, total: 6, answered: 6 } }));
  const att2 = JSON.parse(win.localStorage.getItem(SRS.KEY)).exo['lecon-france.html|fr-a2-1'];
  ok(att2.length === 1 && att2[0].score === 3 && att2[0].retries === 1, 'deuxième correction dans la séance : retry, score initial conservé');
  ok(!doc.getElementById('account-chip') && !!doc.getElementById('sync-widget') &&
    doc.getElementById('sync-widget-label').textContent === 'Progrès locaux',
    'widget sync : coin supérieur visible sans session (Progrès locaux sans config)');
  dom.window.close();

  // ---- Accueil + Mes progrès : progression des leçons & Reprendre ----
  {
    const ld = SRS.emptyDoc();
    ld.exo['lecon-france.html|fr-a2-1'] = [{ t: 1, last: 1, score: 6, total: 6 }];
    ld.items['lecon-france.html|gram:a2:G1'] = SRS.newItem({ lesson: 'lecon-france.html', key: 'gram:a2:G1', type: 'grammaire' });
    dom = await loadPage('index.html', w => {
      w.localStorage.setItem(SRS.KEY, JSON.stringify(ld));
      w.localStorage.setItem('fr-last-visit', JSON.stringify({ f: 'lecon-france.html',
        t: 'La colère des lycéens — leçon d\'actualité', s: 'vocabulaire', sl: '2 · Vocabulaire', ts: 123 }));
    });
    win = dom.window; doc = win.document;
    await delay(80);
    const rb = doc.getElementById('resume');
    ok(!rb.hidden && rb.querySelector('a').getAttribute('href') === 'lecon-france.html#vocabulaire' &&
      /Reprendre/.test(rb.textContent) && /Vocabulaire/.test(rb.textContent),
      'index : bandeau « Reprendre » (dernière leçon + section)');
    const frCard = doc.querySelector('.card[data-file="lecon-france.html"]');
    ok(/En cours/.test(frCard.querySelector('.lp-state').textContent) &&
      /1\/12 exercices/.test(frCard.querySelector('.lp-txt').textContent) &&
      /1 carte/.test(frCard.querySelector('.lp-txt').textContent),
      'index : carte France « En cours » (1/12 exercices, 1 carte)');
    const aiCard = doc.querySelector('.card[data-file="lecon-ai.html"]');
    ok(/Pas commencée/.test(aiCard.querySelector('.lp-state').textContent), 'index : carte IA « Pas commencée »');
    dom.window.close();

    const doneDoc = SRS.emptyDoc();
    ['fr-a2-1', 'fr-a2-2', 'fr-a2-3', 'fr-b1-1', 'fr-b1-2', 'fr-b1-3',
     'fr-b2-1', 'fr-b2-2', 'fr-b2-3', 'fr-c1-1', 'fr-c1-2', 'fr-c1-3'].forEach(id => {
      doneDoc.exo['lecon-france.html|' + id] = [{ t: 1, last: 1, score: 1, total: 1 }];
    });
    dom = await loadPage('index.html', w => {
      w.localStorage.setItem(SRS.KEY, JSON.stringify(doneDoc));
      w.localStorage.setItem('fr-last-visit', JSON.stringify({ f: 'lecon-accueil-client-3.html',
        t: 'Accueil client 3/7 — Le programme', s: 'grammaire', sl: '4 · Grammaire', ts: 5 }));
    });
    win = dom.window; doc = win.document;
    await delay(80);
    const doneCard = doc.querySelector('.card[data-file="lecon-france.html"]');
    ok(/Terminée/.test(doneCard.querySelector('.lp-state').textContent) &&
      /12\/12 exercices/.test(doneCard.querySelector('.lp-txt').textContent),
      'index : tous les exercices terminés → carte France « Terminée » (12/12)');
    ok(doc.querySelector('#resume a').getAttribute('href') === 'lecon-accueil-client-3.html#grammaire',
      'index : Reprendre pointe vers la dernière leçon/section');
    dom.window.close();

    const pd = SRS.emptyDoc();
    pd.exo['lecon-france.html|fr-a2-1'] = [{ t: 1, last: 1, score: 6, total: 6 }];
    dom = await loadPage('progres.html', w => {
      w.localStorage.setItem(SRS.KEY, JSON.stringify(pd));
      w.localStorage.setItem('fr-last-visit', JSON.stringify({ f: 'lecon-accueil-client-3.html',
        t: 'Accueil client 3/7 — Le programme', s: 'grammaire', sl: '4 · Grammaire', ts: 999 }));
    });
    win = dom.window; doc = win.document;
    await delay(80);
    const prb = doc.getElementById('resume');
    ok(!prb.hidden && prb.querySelector('a').getAttribute('href') === 'lecon-accueil-client-3.html#grammaire' &&
      /Reprendre/.test(prb.textContent) && /Le programme/.test(prb.textContent),
      'progres : bandeau « Reprendre » (dernière leçon + section)');
    const lsItems = [...doc.querySelectorAll('#lesson-status .ls-item')];
    ok(lsItems.length === 11, 'progres : « Parcours des leçons » liste les 11 leçons');
    const frStatus = doc.querySelector('#lesson-status a[href="lecon-france.html"]');
    ok(/En cours/.test(frStatus.querySelector('.ls-state').textContent) &&
      /1\/12 exercices/.test(frStatus.textContent), 'progres : leçon France « En cours » (1/12 exercices)');
    const aiStatus = doc.querySelector('#lesson-status a[href="lecon-ai.html"]');
    ok(/Pas commencée/.test(aiStatus.querySelector('.ls-state').textContent), 'progres : leçon IA « Pas commencée »');
    ok(doc.querySelectorAll('#quests-card .quest').length === 3, 'progres : 3 quêtes du jour affichées');
    dom.window.close();
  }

  const PICTURE = 'https://lh3.googleusercontent.com/avatar.png';
  dom = await loadPage('lecon-france.html', w => withSession(w, {
    idToken: 'jeton', sub: 's1', email: 'moi@example.com', exp: 9999999999, picture: PICTURE
  }));
  win = dom.window; doc = win.document;
  await delay(80);
  const chip = doc.getElementById('sync-widget');
  ok(!!chip && !!chip.querySelector('#sync-widget-avatar img') &&
    chip.querySelector('#sync-widget-avatar img').getAttribute('src') === PICTURE &&
    doc.getElementById('sync-widget-label').textContent === 'Connecté' &&
    /moi@example\.com/.test(chip.querySelector('#sync-widget-btn').title),
    'page de leçon : widget compte en haut à droite (photo, Connecté, email)');
  chip.querySelector('#sync-widget-btn').dispatchEvent(new win.MouseEvent('click', { bubbles: true }));
  const panel = doc.getElementById('sync-widget-panel');
  ok(!panel.hidden && /moi@example\.com/.test(panel.textContent) &&
    !!panel.querySelector('[data-sync-action="sync"]') && !!panel.querySelector('[data-sync-action="logout"]'),
    'widget sync : panneau ouvert avec email, « Synchroniser maintenant » et « Se déconnecter »');
  panel.querySelector('[data-sync-action="logout"]').dispatchEvent(new win.MouseEvent('click', { bubbles: true }));
  ok(!win.localStorage.getItem('fr-lessons-session') && panel.hidden &&
    doc.getElementById('sync-widget-label').textContent === 'Se connecter',
    'widget sync : déconnexion → session effacée, widget repasse à « Se connecter »');
  dom.window.close();

  dom = await loadPage('progres.html');
  win = dom.window; doc = win.document;
  await delay(80);
  ok(doc.querySelectorAll('.chip').length === 12, 'filtres : toutes + 11 leçons');
  ok(doc.querySelectorAll('.stat').length === 6, '6 cartes de stats');
  const headerLinks = doc.querySelectorAll('header a');
  const progLinks = [...doc.querySelectorAll('main > .prog-links > a.review-banner')];
  ok(headerLinks.length === 0 && !/Toutes les leçons|Parcours|Salle de jeux/.test(doc.querySelector('header p[data-i18n="header.intro"]').textContent) &&
    progLinks.length === 3 &&
    progLinks[0].getAttribute('href') === 'index.html' && progLinks[0].querySelector('strong').textContent === '← Toutes les leçons' &&
    progLinks[1].getAttribute('href') === 'parcours.html' && progLinks[1].querySelector('strong').textContent === 'Parcours A1 → C2 →' &&
    progLinks[2].getAttribute('href') === '#jeux' && progLinks[2].querySelector('strong').textContent === 'Salle de jeux →' &&
    progLinks.every(a => !!a.querySelector('.b-ico svg')) && !!doc.getElementById('jeux'),
    'liens d’en-tête remplacés par 3 boutons dans le corps (← Toutes les leçons, Parcours A1 → C2, Salle de jeux → #jeux)');
  ok(!!(progLinks[0].compareDocumentPosition(progLinks[1]) & win.Node.DOCUMENT_POSITION_FOLLOWING) &&
    !!(doc.querySelector('.prog-links').compareDocumentPosition(doc.getElementById('stats')) & win.Node.DOCUMENT_POSITION_FOLLOWING) &&
    doc.querySelector('main').contains(doc.querySelector('.prog-links')),
    'boutons de navigation placés en tête de main, avant les statistiques');
  ok(!doc.getElementById('forecast') && doc.getElementById('suivi').getAttribute('data-i18n') === 'history.title' &&
    doc.querySelectorAll('#history .fbar.act').length === 14 && doc.querySelectorAll('#history .fbar.due').length === 5 &&
    !!doc.querySelector('#history .fsep') && doc.querySelectorAll('#history .fbar').length === 19,
    'historique : un seul graphique en barres (14 jours d’activité + 5 périodes à venir, séparateur) ; section « À venir » fusionnée');
  const h2Keys = [...doc.querySelectorAll('main > h2')].map(h => h.getAttribute('data-i18n') || h.id);
  ok(h2Keys.indexOf('priv.title') === h2Keys.indexOf('activity.title') + 1 &&
    h2Keys.indexOf('activity.title') === h2Keys.indexOf('history.title') + 1 &&
    h2Keys.indexOf('save.title') === h2Keys.indexOf('priv.title') + 1,
    'ordre des sections : Historique → Activité récente → Mes leçons privées → Sauvegarde (' + h2Keys.join(' → ') + ')');
  const histBars = [...doc.querySelectorAll('#history .fbar')];
  ok(histBars[13].classList.contains('today') && histBars[13].querySelector('.fbar-l').textContent === String(new Date().getDate()) &&
    histBars[14].classList.contains('due') && histBars[14].querySelector('.fbar-l').textContent === 'Auj.' &&
    !histBars[13].classList.contains('hot'),
    'graphique : barre du jour d’activité (verte, date du jour) puis barre « Auj. » des cartes dues');
  ok(/carte/.test(doc.querySelector('#history .fbar.due').title) &&
    /révision/.test(doc.querySelector('#history .fbar.act').title),
    'graphique : infobulles sur les barres d’activité et de cartes dues');
  const calDays = doc.querySelectorAll('#calendar .cal-day:not(.blank)');
  ok(calDays.length >= 28 && calDays.length <= 31 && doc.querySelectorAll('#calendar .cal-dow div').length === 7 &&
    !!doc.querySelector('#calendar .cal-month'), 'calendrier : grille du mois courant (7 colonnes, jours du mois)');
  ok(doc.querySelectorAll('#calendar .cal-day.has').length === 0, 'calendrier : aucune activité au départ');
  const calMonth0 = doc.querySelector('#calendar .cal-month').textContent;
  doc.querySelector('#calendar .cal-next').dispatchEvent(new win.MouseEvent('click', { bubbles: true }));
  ok(doc.querySelector('#calendar .cal-month').textContent !== calMonth0, 'calendrier : navigation au mois suivant');
  doc.querySelector('#calendar .cal-today').dispatchEvent(new win.MouseEvent('click', { bubbles: true }));
  ok(doc.querySelector('#calendar .cal-month').textContent === calMonth0, 'calendrier : retour au mois courant');
  ok(/non configurée/i.test(doc.getElementById('sync-note').textContent) && doc.getElementById('sync-note').style.display !== 'none', 'sync : note « non configurée » affichée sans config.js');
  ok(doc.getElementById('sync-out').style.display === 'none', 'sync : bouton Google masqué sans configuration');
  const progresSrc = fs.readFileSync(path.join(PROJ, 'progres.html'), 'utf8');
  ok(/<script src="config\.js"><\/script>\s*<script src="srs\.js">/.test(progresSrc), 'progres.html charge config.js avant srs.js');
  ok((progresSrc.match(/"ty":"grammaire"/g) || []).length === 55, 'catalogue : 55 points de grammaire');
  const drillData = JSON.parse(/<script type="application\/json" id="gram-drills">([\s\S]*?)<\/script>/.exec(progresSrc)[1]);
  const deckData = JSON.parse(/<script id="deck" type="application\/json">([\s\S]*?)<\/script>/.exec(progresSrc)[1]);
  const gramCards = deckData.items.filter(it => it.ty === 'grammaire');
  const noDrill = gramCards.filter(it => (it.gp || []).reduce((n, c) => n + ((drillData[c] || []).length), 0) < 3);
  ok(noDrill.length === 0 && Object.keys(drillData).length === 46 &&
    Object.values(drillData).every(list => list.length >= 3 && list.every(q => q.c &&
      ((q.type === 'choice' && q.prompt && q.options.length >= 2 && q.correct.length > 0 &&
        q.correct.every(c => q.options.includes(c))) ||
       (q.type === 'fill' && q.prompt && q.answers.length > 0)))),
    'drills grammaire : 46 concepts, ≥3 questions valides par concept, toutes les cartes couvertes');
  const fN = () => Array.prototype.map.call(doc.querySelectorAll('#history .fbar.due .fbar-n'), e => parseInt(e.textContent, 10));
  ok(!doc.querySelector('#history .fbar.due').classList.contains('hot'), 'paquet vide : pas de pic « Auj. »');
  const addAll = doc.getElementById('add-all');
  ok(!!addAll, 'paquet vide au chargement : message + bouton « ajouter tout le catalogue » (' + (addAll ? 'présent' : 'absent') + ')');
  const emptyStored = JSON.parse(win.localStorage.getItem(SRS.KEY) || '{}');
  ok(!emptyStored.items || Object.keys(emptyStored.items).length === 0, 'aucune carte enregistrée à l\'ouverture de « Mes progrès »');
  addAll.dispatchEvent(new win.MouseEvent('click', { bubbles: true }));
  await delay(50);
  const before = doc.getElementById('qcount').textContent;
  ok(/\d+ \/ \d+/.test(before), 'après « ajouter tout le catalogue » : file affichée (' + before + ')');
  ok(fN()[0] === 372 && fN()[1] === 0, 'prévision : 372 cartes dues aujourd’hui (' + fN().join('/') + ')');
  ok(doc.querySelector('#history .fbar.due').classList.contains('hot'), 'barre « Auj. » mise en évidence');
  const reveal = doc.querySelector('#qbody .reveal button');
  if (reveal) {
    reveal.dispatchEvent(new win.MouseEvent('click', { bubbles: true }));
    ok(doc.querySelector('#qbody .back').style.display === 'block', 'la réponse se révèle');
    const ivls = Array.prototype.map.call(doc.querySelectorAll('#qbody .grade .ivl'), e => e.textContent);
    ok(ivls.length === 4, '4 boutons de notation avec intervalle (' + ivls.join(', ') + ')');
    ok(ivls[0] === '10 min' && ivls[1] === '15 min' && ivls[2] === '1 j' && ivls[3] === '4 j', 'aperçus d’intervalle : ' + ivls.join(' / '));
    ok(keycaps([doc.querySelector('#qbody .reveal button')]).join(',') === 'Espace' &&
      doc.querySelector('#qbody .reveal button').textContent === 'Afficher la réponse' &&
      !doc.querySelector('#qbody .keys'), 'bouton « Afficher la réponse » : keycap Espace, plus de ligne de raccourcis');
    const gradeKeys = keycaps(doc.querySelectorAll('#qbody .grade button'));
    ok(gradeKeys.length === 4 && gradeKeys.join(',') === '1,2,3,4' &&
      doc.querySelector('#qbody .grade button.g2').textContent === 'Bien' + doc.querySelector('#qbody .grade button.g2 .ivl').textContent,
      'boutons de notation : keycaps 1-2-3-4 (' + gradeKeys.join(',') + ')');
    const posBefore = doc.getElementById('qcount').textContent;
    doc.dispatchEvent(new win.KeyboardEvent('keydown', { key: 'r', bubbles: true }));
    ok(doc.getElementById('qcount').textContent === posBefore, 'R ne note pas la carte (position inchangée)');
    doc.querySelector('#qbody .grade button.g2').dispatchEvent(new win.MouseEvent('click', { bubbles: true }));
    const after = doc.getElementById('qcount').textContent;
    ok(after !== before, 'après notation, carte suivante (' + after + ')');
    ok(fN()[0] === 371 && fN()[1] === 1, 'après « Bien » : 371 aujourd’hui / 1 demain (' + fN().join('/') + ')');
    const st = JSON.parse(win.localStorage.getItem(SRS.KEY));
    ok(st.activity.some(e => e.k === 'rev' && e.g === 2), 'révision enregistrée (g=2)');
    ok(doc.querySelectorAll('#history .fbar.act .fbar-n')[13].textContent === '1', 'historique : révision du jour comptée');
    let rmRow = doc.querySelector('#qbody .remove-row');
    ok(!!rmRow && rmRow.style.display === 'none', 'bouton « Retirer du paquet » masqué avant d’afficher la réponse');
    doc.querySelector('#qbody .reveal button').dispatchEvent(new win.MouseEvent('click', { bubbles: true }));
    ok(doc.querySelector('#qbody .remove-row').style.display === 'block', 'bouton « Retirer du paquet » visible après affichage');
    const clickR = el => el.dispatchEvent(new win.MouseEvent('click', { bubbles: true }));
    const storedCount = () => Object.keys(JSON.parse(win.localStorage.getItem(SRS.KEY)).items).length;
    const beforeRem = storedCount();
    const rmBtn = doc.querySelector('#qbody .remove-row button');
    rmBtn.focus();
    clickR(rmBtn);
    const modal = doc.querySelector('.modal-overlay');
    ok(!!modal && !modal.hidden && doc.querySelector('.modal-title').textContent === 'Retirer du paquet' &&
      /Retirer « /.test(doc.querySelector('.modal-msg').textContent) &&
      doc.querySelector('.modal-cancel').textContent === 'Annuler' &&
      doc.querySelector('.modal-ok').textContent === 'Retirer' &&
      modal.querySelector('.modal').getAttribute('role') === 'dialog' &&
      modal.querySelector('.modal').getAttribute('aria-modal') === 'true' &&
      doc.activeElement === doc.querySelector('.modal-cancel'),
      'retrait : modale intégrée (titre, message, boutons, role dialog, focus sur Annuler) au lieu de window.confirm');
    ok(storedCount() === beforeRem && doc.querySelector('#qbody .remove-row').style.display === 'block',
      'retrait : la carte reste tant que la modale est ouverte');
    doc.dispatchEvent(new win.KeyboardEvent('keydown', { key: 'Tab', bubbles: true, cancelable: true }));
    const tabFocus1 = doc.activeElement;
    doc.dispatchEvent(new win.KeyboardEvent('keydown', { key: 'Tab', bubbles: true, cancelable: true }));
    const tabFocus2 = doc.activeElement;
    doc.dispatchEvent(new win.KeyboardEvent('keydown', { key: 'Tab', shiftKey: true, bubbles: true, cancelable: true }));
    ok(tabFocus1 === doc.querySelector('.modal-ok') && tabFocus2 === doc.querySelector('.modal-cancel') &&
      doc.activeElement === doc.querySelector('.modal-ok'),
      'retrait : Tab / Maj+Tab bouclent entre Annuler et Retirer');
    const qcountBefore = doc.getElementById('qcount').textContent;
    doc.dispatchEvent(new win.KeyboardEvent('keydown', { key: '4', bubbles: true, cancelable: true }));
    doc.dispatchEvent(new win.KeyboardEvent('keydown', { key: ' ', bubbles: true, cancelable: true }));
    ok(!modal.hidden && doc.getElementById('qcount').textContent === qcountBefore && storedCount() === beforeRem,
      'retrait : les raccourcis de révision (4, Espace) sont inactifs tant que la modale est ouverte');
    doc.dispatchEvent(new win.KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true }));
    ok(modal.hidden && doc.activeElement === rmBtn && storedCount() === beforeRem,
      'retrait : Échap ferme la modale, carte conservée et focus rendu au bouton');
    clickR(rmBtn);
    ok(!modal.hidden, 'retrait : la modale se rouvre');
    clickR(doc.querySelector('.modal-cancel'));
    ok(modal.hidden && storedCount() === beforeRem && doc.querySelector('#qbody .remove-row').style.display === 'block',
      'retrait : Annuler ferme la modale sans retirer la carte');
    clickR(rmBtn);
    modal.dispatchEvent(new win.MouseEvent('click', { bubbles: true }));
    ok(modal.hidden && storedCount() === beforeRem, 'retrait : clic sur le fond ferme la modale');
    clickR(rmBtn);
    clickR(doc.querySelector('.modal-ok'));
    const remStored = JSON.parse(win.localStorage.getItem(SRS.KEY));
    ok(modal.hidden && storedCount() === beforeRem - 1, 'carte retirée du paquet après clic sur Retirer (' + beforeRem + ' → ' + storedCount() + ')');
    ok(Object.keys(remStored.removed || {}).length === 1, 'tombstone « removed » enregistré');
    ok(fN()[0] === 370 && fN()[1] === 1, 'prévision après retrait : 370 aujourd’hui (' + fN().join('/') + ')');
    ok(doc.querySelectorAll('#history .fbar.act .fbar-n')[13].textContent === '1', 'historique : un retrait n’ajoute pas de révision');
    const cancStored = JSON.parse(win.localStorage.getItem(SRS.KEY));
    if (doc.querySelector('#qbody .reveal button')) {
      doc.querySelector('#qbody .reveal button').dispatchEvent(new win.MouseEvent('click', { bubbles: true }));
      clickR(doc.querySelector('#qbody .remove-row button'));
      ok(!modal.hidden, 'retrait suivant : la modale se rouvre');
      clickR(doc.querySelector('.modal-cancel'));
      const after = JSON.parse(win.localStorage.getItem(SRS.KEY));
      ok(Object.keys(after.items).length === Object.keys(cancStored.items).length && modal.hidden,
        'annulation via la modale : carte conservée');
    } else {
      ok(true, 'annulation via la modale : (session terminée, rien à annuler)');
    }
  } else {
    ok(false, 'carte de révision introuvable');
  }
  dom.window.close();

  // ---- Lecture auto de l'audio à l'affichage (option) ----
  {
    const audioPath = 'audio-accueil-client/v001.m4a';
    const seedAudioCard = (w, autoplay) => {
      w.__plays = [];
      w.Audio = function (src) {
        this.src = src;
        this.play = function () { w.__plays.push(src); return Promise.resolve(); };
        this.pause = function () {};
      };
      const it = SRS.newItem({ lesson: 'lecon-accueil-client.html', key: 'un bureau', type: 'mot',
        term: 'un bureau', gloss: 'an office', example: 'Sébastien est à son poste.', audio: audioPath, level: 'b1' });
      const st = SRS.emptyDoc();
      st.items[SRS.itemKey('lecon-accueil-client.html', 'un bureau')] = it;
      w.localStorage.setItem(SRS.KEY, JSON.stringify(st));
      if (autoplay) w.localStorage.setItem('fr-review-autoplay', '1');
    };
    dom = await loadPage('progres.html', w => seedAudioCard(w, false));
    win = dom.window; doc = win.document;
    await delay(80);
    let cb = doc.getElementById('autoplay');
    ok(!!cb && cb.type === 'checkbox' && !cb.checked, 'lecture auto : option présente, décochée par défaut');
    ok(/Lecture auto/.test(doc.querySelector('.autoplay-opt').textContent), 'lecture auto : libellé affiché');
    doc.querySelector('#qbody .reveal button').dispatchEvent(new win.MouseEvent('click', { bubbles: true }));
    ok(win.__plays.length === 0 && doc.querySelector('#qbody .back').style.display === 'block',
      'lecture auto désactivée : la réponse s’affiche sans jouer l’audio');
    ok(keycaps([doc.querySelector('#qbody .back .play')]).join(',') === 'R' &&
      doc.querySelector('#qbody .back .play').textContent === 'Écouter',
      'bouton « Écouter » : keycap R');
    doc.dispatchEvent(new win.KeyboardEvent('keydown', { key: 'r', bubbles: true }));
    ok(win.__plays.length === 1 && win.__plays[0] === audioPath, 'R rejoue l’audio de la carte');
    dom.window.close();

    dom = await loadPage('progres.html', w => seedAudioCard(w, false));
    win = dom.window; doc = win.document;
    await delay(80);
    cb = doc.getElementById('autoplay');
    cb.checked = true;
    cb.dispatchEvent(new win.Event('change', { bubbles: true }));
    ok(win.localStorage.getItem('fr-review-autoplay') === '1', 'lecture auto : préférence enregistrée');
    doc.querySelector('#qbody .reveal button').dispatchEvent(new win.MouseEvent('click', { bubbles: true }));
    ok(win.__plays.length === 1 && win.__plays[0] === audioPath,
      'lecture auto activée : l’audio est joué à l’affichage de la réponse');
    dom.window.close();

    dom = await loadPage('progres.html', w => seedAudioCard(w, true));
    win = dom.window; doc = win.document;
    await delay(80);
    cb = doc.getElementById('autoplay');
    ok(cb.checked, 'lecture auto : préférence restaurée au chargement');
    doc.querySelector('#qbody .front').dispatchEvent(new win.MouseEvent('click', { bubbles: true }));
    ok(win.__plays.length === 1 && win.__plays[0] === audioPath,
      'lecture auto : un clic sur le recto révèle la carte et joue l’audio');
    dom.window.close();

    dom = await loadPage('progres.html', w => {
      w.__plays = [];
      w.Audio = function (src) {
        this.src = src;
        this.play = function () { w.__plays.push(src); return Promise.resolve(); };
        this.pause = function () {};
      };
      w.localStorage.setItem('fr-review-autoplay', '1');
      const it = SRS.newItem({ lesson: 'lecon-france.html', key: 'gram:a2:G1', type: 'grammaire',
        term: 'G1 — Poser des questions', gloss: '', example: 'Pourquoi ?', audio: '', level: 'a2' });
      const st = SRS.emptyDoc();
      st.items[SRS.itemKey('lecon-france.html', 'gram:a2:G1')] = it;
      w.localStorage.setItem(SRS.KEY, JSON.stringify(st));
    });
    win = dom.window; doc = win.document;
    await delay(80);
    ok(!!doc.querySelector('#qbody .gd') && !doc.querySelector('#qbody .reveal') && win.__plays.length === 0,
      'lecture auto : carte de grammaire en drill → aucune lecture, pas de recto/verso');
    dom.window.close();
  }

  // ---- Grammaire : drill auto-corrigé en 3 questions ----
  {
    const click = (d, win, el) => el.dispatchEvent(new win.MouseEvent('click', { bubbles: true }));
    const optByText = (d, text) => [...d.querySelectorAll('.gd-opt')].find(b => b.textContent === text);
    dom = await loadPage('progres.html', w => {
      addSfxMock(w);
      const it = SRS.newItem({ lesson: 'lecon-ai.html', key: 'gram:a2:G2', type: 'grammaire',
        term: 'G2 — Les négations : pas du tout, jamais, pas plus que ça', gloss: '',
        example: 'Après ne… pas, d’autres négations permettent d’être plus précis.', audio: '', level: 'a2' });
      it.last = Date.now();
      const st = SRS.emptyDoc();
      st.items['lecon-ai.html|gram:a2:G2'] = it;
      w.localStorage.setItem(SRS.KEY, JSON.stringify(st));
    });
    win = dom.window; doc = win.document;
    await delay(80);
    ok(/grammaire/.test(doc.querySelector('#qbody .tag').textContent), 'révision grammaire : étiquette « grammaire »');
    ok(!!doc.querySelector('#qbody .gd') && !doc.querySelector('#qbody .reveal') && !doc.querySelector('#qbody .grade'),
      'révision grammaire : drill affiché (pas de carte recto/verso)');
    ok(/Question 1 \/ 3/.test(doc.querySelector('.gd-step').textContent) &&
      /Je ne vois/.test(doc.querySelector('.gd-prompt').textContent) &&
      doc.querySelectorAll('.gd-opt').length === 3 && doc.querySelectorAll('.gd-dot').length === 3 &&
      keycaps(doc.querySelectorAll('.gd-opt')).join(',') === '1,2,3',
      'drill grammaire : question à choix, 3 options numérotées (keycaps 1-2-3) et 3 étapes');
    click(doc, win, optByText(doc, 'personne'));
    ok(!!doc.querySelector('.gd-fb.ok') && /Correct/.test(doc.querySelector('.gd-fb').textContent) &&
      !!doc.querySelector('.gd-opt.ok') && !!doc.querySelector('.gd-dot.ok') &&
      /Question suivante/.test(doc.querySelector('.gd-next').textContent) &&
      keycaps([doc.querySelector('.gd-next')]).join(',') === 'Entrée' &&
      win.__sfx.length === 4 && win.__sfx.join(',') === '523.25,659.25,783.99,1046.5',
      'drill grammaire : bonne réponse → retour immédiat, étape suivante (keycap Entrée) et son encourageant');
    doc.dispatchEvent(new win.KeyboardEvent('keydown', { key: 'Enter', bubbles: true, cancelable: true }));
    ok(/Question 2 \/ 3/.test(doc.querySelector('.gd-step').textContent) &&
      /Je n'ai/.test(doc.querySelector('.gd-prompt').textContent),
      'drill grammaire : Entrée passe à la question 2');
    const opts2 = [...doc.querySelectorAll('.gd-opt')];
    const idx2 = opts2.findIndex(b => b.textContent === 'rien');
    doc.dispatchEvent(new win.KeyboardEvent('keydown', { key: String(idx2 + 1), bubbles: true, cancelable: true }));
    ok(idx2 >= 0 && win.__sfx.length === 8 && !!doc.querySelector('.gd-fb.ok') &&
      keycaps(doc.querySelectorAll('.gd-opt.ok')).join(',') === String(idx2 + 1),
      'drill grammaire : touche chiffre → bonne réponse à la question 2 et nouveau son');
    doc.dispatchEvent(new win.KeyboardEvent('keydown', { key: 'Enter', bubbles: true, cancelable: true }));
    ok(/Question 3 \/ 3/.test(doc.querySelector('.gd-step').textContent) &&
      /Quelle phrase est correcte/.test(doc.querySelector('.gd-prompt').textContent),
      'drill grammaire : question 3');
    click(doc, win, optByText(doc, 'Je ne vois pas personne.'));
    ok(!!doc.querySelector('.gd-fb.ko') && /Réponse attendue : Je ne vois personne/.test(doc.querySelector('.gd-fb').textContent) &&
      !!doc.querySelector('.gd-opt.ko') && !!doc.querySelector('.gd-opt.ok') &&
      /Après ne… pas/.test(doc.querySelector('.gd-why').textContent) &&
      /Voir le bilan/.test(doc.querySelector('.gd-next').textContent) &&
      win.__sfx.length === 8,
      'drill grammaire : mauvaise réponse → bonne option, explication et rappel, sans son');
    click(doc, win, doc.querySelector('.gd-next'));
    ok(doc.querySelector('.gd-score').textContent === '2/3' &&
      /Bien joué/.test(doc.querySelector('.gd-verdict').textContent) &&
      /2 bonne\(s\) réponse\(s\) sur 3/.test(doc.querySelector('.gd-summary .note').textContent) &&
      /Niveau : Bien/.test(doc.querySelector('.gd-summary .note').textContent) &&
      keycaps([doc.querySelector('.gd-continue')]).join(',') === 'Entrée',
      'drill grammaire : bilan 2/3 → niveau « Bien » et keycap Entrée sur Continuer');
    const fiche = doc.querySelector('.gd-fiche');
    ok(!!fiche && /Revoir la règle/.test(fiche.querySelector('summary').textContent),
      'drill grammaire : fiche complète repliable sur le bilan');
    fiche.open = true;
    const ficheExpl = doc.querySelector('.gd-fiche .expl.rich');
    ok(!!ficheExpl && /Les règles/.test(ficheExpl.querySelector('h5').textContent) &&
      !!ficheExpl.querySelector('.ex-ex') && !!ficheExpl.querySelector('.ex-pieges s'),
      'drill grammaire : fiche formatée comme parcours.html (titres, exemples, pièges)');
    click(doc, win, doc.querySelector('.gd-continue'));
    ok(/Session terminée : 1 carte\(s\) révisée\(s\)/.test(doc.querySelector('#qbody .empty').textContent),
      'drill grammaire : fin de session comptée');
    const stG = JSON.parse(win.localStorage.getItem(SRS.KEY));
    ok(stG.items['lecon-ai.html|gram:a2:G2'].st === 2 && stG.items['lecon-ai.html|gram:a2:G2'].reps === 1 &&
      stG.activity.slice(-1)[0].k === 'rev' && stG.activity.slice(-1)[0].g === 2,
      'drill grammaire : score 2/3 → note Bien programmée et activité enregistrée');
    dom.window.close();

    dom = await loadPage('progres.html', w => {
      w.localStorage.setItem('fr-lang', 'en');
      addSfxMock(w);
      const it = SRS.newItem({ lesson: 'lecon-accueil-client.html', key: 'gram:b1:G1', type: 'grammaire',
        term: 'G1 — Vouloir que + subjonctif', gloss: '',
        example: 'Pour exprimer une volonté, vouloir que et il faut que demandent le subjonctif.', audio: '', level: 'b1' });
      it.last = Date.now();
      const st = SRS.emptyDoc();
      st.items['lecon-accueil-client.html|gram:b1:G1'] = it;
      w.localStorage.setItem(SRS.KEY, JSON.stringify(st));
    });
    win = dom.window; doc = win.document;
    await delay(80);
    ok(!!doc.querySelector('.gd-input') && doc.querySelector('.gd-check').textContent === 'Check' &&
      keycaps([doc.querySelector('.gd-check')]).join(',') === 'Enter' &&
      /Question 1 \/ 3/.test(doc.querySelector('.gd-step').textContent) &&
      /Je veux qu’il ___ \(garder\)/.test(doc.querySelector('.gd-prompt').textContent),
      'drill grammaire EN : question à saisir, interface traduite et keycap Enter');
    let gInput = doc.querySelector('.gd-input');
    gInput.value = 'mange';
    gInput.dispatchEvent(new win.Event('input', { bubbles: true }));
    click(doc, win, doc.querySelector('.gd-check'));
    ok(!!doc.querySelector('.gd-fb.ko') && /Expected answer: garde/.test(doc.querySelector('.gd-fb').textContent) &&
      /The present subjunctive is used after/.test(doc.querySelector('.gd-why').textContent) &&
      doc.querySelector('.gd-input').disabled && win.__sfx.length === 0,
      'drill grammaire EN : mauvaise réponse → réponse attendue et rappel traduits, sans son');
    click(doc, win, doc.querySelector('[data-lang-btn="zh"]'));
    ok(/第 1 \/ 3 题/.test(doc.querySelector('.gd-step').textContent) &&
      /正确答案：garde/.test(doc.querySelector('.gd-fb.ko').textContent) &&
      /虚拟式现在时用在/.test(doc.querySelector('.gd-why').textContent) &&
      doc.querySelector('.gd-input').disabled,
      'drill grammaire 中文 : changement de langue en cours de question, état conservé');
    click(doc, win, doc.querySelector('[data-lang-btn="en"]'));
    click(doc, win, doc.querySelector('.gd-next'));
    gInput = doc.querySelector('.gd-input');
    gInput.value = 'prépariez';
    gInput.dispatchEvent(new win.Event('input', { bubbles: true }));
    gInput.dispatchEvent(new win.KeyboardEvent('keydown', { key: 'Enter', bubbles: true, cancelable: true }));
    ok(!!doc.querySelector('.gd-fb.ok') && /Correct/.test(doc.querySelector('.gd-fb').textContent) &&
      win.__sfx.length === 4,
      'drill grammaire EN : bonne réponse à la question 2 (touche Entrée dans le champ) → son encourageant');
    click(doc, win, doc.querySelector('.gd-next'));
    gInput = doc.querySelector('.gd-input');
    gInput.value = 'puisse';
    gInput.dispatchEvent(new win.Event('input', { bubbles: true }));
    click(doc, win, doc.querySelector('.gd-check'));
    ok(win.__sfx.length === 8, 'drill grammaire EN : bonne réponse à la question 3 → nouveau son');
    click(doc, win, doc.querySelector('.gd-next'));
    ok(doc.querySelector('.gd-score').textContent === '2/3' &&
      /Well done/.test(doc.querySelector('.gd-verdict').textContent) &&
      /Review the rule/.test(doc.querySelector('.gd-fiche summary').textContent) &&
      keycaps([doc.querySelector('.gd-continue')]).join(',') === 'Enter',
      'drill grammaire EN : bilan 2/3, fiche « Review the rule » et keycap Enter');
    doc.querySelector('.gd-fiche').open = true;
    const enExpl = doc.querySelector('.gd-fiche .expl.rich');
    ok(!!enExpl && /The present subjunctive is used after/.test(enExpl.textContent) &&
      /Rules/.test(enExpl.querySelector('h5').textContent) &&
      !!enExpl.querySelector('.ex-forme') && !!enExpl.querySelector('.ex-ex .fr') &&
      !!enExpl.querySelector('.ex-pieges s'),
      'drill grammaire EN : fiche détaillée traduite et formatée');
    click(doc, win, doc.querySelector('.gd-continue'));
    const stGEn = JSON.parse(win.localStorage.getItem(SRS.KEY));
    ok(stGEn.items['lecon-accueil-client.html|gram:b1:G1'].st === 2 &&
      stGEn.activity.slice(-1)[0].g === 2 && win.__sfx.length === 8,
      'drill grammaire EN : bilan 2/3 → note Bien enregistrée, sans rejouer le son');
    dom.window.close();
  }

  // ---- Son encourageant sur les cartes de révision classiques ----
  {
    const click = (d, win, el) => el.dispatchEvent(new win.MouseEvent('click', { bubbles: true }));
    dom = await loadPage('progres.html', w => {
      addSfxMock(w);
      const st = SRS.emptyDoc();
      [['a', 'bonjour', 'hello'], ['b', 'merci', 'thanks'], ['c', 'au revoir', 'goodbye']].forEach(function (c) {
        const it = SRS.newItem({ lesson: 'lecon-x.html', key: c[0], type: 'mot',
          term: c[1], gloss: c[2], example: '', audio: '', level: 'a1' });
        it.last = Date.now();
        st.items['lecon-x.html|' + c[0]] = it;
      });
      w.localStorage.setItem(SRS.KEY, JSON.stringify(st));
    });
    win = dom.window; doc = win.document;
    await delay(80);
    click(doc, win, doc.querySelector('#qbody .reveal button'));
    click(doc, win, doc.querySelector('#qbody .grade button.g0'));
    ok(win.__sfx.length === 0, 'carte révision : Encore → aucun son');
    click(doc, win, doc.querySelector('#qbody .reveal button'));
    click(doc, win, doc.querySelector('#qbody .grade button.g1'));
    ok(win.__sfx.length === 4 && win.__sfx.join(',') === '523.25,659.25,783.99,1046.5',
      'carte révision : Difficile (réponse retrouvée) → carillon encourageant');
    click(doc, win, doc.querySelector('#qbody .reveal button'));
    click(doc, win, doc.querySelector('#qbody .grade button.g2'));
    ok(win.__sfx.length === 8, 'carte révision : Bien → nouveau carillon');
    dom.window.close();
  }

  // ---- Retour sur l'onglet pendant un drill de grammaire (sync au focus) ----
  {
    const click = (d, win, el) => el.dispatchEvent(new win.MouseEvent('click', { bubbles: true }));
    const optByText = (d, text) => [...d.querySelectorAll('.gd-opt')].find(b => b.textContent === text);
    let fetchGets = 0;
    dom = await loadPage('progres.html', w => {
      w.FR_CONFIG = { workerUrl: 'https://w.example', googleClientId: 'c.apps.googleusercontent.com' };
      w.localStorage.setItem('fr-lessons-session', JSON.stringify({
        token: 'sess-drill', sub: 's1', email: 'moi@example.com',
        exp: Math.floor(Date.now() / 1000) + 3600, touched: Date.now()
      }));
      const it = SRS.newItem({ lesson: 'lecon-ai.html', key: 'gram:a2:G2', type: 'grammaire',
        term: 'G2 — Les négations : pas du tout, jamais, pas plus que ça', gloss: '',
        example: '', audio: '', level: 'a2' });
      it.last = Date.now();
      const st = SRS.emptyDoc();
      st.items['lecon-ai.html|gram:a2:G2'] = it;
      w.localStorage.setItem(SRS.KEY, JSON.stringify(st));
      w.fetch = function (url, opts) {
        const method = (opts && opts.method) || 'GET';
        if (method === 'GET') {
          fetchGets++;
          // 1re synchro au chargement : rien ; synchro au focus : données distantes → changed = true
          const remote = fetchGets > 1
            ? { exo: { 'lecon-x.html|remote': [{ t: 1, last: 1, score: 1, total: 1 }] } }
            : {};
          return Promise.resolve({
            status: 200, ok: true,
            headers: { get: function () { return null; } },
            json: function () { return Promise.resolve(remote); }
          });
        }
        return Promise.resolve({
          status: 200, ok: true,
          headers: { get: function () { return null; } },
          json: function () { return Promise.resolve({}); }
        });
      };
    });
    win = dom.window; doc = win.document;
    await delay(160);
    click(doc, win, optByText(doc, 'personne'));
    click(doc, win, doc.querySelector('.gd-next'));
    ok(/Question 2 \/ 3/.test(doc.querySelector('.gd-step').textContent) &&
      /Je n'ai/.test(doc.querySelector('.gd-prompt').textContent),
      'drill grammaire : question 2 atteinte avant de changer d’onglet');
    win.dispatchEvent(new win.Event('focus'));
    await delay(220);
    ok(fetchGets >= 2 &&
      /Question 2 \/ 3/.test(doc.querySelector('.gd-step').textContent) &&
      /Je n'ai/.test(doc.querySelector('.gd-prompt').textContent) &&
      doc.querySelectorAll('.gd-dot.ok').length === 1 &&
      !!doc.querySelector('.gd-opt') &&
      !doc.querySelector('.gd-fb'),
      'drill grammaire : retour sur l’onglet (synchro au focus) → question 2 et progression conservées');
    dom.window.close();
  }

  // ---- Calendrier des activités passées ----
  {
    const now = new Date();
    const thisDay = new Date(now.getFullYear(), now.getMonth(), now.getDate() === 10 ? 11 : 10, 12);
    const prevDay = new Date(now.getFullYear(), now.getMonth() - 1, 15, 12);
    const iso = d => d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0');
    const L1 = 'lecon-france.html', L2 = 'lecon-ai.html';
    dom = await loadPage('progres.html', w => {
      const st = SRS.emptyDoc();
      st.activity = [
        { t: thisDay.getTime() + 1000, k: 'rev', lesson: L1, term: 'x', g: 2 },
        { t: thisDay.getTime() + 2000, k: 'rev', lesson: L1, term: 'y', g: 2, game: 'quiz', ok: 1 },
        { t: thisDay.getTime() + 3000, k: 'exo', lesson: L1, id: 'e1', score: 3, total: 4 },
        { t: thisDay.getTime() + 4000, k: 'rev', lesson: L2, term: 'z', g: 2 },
        { t: prevDay.getTime() + 1000, k: 'rev', lesson: L1, term: 'w', g: 2 }
      ];
      w.localStorage.setItem(SRS.KEY, JSON.stringify(st));
    });
    win = dom.window; doc = win.document;
    await delay(80);
    const cell = doc.querySelector('#calendar .cal-day[data-date="' + iso(thisDay) + '"]');
    ok(!!cell && cell.classList.contains('has') && cell.getAttribute('data-count') === '4' &&
      cell.querySelector('.cal-count').textContent === '4' &&
      /4 activité/.test(cell.title) && /révision/.test(cell.title) && /exercice/.test(cell.title),
      'calendrier : jour actif du mois, compteur et infobulle détaillée (' + (cell ? cell.title : 'absent') + ')');
    ok(doc.querySelector('#calendar .cal-day[data-date="' + iso(thisDay) + '"]').classList.contains('today') === false,
      'calendrier : jour actif non courant sans marque « aujourd’hui »');
    ok(/4 activité\(s\) · 1 jour\(s\) actif/.test(doc.querySelector('.cal-meta').textContent) &&
      /Survolez un jour pour le détail/.test(doc.querySelector('.cal-hint').textContent) &&
      doc.querySelectorAll('.cal-legend .cal-sw').length === 4 &&
      /Moins/.test(doc.querySelector('.cal-legend').textContent) &&
      /Plus/.test(doc.querySelector('.cal-legend').textContent),
      'calendrier : résumé du mois, aide au survol et légende d’intensité');
    cell.dispatchEvent(new win.MouseEvent('mouseenter'));
    const calPop = doc.querySelector('.cal-pop');
    ok(!!calPop && !calPop.hidden &&
      /4 activité/.test(calPop.querySelector('.cal-pop-total').textContent) &&
      /2 révision/.test(calPop.querySelector('.cal-tag.rev').textContent) &&
      /1 réponse\(s\) de jeu/.test(calPop.querySelector('.cal-tag.game').textContent) &&
      /1 exercice/.test(calPop.querySelector('.cal-tag.exo').textContent) &&
      calPop.querySelectorAll('.cal-pop-list li').length === 4 &&
      /Révision · « x » — Bien/.test(calPop.textContent) &&
      /Quiz éclair · « y » — juste/.test(calPop.textContent) &&
      /Exercice e1 — 3\/4/.test(calPop.textContent) &&
      /Révision · « z » — Bien/.test(calPop.textContent),
      'calendrier : survol d’un jour actif → infobulle riche (répartition et activités)');
    const idleCell = doc.querySelector('#calendar .cal-day[data-date="' +
      iso(new Date(now.getFullYear(), now.getMonth(), 1, 12)) + '"]');
    idleCell.dispatchEvent(new win.MouseEvent('mouseenter'));
    ok(!!calPop && !calPop.hidden && /0 activité/.test(calPop.querySelector('.cal-pop-total').textContent) &&
      /Aucune activité ce jour-là/.test(calPop.querySelector('.cal-pop-empty').textContent),
      'calendrier : survol d’un jour sans activité → message dédié');
    idleCell.dispatchEvent(new win.MouseEvent('mouseleave'));
    ok(calPop.hidden, 'calendrier : l’infobulle disparaît à la sortie du jour');
    doc.querySelector('#calendar .cal-prev').dispatchEvent(new win.MouseEvent('click', { bubbles: true }));
    const prevCell = doc.querySelector('#calendar .cal-day[data-date="' + iso(prevDay) + '"]');
    ok(!!prevCell && prevCell.getAttribute('data-count') === '1' && prevCell.classList.contains('has') &&
      /1 activité\(s\) · 1 jour\(s\) actif/.test(doc.querySelector('.cal-meta').textContent),
      'calendrier : mois précédent consultable, activité passée et résumé affichés');
    doc.querySelector('[data-lang-btn="en"]').dispatchEvent(new win.MouseEvent('click', { bubbles: true }));
    const prevCellEn = doc.querySelector('#calendar .cal-day[data-date="' + iso(prevDay) + '"]');
    ok(!!prevCellEn && doc.querySelector('#calendar .cal-dow div').textContent === 'Mon' &&
      /1 activity/.test(prevCellEn.title) && /review/.test(prevCellEn.title) &&
      /1 activity\(ies\) · 1 active day/.test(doc.querySelector('.cal-meta').textContent) &&
      /Hover a day for details/.test(doc.querySelector('.cal-hint').textContent),
      'calendrier EN : mois, résumé et infobulle traduits');
    prevCellEn.dispatchEvent(new win.MouseEvent('mouseenter'));
    const calPopEn = doc.querySelector('.cal-pop');
    ok(!!calPopEn && !calPopEn.hidden && /1 activity/.test(calPopEn.querySelector('.cal-pop-total').textContent) &&
      /1 review/.test(calPopEn.querySelector('.cal-tag.rev').textContent) &&
      /Review · « w » — Good/.test(calPopEn.textContent),
      'calendrier EN : détail au survol traduit');
    doc.querySelector('[data-lang-btn="zh"]').dispatchEvent(new win.MouseEvent('click', { bubbles: true }));
    const prevCellZh = doc.querySelector('#calendar .cal-day[data-date="' + iso(prevDay) + '"]');
    ok(doc.querySelector('#calendar .cal-dow div').textContent === '一' &&
      !!prevCellZh && /1 次活动/.test(prevCellZh.title) && /复习/.test(prevCellZh.title) &&
      /1 次活动 · 1 个活跃日/.test(doc.querySelector('.cal-meta').textContent) &&
      /悬停日期查看详情/.test(doc.querySelector('.cal-hint').textContent),
      'calendrier 中文 : mois, résumé et infobulle traduits');
    dom.window.close();
  }

  dom = await loadPage('progres.html', w => {
    const st = SRS.emptyDoc();
    st.activity = [
      { t: 1000, k: 'rev', lesson: 'l', term: 'x', g: 2 },
      { t: 1000, k: 'rev', lesson: 'l', term: 'x', g: 2 },
      { t: 2000, k: 'rev', lesson: 'l', term: 'y', g: 2 }
    ];
    w.localStorage.setItem(SRS.KEY, JSON.stringify(st));
  });
  win = dom.window; doc = win.document;
  await delay(80);
  const statN = Array.prototype.map.call(doc.querySelectorAll('.stat .n'), e => e.textContent);
  ok(statN[4] === '2', 'doc gonflé : « Révisions » dédupliqué au chargement (' + statN[4] + ')');
  dom.window.close();

  dom = await loadPage('progres.html');
  win = dom.window; doc = win.document;
  await delay(80);
  const pform = doc.getElementById('priv-form');
  ok(pform.hidden && doc.querySelectorAll('.plesson').length === 0, 'leçons privées : formulaire masqué, liste vide au départ');
  doc.getElementById('priv-new').dispatchEvent(new win.MouseEvent('click', { bubbles: true }));
  ok(!pform.hidden && /^\d{4}-\d{2}-\d{2}$/.test(doc.getElementById('pf-date').value), 'nouveau : formulaire ouvert, date du jour pré-remplie');
  doc.getElementById('pf-url').value = 'javascript:alert(1)';
  doc.getElementById('pf-name').value = 'Cours avec Marie';
  pform.dispatchEvent(new win.Event('submit', { bubbles: true, cancelable: true }));
  ok(!pform.hidden && /Lien invalide/.test(doc.getElementById('pf-msg').textContent), 'lien javascript: refusé');
  doc.getElementById('pf-url').value = 'https://meet.example/abc';
  doc.getElementById('pf-notes').value = 'Le subjonctif';
  pform.dispatchEvent(new win.Event('submit', { bubbles: true, cancelable: true }));
  let pst = JSON.parse(win.localStorage.getItem(SRS.KEY));
  const pid = Object.keys(pst.priv)[0];
  ok(pform.hidden && pid && pst.priv[pid].name === 'Cours avec Marie', 'leçon privée créée et enregistrée');
  let pbox = doc.querySelector('.plesson');
  const plink = pbox.querySelector('a.plink');
  ok(plink && plink.getAttribute('href') === 'https://meet.example/abc' && plink.target === '_blank' && /noopener/.test(plink.rel), 'lien de la leçon : nouvel onglet, noopener');
  ok(/Le subjonctif/.test(pbox.querySelector('.pnotes').textContent), 'notes affichées');
  const chips = Array.prototype.map.call(doc.querySelectorAll('.chip'), c => c.textContent);
  ok(chips.length === 13 && chips[12] === 'Cours avec Marie' && doc.querySelectorAll('.chip.priv').length === 1, 'filtre : puce pour la leçon privée');
  const pta = pbox.querySelector('.padd textarea');
  ok(!pbox.querySelector('.padd').hidden, 'après création : zone d’ajout de cartes ouverte');
  pta.value = 'le subjonctif = the subjunctive\nil faut que = it is necessary that = Il faut que tu viennes.';
  pta.dispatchEvent(new win.Event('input', { bubbles: true }));
  pbox.querySelector('.p-add-ok').dispatchEvent(new win.MouseEvent('click', { bubbles: true }));
  pst = JSON.parse(win.localStorage.getItem(SRS.KEY));
  ok(Object.keys(pst.items).filter(k => k.indexOf('prive:' + pid + '|') === 0).length === 2, '2 cartes privées ajoutées');
  pbox = doc.querySelector('.plesson');
  ok(/2 carte\(s\)/.test(pbox.querySelector('.pmeta').textContent) && pbox.querySelectorAll('.pcards li').length === 2, 'compteur et liste des cartes mis à jour');
  ok(/1 \/ 2/.test(doc.getElementById('qcount').textContent), 'file de révision alimentée (' + doc.getElementById('qcount').textContent + ')');
  ok(/^Cours avec Marie · /.test(doc.querySelector('#qbody .tag').textContent) && !/undefined/.test(doc.querySelector('#qbody .tag').textContent), 'carte : étiquette = nom de la leçon privée (« ' + doc.querySelector('#qbody .tag').textContent + ' »)');
  pbox.querySelector('.p-review').dispatchEvent(new win.MouseEvent('click', { bubbles: true }));
  ok(doc.querySelector('.chip.priv').classList.contains('on'), '« Réviser » sélectionne le filtre de la leçon privée');
  doc.querySelector('.plesson .p-edit').dispatchEvent(new win.MouseEvent('click', { bubbles: true }));
  ok(!pform.hidden && doc.getElementById('pf-name').value === 'Cours avec Marie', 'modifier : formulaire pré-rempli');
  doc.getElementById('pf-name').value = 'Cours avec Marie — subjonctif';
  pform.dispatchEvent(new win.Event('submit', { bubbles: true, cancelable: true }));
  pst = JSON.parse(win.localStorage.getItem(SRS.KEY));
  ok(Object.keys(pst.priv).length === 1 && pst.priv[pid].name === 'Cours avec Marie — subjonctif', 'modifier : renommée sur place');
  ok(doc.querySelector('.chip.priv').textContent === 'Cours avec Marie — subjonctif', 'puce renommée');
  doc.querySelector('.plesson .pcards li button').dispatchEvent(new win.MouseEvent('click', { bubbles: true }));
  pst = JSON.parse(win.localStorage.getItem(SRS.KEY));
  ok(Object.keys(pst.items).length === 1 && doc.querySelectorAll('.plesson .pcards li').length === 1, '× retire une carte de la leçon privée');
  win.confirm = function () { return true; };
  doc.querySelector('.plesson .p-del').dispatchEvent(new win.MouseEvent('click', { bubbles: true }));
  pst = JSON.parse(win.localStorage.getItem(SRS.KEY));
  ok(doc.querySelectorAll('.plesson').length === 0 && Object.keys(pst.items).length === 0 && pst.priv[pid].deleted > 0, 'supprimer : leçon + cartes retirées (tombstone)');
  ok(doc.querySelectorAll('.chip').length === 12 && doc.querySelector('.chip').classList.contains('on'), 'supprimer : puce retirée, filtre remis sur « Toutes »');
  dom.window.close();

  dom = await loadPage('progres.html', w => withSession(w, {
    idToken: mkJwt({ sub: 's1', email: 'moi@example.com', exp: 9999999999, picture: PICTURE }),
    sub: 's1', email: 'moi@example.com', exp: 9999999999
  }));
  win = dom.window; doc = win.document;
  await delay(80);
  let av = doc.getElementById('sync-avatar');
  ok(av.style.display !== 'none' && av.getAttribute('src') === PICTURE, 'Mes progrès : photo affichée après connexion (via le jeton)');
  ok(doc.getElementById('sync-in').style.display !== 'none' && /moi@example\.com/.test(doc.getElementById('sync-email').textContent), 'Mes progrès : section « connecté » visible');
  dom.window.close();

  dom = await loadPage('progres.html', w => withSession(w, {
    idToken: 'jeton-sans-photo', sub: 's1', email: 'moi@example.com', exp: 9999999999
  }));
  win = dom.window; doc = win.document;
  await delay(80);
  av = doc.getElementById('sync-avatar');
  ok(av.style.display === 'none', 'Mes progrès : photo masquée si le jeton n’en contient pas');
  dom.window.close();

  console.log('== widget connexion / synchronisation (coin supérieur)');
  {
    dom = await loadPage('index.html');
    win = dom.window; doc = win.document;
    await delay(60);
    ok(!!doc.getElementById('sync-widget') && !!doc.getElementById('sync-widget-style') &&
      doc.getElementById('sync-widget-label').textContent === 'Progrès locaux' &&
      doc.querySelector('header') && doc.documentElement.classList.contains('has-sync-widget'),
      'index : widget visible dans le coin supérieur (Progrès locaux sans config)');
    ok(/position:\s*absolute;\s*top:\s*10px;\s*right:\s*12px/.test(doc.getElementById('sync-widget-style').textContent) &&
      /padding-top:\s*3\.6rem/.test(doc.getElementById('sync-widget-style').textContent),
      'widget : épinglé en haut à droite, en-tête dégagé');
    doc.getElementById('sync-widget-btn').dispatchEvent(new win.MouseEvent('click', { bubbles: true }));
    ok(!doc.getElementById('sync-widget-panel').hidden &&
      /Synchronisation non configurée/.test(doc.getElementById('sync-widget-panel').textContent),
      'index : panneau explique la synchronisation non configurée');
    doc.body.dispatchEvent(new win.MouseEvent('click', { bubbles: true }));
    ok(doc.getElementById('sync-widget-panel').hidden, 'widget sync : clic extérieur referme le panneau');
    const idxSrc = fs.readFileSync(path.join(PROJ, 'index.html'), 'utf8');
    ok(/<script src="config\.js"><\/script>\s*<script src="srs\.js">/.test(idxSrc),
      'index : config.js chargé avant srs.js (connexion possible depuis l’accueil)');
    dom.window.close();

    dom = await loadPage('lecon-accueil-client.html', w => {
      w.FR_CONFIG = { workerUrl: 'https://w.example', googleClientId: 'c.apps.googleusercontent.com' };
    });
    win = dom.window; doc = win.document;
    await delay(80);
    ok(doc.getElementById('sync-widget-label').textContent === 'Se connecter' &&
      doc.getElementById('sync-widget-btn').className.indexOf('signin') >= 0,
      'page de leçon configurée sans session : bouton « Se connecter » en haut');
    doc.getElementById('sync-widget-btn').dispatchEvent(new win.MouseEvent('click', { bubbles: true }));
    const outPanel = doc.getElementById('sync-widget-panel');
    ok(!outPanel.hidden && /Connectez-vous avec Google/.test(outPanel.textContent) &&
      !!doc.getElementById('sync-widget-gsi'), 'widget déconnecté : panneau avec bouton Google');
    // panneau : fermeture par Échap
    doc.dispatchEvent(new win.KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
    ok(outPanel.hidden, 'widget sync : Échap referme le panneau');
    dom.window.close();

    // session + fetch simulé → statut Synchronisé puis bouton « Synchroniser maintenant »
    const calls = [];
    dom = await loadPage('parcours.html', w => {
      w.FR_CONFIG = { workerUrl: 'https://w.example', googleClientId: 'c.apps.googleusercontent.com' };
      const exp = Math.floor(Date.now() / 1000) + 3600;
      w.localStorage.setItem('fr-lessons-session', JSON.stringify({
        idToken: 'jeton', sub: 's1', email: 'moi@example.com', exp: exp, picture: ''
      }));
      w.fetch = function (url, opts) {
        calls.push((opts && opts.method) || 'GET');
        return Promise.resolve({ status: 200, ok: true, json: function () { return Promise.resolve({}); } });
      };
    });
    win = dom.window; doc = win.document;
    await delay(160);
    const w = doc.getElementById('sync-widget');
    ok(w.querySelector('#sync-widget-label').textContent === 'Synchronisé' &&
      w.querySelector('#sync-widget-btn').className.indexOf('ok') >= 0 &&
      w.querySelector('#sync-widget-sub').textContent === 'moi@example.com' &&
      Number(win.localStorage.getItem('fr-lessons-sync-last')) > 0 && calls.length === 2,
      'widget connecté : synchronisation au chargement → Synchronisé (GET + PUT)');
    w.querySelector('#sync-widget-btn').dispatchEvent(new win.MouseEvent('click', { bubbles: true }));
    const inPanel = doc.getElementById('sync-widget-panel');
    ok(/Synchronisé/.test(inPanel.textContent) && /Dernière synchro/.test(inPanel.textContent) &&
      !!inPanel.querySelector('[data-sync-action="sync"]'), 'widget connecté : panneau avec statut et dernière synchro');
    const before = calls.length;
    inPanel.querySelector('[data-sync-action="sync"]').dispatchEvent(new win.MouseEvent('click', { bubbles: true }));
    await delay(90);
    ok(calls.length === before + 2 && doc.getElementById('sync-widget-label').textContent === 'Synchronisé',
      'widget connecté : « Synchroniser maintenant » relance GET + PUT');
    dom.window.close();

    // erreur de synchronisation → statut visible
    dom = await loadPage('parcours.html', w => {
      w.FR_CONFIG = { workerUrl: 'https://w.example', googleClientId: 'c.apps.googleusercontent.com' };
      const exp = Math.floor(Date.now() / 1000) + 3600;
      w.localStorage.setItem('fr-lessons-session', JSON.stringify({ idToken: 'jeton', sub: 's1', email: 'moi@example.com', exp: exp }));
      w.fetch = function () { return Promise.resolve({ status: 500, ok: false, json: function () { return Promise.resolve({}); } }); };
    });
    win = dom.window; doc = win.document;
    await delay(160);
    ok(doc.getElementById('sync-widget-label').textContent === 'Synchro impossible' &&
      doc.getElementById('sync-widget-btn').className.indexOf('error') >= 0 && doc.getElementById('sync-widget-panel').hidden === true,
      'widget connecté : échec réseau → « Synchro impossible » visible en haut');
    dom.window.close();

    // persistance du statut sur une autre page (progres) avec la même préférence de session
    dom = await loadPage('progres.html', w => {
      w.FR_CONFIG = { workerUrl: 'https://w.example', googleClientId: 'c.apps.googleusercontent.com' };
      const exp = Math.floor(Date.now() / 1000) + 3600;
      w.localStorage.setItem('fr-lessons-session', JSON.stringify({ idToken: 'jeton', sub: 's1', email: 'moi@example.com', exp: exp }));
      w.fetch = function () { return Promise.resolve({ status: 200, ok: true, json: function () { return Promise.resolve({}); } }); };
    });
    win = dom.window; doc = win.document;
    await delay(160);
    ok(!!doc.getElementById('sync-widget') && doc.getElementById('sync-widget-label').textContent === 'Synchronisé' &&
      doc.getElementById('sync-in').style.display !== 'none',
      'progres : widget en haut + panneau Sync de la page synchronisés');
    dom.window.close();

    // ---- session Worker 30 jours glissants ----
    const SESSION_TTL = 30 * 86400;
    const sessionCalls = [];
    const renewedExp = Math.floor(Date.now() / 1000) + SESSION_TTL;
    dom = await loadPage('parcours.html', w => {
      w.FR_CONFIG = { workerUrl: 'https://w.example', googleClientId: 'c.apps.googleusercontent.com' };
      w.localStorage.setItem('fr-lessons-session', JSON.stringify({
        token: 'sess-abc', sub: 's1', email: 'moi@example.com',
        exp: Math.floor(Date.now() / 1000) + 60, picture: '', touched: Date.now()
      }));
      w.fetch = function (url, opts) {
        const method = (opts && opts.method) || 'GET';
        const auth = (opts && opts.headers && opts.headers.Authorization) || '';
        sessionCalls.push(method + ' ' + url + ' ' + auth);
        return Promise.resolve({
          status: 200, ok: true,
          headers: { get: function (h) { return h === 'X-Session-Expires' ? String(renewedExp) : null; } },
          json: function () { return Promise.resolve({}); }
        });
      };
    });
    win = dom.window; doc = win.document;
    await delay(160);
    const sessStored = JSON.parse(win.localStorage.getItem('fr-lessons-session'));
    ok(sessionCalls.length === 2 &&
      sessionCalls[0] === 'GET https://w.example/progress Bearer sess-abc' &&
      sessionCalls[1] === 'PUT https://w.example/progress Bearer sess-abc' &&
      sessStored.token === 'sess-abc' && sessStored.exp === renewedExp &&
      doc.getElementById('sync-widget-label').textContent === 'Synchronisé',
      'session 30 j : GET/PUT utilisent le jeton de session et prolongent l’expiration depuis X-Session-Expires');
    dom.window.close();

    const exchangeCalls = [];
    const exchangeExp = Math.floor(Date.now() / 1000) + SESSION_TTL;
    const googleCred = mkJwt({
      sub: 's1', email: 'moi@example.com', exp: Math.floor(Date.now() / 1000) + 3600, picture: PICTURE
    });
    dom = await loadPage('progres.html', w => {
      w.FR_CONFIG = { workerUrl: 'https://w.example', googleClientId: 'c.apps.googleusercontent.com' };
      w.fetch = function (url, opts) {
        const method = (opts && opts.method) || 'GET';
        const auth = (opts && opts.headers && opts.headers.Authorization) || '';
        exchangeCalls.push(method + ' ' + url + ' ' + auth);
        if (url === 'https://w.example/session' && method === 'POST') {
          return Promise.resolve({
            status: 200, ok: true,
            json: function () {
              return Promise.resolve({ token: 'sess-new', exp: exchangeExp, sub: 's1', email: 'moi@example.com' });
            }
          });
        }
        return Promise.resolve({
          status: 200, ok: true,
          headers: { get: function (h) { return h === 'X-Session-Expires' ? String(exchangeExp) : null; } },
          json: function () { return Promise.resolve({}); }
        });
      };
    });
    win = dom.window; doc = win.document;
    await delay(80);
    win.SRS.handleCredential({ credential: googleCred });
    await delay(220);
    const exStored = JSON.parse(win.localStorage.getItem('fr-lessons-session'));
    ok(exchangeCalls[0] === 'POST https://w.example/session Bearer ' + googleCred &&
      exchangeCalls.length === 3 &&
      exchangeCalls[1] === 'GET https://w.example/progress Bearer sess-new' &&
      exchangeCalls[2] === 'PUT https://w.example/progress Bearer sess-new' &&
      exStored.token === 'sess-new' && !exStored.idToken && exStored.sub === 's1' &&
      exStored.email === 'moi@example.com' && exStored.exp === exchangeExp && exStored.picture === PICTURE &&
      doc.getElementById('sync-widget-label').textContent === 'Synchronisé' &&
      doc.getElementById('sync-in').style.display !== 'none',
      'connexion : le jeton Google est échangé contre une session 30 jours, puis la synchro utilise ce jeton');
    dom.window.close();

    const touchCalls = [];
    const oldTouch = Date.now() - 2 * 3600 * 1000;
    const touchExp = Math.floor(Date.now() / 1000) + SESSION_TTL;
    dom = await loadPage('index.html', w => {
      w.FR_CONFIG = { workerUrl: 'https://w.example', googleClientId: 'c.apps.googleusercontent.com' };
      w.localStorage.setItem('fr-lessons-session', JSON.stringify({
        token: 'sess-touch', sub: 's1', email: 'moi@example.com',
        exp: Math.floor(Date.now() / 1000) + 60, picture: '', touched: oldTouch
      }));
      w.fetch = function (url, opts) {
        const method = (opts && opts.method) || 'GET';
        const auth = (opts && opts.headers && opts.headers.Authorization) || '';
        touchCalls.push(method + ' ' + url + ' ' + auth);
        return Promise.resolve({
          status: 200, ok: true,
          json: function () { return Promise.resolve({ exp: touchExp, sub: 's1', email: 'moi@example.com' }); }
        });
      };
    });
    win = dom.window; doc = win.document;
    await delay(120);
    const touchedStored = JSON.parse(win.localStorage.getItem('fr-lessons-session'));
    ok(touchCalls.length === 1 &&
      touchCalls[0] === 'GET https://w.example/session Bearer sess-touch' &&
      touchedStored.exp === touchExp && touchedStored.touched > oldTouch &&
      doc.getElementById('sync-widget-label').textContent === 'Connecté',
      'session glissante : ouverture d’une page > 1 h après le dernier renouvellement → GET /session prolonge 30 jours');
    dom.window.close();

    const signOutCalls = [];
    dom = await loadPage('index.html', w => {
      w.FR_CONFIG = { workerUrl: 'https://w.example', googleClientId: 'c.apps.googleusercontent.com' };
      w.localStorage.setItem('fr-lessons-session', JSON.stringify({
        token: 'sess-out', sub: 's1', email: 'moi@example.com',
        exp: Math.floor(Date.now() / 1000) + SESSION_TTL, picture: '', touched: Date.now()
      }));
      w.fetch = function (url, opts) {
        signOutCalls.push(((opts && opts.method) || 'GET') + ' ' + url);
        return Promise.resolve({ status: 200, ok: true, json: function () { return Promise.resolve({ ok: true }); } });
      };
    });
    win = dom.window; doc = win.document;
    await delay(80);
    doc.getElementById('sync-widget-btn').dispatchEvent(new win.MouseEvent('click', { bubbles: true }));
    doc.querySelector('#sync-widget-panel [data-sync-action="logout"]').dispatchEvent(new win.MouseEvent('click', { bubbles: true }));
    ok(signOutCalls.length === 1 && signOutCalls[0] === 'DELETE https://w.example/session' &&
      !win.localStorage.getItem('fr-lessons-session') &&
      doc.getElementById('sync-widget-label').textContent === 'Se connecter',
      'déconnexion : DELETE /session révoque la session côté Worker et efface le jeton local');
    dom.window.close();

    const expiredCalls = [];
    dom = await loadPage('index.html', w => {
      w.FR_CONFIG = { workerUrl: 'https://w.example', googleClientId: 'c.apps.googleusercontent.com' };
      w.localStorage.setItem('fr-lessons-session', JSON.stringify({
        token: 'sess-expired', sub: 's1', email: 'moi@example.com',
        exp: Math.floor(Date.now() / 1000) + 60, picture: '', touched: Date.now()
      }));
      w.fetch = function (url, opts) {
        expiredCalls.push(((opts && opts.method) || 'GET') + ' ' + url);
        return Promise.resolve({ status: 401, ok: false, json: function () { return Promise.resolve({}); } });
      };
    });
    win = dom.window; doc = win.document;
    await delay(80);
    win.SRS.renewSession();
    await delay(80);
    ok(expiredCalls.length === 1 && expiredCalls[0] === 'GET https://w.example/session' &&
      !win.localStorage.getItem('fr-lessons-session') &&
      doc.getElementById('sync-widget-label').textContent === 'Se connecter',
      'session révoquée/expirée côté Worker (401) : le jeton local est effacé, retour à « Se connecter »');
    dom.window.close();
  }

  console.log('== salle de jeux');
  {
    dom = await loadPage('progres.html', w => addSfxMock(w));
    win = dom.window; doc = win.document;
    await delay(60);
    const DECK2 = JSON.parse(doc.getElementById('deck').textContent);
    const arc = doc.getElementById('arcade');
    const clickA = el => el.dispatchEvent(new win.MouseEvent('click', { bubbles: true }));
    ok(!!arc && /^Catalogue complet \(\d+ cartes\)$/.test(doc.getElementById('arcade-pool').textContent),
      'salle de jeux : carte présente, pool catalogue sans cartes enregistrées (' + doc.getElementById('arcade-pool').textContent + ')');
    ok(doc.querySelectorAll('#prog-nav a').length === 5 &&
      ['review', 'jeux', 'parcours', 'suivi', 'sauvegarde'].every(id => !!doc.getElementById(id)) &&
      doc.querySelector('#prog-nav a[href="#jeux"]') && /Réviser/.test(doc.getElementById('prog-nav').textContent),
      'progres : navigation collante vers Réviser, Salle de jeux, Parcours, Suivi, Sauvegarde');
    ok(doc.querySelectorAll('#arcade-tabs .arcade-tab').length === 3 &&
      doc.querySelector('#arcade-tabs .arcade-tab[data-game="quiz"]').classList.contains('on') &&
      doc.getElementById('arcade-best').textContent === 'Pas encore de record — à toi de jouer !',
      'salle de jeux : 3 onglets (Quiz éclair, Association, Course au chrono), aucun record');
    const answerArcade = good => {
      const prompt = doc.querySelector('#arcade-stage .arcade-prompt');
      const dir = prompt.getAttribute('data-dir');
      const quoted = /« (.+) »/.exec(prompt.textContent)[1];
      const opts = [...doc.querySelectorAll('#arcade-stage .arcade-opt')];
      const optsTxt = opts.map(b => b.textContent);
      const item = DECK2.items.find(x => (dir === 'fr' ? x.t === quoted && optsTxt.indexOf(x.g) >= 0
                                                    : x.g === quoted && optsTxt.indexOf(x.t) >= 0));
      const want = dir === 'fr' ? item.g : item.t;
      clickA(good ? opts.find(b => b.textContent === want) : opts.find(b => b.textContent !== want));
      return item;
    };

    clickA(doc.getElementById('arcade-start'));
    ok(doc.querySelectorAll('#arcade-stage .arcade-opt').length === 4 &&
      /Question 1 \/ 5/.test(doc.querySelector('.arcade-status').textContent) &&
      doc.querySelectorAll('.arcade-dot').length === 5, 'quiz éclair : 5 questions, 4 propositions');
    const qFirst = answerArcade(true);
    ok(!!doc.querySelector('.arcade-fb.ok') && /Bonne réponse/.test(doc.querySelector('.arcade-fb').textContent) &&
      doc.querySelectorAll('.arcade-opt.correct').length === 1 &&
      /1 bonne réponse/.test(doc.querySelector('.arcade-score').textContent) &&
      win.__sfx.length === 4 && win.__sfx.join(',') === '523.25,659.25,783.99,1046.5',
      'quiz : bonne réponse → feedback vert, score 1 et son encourageant');
    let gameDoc = JSON.parse(win.localStorage.getItem(SRS.KEY) || '{}');
    const firstKey = qFirst.l + '|' + (qFirst.k || qFirst.t);
    ok(!!gameDoc.items[firstKey] && gameDoc.items[firstKey].st === 2 && gameDoc.items[firstKey].reps === 1 &&
      gameDoc.items[firstKey].ivl === 1 && gameDoc.activity.some(e => e.k === 'rev' && e.game === 'quiz' && e.term === qFirst.t && e.ok === 1),
      'jeu → révisions : bonne réponse ajoute la carte au paquet (Acquis, 1 j) et une activité de révision');
    clickA(doc.querySelector('.arcade-next'));
    for (let k = 0; k < 4; k++) { answerArcade(true); clickA(doc.querySelector('.arcade-next')); }
    ok(!!doc.querySelector('.arcade-done') && doc.querySelector('.arcade-done-score').textContent === '5 / 5' &&
      /Sans faute/.test(doc.querySelector('.arcade-done-title').textContent) &&
      /Nouveau record/.test(doc.querySelector('.arcade-done').textContent), 'quiz terminé : 5/5, sans faute, nouveau record');
    gameDoc = JSON.parse(win.localStorage.getItem(SRS.KEY) || '{}');
    ok(Object.keys(gameDoc.items).length === 5 && gameDoc.activity.filter(e => e.k === 'rev' && e.game === 'quiz').length === 5 &&
      /5 cartes mises à jour/.test(doc.querySelector('.arcade-learned').textContent) &&
      doc.getElementById('arcade-pool').textContent === 'Toutes tes cartes (5 cartes)' &&
      doc.querySelectorAll('#quests .quest')[0].querySelector('.q-meta').textContent === '5/10',
      'jeu → révisions : 5 cartes au paquet (plus dues), 5 révisions, quête « Réviser 10 cartes » à 5/10');
    ok(doc.querySelectorAll('#stats .stat')[3].querySelector('.n').textContent === '5' &&
      doc.querySelectorAll('#stats .stat')[4].querySelector('.n').textContent === '5',
      'jeu → tableau de bord : 5 cartes acquises et 5 révisions affichées');
    let ast = JSON.parse(win.localStorage.getItem('fr-salle-jeux-v1'));
    ok(ast.best.quiz.score === 5 && ast.best.quiz.total === 5 && /5\/5/.test(doc.getElementById('arcade-best').textContent),
      'quiz : record 5/5 enregistré et affiché');

    clickA([...doc.querySelectorAll('.arcade-done .btn')].find(b => b.textContent === 'Rejouer'));
    const qWrong = answerArcade(false);
    ok(!!doc.querySelector('.arcade-fb.ko') && /La bonne réponse est/.test(doc.querySelector('.arcade-fb').textContent) &&
      doc.querySelectorAll('.arcade-opt.wrong').length === 1 && doc.querySelectorAll('.arcade-opt.correct').length === 1 &&
      win.__sfx.length === 20, 'quiz : mauvaise réponse → pas de son');
    gameDoc = JSON.parse(win.localStorage.getItem(SRS.KEY) || '{}');
    const wrongKey = qWrong.l + '|' + (qWrong.k || qWrong.t);
    ok(gameDoc.items[wrongKey].st === 1 && gameDoc.items[wrongKey].lapses === 1 && gameDoc.items[wrongKey].ivl === 1 &&
      gameDoc.items[wrongKey].due > Date.now() && gameDoc.items[wrongKey].due < Date.now() + 11 * 60000,
      'jeu → révisions : erreur sur une carte non due → lapsus et retour en apprentissage (10 min)');
    clickA(doc.querySelector('.arcade-next'));
    for (let k = 0; k < 4; k++) { answerArcade(true); clickA(doc.querySelector('.arcade-next')); }
    ok(doc.querySelector('.arcade-done-score').textContent === '4 / 5' && !doc.querySelector('.arcade-record') &&
      JSON.parse(win.localStorage.getItem('fr-salle-jeux-v1')).best.quiz.score === 5,
      'quiz : 4/5 ne remplace pas le record 5/5');
    ok(doc.querySelectorAll('#quests .quest')[0].classList.contains('done') &&
      JSON.parse(win.localStorage.getItem(SRS.KEY)).activity.filter(e => e.k === 'rev').length === 10,
      'jeu → quêtes : 10 réponses de quiz valident « Réviser 10 cartes »');
    const sfxBeforeMatch = win.__sfx.length;
    ok(sfxBeforeMatch === 36, 'quiz : seules les bonnes réponses ont joué le son (' + sfxBeforeMatch + ' oscillateurs)');

    clickA(doc.querySelector('#arcade-tabs .arcade-tab[data-game="match"]'));
    ok(doc.querySelector('.arcade-tab[data-game="match"]').classList.contains('on') &&
      /Associe/.test(doc.getElementById('arcade-stage').textContent), 'onglet Association : intro affichée');
    clickA(doc.getElementById('arcade-start'));
    let leftCards = [...doc.querySelectorAll('.match-col:first-child .match-card')];
    const rightCards = [...doc.querySelectorAll('.match-col:last-child .match-card')];
    ok(leftCards.length === 5 && rightCards.length === 5 &&
      /0 \/ 5 paires/.test(doc.querySelector('.arcade-status').textContent) && !!doc.getElementById('arcade-time'),
      'association : 5 paires, chrono et compteur');
    const glossFor = (term, rights) => {
      const opts = [...rights].map(b => b.textContent);
      const item = DECK2.items.find(x => x.t === term && opts.indexOf(x.g) >= 0);
      return item.g;
    };
    const term0 = leftCards[0].textContent;
    clickA(leftCards[0]);
    let rightNow = [...doc.querySelectorAll('.match-col:last-child .match-card')];
    clickA(rightNow.find(b => b.textContent !== glossFor(term0, rightNow)));
    ok(!!doc.querySelector('.arcade-fb.ko') && doc.querySelectorAll('.match-card.bad').length === 2 &&
      /1 erreur/.test(doc.querySelector('.arcade-status').textContent) &&
      win.__sfx.length === sfxBeforeMatch,
      'association : mauvaise paire → erreur signalée, sans son');
    for (let k = 0; k < 5; k++) {
      const left = [...doc.querySelectorAll('.match-col:first-child .match-card:not(.ok)')];
      if (!left.length) break;
      const lc = left[0];
      const term = lc.textContent;
      clickA(lc);
      const rights = [...doc.querySelectorAll('.match-col:last-child .match-card:not(.ok)')];
      const gloss = glossFor(term, rights);
      clickA(rights.find(b => b.textContent === gloss));
    }
    ok(!!doc.querySelector('.arcade-done') && /Tout associé/.test(doc.querySelector('.arcade-done-title').textContent) &&
      /1 erreur/.test(doc.querySelector('.arcade-done').textContent) &&
      win.__sfx.length === sfxBeforeMatch + 20,
      'association terminée : temps, erreurs et son à chaque paire réussie');
    ast = JSON.parse(win.localStorage.getItem('fr-salle-jeux-v1'));
    ok(typeof ast.best.match === 'number' && ast.best.match >= 0 && /🧩/.test(doc.getElementById('arcade-best').textContent),
      'association : meilleur temps enregistré');

    clickA(doc.querySelector('#arcade-tabs .arcade-tab[data-game="chrono"]'));
    arc.setAttribute('data-chrono-ms', '350');
    clickA(doc.getElementById('arcade-start'));
    ok(/⏱/.test(doc.getElementById('arcade-time').textContent) &&
      doc.querySelectorAll('#arcade-stage .arcade-opt').length === 4 &&
      /0 pt/.test(doc.querySelector('.arcade-score').textContent), 'course au chrono : chrono, 4 propositions, score 0');
    const sfxBeforeChrono = win.__sfx.length;
    answerArcade(true);
    ok(/1 pt/.test(doc.querySelector('.arcade-score').textContent) &&
      win.__sfx.length === sfxBeforeChrono + 4,
      'course : bonne réponse → +1 point et son encourageant immédiats');
    answerArcade(false);
    ok(!!doc.querySelector('.arcade-fb.ko') && /Continuer/.test(doc.querySelector('.arcade-next').textContent) &&
      win.__sfx.length === sfxBeforeChrono + 4,
      'course : mauvaise réponse → feedback et bouton Continuer, sans son');
    clickA(doc.querySelector('.arcade-next'));
    await delay(450);
    ok(!!doc.querySelector('.arcade-done') && /Temps écoulé/.test(doc.querySelector('.arcade-done-title').textContent) &&
      /1 pt/.test(doc.querySelector('.arcade-done-score').textContent), 'course : fin du chrono → écran de résultat');
    ast = JSON.parse(win.localStorage.getItem('fr-salle-jeux-v1'));
    ok(ast.best.chrono === 1 && /⏱ 1 pts/.test(doc.getElementById('arcade-best').textContent), 'course : record 1 pt enregistré');
    dom.window.close();

    const savedDoc = SRS.emptyDoc();
    DECK2.items.filter(it => it.l === 'lecon-france.html' && it.g).slice(0, 6).forEach(it => {
      SRS.registerItems(savedDoc, it.l, [{ key: it.k || it.t, type: it.ty, term: it.t, gloss: it.g,
        example: it.e, audio: it.a, level: it.lv }]);
    });
    dom = await loadPage('progres.html', w => w.localStorage.setItem(SRS.KEY, JSON.stringify(savedDoc)));
    win = dom.window; doc = win.document;
    await delay(80);
    ok(doc.getElementById('arcade-pool').textContent === 'Tes cartes à réviser (6 cartes)',
      'salle de jeux : puise d’abord dans les cartes à réviser du joueur (' + doc.getElementById('arcade-pool').textContent + ')');
    const chipFrance = [...doc.querySelectorAll('#filters .chip')].find(b => /colère/.test(b.textContent));
    clickA(chipFrance);
    await delay(20);
    ok(/^Cartes de « /.test(doc.getElementById('arcade-pool').textContent) && /\(6\)$/.test(doc.getElementById('arcade-pool').textContent),
      'salle de jeux : filtre de leçon appliqué au pool (' + doc.getElementById('arcade-pool').textContent + ')');
    clickA(doc.getElementById('arcade-start'));
    ok(!!doc.querySelector('.arcade-quiz'), 'salle de jeux : quiz lancé sur les cartes filtrées');
    const chipOther = [...doc.querySelectorAll('#filters .chip')].find(b => /259/.test(b.textContent));
    clickA(chipOther);
    await delay(20);
    ok(!doc.querySelector('.arcade-quiz') && !!doc.getElementById('arcade-start'),
      'salle de jeux : changer de filtre réinitialise le jeu en cours');
    dom.window.close();

    // Pool « cartes à réviser » = cartes dues uniquement ; le compteur suit réponses et révisions.
    const playable = DECK2.items.filter(it => it.l === 'lecon-france.html' && it.g && it.ty !== 'grammaire').slice(0, 8);
    const seedCards = (d, list) => {
      list.forEach(it => {
        SRS.registerItems(d, it.l, [{ key: it.k || it.t, type: it.ty, term: it.t, gloss: it.g,
          example: it.e, audio: it.a, level: it.lv }]);
      });
    };
    const dueDoc = SRS.emptyDoc();
    seedCards(dueDoc, playable);
    Object.keys(dueDoc.items).slice(0, 2).forEach(k => {
      dueDoc.items[k].st = 2; dueDoc.items[k].ivl = 3; dueDoc.items[k].reps = 2;
      dueDoc.items[k].due = Date.now() + 2 * 86400000;
    });
    dom = await loadPage('progres.html', w => w.localStorage.setItem(SRS.KEY, JSON.stringify(dueDoc)));
    win = dom.window; doc = win.document;
    await delay(80);
    ok(doc.getElementById('arcade-pool').textContent === 'Tes cartes à réviser (6 cartes)',
      'salle de jeux : seules les cartes dues sont comptées dans le pool (' + doc.getElementById('arcade-pool').textContent + ')');
    clickA(doc.getElementById('arcade-start'));
    answerArcade(true);
    ok(doc.getElementById('arcade-pool').textContent === 'Tes cartes à réviser (5 cartes)',
      'salle de jeux : le compteur baisse dès la première réponse (' + doc.getElementById('arcade-pool').textContent + ')');
    clickA(doc.querySelector('.arcade-next'));
    for (let k = 0; k < 4; k++) { answerArcade(true); clickA(doc.querySelector('.arcade-next')); }
    ok(!!doc.querySelector('.arcade-done') &&
      doc.getElementById('arcade-pool').textContent === 'Tes cartes à réviser (1 carte)',
      'salle de jeux : après 5 réponses, le compteur est à jour (' + doc.getElementById('arcade-pool').textContent + ')');
    dom.window.close();

    const revDoc = SRS.emptyDoc();
    seedCards(revDoc, playable.slice(0, 6));
    dom = await loadPage('progres.html', w => w.localStorage.setItem(SRS.KEY, JSON.stringify(revDoc)));
    win = dom.window; doc = win.document;
    await delay(80);
    ok(doc.getElementById('arcade-pool').textContent === 'Tes cartes à réviser (6 cartes)',
      'salle de jeux : 6 cartes dues avant révision');
    doc.querySelector('#qbody .reveal button').dispatchEvent(new win.MouseEvent('click', { bubbles: true }));
    doc.querySelector('#qbody .grade button.g2').dispatchEvent(new win.MouseEvent('click', { bubbles: true }));
    ok(doc.getElementById('arcade-pool').textContent === 'Tes cartes à réviser (5 cartes)',
      'révision : le compteur de la salle de jeux baisse après notation (' + doc.getElementById('arcade-pool').textContent + ')');
    for (let k = 0; k < 5; k++) {
      const rv = doc.querySelector('#qbody .reveal button');
      if (rv) rv.dispatchEvent(new win.MouseEvent('click', { bubbles: true }));
      const gb = doc.querySelector('#qbody .grade button.g2');
      if (gb) gb.dispatchEvent(new win.MouseEvent('click', { bubbles: true }));
    }
    ok(doc.getElementById('arcade-pool').textContent === 'Toutes tes cartes (6 cartes)',
      'salle de jeux : plus aucune carte due → « Toutes tes cartes » (' + doc.getElementById('arcade-pool').textContent + ')');
    dom.window.close();

    // ---- Salle de jeux : raccourcis clavier et keycaps ----
    dom = await loadPage('progres.html', w => {
      addSfxMock(w);
      w.__plays = [];
      w.Audio = function (src) { this.src = src; this.play = function () { w.__plays.push(src); return Promise.resolve(); }; this.pause = function () {}; };
    });
    win = dom.window; doc = win.document;
    await delay(80);
    {
      const DECK3 = JSON.parse(doc.getElementById('deck').textContent);
      const kd = (key, target) => (target || doc).dispatchEvent(new win.KeyboardEvent('keydown', { key, bubbles: true, cancelable: true }));
      const answerArc = good => {
        const prompt = doc.querySelector('#arcade-stage .arcade-prompt');
        const dir = prompt.getAttribute('data-dir');
        const quoted = /« (.+) »/.exec(prompt.textContent)[1];
        const opts = [...doc.querySelectorAll('#arcade-stage .arcade-opt')];
        const optsTxt = opts.map(b => b.textContent);
        const item = DECK3.items.find(x => (dir === 'fr' ? x.t === quoted && optsTxt.indexOf(x.g) >= 0
                                                        : x.g === quoted && optsTxt.indexOf(x.t) >= 0));
        const want = dir === 'fr' ? item.g : item.t;
        const idx = good ? optsTxt.indexOf(want) : optsTxt.findIndex(t => t !== want);
        kd('ABCD'.charAt(idx));
        return item;
      };
      ok(keycaps(doc.querySelectorAll('#arcade-stage .arcade-actions .btn')).join(',') === 'Entrée' &&
        doc.getElementById('arcade-start').textContent === 'Lancer le quiz',
        'salle de jeux : keycap Entrée sur « Lancer le quiz »');
      const tabMatch = doc.querySelector('#arcade-tabs .arcade-tab[data-game="match"]');
      tabMatch.dispatchEvent(new win.MouseEvent('click', { bubbles: true, detail: 1 }));
      ok(doc.querySelector('.arcade-tab[data-game="match"]').classList.contains('on') &&
        doc.activeElement === doc.getElementById('arcade-start') &&
        doc.getElementById('arcade-start').textContent === 'Lancer l’association',
        'salle de jeux : clic sur un onglet → focus sur le bouton de départ');
      kd('Enter', doc.getElementById('arcade-start'));
      ok(!!doc.querySelector('.match-board'), 'association : Entrée sur le bouton focalisé lance la partie');
      clickA(doc.querySelector('#arcade-tabs .arcade-tab[data-game="quiz"]'));
      kd('Enter', doc.getElementById('arcade-start'));
      ok(!!doc.querySelector('.arcade-quiz') && doc.querySelectorAll('#arcade-stage .arcade-opt').length === 4,
        'quiz : Entrée lance le quiz');
      ok(keycaps(doc.querySelectorAll('#arcade-stage .arcade-opt')).join(',') === 'A,B,C,D',
        'quiz : keycaps A-B-C-D sur les propositions');
      answerArc(true);
      ok(!!doc.querySelector('.arcade-fb.ok') && /1 bonne réponse/.test(doc.querySelector('.arcade-score').textContent) &&
        keycaps([doc.querySelector('.arcade-next')]).join(',') === 'Entrée' &&
        keycaps(doc.querySelectorAll('.arcade-fb .play')).join(',') === 'R' &&
        doc.querySelector('.arcade-next').textContent === 'Question suivante →',
        'quiz : touche A-D → bonne réponse, keycaps Entrée (suivante) et R (écouter)');
      const plays0 = win.__plays.length;
      kd('r');
      ok(win.__plays.length === plays0 + 1, 'quiz : R rejoue l’audio de la réponse');
      kd('Enter');
      ok(/Question 2 \/ 5/.test(doc.querySelector('.arcade-status').textContent), 'quiz : Entrée passe à la question suivante');
      for (let k = 0; k < 4; k++) { answerArc(true); kd('Enter'); }
      ok(!!doc.querySelector('.arcade-done') &&
        keycaps(doc.querySelectorAll('.arcade-done .btn')).join(',') === 'Entrée,C' &&
        doc.querySelector('.arcade-done .arcade-btn').textContent === 'Rejouer' &&
        doc.querySelector('.arcade-done .btn.ghost').textContent === 'Changer de jeu',
        'quiz terminé au clavier : écran de fin avec keycaps Entrée (Rejouer) et C (Changer de jeu)');
      kd('c');
      ok(!doc.querySelector('.arcade-done') && doc.querySelector('.arcade-tab[data-game="match"]').classList.contains('on') &&
        doc.activeElement === doc.getElementById('arcade-start'),
        'écran de fin : C change de jeu (Association) et focus sur le départ');
      kd('Enter', doc.activeElement);
      ok(!!doc.querySelector('.match-board'), 'association : Entrée relance après changement de jeu');
      clickA(doc.querySelector('#arcade-tabs .arcade-tab[data-game="chrono"]'));
      doc.getElementById('arcade').setAttribute('data-chrono-ms', '60000');
      kd('Enter', doc.getElementById('arcade-start'));
      ok(!!doc.querySelector('.arcade-chrono') && keycaps(doc.querySelectorAll('#arcade-stage .arcade-opt')).join(',') === 'A,B,C,D',
        'course au chrono : Entrée lance la course, keycaps A-D');
      answerArc(true);
      ok(/1 pt/.test(doc.querySelector('.arcade-score').textContent), 'course : touche A-D → +1 point');
      answerArc(false);
      ok(!!doc.querySelector('.arcade-fb.ko') && keycaps([doc.querySelector('.arcade-next')]).join(',') === 'Entrée',
        'course : mauvaise réponse → feedback et keycap Entrée sur Continuer');
      kd('Enter');
      ok(!doc.querySelector('.arcade-fb') && /1 pt/.test(doc.querySelector('.arcade-score').textContent),
        'course : Entrée → question suivante');
      dom.window.close();
    }

    // ---- Keycaps localisés (FR / EN / 中文) ----
    dom = await loadPage('progres.html', w => {
      const it = SRS.newItem({ lesson: 'lecon-x.html', key: 'un test', type: 'mot', term: 'un test', gloss: 'a test', example: '', audio: '', level: 'a1' });
      it.last = Date.now();
      const st = SRS.emptyDoc();
      st.items['lecon-x.html|un test'] = it;
      w.localStorage.setItem(SRS.KEY, JSON.stringify(st));
      w.localStorage.setItem('fr-lang', 'en');
    });
    win = dom.window; doc = win.document;
    await delay(80);
    ok(keycaps([doc.querySelector('#qbody .reveal button')]).join(',') === 'Space' &&
      doc.querySelector('#qbody .reveal button').textContent === 'Show answer',
      'keycaps EN : « Show answer » + Space');
    doc.querySelector('#qbody .reveal button').dispatchEvent(new win.MouseEvent('click', { bubbles: true }));
    doc.querySelector('#qbody .remove-row button').dispatchEvent(new win.MouseEvent('click', { bubbles: true }));
    const enModal = doc.querySelector('.modal-overlay');
    ok(!!enModal && !enModal.hidden && doc.querySelector('.modal-title').textContent === 'Remove from deck' &&
      /Remove « un test » from the deck\?/.test(doc.querySelector('.modal-msg').textContent) &&
      doc.querySelector('.modal-cancel').textContent === 'Cancel' &&
      doc.querySelector('.modal-ok').textContent === 'Remove',
      'modale de retrait EN : titre, message et boutons traduits');
    doc.dispatchEvent(new win.KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true }));
    ok(enModal.hidden, 'modale de retrait EN : Échap referme');
    doc.querySelector('[data-lang-btn="zh"]').dispatchEvent(new win.MouseEvent('click', { bubbles: true }));
    ok(keycaps([doc.querySelector('#qbody .reveal button')]).join(',') === '空格' &&
      doc.querySelector('#qbody .reveal button').textContent === '显示答案',
      'keycaps 中文 : « 显示答案 » + 空格');
    doc.querySelector('#qbody .remove-row button').dispatchEvent(new win.MouseEvent('click', { bubbles: true }));
    ok(!enModal.hidden && doc.querySelector('.modal-title').textContent === '从卡组移除' &&
      /将「un test」从卡组移除？/.test(doc.querySelector('.modal-msg').textContent) &&
      doc.querySelector('.modal-cancel').textContent === '取消' &&
      doc.querySelector('.modal-ok').textContent === '移除',
      'modale de retrait 中文 : titre, message et boutons traduits');
    doc.dispatchEvent(new win.KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true }));
    dom.window.close();

    // ---- Salle de jeux : les raccourcis de révision ne fuient pas pendant une partie ----
    dom = await loadPage('progres.html', w => {
      addSfxMock(w);
      w.__plays = [];
      w.Audio = function (src) { this.src = src; this.play = function () { w.__plays.push(src); return Promise.resolve(); }; this.pause = function () {}; };
      const it = SRS.newItem({ lesson: 'lecon-x.html', key: 'un test', type: 'mot', term: 'un test', gloss: 'a test',
        example: '', audio: 'audio/test.m4a', level: 'a1' });
      it.last = Date.now();
      const st = SRS.emptyDoc();
      st.items['lecon-x.html|un test'] = it;
      w.localStorage.setItem(SRS.KEY, JSON.stringify(st));
    });
    win = dom.window; doc = win.document;
    await delay(80);
    ok(/1 \/ 1/.test(doc.getElementById('qcount').textContent), 'isolation : une carte de révision due');
    doc.dispatchEvent(new win.KeyboardEvent('keydown', { key: ' ', bubbles: true, cancelable: true }));
    ok(doc.querySelector('#qbody .back').style.display === 'block' && /Écouter/.test(doc.querySelector('#qbody .back .play').textContent),
      'isolation : Espace révèle la carte de révision');
    clickA(doc.getElementById('arcade-start'));
    ok(!!doc.querySelector('.arcade-quiz'), 'isolation : quiz lancé');
    const isoPlays = win.__plays.length;
    doc.dispatchEvent(new win.KeyboardEvent('keydown', { key: 'r', bubbles: true, cancelable: true }));
    ok(win.__plays.length === isoPlays,
      'isolation : R pendant une question de quiz non répondue ne joue pas l’audio de la carte de révision');
    doc.dispatchEvent(new win.KeyboardEvent('keydown', { key: '2', bubbles: true, cancelable: true }));
    doc.dispatchEvent(new win.KeyboardEvent('keydown', { key: '4', bubbles: true, cancelable: true }));
    doc.dispatchEvent(new win.KeyboardEvent('keydown', { key: ' ', bubbles: true, cancelable: true }));
    ok(!!doc.querySelector('.arcade-fb') && doc.getElementById('qcount').textContent === '1 / 1' &&
      doc.querySelector('#qbody .back').style.display === 'block' &&
      doc.querySelector('#qbody .remove-row').style.display === 'block',
      'isolation : en pleine partie, 2 et 4 ne notent pas la carte de révision affichée');
    dom.window.close();
  }

  console.log('== i18n FR / EN / 中文');
  {
    const idxNow = Date.now();
    const idxDoc = SRS.emptyDoc();
    idxDoc.exo['lecon-france.html|fr-a2-1'] = [{ t: 1, last: 1, score: 6, total: 6 }];
    idxDoc.items['lecon-france.html|gram:a2:G1'] = SRS.newItem({
      lesson: 'lecon-france.html', key: 'gram:a2:G1', type: 'grammaire', term: 'G1', gloss: ''
    });
    const seedIndex = w => {
      w.localStorage.setItem(SRS.KEY, JSON.stringify(idxDoc));
      w.localStorage.setItem('fr-last-visit', JSON.stringify({
        f: 'lecon-france.html', t: "La colère des lycéens — leçon d'actualité",
        s: 'vocabulaire', sl: '2 · Vocabulaire', ts: idxNow
      }));
    };
    dom = await loadPage('index.html', seedIndex);
    win = dom.window; doc = win.document;
    await delay(70);
    const clickI = el => el.dispatchEvent(new win.MouseEvent('click', { bubbles: true }));
    ok(doc.querySelectorAll('header .lang-switch [data-lang-btn]').length === 3 &&
      doc.querySelector('header .lang-switch [data-lang-btn="fr"]').classList.contains('on') &&
      doc.querySelector('header h1').textContent === 'Leçons de français à partir de vraies vidéos et de vrais dialogues',
      'index : sélecteur FR / EN / 中文 dans l’en-tête (FR par défaut)');
    clickI(doc.querySelector('header [data-lang-btn="en"]'));
    ok(doc.documentElement.lang === 'en' && doc.title === 'French lessons — index' &&
      doc.querySelector('header h1').textContent === 'French lessons from real videos and real dialogues' &&
      doc.querySelector('.bird-bubble').textContent === 'Choose your lesson!' &&
      /My progress →/.test(doc.querySelector('.review-banner .b-txt').textContent) &&
      /A1 → C2 pathway →/.test(doc.querySelectorAll('.review-banner .b-txt')[1].textContent) &&
      doc.getElementById('sync-widget-label').textContent === 'Local progress',
      'index EN : titre, en-tête, bandeaux et widget sync traduits');
    const frCardEn = doc.querySelector('.card[data-file="lecon-france.html"]');
    ok(doc.querySelector('.cat-title').textContent === 'YouTube videos' &&
      /Authentic videos and songs/.test(doc.querySelector('.cat-desc').textContent) &&
      doc.querySelector('.card[data-file="lecon-opinions-impopulaires.html"] h2').textContent === 'Unpopular opinions' &&
      doc.querySelector('.card[data-file="lecon-ai.html"] .go').textContent === 'Open the lesson →' &&
      /Why French high-school students are protesting/.test(frCardEn.querySelector('p').textContent) &&
      frCardEn.querySelector('.lp-state').textContent === 'In progress' &&
      /1\/12 exercises · 1 card/.test(frCardEn.querySelector('.lp-txt').textContent) &&
      /High-school students' anger/.test(frCardEn.querySelector('h2').textContent),
      'index EN : catégories, descriptions et 7 cartes traduites (titre, desc, CTA, progression)');
    const resEn = doc.getElementById('resume');
    ok(/Resume/.test(resEn.textContent) && /High-school students' anger/.test(resEn.textContent) &&
      /Section: 2 · Vocabulary/.test(resEn.textContent) && /1\/12 exercises/.test(resEn.textContent) &&
      /Continue →/.test(resEn.textContent) && resEn.querySelector('a').getAttribute('href') === 'lecon-france.html#vocabulaire' &&
      /This file is generated/.test(doc.querySelector('footer').textContent),
      'index EN : carte Reprendre (titre, section, progression, CTA) et pied de page traduits');
    clickI(doc.querySelector('header [data-lang-btn="zh"]'));
    ok(doc.documentElement.lang === 'zh-CN' &&
      doc.querySelector('header h1').textContent === '用真实视频与真实对话学习法语' &&
      doc.querySelector('.bird-bubble').textContent === '选择你的课程吧！' &&
      doc.querySelector('.cat-title').textContent === 'YouTube 视频' &&
      doc.querySelector('.card[data-file="lecon-opinions-impopulaires.html"] h2').textContent === '不受欢迎的观点' &&
      doc.querySelector('.card[data-file="lecon-ai.html"] .go').textContent === '打开课程 →' &&
      frCardEn.querySelector('.lp-state').textContent === '进行中' &&
      /1\/12 个练习 · 1 张卡片/.test(frCardEn.querySelector('.lp-txt').textContent) &&
      /继续学习/.test(doc.getElementById('resume').textContent) &&
      /章节：2 · 词汇/.test(doc.getElementById('resume').textContent) &&
      doc.getElementById('sync-widget-label').textContent === '本地进度' &&
      win.localStorage.getItem('fr-lang') === 'zh',
      'index 中文 : en-tête, catégories, cartes, progression, Reprendre et widget traduits');
    clickI(doc.querySelector('header [data-lang-btn="fr"]'));
    ok(doc.documentElement.lang === 'fr' &&
      doc.querySelector('header h1').textContent === 'Leçons de français à partir de vraies vidéos et de vrais dialogues' &&
      doc.querySelector('.cat-title').textContent === 'Vidéos YouTube' &&
      doc.querySelector('.card[data-file="lecon-opinions-impopulaires.html"] h2').textContent === 'Les opinions impopulaires' &&
      doc.querySelector('.card[data-file="lecon-ai.html"] .go').textContent === 'Ouvrir la leçon →' &&
      frCardEn.querySelector('.lp-state').textContent === 'En cours' &&
      /1\/12 exercices · 1 carte/.test(frCardEn.querySelector('.lp-txt').textContent) &&
      /Reprendre/.test(doc.getElementById('resume').textContent) &&
      /Vocabulaire/.test(doc.getElementById('resume').textContent),
      'index FR : retour à la version française d’origine');
    dom.window.close();

    dom = await loadPage('index.html', w => {
      seedIndex(w);
      w.localStorage.setItem('fr-lang', 'en');
    });
    win = dom.window; doc = win.document;
    await delay(70);
    ok(doc.documentElement.lang === 'en' &&
      doc.querySelector('.card[data-file="lecon-france.html"] h2').textContent === "High-school students' anger — news lesson" &&
      doc.querySelector('header .lang-switch [data-lang-btn="en"]').classList.contains('on') &&
      /In progress/.test(doc.querySelector('.card[data-file="lecon-france.html"] .lp-state').textContent),
      'index : préférence fr-lang partagée respectée au chargement (EN)');
    dom.window.close();

    dom = await loadPage('parcours.html');
    win = dom.window; doc = win.document;
    await delay(60);
    const clickL = el => el.dispatchEvent(new win.MouseEvent('click', { bubbles: true }));
    ok(doc.querySelectorAll('.lang-switch [data-lang-btn]').length === 3 &&
      doc.querySelector('.lang-switch [data-lang-btn="fr"]').classList.contains('on'),
      'parcours : sélecteur FR / EN / 中文 (FR par défaut)');
    clickL(doc.querySelector('[data-lang-btn="en"]'));
    ok(doc.documentElement.lang === 'en' && doc.title === 'A1 → C2 pathway — French grammar' &&
      doc.querySelector('header h1').textContent === 'The grammar to master, from A1 to C2' &&
      doc.querySelector('main').firstElementChild.classList.contains('quests') &&
      doc.querySelectorAll('main > .quests .review-banner').length === 2 &&
      doc.querySelector('main > .quests .review-banner').getAttribute('href') === 'progres.html' &&
      /Spaced repetition/.test(doc.querySelector('main > .quests .review-banner .b-txt').textContent) &&
      doc.querySelector('main > .quests .review-banner strong').textContent === 'My progress →' &&
      doc.querySelector('main > .quests .review-banner.parcours').getAttribute('href') === 'index.html' &&
      /French lessons from real videos/.test(doc.querySelector('main > .quests .review-banner.parcours .b-txt').textContent) &&
      doc.querySelector('main > .quests .review-banner.parcours strong').textContent === '← All lessons' &&
      !/All lessons|My progress/.test(doc.querySelector('header p[data-i18n-html]').textContent) &&
      doc.querySelector('.cat h3').textContent === 'Verbs: tense and conjugation' &&
      doc.querySelector('#niveau-a1 h2').textContent.indexOf('Discovery') >= 0 &&
      doc.getElementById('sync-widget-label').textContent === 'Local progress',
      'parcours EN : titre, en-tête (2 boutons), catégories, niveaux et widget sync traduits');
    ok(doc.querySelector('#gp-nom-articles h4').textContent === 'Definite and indefinite articles' &&
      /and when to use which/.test(doc.querySelector('#gp-nom-articles .sum').textContent) &&
      doc.querySelector('#gp-nom-articles .gp-more summary').textContent === 'Detailed explanation' &&
      /Articles go before the noun/.test(doc.querySelector('#gp-nom-articles .ex-intro').textContent) &&
      /I have a cat/.test(doc.querySelector('#gp-nom-articles .ex-ex .en').textContent) &&
      doc.querySelector('#gp-questions-est-ce-que .study .lbl').textContent === 'Study in' &&
      doc.querySelector('#gp-questions-mots .pre span[data-i18n="point.before"]').textContent.trim() === 'Before:',
      'parcours EN : point, résumé, explication détaillée et prérequis traduits');
    ok(doc.getElementById('gRank').textContent === 'Level 1 · Curious' &&
      doc.querySelector('#gWorlds .world-name').textContent === 'Discovery' &&
      doc.querySelector('#gMission h3').textContent === 'Next mission' &&
      doc.querySelector('#gQuiz h3').textContent === 'Quick Challenge' &&
      doc.querySelector('#gBosses h3').textContent === 'World bosses' &&
      doc.querySelector('#gBosses .boss[data-boss="A1"] .boss-name').textContent === 'The Dragon of Basics',
      'parcours EN : HUD, mondes, mission, défi et boss traduits');
    clickL(doc.querySelector('[data-lang-btn="zh"]'));
    ok(doc.documentElement.lang === 'zh-CN' && doc.querySelector('header h1').textContent === '从 A1 到 C2 需要掌握的语法' &&
      doc.querySelector('#gp-nom-articles h4').textContent === '定冠词与不定冠词' &&
      doc.querySelector('#gp-nom-articles .gp-more summary').textContent === '详细讲解' &&
      /冠词放在名词前面/.test(doc.querySelector('#gp-nom-articles .ex-intro').textContent) &&
      /我有一只猫/.test(doc.querySelector('#gp-nom-articles .ex-ex .en').textContent) &&
      doc.getElementById('gRank').textContent === '等级 1 · 好奇者' &&
      doc.querySelector('#gQuiz h3').textContent === '闪电挑战' &&
      doc.querySelector('main > .quests .review-banner strong').textContent === '我的进度 →' &&
      doc.querySelector('main > .quests .review-banner.parcours strong').textContent === '← 全部课程' &&
      /间隔复习/.test(doc.querySelector('main > .quests .review-banner .b-txt').textContent) &&
      doc.querySelector('#niveau-a1 h2').textContent.indexOf('入门发现') >= 0 &&
      doc.getElementById('sync-widget-label').textContent === '本地进度' &&
      win.localStorage.getItem('fr-lang') === 'zh',
      'parcours 中文 : en-tête, point, explication (exemples zh), HUD, défi et widget sync traduits');
    clickL(doc.querySelector('[data-lang-btn="fr"]'));
    ok(doc.documentElement.lang === 'fr' &&
      doc.querySelector('#gp-nom-articles h4').textContent === 'Articles définis et indéfinis' &&
      doc.querySelector('#gp-nom-articles .gp-more summary').textContent === 'Explication détaillée' &&
      /I have a cat/.test(doc.querySelector('#gp-nom-articles .ex-ex .en').textContent) &&
      doc.querySelector('main > .quests .review-banner strong').textContent === 'Mes progrès →' &&
      doc.querySelector('main > .quests .review-banner.parcours strong').textContent === '← Toutes les leçons' &&
      /Révisions espacées/.test(doc.querySelector('main > .quests .review-banner .b-txt').textContent) &&
      doc.getElementById('gRank').textContent === 'Niveau 1 · Curieux',
      'parcours FR : retour à la version française d’origine');
    dom.window.close();

    dom = await loadPage('progres.html', w => w.localStorage.setItem('fr-lang', 'en'));
    win = dom.window; doc = win.document;
    await delay(80);
    ok(doc.documentElement.lang === 'en' && doc.querySelector('header h1').textContent === 'My progress' &&
      doc.querySelectorAll('.stat .l')[0].textContent === 'Due' &&
      doc.querySelector('#prog-nav a').textContent === 'Review' &&
      doc.querySelector('.quests-head h3').textContent === 'Daily quests' &&
      doc.querySelector('.q-label').textContent === 'Review 10 cards' &&
      doc.querySelector('h2[data-i18n="lessonStatus.title"]').textContent === 'Lesson pathway' &&
      doc.querySelector('.ls-state').textContent === 'Not started' &&
      doc.querySelector('#arcade .arcade-kicker').textContent === 'Review arcade' &&
      /^Full catalogue/.test(doc.getElementById('arcade-pool').textContent) &&
      doc.querySelector('#arcade-tabs [data-game="quiz"] span').textContent === 'Quick Quiz' &&
      doc.querySelector('#arcade-stage .arcade-intro .btn').textContent === 'Start the quiz' &&
      keycaps(doc.querySelectorAll('#arcade-stage .arcade-intro .btn')).join(',') === 'Enter' &&
      doc.querySelector('#history .fbar.due .fbar-l').textContent === 'Today' &&
      doc.querySelectorAll('.prog-links .review-banner strong')[0].textContent === '← All lessons' &&
      doc.querySelectorAll('.prog-links .review-banner strong')[1].textContent === 'A1 → C2 pathway →' &&
      doc.querySelectorAll('.prog-links .review-banner strong')[2].textContent === 'Game room →' &&
      /Quick Quiz/.test(doc.querySelector('.prog-links .review-banner[href="#jeux"] .b-txt').textContent) &&
      doc.querySelector('h2[data-i18n="priv.title"]').textContent === 'My private lessons' &&
      doc.querySelector('#export').textContent === 'Export my progress (.json)' &&
      doc.getElementById('sync-widget-label').textContent === 'Local progress',
      'progres EN (préférence partagée fr-lang) : stats, nav, quêtes, leçons, jeux, suivi, sauvegarde et widget traduits');
    clickL(doc.querySelector('[data-lang-btn="zh"]'));
    ok(doc.querySelector('header h1').textContent === '我的进度' &&
      doc.querySelectorAll('.stat .l')[0].textContent === '待复习' &&
      doc.querySelector('.q-label').textContent === '复习 10 张卡片' &&
      doc.querySelectorAll('.prog-links .review-banner strong')[0].textContent === '← 全部课程' &&
      doc.querySelectorAll('.prog-links .review-banner strong')[1].textContent === 'A1 → C2 学习路径 →' &&
      doc.querySelectorAll('.prog-links .review-banner strong')[2].textContent === '游戏厅 →' &&
      doc.querySelector('#arcade-tabs [data-game="quiz"] span').textContent === '闪电问答' &&
      doc.querySelector('#arcade-stage .arcade-intro .btn').textContent === '开始问答' &&
      keycaps(doc.querySelectorAll('#arcade-stage .arcade-intro .btn')).join(',') === '回车' &&
      doc.getElementById('sync-widget-label').textContent === '本地进度' &&
      win.localStorage.getItem('fr-lang') === 'zh',
      'progres 中文 : tableau de bord, quêtes, onglets Salle de jeux et widget traduits');
    clickL(doc.getElementById('arcade-start'));
    ok(/第 1 \/ 5 题/.test(doc.querySelector('.arcade-status').textContent) &&
      /(英文意思|用法语怎么说)/.test(doc.querySelector('.arcade-prompt').textContent),
      'Salle de jeux 中文 : question et invite traduites');
    const deckP = JSON.parse(doc.getElementById('deck').textContent);
    const p0 = doc.querySelector('.arcade-prompt');
    const dir0 = p0.getAttribute('data-dir');
    const q0 = /« (.+) »/.exec(p0.textContent)[1];
    const opts0 = [...doc.querySelectorAll('#arcade-stage .arcade-opt')];
    const texts0 = opts0.map(b => b.textContent);
    const item0 = deckP.items.find(x => dir0 === 'fr'
      ? (x.t === q0 && texts0.indexOf(x.g) >= 0)
      : (x.g === q0 && texts0.indexOf(x.t) >= 0));
    clickL(opts0.find(b => b.textContent === (dir0 === 'fr' ? item0.g : item0.t)));
    ok(!!doc.querySelector('.arcade-fb.ok') && /回答正确！/.test(doc.querySelector('.arcade-fb').textContent) &&
      /答对 1 题/.test(doc.querySelector('.arcade-score').textContent) &&
      doc.querySelector('.arcade-next').textContent === '下一题 →',
      'Salle de jeux 中文 : bonne réponse → feedback, score et bouton traduits');
    clickL(doc.querySelector('.arcade-next'));
    clickL(doc.querySelector('[data-lang-btn="en"]'));
    ok(/Question 2 \/ 5/.test(doc.querySelector('.arcade-status').textContent) &&
      /(What does|How do you say)/.test(doc.querySelector('.arcade-prompt').textContent) &&
      doc.querySelector('.arcade-score').textContent === '1 correct answer',
      'Salle de jeux EN : changement de langue en pleine partie (question 2 conservée, interface traduite)');
    dom.window.close();

    const notDueDoc = SRS.emptyDoc();
    for (let i = 0; i < 4; i++) {
      notDueDoc.items['lecon-france.html|nd' + i] = Object.assign(SRS.newItem({
        lesson: 'lecon-france.html', key: 'nd' + i, type: 'mot', term: 'mot' + i, gloss: 'word ' + i
      }), { st: 2, due: Date.now() + 86400000, ivl: 1 });
    }
    dom = await loadPage('progres.html', w => {
      w.localStorage.setItem(SRS.KEY, JSON.stringify(notDueDoc));
      w.localStorage.setItem('fr-lang', 'en');
    });
    win = dom.window; doc = win.document;
    await delay(80);
    ok(doc.getElementById('arcade-pool').textContent === 'All your cards (4 cards)',
      'Salle de jeux EN : pool « toutes tes cartes » quand rien n’est dû (' + doc.getElementById('arcade-pool').textContent + ')');
    doc.querySelector('[data-lang-btn="zh"]').dispatchEvent(new win.MouseEvent('click', { bubbles: true }));
    ok(doc.getElementById('arcade-pool').textContent === '你的全部卡片（4 张）',
      'Salle de jeux 中文 : pool « toutes tes cartes » traduit (' + doc.getElementById('arcade-pool').textContent + ')');
    dom.window.close();
  }

  console.log('== parcours.html : maîtrise personnelle');
  {
    const NOW = Date.now(), H = 3600000;
    const seed = doc0 => w => w.localStorage.setItem(SRS.KEY, JSON.stringify(doc0));
    const marked = d => [...d.querySelectorAll('.gp')].filter(a => /\bm-\d\b/.test(a.className)).length;

    dom = await loadPage('parcours.html');
    doc = dom.window.document;
    let me = doc.getElementById('me');
    ok(!me.hidden && /votre niveau de maîtrise/.test(me.textContent) && me.querySelector('a[href="progres.html#sync"]'),
      'sans progrès ni compte : parcours général + invitation (exercices, connexion)');
    ok(marked(doc) === 0 && [...doc.querySelectorAll('.lv-prog')].every(p => p.hidden), 'sans progrès : aucun point décoré');
    dom.window.close();

    const d0 = SRS.emptyDoc();
    d0.exo['lecon-ai.html|ai-b1-2'] = [
      { t: NOW - 3 * H, last: NOW - 3 * H, score: 4, total: 5, almost: 0 },
      { t: NOW - H, last: NOW - H, score: 5, total: 5, almost: 0 }];
    d0.exo['lecon-ai.html|ai-b1-3'] = [{ t: NOW - H, last: NOW - H, score: 1, total: 4, almost: 0, partial: 1 }];
    d0.items['lecon-france.html|gram:b2:G1'] = Object.assign(SRS.newItem({}), { last: NOW });
    dom = await loadPage('parcours.html', seed(d0));
    doc = dom.window.document;
    me = doc.getElementById('me');
    const art = id => doc.getElementById('gp-' + id);
    ok(/\bm-3\b/.test(art('pron-y-en').className) && art('pron-y-en').querySelector('.gp-state').textContent === 'Acquis',
      'données locales sans compte : « y et en » Acquis (2 exercices ≥ 80 %)');
    ok(/2 exercices · 91 % de réussite · aujourd’hui/.test(art('pron-y-en').querySelector('.gp-evid').textContent),
      'preuves affichées sous le point (' + art('pron-y-en').querySelector('.gp-evid').textContent + ')');
    ok(/\bm-2\b/.test(art('verbe-gerondif').className) && /exercice commencé/.test(art('verbe-gerondif').textContent), 'exercice partiel → En cours');
    ok(/\bm-1\b/.test(art('phrase-concession').className), 'carte ajoutée non révisée → Découvert');
    ok(/\bm-0\b/.test(art('disc-gouts').className) && art('disc-gouts').querySelector('.gp-state').textContent === 'Non commencé', 'autres points : Non commencé');
    ok(art('nom-articles').querySelector('.gp-state').hidden, 'point sans leçon ni preuve : pas d’étiquette « Non commencé »');
    const b1 = doc.querySelector('#niveau-b1 .lv-prog');
    ok(!b1.hidden && /^1\/21 acquis/.test(b1.textContent.trim()), 'barre du niveau B1 : ' + b1.textContent.trim());
    ok(/Ma progression/.test(me.textContent) && /1 acquis/.test(me.textContent) && me.querySelector('a[href="progres.html#sync"]'),
      'panneau « Ma progression » + invitation à se connecter (données locales)');
    const next = [...me.querySelectorAll('.me-next li')].map(li => li.textContent);
    ok(next.length === 3 && /gérondif/.test(next[0]) && !next.some(t => /pronoms y et en/.test(t)),
      'à travailler ensuite : l’en-cours d’abord, jamais un point acquis (' + next.join(' | ') + ')');
    ok(next.every(t => /^B[12]/.test(t)) && /niveau actuel : B1/.test(me.textContent),
      'à travailler ensuite : part du niveau actuel (B1), pas des points A1/A2 jamais touchés');

    me.querySelector('.me-btn').dispatchEvent(new dom.window.MouseEvent('click', { bubbles: true }));
    ok(marked(doc) === 0 && /progression est masquée/.test(me.textContent) && dom.window.localStorage.getItem('fr-parcours-hide-mastery') === '1',
      '« Masquer ma progression » : retour au parcours général, préférence retenue');
    me.querySelector('.me-btn').dispatchEvent(new dom.window.MouseEvent('click', { bubbles: true }));
    ok(marked(doc) === 92 && doc.querySelectorAll('.gp-evid').length === 3, '« Afficher » : décoration rétablie sans doublon de preuves');
    dom.window.close();

    dom = await loadPage('parcours.html', w => { seed(d0)(w); w.localStorage.setItem('fr-parcours-hide-mastery', '1'); });
    ok(marked(dom.window.document) === 0, 'préférence « masquée » respectée au chargement');
    dom.window.close();

    dom = await loadPage('parcours.html', w => {
      seed(d0)(w);
      withSession(w, { idToken: mkJwt({ sub: 's1', email: 'moi@example.com', exp: 9999999999 }), sub: 's1', email: 'moi@example.com', exp: 9999999999 });
    });
    doc = dom.window.document;
    me = doc.getElementById('me');
    ok(marked(doc) === 92 && /Synchronis(ation…|é)/.test(me.textContent) && !me.querySelector('a[href="progres.html#sync"]'),
      'connecté : même affichage, sans invitation à se connecter');
    dom.window.close();

    {
      const html = fs.readFileSync(path.join(PROJ, 'parcours.html'), 'utf8')
        .replace('<script src="srs.js"></script>', '<script>window.SRS = { load: function () { return {}; } };</script>')
        .replace('<script src="parcours.js"></script>', '<script>' + fs.readFileSync(path.join(PROJ, 'parcours.js'), 'utf8') + '</script>');
      const errs = [];
      const vc = new (require('jsdom').VirtualConsole)();
      vc.on('jsdomError', e => errs.push(e.message));
      const legacy = new JSDOM(html, { runScripts: 'dangerously', url: 'https://example.test/parcours.html', virtualConsole: vc });
      await delay(60);
      ok(errs.length === 0 && legacy.window.document.getElementById('me').hidden && legacy.window.document.querySelectorAll('.gp').length === 92,
        'srs.js ancien en cache (sans mastery) : parcours général sans erreur');
      legacy.window.close();
    }

    const pts = [
      { id: 'p1', lv: 'A1', href: 'x', pre: [] }, { id: 'p2', lv: 'A2', href: 'x', pre: ['p1'] },
      { id: 'p3', lv: 'A2', href: null, pre: [] }, { id: 'p4', lv: 'B1', href: 'x', pre: ['p3'] },
      { id: 'p5', lv: 'B1', href: 'x', pre: ['p2'] }, { id: 'p6', lv: 'B1', href: 'x', pre: [] }];
    const P = dom.window.Parcours;
    const S = n => ({ state: n });
    const ids = ms => P.nextUp(pts, ms, 3).map(p => p.id).join();
    ok(P.LEVEL_MIN_POINTS === 2, 'niveau actuel : au moins 2 points « en cours » ou plus');
    ok(P.currentLevel(pts, {}) === null, 'currentLevel : aucune preuve → aucun niveau');
    ok(P.currentLevel(pts, { p1: S(3), p4: S(2) }) === null, 'currentLevel : un seul point par niveau ne suffit pas');
    ok(P.currentLevel(pts, { p4: S(2), p6: S(3), p1: S(3) }) === 'B1', 'currentLevel : 2 points en B1 → B1');
    ok(P.currentLevel(pts, { p4: S(1), p6: S(1) }) === null, 'currentLevel : des cartes seulement « découvertes » ne comptent pas');
    ok(ids({}) === 'p1,p4,p6', 'nextUp sans niveau : depuis A1, prérequis enseignés requis, sans leçon ignorés (' + ids({}) + ')');
    ok(ids({ p1: S(3) }) === 'p2,p4,p6', 'nextUp : un point acquis débloque la suite');
    ok(ids({ p4: S(3) }) === 'p1,p6', 'nextUp : un seul exercice B1 ne fait pas sauter au B1 (' + ids({ p4: S(3) }) + ')');
    ok(ids({ p1: { state: 2, stale: true }, p4: S(2) }) === 'p1,p4,p6', 'nextUp : « à revoir » et en cours en tête, puis le reste');
    ok(ids({ p4: S(3), p6: S(3) }) === 'p5,p1,p2',
      'nextUp (B1) : niveau actuel d’abord ; prérequis inférieurs jamais touchés supposés connus ; lacunes inférieures en dernier');
    ok(ids({ p4: S(3), p6: S(3), p2: S(2) }) === 'p2,p1',
      'nextUp : un prérequis commencé mais pas acquis passe en tête et bloque ce qui en dépend');
    ok(ids({ p4: S(3), p6: S(3), p2: S(1) }) === 'p1,p2',
      'nextUp : un prérequis inférieur « découvert » (pas acquis) bloque encore la suite');

    // ---- game layer: XP, rangs, mondes, mission, défi éclair, badges ----
    {
      const bankPage = await loadPage('parcours.html');
      let d = bankPage.window.document;
      const P2 = bankPage.window.Parcours;
      ok(P2.rankOf(0).n === 1 && P2.rankOf(30).n === 2 && P2.rankOf(1450).n === 8,
        'rangs : seuils 0 / 30 / 1450 XP → Niveau 1 / 2 / 8');
      const gm = d.getElementById('game');
      ok(!gm.hidden && /Niveau 1 · Curieux/.test(d.getElementById('gRank').textContent) && /0 XP/.test(d.getElementById('gXp').textContent),
        'jeu sans progrès : rang de départ « Niveau 1 · Curieux », 0 XP');
      ok(d.querySelectorAll('#gWorlds .world').length === 6 && /Bientôt/.test(d.querySelectorAll('#gWorlds .world')[5].textContent),
        'carte des mondes : 6 mondes, C2 « Bientôt »');
      ok(d.querySelectorAll('#gBadgesList .bdg').length === 15 && d.querySelectorAll('#gBadgesList .bdg.on').length === 0,
        '15 badges, aucun obtenu au départ');
      ok(/Commencer le défi/.test(d.getElementById('gQuiz').textContent), 'Défi éclair proposé sans progrès');
      const bank = JSON.parse(d.getElementById('gp-data').textContent).quiz;
      d.querySelector('#gQuiz .g-btn').dispatchEvent(new bankPage.window.MouseEvent('click', { bubbles: true }));
      ok(d.querySelectorAll('.g-quiz-opt').length === 3 && d.querySelectorAll('.g-step').length === 3, 'Défi : 3 questions, 3 options');
      for (let k = 0; k < 3; k++) {
        const en = d.querySelector('.g-quiz-en').textContent;
        const q = bank.find(x => '« ' + x.en + ' »' === en);
        const good = [...d.querySelectorAll('.g-quiz-opt')].find(b => b.textContent === q.fr);
        ok(!!good, 'Défi question ' + (k + 1) + ' : la bonne traduction est proposée');
        good.dispatchEvent(new bankPage.window.MouseEvent('click', { bubbles: true }));
        ok(!!d.querySelector('.g-quiz-fb.ok') && d.querySelectorAll('.g-quiz-opt.correct').length === 1, 'Défi : bonne réponse validée');
        d.querySelector('.g-quiz-next').dispatchEvent(new bankPage.window.MouseEvent('click', { bubbles: true }));
        await delay(20);
      }
      ok(/3 \/ 3/.test(d.getElementById('gQuiz').textContent), 'Défi terminé : score 3/3 affiché');
      ok([...d.querySelectorAll('#gBadgesList .bdg.on b')].some(b => b.textContent === 'As du défi'), 'Défi 3/3 : badge « As du défi » débloqué');
      ok(d.querySelectorAll('#gQuests .quest').length === 3, 'parcours : 3 quêtes du jour affichées');
      ok([...d.querySelectorAll('#gQuests .quest.done')].some(x => /Défi éclair/.test(x.textContent)),
        'parcours : « Terminer le Défi éclair » coché après le 3/3');
      const storedGame = JSON.parse(bankPage.window.localStorage.getItem('fr-parcours-game-v1'));
      ok(storedGame.quizAce === true && storedGame.quiz.score === 3 && storedGame.quiz.total === 3, 'Défi : résultat du jour conservé en local');
      bankPage.window.close();

      const dg = SRS.emptyDoc();
      dg.exo['lecon-ai.html|ai-b1-2'] = [
        { t: NOW - 3 * H, last: NOW - 3 * H, score: 4, total: 5, almost: 0 },
        { t: NOW - H, last: NOW - H, score: 5, total: 5, almost: 0 }];
      dg.exo['lecon-ai.html|ai-b1-3'] = [{ t: NOW - H, last: NOW - H, score: 1, total: 4, almost: 0, partial: 1 }];
      dg.items['lecon-france.html|gram:b2:G1'] = Object.assign(SRS.newItem({}), { last: NOW });
      const gp = await loadPage('parcours.html', w => {
        w.localStorage.setItem(SRS.KEY, JSON.stringify(dg));
        w.localStorage.setItem('fr-parcours-game-v1', JSON.stringify({ seenRank: 1, seenBadges: [] }));
      });
      d = gp.window.document;
      ok(/Niveau 2 · Apprenti/.test(d.getElementById('gRank').textContent) && /50 XP/.test(d.getElementById('gXp').textContent),
        'progression : 50 XP (2+3 points) → Niveau 2 · Apprenti');
      ok(d.getElementById('gPoints').textContent === '1/46' && d.getElementById('gBadges').textContent === '2/15',
        'HUD : 1/46 points acquis, 2/15 badges');
      ok([...d.querySelectorAll('#gBadgesList .bdg.on b')].map(b => b.textContent).join('|') === 'Premier pas|Premier acquis',
        'badges débloqués : Premier pas + Premier acquis');
      ok(!d.getElementById('gToast').hidden && /Nouveau rang : 2 · Apprenti/.test(d.getElementById('gToast').textContent) &&
        /Badges débloqués : Premier pas, Premier acquis/.test(d.getElementById('gToast').textContent),
        'toast : nouveau rang + nouveaux badges');
      ok(/Le gérondif/.test(d.querySelector('#gMission .mission-title').textContent), 'mission suivante : Le gérondif');
      const here = d.querySelectorAll('#gWorlds .world.here');
      ok(here.length === 1 && /1\/19 acquis/.test(here[0].textContent), 'carte : monde B1 « ici », 1/19 acquis');
      const rule = d.querySelector('#gMission [data-open]');
      const pid = rule.getAttribute('data-open');
      rule.dispatchEvent(new gp.window.MouseEvent('click', { bubbles: true }));
      ok(!!d.querySelector('#gp-' + pid + ' details.gp-more').open, '« Voir la règle » ouvre l’explication du point');
      d.querySelector('#me .me-btn').dispatchEvent(new gp.window.MouseEvent('click', { bubbles: true }));
      ok(d.getElementById('game').hidden && d.getElementById('gToast').hidden, '« Masquer ma progression » masque aussi le jeu et son toast');
      d.querySelector('#me .me-btn').dispatchEvent(new gp.window.MouseEvent('click', { bubbles: true }));
      ok(!d.getElementById('game').hidden && /Le gérondif/.test(d.querySelector('#gMission .mission-title').textContent),
        '« Afficher ma progression » rétablit le jeu');
      gp.window.close();
    }

    // ---- world boss challenges ----
    {
      const bpDoc = SRS.emptyDoc();
      const twoPerfect = () => [
        { t: NOW - 2 * H, last: NOW - 2 * H, score: 4, total: 4, almost: 0 },
        { t: NOW - H, last: NOW - H, score: 4, total: 4, almost: 0 }];
      bpDoc.exo['lecon-ai.html|ai-a2-2'] = twoPerfect();
      bpDoc.exo['lecon-france.html|fr-a2-2'] = twoPerfect();
      bpDoc.exo['lecon-france.html|fr-a2-3'] = twoPerfect();
      const bpPage = await loadPage('parcours.html', w => {
        w.localStorage.setItem(SRS.KEY, JSON.stringify(bpDoc));
      });
      const w = bpPage.window, d = w.document;
      const P3 = w.Parcours;
      const data = JSON.parse(d.getElementById('gp-data').textContent);
      const metaA1 = data.levels.find(x => x.id === 'A1');
      const bp2 = P3.bossProgress({ byLevel: { A1: { taught: 6, acquiredTaught: 2 } } }, metaA1);
      ok(bp2.need === 3 && bp2.ready === false, 'boss : seuil = moitié des points avec leçon (A1 : 3)');
      ok(P3.bossProgress({ byLevel: { A1: { taught: 6, acquiredTaught: 3 } } }, metaA1).ready === true,
        'boss : prêt à 3/6 points A1 acquis');
      const poolA1 = P3.bossPool(data, 'A1', 42);
      ok(poolA1.length === 5 && poolA1.every(q => q.q.lv === 'A1' && q.options.length === 3 && q.options[q.correct] === q.q.fr),
        'bossPool : 5 questions A1, 3 options, bonne réponse présente');
      ok(JSON.stringify(poolA1) === JSON.stringify(P3.bossPool(data, 'A1', 42)) && P3.bossPool(data, 'C2', 1).length === 0,
        'bossPool : déterministe par graine, aucun boss C2 sans questions');

      ok(d.querySelectorAll('#gBosses .boss').length === 6 && d.getElementById('gBossCount').textContent === '0 / 5 vaincus',
        'boss : 6 tuiles (un boss par monde) et compteur 0 / 5 vaincus');
      const a1Tile = () => d.querySelector('#gBosses .boss[data-boss="A1"]');
      ok(!a1Tile().disabled && a1Tile().classList.contains('ready') && /Le Dragon des bases/.test(a1Tile().textContent) &&
        /Affronter/.test(a1Tile().textContent), 'boss A1 : débloqué (3/6 points acquis), bouton « Affronter »');
      const a2Tile = d.querySelector('#gBosses .boss[data-boss="A2"]');
      ok(a2Tile.disabled && /Verrouillé/.test(a2Tile.textContent) && /0\/5 points acquis/.test(a2Tile.textContent),
        'boss A2 : verrouillé (0/5 points acquis)');
      const c2Tile = d.querySelector('#gBosses .boss[data-boss="C2"]');
      ok(c2Tile.disabled && /Bientôt/.test(c2Tile.textContent) && /Gardien du seuil/.test(c2Tile.textContent),
        'boss C2 : « Bientôt », pas encore de leçons');

      const click = el => el.dispatchEvent(new w.MouseEvent('click', { bubbles: true }));
      const answer = good => {
        const en = d.querySelector('#gBosses .g-quiz-en').textContent;
        const qb = data.quiz.find(x => x.lv === 'A1' && '« ' + x.en + ' »' === en);
        const btns = [...d.querySelectorAll('#gBosses .g-quiz-opt')];
        const b = good ? btns.find(x => x.textContent === qb.fr) : btns.find(x => x.textContent !== qb.fr);
        click(b);
      };
      click(a1Tile());
      ok(!!d.querySelector('#gBosses .boss-battle') && /Le Dragon des bases/.test(d.querySelector('.boss-title').textContent) &&
        /Question 1 \/ 5/.test(d.querySelector('.boss-sub').textContent) && /100 \/ 100 PV/.test(d.querySelector('.boss-hp').textContent),
        'boss A1 : arène lancée (question 1 / 5, 100 PV)');
      ok(d.querySelector('.boss-hearts').textContent === '❤️❤️❤️' && d.querySelectorAll('#gBosses .g-quiz-opt').length === 3,
        'boss : 3 cœurs et 3 options');

      answer(true);
      ok(!!d.querySelector('#gBosses .g-quiz-fb.ok') && /Touché ! −20 PV/.test(d.querySelector('.g-quiz-fb').textContent) &&
        /80 \/ 100 PV/.test(d.querySelector('.boss-hp').textContent) && /Attaque suivante/.test(d.querySelector('.g-boss-next').textContent),
        'boss : bonne réponse → −20 PV');
      click(d.querySelector('.g-boss-next'));
      answer(false);
      ok(!!d.querySelector('#gBosses .g-quiz-fb.ko') && /Raté !/.test(d.querySelector('.g-quiz-fb').textContent) &&
        d.querySelector('.boss-hearts').textContent === '❤️❤️🤍' && /80 \/ 100 PV/.test(d.querySelector('.boss-hp').textContent),
        'boss : mauvaise réponse → −1 cœur, PV inchangés');
      click(d.querySelector('.g-boss-next'));
      for (let k = 0; k < 3; k++) {
        answer(true);
        if (k < 2) click(d.querySelector('.g-boss-next'));
      }
      ok(/20 \/ 100 PV/.test(d.querySelector('.boss-hp').textContent) && /Voir le résultat/.test(d.querySelector('.g-boss-next').textContent),
        'boss : 4 bonnes réponses sur 5 → 20 PV restants');
      click(d.querySelector('.g-boss-next'));
      ok(!!d.querySelector('.boss-result.lose') && /Le boss résiste/.test(d.querySelector('.boss-result').textContent) &&
        /4\/5/.test(d.querySelector('.boss-result').textContent) && /1 tentative/.test(d.querySelector('.boss-result').textContent),
        'boss : 4/5 → le boss résiste (écran de défaite)');
      const st1 = JSON.parse(w.localStorage.getItem('fr-parcours-game-v1')).bosses.A1;
      ok(st1.attempts === 1 && st1.best === 4 && !st1.wins, 'boss : tentative et meilleur score enregistrés');
      click([...d.querySelectorAll('.boss-result button')].find(b => /Retour/.test(b.textContent)));
      ok(d.querySelectorAll('#gBosses .boss').length === 6 && /Meilleur 4\/5/.test(a1Tile().textContent),
        'boss : retour à la liste, meilleur score 4/5 affiché');

      click(a1Tile());
      for (let k = 0; k < 5; k++) {
        answer(true);
        click(d.querySelector('.g-boss-next'));
      }
      const resWin = d.querySelector('.boss-result.win');
      ok(!!resWin && /Boss vaincu/.test(resWin.textContent) && /5\/5/.test(resWin.textContent) &&
        /1 victoire/.test(resWin.textContent), 'boss A1 : 5/5 → boss vaincu');
      const st2 = JSON.parse(w.localStorage.getItem('fr-parcours-game-v1')).bosses.A1;
      ok(st2.wins === 1 && st2.attempts === 2 && st2.best === 5, 'boss : victoire, tentatives et meilleur score persistés');
      ok([...d.querySelectorAll('#gBadgesList .bdg.on b')].some(b => b.textContent === 'Tombeur de boss') &&
        d.querySelectorAll('#gBadgesList .bdg').length === 15, 'boss : badge « Tombeur de boss » débloqué (15 badges au total)');
      ok(!d.getElementById('gToast').hidden && /Boss vaincu/.test(d.getElementById('gToast').textContent),
        'boss : toast « Boss vaincu » après la victoire');
      click(d.querySelector('.boss-result .g-btn.ghost'));
      ok(/Vaincu ✓/.test(a1Tile().textContent) && d.getElementById('gBossCount').textContent === '1 / 5 vaincus',
        'boss : tuile A1 « Vaincu ✓ » et compteur 1 / 5');
      click(a1Tile());
      click(d.querySelector('.g-boss-flee'));
      ok(!d.querySelector('.boss-battle') && JSON.parse(w.localStorage.getItem('fr-parcours-game-v1')).bosses.A1.attempts === 2,
        'boss : « Fuir le combat » revient à la liste sans enregistrer de tentative');
      bpPage.window.close();
    }
  }

  console.log('\n' + passed + ' passed, ' + failed + ' failed');
  process.exit(failed ? 1 : 0);
})().catch(e => { console.error('CRASH:', e); process.exit(2); });
