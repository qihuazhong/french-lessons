#!/usr/bin/env python3
"""Generate parcours.html — the CEFR grammar roadmap (A1 → C2).

Inputs: content/curriculum.json (the canonical inventory),
content/explications/<LEVEL>.json (the detailed explanation shown when a point
is expanded) and the data-gp tags
on every lesson's grammar <h3> (see tools/tag_grammar.py), read from the built
lesson pages listed in lessons.json. Each curriculum point lists the lessons
(and parcours) where it is taught, with a deep link
`lecon-x.html?niveau=b1#gram-b1-G2`; untaught points show « Bientôt ».

The page is fully readable without JS (generic roadmap). Every point is an
<article class="gp" data-gp="<id>"> so the personal mastery overlay (next
step) can decorate it client-side.

Run from the repo root:  python3 tools/build_roadmap.py
(also run by tools/add_lessons_nav.py)
"""
import html
import json
import os
import re

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
OUT = 'parcours.html'

LEVEL_INFO = {
    'A1': ('Découverte', '#b5530f', 'Se présenter, parler de ses goûts, poser des questions simples.'),
    'A2': ('Survie', '#1e7a46', 'Raconter au passé, décrire son quotidien, faire des projets.'),
    'B1': ('Seuil', '#16357a', 'Relier ses idées, donner son avis, exprimer regrets et hypothèses.'),
    'B2': ('Avancé', '#6b3fa0', 'Argumenter avec nuance, comprendre la presse, varier les registres.'),
    'C1': ('Autonome', '#0e6b62', 'Lire entre les lignes du discours public, écrire un français soutenu.'),
    'C2': ('Maîtrise', '#8a1c2b', 'Saisir l\'implicite, le style littéraire et toutes les variations.'),
}

# World bosses (one per world). `soon` is filled in build() when the level has
# no quiz question yet (C2 for now); C1 gets a short 2-question boss.
BOSSES = {
    'A1': {'name': 'Le Dragon des bases', 'emoji': '🐉',
           'desc': 'Un souffle de questions pour vérifier les fondations.'},
    'A2': {'name': 'Le Sphinx du passé', 'emoji': '🦁',
           'desc': 'Ses énigmes testent le passé, les projets et le quotidien.'},
    'B1': {'name': 'L’Hydre du subjonctif', 'emoji': '🐍',
           'desc': 'Des hypothèses, des regrets et des nuances à trancher.'},
    'B2': {'name': 'Le Golem de l’argumentation', 'emoji': '🗿',
           'desc': 'Un colosse de nuances : argumentez sans faute.'},
    'C1': {'name': 'Le Phénix du style', 'emoji': '🦅',
           'desc': 'Un défi stylistique pour lecteurs avertis.'},
    'C2': {'name': 'Le Gardien du seuil', 'emoji': '🏰',
           'desc': 'Le boss final arrive avec les prochaines leçons.'},
}


def esc(s):
    return html.escape(s, quote=True)


def lesson_coverage(lessons):
    """concept id -> [(lesson entry, level, G#, h3 id, title)]"""
    cov = {}
    for entry in lessons:
        src = open(os.path.join(ROOT, entry['file']), encoding='utf-8').read()
        s = src.find('<section id="grammaire">')
        sec = src[s:src.find('</section>', s)]
        for m in re.finditer(r'<h3 id="(gram-(\w+)-(G\d+))" data-gp="([^"]+)">(.*?)</h3>', sec, re.S):
            anchor, lv, g, ids, title = m.groups()
            title = re.sub(r'<[^>]+>', '', title).strip()
            for cid in ids.split():
                cov.setdefault(cid, []).append((entry, lv, g, anchor, title))
    return cov


def load_explanations(lang=None):
    """content/explications/[<lang>/]<LEVEL>.json → {point id: {intro, regles, forme?, exemples, pieges, astuce?}}"""
    out = {}
    d = os.path.join(ROOT, 'content', 'explications')
    if lang:
        d = os.path.join(d, lang)
    if not os.path.isdir(d):
        return out
    for name in sorted(os.listdir(d)):
        if name.endswith('.json'):
            with open(os.path.join(d, name), encoding='utf-8') as f:
                out.update(json.load(f))
    return out


def load_curriculum_i18n():
    out = {}
    for lang in ('en', 'zh'):
        path = os.path.join(ROOT, 'content', 'i18n', 'curriculum-%s.json' % lang)
        out[lang] = json.load(open(path, encoding='utf-8')) if os.path.exists(path) else {}
    return out


def load_ui_dict(name):
    path = os.path.join(ROOT, 'content', 'i18n', name)
    return json.load(open(path, encoding='utf-8')) if os.path.exists(path) else {'fr': {}, 'en': {}, 'zh': {}}


def inline(text):
    """Escape, then allow only **bold** and ~~strike~~ (wrong forms)."""
    t = html.escape(text, quote=False)
    t = re.sub(r'\*\*(.+?)\*\*', r'<b>\1</b>', t)
    t = re.sub(r'~~(.+?)~~', r'<s>\1</s>', t)
    return t


def explanation_html(e):
    if not e:
        return ''
    parts = ['<p class="ex-intro">%s</p>' % inline(e['intro'])]
    parts.append('<h5>Les règles</h5><ul>%s</ul>' % ''.join('<li>%s</li>' % inline(r) for r in e['regles']))
    if e.get('forme'):
        parts.append('<h5>La forme</h5><div class="ex-forme">%s</div>'
                     % ''.join('<div>%s</div>' % inline(f) for f in e['forme']))
    parts.append('<h5>Exemples</h5><ul class="ex-ex">%s</ul>' % ''.join(
        '<li><span class="fr">%s</span><span class="en">%s</span></li>' % (inline(x['fr']), inline(x['en']))
        for x in e['exemples']))
    parts.append('<h5>Pièges à éviter</h5><ul class="ex-pieges">%s</ul>'
                 % ''.join('<li>%s</li>' % inline(x) for x in e['pieges']))
    if e.get('astuce'):
        parts.append('<p class="ex-astuce"><b>Astuce :</b> %s</p>' % inline(e['astuce']))
    return ('<details class="gp-more"><summary>Explication détaillée</summary>'
            '<div class="ex">%s</div></details>' % ''.join(parts))


def quiz_bank(cur, cov, expl):
    """One example sentence pair per taught point, for the « Défi éclair » quiz."""
    bank = []
    for p in cur['points']:
        if p['id'] not in cov:
            continue
        e = (expl or {}).get(p['id']) or {}
        for ex in (e.get('exemples') or []):
            fr, en = ex.get('fr'), ex.get('en')
            if not fr or not en:
                continue
            fr = re.sub(r'\*\*(.+?)\*\*|~~(.+?)~~', lambda m: m.group(1) or m.group(2), fr).strip()
            en = re.sub(r'\*\*(.+?)\*\*|~~(.+?)~~', lambda m: m.group(1) or m.group(2), en).strip()
            bank.append({'p': p['id'], 'lv': p['level'], 't': p['title'], 'fr': fr, 'en': en})
            break
    return bank


def mastery_map(lessons):
    """Evidence sources for the personal overlay (see SRS.mastery):
    exo:   "<lesson>|<exoId>"        -> [concept ids]   (exercise "concepts")
    cards: "<lesson>|gram:<lv>:<G#>" -> [concept ids]   (grammar review cards)"""
    exo, cards = {}, {}
    for entry in lessons:
        src = open(os.path.join(ROOT, entry['file']), encoding='utf-8').read()
        for m in re.finditer(r'<div class="exo"><script type="application/json">(.*?)</script>', src, re.S):
            spec = json.loads(m.group(1))
            if spec.get('concepts'):
                exo['%s|%s' % (entry['file'], spec['id'])] = spec['concepts']
        for m in re.finditer(r'<h3 id="gram-(\w+)-(G\d+)" data-gp="([^"]+)">', src):
            cards['%s|gram:%s:%s' % (entry['file'], m.group(1), m.group(2))] = m.group(3).split()
    return {'exo': exo, 'cards': cards}


def point_html(p, by_id, cov, expl=None):
    taught = cov.get(p['id'], [])
    if taught:
        links = []
        for entry, lv, g, anchor, title in taught:
            links.append('<a class="where" href="%s?niveau=%s#%s" title="%s">%s <span data-lv="%s">parcours %s</span></a>'
                         % (esc(entry['file']), lv, anchor, esc(title), esc(entry['nav']), lv, lv.upper()))
        where = '<div class="study"><span class="lbl" data-i18n="point.studyIn">Étudier dans</span>' + ''.join(links) + '</div>'
    else:
        where = '<div class="study"><span class="soon" data-i18n="point.soon">Bientôt — pas encore de leçon</span></div>'
    pre = ''
    if p.get('prereq'):
        pre = '<p class="pre"><span data-i18n="point.before">Avant : </span>' + ', '.join(
            '<a href="#gp-%s">%s</a>' % (q, esc(by_id[q]['title'])) for q in p['prereq']) + '</p>'
    return ('<article class="gp%s" id="gp-%s" data-gp="%s">'
            '<div class="gp-head"><h4>%s</h4><span class="gp-state" hidden></span></div>'
            '<p class="sum">%s</p>%s%s%s</article>'
            % ('' if taught else ' uncovered', p['id'], p['id'], esc(p['title']), esc(p['summary']), pre,
               explanation_html((expl or {}).get(p['id'])), where))


def build(cur, lessons):
    by_id = {p['id']: p for p in cur['points']}
    cov = lesson_coverage(lessons)
    expl = load_explanations()
    cats = list(cur['categories'].keys())
    qbank = quiz_bank(cur, cov, expl)
    qcounts = {}
    for q in qbank:
        qcounts[q['lv']] = qcounts.get(q['lv'], 0) + 1
    cur_i18n = load_curriculum_i18n()
    ui = load_ui_dict('ui-parcours.json')
    sync_ui = load_ui_dict('ui-sync.json')
    for lang in ('fr', 'en', 'zh'):
        for sk, sv in (sync_ui.get(lang) or {}).items():
            ui.setdefault(lang, {})[sk] = sv
    for lang in ('fr', 'en', 'zh'):
        table = ui.setdefault(lang, {})
        if lang == 'fr':
            for ck, cname in cur['categories'].items():
                table['cat.' + ck] = cname
            for lv in cur['levels']:
                table['level.%s.name' % lv] = LEVEL_INFO[lv][0]
                table['level.%s.can' % lv] = LEVEL_INFO[lv][2]
            for lv, b in BOSSES.items():
                table['boss.%s.name' % lv] = b['name']
                table['boss.%s.desc' % lv] = b['desc']
        else:
            ci = cur_i18n.get(lang, {})
            for ck in cur['categories']:
                table['cat.' + ck] = (ci.get('categories') or {}).get(ck) or ui['fr'].get('cat.' + ck, ck)
            for lv in cur['levels']:
                lvd = (ci.get('levels') or {}).get(lv) or {}
                table['level.%s.name' % lv] = lvd.get('name') or ui['fr'].get('level.%s.name' % lv, lv)
                table['level.%s.can' % lv] = lvd.get('can') or ui['fr'].get('level.%s.can' % lv, '')
            for lv, b in BOSSES.items():
                bd = (ci.get('bosses') or {}).get(lv) or {}
                table['boss.%s.name' % lv] = bd.get('name') or ui['fr'].get('boss.%s.name' % lv, b['name'])
                table['boss.%s.desc' % lv] = bd.get('desc') or ui['fr'].get('boss.%s.desc' % lv, b['desc'])

    nav, sections, levels_meta = [], [], []
    total_cov = 0
    for wi, lv in enumerate(cur['levels']):
        name, color, can = LEVEL_INFO[lv]
        pts = [p for p in cur['points'] if p['level'] == lv]
        n_cov = sum(1 for p in pts if p['id'] in cov)
        total_cov += n_cov
        boss = dict(BOSSES.get(lv, {'name': 'Boss mystère', 'emoji': '👾', 'desc': ''}))
        boss['questions'] = min(5, qcounts.get(lv, 0))
        boss['soon'] = qcounts.get(lv, 0) == 0
        levels_meta.append({'id': lv, 'num': wi + 1, 'name': name, 'color': color,
                            'can': can, 'taught': n_cov, 'total': len(pts), 'boss': boss})
        nav.append('<a href="#niveau-%s" style="--lv:%s"><b>%s</b><small data-i18n="level.%s.name">%s</small></a>'
                   % (lv.lower(), color, lv, lv, name))
        groups = []
        for c in cats:
            cp = [p for p in pts if p['cat'] == c]
            if not cp:
                continue
            groups.append('<div class="cat"><h3 data-i18n="cat.%s">%s</h3><div class="pts">%s</div></div>'
                          % (c, esc(cur['categories'][c]), ''.join(point_html(p, by_id, cov, expl) for p in cp)))
        sections.append('''<section class="level" id="niveau-%s" style="--lv:%s">
  <div class="level-head">
    <div class="badge">%s</div>
    <div><span class="world-lbl"><span data-i18n="levels.world">Monde</span> %d</span><h2>%s · <span data-i18n="level.%s.name">%s</span></h2><p data-i18n="level.%s.can">%s</p></div>
    <div class="count"><b>%d</b> <span data-i18n="levels.points">points</span><br><span><b>%d</b> <span data-i18n="levels.studied">étudiés dans une leçon</span></span><br><span class="lv-medal" hidden data-i18n="levels.worldDone">Monde terminé</span></div>
    <div class="lv-prog" hidden></div>
  </div>
  %s
</section>''' % (lv.lower(), color, lv, wi + 1, lv, lv, name, lv, esc(can), len(pts), n_cov, '\n  '.join(groups)))

    data = {
        'map': mastery_map(lessons),
        'levels': levels_meta,
        'quiz': qbank,
        'points': [{'id': p['id'], 'lv': p['level'], 'title': p['title'], 'pre': p.get('prereq', []),
                    'href': ('%s?niveau=%s#%s' % (cov[p['id']][0][0]['file'], cov[p['id']][0][1], cov[p['id']][0][3])
                             if p['id'] in cov else None)}
                   for p in cur['points']],
    }
    page = TEMPLATE
    for k, v in {
        '{DATA}': json.dumps(data, ensure_ascii=False, separators=(',', ':')).replace('</', '<\\/'),
        '{GP_I18N}': json.dumps({
            'ui': ui,
            'curriculum': {'en': cur_i18n.get('en', {}), 'zh': cur_i18n.get('zh', {})},
            'explanations': {'en': load_explanations('en'), 'zh': load_explanations('zh')},
            'vars': {'N': len(cur['points']), 'NCOV': total_cov, 'NLESSONS': len(lessons)},
        }, ensure_ascii=False, separators=(',', ':')).replace('</', '<\\/'),
        '{NAV}': '\n    '.join(nav),
        '{SECTIONS}': '\n'.join(sections),
        '{N}': str(len(cur['points'])),
        '{NCOV}': str(total_cov),
        '{NLESSONS}': str(len(lessons)),
    }.items():
        page = page.replace(k, v)
    return page


TEMPLATE = '''<!DOCTYPE html>
<html lang="fr">
<head>
<meta charset="UTF-8">
<meta name="viewport" content="width=device-width, initial-scale=1.0">
<link rel="icon" href="favicon.ico" sizes="any">
<link rel="icon" href="favicon.svg" type="image/svg+xml">
<link rel="apple-touch-icon" href="apple-touch-icon.png">
<meta name="theme-color" content="#16357a">
<title data-i18n="page.title">Parcours de grammaire A1 → C2</title>
<!-- Generated by tools/build_roadmap.py from content/curriculum.json — do not edit by hand. -->
<style>
  :root { --bleu: #16357a; --bleu-clair: #e8eefb; --rouge: #e63946; --jaune: #ffc93c; --jaune-fonce: #b37800;
          --vert: #1e9e63; --violet: #7c4dff; --orange: #f08c2e; --encre: #1c2742; --texte: #1f2937;
          --gris: #5c6470; --fond: #f2f6ff; --carte: #ffffff; --creme: #fffaf0; --bordure: #d8e2f3;
          --rond: ui-rounded, "SF Pro Rounded", "Arial Rounded MT Bold", "Hiragino Maru Gothic ProN", "Trebuchet MS", system-ui, sans-serif; }
  * { box-sizing: border-box; }
  [hidden] { display: none !important; }
  html { scroll-behavior: smooth; scroll-padding-top: 76px; }
  body { margin: 0; font-family: system-ui, -apple-system, "Segoe UI", Roboto, sans-serif;
         background: var(--fond) radial-gradient(#d8e2f4 1.1px, transparent 1.3px);
         background-size: 22px 22px; color: var(--texte); line-height: 1.55; font-size: 16px; }
  a { color: var(--bleu); }
  button { font-family: inherit; }

  /* ---- Hero ---- */
  header { background: linear-gradient(135deg, #16357a 0%, #2453a6 52%, #3b7be0 100%);
           color: #fff; padding: 2.25rem 1rem 2rem; position: relative; overflow: hidden; }
  header::before { content: ""; position: absolute; inset: 0;
                   background-image: radial-gradient(rgba(255,255,255,.17) 1.6px, transparent 1.8px);
                   background-size: 26px 26px; opacity: .75; pointer-events: none; }
  .head-inner { max-width: 1040px; margin: 0 auto; padding: 0 1rem; position: relative; z-index: 1;
                display: flex; align-items: center; justify-content: space-between; gap: 1.4rem; }
  .head-copy { min-width: 0; }
  .kicker { display: inline-block; text-transform: uppercase; letter-spacing: .1em; font-size: .68rem;
            font-weight: 800; font-family: var(--rond); color: #fff; background: rgba(255,255,255,.14);
            border: 1.5px solid rgba(255,255,255,.28); border-radius: 999px; padding: .16rem .7rem; margin: 0 0 .7rem; }
  header h1 { font-family: var(--rond); font-weight: 800; letter-spacing: -.01em;
              font-size: clamp(1.65rem, 3.8vw, 2.45rem); margin: 0 0 .5rem; line-height: 1.12;
              text-shadow: 0 2px 0 rgba(8,24,60,.25); }
  header p { margin: 0; color: #e3edff; max-width: 64ch; font-size: .95rem; }
  header p a { color: #fff; font-weight: 700; }
  .quests { display: grid; grid-template-columns: repeat(auto-fit, minmax(270px, 1fr)); gap: .8rem; margin-bottom: 1.7rem; }
  .review-banner { display: flex; align-items: center; gap: .75rem; background: var(--creme);
    border: 2px solid var(--encre); border-radius: 16px; padding: .7rem .85rem; text-decoration: none;
    color: var(--encre); box-shadow: 0 4px 0 rgba(28,39,66,.14); transition: transform .1s ease, box-shadow .1s ease; }
  .review-banner:hover { transform: translateY(-2px); box-shadow: 0 6px 0 rgba(28,39,66,.16); }
  .review-banner .b-ico { flex: 0 0 auto; width: 42px; height: 42px; border-radius: 13px; border: 2px solid var(--encre);
    display: grid; place-items: center; background: var(--jaune); color: var(--encre);
    box-shadow: inset 0 2px 0 rgba(255,255,255,.4), 0 2px 0 rgba(28,39,66,.2); }
  .review-banner.parcours .b-ico { background: #a9c8ff; }
  .review-banner .b-ico svg { width: 22px; height: 22px; }
  .review-banner .b-txt { flex: 1; font-size: .84rem; color: #4d5b73; font-weight: 500; line-height: 1.4; }
  .review-banner strong { display: block; font-family: var(--rond); color: var(--encre); font-size: .9rem; margin-top: .12rem; }
  .head-bird { flex: 0 0 auto; width: 156px; text-align: center; position: relative; }
  .bird-bubble { display: inline-block; background: #fff; color: var(--encre); border: 2px solid var(--encre);
                 border-radius: 14px; padding: .25rem .65rem; font-size: .76rem; font-weight: 800;
                 font-family: var(--rond); box-shadow: 0 3px 0 rgba(8,24,60,.32); position: relative; margin-bottom: .35rem; }
  .bird-bubble::after { content: ""; position: absolute; left: 50%; bottom: -7px; width: 10px; height: 10px;
                        background: #fff; border-right: 2px solid var(--encre); border-bottom: 2px solid var(--encre);
                        transform: translateX(-50%) rotate(45deg); }
  .piaf { display: block; width: 118px; height: 118px; margin: 0 auto; filter: drop-shadow(0 6px 0 rgba(8,24,60,.2)); }

  /* ---- World selector (sticky nav) ---- */
  .lvnav { position: sticky; top: 0; z-index: 30; background: rgba(255,250,240,.95);
           backdrop-filter: blur(8px); border-bottom: 2px solid var(--encre);
           box-shadow: 0 3px 0 rgba(28,39,66,.08); }
  .lvnav-inner { max-width: 1040px; margin: 0 auto; display: flex; gap: .45rem; padding: .55rem 1rem;
                 overflow-x: auto; align-items: center; scrollbar-width: thin; }
  .lvnav a { flex: 0 0 auto; display: flex; align-items: baseline; gap: .35rem; text-decoration: none;
             color: var(--encre); background: #fff; border: 2px solid var(--lv); border-radius: 12px;
             padding: .24rem .7rem; box-shadow: 0 3px 0 color-mix(in srgb, var(--lv) 36%, #dbe3f3);
             transition: transform .1s ease, box-shadow .1s ease, background .12s ease; }
  .lvnav a b { font-family: var(--rond); font-weight: 800; color: var(--lv); font-size: .88rem; }
  .lvnav a small { color: var(--gris); font-size: .7rem; font-weight: 700; }
  .lvnav a:hover { transform: translateY(-1px); box-shadow: 0 4px 0 color-mix(in srgb, var(--lv) 40%, #dbe3f3); }
  .lvnav a.on { background: var(--lv); color: #fff; transform: translateY(-1px);
                box-shadow: 0 3px 0 color-mix(in srgb, var(--lv) 52%, #000); }
  .lvnav a.on b { color: #fff; }
  .lvnav a.on small { color: rgba(255,255,255,.9); }
  .lvnav .filter { margin-left: auto; flex: 0 0 auto; font-size: .76rem; font-weight: 700; color: var(--encre);
                   display: flex; align-items: center; gap: .4rem; white-space: nowrap; cursor: pointer;
                   background: #fff; border: 2px solid var(--bordure); border-radius: 12px;
                   padding: .26rem .65rem; box-shadow: 0 3px 0 #dbe3f3; }
  .lvnav .filter:hover { background: #f4f8ff; }
  .lvnav .filter input { accent-color: var(--bleu); width: 15px; height: 15px; cursor: pointer; margin: 0; }
  .lvnav .filter .short { display: none; }
  .lang-switch { display: inline-flex; align-items: center; gap: 2px; flex: 0 0 auto; background: #fff;
                 border: 2px solid var(--encre); border-radius: 999px; padding: 2px; box-shadow: 0 2px 0 #c8d4ea; }
  .lang-switch button { font: inherit; font-family: var(--rond); font-size: .68rem; font-weight: 800;
                        border: 0; background: transparent; color: #4d5b73; border-radius: 999px;
                        padding: .16rem .5rem; min-height: 26px; cursor: pointer; line-height: 1.35; }
  .lang-switch button:hover { background: #eef5ff; color: var(--encre); }
  .lang-switch button.on { background: var(--bleu); color: #fff; box-shadow: 0 1px 0 #0b214f; }
  .lang-switch button:focus-visible { outline: 2px solid #5b8def; outline-offset: 2px; }

  main { max-width: 1040px; margin: 0 auto; padding: 1.4rem 1rem 3.5rem; }

  /* ---- Game dashboard ---- */
  .game { position: relative; background: var(--creme); border: 2px solid var(--encre); border-radius: 22px;
          padding: 1.1rem 1.15rem 1.15rem; margin-bottom: 1.1rem;
          box-shadow: 0 6px 0 rgba(28,39,66,.16), 0 14px 30px rgba(20,40,90,.08); }
  .g-top { position: relative; overflow: hidden; display: flex; flex-wrap: wrap; align-items: center;
           justify-content: space-between; gap: .85rem 1.2rem; color: #fff;
           background: linear-gradient(135deg, #16357a 0%, #2758b0 58%, #3d80e6 100%);
           border: 2px solid var(--encre); border-radius: 18px; padding: .95rem 1rem; }
  .g-top::before { content: ""; position: absolute; inset: 0; pointer-events: none;
                   background-image: radial-gradient(rgba(255,255,255,.18) 1.5px, transparent 1.7px);
                   background-size: 22px 22px; }
  .g-rank { position: relative; z-index: 1; display: flex; align-items: center; gap: .85rem; flex: 1 1 340px; min-width: 0; }
  .g-seal { width: 70px; height: 70px; flex: 0 0 auto; border-radius: 50%; color: var(--encre);
            background: radial-gradient(circle at 32% 26%, #ffe680, #ffc93c 56%, #f5a300 100%);
            border: 3px solid var(--encre); display: flex; flex-direction: column; align-items: center;
            justify-content: center; box-shadow: 0 0 0 4px rgba(255,255,255,.22), 0 4px 0 rgba(8,22,52,.35); }
  .g-seal b { font-family: var(--rond); font-size: 1.7rem; line-height: 1; font-weight: 800;
              text-shadow: 0 1px 0 rgba(255,255,255,.55); }
  .g-seal small { font-size: .53rem; text-transform: uppercase; letter-spacing: .09em; opacity: .85;
                  margin-top: .12rem; font-weight: 800; }
  .g-rank-txt { flex: 1 1 auto; min-width: 0; }
  .g-kicker { margin: 0; text-transform: uppercase; letter-spacing: .12em; font-size: .68rem;
              font-weight: 800; color: #ffd95a; font-family: var(--rond); }
  .g-rank-txt h2 { font-family: var(--rond); font-weight: 800; color: #fff; margin: .05rem 0 .15rem;
                   font-size: 1.45rem; line-height: 1.15; }
  .g-xp-row { display: flex; flex-wrap: wrap; align-items: baseline; gap: .15rem .6rem; font-size: .8rem; color: #d6e4ff; }
  .g-xp-row b { color: #ffd95a; font-family: var(--rond); font-size: 1rem; }
  .g-xp-bar { height: 14px; border-radius: 999px; background: #0f2350; border: 2px solid rgba(255,255,255,.28);
              overflow: hidden; margin-top: .35rem; padding: 2px; }
  .g-xp-bar i { display: block; height: 100%; width: 0; border-radius: 999px;
                background: repeating-linear-gradient(115deg, #ffd95a 0 10px, #ffc93c 10px 20px);
                box-shadow: inset 0 2px 0 rgba(255,255,255,.35);
                transition: width .6s cubic-bezier(.2,.8,.2,1); }
  .g-pills { position: relative; z-index: 1; display: grid; grid-template-columns: repeat(4, minmax(72px, 1fr));
             gap: .45rem; flex: 1 1 330px; max-width: 500px; }
  .g-pill { background: #fff; color: var(--encre); border: 2px solid var(--encre); border-radius: 13px;
            padding: .33rem .3rem .3rem; text-align: center; box-shadow: 0 3px 0 rgba(8,22,52,.35); }
  .g-pill:nth-child(1) { background: #fff6d6; }
  .g-pill:nth-child(2) { background: #e7f8ee; }
  .g-pill:nth-child(3) { background: #fff0ea; }
  .g-pill:nth-child(4) { background: #efeaff; }
  .g-pill b { display: block; color: var(--encre); font-family: var(--rond); font-size: 1.08rem; line-height: 1.2; }
  .g-pill span { display: block; font-size: .62rem; color: #4b5b78; text-transform: uppercase;
                 letter-spacing: .04em; font-weight: 800; margin-top: .12rem; }

  /* ---- World map trail ---- */
  .g-worlds { position: relative; display: grid; grid-template-columns: repeat(6, minmax(0, 1fr));
              gap: .65rem; margin: 1rem 0 .9rem; }
  .g-worlds::before { content: ""; position: absolute; left: 4%; right: 4%; top: 56px; z-index: 0;
                      border-top: 3px dashed #c3d2ea; }
  .world { --lv: var(--bleu); position: relative; z-index: 1; display: flex; flex-direction: column;
           gap: .08rem; background: #fff; border: 2px solid var(--encre); border-top: 6px solid var(--lv);
           border-radius: 16px; padding: .48rem .62rem .55rem; text-decoration: none; color: var(--texte);
           box-shadow: 0 4px 0 color-mix(in srgb, var(--lv) 36%, #d6dff0);
           transition: transform .12s ease, box-shadow .12s ease; }
  .world:hover { transform: translateY(-3px) rotate(-.4deg);
                 box-shadow: 0 7px 0 color-mix(in srgb, var(--lv) 40%, #d6dff0); }
  .world.here { box-shadow: 0 0 0 3px color-mix(in srgb, var(--lv) 38%, #fff),
                           0 5px 0 color-mix(in srgb, var(--lv) 42%, #d6dff0); transform: translateY(-2px); }
  .world.here::before { content: "ICI"; position: absolute; top: -13px; left: 50%; transform: translateX(-50%);
                        background: var(--lv); color: #fff; border: 1.5px solid var(--encre); border-radius: 999px;
                        font-family: var(--rond); font-size: .55rem; font-weight: 800; letter-spacing: .08em;
                        padding: .05rem .42rem; white-space: nowrap; }
  .world.done { background: linear-gradient(180deg, #f4fcf7, #fff); }
  .world.done::after { content: "✓"; position: absolute; right: .45rem; bottom: .42rem; width: 20px; height: 20px;
                       border-radius: 50%; background: var(--vert); color: #fff; display: grid; place-items: center;
                       font-size: .72rem; font-weight: 800; border: 1.5px solid var(--encre); }
  .world-ico { position: absolute; top: .42rem; right: .42rem; width: 30px; height: 30px; border-radius: 10px;
               display: grid; place-items: center; color: var(--lv); background: color-mix(in srgb, var(--lv) 14%, #fff);
               border: 1.5px solid color-mix(in srgb, var(--lv) 35%, #fff); }
  .world-ico svg { width: 18px; height: 18px; }
  .world-num { font-family: var(--rond); font-size: .58rem; font-weight: 800; text-transform: uppercase;
               letter-spacing: .08em; color: var(--gris); padding-right: 2.2rem; }
  .world-lv { font-family: var(--rond); font-size: 1.3rem; font-weight: 800; color: var(--lv); line-height: 1.1; }
  .world-name { font-family: var(--rond); font-size: .78rem; font-weight: 700; line-height: 1.2; }
  .world-bar { display: block; height: 9px; border-radius: 999px; background: #e9eef8; border: 1.5px solid #d2dcf0;
               overflow: hidden; margin: .25rem 0 .15rem; }
  .world-bar i { display: block; height: 100%; background: var(--lv); border-radius: 999px; transition: width .5s ease; }
  .world-meta { font-size: .63rem; font-weight: 700; color: var(--gris); line-height: 1.25; }
  .world.done .world-meta { padding-right: 1.4rem; }

  /* ---- World bosses ---- */
  .g-bosses-card { background: #fff8f5; margin: 0 0 .9rem; }
  .g-bosses-card h3::before { background: #ff8e6e; }
  .g-bosses { display: grid; grid-template-columns: repeat(6, minmax(0, 1fr)); gap: .5rem; }
  .boss { --lv: var(--bleu); position: relative; display: flex; flex-direction: column; align-items: flex-start;
          gap: .12rem; width: 100%; min-width: 0; text-align: left; font: inherit; color: var(--encre);
          background: #fff; border: 2px solid var(--encre); border-top: 5px solid var(--lv); border-radius: 14px;
          padding: .42rem .55rem .5rem; cursor: pointer;
          box-shadow: 0 3px 0 color-mix(in srgb, var(--lv) 30%, #d6dff0);
          transition: transform .1s ease, box-shadow .1s ease; }
  .boss:hover:not(:disabled) { transform: translateY(-2px);
                               box-shadow: 0 5px 0 color-mix(in srgb, var(--lv) 36%, #d6dff0); }
  .boss:disabled { cursor: default; }
  .boss.locked { background: #f7f9fd; opacity: .8; border-top-color: #b9c5d8; box-shadow: 0 3px 0 #dbe3ef; }
  .boss.ready { background: #fffdf5; }
  .boss.done { background: linear-gradient(180deg, #f4fcf7, #fff); }
  .boss-top { display: flex; align-items: center; justify-content: space-between; gap: .3rem; width: 100%; }
  .boss-avatar { width: 34px; height: 34px; border-radius: 12px; display: grid; place-items: center;
                 font-size: 1.4rem; line-height: 1; flex: 0 0 auto;
                 background: color-mix(in srgb, var(--lv) 14%, #fff);
                 border: 1.5px solid color-mix(in srgb, var(--lv) 35%, #fff); }
  .boss.locked .boss-avatar { filter: grayscale(1); opacity: .62; background: #eef2f8; border-color: #d7dfec; }
  .boss-name { font-family: var(--rond); font-size: .8rem; font-weight: 800; line-height: 1.2; color: var(--encre); }
  .boss-desc { font-size: .67rem; font-weight: 700; line-height: 1.3; color: var(--gris); }
  .boss-bar { display: block; width: 100%; height: 6px; border-radius: 999px; background: #edf1f8;
              border: 1.5px solid #d7e1f2; overflow: hidden; margin-top: .16rem; }
  .boss-bar i { display: block; height: 100%; background: var(--lv); border-radius: 999px; transition: width .4s ease; }
  .boss-state { margin-top: .1rem; font-family: var(--rond); font-size: .65rem; font-weight: 800;
                color: var(--gris); line-height: 1.3; }
  .boss.ready .boss-state { align-self: flex-start; color: var(--bleu); background: #eef4ff;
                            border: 1.5px solid #bfd2f5; border-radius: 999px; padding: .06rem .5rem; }
  .boss.done .boss-state { align-self: flex-start; color: #0e5a37; background: #e7f8ee;
                           border: 1.5px solid #9fd7b9; border-radius: 999px; padding: .06rem .5rem; }
  .boss-battle { display: grid; gap: .35rem; padding: .75rem .85rem .8rem; border-radius: 16px;
                 background: linear-gradient(180deg, color-mix(in srgb, var(--lv) 10%, #fff), #fff 52%);
                 border: 2px solid var(--bordure); }
  .boss-battle.hit { animation: boss-hit .32s ease; }
  @keyframes boss-hit { 0%, 100% { transform: translateX(0); } 25% { transform: translateX(-5px); }
                        55% { transform: translateX(4px); } 80% { transform: translateX(-2px); } }
  .boss-topline { display: flex; align-items: center; gap: .55rem; flex-wrap: wrap; }
  .boss-topline .boss-avatar { width: 54px; height: 54px; border-radius: 16px; font-size: 2rem;
                               border: 2px solid var(--encre); box-shadow: 0 3px 0 rgba(28,39,66,.2);
                               animation: boss-bob 2.8s ease-in-out infinite; }
  @keyframes boss-bob { 0%, 100% { transform: translateY(0) rotate(-2deg); } 50% { transform: translateY(-4px) rotate(2deg); } }
  .boss-id { flex: 1 1 140px; min-width: 0; }
  .boss-title { font-family: var(--rond); font-size: .98rem; font-weight: 800; line-height: 1.2; color: var(--encre); }
  .boss-sub { font-size: .72rem; font-weight: 700; color: var(--gris); }
  .boss-hearts { font-size: .95rem; letter-spacing: .05em; white-space: nowrap; }
  .boss-hp { position: relative; height: 17px; border-radius: 999px; background: #f0e3e6;
             border: 2px solid var(--encre); overflow: hidden; }
  .boss-hp i { display: block; height: 100%; background: repeating-linear-gradient(115deg, #ff8e6e 0 10px, #ff6b57 10px 20px);
               background-size: 24px 100%; animation: boss-stripes .9s linear infinite; transition: width .35s ease; }
  @keyframes boss-stripes { from { background-position: 0 0; } to { background-position: 24px 0; } }
  .boss-hp span { position: absolute; inset: 0; display: grid; place-items: center; font-family: var(--rond);
                  font-size: .62rem; font-weight: 800; color: var(--encre); }
  .g-boss-flee { display: inline-block; margin-top: .45rem; justify-self: start; }
  .boss-result { position: relative; overflow: hidden; display: flex; flex-direction: column; align-items: flex-start;
                 gap: .15rem; padding: .85rem .9rem .9rem; border: 2px solid var(--encre); border-radius: 16px;
                 background: linear-gradient(135deg, #fff7dc, #fff); box-shadow: 0 4px 0 rgba(28,39,66,.12); }
  .boss-result.lose { background: linear-gradient(135deg, #f2f6fd, #fff); }
  .boss-result::after { content: ""; position: absolute; right: -26px; top: -26px; width: 104px; height: 104px;
                        border-radius: 50%; background: rgba(255,201,60,.32); pointer-events: none; }
  .boss-result.win::after { background: rgba(30,158,99,.17); }
  .boss-result .boss-avatar { width: 60px; height: 60px; border-radius: 18px; display: grid; place-items: center;
                              font-size: 2rem; background: #fff6d6; border: 2px solid var(--encre);
                              box-shadow: 0 3px 0 rgba(8,24,60,.2); position: relative; z-index: 1; }
  .boss-result.lose .boss-avatar { background: #eef2f8; filter: grayscale(.35); }
  .boss-result-title, .boss-result p, .boss-result .g-actions { position: relative; z-index: 1; }
  .boss-result-title { font-family: var(--rond); font-size: 1.15rem; font-weight: 800; color: var(--encre); }
  .boss-result p { margin: .1rem 0 0; font-size: .86rem; color: #4e5c75; }
  .boss-result .boss-result-sub { font-size: .74rem; font-weight: 700; color: var(--gris); margin-bottom: .5rem; }

  /* ---- Mission + quiz cards ---- */
  .g-mid { display: grid; grid-template-columns: 1.15fr 1fr; gap: .8rem; align-items: stretch; }
  .g-card { position: relative; min-width: 0; background: #fff; border: 2px solid var(--encre);
            border-radius: 16px; padding: .88rem 1rem .95rem; box-shadow: 0 4px 0 rgba(28,39,66,.13); }
  .g-card-head { display: flex; align-items: center; justify-content: space-between; gap: .4rem;
                 flex-wrap: wrap; margin-bottom: .45rem; }
  .g-card h3 { display: inline-flex; align-items: center; gap: .38rem; margin: 0; font-family: var(--rond);
               font-size: .76rem; text-transform: uppercase; letter-spacing: .08em; color: var(--encre); font-weight: 800; }
  .g-card h3::before { content: ""; width: 9px; height: 9px; border-radius: 3px; background: var(--jaune);
                       border: 1.5px solid var(--encre); transform: rotate(45deg); flex: 0 0 auto; }
  .g-quiz h3::before { background: #ff8e6e; }
  .g-badges-card h3::before { background: var(--jaune); }
  .g-muted { color: var(--gris); font-size: .78rem; font-weight: 700; }
  .g-tag { font-family: var(--rond); font-size: .67rem; font-weight: 800; border-radius: 999px;
           padding: .08rem .55rem; background: #e8f0ff; color: var(--bleu); border: 1.5px solid #bfd2f5; }
  .mission-chips { display: flex; align-items: center; gap: .45rem; flex-wrap: wrap; }
  .g-lvchip { display: inline-block; font-family: var(--rond); font-size: .67rem; font-weight: 800; color: #fff;
              background: var(--lv, var(--bleu)); border: 1.5px solid var(--encre); border-radius: 7px;
              padding: .03rem .42rem; letter-spacing: .04em; box-shadow: 0 2px 0 rgba(28,39,66,.2); }
  .g-why { font-size: .72rem; font-weight: 700; color: #58657c; }
  .mission-title { font-family: var(--rond); font-weight: 800; color: var(--encre); font-size: 1.22rem;
                   margin: .35rem 0 .12rem; line-height: 1.25; }
  .mission-desc { margin: 0 0 .65rem; color: var(--gris); font-size: .86rem; }
  .g-actions { display: flex; flex-wrap: wrap; gap: .5rem; align-items: center; }
  .g-btn { display: inline-flex; align-items: center; justify-content: center; gap: .3rem; background: var(--jaune);
           color: var(--encre); border: 2px solid var(--encre); border-radius: 12px; padding: .4rem .85rem;
           font-family: var(--rond); font-size: .83rem; font-weight: 800; text-decoration: none; cursor: pointer;
           line-height: 1.3; box-shadow: 0 4px 0 var(--jaune-fonce);
           transition: transform .08s ease, box-shadow .08s ease, background .12s ease; }
  .g-btn:hover { background: #ffd75e; transform: translateY(-1px); box-shadow: 0 5px 0 var(--jaune-fonce); }
  .g-btn:active { transform: translateY(3px); box-shadow: 0 1px 0 var(--jaune-fonce); }
  .g-btn.ghost { background: #fff; color: var(--bleu); box-shadow: 0 4px 0 #bfd0ea; }
  .g-btn.ghost:hover { background: #f1f6ff; box-shadow: 0 5px 0 #bfd0ea; }
  .g-btn.ghost:active { box-shadow: 0 1px 0 #bfd0ea; }
  .g-btn:focus-visible, .g-quiz-opt:focus-visible, .g-link:focus-visible, .world:focus-visible,
  .boss:focus-visible, .lvnav a:focus-visible, .me-btn:focus-visible, .gp-more summary:focus-visible, .where:focus-visible {
    outline: 3px solid #5b8def; outline-offset: 3px; }
  .g-also { display: flex; flex-wrap: wrap; align-items: center; gap: .35rem; margin: .7rem 0 0; padding-top: .55rem;
            border-top: 1.5px dashed var(--bordure); font-size: .78rem; color: var(--gris); font-weight: 700; }
  .g-link { color: var(--bleu); background: #f1f6ff; border: 1.5px solid #c7d7f3; border-radius: 999px;
            padding: .12rem .55rem; font: inherit; font-size: .74rem; font-weight: 700; cursor: pointer;
            transition: transform .1s ease, background .1s ease; line-height: 1.35; }
  .g-link:hover { background: #e3edff; transform: translateY(-1px); }

  /* ---- Défi éclair ---- */
  .g-quiz { background: #fffdf5; display: flex; flex-direction: column; }
  .g-quiz-intro { margin: .2rem 0 .55rem; font-size: .86rem; color: #4e5c75; }
  .g-quiz-en { margin: .15rem 0 .55rem; padding: .42rem .62rem; font-family: Georgia, "Times New Roman", serif;
               font-size: 1rem; font-style: italic; color: var(--encre); background: #fff4d6;
               border: 1.5px dashed #e5c368; border-radius: 10px; }
  .g-quiz-opts { display: grid; gap: .42rem; }
  .g-quiz-opt { position: relative; display: flex; align-items: center; gap: .55rem; width: 100%; text-align: left;
                font: inherit; font-size: .88rem; font-weight: 700; background: #fff; border: 2px solid var(--encre);
                border-radius: 12px; padding: .4rem .6rem .4rem .5rem; cursor: pointer; color: var(--encre);
                line-height: 1.3; box-shadow: 0 3px 0 #c5d3ea;
                transition: transform .08s ease, box-shadow .08s ease, background .12s ease; }
  .g-quiz-opt::before { content: attr(data-letter); flex: 0 0 auto; width: 22px; height: 22px; border-radius: 50%;
                        display: grid; place-items: center; font-family: var(--rond); font-size: .72rem; font-weight: 800;
                        color: var(--bleu); background: #e8f1ff; border: 1.5px solid var(--encre); }
  .g-quiz-opt:hover:not(:disabled) { background: #eef5ff; transform: translateY(-1px); box-shadow: 0 4px 0 #c5d3ea; }
  .g-quiz-opt:active:not(:disabled) { transform: translateY(2px); box-shadow: 0 1px 0 #c5d3ea; }
  .g-quiz-opt:disabled { cursor: default; }
  .g-quiz-opt.correct { background: #e7f8ee; border-color: #18794e; color: #0e5a37; box-shadow: 0 3px 0 #9fd7b9; }
  .g-quiz-opt.correct::before { background: #18794e; color: #fff; }
  .g-quiz-opt.correct::after { content: "✓"; margin-left: auto; font-weight: 800; color: #18794e; }
  .g-quiz-opt.wrong { background: #fff0f0; border-color: #d64253; color: #8a1c2a; box-shadow: 0 3px 0 #f2b8bf; }
  .g-quiz-opt.wrong::before { background: #d64253; color: #fff; }
  .g-quiz-opt.wrong::after { content: "✕"; margin-left: auto; font-weight: 800; color: #d64253; }
  .g-quiz-opt.dim { opacity: .58; box-shadow: none; }
  .g-quiz-fb { margin: .55rem 0 .45rem; padding: .45rem .6rem; border-radius: 10px; font-size: .83rem; font-weight: 700; }
  .g-quiz-fb.ok { background: #e7f8ee; color: #0e5a37; border: 1.5px solid #9fd7b9; }
  .g-quiz-fb.ko { background: #fff0f0; color: #8a1c2a; border: 1.5px solid #f2b8bf; }
  .g-quiz-topic { display: inline-block; margin: .25rem 0 0 .35rem; font-size: .76rem; font-weight: 700;
                  text-decoration: underline; color: inherit; background: none; border: none; padding: 0;
                  cursor: pointer; text-align: left; }
  .g-quiz-score { font-family: var(--rond); font-size: 2.1rem; font-weight: 800; color: var(--bleu);
                  margin: .15rem 0 .25rem; line-height: 1.1; text-shadow: 0 2px 0 #dfe9ff; }
  .g-steps { display: flex; gap: .32rem; align-items: center; margin-bottom: .35rem; }
  .g-step { width: 11px; height: 11px; border-radius: 50%; background: #fff; border: 1.5px solid var(--encre); }
  .g-step.on { background: var(--jaune); transform: scale(1.12); }
  .g-step.ok { background: var(--vert); }
  .g-step.ko { background: var(--rouge); }

  /* ---- Daily quests ---- */
  .g-quests-card { background: #fff; margin-top: .85rem; }
  .g-quests-card h3::before { background: #7fe0c0; }
  .g-quests { display: grid; grid-template-columns: repeat(auto-fit, minmax(170px, 1fr)); gap: .45rem; margin-top: .45rem; }
  .quest { display: flex; align-items: center; gap: .5rem; padding: .42rem .55rem; border: 2px solid var(--bordure);
           border-radius: 12px; background: #fbfdff; font-size: .78rem; }
  .quest .q-check { width: 24px; height: 24px; border-radius: 50%; border: 2px solid var(--encre); background: #fff;
                    display: grid; place-items: center; font-weight: 800; font-size: .72rem; flex: 0 0 auto; color: var(--gris); }
  .quest.done { background: #e7f8ee; border-color: #1e9e63; }
  .quest.done .q-check { background: #1e9e63; color: #fff; }
  .q-body { min-width: 0; flex: 1; }
  .q-label { font-family: var(--rond); font-weight: 800; color: var(--encre); line-height: 1.25; }
  .q-meta { font-size: .66rem; color: var(--gris); font-weight: 700; margin-top: .12rem; }
  .q-bar { height: 6px; border-radius: 999px; background: #edf1f8; border: 1.5px solid #d7e1f2; overflow: hidden; margin-top: .2rem; }
  .q-bar i { display: block; height: 100%; background: repeating-linear-gradient(115deg, #ffd95a 0 8px, #ffc93c 8px 16px); }
  .g-week { grid-column: 1 / -1; margin: .15rem 0 0; font-size: .74rem; font-weight: 700; color: var(--gris);
            display: flex; align-items: center; gap: .5rem; flex-wrap: wrap; }
  .g-week b { color: var(--encre); }
  .g-week-bar { flex: 1 1 80px; height: 7px; border-radius: 999px; background: #edf1f8; border: 1.5px solid #d7e1f2; overflow: hidden; }
  .g-week-bar i { display: block; height: 100%; background: repeating-linear-gradient(115deg, #ffd95a 0 8px, #ffc93c 8px 16px); }

  /* ---- Badges (trophy shelf) ---- */
  .g-badges-card { background: #fffdf5; margin-top: .85rem; }
  .g-badges { display: grid; grid-template-columns: repeat(auto-fill, minmax(172px, 1fr)); gap: .5rem; margin-top: .5rem; }
  .bdg { position: relative; display: flex; align-items: center; gap: .45rem; background: #f5f8fd;
         border: 2px dashed #cfdaec; border-radius: 14px; padding: .38rem .48rem; min-height: 50px;
         transition: transform .1s ease; }
  .bdg.on { background: #fff8df; border: 2px solid var(--encre);
            box-shadow: 0 3px 0 color-mix(in srgb, var(--bdg, var(--bleu)) 35%, #e3e9f5); }
  .bdg.on:hover { transform: translateY(-2px) rotate(-.5deg); }
  .bdg-seal { width: 34px; height: 34px; flex: 0 0 auto; border-radius: 50%; display: grid; place-items: center;
              background: #e9eef7; color: #93a2bb; border: 2px solid #b8c5db; }
  .bdg.on .bdg-seal { border-color: var(--encre); color: #fff;
                      background: linear-gradient(145deg, color-mix(in srgb, var(--bdg, var(--bleu)) 68%, #fff), var(--bdg, var(--bleu)));
                      box-shadow: inset 0 0 0 2px rgba(255,255,255,.35), 0 2px 0 rgba(28,39,66,.22); }
  .bdg-seal svg { width: 18px; height: 18px; }
  .bdg-info { min-width: 0; line-height: 1.22; }
  .bdg-info b { display: block; font-family: var(--rond); font-size: .77rem; font-weight: 800; color: #4d5a72; }
  .bdg.on .bdg-info b { color: var(--encre); }
  .bdg-info small { display: block; font-size: .65rem; font-weight: 700; color: #95a2b7; }
  .bdg.on .bdg-info small { color: #8a5a00; }

  /* ---- Toast + confetti ---- */
  .g-toast { position: fixed; left: 50%; bottom: 1.2rem; transform: translateX(-50%); z-index: 90;
             background: var(--encre); color: #fff; border: 2px solid #fff; border-radius: 14px;
             padding: .55rem 1rem; font-family: var(--rond); font-size: .85rem; font-weight: 800;
             box-shadow: 0 5px 0 rgba(8,20,46,.3), 0 10px 26px rgba(20,40,90,.25);
             max-width: calc(100vw - 2rem); text-align: center; animation: g-toast-in .25s cubic-bezier(.2,.9,.3,1.3); }
  .g-confetti { position: fixed; inset: 0; pointer-events: none; overflow: hidden; z-index: 80; }
  .g-confetti i { position: absolute; top: -12px; width: 8px; height: 12px; border-radius: 2px;
                  animation: g-fall 1.5s ease-in forwards; }
  @keyframes g-toast-in { from { opacity: 0; transform: translate(-50%, 10px) scale(.96); }
                          to { opacity: 1; transform: translate(-50%, 0) scale(1); } }
  @keyframes g-fall { to { transform: translateY(105vh) rotate(540deg); opacity: .2; } }
  .gp.gp-pulse { animation: gp-pulse 1.2s ease; }
  @keyframes gp-pulse { 0%, 100% { box-shadow: 0 3px 0 #e3eaf7; }
                        25% { box-shadow: 0 0 0 4px rgba(255,201,60,.65), 0 5px 0 #e3eaf7; } }

  /* ---- Ma progression panel ---- */
  .me { background: #fff; border: 2px solid var(--encre); border-radius: 18px; padding: .95rem 1.15rem 1rem;
        margin-bottom: 1.1rem; box-shadow: 0 4px 0 rgba(28,39,66,.12); }
  .me.quiet { background: #eef5ff; border: 2px dashed #a9c3ef; box-shadow: none; color: var(--encre);
              font-size: .92rem; padding: .8rem 1.05rem; }
  .me h2 { font-family: var(--rond); font-weight: 800; color: var(--encre); margin: 0; font-size: 1.2rem; }
  .me-top { display: flex; justify-content: space-between; align-items: center; gap: .8rem; flex-wrap: wrap; }
  .me-btn { background: var(--jaune); border: 2px solid var(--encre); color: var(--encre); border-radius: 10px;
            padding: .22rem .72rem; font-family: var(--rond); font-size: .77rem; font-weight: 800; cursor: pointer;
            box-shadow: 0 3px 0 var(--jaune-fonce); transition: transform .08s ease, box-shadow .08s ease; }
  .me-btn:hover { background: #ffd75e; transform: translateY(-1px); }
  .me-btn:active { transform: translateY(2px); box-shadow: 0 1px 0 var(--jaune-fonce); }
  .me-legend { display: flex; flex-wrap: wrap; gap: .4rem .5rem; margin: .7rem 0 .2rem; font-size: .82rem; color: #4d5b73; }
  .me-legend > span { display: inline-flex; align-items: center; background: #f6f9fe; border: 1.5px solid var(--bordure);
                      border-radius: 999px; padding: .08rem .55rem; font-weight: 700; }
  .me-legend b { color: var(--encre); }
  .dot { display: inline-block; width: .7rem; height: .7rem; border-radius: 50%; margin-right: .3rem; vertical-align: -.05rem; }
  .me-next { margin: .65rem 0 0; padding: 0; list-style: none; display: grid; gap: .35rem; }
  .me-next li { display: flex; flex-wrap: wrap; align-items: baseline; gap: .15rem .3rem; font-size: .86rem;
                background: #f8fbff; border: 1.5px solid #dbe5f5; border-radius: 10px; padding: .32rem .55rem; }
  .me-next li b { font-family: var(--rond); font-size: .68rem; font-weight: 800; color: var(--bleu);
                  background: #e8f0ff; border: 1.5px solid #bfd2f5; border-radius: 999px; padding: .02rem .42rem; }
  .me-next a { font-weight: 700; color: var(--encre); }
  .me-next .why { color: var(--gris); font-size: .78rem; }
  .me-sub { margin: .7rem 0 0; font-size: .8rem; color: var(--gris); }

  /* ---- Info line ---- */
  .intro { background: #fff6da; border: 2px dashed #e3bf57; border-radius: 14px; padding: .72rem 1rem;
           color: #4a3a12; margin-bottom: 1.5rem; font-size: .88rem; }

  /* ---- Worlds (level sections) ---- */
  .level { margin-bottom: 2.6rem; scroll-margin-top: 82px; }
  .level-head { position: relative; display: grid; grid-template-columns: auto 1fr auto; gap: .7rem 1rem;
                align-items: center; background: linear-gradient(135deg, color-mix(in srgb, var(--lv) 10%, #fff), #fff 62%);
                border: 2px solid var(--encre); border-left: 8px solid var(--lv); border-radius: 18px;
                padding: .85rem 1.05rem; box-shadow: 0 5px 0 color-mix(in srgb, var(--lv) 30%, #dbe3f3);
                margin-bottom: 1rem; }
  .level-head .badge { width: 58px; height: 58px; border-radius: 16px; background: var(--lv); color: #fff;
                       border: 2px solid var(--encre); display: grid; place-items: center; font-weight: 800;
                       font-family: var(--rond); font-size: 1.3rem; transform: rotate(-2deg);
                       box-shadow: inset 0 3px 0 rgba(255,255,255,.25), 0 3px 0 rgba(28,39,66,.22); }
  .world-lbl { display: inline-block; font-family: var(--rond); font-size: .62rem; font-weight: 800;
               text-transform: uppercase; letter-spacing: .1em; color: var(--lv);
               background: color-mix(in srgb, var(--lv) 12%, #fff); border: 1.5px solid color-mix(in srgb, var(--lv) 35%, #fff);
               border-radius: 999px; padding: .05rem .5rem; margin-bottom: .15rem; }
  .level-head h2 { font-family: var(--rond); font-weight: 800; color: var(--encre); margin: 0; font-size: 1.35rem; line-height: 1.15; }
  .level-head p { margin: .12rem 0 0; color: var(--gris); font-size: .9rem; }
  .level-head .count { text-align: center; background: #fff; border: 2px solid var(--bordure); border-radius: 14px;
                       padding: .35rem .68rem; font-size: .72rem; font-weight: 700; color: var(--gris);
                       line-height: 1.3; white-space: nowrap; box-shadow: 0 2px 0 #e2e9f5; }
  .level-head .count b { display: block; font-family: var(--rond); font-size: 1.45rem; color: var(--lv); line-height: 1.05; }
  .level-head .count span { display: block; }
  .lv-medal { display: inline-flex; align-items: center; gap: .25rem; background: var(--jaune); color: var(--encre);
              border: 1.5px solid var(--encre); border-radius: 999px; padding: .06rem .5rem;
              font-family: var(--rond); font-size: .64rem; font-weight: 800; margin-top: .3rem;
              box-shadow: 0 2px 0 var(--jaune-fonce); white-space: normal; }
  .level.world-done .level-head::after { content: "MONDE TERMINÉ"; position: absolute; top: -11px; right: 14px;
              background: var(--jaune); color: var(--encre); border: 1.5px solid var(--encre); border-radius: 8px;
              padding: .06rem .48rem; font-family: var(--rond); font-size: .58rem; font-weight: 800;
              letter-spacing: .06em; transform: rotate(2deg); box-shadow: 0 2px 0 var(--jaune-fonce); }
  .cat h3 { display: flex; align-items: center; gap: .45rem; font-family: var(--rond); font-size: .7rem;
            text-transform: uppercase; letter-spacing: .1em; color: #52607a; margin: 1.25rem 0 .55rem; font-weight: 800; }
  .cat h3::before { content: ""; width: 10px; height: 10px; border-radius: 3px; background: var(--lv);
                    border: 1.5px solid var(--encre); transform: rotate(45deg); flex: 0 0 auto; }

  /* ---- Skill cards ---- */
  .pts { display: grid; grid-template-columns: repeat(auto-fill, minmax(300px, 1fr)); gap: .8rem; }
  .gp { position: relative; display: flex; flex-direction: column; gap: .28rem; background: #fff;
        border: 2px solid #d7e1f2; border-radius: 15px; padding: .8rem .9rem .7rem;
        box-shadow: 0 3px 0 #e3eaf7; transition: transform .12s ease, box-shadow .12s ease, border-color .12s ease; }
  .gp:hover { transform: translateY(-2px); border-color: #b9cdf0; box-shadow: 0 5px 0 #dfe7f5; }
  .gp:target { outline: 3px solid var(--lv); outline-offset: 3px;
               animation: gp-target-pulse 1.25s ease-out 1; }
  @keyframes gp-target-pulse { 0% { box-shadow: 0 0 0 0 rgba(255,201,60,.85), 0 3px 0 #e3eaf7; }
                               100% { box-shadow: 0 0 0 14px rgba(255,201,60,0), 0 3px 0 #e3eaf7; } }
  .gp.uncovered { background: #f9fbff; border-style: dashed; box-shadow: none; opacity: .94; }
  .gp.uncovered:hover { transform: none; box-shadow: none; border-color: #d7e1f2; }
  .gp.uncovered h4 { color: #3d4452; }
  .gp-head { display: flex; justify-content: space-between; gap: .5rem; align-items: flex-start; }
  .gp h4 { margin: 0; font-family: Georgia, "Times New Roman", serif; font-size: 1rem; font-weight: 700;
           color: var(--encre); line-height: 1.3; }
  .gp .sum { margin: 0; color: var(--gris); font-size: .86rem; }
  .gp .pre { margin: 0; font-size: .75rem; color: var(--gris); }
  .gp .pre a { color: var(--bleu); font-weight: 700; text-decoration: none; background: #eef4ff;
               border: 1px solid #d2e0f8; border-radius: 6px; padding: .01rem .3rem; }
  .gp .pre a:hover { text-decoration: underline; }
  .study { display: flex; flex-wrap: wrap; gap: .35rem; align-items: center; margin-top: auto; padding-top: .25rem; }
  .study .lbl { font-family: var(--rond); font-size: .62rem; font-weight: 800; text-transform: uppercase;
                letter-spacing: .06em; color: var(--lv); margin-right: .1rem;
                background: color-mix(in srgb, var(--lv) 10%, #fff); border-radius: 6px; padding: .08rem .38rem; }
  .where { font-family: var(--rond); font-size: .75rem; font-weight: 700; text-decoration: none;
           background: #eef4ff; color: var(--bleu); border: 1.5px solid #c7d8f5; border-radius: 999px;
           padding: .1rem .6rem; transition: transform .1s ease, background .1s ease; }
  .where:hover { background: #dde9ff; transform: translateY(-1px); }
  .where span { opacity: .72; font-weight: 600; }
  .soon { font-size: .75rem; color: #8d98ab; font-style: italic; background: #f1f4f9;
          border: 1.5px dashed #cfd8e7; border-radius: 999px; padding: .1rem .6rem; }
  .gp-more { border-top: 1.5px dashed var(--bordure); padding-top: .35rem; margin-top: .1rem; }
  .gp-more summary { display: inline-flex; align-items: center; gap: .35rem; cursor: pointer; list-style: none;
                     font-family: var(--rond); font-size: .75rem; font-weight: 800; color: var(--lv);
                     background: color-mix(in srgb, var(--lv) 9%, #fff);
                     border: 1.5px solid color-mix(in srgb, var(--lv) 30%, #fff); border-radius: 999px;
                     padding: .08rem .55rem; }
  .gp-more summary::-webkit-details-marker { display: none; }
  .gp-more summary::before { content: "+"; display: grid; place-items: center; width: 16px; height: 16px;
                             border-radius: 50%; background: var(--lv); color: #fff; font-size: .78rem; line-height: 1; }
  .gp-more[open] summary::before { content: "−"; }
  .gp-more summary:hover { background: color-mix(in srgb, var(--lv) 16%, #fff); }
  .gp:has(> .gp-more[open]) { grid-column: 1 / -1; }
  .ex { max-width: 78ch; font-size: .91rem; padding: .55rem .75rem; margin-top: .45rem;
        background: #fffdf7; border: 1.5px dashed #e5dcc3; border-radius: 10px; }
  .ex h5 { display: inline-block; margin: .7rem 0 .25rem; font-family: var(--rond); font-size: .68rem;
           text-transform: uppercase; letter-spacing: .08em; color: var(--lv); font-weight: 800; }
  .ex p { margin: .3rem 0; }
  .ex ul { margin: .2rem 0; padding-left: 1.2rem; }
  .ex li { margin: .15rem 0; }
  .ex-intro { font-size: .96rem; }
  .ex-forme { background: #f3f6fc; border: 1.5px solid var(--bordure); border-radius: 8px; padding: .45rem .7rem;
              font-family: ui-monospace, SFMono-Regular, Menlo, monospace; font-size: .83rem; overflow-x: auto; }
  .ex-forme div { margin: .1rem 0; }
  .ex-ex { list-style: none; padding-left: 0 !important; }
  .ex-ex li { border-left: 3px solid color-mix(in srgb, var(--lv) 40%, #fff); padding: .1rem 0 .1rem .6rem; margin: .35rem 0; }
  .ex-ex .fr { display: block; }
  .ex-ex .en { display: block; color: var(--gris); font-size: .84rem; font-style: italic; }
  .ex-pieges s { color: #b4372f; }
  .ex-astuce { background: #fff6da; border-radius: 8px; padding: .4rem .7rem; }
  body.only-covered .gp.uncovered { display: none; }
  body.only-covered .cat:not(:has(.gp:not(.uncovered))) { display: none; }

  /* ---- Personal mastery overlay ---- */
  :root { --m0: #c3cad6; --m1: #8792a6; --m2: #2b6cb0; --m3: #2f9461; --m4: #1b5e3b; --mr: #b45309; }
  .gp-state { font-family: var(--rond); font-size: .64rem; font-weight: 800; text-transform: uppercase;
              letter-spacing: .04em; border-radius: 999px; padding: .1rem .5rem; white-space: nowrap;
              color: #fff; background: var(--m0); border: 1.5px solid rgba(28,39,66,.15); }
  .gp.m-1 { border-left: 5px solid var(--m1); }
  .gp.m-1 .gp-state { background: var(--m1); }
  .gp.m-2 { border-left: 5px solid var(--m2); }
  .gp.m-2 .gp-state { background: var(--m2); }
  .gp.m-3 { border-left: 5px solid var(--m3); border-color: #b9dfca; box-shadow: 0 3px 0 #d4ecde; }
  .gp.m-3 .gp-state { background: var(--m3); }
  .gp.m-4 { border-left: 5px solid var(--m4); border-color: #9fd7b9; background: linear-gradient(180deg, #f5fdf9, #fff);
            box-shadow: 0 3px 0 #c7e8d6; }
  .gp.m-4 .gp-state { background: var(--m4); }
  .gp.m-4 .gp-state::before { content: "★ "; }
  .gp.m-stale { border-left-color: var(--mr); }
  .gp.m-stale .gp-state { background: var(--mr); }
  .gp.m-0 .gp-state { background: #fff; color: #8a95a8; border: 1.5px dashed #c8d2e3; }
  .gp .gp-evid { margin: 0; padding: .25rem .5rem; background: #f5f8fd; border: 1.5px dashed #d6e0f0;
                 border-radius: 8px; font-size: .74rem; color: #4d5b73; }
  .lv-prog { grid-column: 1 / -1; display: flex; align-items: center; gap: .7rem; font-size: .8rem;
             color: var(--gris); font-weight: 700; }
  .lv-bar { flex: 1; display: flex; height: 12px; border-radius: 999px; overflow: hidden;
            background: #edf1f8; border: 1.5px solid #d7e1f2; }
  .lv-bar span { display: block; height: 100%; }

  footer { max-width: 1040px; margin: 0 auto; padding: 0 1rem 3rem; color: var(--gris); font-size: .82rem; }

  @media (max-width: 900px) {
    .head-bird { width: 126px; }
    .piaf { width: 96px; height: 96px; }
    .g-worlds { grid-template-columns: repeat(3, minmax(0, 1fr)); }
    .g-worlds::before { display: none; }
    .g-bosses { grid-template-columns: repeat(3, minmax(0, 1fr)); }
    .g-mid { grid-template-columns: 1fr; }
  }
  @media (max-width: 760px) {
    .head-bird { display: none; }
  }
  @media (max-width: 560px) {
    header { padding: 1.8rem 1rem 1.7rem; }
    .g-worlds { grid-template-columns: repeat(2, minmax(0, 1fr)); }
    .g-bosses { grid-template-columns: repeat(2, minmax(0, 1fr)); }
    .boss { padding: .4rem .45rem .45rem; }
    .boss-desc { display: none; }
    .boss-name { font-size: .75rem; }
    .boss-state { font-size: .62rem; }
    .g-pills { grid-template-columns: repeat(2, 1fr); max-width: none; }
    .g-btn, .g-link, .me-btn, .where, .g-quiz-opt { min-height: 40px; }
    .g-link, .me-btn { display: inline-flex; align-items: center; justify-content: center; padding-left: .7rem; padding-right: .7rem; }
    .g-quiz-opt { padding-top: .55rem; padding-bottom: .55rem; }
    .g-badges { grid-template-columns: repeat(2, minmax(0, 1fr)); }
    .bdg { padding: .3rem .35rem; gap: .32rem; }
    .bdg-seal { width: 27px; height: 27px; }
    .bdg-info b { font-size: .71rem; }
    .g-seal { width: 58px; height: 58px; }
    .g-seal b { font-size: 1.4rem; }
    .game { padding: .85rem .82rem .9rem; border-radius: 18px; }
    .level-head { grid-template-columns: auto 1fr; padding: .75rem .8rem; }
    .level-head .badge { width: 48px; height: 48px; font-size: 1.1rem; }
    .level-head .count { grid-column: 1 / -1; display: flex; flex-wrap: wrap; align-items: center;
                         justify-content: flex-start; gap: .35rem .6rem; text-align: left; white-space: normal; }
    .level-head .count b { display: inline; font-size: 1.15rem; }
    .level-head .count span { display: inline; }
    .lv-medal { margin-top: 0; }
    .pts { grid-template-columns: 1fr; }
    .lvnav .filter .long { display: none; }
    .lvnav .filter .short { display: inline; }
  }
  @media (prefers-reduced-motion: reduce) {
    html { scroll-behavior: auto; }
    *, *::before, *::after { transition-duration: .01ms !important; animation-duration: .01ms !important; }
  }
  @media print {
    .lvnav { position: static; }
    .game, .g-toast, .g-confetti { display: none !important; }
    .gp { break-inside: avoid; }
    .gp-more:not([open]) { display: none; }
  }
</style>
</head>
<body>
<header>
  <div class="head-inner">
    <div class="head-copy">
      <p class="kicker" data-i18n="header.kicker">Parcours Aventure · Français avec un tuteur</p>
      <h1 data-i18n="header.h1">La grammaire à maîtriser, du A1 au C2</h1>
      <p data-i18n-html="header.intro">{N} points de grammaire et de discours, niveau par niveau, selon le Cadre européen (CECRL).
      Pour chacun : ce qu'il faut savoir, ce qu'il faut voir avant, et la leçon où l'étudier.
      Gagnez de l’XP, débloquez des badges, affrontez les boss des mondes et suivez votre mission suivante.</p>
    </div>
    <div class="head-bird" aria-hidden="true">
      <span class="bird-bubble" data-i18n="header.bubble">Prêt pour l’aventure ?</span>
      <svg class="piaf" viewBox="0 0 140 140" aria-hidden="true" focusable="false">
        <ellipse cx="70" cy="126" rx="34" ry="7" fill="#0e2250" opacity=".28"/>
        <path d="M96 94c14 3 24 11 28 24-14 3-28-2-35-12" fill="#2f6fc4" stroke="#0e2250" stroke-width="3.5" stroke-linejoin="round"/>
        <path d="M22 62c0-24 18-44 44-44 26 0 46 18 46 44 0 6-1 12-3 17-8 18-27 28-47 28-24 0-40-18-40-45z" fill="#6cc0ff" stroke="#0e2250" stroke-width="3.5"/>
        <path d="M34 44c7-12 19-19 33-20" fill="none" stroke="#d9f0ff" stroke-width="6" stroke-linecap="round" opacity=".85"/>
        <circle cx="85" cy="64" r="5.5" fill="#0e2250"/><circle cx="87" cy="62" r="2" fill="#fff"/>
        <path d="M100 72l20 7-20 8z" fill="#ffc93c" stroke="#0e2250" stroke-width="3.5" stroke-linejoin="round"/>
        <path d="M48 82c10 7 21 9 31 5" fill="none" stroke="#2f6fc4" stroke-width="3.5" stroke-linecap="round" opacity=".55"/>
        <path d="M58 112v9M80 112v9" stroke="#ffb020" stroke-width="4.5" stroke-linecap="round"/>
        <path d="M52 121h12M74 121h12" stroke="#ffb020" stroke-width="4.5" stroke-linecap="round"/>
      </svg>
    </div>
  </div>
</header>
<nav class="lvnav" aria-label="Niveaux" data-i18n-attr="aria-label:lvnav.aria">
  <div class="lvnav-inner">
    <div class="lang-switch" role="group" aria-label="Langue / Language / 语言">
      <button type="button" data-lang-btn="fr" aria-pressed="true">FR</button>
      <button type="button" data-lang-btn="en" aria-pressed="false">EN</button>
      <button type="button" data-lang-btn="zh" aria-pressed="false">中文</button>
    </div>
    {NAV}
    <label class="filter"><input type="checkbox" id="onlyCovered"> <span class="long" data-i18n="nav.onlyCoveredLong">Seulement les points étudiés dans une leçon</span><span class="short" data-i18n="nav.onlyCoveredShort">Avec leçon</span></label>
  </div>
</nav>
<main>
  <div class="quests">
    <a class="review-banner" href="progres.html">
      <span class="b-ico" aria-hidden="true"><svg viewBox="0 0 24 24" focusable="false"><path d="M12 2.6l2.8 5.9 6.4.8-4.7 4.4 1.2 6.4L12 17l-5.7 3.1 1.2-6.4L2.8 9.3l6.4-.8z" fill="currentColor"/></svg></span>
      <span class="b-txt"><span data-i18n="banner.review">Révisions espacées : vos mots et expressions reviennent au bon moment.</span><strong data-i18n="banner.reviewCta">Mes progrès →</strong></span>
    </a>
    <a class="review-banner parcours" href="index.html">
      <span class="b-ico" aria-hidden="true"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" focusable="false"><path d="M9 4L3 6v14l6-2 6 2 6-2V4l-6 2-6-2zM9 4v14M15 6v14"/></svg></span>
      <span class="b-txt"><span data-i18n="banner.lessons">Leçons de français à partir de vraies vidéos et de vrais dialogues</span><strong data-i18n="banner.lessonsCta">← Toutes les leçons</strong></span>
    </a>
  </div>
  <section class="game" id="game" hidden aria-label="Votre aventure" data-i18n-attr="aria-label:game.aria">
    <div class="g-top">
      <div class="g-rank">
        <div class="g-seal" id="gSeal" aria-hidden="true"><b id="gSealLv">1</b><small data-i18n="hud.levelShort">niv.</small></div>
        <div class="g-rank-txt">
          <p class="g-kicker" data-i18n="hud.kicker">Votre aventure</p>
          <h2 id="gRank">Niveau 1 · Curieux</h2>
          <div class="g-xp-row"><b id="gXp">0 XP</b><span id="gNextRank"></span></div>
          <div class="g-xp-bar" id="gXpWrap" role="progressbar" aria-labelledby="gRank" aria-valuemin="0" aria-valuemax="100" aria-valuenow="0"><i id="gXpBar"></i></div>
        </div>
      </div>
      <div class="g-pills" aria-label="Votre progression en bref" data-i18n-attr="aria-label:pills.aria">
        <div class="g-pill"><b id="gPoints">0/0</b><span data-i18n="hud.points">points acquis</span></div>
        <div class="g-pill"><b id="gMastered">0</b><span data-i18n="hud.mastered">maîtrisés</span></div>
        <div class="g-pill"><b id="gStreak">0 j</b><span data-i18n="hud.streak">série</span></div>
        <div class="g-pill"><b id="gBadges">0/0</b><span data-i18n="hud.badges">badges</span></div>
      </div>
    </div>
    <div class="g-worlds" id="gWorlds" aria-label="Carte des mondes" data-i18n-attr="aria-label:worlds.aria"></div>
    <div class="g-card g-bosses-card" id="gBosses" aria-label="Boss des mondes" data-i18n-attr="aria-label:boss.aria"></div>
    <div class="g-mid">
      <div class="g-card g-mission" id="gMission"></div>
      <div class="g-card g-quiz" id="gQuiz"></div>
    </div>
    <div class="g-card g-quests-card">
      <div class="g-card-head"><h3 data-i18n="quest.title">Quêtes du jour</h3><span class="g-muted" id="gQuestStreak"></span></div>
      <div class="g-quests" id="gQuests"></div>
    </div>
    <div class="g-card g-badges-card">
      <div class="g-card-head"><h3 data-i18n="badge.title">Badges</h3><span class="g-muted" id="gBadgeCount"></span></div>
      <div class="g-badges" id="gBadgesList"></div>
    </div>
  </section>
  <div class="g-toast" id="gToast" role="status" aria-live="polite" hidden></div>
  <div class="g-confetti" id="gConfetti" aria-hidden="true"></div>
  <div id="me" class="me quiet" hidden aria-live="polite"></div>
  <p class="intro" data-i18n-html="intro.summary">{NCOV} points sur {N} sont déjà travaillés dans les {NLESSONS} leçons.
  « Étudier dans » ouvre la leçon au bon parcours et au bon point de grammaire.
  Le niveau indiqué est celui du CECRL : une leçon peut aborder un point plus tôt.</p>
{SECTIONS}
</main>
<footer data-i18n-html="footer.text">
  Inventaire inspiré des référentiels du CECRL pour le français. Ce fichier est généré
  (<code>content/curriculum.json</code> + <code>tools/build_roadmap.py</code>).
</footer>
<script type="application/json" id="gp-data">{DATA}</script>
<script type="application/json" id="gp-i18n">{GP_I18N}</script>
<script src="config.js"></script>
<script src="srs.js"></script>
<script src="i18n.js"></script>
<script src="parcours.js"></script>
<script>
(function () {
  var KEY = 'fr-parcours-only-covered';
  var cb = document.getElementById('onlyCovered');
  function apply() { document.body.classList.toggle('only-covered', cb.checked); }
  try { cb.checked = localStorage.getItem(KEY) === '1'; } catch (e) {}
  apply();
  cb.addEventListener('change', function () {
    apply();
    try { localStorage.setItem(KEY, cb.checked ? '1' : '0'); } catch (e) {}
  });

  var links = {};
  Array.prototype.forEach.call(document.querySelectorAll('.lvnav a'), function (a) {
    links[a.getAttribute('href').slice(1)] = a;
  });
  if (!('IntersectionObserver' in window)) return;
  var visible = {};
  var io = new IntersectionObserver(function (entries) {
    entries.forEach(function (e) { visible[e.target.id] = e.isIntersecting; });
    var first = null;
    Array.prototype.some.call(document.querySelectorAll('section.level'), function (s) {
      if (visible[s.id]) { first = s.id; return true; }
      return false;
    });
    Object.keys(links).forEach(function (id) { links[id].classList.toggle('on', id === first); });
  }, { rootMargin: '-80px 0px -55% 0px' });
  Array.prototype.forEach.call(document.querySelectorAll('section.level'), function (s) { io.observe(s); });
})();
</script>
</body>
</html>
'''


def main():
    cur = json.load(open(os.path.join(ROOT, 'content', 'curriculum.json'), encoding='utf-8'))
    lessons = json.load(open(os.path.join(ROOT, 'lessons.json'), encoding='utf-8'))
    page = build(cur, lessons)
    with open(os.path.join(ROOT, OUT), 'w', encoding='utf-8') as f:
        f.write(page)
    print('wrote %s: %d points, %d linked to a lesson' % (OUT, len(cur['points']), page.count('class="gp"')))


if __name__ == '__main__':
    main()
