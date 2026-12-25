// Tests for content/curriculum.json and the data-gp tags on lesson grammar points.
// Run:  node tools/test_curriculum.js   (no dependencies)
const path = require('path');
const fs = require('fs');
const PROJ = path.resolve(__dirname, '..');

let passed = 0, failed = 0;
function ok(cond, msg) {
  if (cond) { passed++; console.log('  pass:', msg); }
  else { failed++; console.log('  FAIL:', msg); }
}

const cur = JSON.parse(fs.readFileSync(path.join(PROJ, 'content/curriculum.json'), 'utf8'));
const LV = cur.levels;
const byId = {};
cur.points.forEach(p => { byId[p.id] = p; });

console.log('== curriculum.json');
ok(JSON.stringify(LV) === JSON.stringify(['A1', 'A2', 'B1', 'B2', 'C1', 'C2']), 'six niveaux A1→C2');
ok(Object.keys(byId).length === cur.points.length, 'identifiants uniques (' + cur.points.length + ' points)');
const badShape = cur.points.filter(p => !/^[a-z0-9-]+$/.test(p.id) || !LV.includes(p.level) ||
  !cur.categories[p.cat] || !p.title || !p.summary);
ok(badShape.length === 0, 'chaque point a id/niveau/catégorie/titre/résumé valides' +
  (badShape.length ? ' — ' + badShape.map(p => p.id).join(', ') : ''));
LV.forEach(lv => {
  const n = cur.points.filter(p => p.level === lv).length;
  ok(n >= 5, lv + ' : ' + n + ' points');
});
const badPre = [];
cur.points.forEach(p => (p.prereq || []).forEach(q => {
  if (!byId[q]) badPre.push(p.id + '→' + q + ' (inconnu)');
  else if (LV.indexOf(byId[q].level) > LV.indexOf(p.level)) badPre.push(p.id + '→' + q + ' (niveau supérieur)');
}));
ok(badPre.length === 0, 'prérequis existants et de niveau ≤' + (badPre.length ? ' — ' + badPre.join(', ') : ''));
function hasCycle() {
  const state = {};
  function visit(id) {
    if (state[id] === 1) return true;
    if (state[id] === 2) return false;
    state[id] = 1;
    const c = (byId[id].prereq || []).some(q => byId[q] && visit(q));
    state[id] = 2;
    return c;
  }
  return cur.points.some(p => visit(p.id));
}
ok(!hasCycle(), 'pas de cycle dans les prérequis');

console.log('== tags data-gp des leçons');
const lessons = JSON.parse(fs.readFileSync(path.join(PROJ, 'lessons.json'), 'utf8'));
function grammarTags(html) {
  const s = html.indexOf('<section id="grammaire">');
  const e = html.indexOf('</section>', s);
  const sec = html.slice(s, e);
  const out = [];
  const re = /<h3(\s[^>]*)?>([\s\S]*?)<\/h3>/g;
  let m;
  while ((m = re.exec(sec))) {
    const title = m[2].replace(/<[^>]+>/g, '').trim();
    if (!/^G\d+/.test(title)) continue;
    const gp = /data-gp="([^"]*)"/.exec(m[1] || '');
    out.push({ title, ids: gp ? gp[1].split(/\s+/).filter(Boolean) : [] });
  }
  return out;
}
const coverage = {};
const recipTargets = [];
let total = 0;
lessons.forEach(l => {
  const html = fs.readFileSync(path.join(PROJ, l.file), 'utf8');
  const tags = grammarTags(html);
  total += tags.length;
  const untagged = tags.filter(t => !t.ids.length).map(t => t.title);
  ok(tags.length > 0 && untagged.length === 0, l.file + ' : ' + tags.length + ' points tous tagués' +
    (untagged.length ? ' — manquants : ' + untagged.join(' | ') : ''));
  const unknown = [].concat(...tags.map(t => t.ids)).filter(id => !byId[id]);
  ok(unknown.length === 0, l.file + ' : identifiants connus' + (unknown.length ? ' — ' + unknown.join(', ') : ''));
  tags.forEach(t => t.ids.forEach(id => { (coverage[id] = coverage[id] || []).push(l.file); }));
  const gsecStart = html.indexOf('<section id="grammaire">');
  const gsec = html.slice(gsecStart, html.indexOf('</section>', gsecStart));
  const conceptIds = [].concat(...tags.map(t => t.ids));
  recipTargets.push(...conceptIds);
  const plinks = [...gsec.matchAll(/<a class="gp-parcours-link" href="parcours\.html#gp-([^"]+)" title="Voir « ([^"]+) » dans le parcours (\w+)">([^<]+) →<\/a>/g)];
  const linkIds = plinks.map(m => m[1]);
  const unesc = s => s.replace(/&#x27;/g, "'").replace(/&quot;/g, '"')
    .replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&amp;/g, '&');
  const badRecip = plinks.filter(m => {
    const p = byId[m[1]];
    return !p || p.title !== unesc(m[2]) || p.level !== m[3] ||
      unesc(m[4]) !== p.level + ' · ' + p.title;
  });
  ok(linkIds.join(' ') === conceptIds.join(' ') && badRecip.length === 0,
    l.file + ' : ' + linkIds.length + ' liens réciproques vers parcours.html' +
    (badRecip.length ? ' — invalides : ' + badRecip.map(m => m[1]).join(', ') : ''));
  ok(new RegExp('<h2[^>]*><span class="num">4</span>Grammaire<a class="gp-all" href="parcours\\.html"').test(gsec),
    l.file + ' : lien « Tout le parcours » dans l’en-tête Grammaire');
  const slug = { 'lecon-ai.html': 'ai', 'lecon-dommage.html': 'dommage', 'lecon-france.html': 'france', 'lecon-accueil-client.html': 'accueil-client', 'lecon-accueil-client-2.html': 'accueil-client-2', 'lecon-accueil-client-3.html': 'accueil-client-3', 'lecon-accueil-client-4.html': 'accueil-client-4', 'lecon-accueil-client-5.html': 'accueil-client-5', 'lecon-accueil-client-6.html': 'accueil-client-6', 'lecon-accueil-client-7.html': 'accueil-client-7' }[l.file];
  const src = slug && path.join(PROJ, 'content', slug, 'src', 'part4.html');
  if (src && fs.existsSync(src)) {
    const shtml = fs.readFileSync(src, 'utf8');
    const same = JSON.stringify(grammarTags(shtml)) === JSON.stringify(tags);
    ok(same, l.file + ' : tags identiques dans content/' + slug + '/src/part4.html');
    const sLinks = [...shtml.matchAll(/<a class="gp-parcours-link" href="parcours\.html#gp-([^"]+)"/g)].map(m => m[1]);
    ok(sLinks.join(' ') === conceptIds.join(' '), l.file + ' : liens réciproques aussi dans content/' + slug + '/src/part4.html');
  }
});
ok(total >= 34, total + ' points de grammaire au total');

console.log('== explications détaillées (content/explications)');
const EX_DIR = path.join(PROJ, 'content', 'explications');
const expl = {};
const exFiles = fs.existsSync(EX_DIR) ? fs.readdirSync(EX_DIR).filter(f => f.endsWith('.json')) : [];
exFiles.forEach(f => Object.assign(expl, JSON.parse(fs.readFileSync(path.join(EX_DIR, f), 'utf8'))));
LV.forEach(lv => {
  const file = path.join(EX_DIR, lv + '.json');
  const ids = cur.points.filter(p => p.level === lv).map(p => p.id);
  const got = fs.existsSync(file) ? Object.keys(JSON.parse(fs.readFileSync(file, 'utf8'))) : [];
  ok(JSON.stringify(got) === JSON.stringify(ids), lv + '.json : une explication par point du niveau, dans l’ordre (' + got.length + '/' + ids.length + ')');
});
const KEYS = ['intro', 'regles', 'forme', 'exemples', 'pieges', 'astuce'];
const exBad = [];
Object.keys(expl).forEach(id => {
  const e = expl[id];
  const why = [];
  if (!byId[id]) why.push('id inconnu');
  if (Object.keys(e).some(k => !KEYS.includes(k))) why.push('clé inconnue');
  if (typeof e.intro !== 'string' || !e.intro.trim()) why.push('intro');
  if (!Array.isArray(e.regles) || e.regles.length < 2 || e.regles.length > 5) why.push('regles 2–5');
  if (e.forme && (!Array.isArray(e.forme) || e.forme.length > 5)) why.push('forme ≤ 5');
  if (!Array.isArray(e.exemples) || e.exemples.length < 3 || e.exemples.length > 5 ||
      e.exemples.some(x => !x.fr || !x.en)) why.push('exemples 3–5 {fr, en}');
  if (!Array.isArray(e.pieges) || e.pieges.length < 1 || e.pieges.length > 3) why.push('pieges 1–3');
  const txt = JSON.stringify(e);
  if (/<[a-zA-Z\/]/.test(txt)) why.push('HTML interdit');
  if (/[\u{1F300}-\u{1FAFF}\u{2600}-\u{27BF}]/u.test(txt)) why.push('emoji');
  if (why.length) exBad.push(id + ' (' + why.join(', ') + ')');
});
ok(exBad.length === 0, 'format des explications valide' + (exBad.length ? ' — ' + exBad.join('; ') : ''));

console.log('== tags « concepts » des exercices');
function exoSpecs(html) {
  return [...html.matchAll(/<div class="exo"><script type="application\/json">([\s\S]*?)<\/script>/g)]
    .map(m => { try { return JSON.parse(m[1]); } catch (e) { return { bad: true }; } });
}
let nExo = 0, nExoGram = 0;
const exoCov = {};
lessons.forEach(l => {
  const specs = exoSpecs(fs.readFileSync(path.join(PROJ, l.file), 'utf8'));
  nExo += specs.length;
  const bad = specs.filter(x => x.bad || !x.id || !Array.isArray(x.concepts) || x.concepts.some(c => !byId[c]));
  ok(specs.length > 0 && bad.length === 0, l.file + ' : ' + specs.length + ' exercices, tous avec « concepts » valides' +
    (bad.length ? ' — ' + bad.map(x => x.id || '?').join(', ') : ''));
  specs.forEach(x => {
    if (x.concepts && x.concepts.length) nExoGram++;
    (x.concepts || []).forEach(c => { (exoCov[c] = exoCov[c] || []).push(l.file + '|' + x.id); });
  });
  const slug = { 'lecon-ai.html': 'ai', 'lecon-dommage.html': 'dommage', 'lecon-france.html': 'france', 'lecon-accueil-client.html': 'accueil-client', 'lecon-accueil-client-2.html': 'accueil-client-2', 'lecon-accueil-client-3.html': 'accueil-client-3', 'lecon-accueil-client-4.html': 'accueil-client-4', 'lecon-accueil-client-5.html': 'accueil-client-5', 'lecon-accueil-client-6.html': 'accueil-client-6', 'lecon-accueil-client-7.html': 'accueil-client-7' }[l.file];
  const src = slug && path.join(PROJ, 'content', slug, 'src', 'part5.html');
  if (src && fs.existsSync(src)) {
    const pick = a => JSON.stringify(a.map(x => [x.id, x.concepts]));
    ok(pick(exoSpecs(fs.readFileSync(src, 'utf8'))) === pick(specs), l.file + ' : mêmes tags dans content/' + slug + '/src/part5.html');
  }
});
ok(nExoGram >= 20, nExoGram + '/' + nExo + ' exercices travaillent un point de grammaire');
const gramNoExo = Object.keys(coverage).filter(id => !exoCov[id]);
console.log('  (information) points enseignés sans exercice : ' + (gramNoExo.join(', ') || 'aucun'));

console.log('== parcours.html');
const { spawnSync } = require('child_process');
const parcours = fs.readFileSync(path.join(PROJ, 'parcours.html'), 'utf8');
const parcoursIds = new Set([...parcours.matchAll(/<article class="gp[^"]*" id="gp-([^"]+)"/g)].map(m => m[1]));
const missingTargets = [...new Set(recipTargets)].filter(id => !parcoursIds.has(id));
ok(missingTargets.length === 0, 'liens réciproques : toutes les cibles existent dans parcours.html (' +
  new Set(recipTargets).size + ' points)' + (missingTargets.length ? ' — manquants : ' + missingTargets.join(', ') : ''));
const fresh = spawnSync('python3', ['-c',
  'import json,sys; sys.path.insert(0,"tools"); import build_roadmap as b; ' +
  'sys.stdout.write(b.build(json.load(open("content/curriculum.json")), json.load(open("lessons.json"))))'],
  { cwd: PROJ, encoding: 'utf8' });
ok(fresh.status === 0 && fresh.stdout === parcours, 'parcours.html à jour (relancer tools/build_roadmap.py sinon)');
const arts = [...parcours.matchAll(/<article class="gp[^"]*" id="gp-([^"]+)" data-gp="([^"]+)">([\s\S]*?)<\/article>/g)];
ok(arts.length === cur.points.length && arts.every(a => byId[a[1]] && a[1] === a[2]),
  'un article par point du curriculum (' + arts.length + ')');
const badLinks = [];
let nLinks = 0;
arts.forEach(a => {
  for (const m of a[3].matchAll(/href="(lecon-[^"?]+)\?niveau=(\w+)#(gram-(\w+)-G\d+)"/g)) {
    nLinks++;
    const [, file, lv, anchor, alv] = m;
    const page = fs.existsSync(path.join(PROJ, file)) ? fs.readFileSync(path.join(PROJ, file), 'utf8') : '';
    const h = new RegExp('<h3 id="' + anchor + '" data-gp="([^"]+)"').exec(page);
    const before = h ? page.slice(0, h.index) : '';
    const lastLv = (before.match(/data-lv="(\w+)"/g) || []).pop() || '';
    if (!h || lv !== alv || lastLv !== 'data-lv="' + lv + '"' || !h[1].split(' ').includes(a[1]))
      badLinks.push(a[1] + ' → ' + m[1]);
  }
});
ok(nLinks >= 34 && badLinks.length === 0, nLinks + ' liens « Étudier dans » → bon fichier, bon parcours, bon point' +
  (badLinks.length ? ' — ' + badLinks.join(', ') : ''));
const withMore = arts.filter(a => /<details class="gp-more"><summary>Explication détaillée<\/summary>/.test(a[3]));
ok(withMore.length === cur.points.length, 'chaque point a une « Explication détaillée » dépliable (' + withMore.length + '/' + cur.points.length + ')');
const moreHtml = withMore.map(a => a[3].slice(a[3].indexOf('<details'), a[3].indexOf('</details>'))).join('');
ok(!/\*\*|~~/.test(moreHtml), 'balisage **gras** / ~~barré~~ converti partout');
ok(!/<(?!\/?(details|summary|div|p|h5|ul|li|span|b|s)\b)[a-z]/i.test(moreHtml), 'aucune balise HTML autre que celles du gabarit');
const prereqLinks = [...parcours.matchAll(/href="#gp-([^"]+)"/g)].map(m => m[1]);
ok(prereqLinks.length > 0 && prereqLinks.every(id => byId[id]), 'liens de prérequis internes valides');
const navOk = lessons.every(l => fs.readFileSync(path.join(PROJ, l.file), 'utf8').includes('href="parcours.html"')) &&
  ['index.html', 'progres.html'].every(f => fs.readFileSync(path.join(PROJ, f), 'utf8').includes('href="parcours.html"'));
ok(navOk, 'parcours.html lié depuis index, Mes progrès et chaque leçon');
const sideNavOk = lessons.every(l => {
  const html = fs.readFileSync(path.join(PROJ, l.file), 'utf8');
  const aside = /<aside class="sidepanel"[\s\S]*?<\/aside>/.exec(html);
  if (!aside) return false;
  const block = /<!--LESSONS_NAV-->([\s\S]*?)<!--\/LESSONS_NAV-->/.exec(aside[0]);
  if (!block) return false;
  const hrefs = [...block[1].matchAll(/<a href="([^"]+)">/g)].map(m => m[1]);
  return hrefs.join('|') === 'progres.html|parcours.html|index.html';
});
ok(sideNavOk, 'menu latéral : seulement Mes progrès, Parcours A1 → C2 et Toutes les leçons (pas la liste des leçons)');

console.log('== i18n FR / EN /中文');
const metaI18n = {};
['en', 'zh'].forEach(lang => {
  const p = path.join(PROJ, 'content/i18n/curriculum-' + lang + '.json');
  metaI18n[lang] = fs.existsSync(p) ? JSON.parse(fs.readFileSync(p, 'utf8')) : {};
});
const curIds = cur.points.map(p => p.id);
const metaOk = ['en', 'zh'].every(lang => {
  const m = metaI18n[lang] || {};
  return Object.keys(cur.categories).every(k => m.categories && m.categories[k]) &&
    cur.levels.every(lv => m.levels && m.levels[lv] && m.levels[lv].name && m.levels[lv].can) &&
    curIds.every(id => m.points && m.points[id] && m.points[id].title && m.points[id].summary) &&
    Object.keys(m.bosses || {}).length === 6 &&
    Object.keys(m.points || {}).length === curIds.length;
});
ok(metaOk, 'catalogue, niveaux, catégories et boss traduits en EN et 中文 (92 points chacun)');
const explBad = [];
const explCache = { fr: {}, en: {}, zh: {} };
const loadExpl = (lang, lv) => {
  if (!explCache[lang][lv]) {
    const dir = lang === 'fr' ? 'content/explications' : 'content/explications/' + lang;
    const p = path.join(PROJ, dir, lv + '.json');
    explCache[lang][lv] = fs.existsSync(p) ? JSON.parse(fs.readFileSync(p, 'utf8')) : {};
  }
  return explCache[lang][lv];
};
cur.points.forEach(pt => {
  const fr = loadExpl('fr', pt.level)[pt.id] || {};
  ['en', 'zh'].forEach(lang => {
    const tr = loadExpl(lang, pt.level)[pt.id];
    if (!tr || !tr.intro || !Array.isArray(tr.regles) || !tr.regles.length ||
        !Array.isArray(tr.pieges) || !Array.isArray(tr.exemples) ||
        tr.regles.length !== (fr.regles || []).length ||
        tr.exemples.length !== (fr.exemples || []).length ||
        (!!tr.astuce) !== (!!fr.astuce) ||
        (!!tr.forme) !== (!!fr.forme) ||
        (lang === 'zh' && tr.exemples.some(ex => !ex.zh || !ex.fr))) explBad.push(lang + ':' + pt.id);
  });
});
ok(explBad.length === 0, 'explications détaillées traduites en EN et 中文 pour les 92 points' +
  (explBad.length ? ' — manquants : ' + explBad.slice(0, 5).join(', ') : ''));
const hasLangSwitch = f => {
  const h = fs.readFileSync(path.join(PROJ, f), 'utf8');
  return /data-lang-btn="fr"/.test(h) && /data-lang-btn="en"/.test(h) && /data-lang-btn="zh"/.test(h) &&
    /src="i18n\.js"/.test(h) && /id="(i18n-data|gp-i18n)"/.test(h);
};
ok(hasLangSwitch('parcours.html') && hasLangSwitch('progres.html') && hasLangSwitch('index.html'),
  'parcours.html, progres.html et index.html : sélecteur FR/EN/中文 + dictionnaire i18n embarqué');

let JSDOM = null;
try { JSDOM = require('jsdom').JSDOM; } catch (e) {}
if (JSDOM) {
  console.log('== lien profond ?niveau= (jsdom)');
  const file = path.join(PROJ, 'lecon-ai.html');
  const dom = new JSDOM(fs.readFileSync(file, 'utf8'), {
    url: 'file://' + file + '?niveau=b1#gram-b1-G2', runScripts: 'dangerously'
  });
  const d = dom.window.document;
  ok(d.querySelector("input[name='niveau']:checked").value === 'b1', '?niveau=b1 coche le parcours B1');
  ok(d.body.dataset.niveau === 'b1' && !d.getElementById('gram-b1-G2').closest('[data-lv]').hidden,
    'le bloc B1 de la grammaire est visible');
  const dom2 = new JSDOM(fs.readFileSync(file, 'utf8'), { url: 'file://' + file + '?niveau=zz', runScripts: 'dangerously' });
  ok(dom2.window.document.body.dataset.niveau === 'a2', 'niveau inconnu → parcours par défaut');
} else {
  console.log('  (jsdom absent : test du lien profond ignoré — cd tools && npm i jsdom)');
}

console.log('== couverture (information)');
LV.forEach(lv => {
  const pts = cur.points.filter(p => p.level === lv);
  const cov = pts.filter(p => coverage[p.id]);
  console.log('  ' + lv + ' : ' + cov.length + '/' + pts.length + ' couverts par une leçon');
});

console.log('\n' + passed + ' passed, ' + failed + ' failed');
process.exit(failed ? 1 : 0);
