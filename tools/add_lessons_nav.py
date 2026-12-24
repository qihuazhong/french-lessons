#!/usr/bin/env python3
"""Cross-lesson navigation, built from lessons.json.

For every registered lesson page this injects (idempotently, between markers):
  - a "Leçons" block at the bottom of the floating Sommaire side panel with the
    three global links only (Mes progrès, Parcours A1 → C2, Toutes les leçons)
  - an "Autres leçons" line in the footer (the global links + all other lessons)
and regenerates the index.html landing page listing all lessons, the review
deck (progres.html) and the grammar roadmap (parcours.html).

Adding a future lesson: append one entry to lessons.json, run
`python3 add_lessons_nav.py`, done — every page and the index refresh.
"""
import html
import json
import os
import re

REG = 'lessons.json'
SIDE_S = '<!--LESSONS_NAV-->'
SIDE_E = '<!--/LESSONS_NAV-->'
FOOT_S = '<!--LESSONS_NAV_FOOT-->'
FOOT_E = '<!--/LESSONS_NAV_FOOT-->'


def esc(s):
    return html.escape(s, quote=False)


def strip_marked(src, start, end):
    return re.sub(r'\s*' + re.escape(start) + r'[\s\S]*?' + re.escape(end) + r'\s*', '', src)


def side_block(others):
    links = ['<a href="progres.html">Mes progrès</a>', '<a href="parcours.html">Parcours A1 → C2</a>',
             '<a href="index.html">Toutes les leçons</a>']
    inner = '\n      '.join(links)
    return (SIDE_S +
            '\n  <div class="sp-title" style="margin-top:.6rem;border-top:1px solid var(--bordure);padding-top:.6rem;">Leçons</div>'
            '\n  <nav>\n      ' + inner + '\n  </nav>\n  ' + SIDE_E)


def foot_block(others):
    parts = ['<a href="progres.html">Mes progrès</a>', '<a href="parcours.html">Parcours A1 → C2</a>',
             '<a href="index.html">Toutes les leçons</a>']
    parts += ['<a href="%s">%s</a>' % (x['file'], esc(x['nav'])) for x in others]
    return (FOOT_S + '\n  <p style="margin-top:.6rem;">Autres leçons : ' +
            ' · '.join(parts) + '</p>\n  ' + FOOT_E)


def inject(lessons, entry):
    path = entry['file']
    src = open(path, encoding='utf-8').read()
    others = [x for x in lessons if x['file'] != entry['file']]

    src = strip_marked(src, SIDE_S, SIDE_E)
    src = strip_marked(src, FOOT_S, FOOT_E)

    # side panel: insert right after the Sommaire </nav> of the side panel
    pat = re.compile(r'(<aside class="sidepanel"[\s\S]*?</nav>\s*)</aside>')
    m = pat.search(src)
    assert m, 'sidepanel anchor not found in %s' % path
    src = src[:m.end(1)] + side_block(others) + '\n</aside>' + src[m.end():]

    # footer: insert before </footer>
    assert src.count('</footer>') == 1, 'footer anchor ambiguous in %s' % path
    src = src.replace('</footer>', foot_block(others) + '\n</footer>', 1)

    open(path, 'w', encoding='utf-8').write(src)
    print('nav injected: %s (side menu: 3 global links)' % path)


CAT_DESCS = {
    'Vidéos YouTube': "Des vidéos et des chansons authentiques : transcription complète, parcours par niveau et extraits audio — la vidéo saute au passage choisi.",
    'Dialogues audio': "Des dialogues courts à écouter ligne par ligne, comprendre et réciter : audio officiel, transcription cliquable, mode récitation et exercices.",
}
CAT_KEYS = {'Vidéos YouTube': 'videos', 'Dialogues audio': 'dialogues'}


def cat_key(cat):
    return CAT_KEYS.get(cat) or re.sub(r'[^a-z0-9]+', '-', cat.lower()).strip('-') or 'cat'


def build_index_i18n(lessons):
    here = os.path.dirname(os.path.abspath(__file__))
    i18n_dir = os.path.join(here, '..', 'content', 'i18n')
    ui_path = os.path.join(i18n_dir, 'ui-index.json')
    ui = json.load(open(ui_path, encoding='utf-8')) if os.path.exists(ui_path) else {'fr': {}, 'en': {}, 'zh': {}}
    sync_path = os.path.join(i18n_dir, 'ui-sync.json')
    sync_ui = json.load(open(sync_path, encoding='utf-8')) if os.path.exists(sync_path) else {}
    for lang in ('fr', 'en', 'zh'):
        ui.setdefault(lang, {})
        ui[lang].update(sync_ui.get(lang) or {})
    for x in lessons:
        f = x['file']
        ui['fr']['card.%s.ep' % f] = x.get('ep', '')
        ui['fr']['card.%s.title' % f] = x.get('title', '')
        ui['fr']['card.%s.desc' % f] = x.get('desc', '')
    for cat in CAT_KEYS:
        ui['fr']['cat.%s.title' % cat_key(cat)] = cat
        ui['fr']['cat.%s.desc' % cat_key(cat)] = CAT_DESCS.get(cat, '')
    for lang in ('en', 'zh'):
        meta_path = os.path.join(i18n_dir, 'index-%s.json' % lang)
        meta = json.load(open(meta_path, encoding='utf-8')) if os.path.exists(meta_path) else {}
        cats = meta.get('cats') or {}
        for cat in CAT_KEYS:
            tr = cats.get(cat) or {}
            ck = cat_key(cat)
            ui[lang]['cat.%s.title' % ck] = tr.get('title') or ui['fr']['cat.%s.title' % ck]
            ui[lang]['cat.%s.desc' % ck] = tr.get('desc') or ui['fr']['cat.%s.desc' % ck]
        lmap = meta.get('lessons') or {}
        for x in lessons:
            f = x['file']
            tr = lmap.get(f) or {}
            ui[lang]['card.%s.ep' % f] = tr.get('ep') or ui['fr']['card.%s.ep' % f]
            ui[lang]['card.%s.title' % f] = tr.get('title') or ui['fr']['card.%s.title' % f]
            ui[lang]['card.%s.desc' % f] = tr.get('desc') or ui['fr']['card.%s.desc' % f]
    return ui


def exo_count(file):
    try:
        src = open(file, encoding='utf-8').read()
        return len(re.findall(r'<div class="exo">', src))
    except OSError:
        return 0


def card_html(x, exos=0):
    return '''      <a class="card" href="{file}" data-file="{file}" data-exos="{exos}">
        <div class="ep" data-i18n="card.{file}.ep">{ep}</div>
        <h2 data-i18n="card.{file}.title">{title}</h2>
        <p data-i18n="card.{file}.desc">{desc}</p>
        <div class="meta"><span class="chip">{levels}</span><span class="go" data-i18n="card.go">Ouvrir la leçon →</span></div>
        <div class="lp" data-lp hidden></div>
      </a>'''.format(file=x['file'], ep=esc(x['ep']), title=esc(x['title']),
                       desc=esc(x['desc']), levels=esc(x.get('levels', '')), exos=exos)


def build_index(lessons):
    groups, by_cat = [], {}
    for x in lessons:
        cat = x.get('cat') or 'Leçons'
        if cat not in by_cat:
            by_cat[cat] = []
            groups.append(cat)
        by_cat[cat].append(x)
    sections = []
    palette = ['#2453a6', '#1e9e63', '#7c4dff']
    ui = build_index_i18n(lessons)
    for i, cat in enumerate(groups):
        cards = '\n'.join(card_html(x, exo_count(x['file'])) for x in by_cat[cat])
        desc = CAT_DESCS.get(cat, '')
        ck = cat_key(cat)
        desc_html = '    <p class="cat-desc" data-i18n="cat.%s.desc">%s</p>\n' % (ck, esc(desc)) if desc else ''
        sections.append('''  <section class="cat" aria-labelledby="cat-%d" style="--cat:%s">
    <h2 class="cat-title" id="cat-%d" data-i18n="cat.%s.title">%s</h2>
%s    <div class="grid">
%s
    </div>
  </section>''' % (i, palette[i % len(palette)], i, ck, esc(cat), desc_html, cards))
    sections = '\n'.join(sections)
    doc = '''<!DOCTYPE html>
<html lang="fr">
<head>
<meta charset="UTF-8">
<meta name="viewport" content="width=device-width, initial-scale=1.0">
<link rel="icon" href="favicon.ico" sizes="any">
<link rel="icon" href="favicon.svg" type="image/svg+xml">
<link rel="apple-touch-icon" href="apple-touch-icon.png">
<meta name="theme-color" content="#16357a">
<title data-i18n="page.title">Leçons de français — index</title>
<style>
  :root { --bleu: #16357a; --bleu-clair: #e8eefb; --rouge: #e63946; --jaune: #ffc93c; --jaune-fonce: #b37800;
          --vert: #1e9e63; --violet: #7c4dff; --encre: #1c2742; --texte: #1f2937; --gris: #5c6470;
          --fond: #f2f6ff; --carte: #ffffff; --creme: #fffaf0; --bordure: #d8e2f3;
          --round: ui-rounded, "SF Pro Rounded", "Arial Rounded MT Bold", "Hiragino Maru Gothic ProN", "Trebuchet MS", system-ui, sans-serif; }
  * { box-sizing: border-box; }
  [hidden] { display: none !important; }
  body { margin: 0; font-family: system-ui, -apple-system, "Segoe UI", Roboto, sans-serif;
         background: var(--fond) radial-gradient(#d8e2f4 1.1px, transparent 1.3px); background-size: 22px 22px;
         color: var(--texte); line-height: 1.6; font-size: 16.5px; }
  a { color: var(--bleu); }
  header { background: linear-gradient(135deg, #16357a 0%, #2453a6 52%, #3b7be0 100%);
           color: #fff; padding: 2.3rem 1rem 2rem; position: relative; overflow: hidden; }
  header::before { content: ""; position: absolute; inset: 0; pointer-events: none;
                   background-image: radial-gradient(rgba(255,255,255,.17) 1.6px, transparent 1.8px);
                   background-size: 26px 26px; opacity: .75; }
  .head-inner { max-width: 1040px; margin: 0 auto; padding: 0 1rem; position: relative; z-index: 1;
                display: flex; align-items: center; justify-content: space-between; gap: 1.4rem; }
  .head-copy { min-width: 0; }
  .head-meta { display: flex; align-items: center; gap: .5rem; flex-wrap: wrap; margin-bottom: .7rem; }
  .head-meta .kicker { margin: 0; }
  .lang-switch { display: inline-flex; align-items: center; gap: 2px; flex: 0 0 auto; background: #fffdf7;
                 border: 2px solid var(--encre); border-radius: 999px; padding: 2px; box-shadow: 0 2px 0 rgba(8,24,60,.32); }
  .lang-switch button { font: inherit; font-family: var(--round); font-size: .68rem; font-weight: 800;
                        border: 0; background: transparent; color: #4d5b73; border-radius: 999px;
                        padding: .16rem .5rem; min-height: 26px; cursor: pointer; line-height: 1.35; }
  .lang-switch button:hover { background: #eef5ff; color: var(--encre); }
  .lang-switch button.on { background: var(--bleu); color: #fff; box-shadow: 0 1px 0 #0b214f; }
  .lang-switch button:focus-visible { outline: 2px solid #5b8def; outline-offset: 2px; }
  .kicker { display: inline-block; text-transform: uppercase; letter-spacing: .1em; font-size: .68rem;
            font-weight: 800; font-family: var(--round); color: #fff; background: rgba(255,255,255,.14);
            border: 1.5px solid rgba(255,255,255,.28); border-radius: 999px; padding: .16rem .7rem; margin: 0 0 .7rem; }
  header h1 { font-family: var(--round); font-weight: 800; letter-spacing: -.01em;
              font-size: clamp(1.6rem, 3.8vw, 2.4rem); margin: 0 0 .5rem; line-height: 1.12;
              text-shadow: 0 2px 0 rgba(8,24,60,.25); }
  header p { margin: 0; color: #e3edff; max-width: 66ch; font-size: .94rem; }
  .head-bird { flex: 0 0 auto; width: 150px; text-align: center; position: relative; }
  .bird-bubble { display: inline-block; background: #fff; color: var(--encre); border: 2px solid var(--encre);
                 border-radius: 14px; padding: .25rem .65rem; font-size: .75rem; font-weight: 800;
                 font-family: var(--round); box-shadow: 0 3px 0 rgba(8,24,60,.32); position: relative; margin-bottom: .35rem; }
  .bird-bubble::after { content: ""; position: absolute; left: 50%; bottom: -7px; width: 10px; height: 10px;
                        background: #fff; border-right: 2px solid var(--encre); border-bottom: 2px solid var(--encre);
                        transform: translateX(-50%) rotate(45deg); }
  .piaf { display: block; width: 112px; height: 112px; margin: 0 auto; filter: drop-shadow(0 6px 0 rgba(8,24,60,.2)); }
  main { max-width: 1040px; margin: 0 auto; padding: 1.6rem 1rem 4rem; }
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
  .review-banner strong { display: block; font-family: var(--round); color: var(--encre); font-size: .9rem; margin-top: .12rem; }
  .resume-banner { margin-bottom: 1.1rem; }
  .resume-link { position: relative; overflow: hidden; display: grid; grid-template-columns: auto 1fr auto;
    align-items: center; gap: .85rem 1rem; background: linear-gradient(135deg, #16357a 0%, #2453a6 58%, #3b7be0 100%);
    border: 2px solid var(--encre); border-radius: 20px; padding: .9rem 1rem; text-decoration: none; color: #fff;
    box-shadow: 0 6px 0 rgba(8,24,60,.28); transition: transform .1s ease, box-shadow .1s ease; }
  .resume-link::before { content: ""; position: absolute; inset: 0; pointer-events: none;
    background-image: radial-gradient(rgba(255,255,255,.16) 1.5px, transparent 1.7px); background-size: 22px 22px; opacity: .7; }
  .resume-link:hover { transform: translateY(-2px); box-shadow: 0 8px 0 rgba(8,24,60,.3); }
  .resume-art { position: relative; z-index: 1; width: 58px; height: 58px; border-radius: 18px; background: var(--jaune);
    color: var(--encre); border: 2px solid var(--encre); display: grid; place-items: center; flex: 0 0 auto;
    box-shadow: inset 0 2px 0 rgba(255,255,255,.45), 0 3px 0 rgba(8,24,60,.25); }
  .resume-art svg { width: 30px; height: 30px; }
  .resume-copy { position: relative; z-index: 1; min-width: 0; display: flex; flex-direction: column; gap: .18rem; }
  .resume-link .r-kicker { align-self: flex-start; font-family: var(--round); font-size: .62rem; font-weight: 800;
    text-transform: uppercase; letter-spacing: .08em; background: var(--jaune); color: var(--encre);
    border: 1.5px solid var(--encre); border-radius: 999px; padding: .08rem .55rem; }
  .r-title { font-family: var(--round); font-weight: 800; font-size: 1.12rem; line-height: 1.2; color: #fff; }
  .r-sub { font-size: .78rem; color: #dbe7ff; font-weight: 600; }
  .r-prog { display: flex; align-items: center; gap: .5rem; margin-top: .2rem; font-family: var(--round);
    font-size: .68rem; font-weight: 800; color: #dbe7ff; }
  .r-bar { flex: 1 1 80px; max-width: 190px; height: 9px; border-radius: 999px; background: rgba(8,22,52,.4);
    border: 1.5px solid rgba(255,255,255,.35); overflow: hidden; }
  .r-bar i { display: block; height: 100%; width: 0%; border-radius: 999px;
    background: repeating-linear-gradient(115deg, #ffd95a 0 8px, #ffc93c 8px 16px); }
  .r-cta { position: relative; z-index: 1; font-family: var(--round); font-weight: 800; font-size: .86rem;
    color: var(--encre); background: var(--jaune); border: 2px solid var(--encre); border-radius: 12px;
    padding: .5rem .9rem; box-shadow: 0 4px 0 var(--jaune-fonce); white-space: nowrap;
    transition: transform .08s ease, box-shadow .08s ease, background .12s ease; }
  .resume-link:hover .r-cta { background: #ffd75e; transform: translateY(-1px); box-shadow: 0 5px 0 var(--jaune-fonce); }
  @media (max-width: 560px) {
    .resume-link { grid-template-columns: auto 1fr; padding: .8rem .85rem; border-radius: 18px; gap: .65rem .7rem; }
    .resume-art { width: 48px; height: 48px; border-radius: 15px; }
    .resume-art svg { width: 25px; height: 25px; }
    .r-title { font-size: 1rem; }
    .r-cta { grid-column: 1 / -1; display: flex; align-items: center; justify-content: center; min-height: 42px; text-align: center; }
    .r-prog { flex-wrap: wrap; }
    .r-bar { max-width: none; }
  }
  .card .lp { margin-top: .65rem; }
  .card .lp-row { display: flex; align-items: center; justify-content: space-between; gap: .5rem; flex-wrap: wrap;
    font-family: var(--round); font-size: .7rem; font-weight: 800; }
  .card .lp-state { border: 1.5px solid var(--encre); border-radius: 999px; padding: .05rem .45rem;
    background: #fff; color: #4d5b73; }
  .card .lp.doing .lp-state { background: #fff6d6; color: #5b4300; border-color: #e3bf57; }
  .card .lp.done .lp-state { background: #e7f8ee; color: #0e6a43; border-color: #1e9e63; }
  .card .lp-txt { color: var(--gris); font-weight: 700; font-size: .66rem; }
  .card .lp-bar { height: 7px; border-radius: 999px; background: #edf1f8; border: 1.5px solid #d7e1f2;
    overflow: hidden; margin-top: .3rem; }
  .card .lp-bar i { display: block; height: 100%; border-radius: 999px;
    background: repeating-linear-gradient(115deg, #ffd95a 0 8px, #ffc93c 8px 16px); }
  section.cat { margin: 1.9rem 0 2.2rem; }
  .cat-title { display: flex; align-items: center; gap: .5rem; font-family: var(--round); font-weight: 800;
               color: var(--encre); font-size: 1.42rem; margin: 0 0 .22rem; line-height: 1.2; }
  .cat-title::before { content: ""; width: 12px; height: 12px; border-radius: 4px; background: var(--cat, var(--jaune));
                       border: 2px solid var(--encre); transform: rotate(45deg); flex: 0 0 auto; }
  .cat-desc { margin: 0 0 1rem; color: var(--gris); font-size: .88rem; max-width: 78ch; }
  .grid { display: grid; grid-template-columns: repeat(auto-fit, minmax(310px, 1fr)); gap: 1rem; }
  .card { display: flex; flex-direction: column; background: #fff; border: 2px solid var(--encre);
          border-top: 6px solid var(--cat, var(--jaune)); border-radius: 18px; padding: 1.05rem 1.15rem 1rem;
          text-decoration: none; color: inherit; box-shadow: 0 5px 0 rgba(28,39,66,.14);
          transition: transform .12s ease, box-shadow .12s ease; }
  .card:hover { transform: translateY(-3px) rotate(-.3deg); box-shadow: 0 8px 0 rgba(28,39,66,.16); }
  .card .ep { align-self: flex-start; font-family: var(--round); font-size: .65rem; font-weight: 800;
              letter-spacing: .06em; text-transform: uppercase; color: #8a1c2a; background: #fff0f0;
              border: 1.5px solid #f2b8bf; border-radius: 999px; padding: .08rem .55rem; margin-bottom: .5rem; }
  .card h2 { font-family: var(--round); font-weight: 800; color: var(--encre); font-size: 1.24rem; margin: 0 0 .35rem; line-height: 1.22; }
  .card p { margin: 0 0 1rem; color: var(--gris); font-size: .89rem; flex: 1; }
  .card .meta { display: flex; align-items: center; justify-content: space-between; gap: .6rem; flex-wrap: wrap; }
  .card .chip { font-family: var(--round); background: #fff6d6; color: #5b4300; border: 1.5px solid #e3bf57;
                border-radius: 999px; padding: .1rem .62rem; font-size: .72rem; font-weight: 800; }
  .card .go { font-family: var(--round); background: #eef4ff; color: var(--bleu); border: 2px solid var(--encre);
              border-radius: 10px; padding: .2rem .68rem; font-weight: 800; font-size: .78rem;
              box-shadow: 0 3px 0 #c8d4ea; transition: transform .08s ease, box-shadow .08s ease, background .12s ease, color .12s ease; }
  .card:hover .go { transform: translateY(-1px); box-shadow: 0 4px 0 var(--jaune-fonce); background: var(--jaune); color: var(--encre); }
  footer { max-width: 1040px; margin: 0 auto; padding: 0 1rem 3rem; color: var(--gris); font-size: .82rem; }
  footer a { color: var(--bleu); }
  @media (max-width: 760px) { .head-bird { display: none; } }
  @media (max-width: 540px) {
    header { padding: 1.8rem 1rem 1.7rem; }
    .grid { grid-template-columns: 1fr; }
  }
  @media (prefers-reduced-motion: reduce) {
    *, *::before, *::after { transition-duration: .01ms !important; animation-duration: .01ms !important; }
  }
</style>
</head>
<body>
<header>
  <div class="head-inner">
    <div class="head-copy">
      <div class="head-meta">
        <p class="kicker" data-i18n="header.kicker">Français avec un tuteur · Leçons guidées</p>
        <div class="lang-switch" role="group" aria-label="Langue / Language / 语言">
          <button type="button" data-lang-btn="fr" aria-pressed="true">FR</button>
          <button type="button" data-lang-btn="en" aria-pressed="false">EN</button>
          <button type="button" data-lang-btn="zh" aria-pressed="false">中文</button>
        </div>
      </div>
      <h1 data-i18n="header.h1">Leçons de français à partir de vraies vidéos et de vrais dialogues</h1>
      <p data-i18n-html="header.intro">Chaque leçon suit la même recette : transcription complète, vocabulaire et expressions avec les
      <strong>extraits audio</strong>, grammaire, français parlé, exercices corrigés et révisions espacées.
      Les leçons vidéo embarquent la vidéo qui saute au bon passage ; les dialogues audio se travaillent
      ligne par ligne, jusqu’à la récitation.</p>
    </div>
    <div class="head-bird" aria-hidden="true">
      <span class="bird-bubble" data-i18n="header.bubble">Choisis ta leçon !</span>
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
<main>
  <div id="resume" class="resume-banner" hidden></div>
  <div class="quests">
    <a class="review-banner" href="progres.html">
      <span class="b-ico" aria-hidden="true"><svg viewBox="0 0 24 24" focusable="false"><path d="M12 2.6l2.8 5.9 6.4.8-4.7 4.4 1.2 6.4L12 17l-5.7 3.1 1.2-6.4L2.8 9.3l6.4-.8z" fill="currentColor"/></svg></span>
      <span class="b-txt"><span data-i18n="banner.review">Révisions espacées : vos mots et expressions reviennent au bon moment.</span><strong data-i18n="banner.reviewCta">Mes progrès →</strong></span>
    </a>
    <a class="review-banner parcours" href="parcours.html">
      <span class="b-ico" aria-hidden="true"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" focusable="false"><path d="M9 4L3 6v14l6-2 6 2 6-2V4l-6 2-6-2zM9 4v14M15 6v14"/></svg></span>
      <span class="b-txt"><span data-i18n="banner.parcours">Le parcours de grammaire, du A1 au C2 : ce qu’il faut maîtriser à chaque niveau, et où l’étudier.</span><strong data-i18n="banner.parcoursCta">Parcours A1 → C2 →</strong></span>
    </a>
  </div>
{sections}
</main>
<footer data-i18n-html="footer.text">
  Sources : Easy French, Bigflo &amp; Oli, Français avec Nelly, Podcast Français Facile · Ce fichier est généré (voir <code>lessons.json</code>) —
  ajoutez une leçon au registre puis relancez <code>python3 add_lessons_nav.py</code>.
</footer>
<script type="application/json" id="i18n-data">{i18n}</script>
<script src="config.js"></script>
<script src="srs.js"></script>
<script src="i18n.js"></script>
<script>
(function () {
  var SRS = window.SRS;
  if (!SRS) return;
  var UI = {};
  try { UI = JSON.parse(document.getElementById('i18n-data').textContent) || {}; } catch (e) {}
  function T(k, vars) {
    if (window.I18N && typeof window.I18N.t === 'function') {
      var v = window.I18N.t(k, vars || {});
      if (v !== k) return v;
    }
    return k;
  }
  function lang() { return window.I18N ? window.I18N.getLang() : 'fr'; }
  var doc = SRS.load();

  function localizedSection(sl) {
    if (!sl) return T('resume.lastLesson');
    var parts = String(sl).split(' · ');
    var num = parts.length > 1 ? parts[0] : '';
    var name = parts.length > 1 ? parts.slice(1).join(' · ') : sl;
    var map = { 'Votre parcours': 'parcours', 'Le dialogue': 'dialogue', 'Compréhension orale': 'comprehension',
      'Vocabulaire': 'vocabulaire', 'Expressions': 'expressions', 'Grammaire': 'grammaire',
      'Français parlé': 'parle', 'Exercices': 'exercices', 'À vous !': 'avous' };
    var slug = map[name];
    if (!slug) return T('resume.section', { name: sl });
    var loc = T('section.' + slug);
    if (loc === 'section.' + slug) loc = name;
    return T('resume.section', { name: (num ? num + ' · ' : '') + loc });
  }

  function renderResume() {
    var resume = document.getElementById('resume');
    if (!resume) return;
    resume.textContent = '';
    var last = SRS.lastVisit();
    var lastCard = last && document.querySelector('.card[data-file="' + last.f + '"]');
    if (!last || !lastCard) { resume.hidden = true; return; }
    var totalEx = parseInt(lastCard.getAttribute('data-exos'), 10) || 0;
    var lp = SRS.lessonProgress(doc, last.f, totalEx);
    var pct = totalEx ? Math.round(100 * Math.min(lp.done, totalEx) / totalEx) : 0;
    var a = document.createElement('a');
    a.href = last.f + (last.s ? '#' + last.s : '');
    a.className = 'resume-link';
    var art = document.createElement('span');
    art.className = 'resume-art';
    art.setAttribute('aria-hidden', 'true');
    art.innerHTML = '<svg viewBox="0 0 24 24" focusable="false"><path d="M4 5.5c2.8-.8 5.2-.5 8 1.2 2.8-1.7 5.2-2 8-1.2v12.4c-2.8-.8-5.2-.5-8 1.2-2.8-1.7-5.2-2-8-1.2z" fill="#fff" stroke="currentColor" stroke-width="2" stroke-linejoin="round"/><path d="M12 6.7v12.4" stroke="currentColor" stroke-width="2"/></svg>';
    var copy = document.createElement('span');
    copy.className = 'resume-copy';
    var kicker = document.createElement('span');
    kicker.className = 'r-kicker';
    kicker.textContent = T('resume.kicker');
    var titleKey = 'card.' + last.f + '.title';
    var locTitle = T(titleKey);
    var title = document.createElement('span');
    title.className = 'r-title';
    title.textContent = locTitle !== titleKey ? locTitle : (last.t || last.f);
    var sub = document.createElement('span');
    sub.className = 'r-sub';
    sub.textContent = localizedSection(last.sl);
    var prog = document.createElement('span');
    prog.className = 'r-prog';
    var ptxt = document.createElement('span');
    ptxt.textContent = lp.total ? T('resume.progress', { done: lp.done, total: lp.total, s: lp.total > 1 ? 's' : '' }) +
      (lp.status === 'done' ? T('resume.finished') : '') : T('resume.saved');
    var bar = document.createElement('span');
    bar.className = 'r-bar';
    var fill = document.createElement('i');
    fill.style.width = pct + '%';
    bar.appendChild(fill);
    prog.appendChild(ptxt); prog.appendChild(bar);
    copy.appendChild(kicker); copy.appendChild(title); copy.appendChild(sub); copy.appendChild(prog);
    var go = document.createElement('strong');
    go.className = 'r-cta';
    go.textContent = T('resume.cta');
    a.appendChild(art); a.appendChild(copy); a.appendChild(go);
    resume.appendChild(a);
    resume.hidden = false;
  }

  function renderProgress() {
    Array.prototype.forEach.call(document.querySelectorAll('.card[data-file]'), function (card) {
      var file = card.getAttribute('data-file');
      var total = parseInt(card.getAttribute('data-exos'), 10) || 0;
      var lp = SRS.lessonProgress(doc, file, total);
      var box = card.querySelector('[data-lp]');
      if (!box) return;
      box.hidden = false;
      box.className = 'lp ' + lp.status;
      var state = lp.status === 'done' ? T('lp.done') : (lp.status === 'doing' ? T('lp.doing') : T('lp.new'));
      var pct = total ? Math.round(100 * Math.min(lp.done, total) / total) : 0;
      var cardS = lp.cards > 1 || (lang() === 'en' && lp.cards === 0) ? 's' : '';
      box.innerHTML = '<div class="lp-row"><span class="lp-state">' + state + '</span>' +
        '<span class="lp-txt">' + T('lp.meta', { done: lp.done, total: lp.total, cards: lp.cards, s: cardS }) + '</span></div>' +
        '<div class="lp-bar"><i style="width:' + pct + '%"></i></div>';
    });
  }

  var ready = false;
  if (window.I18N) {
    window.I18N.init(UI, function () {
      if (ready) { renderResume(); renderProgress(); }
    });
  }
  ready = true;
  renderResume();
  renderProgress();
})();
</script>
</body>
</html>
'''.replace('{sections}', sections)
    doc = doc.replace('{i18n}', json.dumps(ui, ensure_ascii=False, separators=(',', ':')).replace('</', '<\\/'))
    open('index.html', 'w', encoding='utf-8').write(doc)
    print('wrote index.html (%d lessons, %d categories)' % (len(lessons), len(groups)))


def main():
    lessons = json.load(open(REG, encoding='utf-8'))
    for entry in lessons:
        inject(lessons, entry)
    build_index(lessons)
    import build_review
    build_review.main()
    import build_roadmap
    build_roadmap.main()


if __name__ == '__main__':
    main()
