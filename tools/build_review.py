#!/usr/bin/env python3
"""Generate progres.html — the spaced-repetition review page.

Scans every lesson registered in lessons.json, extracts its vocabulary,
expression and grammar items (term, gloss, example, audio clip, level), and writes a
self-contained progres.html with the deck embedded as inline JSON. The page
uses srs.js for scheduling (localStorage-first, optional Cloudflare sync).

Run from the repo root:  python3 tools/build_review.py
Also invoked automatically at the end of tools/add_lessons_nav.py.
"""
import html as html_mod
import json
import os
import re

REG = 'lessons.json'
OUT = 'progres.html'


def strip_tags(s):
    s = re.sub(r'<span class="badge[^"]*">.*?</span>', ' ', s, flags=re.S)
    s = re.sub(r'<[^>]+>', ' ', s)
    s = html_mod.unescape(s)
    s = s.replace('«', ' ').replace('»', ' ')
    return ' '.join(s.split()).strip()


def plain_text(s):
    s = re.sub(r'<[^>]+>', ' ', s)
    return ' '.join(html_mod.unescape(s).split()).strip()


def div_at(s, start):
    depth = 0
    for m in re.finditer(r'<div\b|</div>', s[start:]):
        depth += 1 if m.group(0) != '</div>' else -1
        if depth == 0:
            return s[start:start + m.end()]
    return s[start:]


def gram_text(box):
    h = re.sub(r'<br\s*/?>', '\n', box)
    h = re.sub(r'</(p|li|div|tr|h\d)>', '\n', h)
    h = re.sub(r'</t[dh]>', ' — ', h)
    h = re.sub(r'<li[^>]*>', '• ', h)
    h = re.sub(r'<[^>]+>', '', h)
    h = html_mod.unescape(h)
    lines = []
    for line in h.split('\n'):
        line = ' '.join(line.split()).strip(' —')
        if line:
            lines.append(line)
    return '\n'.join(lines)


def level_at(levels, pos):
    lv = None
    for off, l in levels:
        if off < pos:
            lv = l
        else:
            break
    return lv


def section_of(src, sec_id):
    start = src.find('<section id="%s">' % sec_id)
    if start < 0:
        return ''
    end = src.find('</section>', start)
    return src[start:end]


def extract_vocab(src):
    sec = section_of(src, 'vocabulaire')
    levels = [(m.start(), m.group(1)) for m in re.finditer(r'<div data-lv="(\w+)"', sec)]
    items = []
    for m in re.finditer(r'<tr><td>(.*?)</td><td>(.*?)</td><td class="ex">(.*?)</td></tr>', sec, re.S):
        td1 = m.group(1)
        btn = re.search(r'<button class="say"[^>]*data-say="([^"]*)"([^>]*)>', td1)
        if not btn:
            continue
        attrs = btn.group(1) + btn.group(2)
        audio = re.search(r'data-audio="([^"]*)"', attrs)
        example = strip_tags(m.group(3))
        items.append({
            't': html_mod.unescape(btn.group(1)),
            'g': strip_tags(m.group(2)),
            'e': example,
            'a': audio.group(1) if audio else '',
            'lv': level_at(levels, m.start()),
            'ty': 'mot'
        })
    return items


def extract_exprs(src):
    sec = section_of(src, 'expressions')
    levels = [(m.start(), m.group(1)) for m in re.finditer(r'<div data-lv="(\w+)"', sec)]
    items = []
    base = 0
    for chunk in sec.split('<div class="expr">')[1:]:
        pos = sec.find('<div class="expr">', base)
        base = pos + 1
        btn = re.search(r'<button class="say"[^>]*data-say="([^"]*)"([^>]*)>', chunk)
        if not btn:
            continue
        attrs = btn.group(1) + btn.group(2)
        audio = re.search(r'data-audio="([^"]*)"', attrs)
        sens = re.search(r'<div class="sens">(.*?)</div>', chunk, re.S)
        items.append({
            't': html_mod.unescape(btn.group(1)),
            'g': strip_tags(sens.group(1)) if sens else '',
            'e': '',
            'a': audio.group(1) if audio else '',
            'lv': level_at(levels, pos),
            'ty': 'expression'
        })
    return items


def extract_grammar(src):
    sec = section_of(src, 'grammaire')
    levels = [(m.start(), m.group(1)) for m in re.finditer(r'<div data-lv="(\w+)"', sec)]
    items = []
    open_tag = '<div class="gram-box">'
    for m in re.finditer(r'<h3(?:\s[^>]*)?>(.*?)</h3>\s*' + re.escape(open_tag), sec, re.S):
        title = plain_text(m.group(1))
        gp = re.search(r'data-gp="([^"]*)"', m.group(0))
        label = re.match(r'(G\d+)', title)
        if not label:
            continue
        lv = level_at(levels, m.start())
        box = div_at(sec, m.end() - len(open_tag))
        items.append({
            't': title,
            'k': 'gram:%s:%s' % (lv or '?', label.group(1)),
            'g': '',
            'e': gram_text(box),
            'a': '',
            'lv': lv,
            'ty': 'grammaire',
            'gp': gp.group(1).split() if gp else []
        })
    return items


def build_deck():
    reg = json.load(open(REG, encoding='utf-8'))
    deck = {'lessons': [], 'items': []}
    for entry in reg:
        if not os.path.exists(entry['file']):
            continue
        src = open(entry['file'], encoding='utf-8').read()
        items = extract_vocab(src) + extract_exprs(src) + extract_grammar(src)
        for it in items:
            it['l'] = entry['file']
            it['lt'] = entry.get('nav', entry['file'])
            deck['items'].append(it)
        deck['lessons'].append({'f': entry['file'], 't': entry.get('nav', entry['file']), 'n': len(items),
                                'x': len(re.findall(r'<div class="exo">', src))})
    return deck


TEMPLATE = '''<!DOCTYPE html>
<html lang="fr">
<head>
<meta charset="UTF-8">
<meta name="viewport" content="width=device-width, initial-scale=1.0">
<link rel="icon" href="favicon.ico" sizes="any">
<link rel="icon" href="favicon.svg" type="image/svg+xml">
<link rel="apple-touch-icon" href="apple-touch-icon.png">
<meta name="theme-color" content="#16357a">
<title>Mes progrès — révisions espacées</title>
<style>
  :root { --bleu: #16357a; --bleu-clair: #e8eefb; --rouge: #c8102e; --vert: #1e7a46;
          --violet: #6b3fa0; --teal: #0e6b62; --texte: #22262e; --gris: #5c6470;
          --fond: #f6f7fb; --carte: #ffffff; --bordure: #dde3ee; }
  * { box-sizing: border-box; }
  body { margin: 0; font-family: system-ui, -apple-system, "Segoe UI", Roboto, sans-serif;
         background: var(--fond); color: var(--texte); line-height: 1.6; font-size: 16.5px; }
  header { background: linear-gradient(135deg, #16357a 0%, #1d4aa3 60%, #2a5cc4 100%);
           color: #fff; padding: 2.2rem 1.5rem 1.9rem; position: relative; overflow: hidden; }
  .head-inner { max-width: 860px; margin: 0 auto; position: relative; z-index: 1; }
  .kicker { text-transform: uppercase; letter-spacing: .14em; font-size: .78rem; font-weight: 700;
            color: #bcd0f7; margin: 0 0 .6rem; }
  header h1 { font-family: Georgia, "Times New Roman", serif; font-size: clamp(1.6rem, 4vw, 2.3rem); margin: 0 0 .5rem; }
  header p { margin: 0; color: #dbe5fa; max-width: 66ch; }
  header a { color: #fff; }
  main { max-width: 860px; margin: 0 auto; padding: 1.8rem 1.25rem 4rem; }
  .stats { display: grid; grid-template-columns: repeat(auto-fit, minmax(130px, 1fr)); gap: .8rem; margin-bottom: 1.4rem; }
  .stat { background: var(--carte); border: 1px solid var(--bordure); border-radius: 12px; padding: .8rem .9rem; }
  .stat .n { font-size: 1.5rem; font-weight: 800; color: var(--bleu); }
  .stat .l { font-size: .78rem; color: var(--gris); text-transform: uppercase; letter-spacing: .05em; }
  .chips { display: flex; flex-wrap: wrap; gap: .4rem; margin-bottom: 1rem; }
  .chip { border: 1.5px solid #c9d6f2; background: #fff; color: var(--bleu); border-radius: 999px;
          padding: .25rem .8rem; font: inherit; font-size: .84rem; font-weight: 700; cursor: pointer; }
  .chip.on { background: var(--bleu); color: #fff; border-color: var(--bleu); }
  .chip.priv { border-style: dashed; }
  .card { background: var(--carte); border: 1px solid var(--bordure); border-radius: 14px;
          padding: 1.6rem 1.5rem; margin-bottom: 1.2rem; box-shadow: 0 1px 3px rgba(20,40,90,.06); }
  .card .tag { font-size: .72rem; font-weight: 800; text-transform: uppercase; letter-spacing: .08em;
               color: var(--gris); margin-bottom: .7rem; }
  #review { padding: 2.2rem 1.6rem 1.8rem; }
  #qbody { text-align: center; }
  .front { font-size: 1.7rem; font-weight: 700; color: var(--bleu); min-height: 2.4rem; cursor: pointer; }
  .front.gram { font-size: 1.22rem; line-height: 1.4; }
  .hint { font-size: .82rem; color: var(--gris); margin-top: .45rem; }
  .back { margin-top: 1.1rem; padding-top: 1.1rem; border-top: 1px dashed var(--bordure); display: none; }
  .back .term { font-size: 1.5rem; font-weight: 800; color: var(--vert); }
  .back .ex { color: var(--gris); font-style: italic; margin-top: .4rem; }
  .back.gram .term { font-size: 1.05rem; color: var(--bleu); }
  .back .expl { text-align: left; white-space: pre-line; margin: .6rem auto 0; max-width: 560px;
                font-size: .92rem; line-height: 1.55; color: #33415c; }
  .back .play { margin-top: .7rem; }
  .reveal { margin-top: 1.2rem; }
  .reveal .btn { padding: .6rem 2rem; font-size: .95rem; }
  .grade { display: none; gap: .6rem; flex-wrap: wrap; margin-top: 1.3rem; }
  .grade button { flex: 1 1 0; min-width: 84px; display: flex; flex-direction: column; align-items: center;
                  gap: .1rem; font: inherit; color: #fff; border: none; border-radius: 12px;
                  padding: .55rem .35rem .5rem; cursor: pointer; }
  .grade button b { font-size: .95rem; }
  .grade button .ivl { font-size: .78rem; opacity: .92; font-weight: 600; }
  .g0 { background: #c0392b; } .g0:hover { background: #a93226; }
  .g1 { background: #cf7a22; } .g1:hover { background: #b26a1e; }
  .g2 { background: #2e8b57; } .g2:hover { background: #287a4c; }
  .g3 { background: #2c6fbb; } .g3:hover { background: #266199; }
  .keys { font-size: .78rem; color: var(--gris); margin-top: .8rem; }
  .remove-row { display: none; margin-top: 1rem; }
  .remove-row .btn { font-size: .8rem; padding: .3rem .9rem; }
  .btn { font: inherit; font-weight: 700; font-size: .9rem; border-radius: 999px; padding: .45rem 1.1rem;
         cursor: pointer; border: 1.5px solid transparent; background: var(--bleu); color: #fff; }
  .btn.ghost { background: transparent; color: var(--bleu); border-color: #c9d6f2; }
  .btn.danger { background: transparent; color: #a3081f; border-color: #f0c3ca; }
  .play { font: inherit; border: 1.5px solid #c9d6f2; background: #fff; color: var(--bleu);
          border-radius: 999px; padding: .25rem .7rem; font-weight: 700; cursor: pointer; }
  .empty { text-align: center; color: var(--gris); padding: 1.2rem 0 .4rem; }
  .progress-line { display: flex; align-items: center; justify-content: space-between; gap: 1rem;
                   font-size: .85rem; color: var(--gris); margin-bottom: .6rem; }
  .bar { flex: 1; height: 8px; background: var(--bleu-clair); border-radius: 999px; overflow: hidden; }
  .bar i { display: block; height: 100%; background: var(--teal); width: 0; transition: width .2s ease; }
  .chart { display: flex; align-items: flex-end; gap: .6rem; padding: .4rem 0 0; }
  .fbar { flex: 1; display: flex; flex-direction: column; align-items: center; gap: .3rem; }
  .fbar-n { font-weight: 800; color: var(--bleu); font-size: .95rem; }
  .fbar-track { width: 100%; max-width: 72px; height: 110px; background: #eef1f8; border-radius: 8px;
                display: flex; align-items: flex-end; overflow: hidden; }
  .fbar-track i { display: block; width: 100%; background: #6f8fd0; border-radius: 8px 8px 0 0;
                  transition: height .25s ease; }
  .fbar.hot .fbar-n { color: var(--rouge); }
  .fbar.hot .fbar-track i { background: var(--rouge); }
  .fbar-l { font-size: .76rem; color: var(--gris); }
  .chart.hist { gap: .28rem; }
  .chart.hist .fbar { gap: .22rem; }
  .chart.hist .fbar-n { font-size: .74rem; }
  .chart.hist .fbar-track { height: 82px; max-width: none; border-radius: 5px; }
  .chart.hist .fbar-track i { border-radius: 5px 5px 0 0; }
  .chart.hist .fbar-l { font-size: .64rem; }
  .chart.hist .fbar.today .fbar-n { color: var(--vert); }
  .chart.hist .fbar.today .fbar-track i { background: var(--vert); }
  h2 { font-family: Georgia, "Times New Roman", serif; color: var(--bleu); font-size: 1.25rem; margin: 1.8rem 0 .6rem; }
  table.act { width: 100%; border-collapse: collapse; font-size: .88rem; }
  table.act td, table.act th { padding: .4rem .6rem; border-bottom: 1px solid var(--bordure); text-align: left; }
  table.act th { color: var(--bleu); font-size: .78rem; text-transform: uppercase; letter-spacing: .04em; }
  .score-ok { color: var(--vert); font-weight: 700; }
  .score-ko { color: #a3081f; font-weight: 700; }
  details.sync { background: #f8faff; border: 1px solid var(--bordure); border-radius: 12px; padding: .8rem 1rem; margin-top: 1rem; }
  details.sync summary { cursor: pointer; font-weight: 700; color: var(--bleu); font-size: .92rem; }
  details.sync input { font: inherit; font-size: .88rem; padding: .35rem .6rem; border: 1.5px solid #c9d6f2;
                       border-radius: 8px; width: 100%; margin: .35rem 0; }
  .note { font-size: .84rem; color: var(--gris); }
  .pform { display: grid; gap: .55rem; margin-top: .9rem; padding: 1rem; background: #f8faff;
           border: 1px solid var(--bordure); border-radius: 12px; }
  .pform[hidden], .padd[hidden] { display: none; }
  .pform label { display: grid; gap: .2rem; font-size: .82rem; font-weight: 700; color: var(--bleu); }
  .pform input, .pform textarea, .padd textarea { font: inherit; font-size: .9rem; font-weight: 400; color: var(--texte);
           padding: .4rem .6rem; border: 1.5px solid #c9d6f2; border-radius: 8px; width: 100%; background: #fff; }
  .pform .row { display: flex; gap: .5rem; flex-wrap: wrap; }
  .plesson { border: 1px solid var(--bordure); border-radius: 12px; padding: .8rem 1rem; margin-bottom: .7rem; }
  .pname { font-weight: 800; color: var(--bleu); font-size: 1.02rem; }
  .plink { font-size: .84rem; margin-left: .45rem; color: var(--teal); font-weight: 700; }
  .pmeta { font-size: .8rem; color: var(--gris); }
  .pnotes { font-size: .88rem; white-space: pre-line; margin-top: .3rem; color: #33415c; }
  .pactions { display: flex; flex-wrap: wrap; gap: .4rem; margin-top: .55rem; }
  .pactions .btn, .padd .btn { font-size: .8rem; padding: .28rem .85rem; }
  .padd { margin-top: .6rem; display: grid; gap: .4rem; }
  .pcards { margin-top: .5rem; font-size: .86rem; }
  .pcards summary { cursor: pointer; color: var(--bleu); font-weight: 700; font-size: .82rem; }
  .pcards ul { list-style: none; padding: 0; margin: .4rem 0 0; }
  .pcards li { display: flex; align-items: baseline; gap: .5rem; padding: .2rem 0; border-bottom: 1px dashed var(--bordure); }
  .pcards li span { flex: 1; }
  .pcards li button { background: none; border: none; color: #a3081f; cursor: pointer; font: inherit; font-weight: 700; }
  footer { max-width: 860px; margin: 0 auto; padding: 0 1.25rem 3rem; color: var(--gris); font-size: .85rem; }
  footer a { color: var(--bleu); }

  /* ---- Aventure theme (aligné sur parcours.html) ---- */
  :root { --bleu: #16357a; --bleu-clair: #e8eefb; --rouge: #e63946; --jaune: #ffc93c; --jaune-fonce: #b37800;
          --vert: #1e9e63; --teal: #0e7c72; --violet: #7c4dff; --encre: #1c2742; --texte: #1f2937;
          --gris: #5c6470; --fond: #f2f6ff; --carte: #ffffff; --creme: #fffaf0; --bordure: #d8e2f3;
          --round: ui-rounded, "SF Pro Rounded", "Arial Rounded MT Bold", "Hiragino Maru Gothic ProN", "Trebuchet MS", system-ui, sans-serif; }
  [hidden] { display: none !important; }
  body { background: var(--fond) radial-gradient(#d8e2f4 1.1px, transparent 1.3px); background-size: 22px 22px; color: var(--texte); }
  header { background: linear-gradient(135deg, #16357a 0%, #2453a6 52%, #3b7be0 100%); padding: 2.1rem 1.5rem 1.9rem; }
  header::before { content: ""; position: absolute; inset: 0; pointer-events: none;
                   background-image: radial-gradient(rgba(255,255,255,.17) 1.6px, transparent 1.8px);
                   background-size: 26px 26px; opacity: .75; }
  .head-inner { position: relative; z-index: 1; }
  .kicker { display: inline-block; font-family: var(--round); font-weight: 800; font-size: .68rem; letter-spacing: .1em;
            text-transform: uppercase; background: rgba(255,255,255,.14); border: 1.5px solid rgba(255,255,255,.28);
            border-radius: 999px; padding: .16rem .7rem; color: #fff; margin: 0 0 .7rem; }
  header h1 { font-family: var(--round); font-weight: 800; letter-spacing: -.01em; text-shadow: 0 2px 0 rgba(8,24,60,.25); }
  header p { color: #e3edff; }
  main { padding-top: 1.5rem; }
  .stats { gap: .6rem; margin-bottom: 1.2rem; }
  .stat { border: 2px solid var(--encre); border-radius: 14px; box-shadow: 0 3px 0 rgba(28,39,66,.14); padding: .6rem .7rem; background: #fff; }
  .stat:nth-child(1) { background: #fff7dc; }
  .stat:nth-child(2) { background: #eaf2ff; }
  .stat:nth-child(3) { background: #f3efff; }
  .stat:nth-child(4) { background: #e9f9f0; }
  .stat:nth-child(5) { background: #fff0ea; }
  .stat:nth-child(6) { background: #e9f7fb; }
  .stat .n { font-family: var(--round); font-weight: 800; color: var(--encre); font-size: 1.45rem; line-height: 1.15; }
  .stat .l { font-size: .66rem; font-weight: 800; letter-spacing: .05em; color: #4d5b73; }
  .chips { gap: .4rem; margin-bottom: 1rem; }
  .chip { border: 2px solid var(--encre); background: #fff; color: var(--encre); font-family: var(--round);
          font-size: .78rem; font-weight: 800; box-shadow: 0 3px 0 #c8d4ea;
          transition: transform .08s ease, box-shadow .08s ease, background .12s ease; }
  .chip:hover { background: #eef5ff; transform: translateY(-1px); }
  .chip.on { background: var(--bleu); color: #fff; border-color: var(--encre); box-shadow: 0 3px 0 #0b214f; transform: translateY(1px); }
  .chip.priv { border-style: dashed; }
  .review-tools { display: flex; align-items: flex-start; justify-content: space-between; gap: .6rem; flex-wrap: wrap; margin-bottom: 1rem; }
  .review-tools .chips { margin-bottom: 0; flex: 1 1 300px; }
  .autoplay-opt { display: inline-flex; align-items: center; gap: .45rem; cursor: pointer; user-select: none;
                  background: #fff; border: 2px solid var(--encre); border-radius: 12px; padding: .3rem .7rem;
                  font-family: var(--round); font-weight: 800; font-size: .76rem; color: var(--encre);
                  box-shadow: 0 3px 0 #c8d4ea; white-space: nowrap;
                  transition: transform .08s ease, box-shadow .08s ease, background .12s ease; }
  .autoplay-opt:hover { background: #eef5ff; transform: translateY(-1px); box-shadow: 0 4px 0 #c8d4ea; }
  .autoplay-opt:has(input:checked) { background: #fff6d6; box-shadow: 0 3px 0 #e3bf57; }
  .autoplay-opt input { width: 16px; height: 16px; accent-color: var(--bleu); cursor: pointer; margin: 0; }
  .autoplay-opt:focus-within { outline: 3px solid #5b8def; outline-offset: 2px; }
  .resume-banner { margin-bottom: 1rem; }
  .resume-link { display: flex; align-items: center; gap: .6rem; flex-wrap: wrap; background: #fff6d6;
    border: 2px solid var(--encre); border-radius: 16px; padding: .65rem .9rem; text-decoration: none;
    color: var(--encre); box-shadow: 0 4px 0 rgba(28,39,66,.14); transition: transform .1s ease, box-shadow .1s ease; }
  .resume-link:hover { transform: translateY(-2px); box-shadow: 0 6px 0 rgba(28,39,66,.16); }
  .resume-link .r-kicker { font-family: var(--round); font-size: .63rem; font-weight: 800; text-transform: uppercase;
    letter-spacing: .08em; background: var(--encre); color: #fff; border-radius: 999px; padding: .1rem .55rem; }
  .resume-link .r-txt { flex: 1; font-family: var(--round); font-weight: 800; font-size: .88rem; min-width: 180px; }
  .resume-link strong { font-family: var(--round); font-size: .8rem; color: var(--bleu); white-space: nowrap; }
  .ls-list { display: grid; gap: .35rem; }
  .ls-item { display: flex; align-items: center; gap: .6rem; flex-wrap: wrap; padding: .35rem .5rem;
    border: 1.5px solid var(--bordure); border-radius: 10px; background: #fbfdff; text-decoration: none; color: var(--encre); }
  .ls-item:hover { background: #eef5ff; border-color: #b9cdf0; }
  .ls-item b { font-family: var(--round); font-size: .8rem; flex: 1 1 180px; }
  .ls-state { font-family: var(--round); font-size: .64rem; font-weight: 800; border: 1.5px solid var(--encre);
    border-radius: 999px; padding: .05rem .45rem; background: #fff; color: #4d5b73; }
  .ls-item.doing .ls-state { background: #fff6d6; color: #5b4300; border-color: #e3bf57; }
  .ls-item.done .ls-state { background: #e7f8ee; color: #0e6a43; border-color: #1e9e63; }
  .ls-meta { font-size: .72rem; color: var(--gris); font-weight: 700; }
  .ls-bar { flex: 1 1 80px; height: 7px; border-radius: 999px; background: #edf1f8; border: 1.5px solid #d7e1f2;
    overflow: hidden; }
  .ls-bar i { display: block; height: 100%; background: repeating-linear-gradient(115deg, #ffd95a 0 8px, #ffc93c 8px 16px); }
  .quests-card { margin-bottom: 1rem; background: #fffdf5; }
  .quests-head { display: flex; align-items: center; justify-content: space-between; gap: .5rem; flex-wrap: wrap; margin-bottom: .4rem; }
  .quests-head h3 { font-family: var(--round); font-size: .74rem; text-transform: uppercase; letter-spacing: .08em; color: var(--encre); margin: 0; }
  .quests-list { display: grid; grid-template-columns: repeat(auto-fit, minmax(170px, 1fr)); gap: .45rem; }
  .quest { display: flex; align-items: center; gap: .5rem; padding: .42rem .55rem; border: 2px solid var(--bordure);
           border-radius: 12px; background: #fff; font-size: .78rem; }
  .quest .q-check { width: 24px; height: 24px; border-radius: 50%; border: 2px solid var(--encre); background: #fff;
                    display: grid; place-items: center; font-weight: 800; font-size: .72rem; flex: 0 0 auto; color: var(--gris); }
  .quest.done { background: #e7f8ee; border-color: #1e9e63; }
  .quest.done .q-check { background: #1e9e63; color: #fff; }
  .q-body { min-width: 0; flex: 1; }
  .q-label { font-family: var(--round); font-weight: 800; color: var(--encre); line-height: 1.25; }
  .q-meta { font-size: .66rem; color: var(--gris); font-weight: 700; margin-top: .12rem; }
  .q-bar { height: 6px; border-radius: 999px; background: #edf1f8; border: 1.5px solid #d7e1f2; overflow: hidden; margin-top: .2rem; }
  .q-bar i { display: block; height: 100%; background: repeating-linear-gradient(115deg, #ffd95a 0 8px, #ffc93c 8px 16px); }
  .quests-week { margin: .55rem 0 0; font-size: .75rem; font-weight: 700; color: var(--gris);
                 display: flex; align-items: center; gap: .5rem; flex-wrap: wrap; }
  .quests-week b { color: var(--encre); }
  .quests-week-bar { flex: 1 1 80px; height: 7px; border-radius: 999px; background: #edf1f8; border: 1.5px solid #d7e1f2; overflow: hidden; }
  .quests-week-bar i { display: block; height: 100%; background: repeating-linear-gradient(115deg, #ffd95a 0 8px, #ffc93c 8px 16px); }
  .card { background: #fff; border: 2px solid var(--encre); border-radius: 18px; box-shadow: 0 5px 0 rgba(28,39,66,.13); padding: 1.15rem 1.2rem 1.15rem; }
  #review { background: var(--creme); }
  .card .tag { display: inline-block; font-family: var(--round); font-size: .66rem; font-weight: 800; color: var(--bleu);
               background: #e8f0ff; border: 1.5px solid #bfd2f5; border-radius: 999px; padding: .06rem .55rem; margin-bottom: .6rem; }
  .progress-line { font-size: .8rem; font-weight: 700; color: #4d5b73; }
  .bar { height: 12px; background: #edf1f8; border: 2px solid var(--encre); border-radius: 999px; }
  .bar i { border-radius: 999px; background: repeating-linear-gradient(115deg, #ffd95a 0 10px, #ffc93c 10px 20px); }
  .front { font-family: var(--round); font-weight: 800; color: var(--encre); font-size: 1.65rem; }
  .front.gram { font-size: 1.18rem; line-height: 1.4; }
  .hint { color: var(--gris); font-weight: 600; }
  .back { border-top: 2px dashed var(--bordure); }
  .back .term { font-family: var(--round); color: #0e6a43; font-weight: 800; }
  .back.gram .term { color: var(--bleu); }
  .back .expl { color: #33415c; }
  .btn { font-family: var(--round); font-weight: 800; background: var(--jaune); color: var(--encre);
         border: 2px solid var(--encre); border-radius: 12px; padding: .45rem 1rem;
         box-shadow: 0 4px 0 var(--jaune-fonce); transition: transform .08s ease, box-shadow .08s ease, background .12s ease; }
  .btn:hover { background: #ffd75e; transform: translateY(-1px); box-shadow: 0 5px 0 var(--jaune-fonce); }
  .btn:active { transform: translateY(3px); box-shadow: 0 1px 0 var(--jaune-fonce); }
  .btn.ghost { background: #fff; color: var(--bleu); border-color: var(--encre); box-shadow: 0 4px 0 #bfd0ea; }
  .btn.ghost:hover { background: #f1f6ff; box-shadow: 0 5px 0 #bfd0ea; }
  .btn.ghost:active { box-shadow: 0 1px 0 #bfd0ea; }
  .btn.danger { background: #fff0f0; color: #a3081f; border-color: var(--encre); box-shadow: 0 4px 0 #f0b4bb; }
  .btn.danger:hover { background: #ffe5e8; box-shadow: 0 5px 0 #f0b4bb; }
  .btn.danger:active { box-shadow: 0 1px 0 #f0b4bb; }
  .play { border: 2px solid var(--encre); background: #fff; color: var(--bleu); font-family: var(--round);
          font-weight: 800; box-shadow: 0 3px 0 #c8d4ea; transition: transform .08s ease, box-shadow .08s ease, background .12s ease; }
  .play:hover { background: #eef5ff; transform: translateY(-1px); box-shadow: 0 4px 0 #c8d4ea; }
  .grade { gap: .55rem; }
  .grade button { border: 2px solid var(--encre); border-radius: 14px; box-shadow: 0 4px 0 rgba(28,39,66,.3);
                  font-family: var(--round); font-weight: 800; color: #fff;
                  transition: transform .08s ease, box-shadow .08s ease, filter .12s ease; }
  .grade button:hover { transform: translateY(-1px); box-shadow: 0 5px 0 rgba(28,39,66,.3); filter: brightness(1.06); }
  .grade button:active { transform: translateY(3px); box-shadow: 0 1px 0 rgba(28,39,66,.3); }
  .g0 { background: #d84a3f; } .g0:hover { background: #c73d33; }
  .g1 { background: #e08a2e; } .g1:hover { background: #cf7b20; }
  .g2 { background: #2f9e68; } .g2:hover { background: #278a5a; }
  .g3 { background: #3478c9; } .g3:hover { background: #2a6ab6; }
  .keys { color: #66738a; font-weight: 600; }
  .remove-row .btn { font-size: .76rem; padding: .28rem .85rem; }
  h2 { font-family: var(--round); font-weight: 800; color: var(--encre); display: flex; align-items: center; gap: .5rem; }
  h2::before { content: ""; width: 10px; height: 10px; border-radius: 3px; background: var(--jaune);
               border: 2px solid var(--encre); transform: rotate(45deg); flex: 0 0 auto; }
  table.act th { font-family: var(--round); border-bottom: 2px solid var(--encre); color: var(--bleu); }
  table.act td { border-bottom: 1.5px dashed var(--bordure); }
  details.sync { background: #f3f8ff; border: 2px solid var(--encre); border-radius: 14px; box-shadow: 0 3px 0 rgba(28,39,66,.1); margin-top: 1rem; }
  details.sync summary { font-family: var(--round); color: var(--encre); font-weight: 800; }
  .note { color: var(--gris); }
  .pform { background: var(--creme); border: 2px solid var(--encre); border-radius: 14px; }
  .pform label { font-family: var(--round); color: var(--encre); font-weight: 800; }
  .pform input, .pform textarea, .padd textarea { border: 2px solid #b9c9e6; border-radius: 10px; background: #fff; }
  .pform input:focus, .pform textarea:focus, .padd textarea:focus { outline: 3px solid #5b8def; outline-offset: 2px; }
  .plesson { border: 2px solid var(--bordure); border-radius: 14px; background: #fbfdff; box-shadow: 0 2px 0 #e5ecf7; padding: .8rem 1rem; }
  .pname { font-family: var(--round); color: var(--encre); font-weight: 800; }
  .plink { color: #0e6a43; }
  .pcards li { border-bottom: 1.5px dashed var(--bordure); }
  .pcards summary { font-family: var(--round); color: var(--bleu); font-weight: 800; }
  .fbar-n { font-family: var(--round); font-weight: 800; color: var(--encre); }
  .fbar-track { border: 2px solid var(--encre); background: #fff; border-radius: 10px; box-shadow: inset 0 -2px 0 #eef2fa; overflow: hidden; }
  .fbar-track i { background: linear-gradient(180deg, #9db9ff, #6f8fd0); border-radius: 6px 6px 0 0; }
  .fbar.hot .fbar-track i { background: linear-gradient(180deg, #ff8a7f, #e63946); }
  .fbar-l { font-family: var(--round); font-weight: 700; color: #55627a; }
  .chart.hist .fbar-track { border-radius: 8px; }
  .chart.hist .fbar-track i { border-radius: 4px 4px 0 0; }
  .chart.hist .fbar.today .fbar-track i { background: linear-gradient(180deg, #86e0b6, #2f9e68); }
  .empty { color: var(--gris); }
  a:focus-visible, button:focus-visible, input:focus-visible, textarea:focus-visible, summary:focus-visible { outline: 3px solid #5b8def; outline-offset: 2px; }
  @media (prefers-reduced-motion: reduce) { *, *::before, *::after { transition-duration: .01ms !important; animation-duration: .01ms !important; } }
</style>
</head>
<body>
<header>
  <div class="head-inner">
    <p class="kicker">Français avec un tuteur · Révisions</p>
    <h1>Mes progrès</h1>
    <p>Vos mots et expressions passent en révision espacée : chaque carte revient juste avant que vous ne l'oubliez.
    Vos données restent dans ce navigateur (et peuvent se synchroniser, ci-dessous). <a href="index.html">← Toutes les leçons</a> · <a href="parcours.html">Parcours A1 → C2</a></p>
  </div>
</header>
<main>
  <div class="stats" id="stats"></div>
  <div id="resume" class="resume-banner" hidden></div>

  <div class="card quests-card" id="quests-card">
    <div class="quests-head"><h3>Quêtes du jour</h3><span class="note" id="quest-streak"></span></div>
    <div class="quests-list" id="quests"></div>
    <p class="quests-week" id="quests-week"></p>
  </div>

  <div class="review-tools">
    <div class="chips" id="filters"></div>
    <label class="autoplay-opt" title="Jouer automatiquement l’audio de la carte quand la réponse est affichée">
      <input type="checkbox" id="autoplay" role="switch">
      <span>Lecture auto à l’affichage</span>
    </label>
  </div>

  <div class="card" id="review">
    <div class="progress-line"><span id="qcount"></span><span style="flex:1"></span><span id="qnext"></span></div>
    <div class="bar"><i id="qbar"></i></div>
    <div id="qbody"></div>
  </div>

  <h2>Parcours des leçons</h2>
  <div class="card" id="lesson-status"></div>

  <h2>Mes leçons privées</h2>
  <div class="card" id="priv">
    <p class="note" style="margin-top:0;">Vos cours particuliers (tuteur, visio…) : donnez-leur un nom et un lien
    (visio, document partagé, enregistrement), puis ajoutez les mots vus en cours — ils rejoignent vos révisions,
    ont leur propre filtre et se synchronisent avec votre compte.</p>
    <div id="priv-list"></div>
    <button class="btn" id="priv-new" type="button">+ Nouvelle leçon privée</button>
    <form id="priv-form" class="pform" hidden>
      <input type="hidden" id="pf-id">
      <label>Nom de la leçon *
        <input id="pf-name" required maxlength="120" placeholder="ex. Cours avec Marie — le subjonctif" autocomplete="off"></label>
      <label>Lien (visio, document, enregistrement…)
        <input id="pf-url" inputmode="url" placeholder="https://…" autocomplete="off"></label>
      <label>Date
        <input id="pf-date" type="date"></label>
      <label>Notes
        <textarea id="pf-notes" rows="2" maxlength="2000" placeholder="Sujets abordés, devoirs…"></textarea></label>
      <div class="row">
        <button class="btn" type="submit" id="pf-save">Enregistrer</button>
        <button class="btn ghost" type="button" id="pf-cancel">Annuler</button>
        <span class="note" id="pf-msg"></span>
      </div>
    </form>
  </div>

  <h2>À venir</h2>
  <div class="card">
    <div class="chart" id="forecast"></div>
    <p class="note">Cartes dues dans chaque période — les retards comptent dans « Auj. ».</p>
  </div>

  <h2>Historique</h2>
  <div class="card">
    <div class="chart hist" id="history"></div>
    <p class="note">Révisions notées par jour (14 derniers jours) — le filtre de leçon s'applique.</p>
  </div>

  <h2>Activité récente</h2>
  <div class="card"><table class="act" id="activity"><tbody></tbody></table></div>

  <h2>Sauvegarde</h2>
  <div class="card">
    <p class="note">Exportez régulièrement votre fichier de progrès (il est petit) : c'est votre sauvegarde entre appareils.</p>
    <button class="btn" id="export">Exporter mes progrès (.json)</button>
    <label class="btn ghost" style="display:inline-block;margin-left:.5rem;">Importer…
      <input type="file" id="import" accept="application/json" style="display:none;">
    </label>
    <span id="backup-msg" class="note"></span>
    <button class="btn danger" id="reset" style="margin-left:.5rem;">Réinitialiser</button>
    <details class="sync" id="sync">
      <summary>Synchronisation multi-appareils — Compte Google</summary>
      <p class="note">Connectez-vous avec Google : vos progrès sont liés à votre compte et vous suivent sur tous vos appareils
      (nécessite le Worker Cloudflare connecté, voir <code>cloudflare/README.md</code>).</p>
      <p class="note" id="sync-note" style="display:none;"></p>
      <div id="sync-out" style="display:none;">
        <div id="gsi-btn"></div>
      </div>
      <div id="sync-in" style="display:none;">
        <p class="note" style="margin:.2rem 0 .6rem;"><img id="sync-avatar" alt="" style="display:none;width:22px;height:22px;border-radius:50%;vertical-align:-6px;margin-right:.35rem;border:1px solid var(--bordure);">Connecté : <b id="sync-email"></b><br><span id="sync-last"></span></p>
        <button class="btn ghost" id="sync-off">Se déconnecter</button>
      </div>
      <span id="sync-msg" class="note"></span>
    </details>
    <script>if (location.hash === '#sync') document.getElementById('sync').open = true;</script>
  </div>
</main>
<footer>Progrès stockés localement (localStorage) par <code>srs.js</code> — composant partagé, réutilisé sur chaque page de leçon.</footer>

<script id="deck" type="application/json">{deck}</script>
<script src="config.js"></script>
<script src="srs.js"></script>
<script>
(function () {
  var DECK = JSON.parse(document.getElementById('deck').textContent);
  var GRADES = ['Encore', 'Difficile', 'Bien', 'Facile'];
  var DAY = 86400000;
  var AUTOPLAY_KEY = 'fr-review-autoplay';
  var lessonFilter = '';
  var doc = SRS.load();

  function catalogOf(lessonFile) {
    return DECK.items.filter(function (it) { return it.l === lessonFile; })
      .map(function (it) { return { key: it.k || it.t, type: it.ty, term: it.t, gloss: it.g, example: it.e, audio: it.a, level: it.lv }; });
  }
  function addLessonToDeck(lessonFile) {
    return SRS.registerItems(doc, lessonFile, catalogOf(lessonFile));
  }

  function onSync(d, err, changed) {
    if (d) doc = d;
    if (changed) {
      if (pos === 0) buildQueue();
      renderAll();
    }
    if (err === 'auth') {
      SRS.clearSession();
      document.getElementById('sync-msg').textContent = 'Session expirée — reconnectez-vous.';
    }
    renderAccount();
  }
  SRS.syncNow(onSync);
  window.addEventListener('focus', function () { SRS.syncNow(onSync); });

  var queue = [];
  var pos = 0;
  var done = 0;
  var flipped = false;

  function itemsMatching() {
    return SRS.dueItems(doc, lessonFilter || null);
  }

  function buildQueue() {
    queue = itemsMatching();
    pos = 0;
    done = 0;
    flipped = false;
  }

  function renderStats() {
    var s = SRS.stats(doc, lessonFilter || null);
    var st = SRS.streak(doc);
    var el = document.getElementById('stats');
    el.innerHTML = '';
    [['À réviser', s.due], ['Nouveaux', s.fresh], ['En cours', s.learning],
     ['Acquis', s.known], ['Révisions', s.reviews], ['Série (jours)', st]]
      .forEach(function (p) {
        var d = document.createElement('div');
        d.className = 'stat';
        d.innerHTML = '<div class="n">' + p[1] + '</div><div class="l">' + p[0] + '</div>';
        el.appendChild(d);
      });
  }

  function lessonTitle(f) {
    for (var i = 0; i < DECK.lessons.length; i++) if (DECK.lessons[i].f === f) return DECK.lessons[i].t;
    if (SRS.isPrivLesson(f)) {
      var L = (doc.priv || {})[f.slice(SRS.privLessonId('').length)];
      return L && !L.deleted ? L.name : 'Leçon privée';
    }
    return String(f || '').replace('lecon-', '').replace('.html', '');
  }

  function renderFilters() {
    var el = document.getElementById('filters');
    el.innerHTML = '';
    var privs = SRS.privateLessons(doc);
    if (SRS.isPrivLesson(lessonFilter) && !privs.some(function (L) { return SRS.privLessonId(L.id) === lessonFilter; })) {
      lessonFilter = '';
    }
    var opts = [{ f: '', t: 'Toutes les leçons' }].concat(DECK.lessons.map(function (L) { return { f: L.f, t: L.t }; }))
      .concat(privs.map(function (L) { return { f: SRS.privLessonId(L.id), t: L.name, p: true }; }));
    opts.forEach(function (o) {
      var b = document.createElement('button');
      b.className = 'chip' + (o.p ? ' priv' : '') + (lessonFilter === o.f ? ' on' : '');
      if (o.p) b.title = 'Leçon privée';
      b.textContent = o.t;
      b.addEventListener('click', function () {
        lessonFilter = o.f;
        buildQueue();
        renderAll();
      });
      el.appendChild(b);
    });
  }

  function fmtIvl(ms) {
    if (ms < 0) ms = 0;
    var min = Math.round(ms / 60000);
    if (min < 60) return min + ' min';
    var h = Math.round(ms / 3600000);
    if (h < 24) return h + ' h';
    return Math.round(ms / DAY) + ' j';
  }

  function previewIvl(item, g) {
    var c = {};
    for (var k in item) c[k] = item[k];
    SRS.grade(c, g);
    return fmtIvl(c.due - Date.now());
  }

  function renderForecast() {
    var el = document.getElementById('forecast');
    var eod = new Date();
    eod.setHours(23, 59, 59, 999);
    var bounds = [
      ['Auj.', eod.getTime(), 0],
      ['Demain', eod.getTime() + DAY, 0],
      ['2-3 j', eod.getTime() + 3 * DAY, 0],
      ['4-7 j', eod.getTime() + 7 * DAY, 0],
      ['+7 j', Infinity, 0]
    ];
    Object.keys(doc.items).forEach(function (k) {
      var it = doc.items[k];
      if (lessonFilter && it.meta && it.meta.lesson !== lessonFilter) return;
      for (var i = 0; i < bounds.length; i++) {
        if (it.due <= bounds[i][1]) { bounds[i][2]++; break; }
      }
    });
    var max = 1;
    bounds.forEach(function (b) { if (b[2] > max) max = b[2]; });
    el.innerHTML = '';
    bounds.forEach(function (b, i) {
      var d = document.createElement('div');
      d.className = 'fbar' + (i === 0 && b[2] > 0 ? ' hot' : '');
      var pct = b[2] ? Math.max(6, Math.round(100 * b[2] / max)) : 0;
      d.innerHTML = '<div class="fbar-n">' + b[2] + '</div>'
        + '<div class="fbar-track"><i style="height:' + pct + '%"></i></div>'
        + '<div class="fbar-l">' + b[0] + '</div>';
      el.appendChild(d);
    });
  }

  function dateKey(d) {
    return d.getFullYear() + '-' + d.getMonth() + '-' + d.getDate();
  }

  function renderHistory() {
    var el = document.getElementById('history');
    var DAYS = 14;
    var nowD = new Date();
    var buckets = [];
    var idx = {};
    for (var i = DAYS - 1; i >= 0; i--) {
      var d = new Date(nowD.getFullYear(), nowD.getMonth(), nowD.getDate() - i);
      idx[dateKey(d)] = buckets.length;
      buckets.push({ d: d, label: i === 0 ? 'Auj.' : String(d.getDate()), count: 0 });
    }
    var since = buckets[0].d.getTime();
    doc.activity.forEach(function (e) {
      if (e.k !== 'rev' || !e.t || e.t < since) return;
      if (lessonFilter && e.lesson !== lessonFilter) return;
      var i = idx[dateKey(new Date(e.t))];
      if (i != null) buckets[i].count++;
    });
    var max = 1;
    buckets.forEach(function (b) { if (b.count > max) max = b.count; });
    el.innerHTML = '';
    buckets.forEach(function (b, i) {
      var w = document.createElement('div');
      w.className = 'fbar' + (i === buckets.length - 1 ? ' today' : '');
      w.title = b.d.toLocaleDateString('fr-FR', { weekday: 'long', day: 'numeric', month: 'long' })
        + ' : ' + b.count + ' révision(s)';
      var pct = b.count ? Math.max(5, Math.round(100 * b.count / max)) : 0;
      w.innerHTML = '<div class="fbar-n">' + b.count + '</div>'
        + '<div class="fbar-track"><i style="height:' + pct + '%"></i></div>'
        + '<div class="fbar-l">' + b.label + '</div>';
      el.appendChild(w);
    });
  }

  var audioEl = null;
  function playAudio(path) {
    if (!path) return;
    try {
      if (audioEl) audioEl.pause();
      audioEl = new Audio(path);
      var pr = audioEl.play();
      if (pr && pr.catch) pr.catch(function () {});
    } catch (e) {}
  }
  function autoplayOn() {
    try { return localStorage.getItem(AUTOPLAY_KEY) === '1'; } catch (e) { return false; }
  }
  function autoplayCurrent() {
    if (!autoplayOn()) return;
    var key = queue[pos];
    if (!key || !doc.items[key] || !doc.items[key].meta) return;
    var m = doc.items[key].meta;
    if (m.audio) playAudio(m.audio);
  }

  function renderCard() {
    var body = document.getElementById('qbody');
    var count = document.getElementById('qcount');
    var bar = document.getElementById('qbar');
    var next = document.getElementById('qnext');
    if (!queue.length) {
      var deckSize = Object.keys(doc.items).length;
      if (deckSize === 0) {
        body.innerHTML = '<div class="empty">Votre paquet est vide.<br>'
          + 'Ouvrez une leçon et ajoutez des mots : bouton <b>« + Ajouter ces N ... »</b> au-dessus d’un tableau,'
          + ' ou cliquez simplement le haut-parleur d’un mot écouté.'
          + '<br><br><button class="btn" id="add-all">Ou ajouter tout le catalogue (' + DECK.items.length + ' cartes)</button></div>';
        var ab = document.getElementById('add-all');
        if (ab) {
          ab.addEventListener('click', function () {
            DECK.lessons.forEach(function (L) { addLessonToDeck(L.f); });
            SRS.save(doc);
            buildQueue();
            renderAll();
          });
        }
      } else {
        body.innerHTML = '<div class="empty">Rien à réviser pour le moment — revenez plus tard !</div>';
      }
      count.textContent = '';
      bar.style.width = '100%';
      next.textContent = '';
      return;
    }
    while (pos < queue.length && !doc.items[queue[pos]]) pos++;
    if (pos >= queue.length) {
      body.innerHTML = '<div class="empty">Session terminée : ' + done + ' carte(s) révisée(s). Bravo !</div>';
      count.textContent = done + ' / ' + queue.length;
      bar.style.width = '100%';
      next.textContent = '';
      return;
    }
    var item = doc.items[queue[pos]];
    var m = item.meta;
    count.textContent = (pos + 1) + ' / ' + queue.length;
    bar.style.width = (100 * pos / queue.length) + '%';
    next.textContent = '';
    body.innerHTML = '';
    var tag = document.createElement('div');
    tag.className = 'tag';
    tag.textContent = [lessonTitle(m.lesson), m.type, m.level ? String(m.level).toUpperCase() : '']
      .filter(Boolean).join(' · ');
    body.appendChild(tag);
    var front = document.createElement('div');
    front.className = 'front' + (m.type === 'grammaire' ? ' gram' : '');
    front.textContent = m.gloss || m.term;
    front.title = 'Cliquer pour afficher la réponse';
    front.addEventListener('click', function () { flip(); });
    body.appendChild(front);
    var hint = document.createElement('div');
    hint.className = 'hint';
    hint.textContent = m.type === 'grammaire' ? 'Rappelez-vous la règle et les exemples'
      : (m.type === 'expression' ? 'Retrouvez l’expression en français' : 'Dites ce mot en français');
    body.appendChild(hint);
    var back = document.createElement('div');
    back.className = 'back' + (m.type === 'grammaire' ? ' gram' : '');
    var term = document.createElement('div');
    term.className = 'term';
    term.textContent = m.term;
    back.appendChild(term);
    if (m.example) {
      var ex = document.createElement('div');
      ex.className = m.type === 'grammaire' ? 'expl' : 'ex';
      ex.textContent = m.example;
      back.appendChild(ex);
    }
    if (m.audio) {
      var pb = document.createElement('button');
      pb.className = 'play';
      pb.textContent = 'Écouter';
      pb.addEventListener('click', function () { playAudio(m.audio); });
      back.appendChild(pb);
    }
    body.appendChild(back);
    var reveal = document.createElement('div');
    reveal.className = 'reveal';
    var rv = document.createElement('button');
    rv.className = 'btn';
    rv.textContent = 'Afficher la réponse (espace)';
    rv.addEventListener('click', function () { flip(); });
    reveal.appendChild(rv);
    body.appendChild(reveal);
    var grade = document.createElement('div');
    grade.className = 'grade';
    GRADES.forEach(function (g, i) {
      var b = document.createElement('button');
      b.className = 'g' + i;
      b.title = 'Touche ' + (i + 1);
      b.innerHTML = '<b>' + g + '</b><span class="ivl">' + previewIvl(item, i) + '</span>';
      b.addEventListener('click', function () { doGrade(i); });
      grade.appendChild(b);
    });
    body.appendChild(grade);
    var keys = document.createElement('div');
    keys.className = 'keys';
    keys.textContent = 'raccourcis : espace = afficher · 1-4 = noter · R = écouter';
    body.appendChild(keys);
    var rmRow = document.createElement('div');
    rmRow.className = 'remove-row';
    rmRow.style.display = 'none';
    var rmBtn = document.createElement('button');
    rmBtn.type = 'button';
    rmBtn.className = 'btn danger';
    rmBtn.textContent = 'Retirer du paquet';
    rmBtn.title = 'Retirer cette carte de vos révisions (ré-ajoutable depuis la leçon)';
    rmBtn.addEventListener('click', function () {
      if (!window.confirm('Retirer « ' + m.term + ' » du paquet ? (ré-ajoutable depuis la leçon)')) return;
      SRS.removeItem(doc, queue[pos]);
      SRS.save(doc);
      pos++;
      flipped = false;
      renderStats();
      renderCard();
      renderForecast();
    });
    rmRow.appendChild(rmBtn);
    body.appendChild(rmRow);
    if (flipped) showBack(true);
  }

  function showBack(noAuto) {
    var was = flipped;
    flipped = true;
    var back = document.querySelector('#qbody .back');
    var grade = document.querySelector('#qbody .grade');
    var reveal = document.querySelector('#qbody .reveal');
    var rmRow = document.querySelector('#qbody .remove-row');
    if (back) back.style.display = 'block';
    if (grade) grade.style.display = 'flex';
    if (rmRow) rmRow.style.display = 'block';
    if (reveal) reveal.style.display = 'none';
    if (!was && !noAuto) autoplayCurrent();
  }

  function flip() { showBack(); }

  function doGrade(g) {
    var key = queue[pos];
    if (!key) return;
    SRS.grade(doc.items[key], g);
    SRS.recordActivity(doc, { k: 'rev', lesson: doc.items[key].meta.lesson, term: doc.items[key].meta.term, g: g });
    SRS.save(doc);
    pos++;
    flipped = false;
    renderStats();
    renderCard();
    renderForecast();
    renderHistory();
    renderQuests();
  }

  function renderActivity() {
    var tb = document.querySelector('#activity tbody');
    tb.innerHTML = '';
    var acts = doc.activity.slice(-400).reverse().filter(function (e) { return e.k === 'exo'; }).slice(0, 15);
    if (!acts.length) {
      tb.innerHTML = '<tr><td class="note">Aucune activité pour le moment — faites un exercice dans une leçon !</td></tr>';
      return;
    }
    acts.forEach(function (e) {
      var tr = document.createElement('tr');
      var d = new Date(e.t);
      var cls = e.score === e.total ? 'score-ok' : 'score-ko';
      tr.innerHTML = '<td>' + d.toLocaleDateString('fr-FR', { day: '2-digit', month: 'short' })
        + ' ' + d.toLocaleTimeString('fr-FR', { hour: '2-digit', minute: '2-digit' }) + '</td>'
        + '<td>' + (e.lesson || '').replace('lecon-', '').replace('.html', '') + '</td>'
        + '<td>' + (e.id || '') + '</td>'
        + '<td class="' + cls + '">' + e.score + '/' + e.total + '</td>';
      tb.appendChild(tr);
    });
  }

  function renderAccount() {
    var c = SRS.config();
    var s = SRS.session();
    var note = document.getElementById('sync-note');
    var out = document.getElementById('sync-out');
    var inn = document.getElementById('sync-in');
    var configured = !!(c.url && c.clientId);
    if (!configured) {
      note.textContent = 'Synchronisation non configurée — renseignez workerUrl et googleClientId dans config.js (voir cloudflare/README.md). Vos progrès restent sur cet appareil.';
      note.style.display = '';
      out.style.display = 'none';
      inn.style.display = 'none';
      return { configured: false, valid: false };
    }
    note.style.display = 'none';
    var valid = !!(s && (!s.exp || s.exp * 1000 > Date.now()));
    if (valid) {
      document.getElementById('sync-email').textContent = s.email || s.sub;
      var av = document.getElementById('sync-avatar');
      var pic = s.picture || (SRS.decodeJwt(s.idToken) || {}).picture || '';
      if (pic) { av.src = pic; av.style.display = ''; } else { av.removeAttribute('src'); av.style.display = 'none'; }
      av.onerror = function () { av.style.display = 'none'; };
      var t = SRS.lastSync();
      document.getElementById('sync-last').textContent = t
        ? 'Dernière synchro : ' + new Date(t).toLocaleString('fr-FR', { day: '2-digit', month: 'short', hour: '2-digit', minute: '2-digit' })
        : 'Aucune synchro réussie pour le moment.';
      out.style.display = 'none';
      inn.style.display = '';
    } else {
      out.style.display = '';
      inn.style.display = 'none';
    }
    return { configured: true, valid: valid };
  }

  function loadGis(cb) {
    if (typeof google !== 'undefined' && google.accounts && google.accounts.id) { cb(); return; }
    var s = document.createElement('script');
    s.src = 'https://accounts.google.com/gsi/client';
    s.async = true;
    s.defer = true;
    s.onload = cb;
    s.onerror = function () {
      var n = document.getElementById('sync-note');
      n.textContent = 'Connexion Google indisponible (script bloqué ?).';
      n.style.display = '';
    };
    document.head.appendChild(s);
  }

  function onCredential(resp) {
    if (!resp || !resp.credential) return;
    SRS.setSession(resp.credential);
    document.getElementById('sync-msg').textContent = '';
    renderAccount();
    SRS.syncNow(onSync);
  }

  function initGoogle() {
    var st = renderAccount();
    if (!st.configured) return;
    loadGis(function () {
      google.accounts.id.initialize({
        client_id: SRS.config().clientId,
        callback: onCredential,
        auto_select: false
      });
      google.accounts.id.renderButton(document.getElementById('gsi-btn'), {
        theme: 'outline', size: 'large', text: 'signin_with', locale: 'fr', shape: 'pill'
      });
    });
  }

  // ---- Leçons privées --------------------------------------------------
  var privDrafts = {};
  var privOpen = {};

  function fmtDate(iso) {
    if (!iso) return '';
    var p = iso.split('-');
    var d = new Date(+p[0], +p[1] - 1, +p[2]);
    return d.toLocaleDateString('fr-FR', { day: 'numeric', month: 'short', year: 'numeric' });
  }

  function el(tag, cls, text) {
    var e = document.createElement(tag);
    if (cls) e.className = cls;
    if (text != null) e.textContent = text;
    return e;
  }

  function smallBtn(label, cls, fn) {
    var b = el('button', 'btn' + (cls ? ' ' + cls : ''), label);
    b.type = 'button';
    b.addEventListener('click', fn);
    return b;
  }

  function cardsAdded(fresh) {
    if (pos >= queue.length) buildQueue();
    else queue = queue.concat(SRS.dueItems(doc, lessonFilter || null).filter(function (k) { return queue.indexOf(k) < 0; }));
    renderAll();
    return fresh;
  }

  function renderPriv() {
    var list = document.getElementById('priv-list');
    list.innerHTML = '';
    var t = Date.now();
    SRS.privateLessons(doc).forEach(function (L) {
      var lid = SRS.privLessonId(L.id);
      var keys = SRS.privateCards(doc, L.id);
      var due = keys.filter(function (k) { return doc.items[k].due <= t; }).length;
      var box = el('div', 'plesson');
      box.setAttribute('data-id', L.id);
      var head = el('div', 'ph');
      head.appendChild(el('span', 'pname', L.name));
      if (L.url) {
        var a = el('a', 'plink', 'Ouvrir le lien ↗');
        a.href = L.url;
        a.target = '_blank';
        a.rel = 'noopener noreferrer';
        a.title = L.url;
        head.appendChild(a);
      }
      box.appendChild(head);
      box.appendChild(el('div', 'pmeta', [fmtDate(L.date), keys.length + ' carte(s)', due + ' à réviser']
        .filter(Boolean).join(' · ')));
      if (L.notes) box.appendChild(el('div', 'pnotes', L.notes));

      var acts = el('div', 'pactions');
      var rv = smallBtn('Réviser (' + due + ')', '', function () {
        lessonFilter = lid;
        buildQueue();
        renderAll();
        var r = document.getElementById('review');
        if (r.scrollIntoView) r.scrollIntoView({ behavior: 'smooth', block: 'start' });
      });
      rv.className += ' p-review';
      rv.disabled = !due;
      acts.appendChild(rv);
      acts.appendChild(smallBtn('+ Ajouter des cartes', 'ghost p-add', function () {
        privOpen[L.id] = !privOpen[L.id];
        renderPriv();
        var ta = document.querySelector('.plesson[data-id="' + L.id + '"] textarea');
        if (ta) ta.focus();
      }));
      acts.appendChild(smallBtn('Modifier', 'ghost p-edit', function () { openForm(L); }));
      acts.appendChild(smallBtn('Supprimer', 'danger p-del', function () {
        if (!window.confirm('Supprimer la leçon « ' + L.name + ' » et ses ' + keys.length + ' carte(s) ?')) return;
        SRS.deletePrivateLesson(doc, L.id);
        if (lessonFilter === lid) lessonFilter = '';
        SRS.save(doc);
        buildQueue();
        renderAll();
      }));
      box.appendChild(acts);

      var add = el('div', 'padd');
      add.hidden = !privOpen[L.id];
      var ta = document.createElement('textarea');
      ta.rows = 4;
      ta.placeholder = 'Une carte par ligne :  français = traduction  (= exemple, facultatif)'
        + String.fromCharCode(10) + 'ex. donner un coup de main = to lend a hand = Tu peux me donner un coup de main ?';
      ta.value = privDrafts[L.id] || '';
      ta.addEventListener('input', function () { privDrafts[L.id] = ta.value; });
      add.appendChild(ta);
      var row = el('div', 'pactions');
      var msg = el('span', 'note');
      row.appendChild(smallBtn('Ajouter à mes révisions', 'p-add-ok', function () {
        var cards = SRS.parseCardLines(ta.value);
        if (!cards.length) { msg.textContent = 'Écrivez au moins une ligne « français = traduction ».'; return; }
        var n = SRS.addPrivateCards(doc, L.id, cards);
        SRS.save(doc);
        privDrafts[L.id] = '';
        privOpen[L.id] = false;
        cardsAdded(n);
      }));
      row.appendChild(smallBtn('Fermer', 'ghost', function () { privOpen[L.id] = false; renderPriv(); }));
      row.appendChild(msg);
      add.appendChild(row);
      box.appendChild(add);

      if (keys.length) {
        var det = el('details', 'pcards');
        det.appendChild(el('summary', '', 'Voir les cartes (' + keys.length + ')'));
        var ul = el('ul');
        keys.sort(function (x, y) { return String(doc.items[x].meta.term).localeCompare(String(doc.items[y].meta.term), 'fr'); })
          .forEach(function (k) {
            var m = doc.items[k].meta;
            var li = el('li');
            li.appendChild(el('span', '', m.term + (m.gloss ? ' — ' + m.gloss : '')));
            var x = el('button', '', '×');
            x.type = 'button';
            x.title = 'Retirer cette carte';
            x.addEventListener('click', function () {
              SRS.removeItem(doc, k);
              SRS.save(doc);
              buildQueue();
              renderAll();
              var d2 = document.querySelector('.plesson[data-id="' + L.id + '"] details');
              if (d2) d2.open = true;
            });
            li.appendChild(x);
            ul.appendChild(li);
          });
        det.appendChild(ul);
        box.appendChild(det);
      }
      list.appendChild(box);
    });
  }

  var pform = document.getElementById('priv-form');
  function openForm(L) {
    L = L || {};
    document.getElementById('pf-id').value = L.id || '';
    document.getElementById('pf-name').value = L.name || '';
    document.getElementById('pf-url').value = L.url || '';
    document.getElementById('pf-date').value = L.date || (L.id ? '' : new Date(Date.now() - new Date().getTimezoneOffset() * 60000).toISOString().slice(0, 10));
    document.getElementById('pf-notes').value = L.notes || '';
    document.getElementById('pf-msg').textContent = '';
    document.getElementById('pf-save').textContent = L.id ? 'Enregistrer les modifications' : 'Créer la leçon';
    pform.hidden = false;
    document.getElementById('priv-new').hidden = true;
    document.getElementById('pf-name').focus();
  }
  function closeForm() {
    pform.hidden = true;
    document.getElementById('priv-new').hidden = false;
  }
  document.getElementById('priv-new').addEventListener('click', function () { openForm(null); });
  document.getElementById('pf-cancel').addEventListener('click', closeForm);
  pform.addEventListener('submit', function (e) {
    e.preventDefault();
    var rawUrl = document.getElementById('pf-url').value.trim();
    var data = {
      id: document.getElementById('pf-id').value,
      name: document.getElementById('pf-name').value,
      url: rawUrl,
      date: document.getElementById('pf-date').value,
      notes: document.getElementById('pf-notes').value
    };
    if (!data.name.trim()) { document.getElementById('pf-msg').textContent = 'Le nom est obligatoire.'; return; }
    if (rawUrl && !SRS.safeUrl(rawUrl)) { document.getElementById('pf-msg').textContent = 'Lien invalide (http:// ou https://).'; return; }
    var L = SRS.savePrivateLesson(doc, data);
    SRS.save(doc);
    closeForm();
    if (!data.id) privOpen[L.id] = true;
    renderAll();
  });

  var QUEST_GAME_KEY = 'fr-parcours-game-v1';
  function loadQuestGame() {
    try { var g = JSON.parse(localStorage.getItem(QUEST_GAME_KEY) || '{}'); return g && typeof g === 'object' ? g : {}; }
    catch (e) { return {}; }
  }
  function saveQuestGame(g) {
    try { localStorage.setItem(QUEST_GAME_KEY, JSON.stringify(g)); } catch (e) {}
  }
  function renderQuests() {
    var card = document.getElementById('quests-card');
    if (!card) return;
    if (!SRS.dailyQuests) { card.hidden = true; return; }
    var g = loadQuestGame();
    var q = SRS.dailyQuests(doc, g);
    if (q.allDone && SRS.markQuestComplete(g, true)) { saveQuestGame(g); q = SRS.dailyQuests(doc, g); }
    var wrap = document.getElementById('quests');
    wrap.innerHTML = '';
    q.items.forEach(function (it) {
      var d = document.createElement('div'); d.className = 'quest' + (it.done ? ' done' : '');
      var c = document.createElement('span'); c.className = 'q-check'; c.textContent = it.done ? '✓' : '';
      var b = document.createElement('div'); b.className = 'q-body';
      var lab = document.createElement('div'); lab.className = 'q-label'; lab.textContent = it.label;
      var meta = document.createElement('div'); meta.className = 'q-meta';
      meta.textContent = it.done ? 'Terminée' : it.value + '/' + it.goal;
      b.appendChild(lab); b.appendChild(meta);
      if (!it.done && it.goal > 0) {
        var bar = document.createElement('div'); bar.className = 'q-bar';
        var fill = document.createElement('i'); fill.style.width = Math.round(100 * it.value / it.goal) + '%';
        bar.appendChild(fill); b.appendChild(bar);
      }
      d.appendChild(c); d.appendChild(b); wrap.appendChild(d);
    });
    var streak = document.getElementById('quest-streak');
    if (streak) streak.textContent = q.allDone ? 'Quêtes terminées !' :
      (q.doneCount + '/3 aujourd’hui' + (q.streak ? ' · série ' + q.streak + ' j' : ''));
    var wk = document.getElementById('quests-week');
    if (wk) {
      wk.innerHTML = '';
      wk.appendChild(document.createTextNode('Cette semaine : '));
      var b = document.createElement('b'); b.textContent = q.weekDays + '/' + q.weekGoal + ' jours actifs';
      var wb = document.createElement('span'); wb.className = 'quests-week-bar';
      var wf = document.createElement('i');
      wf.style.width = Math.round(100 * Math.min(q.weekDays, q.weekGoal) / q.weekGoal) + '%';
      wb.appendChild(wf);
      wk.appendChild(b); wk.appendChild(wb);
    }
  }

  function renderResume() {
    var box = document.getElementById('resume');
    if (!box) return;
    box.innerHTML = '';
    var last = SRS.lastVisit();
    var known = last && DECK.lessons.some(function (L) { return L.f === last.f; });
    if (!last || !known) { box.hidden = true; return; }
    var a = document.createElement('a');
    a.href = last.f + (last.s ? '#' + last.s : '');
    a.className = 'resume-link';
    var k = document.createElement('span'); k.className = 'r-kicker'; k.textContent = 'Reprendre';
    var txt = document.createElement('span'); txt.className = 'r-txt';
    txt.textContent = (last.t || lessonTitle(last.f)) + (last.sl ? ' · ' + last.sl : '');
    var go = document.createElement('strong'); go.textContent = 'Continuer →';
    a.appendChild(k); a.appendChild(txt); a.appendChild(go);
    box.appendChild(a);
    box.hidden = false;
  }

  function renderLessonStatus() {
    var box = document.getElementById('lesson-status');
    if (!box) return;
    box.innerHTML = '';
    var wrap = document.createElement('div'); wrap.className = 'ls-list';
    DECK.lessons.forEach(function (L) {
      var lp = SRS.lessonProgress(doc, L.f, L.x || 0);
      var a = document.createElement('a');
      a.href = L.f;
      a.className = 'ls-item' + (lp.status === 'new' ? '' : ' ' + lp.status);
      var b = document.createElement('b'); b.textContent = L.t || L.f;
      var st = document.createElement('span'); st.className = 'ls-state';
      st.textContent = lp.status === 'done' ? 'Terminée' : (lp.status === 'doing' ? 'En cours' : 'Pas commencée');
      var meta = document.createElement('span'); meta.className = 'ls-meta';
      meta.textContent = lp.done + '/' + lp.total + ' exercices · ' + lp.cards + ' carte' + (lp.cards > 1 ? 's' : '');
      var bar = document.createElement('span'); bar.className = 'ls-bar';
      var fill = document.createElement('i');
      fill.style.width = (lp.total ? Math.round(100 * Math.min(lp.done, lp.total) / lp.total) : 0) + '%';
      bar.appendChild(fill);
      a.appendChild(b); a.appendChild(st); a.appendChild(meta); a.appendChild(bar);
      wrap.appendChild(a);
    });
    box.appendChild(wrap);
  }

  function renderAll() {
    renderStats();
    renderResume();
    renderQuests();
    renderFilters();
    renderLessonStatus();
    renderPriv();
    renderCard();
    renderForecast();
    renderHistory();
    renderActivity();
  }

  document.getElementById('export').addEventListener('click', function () {
    var blob = new Blob([SRS.exportJSON(doc)], { type: 'application/json' });
    var a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = 'progres-francais-' + new Date().toISOString().slice(0, 10) + '.json';
    a.click();
  });
  document.getElementById('import').addEventListener('change', function (e) {
    var f = e.target.files[0];
    if (!f) return;
    var r = new FileReader();
    r.onload = function () {
      try {
        doc = SRS.importJSON(r.result, doc);
        document.getElementById('backup-msg').textContent = 'Progrès importés.';
        buildQueue();
        renderAll();
      } catch (err) {
        document.getElementById('backup-msg').textContent = ' Fichier illisible.';
      }
    };
    r.readAsText(f);
  });
  document.getElementById('sync-off').addEventListener('click', function () {
    try {
      if (typeof google !== 'undefined' && google.accounts && google.accounts.id) google.accounts.id.disableAutoSelect();
    } catch (e) {}
    SRS.clearSession();
    document.getElementById('sync-msg').textContent = 'Déconnecté.';
    renderAccount();
  });
  document.getElementById('reset').addEventListener('click', function () {
    if (!confirm('Effacer tout votre historique de révision (et vos leçons privées) ?')) return;
    doc = SRS.reset();
    document.getElementById('backup-msg').textContent = 'Progrès réinitialisés.';
    buildQueue();
    renderAll();
  });

  document.addEventListener('keydown', function (e) {
    if (e.target && /INPUT|SELECT|TEXTAREA/.test(e.target.tagName)) return;
    if (e.key === ' ' && !flipped) { e.preventDefault(); flip(); return; }
    if (flipped && e.key >= '1' && e.key <= '4') { e.preventDefault(); doGrade(parseInt(e.key, 10) - 1); return; }
    if (flipped && (e.key === 'r' || e.key === 'R')) {
      var key = queue[pos];
      if (key && doc.items[key] && doc.items[key].meta) playAudio(doc.items[key].meta.audio);
    }
  });

  var autoplayBox = document.getElementById('autoplay');
  if (autoplayBox) {
    try { autoplayBox.checked = autoplayOn(); } catch (e) {}
    autoplayBox.addEventListener('change', function () {
      try { localStorage.setItem(AUTOPLAY_KEY, autoplayBox.checked ? '1' : '0'); } catch (e) {}
    });
  }

  buildQueue();
  renderAll();
  initGoogle();
})();
</script>
</body>
</html>
'''


def main():
    deck = build_deck()
    doc = TEMPLATE.replace('{deck}', json.dumps(deck, ensure_ascii=False, separators=(',', ':')))
    open(OUT, 'w', encoding='utf-8').write(doc)
    vocab = sum(1 for i in deck['items'] if i['ty'] == 'mot')
    exprs = sum(1 for i in deck['items'] if i['ty'] == 'expression')
    print('wrote %s: %d items (%d mots, %d expressions), %d lessons' % (
        OUT, len(deck['items']), vocab, exprs, len(deck['lessons'])))


if __name__ == '__main__':
    main()
