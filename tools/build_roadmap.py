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


def load_explanations():
    """content/explications/<LEVEL>.json → {point id: {intro, regles, forme?, exemples, pieges, astuce?}}"""
    out = {}
    d = os.path.join(ROOT, 'content', 'explications')
    if not os.path.isdir(d):
        return out
    for name in sorted(os.listdir(d)):
        if name.endswith('.json'):
            with open(os.path.join(d, name), encoding='utf-8') as f:
                out.update(json.load(f))
    return out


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
            links.append('<a class="where" href="%s?niveau=%s#%s" title="%s">%s <span>parcours %s</span></a>'
                         % (esc(entry['file']), lv, anchor, esc(title), esc(entry['nav']), lv.upper()))
        where = '<div class="study"><span class="lbl">Étudier dans</span>' + ''.join(links) + '</div>'
    else:
        where = '<div class="study"><span class="soon">Bientôt — pas encore de leçon</span></div>'
    pre = ''
    if p.get('prereq'):
        pre = '<p class="pre">Avant : ' + ', '.join(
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

    nav, sections, levels_meta = [], [], []
    total_cov = 0
    for wi, lv in enumerate(cur['levels']):
        name, color, can = LEVEL_INFO[lv]
        pts = [p for p in cur['points'] if p['level'] == lv]
        n_cov = sum(1 for p in pts if p['id'] in cov)
        total_cov += n_cov
        levels_meta.append({'id': lv, 'num': wi + 1, 'name': name, 'color': color,
                            'can': can, 'taught': n_cov, 'total': len(pts)})
        nav.append('<a href="#niveau-%s" style="--lv:%s"><b>%s</b><small>%s</small></a>'
                   % (lv.lower(), color, lv, name))
        groups = []
        for c in cats:
            cp = [p for p in pts if p['cat'] == c]
            if not cp:
                continue
            groups.append('<div class="cat"><h3>%s</h3><div class="pts">%s</div></div>'
                          % (esc(cur['categories'][c]), ''.join(point_html(p, by_id, cov, expl) for p in cp)))
        sections.append('''<section class="level" id="niveau-%s" style="--lv:%s">
  <div class="level-head">
    <div class="badge">%s</div>
    <div><span class="world-lbl">Monde %d</span><h2>%s · %s</h2><p>%s</p></div>
    <div class="count"><b>%d</b> points<br><span>%d étudiés dans une leçon</span><br><span class="lv-medal" hidden>Monde terminé</span></div>
    <div class="lv-prog" hidden></div>
  </div>
  %s
</section>''' % (lv.lower(), color, lv, wi + 1, lv, name, esc(can), len(pts), n_cov, '\n  '.join(groups)))

    data = {
        'map': mastery_map(lessons),
        'levels': levels_meta,
        'quiz': quiz_bank(cur, cov, expl),
        'points': [{'id': p['id'], 'lv': p['level'], 'title': p['title'], 'pre': p.get('prereq', []),
                    'href': ('%s?niveau=%s#%s' % (cov[p['id']][0][0]['file'], cov[p['id']][0][1], cov[p['id']][0][3])
                             if p['id'] in cov else None)}
                   for p in cur['points']],
    }
    page = TEMPLATE
    for k, v in {
        '{DATA}': json.dumps(data, ensure_ascii=False, separators=(',', ':')).replace('</', '<\\/'),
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
<title>Parcours de grammaire A1 → C2</title>
<!-- Generated by tools/build_roadmap.py from content/curriculum.json — do not edit by hand. -->
<style>
  :root { --bleu: #16357a; --bleu-clair: #e8eefb; --rouge: #c8102e; --texte: #22262e;
          --gris: #5c6470; --fond: #f6f7fb; --carte: #ffffff; --bordure: #dde3ee; }
  * { box-sizing: border-box; }
  html { scroll-behavior: smooth; scroll-padding-top: 76px; }
  body { margin: 0; font-family: system-ui, -apple-system, "Segoe UI", Roboto, sans-serif;
         background: var(--fond); color: var(--texte); line-height: 1.55; font-size: 16px; }
  a { color: var(--bleu); }
  header { background: linear-gradient(135deg, #16357a 0%, #1d4aa3 60%, #2a5cc4 100%);
           color: #fff; padding: 2.4rem 1rem 2rem; position: relative; overflow: hidden; }
  header::after { content: ""; position: absolute; inset: auto 0 0 0; height: 6px;
           background: linear-gradient(90deg, var(--bleu) 0 33%, #fff 33% 66%, var(--rouge) 66% 100%); opacity: .9; }
  .head-inner, main, footer, .lvnav-inner { max-width: 1040px; margin: 0 auto; }
  .kicker { text-transform: uppercase; letter-spacing: .14em; font-size: .78rem; font-weight: 700;
            color: #bcd0f7; margin: 0 0 .6rem; }
  header h1 { font-family: Georgia, "Times New Roman", serif; font-size: clamp(1.7rem, 4vw, 2.5rem);
              margin: 0 0 .6rem; line-height: 1.15; }
  header p { margin: 0; color: #dbe5fa; max-width: 68ch; }
  header p a { color: #fff; }

  .lvnav { position: sticky; top: 0; z-index: 20; background: rgba(246,247,251,.94);
           backdrop-filter: blur(6px); border-bottom: 1px solid var(--bordure); }
  .lvnav-inner { display: flex; gap: .4rem; padding: .55rem 1rem; overflow-x: auto; align-items: center; }
  .lvnav a { flex: 0 0 auto; display: flex; align-items: baseline; gap: .35rem; text-decoration: none;
             color: var(--lv); border: 1.5px solid color-mix(in srgb, var(--lv) 35%, #fff);
             background: #fff; border-radius: 999px; padding: .2rem .75rem; }
  .lvnav a b { font-weight: 800; }
  .lvnav a small { color: var(--gris); font-size: .74rem; }
  .lvnav a.on { background: var(--lv); border-color: var(--lv); color: #fff; }
  .lvnav a.on small { color: rgba(255,255,255,.85); }
  .lvnav .filter { margin-left: auto; flex: 0 0 auto; font-size: .82rem; color: var(--gris);
                   display: flex; align-items: center; gap: .35rem; white-space: nowrap; cursor: pointer; }
  .lvnav .filter .short { display: none; }

  main { padding: 1.6rem 1rem 3rem; }
  .intro { background: #eef3ff; border: 1px solid #c9d6f2; border-radius: 14px; padding: .9rem 1.1rem;
           color: var(--bleu); margin-bottom: 1.6rem; font-size: .95rem; }
  .level { margin-bottom: 2.4rem; }
  .level-head { display: grid; grid-template-columns: auto 1fr auto; gap: 1rem; align-items: center;
                border-left: 6px solid var(--lv); background: var(--carte); border-radius: 12px;
                padding: .9rem 1.1rem; box-shadow: 0 1px 3px rgba(20,40,90,.06); margin-bottom: 1rem; }
  .level-head .badge { width: 54px; height: 54px; border-radius: 12px; background: var(--lv); color: #fff;
                       display: grid; place-items: center; font-weight: 800; font-size: 1.25rem; }
  .level-head h2 { font-family: Georgia, "Times New Roman", serif; color: var(--lv); margin: 0; font-size: 1.35rem; }
  .level-head p { margin: .1rem 0 0; color: var(--gris); font-size: .92rem; }
  .level-head .count { text-align: right; font-size: .85rem; color: var(--gris); line-height: 1.3; }
  .level-head .count b { font-size: 1.5rem; color: var(--lv); }
  .cat h3 { font-size: .76rem; text-transform: uppercase; letter-spacing: .1em; color: var(--gris);
            margin: 1.1rem 0 .5rem; font-weight: 800; }
  .pts { display: grid; grid-template-columns: repeat(auto-fill, minmax(300px, 1fr)); gap: .7rem; }
  .gp { background: var(--carte); border: 1px solid var(--bordure); border-radius: 12px;
        padding: .8rem .95rem .75rem; display: flex; flex-direction: column; gap: .35rem; }
  .gp:target { outline: 3px solid var(--lv); outline-offset: 2px; }
  .gp.uncovered { background: #fbfcfe; }
  .gp.uncovered h4 { color: #3d4452; }
  .gp-head { display: flex; justify-content: space-between; gap: .5rem; align-items: flex-start; }
  .gp h4 { margin: 0; font-size: 1rem; color: var(--texte); line-height: 1.3; }
  .gp .sum { margin: 0; color: var(--gris); font-size: .88rem; }
  .gp .pre { margin: 0; font-size: .78rem; color: var(--gris); }
  .gp .pre a { color: var(--gris); }
  .study { display: flex; flex-wrap: wrap; gap: .35rem; align-items: center; margin-top: auto; padding-top: .25rem; }
  .study .lbl { font-size: .72rem; font-weight: 800; text-transform: uppercase; letter-spacing: .06em;
                color: var(--lv); margin-right: .1rem; }
  .where { font-size: .8rem; text-decoration: none; background: var(--bleu-clair); color: var(--bleu);
           border-radius: 999px; padding: .1rem .6rem; font-weight: 600; }
  .where span { opacity: .7; font-weight: 500; }
  .where:hover { background: #d6e1f8; }
  .soon { font-size: .78rem; color: #8a92a0; font-style: italic; }
  .gp-more { border-top: 1px dashed var(--bordure); padding-top: .35rem; }
  .gp-more summary { cursor: pointer; font-size: .82rem; font-weight: 700; color: var(--lv); list-style-position: inside; }
  .gp-more summary:hover { text-decoration: underline; }
  .gp:has(> .gp-more[open]) { grid-column: 1 / -1; }
  .ex { max-width: 78ch; font-size: .92rem; padding: .3rem 0 .2rem; }
  .ex h5 { margin: .8rem 0 .25rem; font-size: .74rem; text-transform: uppercase; letter-spacing: .08em; color: var(--lv); }
  .ex p { margin: .3rem 0; }
  .ex ul { margin: .2rem 0; padding-left: 1.2rem; }
  .ex li { margin: .15rem 0; }
  .ex-intro { font-size: .98rem; }
  .ex-forme { background: #f3f6fc; border: 1px solid var(--bordure); border-radius: 8px; padding: .45rem .7rem;
              font-family: ui-monospace, SFMono-Regular, Menlo, monospace; font-size: .84rem; overflow-x: auto; }
  .ex-forme div { margin: .1rem 0; }
  .ex-ex { list-style: none; padding-left: 0 !important; }
  .ex-ex li { border-left: 3px solid color-mix(in srgb, var(--lv) 40%, #fff); padding: .1rem 0 .1rem .6rem; margin: .35rem 0; }
  .ex-ex .fr { display: block; }
  .ex-ex .en { display: block; color: var(--gris); font-size: .85rem; font-style: italic; }
  .ex-pieges s { color: #b4372f; }
  .ex-astuce { background: #fff8e6; border-radius: 8px; padding: .4rem .7rem; }
  body.only-covered .gp.uncovered { display: none; }
  body.only-covered .cat:not(:has(.gp:not(.uncovered))) { display: none; }

  /* game layer: XP, rangs, mondes, mission, défi éclair, badges */
  [hidden] { display: none !important; }
  .world-lbl { display: block; font-size: .64rem; font-weight: 800; text-transform: uppercase; letter-spacing: .12em; color: var(--lv); }
  .lv-medal { display: inline-flex; align-items: center; gap: .25rem; background: var(--lv); color: #fff; border-radius: 999px; padding: .08rem .55rem; font-size: .68rem; font-weight: 800; margin-top: .25rem; }
  .game { background: var(--carte); border: 1px solid var(--bordure); border-radius: 18px; padding: 1.05rem 1.15rem 1.15rem; margin-bottom: 1.1rem; box-shadow: 0 2px 8px rgba(20,40,90,.06); }
  .g-top { display: flex; flex-wrap: wrap; align-items: center; justify-content: space-between; gap: .9rem 1.3rem; }
  .g-rank { display: flex; align-items: center; gap: .85rem; flex: 1 1 340px; min-width: 0; }
  .g-seal { width: 66px; height: 66px; flex: 0 0 auto; border-radius: 50%; background: radial-gradient(circle at 30% 25%, #2b5bb5, #16357a 72%); color: #fff; display: flex; flex-direction: column; align-items: center; justify-content: center; box-shadow: 0 0 0 4px #e8eefb, 0 4px 12px rgba(22,53,122,.24); }
  .g-seal b { font-size: 1.55rem; line-height: 1; font-weight: 800; }
  .g-seal small { font-size: .54rem; text-transform: uppercase; letter-spacing: .1em; opacity: .85; margin-top: .12rem; }
  .g-rank-txt { flex: 1 1 auto; min-width: 0; }
  .g-kicker { margin: 0; text-transform: uppercase; letter-spacing: .12em; font-size: .68rem; font-weight: 800; color: var(--rouge); }
  .g-rank-txt h2 { font-family: Georgia, "Times New Roman", serif; color: var(--bleu); margin: .05rem 0 .15rem; font-size: 1.35rem; line-height: 1.15; }
  .g-xp-row { display: flex; flex-wrap: wrap; align-items: baseline; gap: .15rem .6rem; font-size: .8rem; color: var(--gris); }
  .g-xp-row b { color: var(--bleu); font-size: .95rem; }
  .g-xp-bar { height: 10px; border-radius: 999px; background: #edf1f8; overflow: hidden; margin-top: .3rem; }
  .g-xp-bar i { display: block; height: 100%; width: 0; border-radius: inherit; background: linear-gradient(90deg, #1e7a46, #2f9461); transition: width .6s ease; }
  .g-pills { display: grid; grid-template-columns: repeat(4, minmax(74px, 1fr)); gap: .45rem; flex: 1 1 330px; max-width: 490px; }
  .g-pill { background: #f5f8fe; border: 1px solid var(--bordure); border-radius: 12px; padding: .4rem .4rem; text-align: center; }
  .g-pill b { display: block; color: var(--bleu); font-size: 1.06rem; line-height: 1.2; }
  .g-pill span { display: block; font-size: .64rem; color: var(--gris); text-transform: uppercase; letter-spacing: .04em; font-weight: 700; margin-top: .12rem; }
  .g-worlds { display: grid; grid-template-columns: repeat(6, minmax(0, 1fr)); gap: .55rem; margin: .9rem 0 .8rem; }
  .world { --lv: var(--bleu); display: flex; flex-direction: column; gap: .12rem; background: #fff; border: 1.5px solid var(--bordure); border-top: 4px solid var(--lv); border-radius: 12px; padding: .5rem .62rem .55rem; text-decoration: none; color: var(--texte); position: relative; transition: transform .12s ease, box-shadow .12s ease; }
  .world:hover { transform: translateY(-2px); box-shadow: 0 6px 16px rgba(20,40,90,.12); }
  .world.here { border-color: var(--lv); box-shadow: 0 0 0 2px color-mix(in srgb, var(--lv) 25%, #fff); }
  .world.done { background: #f3faf6; }
  .world-num { font-size: .58rem; font-weight: 800; text-transform: uppercase; letter-spacing: .08em; color: var(--gris); }
  .world.here .world-num::after { content: " · ici"; color: var(--lv); }
  .world-lv { font-family: Georgia, serif; font-size: 1.25rem; font-weight: 800; color: var(--lv); line-height: 1.1; }
  .world-name { font-size: .77rem; line-height: 1.2; }
  .world-bar { display: block; height: 6px; border-radius: 999px; background: #edf1f8; overflow: hidden; margin: .25rem 0 .15rem; }
  .world-bar i { display: block; height: 100%; background: var(--lv); border-radius: inherit; transition: width .5s ease; }
  .world-meta { font-size: .63rem; color: var(--gris); line-height: 1.25; }
  .g-mid { display: grid; grid-template-columns: 1.18fr 1fr; gap: .8rem; align-items: stretch; }
  .g-card { background: #fbfcfe; border: 1px solid var(--bordure); border-radius: 14px; padding: .88rem 1rem .92rem; min-width: 0; }
  .g-card-head { display: flex; align-items: baseline; justify-content: space-between; gap: .4rem; flex-wrap: wrap; margin-bottom: .3rem; }
  .g-card h3 { margin: 0; font-size: .72rem; text-transform: uppercase; letter-spacing: .1em; color: var(--gris); font-weight: 800; }
  .g-muted { color: var(--gris); font-size: .8rem; }
  .g-tag { font-size: .7rem; font-weight: 800; border-radius: 999px; padding: .08rem .55rem; background: var(--bleu-clair); color: var(--bleu); }
  .g-lvchip { display: inline-block; font-size: .68rem; font-weight: 800; color: #fff; background: var(--lv, var(--bleu)); border-radius: 6px; padding: .04rem .42rem; letter-spacing: .04em; }
  .g-why { font-size: .7rem; font-weight: 700; color: var(--gris); }
  .mission-title { font-family: Georgia, "Times New Roman", serif; color: var(--bleu); font-size: 1.25rem; margin: .25rem 0 .18rem; line-height: 1.2; }
  .mission-desc { margin: 0 0 .6rem; color: var(--gris); font-size: .86rem; }
  .mission-chips { display: flex; align-items: center; gap: .45rem; flex-wrap: wrap; }
  .g-actions { display: flex; flex-wrap: wrap; gap: .45rem; align-items: center; }
  .g-btn { display: inline-flex; align-items: center; justify-content: center; gap: .3rem; background: var(--bleu); color: #fff; border: 1.5px solid var(--bleu); border-radius: 999px; padding: .36rem .85rem; font: inherit; font-size: .82rem; font-weight: 700; text-decoration: none; cursor: pointer; line-height: 1.35; }
  .g-btn:hover { background: #102a63; border-color: #102a63; }
  .g-btn.ghost { background: #fff; color: var(--bleu); border-color: #c9d6f2; }
  .g-btn.ghost:hover { background: var(--bleu-clair); border-color: #c9d6f2; }
  .g-btn:focus-visible, .g-quiz-opt:focus-visible, .g-link:focus-visible, .world:focus-visible { outline: 3px solid #6f8fd0; outline-offset: 2px; }
  .g-also { margin: .6rem 0 0; padding-top: .5rem; border-top: 1px dashed var(--bordure); font-size: .8rem; color: var(--gris); }
  .g-also span + span::before { content: " · "; color: var(--gris); }
  .g-link { color: var(--bleu); background: none; border: none; padding: 0; font: inherit; font-weight: 700; cursor: pointer; text-decoration: underline; text-underline-offset: 2px; }
  .g-quiz-intro { margin: .2rem 0 .55rem; font-size: .86rem; color: var(--gris); }
  .g-steps { display: flex; gap: .28rem; align-items: center; margin-bottom: .25rem; }
  .g-step { width: 8px; height: 8px; border-radius: 50%; background: #dbe3f0; }
  .g-step.on { background: var(--bleu); }
  .g-step.ok { background: var(--vert); }
  .g-step.ko { background: var(--rouge); }
  .g-quiz-en { margin: .15rem 0 .55rem; font-size: .93rem; color: var(--texte); font-style: italic; }
  .g-quiz-opts { display: grid; gap: .34rem; }
  .g-quiz-opt { text-align: left; font: inherit; font-size: .87rem; background: #fff; border: 1.5px solid #c9d6f2; border-radius: 10px; padding: .4rem .62rem; cursor: pointer; color: var(--texte); line-height: 1.35; }
  .g-quiz-opt:hover:not(:disabled) { border-color: var(--bleu); background: var(--bleu-clair); }
  .g-quiz-opt:disabled { cursor: default; }
  .g-quiz-opt.correct { border-color: var(--vert); background: #e8f4ee; color: #175b35; font-weight: 700; }
  .g-quiz-opt.wrong { border-color: var(--rouge); background: #fdf1f2; color: #8a1025; }
  .g-quiz-opt.dim { opacity: .55; }
  .g-quiz-fb { margin: .5rem 0 .45rem; font-size: .82rem; }
  .g-quiz-fb.ok { color: var(--vert); font-weight: 700; }
  .g-quiz-fb.ko { color: #8a1025; font-weight: 700; }
  .g-quiz-topic { display: block; margin-top: .15rem; font-weight: 500; color: var(--gris); }
  .g-quiz-score { font-family: Georgia, serif; font-size: 1.45rem; color: var(--bleu); margin: .05rem 0 .1rem; }
  .g-badges-card { margin-top: .8rem; }
  .g-badges { display: grid; grid-template-columns: repeat(auto-fill, minmax(168px, 1fr)); gap: .42rem; margin-top: .4rem; }
  .bdg { display: flex; align-items: center; gap: .42rem; background: #fff; border: 1px solid var(--bordure); border-radius: 10px; padding: .32rem .42rem; opacity: .62; min-height: 44px; }
  .bdg.on { opacity: 1; border-color: color-mix(in srgb, var(--bdg, var(--bleu)) 42%, #fff); box-shadow: 0 1px 3px rgba(20,40,90,.05); }
  .bdg-seal { width: 30px; height: 30px; flex: 0 0 auto; border-radius: 50%; display: grid; place-items: center; background: #edf0f5; color: #9aa5b5; }
  .bdg-seal svg { width: 16px; height: 16px; }
  .bdg.on .bdg-seal { background: var(--bdg, var(--bleu)); color: #fff; }
  .bdg-info { min-width: 0; line-height: 1.25; }
  .bdg-info b { display: block; font-size: .78rem; color: var(--texte); }
  .bdg-info small { display: block; font-size: .66rem; color: var(--gris); }
  .bdg.on .bdg-info small { color: var(--bdg, var(--bleu)); font-weight: 700; }
  .g-toast { position: fixed; left: 50%; bottom: 1.2rem; transform: translateX(-50%); z-index: 90; background: var(--bleu); color: #fff; border-radius: 999px; padding: .5rem 1rem; font-size: .85rem; font-weight: 700; box-shadow: 0 8px 24px rgba(20,40,90,.3); max-width: calc(100vw - 2rem); text-align: center; animation: g-toast-in .25s ease; }
  .g-confetti { position: fixed; inset: 0; pointer-events: none; overflow: hidden; z-index: 80; }
  .g-confetti i { position: absolute; top: -12px; width: 8px; height: 12px; border-radius: 2px; animation: g-fall 1.5s ease-in forwards; }
  @keyframes g-toast-in { from { opacity: 0; transform: translate(-50%, 8px); } to { opacity: 1; transform: translate(-50%, 0); } }
  @keyframes g-fall { to { transform: translateY(105vh) rotate(540deg); opacity: .2; } }
  .gp.gp-pulse { animation: gp-pulse 1.2s ease; }
  @keyframes gp-pulse { 0%, 100% { box-shadow: none; } 25% { box-shadow: 0 0 0 4px rgba(22,53,122,.22); } }
  @media (max-width: 860px) {
    .g-worlds { grid-template-columns: repeat(3, minmax(0, 1fr)); }
    .g-mid { grid-template-columns: 1fr; }
  }
  @media (max-width: 560px) {
    .g-worlds { grid-template-columns: repeat(2, minmax(0, 1fr)); }
    .g-pills { grid-template-columns: repeat(2, 1fr); max-width: none; }
    .g-badges { grid-template-columns: repeat(2, minmax(0, 1fr)); }
    .bdg { padding: .3rem .35rem; gap: .32rem; }
    .bdg-seal { width: 26px; height: 26px; }
    .bdg-info b { font-size: .73rem; }
    .g-seal { width: 58px; height: 58px; }
    .game { padding: .95rem .85rem 1rem; }
  }

  footer { padding: 0 1rem 3rem; color: var(--gris); font-size: .85rem; }

  /* personal mastery overlay (parcours.js) */
  :root { --m0: #c3cad6; --m1: #8792a6; --m2: #2b6cb0; --m3: #2f9461; --m4: #1b5e3b; --mr: #b45309; }
  .me { background: var(--carte); border: 1px solid var(--bordure); border-radius: 14px;
        padding: 1rem 1.15rem; margin-bottom: 1.6rem; box-shadow: 0 1px 3px rgba(20,40,90,.06); }
  .me.quiet { background: #eef3ff; border-color: #c9d6f2; color: var(--bleu); font-size: .93rem; padding: .8rem 1.1rem; }
  .me h2 { font-family: Georgia, "Times New Roman", serif; color: var(--bleu); margin: 0; font-size: 1.25rem; }
  .me-top { display: flex; justify-content: space-between; align-items: center; gap: .8rem; flex-wrap: wrap; }
  .me-btn { background: #fff; border: 1.5px solid #c9d6f2; color: var(--bleu); border-radius: 999px;
            padding: .2rem .8rem; font: inherit; font-size: .82rem; font-weight: 700; cursor: pointer; }
  .me-btn:hover { background: var(--bleu-clair); }
  .me-legend { display: flex; flex-wrap: wrap; gap: .4rem .9rem; margin: .7rem 0 .2rem; font-size: .85rem; color: var(--gris); }
  .me-legend b { color: var(--texte); }
  .dot { display: inline-block; width: .7rem; height: .7rem; border-radius: 50%; margin-right: .3rem; vertical-align: -.05rem; }
  .me-next { margin: .8rem 0 0; padding: 0; list-style: none; display: grid; gap: .35rem; }
  .me-next li { font-size: .9rem; }
  .me-next .why { color: var(--gris); font-size: .8rem; }
  .me-sub { margin: .7rem 0 0; font-size: .82rem; color: var(--gris); }
  .gp-state { font-size: .7rem; font-weight: 800; text-transform: uppercase; letter-spacing: .05em;
              border-radius: 999px; padding: .08rem .5rem; white-space: nowrap; color: #fff; background: var(--m0); }
  .gp.m-1 { border-left: 4px solid var(--m1); } .gp.m-1 .gp-state { background: var(--m1); }
  .gp.m-2 { border-left: 4px solid var(--m2); } .gp.m-2 .gp-state { background: var(--m2); }
  .gp.m-3 { border-left: 4px solid var(--m3); } .gp.m-3 .gp-state { background: var(--m3); }
  .gp.m-4 { border-left: 4px solid var(--m4); background: #f3faf6; } .gp.m-4 .gp-state { background: var(--m4); }
  .gp.m-stale { border-left-color: var(--mr); } .gp.m-stale .gp-state { background: var(--mr); }
  .gp.m-0 .gp-state { background: transparent; color: #8a92a0; border: 1px solid var(--bordure); }
  .gp .gp-evid { margin: 0; font-size: .78rem; color: var(--gris); }
  .lv-prog { grid-column: 1 / -1; display: flex; align-items: center; gap: .7rem; font-size: .82rem; color: var(--gris); }
  .lv-bar { flex: 1; display: flex; height: 8px; border-radius: 999px; overflow: hidden; background: #edf0f5; }
  .lv-bar span { display: block; height: 100%; }
  @media (max-width: 640px) {
    .level-head { grid-template-columns: auto 1fr; }
    .level-head .count { grid-column: 1 / -1; text-align: left; }
    .lvnav .filter .long { display: none; }
    .lvnav .filter .short { display: inline; }
    .pts { grid-template-columns: 1fr; }
  }
  @media print { .lvnav { position: static; } .gp { break-inside: avoid; } .gp-more:not([open]) { display: none; }
    .game, .g-toast, .g-confetti { display: none !important; } }
</style>
</head>
<body>
<header>
  <div class="head-inner">
    <p class="kicker">Français avec un tuteur · Parcours</p>
    <h1>La grammaire à maîtriser, du A1 au C2</h1>
    <p>{N} points de grammaire et de discours, niveau par niveau, selon le Cadre européen (CECRL).
    Pour chacun : ce qu'il faut savoir, ce qu'il faut voir avant, et la leçon où l'étudier.
    Gagnez de l’XP, débloquez des badges et suivez votre mission suivante.
    <a href="index.html">← Toutes les leçons</a> · <a href="progres.html">Mes progrès</a></p>
  </div>
</header>
<nav class="lvnav" aria-label="Niveaux">
  <div class="lvnav-inner">
    {NAV}
    <label class="filter"><input type="checkbox" id="onlyCovered"> <span class="long">Seulement les points étudiés dans une leçon</span><span class="short">Avec leçon</span></label>
  </div>
</nav>
<main>
  <section class="game" id="game" hidden aria-label="Votre aventure">
    <div class="g-top">
      <div class="g-rank">
        <div class="g-seal" id="gSeal" aria-hidden="true"><b id="gSealLv">1</b><small>niv.</small></div>
        <div class="g-rank-txt">
          <p class="g-kicker">Votre aventure</p>
          <h2 id="gRank">Niveau 1 · Curieux</h2>
          <div class="g-xp-row"><b id="gXp">0 XP</b><span id="gNextRank"></span></div>
          <div class="g-xp-bar" id="gXpWrap" role="progressbar" aria-labelledby="gRank" aria-valuemin="0" aria-valuemax="100" aria-valuenow="0"><i id="gXpBar"></i></div>
        </div>
      </div>
      <div class="g-pills" aria-label="Votre progression en bref">
        <div class="g-pill"><b id="gPoints">0/0</b><span>points acquis</span></div>
        <div class="g-pill"><b id="gMastered">0</b><span>maîtrisés</span></div>
        <div class="g-pill"><b id="gStreak">0 j</b><span>série</span></div>
        <div class="g-pill"><b id="gBadges">0/0</b><span>badges</span></div>
      </div>
    </div>
    <div class="g-worlds" id="gWorlds" aria-label="Carte des mondes"></div>
    <div class="g-mid">
      <div class="g-card g-mission" id="gMission"></div>
      <div class="g-card g-quiz" id="gQuiz"></div>
    </div>
    <div class="g-card g-badges-card">
      <div class="g-card-head"><h3>Badges</h3><span class="g-muted" id="gBadgeCount"></span></div>
      <div class="g-badges" id="gBadgesList"></div>
    </div>
  </section>
  <div class="g-toast" id="gToast" role="status" aria-live="polite" hidden></div>
  <div class="g-confetti" id="gConfetti" aria-hidden="true"></div>
  <div id="me" class="me quiet" hidden aria-live="polite"></div>
  <p class="intro">{NCOV} points sur {N} sont déjà travaillés dans les {NLESSONS} leçons.
  « Étudier dans » ouvre la leçon au bon parcours et au bon point de grammaire.
  Le niveau indiqué est celui du CECRL : une leçon peut aborder un point plus tôt.</p>
{SECTIONS}
</main>
<footer>
  Inventaire inspiré des référentiels du CECRL pour le français. Ce fichier est généré
  (<code>content/curriculum.json</code> + <code>tools/build_roadmap.py</code>).
</footer>
<script type="application/json" id="gp-data">{DATA}</script>
<script src="config.js"></script>
<script src="srs.js"></script>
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
