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


def load_explanations(lang):
    """Detailed explanations from content/explications[/<lang>]/*.json."""
    out = {}
    d = os.path.join('content', 'explications')
    if lang and lang != 'fr':
        d = os.path.join(d, lang)
    if not os.path.isdir(d):
        return out
    for name in sorted(os.listdir(d)):
        if name.endswith('.json'):
            with open(os.path.join(d, name), encoding='utf-8') as f:
                out.update(json.load(f))
    return out


def grammar_explanations(deck):
    """Only the concepts referenced by grammar cards in the deck, in every language."""
    used = []
    for it in deck['items']:
        if it.get('ty') == 'grammaire':
            for cid in it.get('gp') or []:
                if cid not in used:
                    used.append(cid)
    out = {}
    for lang in ('fr', 'en', 'zh'):
        ex = load_explanations(lang)
        out[lang] = {cid: ex[cid] for cid in used if cid in ex}
    return out


# Mixed lesson exercises tag several grammar points at the exercise level; each
# item belongs to one of them. Map item index → concept id so review drills stay
# on the concept of the card being reviewed.
EXO_ITEM_CONCEPTS = {
    'do-a2-2': {0: 'pronoms-y-lieu', 1: 'pronoms-cod-coi', 2: 'pronoms-y-lieu', 3: 'pronoms-cod-coi'},
    'fr-b1-2': {0: 'neg-avancee', 1: 'neg-avancee', 2: 'neg-avancee', 3: 'verbe-passif'},
    'fr-c1-2': {0: 'mode-subj-il-faut-que', 1: 'mode-subj-il-faut-que', 2: 'mode-subj-il-faut-que',
                3: 'mode-subj-expressions'},
    'ac-b1-3': {0: 'mode-subj-il-faut-que', 1: 'mode-subj-il-faut-que', 2: 'phrase-temps',
                3: 'phrase-temps', 4: 'phrase-temps'},
    'ac2-b1-3': {0: 'modes-cond-politesse', 1: 'modes-cond-politesse', 2: 'modes-imperatif',
                 3: 'modes-imperatif', 4: 'modes-imperatif', 5: 'modes-imperatif'},
    'ac2-b1-4': {0: 'temps-futur-simple', 1: 'temps-futur-simple', 2: 'temps-futur-simple',
                 3: 'temps-futur-proche'},
    'ac3-b1-4': {0: 'pronoms-cod-coi', 1: 'pronoms-cod-coi', 2: 'pron-y-en', 3: 'pron-y-en',
                 4: 'pron-y-en', 5: 'pronoms-cod-coi'},
    'ac4-b1-4': {0: 'modes-imperatif', 1: 'modes-imperatif', 2: 'modes-imperatif',
                 3: 'pronoms-relatifs-simples', 4: 'pronoms-relatifs-simples', 5: 'pronoms-relatifs-simples'},
    'ac5-b1-4': {0: 'neg-avancee', 1: 'neg-avancee', 2: 'neg-avancee', 3: 'verbe-passif',
                 4: 'verbe-passif', 5: 'verbe-passif'},
    'ac6-b1-4': {0: 'temps-pc-imparfait', 1: 'temps-pc-imparfait', 2: 'temps-pc-imparfait',
                 3: 'pron-relatifs-dont', 4: 'pron-relatifs-dont', 5: 'pron-relatifs-dont'},
    'ac7-b1-4': {0: 'disc-discours-indirect', 1: 'disc-discours-indirect', 2: 'disc-discours-indirect',
                 3: 'prep-adverbes-ment', 4: 'prep-adverbes-ment', 5: 'prep-adverbes-ment'},
}


def _drill_item_from_spec(spec, idx=None):
    t = spec.get('type')
    if t == 'choice':
        opts = spec.get('options') or []
        it = (spec.get('items') or [])[idx] if idx is not None else None
        if not it:
            return None
        options = it.get('options') or opts
        correct = it.get('correct') or []
        prompt = it.get('prompt')
        if not prompt or not options or not correct:
            return None
        return {'type': 'choice', 'prompt': prompt, 'options': options, 'correct': correct}
    if t == 'fill':
        it = (spec.get('items') or [])[idx] if idx is not None else None
        if not it:
            return None
        answers = it.get('answers') or []
        prompt = it.get('prompt')
        if not prompt or not answers:
            return None
        out = {'type': 'fill', 'prompt': prompt, 'answers': answers}
        if spec.get('instructions'):
            out['instr'] = spec['instructions']
        return out
    if t == 'match':
        pairs = spec.get('pairs') or []
        rights = [p.get('right') for p in pairs if p.get('right')]
        if idx is None or idx >= len(pairs) or len(rights) < 2:
            return None
        p = pairs[idx]
        left, right = p.get('left'), p.get('right')
        if not left or not right:
            return None
        return {'type': 'choice', 'prompt': '« ' + left.strip('«» ') + ' » = ?',
                'options': rights, 'correct': [right]}
    return None


def grammar_drills(deck):
    """Atomic review drills per grammar concept: lesson exercise items (mapped
    per item for mixed exercises) plus curated extras in content/grammar-drills.json."""
    used = []
    for it in deck['items']:
        if it.get('ty') == 'grammaire':
            for cid in it.get('gp') or []:
                if cid not in used:
                    used.append(cid)
    used_set = set(used)
    by = {cid: [] for cid in used}
    seen = {cid: set() for cid in used}

    def add(cid, item, lesson):
        if cid not in used_set or not item:
            return
        key = (item.get('type'), item.get('prompt'))
        if key in seen[cid]:
            return
        seen[cid].add(key)
        d = dict(item)
        d['c'] = cid
        if lesson:
            d['l'] = lesson
        by[cid].append(d)

    reg = json.load(open(REG, encoding='utf-8'))
    for entry in reg:
        if not os.path.exists(entry['file']):
            continue
        src = open(entry['file'], encoding='utf-8').read()
        for m in re.finditer(r'<div class="exo"><script type="application/json">(.*?)</script>', src, re.S):
            try:
                spec = json.loads(m.group(1))
            except Exception:
                continue
            sid = spec.get('id')
            concepts = spec.get('concepts') or []
            t = spec.get('type')
            if sid in EXO_ITEM_CONCEPTS:
                mapping = EXO_ITEM_CONCEPTS[sid]
                n = len(spec.get('pairs') or []) if t == 'match' else len(spec.get('items') or [])
                for idx in range(n):
                    cid = mapping.get(idx)
                    if cid in used_set:
                        add(cid, _drill_item_from_spec(spec, idx), entry['file'])
            elif len(concepts) == 1 and concepts[0] in used_set:
                cid = concepts[0]
                if t == 'match':
                    for idx in range(len(spec.get('pairs') or [])):
                        add(cid, _drill_item_from_spec(spec, idx), entry['file'])
                else:
                    for idx in range(len(spec.get('items') or [])):
                        add(cid, _drill_item_from_spec(spec, idx), entry['file'])

    extra_path = os.path.join('content', 'grammar-drills.json')
    if os.path.exists(extra_path):
        with open(extra_path, encoding='utf-8') as f:
            extra = json.load(f)
        for cid, items in extra.items():
            if cid in used_set:
                for it in items or []:
                    add(cid, it, None)
    return by


TEMPLATE = '''<!DOCTYPE html>
<html lang="fr">
<head>
<meta charset="UTF-8">
<meta name="viewport" content="width=device-width, initial-scale=1.0">
<link rel="icon" href="favicon.ico" sizes="any">
<link rel="icon" href="favicon.svg" type="image/svg+xml">
<link rel="apple-touch-icon" href="apple-touch-icon.png">
<meta name="theme-color" content="#16357a">
<title data-i18n="page.title">Mes progrès — révisions espacées</title>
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
  .expl.rich { text-align: left; white-space: normal; font-size: .92rem; line-height: 1.55; color: #33415c;
               background: #fffdf7; border: 1.5px dashed #e5dcc3; border-radius: 10px; padding: .55rem .75rem; }
  .back .expl.rich { max-width: 640px; }
  .expl.rich p { margin: .3rem 0; }
  .expl.rich h5 { margin: .75rem 0 .25rem; font-family: var(--round); font-size: .68rem; font-weight: 800;
                  text-transform: uppercase; letter-spacing: .08em; color: var(--bleu); }
  .expl.rich ul { margin: .2rem 0; padding-left: 1.2rem; }
  .expl.rich li { margin: .15rem 0; }
  .expl.rich .ex-intro { font-size: .96rem; }
  .expl.rich .ex-forme { background: #f3f6fc; border: 1.5px solid var(--bordure); border-radius: 8px;
                         padding: .45rem .7rem; font-family: ui-monospace, SFMono-Regular, Menlo, monospace;
                         font-size: .83rem; overflow-x: auto; }
  .expl.rich .ex-forme div { margin: .1rem 0; }
  .expl.rich .ex-ex { list-style: none; padding-left: 0; }
  .expl.rich .ex-ex li { border-left: 3px solid #b9cdf0; padding: .1rem 0 .1rem .6rem; margin: .35rem 0; }
  .expl.rich .ex-ex .fr { display: block; }
  .expl.rich .ex-ex .en { display: block; color: var(--gris); font-size: .84rem; font-style: italic; }
  .expl.rich .ex-pieges s { color: #b4372f; }
  .expl.rich .ex-astuce { background: #fff6da; border-radius: 8px; padding: .4rem .7rem; }
  .expl.rich .expl-block + .expl-block { margin-top: .9rem; padding-top: .85rem; border-top: 1.5px dashed var(--bordure); }
  .gd { text-align: left; }
  .gd-head { display: flex; flex-wrap: wrap; align-items: center; gap: .28rem .75rem; margin: .1rem 0 .65rem; }
  .gd-title { flex: 1 1 100%; font-family: var(--round); font-weight: 800; color: var(--bleu); font-size: 1.02rem; line-height: 1.3; }
  .gd-step { font-family: var(--round); font-size: .68rem; font-weight: 800; text-transform: uppercase; letter-spacing: .06em; color: var(--gris); }
  .gd-dots { display: flex; gap: .28rem; margin-left: auto; }
  .gd-dot { width: 11px; height: 11px; border-radius: 50%; background: #fff; border: 1.5px solid var(--encre); }
  .gd-dot.ok { background: var(--vert); }
  .gd-dot.ko { background: var(--rouge); }
  .gd-dot.on { background: var(--jaune); transform: scale(1.1); }
  .gd-box { background: #fffcf2; border: 1.5px dashed #d8cba8; border-radius: 12px; padding: .8rem .85rem; }
  .gd-instr { font-size: .78rem; color: var(--gris); font-style: italic; margin-bottom: .35rem; }
  .gd-prompt { font-weight: 700; color: var(--encre); font-size: 1.02rem; line-height: 1.45; white-space: pre-line; }
  .gd-opts { display: grid; gap: .42rem; margin-top: .7rem; }
  .gd-opt { font: inherit; font-size: .9rem; font-weight: 600; text-align: left; padding: .44rem .65rem;
            border: 2px solid var(--encre); border-radius: 10px; background: #fff; color: var(--encre);
            cursor: pointer; box-shadow: 0 2px 0 #c8d4ea; }
  .gd-opt:hover:not(:disabled) { background: #eef5ff; transform: translateY(-1px); }
  .gd-opt:active:not(:disabled) { transform: translateY(2px); box-shadow: 0 0 0 #c8d4ea; }
  .gd-opt:disabled { cursor: default; opacity: .78; }
  .gd-opt.ok { background: #e7f8ee; border-color: #1e9e63; color: #0e5a37; box-shadow: 0 2px 0 #9fd7b9; opacity: 1; }
  .gd-opt.ko { background: #fff0f0; border-color: #d64253; color: #8a1c2a; box-shadow: 0 2px 0 #f2b8bf; opacity: 1; }
  .gd-fill { display: flex; flex-wrap: wrap; gap: .45rem; margin-top: .7rem; }
  .gd-input { flex: 1 1 220px; min-width: 0; font: inherit; font-size: .95rem; padding: .42rem .58rem;
              border: 2px solid var(--encre); border-radius: 10px; background: #fff; color: var(--encre); }
  .gd-input:focus { outline: 3px solid #5b8def; outline-offset: 2px; }
  .gd-input:disabled { background: #f5f7fb; color: #4d5b73; }
  .gd-actions { display: flex; justify-content: flex-end; gap: .5rem; margin-top: .7rem; }
  .gd-actions-center { justify-content: center; }
  .gd-actions .btn { padding: .4rem 1.1rem; font-size: .86rem; }
  .gd-fb { margin-top: .65rem; border-radius: 10px; padding: .45rem .65rem; font-size: .86rem; font-weight: 700; }
  .gd-fb.ok { background: #e7f8ee; color: #0e5a37; border: 1.5px solid #9fd7b9; }
  .gd-fb.ko { background: #fff0f0; color: #8a1c2a; border: 1.5px solid #f2b8bf; }
  .gd-why { display: block; margin-top: .2rem; color: #44506a; font-weight: 600; font-size: .8rem; }
  .gd-foot { margin-top: .8rem; text-align: right; }
  .gd .gd-remove { font-size: .76rem; padding: .26rem .85rem; }
  .gd-summary { text-align: center; margin: .4rem 0 .5rem; }
  .gd-score { font-family: var(--round); font-weight: 800; font-size: 2rem; color: var(--bleu); line-height: 1.1; }
  .gd-verdict { font-family: var(--round); font-weight: 800; color: var(--encre); margin: .15rem 0; }
  .gd-fiche { margin-top: .85rem; }
  .gd-fiche summary { cursor: pointer; font-family: var(--round); font-weight: 800; color: var(--bleu); }
  .gd-fiche .expl.rich { margin-top: .5rem; }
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
  .cal { position: relative; margin: 0 0 .9rem; }
  .cal-head { display: flex; align-items: center; gap: .45rem; margin-bottom: .35rem; }
  .cal-nav { font: inherit; font-family: var(--round); font-weight: 800; font-size: 1rem; line-height: 1;
             width: 34px; height: 34px; border-radius: 10px; border: 2px solid var(--encre); background: #fff;
             color: var(--bleu); cursor: pointer; box-shadow: 0 2px 0 #c8d4ea; }
  .cal-nav:hover { background: #eef5ff; }
  .cal-nav:active { transform: translateY(2px); box-shadow: 0 0 0 #c8d4ea; }
  .cal-month { flex: 1; text-align: center; font-family: var(--round); font-weight: 800; color: var(--encre);
               text-transform: capitalize; }
  .cal-today { font: inherit; font-family: var(--round); font-size: .68rem; font-weight: 800; color: var(--bleu);
               background: #fff; border: 2px solid var(--encre); border-radius: 999px; padding: .18rem .55rem;
               cursor: pointer; box-shadow: 0 2px 0 #c8d4ea; }
  .cal-today:hover { background: #eef5ff; }
  .cal-today:disabled { opacity: .45; cursor: default; box-shadow: none; background: #fff; }
  .cal-meta { text-align: center; font-size: .76rem; font-weight: 700; color: var(--gris); margin: 0 0 .5rem; }
  .cal-dow, .cal-grid { display: grid; grid-template-columns: repeat(7, minmax(0, 1fr)); gap: .28rem; }
  .cal-dow { margin-bottom: .25rem; }
  .cal-dow div { text-align: center; font-family: var(--round); font-size: .62rem; font-weight: 800;
                 text-transform: uppercase; letter-spacing: .04em; color: var(--gris); }
  .cal-day { position: relative; min-height: 52px; border: 1.5px solid var(--bordure); border-radius: 9px;
             background: #fff; padding: .24rem .32rem; display: flex; flex-direction: column;
             justify-content: space-between; font: inherit; font-size: .78rem; color: var(--encre);
             text-align: left; cursor: pointer; transition: transform .08s ease, box-shadow .1s ease, border-color .1s ease; }
  .cal-day:hover, .cal-day:focus-visible { border-color: var(--bleu); outline: none; transform: translateY(-1px);
                                           box-shadow: 0 2px 0 #c8d4ea; }
  .cal-day.blank { visibility: hidden; pointer-events: none; }
  .cal-day.today { border-color: var(--jaune-fonce); box-shadow: inset 0 0 0 1px var(--jaune); }
  .cal-day.today::after { content: ""; position: absolute; top: 4px; right: 4px; width: 6px; height: 6px;
                          border-radius: 50%; background: var(--jaune-fonce); }
  .cal-day.has { border-color: #9db9ff; }
  .cal-day.has:hover, .cal-day.has:focus-visible { border-color: var(--bleu); }
  .cal-day.l1 { background: #e8f0ff; }
  .cal-day.l2 { background: #c8dcff; }
  .cal-day.l3 { background: #7fa8eb; color: #fff; }
  .cal-day.l4 { background: var(--bleu); color: #fff; }
  .cal-num { font-family: var(--round); font-weight: 800; font-size: .72rem; line-height: 1; }
  .cal-count { align-self: flex-end; font-family: var(--round); font-weight: 800; font-size: .72rem;
               background: rgba(255,255,255,.75); color: var(--bleu); border-radius: 999px;
               padding: 0 .32rem; line-height: 1.35; }
  .cal-day.l3 .cal-count, .cal-day.l4 .cal-count { color: var(--encre); }
  .cal-foot { display: flex; flex-wrap: wrap; align-items: center; justify-content: space-between;
              gap: .35rem .75rem; margin-top: .55rem; font-size: .7rem; color: var(--gris); }
  .cal-hint { font-style: italic; }
  .cal-legend { display: inline-flex; align-items: center; gap: .22rem; font-weight: 700; }
  .cal-sw { display: inline-block; width: 12px; height: 12px; border-radius: 3px; border: 1.5px solid #9db9ff; }
  .cal-sw.l1 { background: #e8f0ff; }
  .cal-sw.l2 { background: #c8dcff; }
  .cal-sw.l3 { background: #7fa8eb; }
  .cal-sw.l4 { background: var(--bleu); }
  .cal-pop { position: fixed; z-index: 1000; width: min(320px, calc(100vw - 16px)); background: #fff;
             border: 2px solid var(--encre); border-radius: 12px; box-shadow: 0 5px 0 rgba(28,39,66,.18);
             padding: .62rem .72rem; text-align: left; pointer-events: none; font-size: .8rem; line-height: 1.4; }
  .cal-pop[hidden] { display: none; }
  .cal-pop-head { display: flex; flex-wrap: wrap; gap: .2rem .5rem; justify-content: space-between;
                  align-items: baseline; margin-bottom: .35rem; }
  .cal-pop-date { font-family: var(--round); font-weight: 800; color: var(--encre); font-size: .82rem; }
  .cal-pop-total { font-family: var(--round); font-weight: 800; color: var(--bleu); font-size: .74rem; }
  .cal-pop-break { display: flex; flex-wrap: wrap; gap: .25rem; margin-bottom: .35rem; }
  .cal-tag { display: inline-block; border-radius: 999px; padding: .05rem .45rem; font-size: .68rem;
             font-weight: 800; border: 1.5px solid; }
  .cal-tag.rev { background: #eef5ff; color: var(--bleu); border-color: #b9cdf0; }
  .cal-tag.game { background: #f4ecff; color: #5a3399; border-color: #d6c2f5; }
  .cal-tag.exo { background: #e7f8ee; color: #0e6a43; border-color: #9fd7b9; }
  .cal-pop-list { list-style: none; margin: .25rem 0 0; padding: 0; display: grid; gap: .18rem; }
  .cal-pop-list li { padding: .13rem 0; border-top: 1px dashed var(--bordure); color: #33415c; }
  .cal-pop-list li:first-child { border-top: 0; }
  .cal-pop-more { margin-top: .2rem; font-size: .7rem; color: var(--gris); font-weight: 700; }
  .cal-pop-empty { margin: .1rem 0 0; color: var(--gris); font-size: .78rem; }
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
  .prog-nav { position: sticky; top: 0; z-index: 45; background: rgba(255,250,240,.95);
              backdrop-filter: blur(8px); -webkit-backdrop-filter: blur(8px);
              border-bottom: 2px solid var(--encre); box-shadow: 0 3px 0 rgba(28,39,66,.08); }
  .prog-nav-inner { max-width: 860px; margin: 0 auto; padding: .42rem .75rem; display: flex; align-items: center; gap: .55rem; }
  .prog-nav-links { display: flex; gap: .4rem; flex: 1 1 auto; min-width: 0; overflow-x: auto; scrollbar-width: none; }
  .prog-nav-links::-webkit-scrollbar { display: none; }
  .lang-switch { display: inline-flex; align-items: center; gap: 2px; flex: 0 0 auto; background: #fff;
                 border: 2px solid var(--encre); border-radius: 999px; padding: 2px; box-shadow: 0 2px 0 #c8d4ea; }
  .lang-switch button { font: inherit; font-family: var(--round); font-size: .68rem; font-weight: 800;
                        border: 0; background: transparent; color: #4d5b73; border-radius: 999px;
                        padding: .16rem .5rem; min-height: 26px; cursor: pointer; line-height: 1.35; }
  .lang-switch button:hover { background: #eef5ff; color: var(--encre); }
  .lang-switch button.on { background: var(--bleu); color: #fff; box-shadow: 0 1px 0 #0b214f; }
  .lang-switch button:focus-visible { outline: 2px solid #5b8def; outline-offset: 2px; }
  .prog-nav a { flex: 0 0 auto; font-family: var(--round); font-size: .74rem; font-weight: 800; color: var(--encre);
                text-decoration: none; background: #fff; border: 2px solid var(--encre); border-radius: 999px;
                padding: .24rem .68rem; box-shadow: 0 2px 0 #c8d4ea;
                transition: transform .08s ease, box-shadow .08s ease, background .12s ease; }
  .prog-nav a:hover { background: #eef5ff; transform: translateY(-1px); box-shadow: 0 3px 0 #c8d4ea; }
  .prog-nav a.on { background: var(--bleu); color: #fff; box-shadow: 0 2px 0 #0b214f; transform: translateY(1px); }
  #review, #jeux, #parcours, #suivi, #sauvegarde { scroll-margin-top: 66px; }
  .stats { grid-template-columns: repeat(6, minmax(0, 1fr)); gap: .55rem; margin-bottom: 1.2rem; }
  @media (max-width: 720px) { .stats { grid-template-columns: repeat(3, minmax(0, 1fr)); } }
  @media (max-width: 560px) { .stats { grid-template-columns: repeat(2, minmax(0, 1fr)); gap: .5rem; } }
  .stat { --stat-color: var(--jaune); border: 2px solid var(--encre); border-top: 6px solid var(--stat-color);
          border-radius: 14px; box-shadow: 0 3px 0 rgba(28,39,66,.14); padding: .55rem .72rem .5rem;
          background: linear-gradient(180deg, color-mix(in srgb, var(--stat-color) 12%, #fff), #fff 72%); }
  .stat:nth-child(1) { --stat-color: #f0b429; }
  .stat:nth-child(2) { --stat-color: #5b8def; }
  .stat:nth-child(3) { --stat-color: #8b6ee8; }
  .stat:nth-child(4) { --stat-color: #2f9e68; }
  .stat:nth-child(5) { --stat-color: #f08c2e; }
  .stat:nth-child(6) { --stat-color: #3ba7c4; }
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
  .prog-links { display: grid; grid-template-columns: repeat(auto-fit, minmax(220px, 1fr)); gap: .7rem; margin-bottom: 1.1rem; }
  .review-banner { display: flex; align-items: center; gap: .7rem; background: var(--creme); border: 2px solid var(--encre);
    border-radius: 16px; padding: .65rem .8rem; text-decoration: none; color: var(--encre);
    box-shadow: 0 4px 0 rgba(28,39,66,.14); transition: transform .1s ease, box-shadow .1s ease; }
  .review-banner:hover { transform: translateY(-2px); box-shadow: 0 6px 0 rgba(28,39,66,.16); }
  .review-banner .b-ico { flex: 0 0 auto; width: 42px; height: 42px; border-radius: 13px; border: 2px solid var(--encre);
    display: grid; place-items: center; background: var(--jaune); color: var(--encre);
    box-shadow: inset 0 2px 0 rgba(255,255,255,.4), 0 2px 0 rgba(28,39,66,.2); }
  .review-banner.parcours .b-ico { background: #a9c8ff; }
  .review-banner.games .b-ico { background: #b7e8cc; }
  .review-banner .b-ico svg { width: 22px; height: 22px; display: block; }
  .review-banner .b-txt { flex: 1; min-width: 0; font-size: .78rem; color: #4d5b73; font-weight: 600; line-height: 1.35; }
  .review-banner strong { display: block; font-family: var(--round); color: var(--encre); font-size: .86rem; margin-top: .14rem; }

  /* ---- Salle de jeux ---- */
  .arcade { background: #f7fbff; position: relative; overflow: hidden; }
  .arcade::after { content: ""; position: absolute; right: -30px; top: -30px; width: 120px; height: 120px; border-radius: 50%;
                   background: #ffe9a8; opacity: .5; pointer-events: none; }
  .arcade-top { position: relative; z-index: 1; display: flex; flex-wrap: wrap; justify-content: space-between;
                align-items: center; gap: .5rem; margin-bottom: .55rem; }
  .arcade-host { display: flex; align-items: center; gap: .6rem; min-width: 0; }
  .arcade-piaf { flex: 0 0 auto; width: 52px; height: 52px; border-radius: 50%; background: #fff6d6;
                 border: 2px solid var(--encre); display: grid; place-items: center;
                 box-shadow: 0 3px 0 rgba(28,39,66,.14); transform: rotate(-4deg); }
  .arcade-piaf svg { width: 40px; height: 40px; display: block; }
  .arcade-kicker { margin: 0; font-family: var(--round); font-size: .74rem; font-weight: 800; text-transform: uppercase;
                   letter-spacing: .08em; color: var(--encre); }
  .arcade-sub { margin: .1rem 0 0; font-size: .76rem; color: var(--gris); font-weight: 700; }
  .arcade-best { font-size: .72rem; font-weight: 700; color: #4d5b73; background: #fff; border: 1.5px solid var(--bordure);
                 border-radius: 999px; padding: .15rem .65rem; }
  .arcade-tabs { position: relative; z-index: 1; display: flex; flex-wrap: wrap; gap: .4rem; margin: .3rem 0 .75rem; }
  .arcade-tab { display: inline-flex; align-items: center; gap: .36rem; font: inherit; font-family: var(--round);
                font-size: .78rem; font-weight: 800; background: #fff;
                color: var(--encre); border: 2px solid var(--encre); border-radius: 12px; padding: .28rem .68rem;
                cursor: pointer; box-shadow: 0 3px 0 #c8d4ea; transition: transform .08s ease, box-shadow .08s ease, background .12s ease; }
  .arcade-tab-ico { width: 16px; height: 16px; flex: 0 0 auto; }
  .arcade-tab:hover { background: #eef5ff; transform: translateY(-1px); }
  .arcade-tab.on { background: var(--bleu); color: #fff; box-shadow: 0 3px 0 #0b214f; transform: translateY(1px); }
  .arcade-stage { position: relative; z-index: 1; }
  .arcade-intro { background: #fff; border: 2px dashed #b9c9e6; border-radius: 14px; padding: .8rem .9rem; }
  .arcade-intro p { margin: 0 0 .5rem; font-size: .86rem; color: #43516b; }
  .arcade-intro .arcade-rule { font-size: .76rem; color: var(--gris); font-weight: 700; margin-bottom: .65rem; }
  .arcade-status { display: flex; align-items: center; justify-content: space-between; gap: .5rem; flex-wrap: wrap;
                   margin-bottom: .35rem; font-family: var(--round); font-size: .76rem; font-weight: 800; color: var(--encre); }
  .arcade-score { color: var(--bleu); }
  .arcade-time { color: #a3081f; font-variant-numeric: tabular-nums; white-space: nowrap; }
  .arcade-meter { height: 10px; border-radius: 999px; background: #edf1f8; border: 2px solid var(--encre);
                  overflow: hidden; margin-bottom: .65rem; }
  .arcade-meter i { display: block; height: 100%; background: repeating-linear-gradient(115deg, #ffd95a 0 9px, #ffc93c 9px 18px);
                    transition: width .15s linear; }
  .arcade-meter.hot i { background: repeating-linear-gradient(115deg, #ff8e6e 0 9px, #ff6b57 9px 18px); }
  .arcade-prompt { font-family: var(--round); font-weight: 800; font-size: 1.08rem; color: var(--encre);
                   margin: .25rem 0 .7rem; text-align: center; line-height: 1.35; }
  .arcade-prompt .arcade-em { font-style: italic; }
  .arcade-opts { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: .5rem; }
  .arcade-opt { display: flex; align-items: center; gap: .5rem; width: 100%; text-align: left; font: inherit;
                font-size: .86rem; font-weight: 700; color: var(--encre); background: #fff; border: 2px solid var(--encre);
                border-radius: 12px; padding: .42rem .55rem; cursor: pointer; box-shadow: 0 3px 0 #c5d3ea;
                transition: transform .08s ease, box-shadow .08s ease, background .12s ease; }
  .arcade-opt:hover:not(:disabled) { background: #eef5ff; transform: translateY(-1px); box-shadow: 0 4px 0 #c5d3ea; }
  .arcade-opt:disabled { cursor: default; }
  .arcade-opt.correct { background: #e7f8ee; border-color: #18794e; color: #0e5a37; box-shadow: 0 3px 0 #9fd7b9; }
  .arcade-opt.correct::after { content: "✓"; margin-left: auto; font-weight: 800; color: #18794e; }
  .arcade-opt.wrong { background: #fff0f0; border-color: #d64253; color: #8a1c2a; box-shadow: 0 3px 0 #f2b8bf; }
  .arcade-opt.wrong::after { content: "✕"; margin-left: auto; font-weight: 800; color: #d64253; }
  .arcade-opt.dim { opacity: .58; box-shadow: none; }
  .arcade-fb { margin: .55rem 0 .45rem; padding: .45rem .6rem; border-radius: 10px; font-size: .82rem;
               font-weight: 700; display: flex; align-items: center; gap: .4rem .6rem; flex-wrap: wrap; }
  .arcade-fb.ok { background: #e7f8ee; color: #0e5a37; border: 1.5px solid #9fd7b9; }
  .arcade-fb.ko { background: #fff0f0; color: #8a1c2a; border: 1.5px solid #f2b8bf; }
  .arcade-fb .play { font-size: .74rem; padding: .12rem .55rem; box-shadow: none; }
  .arcade-actions { display: flex; flex-wrap: wrap; gap: .5rem; align-items: center; margin-top: .55rem; }
  .arcade-dots { display: flex; gap: .3rem; }
  .arcade-dot { width: 11px; height: 11px; border-radius: 50%; background: #fff; border: 1.5px solid var(--encre); }
  .arcade-dot.ok { background: var(--vert); }
  .arcade-dot.ko { background: var(--rouge); }
  .arcade-dot.on { background: var(--jaune); transform: scale(1.1); }
  .arcade-done { text-align: center; background: #fff; border: 2px solid var(--encre); border-radius: 14px;
                 padding: .95rem .9rem .9rem; box-shadow: 0 3px 0 rgba(28,39,66,.12); }
  .arcade-done-title { font-family: var(--round); font-weight: 800; font-size: 1.15rem; color: var(--encre); margin-bottom: .15rem; }
  .arcade-done-score { font-family: var(--round); font-weight: 800; font-size: 2rem; color: var(--bleu); line-height: 1.1;
                       margin: .2rem 0; text-shadow: 0 2px 0 #dfe9ff; }
  .arcade-done p { margin: .1rem 0 .55rem; font-size: .82rem; color: #4d5b73; }
  .arcade-done .arcade-actions { justify-content: center; }
  .arcade-done p.arcade-learned { display: inline-block; margin: .2rem 0 .5rem; padding: .18rem .65rem;
                                  border-radius: 999px; background: #e7f8ee; color: #0e5a37; border: 1.5px solid #9fd7b9;
                                  font-weight: 700; font-size: .74rem; }
  .arcade-record { display: inline-block; font-family: var(--round); font-size: .68rem; font-weight: 800; color: #8a5a00;
                   background: #fff6d6; border: 1.5px solid #e3bf57; border-radius: 999px; padding: .05rem .5rem; margin-bottom: .2rem; }
  .match-board { display: grid; grid-template-columns: 1fr 1fr; gap: .5rem .8rem; margin-top: .35rem; }
  .match-col { display: grid; gap: .42rem; align-content: start; }
  .match-head { font-family: var(--round); font-size: .64rem; font-weight: 800; text-transform: uppercase;
                letter-spacing: .07em; color: var(--gris); margin-bottom: .05rem; }
  .match-card { font: inherit; font-size: .82rem; font-weight: 700; color: var(--encre); background: #fff;
                border: 2px solid var(--encre); border-radius: 11px; padding: .4rem .5rem; cursor: pointer;
                text-align: left; line-height: 1.3; box-shadow: 0 2px 0 #c8d4ea;
                transition: transform .08s ease, background .1s ease, border-color .1s ease; }
  .match-card:hover:not(:disabled) { background: #eef5ff; transform: translateY(-1px); }
  .match-card.sel { background: #fff6d6; border-color: var(--bleu); box-shadow: 0 2px 0 #e3bf57; }
  .match-card.ok { background: #e7f8ee; border-color: #1e9e63; color: #0e6a43; box-shadow: 0 2px 0 #9fd7b9;
                   cursor: default; opacity: .82; }
  .match-card.bad { background: #fff0f0; border-color: #d64253; color: #8a1c2a; box-shadow: 0 2px 0 #f2b8bf;
                    animation: arcade-shake .25s linear; }
  .match-card:disabled { cursor: default; }
  @keyframes arcade-shake { 25% { transform: translateX(-3px); } 75% { transform: translateX(3px); } }
  @media (max-width: 560px) {
    .arcade-opts { grid-template-columns: 1fr; }
    .match-board { gap: .45rem .5rem; }
    .match-card { font-size: .76rem; padding: .35rem .42rem; }
    .arcade-best { font-size: .68rem; }
  }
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
  .btn.arcade-btn { background: var(--bleu); color: #fff; box-shadow: 0 4px 0 #0b214f; }
  .btn.arcade-btn:hover { background: #2453a6; box-shadow: 0 5px 0 #0b214f; }
  .btn.arcade-btn:active { box-shadow: 0 1px 0 #0b214f; }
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
  .keycap { display: inline-flex; align-items: center; justify-content: center; flex: 0 0 auto;
            min-width: 21px; height: 21px; padding: 0 .32rem; border: 1.7px solid var(--encre); border-radius: 6px;
            background: #fff; color: var(--encre); font-family: var(--round); font-size: .62rem; font-weight: 800;
            line-height: 1; letter-spacing: .01em; white-space: nowrap; box-shadow: 0 2px 0 rgba(28,39,66,.28);
            pointer-events: none; user-select: none; }
  .keycap::before { content: attr(data-key); }
  .reveal .btn, .gd-actions .btn, .gd-fill .btn, .arcade-actions .btn, .arcade-fb .play, .back .play {
            display: inline-flex; align-items: center; justify-content: center; gap: .4rem; }
  .grade button { position: relative; padding-top: 1.5rem; }
  .grade .keycap { position: absolute; top: 4px; left: 50%; transform: translateX(-50%); min-width: 20px; height: 18px;
                   padding: 0 .28rem; font-size: .58rem; background: rgba(255,255,255,.2); color: #fff;
                   border-color: rgba(255,255,255,.85); box-shadow: 0 1px 0 rgba(0,0,0,.25); }
  .btn.arcade-btn .keycap { background: rgba(255,255,255,.18); color: #fff;
                            border-color: rgba(255,255,255,.85); box-shadow: 0 2px 0 rgba(0,0,0,.25); }
  .gd-opt { display: flex; align-items: center; gap: .5rem; }
  .gd-opt .keycap { color: var(--bleu); }
  .gd-opt.ok .keycap { background: #1e9e63; color: #fff; border-color: #0e5a37; box-shadow: 0 2px 0 #9fd7b9; }
  .gd-opt.ko .keycap { background: #d64253; color: #fff; border-color: #8a1c2a; box-shadow: 0 2px 0 #f2b8bf; }
  .arcade-opt .keycap { color: var(--bleu); }
  .arcade-opt.correct .keycap { background: #18794e; color: #fff; border-color: #0e5a37; box-shadow: 0 2px 0 #9fd7b9; }
  .arcade-opt.wrong .keycap { background: #d64253; color: #fff; border-color: #8a1c2a; box-shadow: 0 2px 0 #f2b8bf; }
  @media (hover: none) and (pointer: coarse) { .keycap { display: none; } }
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
  .chart.timeline { gap: .18rem; overflow-x: auto; padding-bottom: .25rem; scrollbar-width: thin; }
  .chart.timeline .fbar { flex: 1 0 33px; min-width: 33px; }
  @media (max-width: 560px) { .chart.timeline .fbar { flex-basis: 40px; min-width: 40px; } }
  .chart.timeline .fbar.due .fbar-l { font-size: .58rem; white-space: nowrap; letter-spacing: -.02em; }
  @media (min-width: 561px) and (max-width: 880px) {
    .chart.timeline .fbar.due .fbar-l { font-size: .52rem; }
  }
  .chart.timeline .fsep { flex: 0 0 2px; align-self: stretch; margin: 0 .14rem; border-left: 2px dashed #b9c9e6; }
  .modal-overlay { position: fixed; inset: 0; z-index: 80; display: flex; align-items: center; justify-content: center;
                   padding: 1.1rem; background: rgba(14, 26, 54, .55);
                   backdrop-filter: blur(3px); -webkit-backdrop-filter: blur(3px); }
  .modal-overlay[hidden] { display: none !important; }
  .modal { width: 100%; max-width: 430px; background: var(--creme); border: 2px solid var(--encre); border-radius: 20px;
           padding: 1.25rem 1.25rem 1.15rem; box-shadow: 0 8px 0 rgba(8, 20, 46, .35);
           animation: modal-pop .16s ease-out; }
  .modal-title { margin: 0 0 .55rem; font-family: var(--round); font-weight: 800; font-size: 1.12rem; color: var(--encre);
                 display: flex; align-items: center; gap: .55rem; }
  .modal-title::before { content: ""; width: 10px; height: 10px; border-radius: 3px; background: var(--jaune);
                         border: 2px solid var(--encre); transform: rotate(45deg); flex: 0 0 auto; }
  .modal-msg { margin: 0 0 1.1rem; font-size: .92rem; line-height: 1.5; color: #33415c; font-weight: 600; }
  .modal-actions { display: flex; justify-content: flex-end; gap: .55rem; flex-wrap: wrap; }
  .modal-actions .btn { display: inline-flex; align-items: center; justify-content: center; min-height: 42px;
                        padding: .42rem 1.1rem; }
  .modal .btn.danger { background: #e0483e; color: #fff; box-shadow: 0 4px 0 #972a23; }
  .modal .btn.danger:hover { background: #cc3b31; box-shadow: 0 5px 0 #9c2a24; }
  .modal .btn.danger:active { box-shadow: 0 1px 0 #972a23; }
  .modal .btn.ghost { background: #fff; box-shadow: 0 4px 0 #bfd0ea; }
  @keyframes modal-pop { from { transform: translateY(10px) scale(.97); opacity: 0; } to { transform: none; opacity: 1; } }
  @media (prefers-reduced-motion: reduce) { .modal { animation: none; } }
  .empty { color: var(--gris); }
  a:focus-visible, button:focus-visible, input:focus-visible, textarea:focus-visible, summary:focus-visible { outline: 3px solid #5b8def; outline-offset: 2px; }
  @media (max-width: 560px) {
    header { padding: 1.75rem 1rem 1.6rem; }
    main { padding: 1rem .65rem 3rem; }
    footer { padding: 0 .75rem 2.5rem; }
    .card { padding: 1rem .85rem; border-radius: 16px; }
    #review { padding: 1.35rem .85rem 1.2rem; }
    .stat { padding: .52rem .58rem; }
    .chip { min-height: 36px; padding: .3rem .75rem; }
    .btn, .play { min-height: 40px; }
    .arcade-tab { min-height: 40px; padding: .35rem .68rem; }
    .arcade-opt { min-height: 44px; }
    .match-card { min-height: 42px; }
    details.sync summary { min-height: 38px; display: flex; align-items: center; }
  }
  @media (prefers-reduced-motion: reduce) { *, *::before, *::after { transition-duration: .01ms !important; animation-duration: .01ms !important; } }
</style>
</head>
<body>
<header>
  <div class="head-inner">
    <p class="kicker" data-i18n="header.kicker">Français avec un tuteur · Révisions</p>
    <h1 data-i18n="header.h1">Mes progrès</h1>
    <p data-i18n="header.intro">Vos mots et expressions passent en révision espacée : chaque carte revient juste avant que vous ne l’oubliiez.
    Vos données restent dans ce navigateur (et peuvent se synchroniser, ci-dessous).</p>
  </div>
</header>
<nav class="prog-nav" id="prog-nav" aria-label="Sections de Mes progrès" data-i18n-attr="aria-label:nav.aria">
  <div class="prog-nav-inner">
    <div class="prog-nav-links">
      <a href="#review" data-i18n="nav.review">Réviser</a>
      <a href="#jeux" data-i18n="nav.arcade">Salle de jeux</a>
      <a href="#parcours" data-i18n="nav.path">Parcours</a>
      <a href="#suivi" data-i18n="nav.track">Suivi</a>
      <a href="#sauvegarde" data-i18n="nav.save">Sauvegarde</a>
    </div>
    <div class="lang-switch" role="group" aria-label="Langue / Language / 语言">
      <button type="button" data-lang-btn="fr" aria-pressed="true">FR</button>
      <button type="button" data-lang-btn="en" aria-pressed="false">EN</button>
      <button type="button" data-lang-btn="zh" aria-pressed="false">中文</button>
    </div>
  </div>
</nav>
<main>
  <div class="prog-links" role="navigation" aria-label="Raccourcis" data-i18n-attr="aria-label:nav.shortcutsAria">
    <a class="review-banner lessons" href="index.html">
      <span class="b-ico" aria-hidden="true"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" focusable="false"><path d="M12 6.5C10 5 7 4.4 4 4.4V18c3 0 6 .6 8 2 2-1.4 5-2 8-2V4.4c-3 0-6 .6-8 2.1z"/><path d="M12 6.5V20"/></svg></span>
      <span class="b-txt"><span data-i18n="banner.lessons">Toutes les leçons : vidéos, dialogues et exercices.</span><strong data-i18n="banner.lessonsCta">← Toutes les leçons</strong></span>
    </a>
    <a class="review-banner parcours" href="parcours.html">
      <span class="b-ico" aria-hidden="true"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" focusable="false"><path d="M9 4L3 6v14l6-2 6 2 6-2V4l-6 2-6-2zM9 4v14M15 6v14"/></svg></span>
      <span class="b-txt"><span data-i18n="banner.parcours">Le parcours de grammaire, du A1 au C2.</span><strong data-i18n="banner.parcoursCta">Parcours A1 → C2 →</strong></span>
    </a>
    <a class="review-banner games" href="#jeux">
      <span class="b-ico" aria-hidden="true"><svg viewBox="0 0 24 24" aria-hidden="true" focusable="false"><path d="M13 2 4 14h6l-1 8 9-12h-6z" fill="currentColor" stroke="currentColor" stroke-width="1.2" stroke-linejoin="round"/></svg></span>
      <span class="b-txt"><span data-i18n="banner.arcade">Quiz éclair, association, course au chrono.</span><strong data-i18n="banner.arcadeCta">Salle de jeux →</strong></span>
    </a>
  </div>
  <div class="stats" id="stats"></div>
  <div id="resume" class="resume-banner" hidden></div>

  <div class="card quests-card" id="quests-card">
    <div class="quests-head"><h3 data-i18n="quest.title">Quêtes du jour</h3><span class="note" id="quest-streak"></span></div>
    <div class="quests-list" id="quests"></div>
    <p class="quests-week" id="quests-week"></p>
  </div>

  <div class="review-tools">
    <div class="chips" id="filters"></div>
    <label class="autoplay-opt" title="Jouer automatiquement l’audio de la carte quand la réponse est affichée" data-i18n-attr="title:review.autoplayTitle">
      <input type="checkbox" id="autoplay" role="switch">
      <span data-i18n="review.autoplay">Lecture auto à l’affichage</span>
    </label>
  </div>

  <div class="card" id="review">
    <div class="progress-line"><span id="qcount"></span><span style="flex:1"></span><span id="qnext"></span></div>
    <div class="bar"><i id="qbar"></i></div>
    <div id="qbody"></div>
  </div>

  <h2 id="jeux" data-i18n="arcade.title">Salle de jeux</h2>
  <div class="card arcade" id="arcade" data-chrono-ms="45000">
    <div class="arcade-top">
      <div class="arcade-host">
        <span class="arcade-piaf" aria-hidden="true"><svg viewBox="0 0 140 140" focusable="false"><path d="M96 94c14 3 24 11 28 24-14 3-28-2-35-12" fill="#2f6fc4" stroke="#0e2250" stroke-width="3.5" stroke-linejoin="round"/><path d="M22 62c0-24 18-44 44-44 26 0 46 18 46 44 0 6-1 12-3 17-8 18-27 28-47 28-24 0-40-18-40-45z" fill="#6cc0ff" stroke="#0e2250" stroke-width="3.5"/><path d="M34 44c7-12 19-19 33-20" fill="none" stroke="#d9f0ff" stroke-width="6" stroke-linecap="round" opacity=".85"/><circle cx="85" cy="64" r="5.5" fill="#0e2250"/><circle cx="87" cy="62" r="2" fill="#fff"/><path d="M100 72l20 7-20 8z" fill="#ffc93c" stroke="#0e2250" stroke-width="3.5" stroke-linejoin="round"/><path d="M48 82c10 7 21 9 31 5" fill="none" stroke="#2f6fc4" stroke-width="3.5" stroke-linecap="round" opacity=".55"/><path d="M58 112v9M80 112v9" stroke="#ffb020" stroke-width="4.5" stroke-linecap="round"/><path d="M52 121h12M74 121h12" stroke="#ffb020" stroke-width="4.5" stroke-linecap="round"/></svg></span>
        <div>
          <p class="arcade-kicker" data-i18n="arcade.kicker">Arcade des révisions</p>
          <p class="arcade-sub" id="arcade-pool"></p>
        </div>
      </div>
      <div class="arcade-best" id="arcade-best"></div>
    </div>
    <div class="arcade-tabs" id="arcade-tabs" role="tablist" aria-label="Jeux de la salle" data-i18n-attr="aria-label:arcade.tabsAria">
      <button type="button" class="arcade-tab on" data-game="quiz" role="tab" aria-selected="true"><svg class="arcade-tab-ico" viewBox="0 0 24 24" aria-hidden="true" focusable="false"><path d="M13 2 4 14h6l-1 8 9-12h-6z" fill="currentColor" stroke="currentColor" stroke-width="1.2" stroke-linejoin="round"/></svg><span data-i18n="arcade.tab.quiz">Quiz éclair</span></button>
      <button type="button" class="arcade-tab" data-game="match" role="tab" aria-selected="false"><svg class="arcade-tab-ico" viewBox="0 0 24 24" aria-hidden="true" focusable="false"><path d="M19.4 13a2 2 0 0 0 0-4V6a2 2 0 0 0-2-2h-3a2 2 0 0 1-4 0H7a2 2 0 0 0-2 2v3a2 2 0 0 1 0 4v3a2 2 0 0 0 2 2h3a2 2 0 0 1 4 0h3a2 2 0 0 0 2-2v-3z" fill="none" stroke="currentColor" stroke-width="2.1" stroke-linejoin="round"/></svg><span data-i18n="arcade.tab.match">Association</span></button>
      <button type="button" class="arcade-tab" data-game="chrono" role="tab" aria-selected="false"><svg class="arcade-tab-ico" viewBox="0 0 24 24" aria-hidden="true" focusable="false"><circle cx="12" cy="13" r="8" fill="none" stroke="currentColor" stroke-width="2.1"/><path d="M12 9v4l2.5 1.5M9 2h6M12 2v3" fill="none" stroke="currentColor" stroke-width="2.1" stroke-linecap="round" stroke-linejoin="round"/></svg><span data-i18n="arcade.tab.chrono">Course au chrono</span></button>
    </div>
    <div class="arcade-stage" id="arcade-stage" role="tabpanel"></div>
  </div>

  <h2 id="parcours" data-i18n="lessonStatus.title">Parcours des leçons</h2>
  <div class="card" id="lesson-status"></div>

  <h2 id="suivi" data-i18n="history.title">Historique</h2>
  <div class="card">
    <div class="cal" id="calendar"></div>
    <div class="chart hist timeline" id="history"></div>
    <p class="note" data-i18n="history.note">Calendrier des activités (révisions, jeux, exercices), 14 derniers jours d’activité puis cartes à réviser par période — les retards comptent dans « Auj. » ; le filtre de leçon s’applique.</p>
  </div>

  <h2 data-i18n="activity.title">Activité récente</h2>
  <div class="card"><table class="act" id="activity"><tbody></tbody></table></div>

  <h2 data-i18n="priv.title">Mes leçons privées</h2>
  <div class="card" id="priv">
    <p class="note" style="margin-top:0;" data-i18n="priv.desc">Vos cours particuliers (tuteur, visio…) : donnez-leur un nom et un lien
    (visio, document partagé, enregistrement), puis ajoutez les mots vus en cours — ils rejoignent vos révisions,
    ont leur propre filtre et se synchronisent avec votre compte.</p>
    <div id="priv-list"></div>
    <button class="btn" id="priv-new" type="button" data-i18n="priv.new">+ Nouvelle leçon privée</button>
    <form id="priv-form" class="pform" hidden>
      <input type="hidden" id="pf-id">
      <label><span data-i18n="priv.nameLabel">Nom de la leçon *</span>
        <input id="pf-name" required maxlength="120" placeholder="ex. Cours avec Marie — le subjonctif" autocomplete="off" data-i18n-attr="placeholder:priv.namePh"></label>
      <label><span data-i18n="priv.urlLabel">Lien (visio, document, enregistrement…)</span>
        <input id="pf-url" inputmode="url" placeholder="https://…" autocomplete="off"></label>
      <label><span data-i18n="priv.dateLabel">Date</span>
        <input id="pf-date" type="date"></label>
      <label><span data-i18n="priv.notesLabel">Notes</span>
        <textarea id="pf-notes" rows="2" maxlength="2000" placeholder="Sujets abordés, devoirs…" data-i18n-attr="placeholder:priv.notesPh"></textarea></label>
      <div class="row">
        <button class="btn" type="submit" id="pf-save" data-i18n="priv.save">Enregistrer</button>
        <button class="btn ghost" type="button" id="pf-cancel" data-i18n="priv.cancel">Annuler</button>
        <span class="note" id="pf-msg"></span>
      </div>
    </form>
  </div>

  <h2 id="sauvegarde" data-i18n="save.title">Sauvegarde</h2>
  <div class="card">
    <p class="note" data-i18n="save.note">Exportez régulièrement votre fichier de progrès (il est petit) : c'est votre sauvegarde entre appareils.</p>
    <button class="btn" id="export" data-i18n="save.export">Exporter mes progrès (.json)</button>
    <label class="btn ghost" style="display:inline-block;margin-left:.5rem;"><span data-i18n="save.import">Importer…</span>
      <input type="file" id="import" accept="application/json" style="display:none;">
    </label>
    <span id="backup-msg" class="note"></span>
    <button class="btn danger" id="reset" style="margin-left:.5rem;" data-i18n="save.reset">Réinitialiser</button>
    <details class="sync" id="sync">
      <summary data-i18n="sync.summary">Synchronisation multi-appareils — Compte Google</summary>
      <p class="note" data-i18n-html="sync.desc">Connectez-vous avec Google : vos progrès sont liés à votre compte et vous suivent sur tous vos appareils
      (nécessite le Worker Cloudflare connecté, voir <code>cloudflare/README.md</code>).</p>
      <p class="note" id="sync-note" style="display:none;"></p>
      <div id="sync-out" style="display:none;">
        <div id="gsi-btn"></div>
      </div>
      <div id="sync-in" style="display:none;">
        <p class="note" style="margin:.2rem 0 .6rem;"><img id="sync-avatar" alt="" style="display:none;width:22px;height:22px;border-radius:50%;vertical-align:-6px;margin-right:.35rem;border:1px solid var(--bordure);"><span data-i18n="sync.connected">Connecté : </span><b id="sync-email"></b><br><span id="sync-last"></span></p>
        <button class="btn ghost" id="sync-off" data-i18n="sync.disconnect">Se déconnecter</button>
      </div>
      <span id="sync-msg" class="note"></span>
    </details>
    <script>if (location.hash === '#sync') document.getElementById('sync').open = true;</script>
  </div>
</main>
<footer data-i18n-html="footer.text">Progrès stockés localement (localStorage) par <code>srs.js</code> — composant partagé, réutilisé sur chaque page de leçon.</footer>

<script id="deck" type="application/json">{deck}</script>
<script type="application/json" id="i18n-data">{i18n}</script>
<script type="application/json" id="gram-explanations">{gram_expl}</script>
<script type="application/json" id="gram-drills">{gram_drills}</script>
<script src="config.js"></script>
<script src="srs.js"></script>
<script src="i18n.js"></script>
<script>
(function () {
  var DECK = JSON.parse(document.getElementById('deck').textContent);
  var DECK_BY_KEY = {};
  DECK.items.forEach(function (it) { DECK_BY_KEY[it.l + '|' + (it.k || it.t)] = it; });
  var GRAM_EXPL = {};
  try { GRAM_EXPL = JSON.parse(document.getElementById('gram-explanations').textContent) || {}; } catch (e) {}
  var GRAM_DRILLS = {};
  try { GRAM_DRILLS = JSON.parse(document.getElementById('gram-drills').textContent) || {}; } catch (e) {}
  var UI_I18N = {};
  try { UI_I18N = JSON.parse(document.getElementById('i18n-data').textContent) || {}; } catch (e) {}
  function T(key, vars) { return (typeof I18N !== 'undefined' && I18N) ? I18N.t(key, vars) : key; }
  function lang() { return (typeof I18N !== 'undefined' && I18N) ? I18N.getLang() : 'fr'; }
  function langLocale() { var l = lang(); return l === 'zh' ? 'zh-CN' : (l === 'en' ? 'en-GB' : 'fr-FR'); }

  function escHtml(str) {
    return String(str == null ? '' : str).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
  }
  function inlineFmt(text) {
    return escHtml(text).replace(/\*\*(.+?)\*\*/g, '<b>$1</b>').replace(/~~(.+?)~~/g, '<s>$1</s>');
  }
  function explanationHtml(e, lng) {
    if (!e) return '';
    var parts = ['<p class="ex-intro">' + inlineFmt(e.intro) + '</p>'];
    parts.push('<h5>' + escHtml(T('ex.rules')) + '</h5><ul>' + (e.regles || []).map(function (r) {
      return '<li>' + inlineFmt(r) + '</li>';
    }).join('') + '</ul>');
    if (e.forme && e.forme.length) {
      parts.push('<h5>' + escHtml(T('ex.form')) + '</h5><div class="ex-forme">' + e.forme.map(function (f) {
        return '<div>' + inlineFmt(f) + '</div>';
      }).join('') + '</div>');
    }
    parts.push('<h5>' + escHtml(T('ex.examples')) + '</h5><ul class="ex-ex">' + (e.exemples || []).map(function (x) {
      var tr = lng === 'zh' ? (x.zh || x.en || '') : (x.en || x.zh || '');
      return '<li><span class="fr">' + inlineFmt(x.fr) + '</span><span class="en">' + inlineFmt(tr) + '</span></li>';
    }).join('') + '</ul>');
    parts.push('<h5>' + escHtml(T('ex.pitfalls')) + '</h5><ul class="ex-pieges">' + (e.pieges || []).map(function (p) {
      return '<li>' + inlineFmt(p) + '</li>';
    }).join('') + '</ul>');
    if (e.astuce) parts.push('<p class="ex-astuce"><b>' + escHtml(T('ex.tip')) + '</b> ' + inlineFmt(e.astuce) + '</p>');
    return '<div class="expl-block">' + parts.join('') + '</div>';
  }
  function gramDeckItem(m) {
    return DECK_BY_KEY[(m.lesson || '') + '|' + (m.key || '')];
  }
  function grammarExplanationHtml(m) {
    var lng = lang();
    var di = gramDeckItem(m);
    var gp = (m.gp && m.gp.length) ? m.gp : ((di && di.gp) || []);
    var table = GRAM_EXPL[lng] || {};
    var parts = [];
    gp.forEach(function (id) { if (table[id]) parts.push(explanationHtml(table[id], lng)); });
    return parts.join('');
  }

  function rotateCopy(list, n) {
    if (!list.length) return [];
    n = ((n % list.length) + list.length) % list.length;
    return list.slice(n).concat(list.slice(0, n));
  }
  function grammarDrillQuestions(m, item) {
    var di = gramDeckItem(m);
    var gp = (m.gp && m.gp.length) ? m.gp : ((di && di.gp) || []);
    var seed = item ? ((item.reps || 0) + (item.lapses || 0) + (item.st || 0)) : 0;
    var lists = [];
    gp.forEach(function (id, k) {
      var bank = GRAM_DRILLS[id];
      if (bank && bank.length) {
        var own = [], other = [];
        bank.forEach(function (q) { (q.l && q.l === m.lesson ? own : other).push(q); });
        lists.push(rotateCopy(own, seed + k).concat(rotateCopy(other, seed + k)));
      }
    });
    if (!lists.length) return null;
    var out = [];
    var guard = 0;
    while (out.length < 3 && guard < 20) {
      var added = false;
      for (var i = 0; i < lists.length && out.length < 3; i++) {
        if (lists[i].length) { out.push(lists[i].shift()); added = true; }
      }
      if (!added) break;
      guard++;
    }
    return out.length ? out : null;
  }

  function ansNorm(s) {
    return String(s == null ? '' : s)
      .toLowerCase()
      .replace(/[\\u2019\\u2018\\u02bc]/g, "'")
      .replace(/[\\u2010\\u2011\\u2012\\u2013\\u2014-]/g, ' ')
      .replace(/[.,!?;:«»"“”()[\\]{}…]/g, ' ')
      .replace(/\\s+/g, ' ')
      .trim();
  }
  function ansDeacc(s) {
    return s.normalize('NFD').replace(/[\\u0300-\\u036f]/g, '');
  }
  function fillVerdict(given, accepted) {
    var g = ansNorm(given);
    var i;
    if (!g) return { state: 'ko', correct: accepted[0] || '' };
    for (i = 0; i < accepted.length; i++) {
      if (g === ansNorm(accepted[i])) return { state: 'ok', correct: accepted[i] };
    }
    var gd = ansDeacc(g);
    for (i = 0; i < accepted.length; i++) {
      if (gd === ansDeacc(ansNorm(accepted[i]))) return { state: 'almost', correct: accepted[i] };
    }
    var gc = gd.replace(/['\\s]/g, '');
    for (i = 0; i < accepted.length; i++) {
      if (gc === ansDeacc(ansNorm(accepted[i])).replace(/['\\s]/g, '')) {
        return { state: 'almost', correct: accepted[i] };
      }
    }
    return { state: 'ko', correct: accepted[0] || '' };
  }
  var GRADE_KEYS = ['grade.0', 'grade.1', 'grade.2', 'grade.3'];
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

  function reviewInProgress() {
    if (flipped) return true;
    if (!drillState) return false;
    return !!(drillState.finished || drillState.idx > 0 || drillState.results.length || drillState.input);
  }

  function onSync(d, err, changed) {
    if (d) doc = d;
    if (changed) {
      if (pos === 0 && !reviewInProgress()) buildQueue();
      renderAll();
    }
    if (err === 'auth') {
      SRS.clearSession();
      document.getElementById('sync-msg').textContent = T('sync.expired');
      if (SRS.renderAccountChip) SRS.renderAccountChip();
    }
    renderAccount();
  }
  SRS.syncNow(onSync);
  window.addEventListener('focus', function () { SRS.syncNow(onSync); });
  document.addEventListener('srs-sync', function (e) {
    var d = e.detail || {};
    onSync(d.doc, d.err, d.changed);
  });
  document.addEventListener('srs-auth', function () { renderAccount(); });

  var queue = [];
  var pos = 0;
  var done = 0;
  var flipped = false;
  var drillState = null;

  function itemsMatching() {
    return SRS.dueItems(doc, lessonFilter || null);
  }

  function buildQueue() {
    queue = itemsMatching();
    pos = 0;
    done = 0;
    flipped = false;
    drillState = null;
  }

  function renderStats() {
    var s = SRS.stats(doc, lessonFilter || null);
    var st = SRS.streak(doc);
    var el = document.getElementById('stats');
    el.innerHTML = '';
    [['stat.due', s.due], ['stat.new', s.fresh], ['stat.learning', s.learning],
     ['stat.known', s.known], ['stat.reviews', s.reviews], ['stat.streak', st]]
      .forEach(function (p) {
        var d = document.createElement('div');
        d.className = 'stat';
        d.innerHTML = '<div class="n">' + p[1] + '</div><div class="l">' + T(p[0]) + '</div>';
        el.appendChild(d);
      });
  }

  function lessonTitle(f) {
    for (var i = 0; i < DECK.lessons.length; i++) if (DECK.lessons[i].f === f) return DECK.lessons[i].t;
    if (SRS.isPrivLesson(f)) {
      var L = (doc.priv || {})[f.slice(SRS.privLessonId('').length)];
      return L && !L.deleted ? L.name : T('filter.privateTitle');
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
    var opts = [{ f: '', t: T('filter.all') }].concat(DECK.lessons.map(function (L) { return { f: L.f, t: L.t }; }))
      .concat(privs.map(function (L) { return { f: SRS.privLessonId(L.id), t: L.name, p: true }; }));
    opts.forEach(function (o) {
      var b = document.createElement('button');
      b.className = 'chip' + (o.p ? ' priv' : '') + (lessonFilter === o.f ? ' on' : '');
      if (o.p) b.title = T('filter.privateTitle');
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
    if (min < 60) return T('ivl.min', { n: min });
    var h = Math.round(ms / 3600000);
    if (h < 24) return T('ivl.h', { n: h });
    return T('ivl.d', { n: Math.round(ms / DAY) });
  }

  function previewIvl(item, g) {
    var c = {};
    for (var k in item) c[k] = item[k];
    SRS.grade(c, g);
    return fmtIvl(c.due - Date.now());
  }

  var calView = null;

  function dateKey(d) {
    return d.getFullYear() + '-' + d.getMonth() + '-' + d.getDate();
  }

  function isoDateKey(d) {
    var m = d.getMonth() + 1, day = d.getDate();
    return d.getFullYear() + '-' + (m < 10 ? '0' + m : m) + '-' + (day < 10 ? '0' + day : day);
  }

  var calPop = null;
  function hideCalPop() {
    if (calPop) calPop.hidden = true;
  }
  function calPopBox() {
    if (!calPop) {
      calPop = document.createElement('div');
      calPop.className = 'cal-pop';
      calPop.setAttribute('role', 'tooltip');
      calPop.hidden = true;
      document.body.appendChild(calPop);
    }
    return calPop;
  }
  function calEventText(ev) {
    if (ev.kind === 'exo') {
      return T('calendar.exoItem', {
        id: ev.id || '?', score: ev.score == null ? '?' : ev.score,
        total: ev.total == null ? '?' : ev.total
      });
    }
    if (ev.kind === 'game') {
      var game = T('arcade.tab.' + ev.game);
      if (game === 'arcade.tab.' + ev.game) game = ev.game || '';
      return T('calendar.gameItem', {
        game: game, term: ev.term || '',
        result: T(ev.ok ? 'calendar.ok' : 'calendar.ko')
      });
    }
    var grade = T('grade.' + ev.g);
    if (grade === 'grade.' + ev.g) grade = '';
    return T('calendar.revItem', { term: ev.term || '', grade: grade });
  }
  function showCalPop(cell, date, rec) {
    var pop = calPopBox();
    pop.innerHTML = '';
    var head = document.createElement('div');
    head.className = 'cal-pop-head';
    var dt = document.createElement('div');
    dt.className = 'cal-pop-date';
    dt.textContent = date.toLocaleDateString(langLocale(), { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' });
    head.appendChild(dt);
    var total = document.createElement('div');
    total.className = 'cal-pop-total';
    total.textContent = T('calendar.dayTotal', { n: rec.n });
    head.appendChild(total);
    pop.appendChild(head);
    if (!rec.n) {
      var empty = document.createElement('p');
      empty.className = 'cal-pop-empty';
      empty.textContent = T('calendar.noActivity');
      pop.appendChild(empty);
    } else {
      var br = document.createElement('div');
      br.className = 'cal-pop-break';
      [['rev', rec.rev], ['game', rec.game], ['exo', rec.exo]].forEach(function (pair) {
        if (!pair[1]) return;
        var tag = document.createElement('span');
        tag.className = 'cal-tag ' + pair[0];
        tag.textContent = T('calendar.' + pair[0], { n: pair[1] });
        br.appendChild(tag);
      });
      pop.appendChild(br);
      var list = document.createElement('ul');
      list.className = 'cal-pop-list';
      var events = rec.events.slice().reverse();
      events.slice(0, 5).forEach(function (ev) {
        var li = document.createElement('li');
        li.textContent = calEventText(ev);
        list.appendChild(li);
      });
      pop.appendChild(list);
      if (events.length > 5) {
        var more = document.createElement('div');
        more.className = 'cal-pop-more';
        more.textContent = T('calendar.moreEvents', { n: events.length - 5 });
        pop.appendChild(more);
      }
    }
    pop.hidden = false;
    var r = cell.getBoundingClientRect();
    var w = pop.offsetWidth || 280, h = pop.offsetHeight || 170;
    var vw = window.innerWidth || 800, vh = window.innerHeight || 600;
    var left = Math.max(8, Math.min(r.left + r.width / 2 - w / 2, vw - w - 8));
    var top = r.bottom + 8;
    if (top + h > vh - 8) top = Math.max(8, r.top - h - 8);
    pop.style.left = left + 'px';
    pop.style.top = top + 'px';
  }
  function bindCalCell(cell, date, rec) {
    var tip = cell.title;
    cell.addEventListener('mouseenter', function () { cell.title = ''; showCalPop(cell, date, rec); });
    cell.addEventListener('mouseleave', function () { hideCalPop(); cell.title = tip; });
    cell.addEventListener('focus', function () { showCalPop(cell, date, rec); });
    cell.addEventListener('blur', hideCalPop);
  }

  function renderCalendar() {
    hideCalPop();
    var el = document.getElementById('calendar');
    if (!el) return;
    var today = new Date();
    if (!calView) calView = { y: today.getFullYear(), m: today.getMonth() };
    var counts = {};
    doc.activity.forEach(function (e) {
      if (!e || !e.t) return;
      if (lessonFilter && e.lesson !== lessonFilter) return;
      var d = new Date(e.t);
      var k = dateKey(d);
      var c = counts[k] || (counts[k] = { n: 0, rev: 0, game: 0, exo: 0, events: [] });
      c.n++;
      if (e.k === 'exo') {
        c.exo++;
        c.events.push({ kind: 'exo', t: e.t, lesson: e.lesson, id: e.id, score: e.score, total: e.total });
      } else if (e.game) {
        c.game++;
        c.events.push({ kind: 'game', t: e.t, game: e.game, term: e.term, ok: e.ok, g: e.g });
      } else {
        c.rev++;
        c.events.push({ kind: 'rev', t: e.t, term: e.term, g: e.g });
      }
    });
    var first = new Date(calView.y, calView.m, 1);
    var daysInMonth = new Date(calView.y, calView.m + 1, 0).getDate();
    var startDow = (first.getDay() + 6) % 7;
    var isCurrent = calView.y === today.getFullYear() && calView.m === today.getMonth();
    var monthMax = 1;
    var monthTotal = 0;
    var activeDays = 0;
    for (var day = 1; day <= daysInMonth; day++) {
      var c0 = counts[dateKey(new Date(calView.y, calView.m, day))];
      if (!c0) continue;
      if (c0.n > monthMax) monthMax = c0.n;
      if (c0.n) { activeDays++; monthTotal += c0.n; }
    }
    el.innerHTML = '';

    var head = document.createElement('div');
    head.className = 'cal-head';
    var prev = document.createElement('button');
    prev.type = 'button';
    prev.className = 'cal-nav cal-prev';
    prev.textContent = '‹';
    prev.title = T('calendar.prev');
    prev.setAttribute('aria-label', T('calendar.prev'));
    prev.addEventListener('click', function () {
      var d = new Date(calView.y, calView.m - 1, 1);
      calView = { y: d.getFullYear(), m: d.getMonth() };
      renderCalendar();
    });
    var month = document.createElement('div');
    month.className = 'cal-month';
    month.textContent = first.toLocaleDateString(langLocale(), { month: 'long', year: 'numeric' });
    var next = document.createElement('button');
    next.type = 'button';
    next.className = 'cal-nav cal-next';
    next.textContent = '›';
    next.title = T('calendar.next');
    next.setAttribute('aria-label', T('calendar.next'));
    next.addEventListener('click', function () {
      var d = new Date(calView.y, calView.m + 1, 1);
      calView = { y: d.getFullYear(), m: d.getMonth() };
      renderCalendar();
    });
    var todayBtn = document.createElement('button');
    todayBtn.type = 'button';
    todayBtn.className = 'cal-today';
    todayBtn.textContent = T('calendar.today');
    todayBtn.title = T('calendar.today');
    if (isCurrent) todayBtn.disabled = true;
    todayBtn.addEventListener('click', function () {
      calView = { y: today.getFullYear(), m: today.getMonth() };
      renderCalendar();
    });
    head.appendChild(prev);
    head.appendChild(month);
    head.appendChild(next);
    head.appendChild(todayBtn);
    el.appendChild(head);

    var meta = document.createElement('div');
    meta.className = 'cal-meta';
    meta.textContent = monthTotal
      ? T('calendar.monthSummary', { n: monthTotal, days: activeDays })
      : T('calendar.monthEmpty');
    el.appendChild(meta);

    var dow = document.createElement('div');
    dow.className = 'cal-dow';
    T('calendar.weekdays').split(' ').forEach(function (w) {
      var c = document.createElement('div');
      c.textContent = w;
      dow.appendChild(c);
    });
    el.appendChild(dow);

    var grid = document.createElement('div');
    grid.className = 'cal-grid';
    for (var b = 0; b < startDow; b++) {
      var blank = document.createElement('div');
      blank.className = 'cal-day blank';
      grid.appendChild(blank);
    }
    for (var dayN = 1; dayN <= daysInMonth; dayN++) {
      var date = new Date(calView.y, calView.m, dayN);
      var key = dateKey(date);
      var c = counts[key] || { n: 0, rev: 0, game: 0, exo: 0, events: [] };
      var cell = document.createElement('button');
      cell.type = 'button';
      var level = c.n ? Math.max(1, Math.min(4, Math.ceil(4 * c.n / monthMax))) : 0;
      cell.className = 'cal-day' + (c.n ? ' has l' + level : '') +
        (dateKey(date) === dateKey(today) ? ' today' : '');
      cell.setAttribute('data-date', isoDateKey(date));
      cell.setAttribute('data-count', String(c.n));
      var dateLabel = date.toLocaleDateString(langLocale(), { weekday: 'long', day: 'numeric', month: 'long' });
      var tip = c.n
        ? T('calendar.tip', { date: dateLabel, n: c.n, rev: c.rev, game: c.game, exo: c.exo })
        : T('calendar.tipZero', { date: dateLabel });
      cell.title = tip;
      cell.setAttribute('aria-label', tip);
      bindCalCell(cell, date, c);
      var num = document.createElement('span');
      num.className = 'cal-num';
      num.textContent = dayN;
      cell.appendChild(num);
      if (c.n) {
        var cnt = document.createElement('span');
        cnt.className = 'cal-count';
        cnt.textContent = c.n;
        cell.appendChild(cnt);
      }
      grid.appendChild(cell);
    }
    var cells = startDow + daysInMonth;
    while (cells % 7) {
      var tail = document.createElement('div');
      tail.className = 'cal-day blank';
      grid.appendChild(tail);
      cells++;
    }
    el.appendChild(grid);

    var foot = document.createElement('div');
    foot.className = 'cal-foot';
    var hint = document.createElement('span');
    hint.className = 'cal-hint';
    hint.textContent = T('calendar.hint');
    foot.appendChild(hint);
    var legend = document.createElement('span');
    legend.className = 'cal-legend';
    var less = document.createElement('span');
    less.textContent = T('calendar.legendLess');
    legend.appendChild(less);
    for (var li = 1; li <= 4; li++) {
      var sw = document.createElement('i');
      sw.className = 'cal-sw l' + li;
      legend.appendChild(sw);
    }
    var more = document.createElement('span');
    more.textContent = T('calendar.legendMore');
    legend.appendChild(more);
    foot.appendChild(legend);
    el.appendChild(foot);
  }

  function renderHistory() {
    var el = document.getElementById('history');
    if (!el) return;
    var DAYS = 14;
    var nowD = new Date();
    var buckets = [];
    var idx = {};
    for (var i = DAYS - 1; i >= 0; i--) {
      var d = new Date(nowD.getFullYear(), nowD.getMonth(), nowD.getDate() - i);
      idx[dateKey(d)] = buckets.length;
      buckets.push({ d: d, label: String(d.getDate()), count: 0 });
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

    var eod = new Date();
    eod.setHours(23, 59, 59, 999);
    var due = [
      [T('forecast.today'), eod.getTime(), 0],
      [T('forecast.tomorrow'), eod.getTime() + DAY, 0],
      [T('forecast.d23'), eod.getTime() + 3 * DAY, 0],
      [T('forecast.d47'), eod.getTime() + 7 * DAY, 0],
      [T('forecast.d7'), Infinity, 0]
    ];
    Object.keys(doc.items).forEach(function (k) {
      var it = doc.items[k];
      if (lessonFilter && it.meta && it.meta.lesson !== lessonFilter) return;
      for (var j = 0; j < due.length; j++) {
        if (it.due <= due[j][1]) { due[j][2]++; break; }
      }
    });
    var maxDue = 1;
    due.forEach(function (b) { if (b[2] > maxDue) maxDue = b[2]; });

    el.innerHTML = '';
    buckets.forEach(function (b, bi) {
      var w = document.createElement('div');
      w.className = 'fbar act' + (bi === buckets.length - 1 ? ' today' : '');
      w.title = T('history.tooltip', {
        date: b.d.toLocaleDateString(langLocale(), { weekday: 'long', day: 'numeric', month: 'long' }),
        n: b.count
      });
      var pct = b.count ? Math.max(5, Math.round(100 * b.count / max)) : 0;
      w.innerHTML = '<div class="fbar-n">' + b.count + '</div>'
        + '<div class="fbar-track"><i style="height:' + pct + '%"></i></div>'
        + '<div class="fbar-l">' + b.label + '</div>';
      el.appendChild(w);
    });
    var sep = document.createElement('div');
    sep.className = 'fsep';
    sep.setAttribute('aria-hidden', 'true');
    el.appendChild(sep);
    due.forEach(function (b, di) {
      var w = document.createElement('div');
      w.className = 'fbar due' + (di === 0 && b[2] > 0 ? ' hot' : '');
      w.title = T('forecast.tooltip', { label: b[0], n: b[2] });
      var pct = b[2] ? Math.max(6, Math.round(100 * b[2] / maxDue)) : 0;
      w.innerHTML = '<div class="fbar-n">' + b[2] + '</div>'
        + '<div class="fbar-track"><i style="height:' + pct + '%"></i></div>'
        + '<div class="fbar-l">' + b[0] + '</div>';
      el.appendChild(w);
    });
  }

  var audioEl = null;
  var sfxCtx = null;
  function playCorrectSound() {
    try {
      var AC = window.AudioContext || window.webkitAudioContext;
      if (!AC) return;
      if (!sfxCtx) sfxCtx = new AC();
      if (sfxCtx.state === 'suspended' && sfxCtx.resume) {
        var resumed = sfxCtx.resume();
        if (resumed && resumed.catch) resumed.catch(function () {});
      }
      var t0 = sfxCtx.currentTime || 0;
      var notes = [523.25, 659.25, 783.99, 1046.5];
      notes.forEach(function (freq, i) {
        var osc = sfxCtx.createOscillator();
        var gain = sfxCtx.createGain();
        var start = t0 + i * 0.065;
        osc.type = i === notes.length - 1 ? 'triangle' : 'sine';
        osc.frequency.value = freq;
        if (gain.gain.setValueAtTime) {
          gain.gain.setValueAtTime(0.0001, start);
          gain.gain.exponentialRampToValueAtTime(0.11, start + 0.012);
          gain.gain.exponentialRampToValueAtTime(0.0001, start + 0.3);
        } else {
          gain.gain.value = 0.11;
        }
        osc.connect(gain);
        gain.connect(sfxCtx.destination);
        osc.start(start);
        osc.stop(start + 0.32);
      });
    } catch (e) {}
  }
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

  function drillGrade() {
    if (!drillState) return 0;
    var total = drillState.qs.length;
    var score = 0;
    drillState.results.forEach(function (r) { if (r && r.ok) score++; });
    if (total && score === total) return 3;
    if (total && score / total >= 0.66) return 2;
    if (score >= 1) return 1;
    return 0;
  }
  function drillScore() {
    var n = 0;
    if (drillState) drillState.results.forEach(function (r) { if (r && r.ok) n++; });
    return n;
  }
  function grammarFeedbackWhy(q) {
    var table = GRAM_EXPL[lang()] || {};
    var e = q && q.c ? table[q.c] : null;
    return e && e.intro ? e.intro : '';
  }
  function answerDrillChoice(i, q) {
    if (!drillState || drillState.results[drillState.idx]) return;
    var picked = (q.options || [])[i];
    var ok = (q.correct || []).indexOf(picked) >= 0;
    if (ok) playCorrectSound();
    drillState.results[drillState.idx] = { ok: ok, given: i, answer: (q.correct || [])[0] || '' };
    renderCard();
  }
  function answerDrillFill(val, q) {
    if (!drillState || drillState.results[drillState.idx]) return;
    var v = fillVerdict(val, q.answers || []);
    if (v.state === 'ok') playCorrectSound();
    drillState.results[drillState.idx] = {
      ok: v.state === 'ok', almost: v.state === 'almost',
      given: String(val == null ? '' : val), answer: v.correct
    };
    drillState.input = String(val == null ? '' : val);
    renderCard();
  }
  function drillNext() {
    if (!drillState) return;
    if (drillState.idx + 1 < drillState.qs.length) {
      drillState.idx++;
      drillState.input = '';
      renderCard();
    } else {
      drillState.finished = true;
      renderCard();
    }
  }
  function finishDrill() {
    if (!drillState) return;
    var g = drillGrade();
    drillState = null;
    doGrade(g, true);
  }
  function removeCurrentCard(key, term) {
    if (!key || !doc.items[key]) return;
    openConfirmModal({
      title: T('review.remove'),
      message: T('review.removeConfirm', { term: term }),
      confirmLabel: T('modal.remove'),
      cancelLabel: T('modal.cancel'),
      onConfirm: function () { confirmRemoveCard(key, term); }
    });
  }
  function confirmRemoveCard(key, term) {
    if (!key || !doc.items[key]) return;
    SRS.removeItem(doc, key);
    SRS.save(doc);
    pos++;
    flipped = false;
    drillState = null;
    renderStats();
    renderCard();
    renderCalendar();
    renderHistory();
  }

  function grammarDrillRemove(wrap, key, m) {
    var foot = document.createElement('div');
    foot.className = 'gd-foot';
    var rm = document.createElement('button');
    rm.type = 'button';
    rm.className = 'btn danger gd-remove';
    rm.textContent = T('review.remove');
    rm.title = T('review.removeTitle');
    rm.addEventListener('click', function () { removeCurrentCard(key, m.term); });
    foot.appendChild(rm);
    wrap.appendChild(foot);
  }

  function renderDrillSummary(body, m, key, item) {
    var d = drillState;
    var total = d.qs.length;
    var score = drillScore();
    var g = drillGrade();
    var wrap = document.createElement('div');
    wrap.className = 'gd gd-summary-wrap';
    var head = document.createElement('div');
    head.className = 'gd-head';
    var title = document.createElement('div');
    title.className = 'gd-title';
    title.textContent = m.term;
    head.appendChild(title);
    wrap.appendChild(head);
    var sum = document.createElement('div');
    sum.className = 'gd-summary';
    var scoreEl = document.createElement('div');
    scoreEl.className = 'gd-score';
    scoreEl.textContent = score + '/' + total;
    sum.appendChild(scoreEl);
    var verdict = document.createElement('div');
    verdict.className = 'gd-verdict';
    verdict.textContent = T(score === total ? 'drill.perfect' : (score >= Math.ceil(total * 2 / 3) ? 'drill.good' : 'drill.retry'));
    sum.appendChild(verdict);
    var msg = document.createElement('div');
    msg.className = 'note';
    msg.textContent = T('drill.summary', { score: score, total: total }) + ' · ' +
      T('drill.schedule', { grade: T('grade.' + g), ivl: previewIvl(item, g) });
    sum.appendChild(msg);
    wrap.appendChild(sum);
    var actions = document.createElement('div');
    actions.className = 'gd-actions gd-actions-center';
    var cont = document.createElement('button');
    cont.type = 'button';
    cont.className = 'btn gd-continue';
    cont.textContent = T('drill.continue');
    cont.appendChild(keycap(T('key.enter')));
    cont.addEventListener('click', finishDrill);
    actions.appendChild(cont);
    wrap.appendChild(actions);
    var ficheHtml = grammarExplanationHtml(m);
    if (ficheHtml || m.example) {
      var det = document.createElement('details');
      det.className = 'gd-fiche';
      var sm = document.createElement('summary');
      sm.textContent = T('drill.rule');
      det.appendChild(sm);
      if (ficheHtml) {
        var fbox = document.createElement('div');
        fbox.className = 'expl rich';
        fbox.innerHTML = ficheHtml;
        det.appendChild(fbox);
      } else {
        var ftext = document.createElement('div');
        ftext.className = 'expl';
        ftext.textContent = m.example;
        det.appendChild(ftext);
      }
      wrap.appendChild(det);
    }
    grammarDrillRemove(wrap, key, m);
    body.appendChild(wrap);
  }

  function renderGrammarDrill(body, m, key, item) {
    var d = drillState;
    if (!d) return;
    if (d.finished) { renderDrillSummary(body, m, key, item); return; }
    var total = d.qs.length;
    var q = d.qs[d.idx];
    var res = d.results[d.idx] || null;
    var wrap = document.createElement('div');
    wrap.className = 'gd';
    wrap.setAttribute('data-drill', key);
    var head = document.createElement('div');
    head.className = 'gd-head';
    var title = document.createElement('div');
    title.className = 'gd-title';
    title.textContent = m.term;
    head.appendChild(title);
    var step = document.createElement('div');
    step.className = 'gd-step';
    step.textContent = T('drill.step', { i: d.idx + 1, n: total });
    head.appendChild(step);
    var dots = document.createElement('div');
    dots.className = 'gd-dots';
    for (var di = 0; di < total; di++) {
      var dot = document.createElement('i');
      var prevRes = d.results[di];
      dot.className = 'gd-dot' + (prevRes ? (prevRes.ok ? ' ok' : ' ko') : (di === d.idx ? ' on' : ''));
      dots.appendChild(dot);
    }
    head.appendChild(dots);
    wrap.appendChild(head);

    var box = document.createElement('div');
    box.className = 'gd-box';
    if (q.instr) {
      var instr = document.createElement('div');
      instr.className = 'gd-instr';
      instr.textContent = q.instr;
      box.appendChild(instr);
    }
    var prompt = document.createElement('div');
    prompt.className = 'gd-prompt';
    prompt.textContent = q.prompt;
    box.appendChild(prompt);

    var input = null;
    if (q.type === 'choice') {
      var opts = document.createElement('div');
      opts.className = 'gd-opts';
      (q.options || []).forEach(function (optText, i) {
        var b = document.createElement('button');
        b.type = 'button';
        b.className = 'gd-opt';
        b.textContent = optText;
        b.insertBefore(keycap(String(i + 1)), b.firstChild);
        var isCorrect = (q.correct || []).indexOf(optText) >= 0;
        if (res) {
          b.disabled = true;
          if (isCorrect) b.classList.add('ok');
          else if (res.given === i) b.classList.add('ko');
        }
        b.addEventListener('click', function () { answerDrillChoice(i, q); });
        opts.appendChild(b);
      });
      box.appendChild(opts);
    } else if (q.type === 'fill') {
      var row = document.createElement('div');
      row.className = 'gd-fill';
      input = document.createElement('input');
      input.type = 'text';
      input.className = 'gd-input';
      input.autocomplete = 'off';
      input.spellcheck = false;
      input.placeholder = T('drill.placeholder');
      input.setAttribute('aria-label', T('drill.answerLabel'));
      input.value = res ? res.given : (d.input || '');
      if (res) input.disabled = true;
      input.addEventListener('input', function () { d.input = input.value; });
      input.addEventListener('keydown', function (e) {
        if (e.key === 'Enter') {
          e.preventDefault();
          if (res) drillNext();
          else answerDrillFill(input.value, q);
        }
      });
      row.appendChild(input);
      if (!res) {
        var checkBtn = document.createElement('button');
        checkBtn.type = 'button';
        checkBtn.className = 'btn gd-check';
        checkBtn.textContent = T('drill.check');
        checkBtn.appendChild(keycap(T('key.enter')));
        checkBtn.addEventListener('click', function () { answerDrillFill(input.value, q); });
        row.appendChild(checkBtn);
      }
      box.appendChild(row);
    }
    wrap.appendChild(box);

    if (res) {
      var fb = document.createElement('div');
      fb.className = 'gd-fb ' + (res.ok ? 'ok' : 'ko');
      fb.textContent = res.ok ? T('drill.correct')
        : (res.almost ? T('drill.almost', { answer: res.answer }) : T('drill.wrong', { answer: res.answer }));
      if (!res.ok) {
        var why = grammarFeedbackWhy(q);
        if (why) {
          var whyEl = document.createElement('span');
          whyEl.className = 'gd-why';
          whyEl.textContent = why;
          fb.appendChild(whyEl);
        }
      }
      wrap.appendChild(fb);
    }

    var actions = document.createElement('div');
    actions.className = 'gd-actions';
    if (res) {
      var nextBtn = document.createElement('button');
      nextBtn.type = 'button';
      nextBtn.className = 'btn gd-next';
      nextBtn.textContent = T(d.idx + 1 >= total ? 'drill.finish' : 'drill.next');
      nextBtn.appendChild(keycap(T('key.enter')));
      nextBtn.addEventListener('click', drillNext);
      actions.appendChild(nextBtn);
    }
    wrap.appendChild(actions);
    grammarDrillRemove(wrap, key, m);
    body.appendChild(wrap);
    if (q.type === 'fill' && !res && input) {
      setTimeout(function () { try { input.focus(); } catch (e) {} }, 0);
    }
  }

  function renderCard() {
    var body = document.getElementById('qbody');
    var count = document.getElementById('qcount');
    var bar = document.getElementById('qbar');
    var next = document.getElementById('qnext');
    if (!queue.length) {
      var deckSize = Object.keys(doc.items).length;
      if (deckSize === 0) {
        body.innerHTML = '<div class="empty">' + T('review.emptyTitle') + '<br>'
          + T('review.emptyHelp')
          + '<br><br><button class="btn" id="add-all">' + T('review.addAll', { n: DECK.items.length }) + '</button></div>';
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
        body.innerHTML = '<div class="empty">' + T('review.nothingDue') + '</div>';
      }
      count.textContent = '';
      bar.style.width = '100%';
      next.textContent = '';
      return;
    }
    while (pos < queue.length && !doc.items[queue[pos]]) pos++;
    if (pos >= queue.length) {
      body.innerHTML = '<div class="empty">' + T('review.sessionDone', { n: done }) + '</div>';
      count.textContent = done + ' / ' + queue.length;
      bar.style.width = '100%';
      next.textContent = '';
      return;
    }
    var item = doc.items[queue[pos]];
    var m = item.meta;
    var curKey = queue[pos];
    count.textContent = (pos + 1) + ' / ' + queue.length;
    bar.style.width = (100 * pos / queue.length) + '%';
    next.textContent = '';
    body.innerHTML = '';
    var tag = document.createElement('div');
    tag.className = 'tag';
    var typeLbl = T('type.' + m.type);
    if (typeLbl === 'type.' + m.type) typeLbl = m.type;
    tag.textContent = [lessonTitle(m.lesson), typeLbl, m.level ? String(m.level).toUpperCase() : '']
      .filter(Boolean).join(' · ');
    body.appendChild(tag);
    if (m.type === 'grammaire') {
      if (!drillState || drillState.key !== curKey) {
        var qs = grammarDrillQuestions(m, item);
        drillState = (qs && qs.length)
          ? { key: curKey, qs: qs, idx: 0, results: [], input: '', finished: false }
          : null;
      }
      if (drillState) {
        renderGrammarDrill(body, m, curKey, item);
        return;
      }
    } else {
      drillState = null;
    }
    var front = document.createElement('div');
    front.className = 'front' + (m.type === 'grammaire' ? ' gram' : '');
    front.textContent = m.gloss || m.term;
    front.title = T('review.flipTitle');
    front.addEventListener('click', function () { flip(); });
    body.appendChild(front);
    var hint = document.createElement('div');
    hint.className = 'hint';
    hint.textContent = m.type === 'grammaire' ? T('review.hintGrammar')
      : (m.type === 'expression' ? T('review.hintExpr') : T('review.hintWord'));
    body.appendChild(hint);
    var back = document.createElement('div');
    back.className = 'back' + (m.type === 'grammaire' ? ' gram' : '');
    var term = document.createElement('div');
    term.className = 'term';
    term.textContent = m.term;
    back.appendChild(term);
    var gramHtml = m.type === 'grammaire' ? grammarExplanationHtml(m) : '';
    if (gramHtml) {
      var ex = document.createElement('div');
      ex.className = 'expl rich';
      ex.innerHTML = gramHtml;
      back.appendChild(ex);
    } else if (m.example) {
      var ex = document.createElement('div');
      ex.className = m.type === 'grammaire' ? 'expl' : 'ex';
      ex.textContent = m.example;
      back.appendChild(ex);
    }
    if (m.audio) {
      var pb = document.createElement('button');
      pb.className = 'play';
      pb.textContent = T('review.listen');
      pb.appendChild(keycap('R'));
      pb.addEventListener('click', function () { playAudio(m.audio); });
      back.appendChild(pb);
    }
    body.appendChild(back);
    var reveal = document.createElement('div');
    reveal.className = 'reveal';
    var rv = document.createElement('button');
    rv.className = 'btn';
    rv.textContent = T('review.showAnswer');
    rv.appendChild(keycap(T('key.space')));
    rv.addEventListener('click', function () { flip(); });
    reveal.appendChild(rv);
    body.appendChild(reveal);
    var grade = document.createElement('div');
    grade.className = 'grade';
    GRADE_KEYS.forEach(function (gk, i) {
      var b = document.createElement('button');
      b.className = 'g' + i;
      b.title = T('grade.keyHint', { n: i + 1 });
      b.innerHTML = '<b>' + T(gk) + '</b><span class="ivl">' + previewIvl(item, i) + '</span>';
      b.appendChild(keycap(String(i + 1)));
      b.addEventListener('click', function () { doGrade(i); });
      grade.appendChild(b);
    });
    body.appendChild(grade);
    var rmRow = document.createElement('div');
    rmRow.className = 'remove-row';
    rmRow.style.display = 'none';
    var rmBtn = document.createElement('button');
    rmBtn.type = 'button';
    rmBtn.className = 'btn danger';
    rmBtn.textContent = T('review.remove');
    rmBtn.title = T('review.removeTitle');
    rmBtn.addEventListener('click', function () { removeCurrentCard(curKey, m.term); });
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

  function doGrade(g, silent) {
    var key = queue[pos];
    if (!key) return;
    if (g >= 1 && !silent) playCorrectSound();
    SRS.grade(doc.items[key], g);
    SRS.recordActivity(doc, { k: 'rev', lesson: doc.items[key].meta.lesson, term: doc.items[key].meta.term, g: g });
    SRS.save(doc);
    pos++;
    done++;
    flipped = false;
    drillState = null;
    renderStats();
    renderCard();
    renderHistory();
    renderCalendar();
    renderQuests();
    renderArcade();
  }

  function renderActivity() {
    var tb = document.querySelector('#activity tbody');
    tb.innerHTML = '';
    var acts = doc.activity.slice(-400).reverse().filter(function (e) { return e.k === 'exo'; }).slice(0, 15);
    if (!acts.length) {
      tb.innerHTML = '<tr><td class="note">' + T('activity.empty') + '</td></tr>';
      return;
    }
    acts.forEach(function (e) {
      var tr = document.createElement('tr');
      var d = new Date(e.t);
      var cls = e.score === e.total ? 'score-ok' : 'score-ko';
      tr.innerHTML = '<td>' + d.toLocaleDateString(langLocale(), { day: '2-digit', month: 'short' })
        + ' ' + d.toLocaleTimeString(langLocale(), { hour: '2-digit', minute: '2-digit' }) + '</td>'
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
      note.textContent = T('sync.noteUnconfigured');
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
        ? T('sync.lastSync', { date: new Date(t).toLocaleString(langLocale(), { day: '2-digit', month: 'short', hour: '2-digit', minute: '2-digit' }) })
        : T('sync.none');
      out.style.display = 'none';
      inn.style.display = '';
    } else {
      out.style.display = '';
      inn.style.display = 'none';
    }
    return { configured: true, valid: valid };
  }

  function initGoogle() {
    var st = renderAccount();
    if (!st.configured) return;
    if (SRS && typeof SRS.mountGoogleButton === 'function') {
      SRS.mountGoogleButton(document.getElementById('gsi-btn'), {
        theme: 'outline', size: 'large', text: 'signin_with',
        locale: lang() === 'zh' ? 'zh_CN' : (lang() === 'en' ? 'en' : 'fr'), shape: 'pill'
      });
    }
  }

  // ---- Leçons privées --------------------------------------------------
  var privDrafts = {};
  var privOpen = {};

  function fmtDate(iso) {
    if (!iso) return '';
    var p = iso.split('-');
    var d = new Date(+p[0], +p[1] - 1, +p[2]);
    return d.toLocaleDateString(langLocale(), { day: 'numeric', month: 'short', year: 'numeric' });
  }

  function el(tag, cls, text) {
    var e = document.createElement(tag);
    if (cls) e.className = cls;
    if (text != null) e.textContent = text;
    return e;
  }

  function keycap(key) {
    var k = document.createElement('kbd');
    k.className = 'keycap';
    k.setAttribute('data-key', key);
    k.setAttribute('aria-hidden', 'true');
    return k;
  }

  var modalUI = null;
  var modalPrevFocus = null;
  var modalConfirmFn = null;
  function ensureModal() {
    if (modalUI) return modalUI;
    var overlay = el('div', 'modal-overlay');
    overlay.hidden = true;
    var box = el('div', 'modal');
    box.setAttribute('role', 'dialog');
    box.setAttribute('aria-modal', 'true');
    box.setAttribute('aria-labelledby', 'modal-title');
    box.setAttribute('aria-describedby', 'modal-msg');
    var title = el('h3', 'modal-title');
    title.id = 'modal-title';
    var msg = el('p', 'modal-msg');
    msg.id = 'modal-msg';
    var actions = el('div', 'modal-actions');
    var cancel = el('button', 'btn ghost modal-cancel', T('modal.cancel'));
    cancel.type = 'button';
    var ok = el('button', 'btn danger modal-ok', T('modal.remove'));
    ok.type = 'button';
    actions.appendChild(cancel);
    actions.appendChild(ok);
    box.appendChild(title);
    box.appendChild(msg);
    box.appendChild(actions);
    overlay.appendChild(box);
    document.body.appendChild(overlay);
    cancel.addEventListener('click', function () { closeModal(); });
    ok.addEventListener('click', function () {
      var fn = modalConfirmFn;
      closeModal(true);
      if (fn) fn();
    });
    overlay.addEventListener('click', function (e) { if (e.target === overlay) closeModal(); });
    modalUI = { overlay: overlay, title: title, msg: msg, cancel: cancel, ok: ok };
    return modalUI;
  }
  function modalOpen() { return !!(modalUI && !modalUI.overlay.hidden); }
  function closeModal(skipRestore) {
    if (!modalOpen()) return;
    modalUI.overlay.hidden = true;
    modalConfirmFn = null;
    var pf = modalPrevFocus;
    modalPrevFocus = null;
    if (!skipRestore && pf && pf.focus && document.body.contains(pf)) {
      try { pf.focus(); } catch (e) {}
    }
  }
  function openConfirmModal(opts) {
    var m = ensureModal();
    if (!modalOpen()) modalPrevFocus = document.activeElement;
    m.title.textContent = opts.title || '';
    m.msg.textContent = opts.message || '';
    m.cancel.textContent = opts.cancelLabel || T('modal.cancel');
    m.ok.textContent = opts.confirmLabel || T('modal.remove');
    modalConfirmFn = opts.onConfirm || null;
    m.overlay.hidden = false;
    try { m.cancel.focus(); } catch (e) {}
  }
  function modalKeydown(e) {
    if (!modalOpen()) return;
    if (e.key === 'Escape') { e.preventDefault(); closeModal(); return; }
    if (e.key === 'Tab') {
      var f = [modalUI.cancel, modalUI.ok];
      var cur = f.indexOf(document.activeElement);
      e.preventDefault();
      var nxt = cur < 0 ? (e.shiftKey ? 1 : 0) : (cur + (e.shiftKey ? -1 : 1) + 2) % 2;
      try { f[nxt].focus(); } catch (err) {}
    }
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
        var a = el('a', 'plink', T('priv.openLink'));
        a.href = L.url;
        a.target = '_blank';
        a.rel = 'noopener noreferrer';
        a.title = L.url;
        head.appendChild(a);
      }
      box.appendChild(head);
      box.appendChild(el('div', 'pmeta', [fmtDate(L.date), T('priv.cards', { n: keys.length }), T('priv.due', { n: due })]
        .filter(Boolean).join(' · ')));
      if (L.notes) box.appendChild(el('div', 'pnotes', L.notes));

      var acts = el('div', 'pactions');
      var rv = smallBtn(T('priv.review', { n: due }), '', function () {
        lessonFilter = lid;
        buildQueue();
        renderAll();
        var r = document.getElementById('review');
        if (r.scrollIntoView) r.scrollIntoView({ behavior: 'smooth', block: 'start' });
      });
      rv.className += ' p-review';
      rv.disabled = !due;
      acts.appendChild(rv);
      acts.appendChild(smallBtn(T('priv.addCards'), 'ghost p-add', function () {
        privOpen[L.id] = !privOpen[L.id];
        renderPriv();
        var ta = document.querySelector('.plesson[data-id="' + L.id + '"] textarea');
        if (ta) ta.focus();
      }));
      acts.appendChild(smallBtn(T('priv.edit'), 'ghost p-edit', function () { openForm(L); }));
      acts.appendChild(smallBtn(T('priv.delete'), 'danger p-del', function () {
        if (!window.confirm(T('priv.deleteConfirm', { name: L.name, n: keys.length }))) return;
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
      ta.placeholder = T('priv.addPh');
      ta.value = privDrafts[L.id] || '';
      ta.addEventListener('input', function () { privDrafts[L.id] = ta.value; });
      add.appendChild(ta);
      var row = el('div', 'pactions');
      var msg = el('span', 'note');
      row.appendChild(smallBtn(T('priv.addBtn'), 'p-add-ok', function () {
        var cards = SRS.parseCardLines(ta.value);
        if (!cards.length) { msg.textContent = T('priv.needLine'); return; }
        var n = SRS.addPrivateCards(doc, L.id, cards);
        SRS.save(doc);
        privDrafts[L.id] = '';
        privOpen[L.id] = false;
        cardsAdded(n);
      }));
      row.appendChild(smallBtn(T('priv.close'), 'ghost', function () { privOpen[L.id] = false; renderPriv(); }));
      row.appendChild(msg);
      add.appendChild(row);
      box.appendChild(add);

      if (keys.length) {
        var det = el('details', 'pcards');
        det.appendChild(el('summary', '', T('priv.viewCards', { n: keys.length })));
        var ul = el('ul');
        keys.sort(function (x, y) { return String(doc.items[x].meta.term).localeCompare(String(doc.items[y].meta.term), 'fr'); })
          .forEach(function (k) {
            var m = doc.items[k].meta;
            var li = el('li');
            li.appendChild(el('span', '', m.term + (m.gloss ? ' — ' + m.gloss : '')));
            var x = el('button', '', '×');
            x.type = 'button';
            x.title = T('priv.removeCardTitle');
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
    document.getElementById('pf-save').textContent = L.id ? T('priv.saveEdit') : T('priv.create');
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
    if (!data.name.trim()) { document.getElementById('pf-msg').textContent = T('priv.nameRequired'); return; }
    if (rawUrl && !SRS.safeUrl(rawUrl)) { document.getElementById('pf-msg').textContent = T('priv.badUrl'); return; }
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
      var lab = document.createElement('div'); lab.className = 'q-label';
      var ql = T('quest.' + it.id);
      lab.textContent = ql === 'quest.' + it.id ? it.label : ql;
      var meta = document.createElement('div'); meta.className = 'q-meta';
      meta.textContent = it.done ? T('quest.done') : it.value + '/' + it.goal;
      b.appendChild(lab); b.appendChild(meta);
      if (!it.done && it.goal > 0) {
        var bar = document.createElement('div'); bar.className = 'q-bar';
        var fill = document.createElement('i'); fill.style.width = Math.round(100 * it.value / it.goal) + '%';
        bar.appendChild(fill); b.appendChild(bar);
      }
      d.appendChild(c); d.appendChild(b); wrap.appendChild(d);
    });
    var streak = document.getElementById('quest-streak');
    if (streak) streak.textContent = q.allDone ? T('quest.allDone') :
      (T('quest.today', { done: q.doneCount }) + (q.streak ? T('quest.streakSuffix', { s: q.streak }) : ''));
    var wk = document.getElementById('quests-week');
    if (wk) {
      wk.innerHTML = '';
      wk.appendChild(document.createTextNode(T('quest.weekPrefix')));
      var b = document.createElement('b'); b.textContent = T('quest.activeDays', { n: q.weekDays, goal: q.weekGoal });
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
    var knownLesson = null;
    if (last) {
      for (var li = 0; li < DECK.lessons.length; li++) {
        if (DECK.lessons[li].f === last.f) { knownLesson = DECK.lessons[li]; break; }
      }
    }
    if (!last || !knownLesson) { box.hidden = true; return; }
    var total = knownLesson.x || 0;
    var lp = SRS.lessonProgress(doc, last.f, total);
    var pct = total ? Math.round(100 * Math.min(lp.done, total) / total) : 0;
    var a = document.createElement('a');
    a.href = last.f + (last.s ? '#' + last.s : '');
    a.className = 'resume-link';
    var art = document.createElement('span');
    art.className = 'resume-art';
    art.setAttribute('aria-hidden', 'true');
    art.innerHTML = '<svg viewBox="0 0 24 24" focusable="false"><path d="M4 5.5c2.8-.8 5.2-.5 8 1.2 2.8-1.7 5.2-2 8-1.2v12.4c-2.8-.8-5.2-.5-8 1.2-2.8-1.7-5.2-2-8-1.2z" fill="#fff" stroke="currentColor" stroke-width="2" stroke-linejoin="round"/><path d="M12 6.7v12.4" stroke="currentColor" stroke-width="2"/></svg>';
    var copy = document.createElement('span');
    copy.className = 'resume-copy';
    var k = document.createElement('span'); k.className = 'r-kicker'; k.textContent = T('resume.kicker');
    var title = document.createElement('span'); title.className = 'r-title';
    title.textContent = last.t || lessonTitle(last.f);
    var sub = document.createElement('span'); sub.className = 'r-sub';
    sub.textContent = last.sl ? T('resume.section', { name: last.sl }) : T('resume.lastLesson');
    var prog = document.createElement('span'); prog.className = 'r-prog';
    var ptxt = document.createElement('span');
    ptxt.textContent = lp.total
      ? T('resume.progress', { done: lp.done, total: lp.total, s: lp.total > 1 ? 's' : '' }) +
        (lp.status === 'done' ? T('resume.finished') : '')
      : T('resume.saved');
    var bar = document.createElement('span'); bar.className = 'r-bar';
    var fill = document.createElement('i'); fill.style.width = pct + '%';
    bar.appendChild(fill); prog.appendChild(ptxt); prog.appendChild(bar);
    copy.appendChild(k); copy.appendChild(title); copy.appendChild(sub); copy.appendChild(prog);
    var go = document.createElement('strong'); go.className = 'r-cta'; go.textContent = T('resume.cta');
    a.appendChild(art); a.appendChild(copy); a.appendChild(go);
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
      st.textContent = lp.status === 'done' ? T('lessonStatus.done')
        : (lp.status === 'doing' ? T('lessonStatus.doing') : T('lessonStatus.new'));
      var meta = document.createElement('span'); meta.className = 'ls-meta';
      var cardS = lp.cards > 1 || (lang() === 'en' && lp.cards === 0) ? 's' : '';
      meta.textContent = T('lessonStatus.meta', { done: lp.done, total: lp.total, cards: lp.cards, s: cardS });
      var bar = document.createElement('span'); bar.className = 'ls-bar';
      var fill = document.createElement('i');
      fill.style.width = (lp.total ? Math.round(100 * Math.min(lp.done, lp.total) / lp.total) : 0) + '%';
      bar.appendChild(fill);
      a.appendChild(b); a.appendChild(st); a.appendChild(meta); a.appendChild(bar);
      wrap.appendChild(a);
    });
    box.appendChild(wrap);
  }

  // ---- Salle de jeux ---------------------------------------------------
  var ARCADE_KEY = 'fr-salle-jeux-v1';
  var arcadeGame = 'quiz';
  var arcadeState = null;
  var arcadeTimer = null;
  var arcadeCatalog = null;
  var arcadeStore = loadArcadeStore();

  function loadArcadeStore() {
    try {
      var st = JSON.parse(localStorage.getItem(ARCADE_KEY) || '{}');
      if (!st || typeof st !== 'object') st = {};
      if (!st.best || typeof st.best !== 'object') st.best = {};
      return st;
    } catch (e) { return { best: {} }; }
  }
  function saveArcadeStore() {
    try { localStorage.setItem(ARCADE_KEY, JSON.stringify(arcadeStore)); } catch (e) {}
  }
  function arcadeStopTimer() {
    if (arcadeTimer) { clearInterval(arcadeTimer); arcadeTimer = null; }
  }
  function arcadeShuffle(arr) {
    for (var i = arr.length - 1; i > 0; i--) {
      var j = Math.floor(Math.random() * (i + 1));
      var t = arr[i]; arr[i] = arr[j]; arr[j] = t;
    }
    return arr;
  }
  function arcadeKey(x) { return String(x || '').toLowerCase().replace(/\s+/g, ' ').trim(); }
  function arcadeBuildCatalog() {
    var seen = {}, out = [];
    DECK.items.forEach(function (it) {
      if (!it.t || !it.g) return;
      var k = arcadeKey(it.t) + '|' + arcadeKey(it.g);
      if (seen[k]) return;
      seen[k] = 1;
      out.push({ term: it.t, gloss: it.g, lesson: it.l, lt: it.lt, type: it.ty, lv: it.lv,
                 key: it.k || it.t, example: it.e || '', audio: it.a || '' });
    });
    return out;
  }
  function getArcadePool() {
    if (!arcadeCatalog) arcadeCatalog = arcadeBuildCatalog();
    var t = Date.now();
    var saved = [], dueSaved = [], seen = {};
    Object.keys(doc.items).forEach(function (k) {
      var it = doc.items[k];
      var m = it && it.meta;
      if (!m || !m.term || !m.gloss || m.type === 'grammaire') return;
      if (lessonFilter && m.lesson !== lessonFilter) return;
      var nk = arcadeKey(m.term) + '|' + arcadeKey(m.gloss);
      if (seen[nk]) return;
      seen[nk] = 1;
      var sep = k.indexOf('|');
      var card = { term: m.term, gloss: m.gloss, lesson: m.lesson, lt: m.lesson ? lessonTitle(m.lesson) : '',
                   type: m.type, lv: m.level, key: m.key || (sep >= 0 ? k.slice(sep + 1) : k),
                   example: m.example || '', audio: m.audio || '', docKey: k };
      saved.push(card);
      if ((it.due || 0) <= t) dueSaved.push(card);
    });
    if (dueSaved.length) return { items: dueSaved, source: lessonFilter ? 'filter-saved' : 'saved' };
    if (saved.length >= 4) return { items: saved, source: lessonFilter ? 'filter-saved' : 'saved-all' };
    var catPool = arcadeCatalog.filter(function (it) { return !lessonFilter || it.lesson === lessonFilter; });
    if (catPool.length >= 4) return { items: catPool, source: lessonFilter ? 'filter-catalog' : 'catalog' };
    return { items: arcadeCatalog, source: 'catalog' };
  }
  function arcadeFmtSec(ms) {
    var sec = (Math.max(0, ms) / 1000).toFixed(1);
    var l = lang();
    if (l === 'zh') return sec + ' 秒';
    if (l === 'en') return sec + ' s';
    return sec.replace('.', ',') + ' s';
  }
  function arcadeBestLine() {
    var b = arcadeStore.best || {};
    var bits = [];
    if (b.quiz && typeof b.quiz.score === 'number') bits.push('⚡ ' + b.quiz.score + '/' + b.quiz.total);
    if (typeof b.match === 'number') bits.push('🧩 ' + arcadeFmtSec(b.match));
    if (typeof b.chrono === 'number') bits.push('⏱ ' + T('arcade.chrono.pts', { n: b.chrono }));
    return bits.length ? T('arcade.records', { list: bits.join(' · ') }) : T('arcade.noRecord');
  }
  function arcadeRecordBest(game, value) {
    var b = arcadeStore.best || (arcadeStore.best = {});
    var isNew = false;
    if (game === 'quiz') {
      var prev = b.quiz;
      if (!prev || (value.score / value.total) > (prev.score / prev.total)) {
        b.quiz = { score: value.score, total: value.total };
        isNew = true;
      }
    } else if (game === 'match') {
      if (typeof b.match !== 'number' || value < b.match) { b.match = value; isNew = true; }
    } else if (game === 'chrono') {
      if (typeof b.chrono !== 'number' || value > b.chrono) { b.chrono = value; isNew = true; }
    }
    arcadeStore.last = arcadeStore.last || {};
    arcadeStore.last[game] = value;
    saveArcadeStore();
    return isNew;
  }
  function arcadeOutcome(item, ok) {
    var st = arcadeState;
    if (!st || !item || !item.lesson) return null;
    var id = item.docKey || (item.lesson + '|' + (item.key || item.term));
    if (!st.seenOutcomes) st.seenOutcomes = {};
    if (st.seenOutcomes[id]) return null;
    st.seenOutcomes[id] = true;
    if (!SRS || typeof SRS.gameReview !== 'function') return null;
    var res = SRS.gameReview(doc, item.lesson, {
      key: item.key, type: item.type, term: item.term, gloss: item.gloss,
      example: item.example || '', audio: item.audio || '', level: item.lv || item.level || '',
      docKey: item.docKey
    }, !!ok, Date.now());
    if (!res) return null;
    if (res.added) st.added = (st.added || 0) + 1;
    st.touched = (st.touched || 0) + 1;
    SRS.recordActivity(doc, {
      k: 'rev', lesson: item.lesson, term: item.term,
      g: res.grade == null ? 2 : res.grade, game: st.game, ok: ok ? 1 : 0
    });
    SRS.save(doc);
    return res;
  }
  function refreshAfterArcade() {
    if (!arcadeState) return;
    var added = arcadeState.added || 0;
    if (added > 0 && typeof cardsAdded === 'function') {
      cardsAdded(0);
    } else {
      renderAll();
    }
  }
  function arcadeQuestion(item, pool, dir) {
    if (!arcadeCatalog) arcadeCatalog = arcadeBuildCatalog();
    dir = dir || (Math.random() < 0.5 ? 'fr' : 'en');
    var field = dir === 'fr' ? 'gloss' : 'term';
    var answer = item[field];
    var seen = {}; seen[arcadeKey(answer)] = 1;
    var candidates = [];
    function addFrom(list) {
      for (var i = 0; i < list.length; i++) {
        var v = list[i] && list[i][field];
        if (!v) continue;
        var k = arcadeKey(v);
        if (seen[k]) continue;
        seen[k] = 1;
        candidates.push(v);
      }
    }
    addFrom(arcadeShuffle(pool.slice()));
    if (candidates.length < 3) addFrom(arcadeShuffle(arcadeCatalog.slice()));
    var distractors = arcadeShuffle(candidates).slice(0, 3);
    var options = arcadeShuffle([answer].concat(distractors));
    return { item: item, dir: dir, answer: answer, options: options, correct: options.indexOf(answer) };
  }
  function arcadeTick() {
    var st = arcadeState;
    if (!st || st.phase !== 'play') { arcadeStopTimer(); return; }
    if (st.game === 'match') {
      st.elapsed = Date.now() - st.started;
      var mt = document.getElementById('arcade-time');
      if (mt) mt.textContent = '⏱ ' + arcadeFmtSec(st.elapsed);
      return;
    }
    if (st.game === 'chrono') {
      var left = Math.max(0, st.endsAt - Date.now());
      st.remaining = left;
      var ct = document.getElementById('arcade-time');
      if (ct) ct.textContent = '⏱ ' + T('arcade.sec', { n: Math.ceil(left / 1000) });
      var bar = document.getElementById('arcade-bar');
      if (bar) bar.style.width = Math.round(100 * left / st.duration) + '%';
      var meter = document.getElementById('arcade-meter');
      if (meter) meter.classList.toggle('hot', left <= 10000);
      if (left <= 0) finishArcadeChrono();
    }
  }
  function startArcadeQuiz() {
    arcadeStopTimer();
    var pool = getArcadePool();
    if (!pool.items.length) return;
    var picked = arcadeShuffle(pool.items.slice()).slice(0, Math.min(5, pool.items.length));
    while (picked.length < 5) picked.push(pool.items[Math.floor(Math.random() * pool.items.length)]);
    var qs = picked.map(function (it) { return arcadeQuestion(it, pool.items); });
    arcadeState = { game: 'quiz', phase: 'play', filter: lessonFilter, qs: qs, idx: 0, score: 0,
                    answered: null, results: [], isNew: false };
    renderArcade();
  }
  function arcadeQuizAnswer(oi) {
    var st = arcadeState;
    if (!st || st.game !== 'quiz' || st.answered !== null) return;
    var q = st.qs[st.idx];
    st.answered = oi;
    var good = oi === q.correct;
    st.results[st.idx] = good;
    if (good) { st.score++; playCorrectSound(); }
    arcadeOutcome(q.item, good);
    renderArcade();
  }
  function arcadeQuizNext() {
    var st = arcadeState;
    if (!st || st.game !== 'quiz' || st.answered === null) return;
    if (st.idx >= st.qs.length - 1) {
      st.phase = 'done';
      st.isNew = arcadeRecordBest('quiz', { score: st.score, total: st.qs.length });
      refreshAfterArcade();
      return;
    }
    st.idx++;
    st.answered = null;
    renderArcade();
  }
  function startArcadeMatch() {
    arcadeStopTimer();
    var pool = getArcadePool();
    if (!pool.items.length) return;
    var picked = arcadeShuffle(pool.items.slice()).slice(0, Math.min(5, pool.items.length));
    var pairs = picked.map(function (it, i) { return { id: i, item: it }; });
    arcadeState = { game: 'match', phase: 'play', filter: lessonFilter, pairs: pairs,
                    left: arcadeShuffle(pairs.slice()), right: arcadeShuffle(pairs.slice()),
                    sel: null, matched: {}, pairErr: {}, found: 0, errors: 0, started: Date.now(), elapsed: 0,
                    bad: null, badTimer: null, isNew: false };
    arcadeTimer = setInterval(arcadeTick, 100);
    renderArcade();
  }
  function arcadeMatchClick(side, pair) {
    var st = arcadeState;
    if (!st || st.game !== 'match' || st.phase !== 'play' || st.matched[pair.id]) return;
    if (st.bad) { st.bad = null; if (st.badTimer) { clearTimeout(st.badTimer); st.badTimer = null; } }
    if (!st.sel) { st.sel = { side: side, id: pair.id }; renderArcade(); return; }
    if (st.sel.side === side) {
      st.sel = st.sel.id === pair.id ? null : { side: side, id: pair.id };
      renderArcade();
      return;
    }
    if (st.sel.id === pair.id) {
      st.matched[pair.id] = true;
      st.found++;
      st.sel = null;
      playCorrectSound();
      arcadeOutcome(pair.item, !(st.pairErr && st.pairErr[pair.id]));
      if (st.found >= st.pairs.length) {
        st.elapsed = Date.now() - st.started;
        st.phase = 'done';
        arcadeStopTimer();
        st.isNew = arcadeRecordBest('match', st.elapsed);
        refreshAfterArcade();
        return;
      }
      renderArcade();
      return;
    }
    var prev = st.sel;
    st.errors++;
    st.pairErr[prev.id] = 1;
    st.pairErr[pair.id] = 1;
    st.sel = null;
    st.bad = { aSide: prev.side, a: prev.id, bSide: side, b: pair.id };
    st.badTimer = setTimeout(function () {
      if (arcadeState === st) { st.bad = null; st.badTimer = null; renderArcade(); }
    }, 600);
    renderArcade();
  }
  function arcadeNextChronoQuestion() {
    var st = arcadeState;
    var pool = st.pool;
    var it = pool[Math.floor(Math.random() * pool.length)];
    var guard = 0;
    while (pool.length > 1 && st.q && it.term === st.q.item.term && guard++ < 8) {
      it = pool[Math.floor(Math.random() * pool.length)];
    }
    st.q = arcadeQuestion(it, pool);
    st.answered = null;
  }
  function startArcadeChrono() {
    arcadeStopTimer();
    var pool = getArcadePool();
    if (!pool.items.length) return;
    var rootEl = document.getElementById('arcade');
    var dur = parseInt(rootEl && rootEl.getAttribute('data-chrono-ms'), 10) || 45000;
    var first = pool.items[Math.floor(Math.random() * pool.items.length)];
    arcadeState = { game: 'chrono', phase: 'play', filter: lessonFilter, pool: pool.items,
                    score: 0, mistakes: 0, q: arcadeQuestion(first, pool.items), answered: null,
                    endsAt: Date.now() + dur, duration: dur, remaining: dur, isNew: false };
    arcadeTimer = setInterval(arcadeTick, 100);
    renderArcade();
  }
  function finishArcadeChrono() {
    var st = arcadeState;
    if (!st || st.game !== 'chrono' || st.phase !== 'play') return;
    arcadeStopTimer();
    st.phase = 'done';
    st.remaining = Math.max(0, st.endsAt - Date.now());
    st.isNew = arcadeRecordBest('chrono', st.score);
    refreshAfterArcade();
  }
  function arcadeChronoAnswer(oi) {
    var st = arcadeState;
    if (!st || st.game !== 'chrono' || st.phase !== 'play' || st.answered !== null) return;
    if (Date.now() >= st.endsAt) { finishArcadeChrono(); return; }
    var good = oi === st.q.correct;
    arcadeOutcome(st.q.item, good);
    if (good) {
      st.score++;
      playCorrectSound();
      arcadeNextChronoQuestion();
    } else {
      st.mistakes++;
      st.answered = oi;
    }
    renderArcade();
  }
  function arcadeChronoContinue() {
    var st = arcadeState;
    if (!st || st.game !== 'chrono' || st.phase !== 'play' || st.answered === null) return;
    if (Date.now() >= st.endsAt) { finishArcadeChrono(); return; }
    arcadeNextChronoQuestion();
    renderArcade();
  }
  function startArcadeGame(game) {
    if (game === 'quiz') startArcadeQuiz();
    else if (game === 'match') startArcadeMatch();
    else startArcadeChrono();
  }
  function changeArcadeGame(game) {
    arcadeGame = game === 'quiz' ? 'match' : (game === 'match' ? 'chrono' : 'quiz');
    arcadeStopTimer();
    arcadeState = null;
    renderArcade();
    var sb = document.getElementById('arcade-start');
    if (sb) { try { sb.focus(); } catch (err) {} }
  }
  function arcadePromptEl(q) {
    var p = el('div', 'arcade-prompt');
    p.setAttribute('data-dir', q.dir);
    p.textContent = q.dir === 'fr'
      ? T('arcade.quiz.promptFr', { q: q.item.term })
      : T('arcade.quiz.promptEn', { q: q.item.gloss });
    return p;
  }
  function arcadeOptionsEl(q, answered, onPick) {
    var opts = el('div', 'arcade-opts');
    q.options.forEach(function (opt, oi) {
      var b = el('button', 'arcade-opt', opt);
      b.type = 'button';
      b.insertBefore(keycap('ABCD'.charAt(oi) || '?'), b.firstChild);
      b.disabled = answered !== null;
      if (answered !== null) {
        if (oi === q.correct) b.classList.add('correct');
        else if (oi === answered) b.classList.add('wrong');
        else b.classList.add('dim');
      }
      b.addEventListener('click', function () { onPick(oi); });
      opts.appendChild(b);
    });
    return opts;
  }
  function renderArcadeIntro(game) {
    var box = el('div', 'arcade-intro');
    if (game === 'quiz') {
      box.appendChild(el('p', null, T('arcade.quiz.intro')));
      box.appendChild(el('p', 'arcade-rule', T('arcade.quiz.rule')));
    } else if (game === 'match') {
      box.appendChild(el('p', null, T('arcade.match.intro')));
      box.appendChild(el('p', 'arcade-rule', T('arcade.match.rule')));
    } else {
      box.appendChild(el('p', null, T('arcade.chrono.intro')));
      box.appendChild(el('p', 'arcade-rule', T('arcade.chrono.rule')));
    }
    var actions = el('div', 'arcade-actions');
    var start = el('button', 'btn arcade-btn',
      game === 'quiz' ? T('arcade.quiz.start') : (game === 'match' ? T('arcade.match.start') : T('arcade.chrono.start')));
    start.type = 'button';
    start.id = 'arcade-start';
    start.appendChild(keycap(T('key.enter')));
    start.addEventListener('click', function () { startArcadeGame(game); });
    actions.appendChild(start);
    box.appendChild(actions);
    return box;
  }
  function renderArcadeDone(st) {
    var box = el('div', 'arcade-done');
    if (st.isNew) box.appendChild(el('span', 'arcade-record', T('arcade.done.record')));
    var title, score, desc;
    if (st.game === 'quiz') {
      title = st.score === st.qs.length ? T('arcade.done.quizPerfect') : (st.score >= 3 ? T('arcade.done.quizGood') : T('arcade.done.quizRetry'));
      score = st.score + ' / ' + st.qs.length;
      desc = st.score === st.qs.length ? T('arcade.done.quizPerfectDesc') : T('arcade.done.quizDesc');
    } else if (st.game === 'match') {
      title = T('arcade.done.matchTitle');
      score = arcadeFmtSec(st.elapsed);
      var errs = st.errors ? T('arcade.match.errors', { n: st.errors, s: st.errors > 1 ? 's' : '' }) : T('arcade.done.matchErrorsNone');
      desc = st.isNew ? T('arcade.done.matchBest', { errs: errs })
        : T('arcade.done.matchRecord', { errs: errs, record: arcadeFmtSec(arcadeStore.best.match) });
    } else {
      title = T('arcade.done.chronoTitle');
      score = T('arcade.chrono.score', { n: st.score, s: st.score > 1 ? 's' : '' });
      var mis = st.mistakes ? T('arcade.match.errors', { n: st.mistakes, s: st.mistakes > 1 ? 's' : '' }) : T('arcade.done.matchErrorsNone');
      desc = st.isNew ? T('arcade.done.chronoBest', { errs: mis })
        : T('arcade.done.chronoRecord', { errs: mis, record: arcadeStore.best.chrono });
    }
    box.appendChild(el('div', 'arcade-done-title', title));
    box.appendChild(el('div', 'arcade-done-score', score));
    box.appendChild(el('p', null, desc));
    if (st.touched) {
      box.appendChild(el('p', 'arcade-learned', T('arcade.learned', {
        n: st.touched, s: st.touched > 1 ? 's' : ''
      })));
    }
    var actions = el('div', 'arcade-actions');
    var replay = el('button', 'btn arcade-btn', T('arcade.done.replay'));
    replay.type = 'button';
    replay.id = 'arcade-replay';
    replay.appendChild(keycap(T('key.enter')));
    replay.addEventListener('click', function () { startArcadeGame(st.game); });
    actions.appendChild(replay);
    var other = el('button', 'btn ghost', T('arcade.done.change'));
    other.type = 'button';
    other.appendChild(keycap('C'));
    other.addEventListener('click', function () { changeArcadeGame(st.game); });
    actions.appendChild(other);
    box.appendChild(actions);
    return box;
  }
  function renderArcadeQuiz(stage, st) {
    var q = st.qs[st.idx];
    var wrap = el('div', 'arcade-quiz');
    var status = el('div', 'arcade-status');
    status.appendChild(el('span', null, T('arcade.quiz.question', { i: st.idx + 1, n: st.qs.length })));
    var dots = el('span', 'arcade-dots');
    for (var i = 0; i < st.qs.length; i++) {
      var c = 'arcade-dot';
      if (i === st.idx) c += ' on';
      else if (st.results[i] === true) c += ' ok';
      else if (st.results[i] === false) c += ' ko';
      dots.appendChild(el('span', c));
    }
    status.appendChild(dots);
    status.appendChild(el('span', 'arcade-score', T('arcade.quiz.score', { n: st.score, s: st.score > 1 ? 's' : '' })));
    wrap.appendChild(status);
    wrap.appendChild(arcadePromptEl(q));
    wrap.appendChild(arcadeOptionsEl(q, st.answered, arcadeQuizAnswer));
    if (st.answered !== null) {
      var good = st.answered === q.correct;
      var fb = el('div', 'arcade-fb ' + (good ? 'ok' : 'ko'));
      fb.appendChild(document.createTextNode(good ? T('arcade.quiz.correct') : T('arcade.quiz.wrong', { answer: q.answer })));
      if (q.item.audio) {
        var pb = el('button', 'play', T('arcade.quiz.listen'));
        pb.type = 'button';
        pb.appendChild(keycap('R'));
        pb.addEventListener('click', function () { playAudio(q.item.audio); });
        fb.appendChild(pb);
      }
      wrap.appendChild(fb);
      var actions = el('div', 'arcade-actions');
      var next = el('button', 'btn arcade-btn arcade-next',
        st.idx === st.qs.length - 1 ? T('arcade.quiz.seeScore') : T('arcade.quiz.next'));
      next.type = 'button';
      next.appendChild(keycap(T('key.enter')));
      next.addEventListener('click', arcadeQuizNext);
      actions.appendChild(next);
      wrap.appendChild(actions);
    }
    stage.appendChild(wrap);
  }
  function renderArcadeMatch(stage, st) {
    var wrap = el('div', 'arcade-match');
    var status = el('div', 'arcade-status');
    status.appendChild(el('span', null, T('arcade.match.pairs', { found: st.found, total: st.pairs.length })));
    var timeEl = el('span', 'arcade-time', '⏱ ' + arcadeFmtSec(st.elapsed));
    timeEl.id = 'arcade-time';
    status.appendChild(timeEl);
    status.appendChild(el('span', 'arcade-score', st.errors
      ? T('arcade.match.errors', { n: st.errors, s: st.errors > 1 ? 's' : '' })
      : T('arcade.match.noError')));
    wrap.appendChild(status);
    var board = el('div', 'match-board');
    function addColumn(title, side, list) {
      var col = el('div', 'match-col');
      col.appendChild(el('div', 'match-head', title));
      list.forEach(function (pair) {
        var b = el('button', 'match-card');
        b.type = 'button';
        b.textContent = side === 'left' ? pair.item.term : pair.item.gloss;
        var done = !!st.matched[pair.id];
        if (done) { b.classList.add('ok'); b.disabled = true; }
        if (st.sel && st.sel.side === side && st.sel.id === pair.id) b.classList.add('sel');
        if (st.bad && ((st.bad.aSide === side && st.bad.a === pair.id) || (st.bad.bSide === side && st.bad.b === pair.id))) b.classList.add('bad');
        if (!done) b.addEventListener('click', function () { arcadeMatchClick(side, pair); });
        col.appendChild(b);
      });
      return col;
    }
    board.appendChild(addColumn(T('arcade.match.leftHead'), 'left', st.left));
    board.appendChild(addColumn(T('arcade.match.rightHead'), 'right', st.right));
    wrap.appendChild(board);
    if (st.bad) {
      var fb = el('div', 'arcade-fb ko');
      fb.appendChild(document.createTextNode(T('arcade.match.wrong')));
      wrap.appendChild(fb);
    }
    stage.appendChild(wrap);
  }
  function renderArcadeChrono(stage, st) {
    var wrap = el('div', 'arcade-chrono');
    var status = el('div', 'arcade-status');
    status.appendChild(el('span', null, T('arcade.chrono.label')));
    var left = Math.max(0, st.endsAt - Date.now());
    if (st.phase === 'play') st.remaining = left;
    var shown = st.phase === 'play' ? left : st.remaining;
    var timeEl = el('span', 'arcade-time', '⏱ ' + T('arcade.sec', { n: Math.ceil(shown / 1000) }));
    timeEl.id = 'arcade-time';
    status.appendChild(timeEl);
    status.appendChild(el('span', 'arcade-score', T('arcade.chrono.score', { n: st.score, s: st.score > 1 ? 's' : '' })));
    wrap.appendChild(status);
    var meter = el('div', 'arcade-meter' + (shown <= 10000 ? ' hot' : ''));
    meter.id = 'arcade-meter';
    var fill = el('i');
    fill.id = 'arcade-bar';
    fill.style.width = Math.round(100 * shown / st.duration) + '%';
    meter.appendChild(fill);
    wrap.appendChild(meter);
    wrap.appendChild(arcadePromptEl(st.q));
    wrap.appendChild(arcadeOptionsEl(st.q, st.answered, arcadeChronoAnswer));
    if (st.answered !== null) {
      var fb = el('div', 'arcade-fb ko');
      fb.appendChild(document.createTextNode(T('arcade.chrono.wrong', { answer: st.q.answer })));
      wrap.appendChild(fb);
      var actions = el('div', 'arcade-actions');
      var next = el('button', 'btn arcade-btn arcade-next', T('arcade.chrono.continue'));
      next.type = 'button';
      next.appendChild(keycap(T('key.enter')));
      next.addEventListener('click', arcadeChronoContinue);
      actions.appendChild(next);
      wrap.appendChild(actions);
    }
    stage.appendChild(wrap);
  }
  function renderArcadePoolLabel(pool) {
    var src = pool.source;
    if (src === 'filter-saved' || src === 'filter-catalog') {
      return T('arcade.poolFiltered', { title: lessonTitle(lessonFilter), n: pool.items.length });
    }
    var s = pool.items.length > 1 ? 's' : '';
    if (src === 'saved') return T('arcade.poolSaved', { n: pool.items.length, s: s });
    if (src === 'saved-all') return T('arcade.poolAll', { n: pool.items.length, s: s });
    return T('arcade.poolCatalog', { n: pool.items.length, s: s });
  }
  function renderArcade() {
    var stage = document.getElementById('arcade-stage');
    if (!stage) return;
    if (arcadeState && arcadeState.filter !== lessonFilter) {
      arcadeStopTimer();
      arcadeState = null;
    }
    var pool = getArcadePool();
    var poolEl = document.getElementById('arcade-pool');
    if (poolEl) poolEl.textContent = renderArcadePoolLabel(pool);
    var bestEl = document.getElementById('arcade-best');
    if (bestEl) bestEl.textContent = arcadeBestLine();
    var activeGame = arcadeState ? arcadeState.game : arcadeGame;
    Array.prototype.forEach.call(document.querySelectorAll('#arcade-tabs .arcade-tab'), function (b) {
      var on = b.getAttribute('data-game') === activeGame;
      b.classList.toggle('on', on);
      b.setAttribute('aria-selected', on ? 'true' : 'false');
    });
    stage.textContent = '';
    if (!arcadeState) { stage.appendChild(renderArcadeIntro(arcadeGame)); return; }
    if (arcadeState.phase === 'done') { stage.appendChild(renderArcadeDone(arcadeState)); return; }
    if (arcadeState.game === 'quiz') renderArcadeQuiz(stage, arcadeState);
    else if (arcadeState.game === 'match') renderArcadeMatch(stage, arcadeState);
    else renderArcadeChrono(stage, arcadeState);
  }
  var arcadeTabsEl = document.getElementById('arcade-tabs');
  if (arcadeTabsEl) {
    arcadeTabsEl.addEventListener('click', function (e) {
      var b = e.target && e.target.closest ? e.target.closest('.arcade-tab') : null;
      if (!b) return;
      var g = b.getAttribute('data-game');
      if (!g) return;
      var hadOutcomes = !!(arcadeState && arcadeState.touched);
      arcadeStopTimer();
      arcadeState = null;
      arcadeGame = g;
      renderArcade();
      var tabStart = document.getElementById('arcade-start');
      if (tabStart) { try { tabStart.focus(); } catch (err) {} }
      if (hadOutcomes) {
        renderStats();
        renderHistory();
        renderCalendar();
        renderLessonStatus();
        renderQuests();
      }
    });
  }

  function renderAll() {
    renderStats();
    renderResume();
    renderQuests();
    renderFilters();
    renderLessonStatus();
    renderPriv();
    renderCard();
    renderHistory();
    renderCalendar();
    renderActivity();
    renderArcade();
  }

  document.getElementById('export').addEventListener('click', function () {
    var blob = new Blob([SRS.exportJSON(doc)], { type: 'application/json' });
    var a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = 'progres-francais-' + new Date().toISOString().slice(0, 10) + '.json';
    a.click();
    document.getElementById('backup-msg').textContent = T('save.exported');
  });
  document.getElementById('import').addEventListener('change', function (e) {
    var f = e.target.files[0];
    if (!f) return;
    var r = new FileReader();
    r.onload = function () {
      try {
        doc = SRS.importJSON(r.result, doc);
        document.getElementById('backup-msg').textContent = T('save.imported');
        buildQueue();
        renderAll();
      } catch (err) {
        document.getElementById('backup-msg').textContent = ' ' + T('save.badFile');
      }
    };
    r.readAsText(f);
  });
  document.getElementById('sync-off').addEventListener('click', function () {
    try {
      if (typeof google !== 'undefined' && google.accounts && google.accounts.id) google.accounts.id.disableAutoSelect();
    } catch (e) {}
    if (typeof SRS.signOut === 'function') SRS.signOut(); else SRS.clearSession();
    document.getElementById('sync-msg').textContent = T('sync.disconnected');
    if (SRS.renderAccountChip) SRS.renderAccountChip();
    renderAccount();
  });
  document.getElementById('reset').addEventListener('click', function () {
    if (!confirm(T('save.resetConfirm'))) return;
    doc = SRS.reset();
    document.getElementById('backup-msg').textContent = T('save.resetDone');
    buildQueue();
    renderAll();
  });

  function isTypingTarget(t) {
    return !!t && (t.isContentEditable === true || /INPUT|SELECT|TEXTAREA/.test(t.tagName || ''));
  }
  function isControlTarget(t) {
    return !!(t && t.closest && t.closest('button, a, summary, input, select, textarea'));
  }
  function arcadeKeydown(e) {
    var st = arcadeState;
    var k = e.key || '';
    var lower = k.length === 1 ? k.toLowerCase() : k;
    var onControl = isControlTarget(e.target);
    var onStart = !!(e.target && e.target.id === 'arcade-start');
    var onReplay = !!(e.target && e.target.id === 'arcade-replay');
    var optionIndex = -1;
    if (k >= '1' && k <= '4') optionIndex = parseInt(k, 10) - 1;
    else if (lower >= 'a' && lower <= 'd') optionIndex = lower.charCodeAt(0) - 97;
    if (!st) {
      if (k === 'Enter' && (!onControl || onStart)) {
        e.preventDefault();
        startArcadeGame(arcadeGame);
        return true;
      }
      return false;
    }
    if (st.phase === 'done') {
      if (k === 'Enter' && (!onControl || onReplay)) {
        e.preventDefault();
        startArcadeGame(st.game);
        return true;
      }
      if (lower === 'c') {
        e.preventDefault();
        changeArcadeGame(st.game);
        return true;
      }
      return false;
    }
    if (st.game === 'quiz') {
      if (st.answered === null) {
        if (optionIndex >= 0 && optionIndex < (st.qs[st.idx].options || []).length) {
          e.preventDefault();
          arcadeQuizAnswer(optionIndex);
          return true;
        }
      } else {
        if (lower === 'r') {
          var qa = st.qs[st.idx].item.audio;
          if (qa) { e.preventDefault(); playAudio(qa); return true; }
        }
        if (k === 'Enter' && !onControl) {
          e.preventDefault();
          arcadeQuizNext();
          return true;
        }
      }
      return false;
    }
    if (st.game === 'chrono') {
      if (st.answered === null) {
        if (optionIndex >= 0 && optionIndex < (st.q.options || []).length) {
          e.preventDefault();
          arcadeChronoAnswer(optionIndex);
          return true;
        }
      } else if (k === 'Enter' && !onControl) {
        e.preventDefault();
        arcadeChronoContinue();
        return true;
      }
      return false;
    }
    return false;
  }

  document.addEventListener('keydown', function (e) {
    if (modalOpen()) { modalKeydown(e); return; }
    if (isTypingTarget(e.target)) return;
    if (e.ctrlKey || e.metaKey || e.altKey) return;
    var inArcade = !!(e.target && e.target.closest && e.target.closest('#arcade'));
    var arcadeLive = !!(arcadeState && arcadeState.phase === 'play');
    var arcadeDone = !!(arcadeState && arcadeState.phase === 'done');
    if (!arcadeDone && (inArcade || arcadeLive)) {
      arcadeKeydown(e);
      return;
    }
    if (arcadeDone && arcadeKeydown(e)) return;
    if (inArcade) return;
    var k = e.key || '';
    var lower = k.length === 1 ? k.toLowerCase() : k;
    var onControl = isControlTarget(e.target);
    if (drillState) {
      var d = drillState;
      if (!d.finished && !d.results[d.idx]) {
        var q = d.qs[d.idx];
        if (q && q.type === 'choice') {
          var oi = -1;
          if (k >= '1' && k <= '9') oi = parseInt(k, 10) - 1;
          else if (lower >= 'a' && lower <= 'h') oi = lower.charCodeAt(0) - 97;
          if (oi >= 0 && oi < (q.options || []).length) {
            e.preventDefault();
            answerDrillChoice(oi, q);
            return;
          }
        } else if (q && q.type === 'fill' && k === 'Enter' && !onControl) {
          var inp = document.querySelector('#qbody .gd-input');
          if (inp && !inp.disabled) {
            e.preventDefault();
            answerDrillFill(inp.value, q);
            return;
          }
        }
      }
      if (k === ' ' || k === 'Enter') {
        if (onControl) return;
        if (d.finished) { e.preventDefault(); finishDrill(); }
        else if (d.results[d.idx]) { e.preventDefault(); drillNext(); }
        else if (k === ' ') e.preventDefault();
      }
      return;
    }
    if (k === ' ' && !flipped) {
      if (onControl) return;
      e.preventDefault();
      flip();
      return;
    }
    if (flipped && k >= '1' && k <= '4') { e.preventDefault(); doGrade(parseInt(k, 10) - 1); return; }
    if (flipped && lower === 'r') {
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

  (function () {
    var nav = document.getElementById('prog-nav');
    if (!nav) return;
    var links = Array.prototype.slice.call(nav.querySelectorAll('a'));
    var ids = links.map(function (a) { return a.getAttribute('href').slice(1); });
    function setActive() {
      var y = (window.scrollY || 0) + 110, cur = ids[0];
      ids.forEach(function (id) {
        var t = document.getElementById(id);
        if (t && t.getBoundingClientRect().top + (window.scrollY || 0) <= y) cur = id;
      });
      links.forEach(function (a) {
        var on = a.getAttribute('href') === '#' + cur;
        a.classList.toggle('on', on);
        if (on) a.setAttribute('aria-current', 'true'); else a.removeAttribute('aria-current');
      });
    }
    window.addEventListener('scroll', setActive, { passive: true });
    setActive();
  })();

  var progressLangReady = false;
  if (typeof I18N !== 'undefined' && I18N) {
    I18N.init(UI_I18N, function () {
      if (progressLangReady) { renderAll(); renderAccount(); }
    });
  }
  progressLangReady = true;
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
    ui_path = os.path.join(os.path.dirname(os.path.abspath(__file__)), '..', 'content', 'i18n', 'ui-progres.json')
    ui = json.load(open(ui_path, encoding='utf-8')) if os.path.exists(ui_path) else {'fr': {}, 'en': {}, 'zh': {}}
    sync_path = os.path.join(os.path.dirname(ui_path), 'ui-sync.json')
    sync_ui = json.load(open(sync_path, encoding='utf-8')) if os.path.exists(sync_path) else {'fr': {}, 'en': {}, 'zh': {}}
    for lang in ('fr', 'en', 'zh'):
        ui.setdefault(lang, {}).update(sync_ui.get(lang) or {})
    doc = TEMPLATE.replace('{deck}', json.dumps(deck, ensure_ascii=False, separators=(',', ':')))
    doc = doc.replace('{i18n}', json.dumps(ui, ensure_ascii=False, separators=(',', ':')).replace('</', '<\\/'))
    doc = doc.replace('{gram_expl}', json.dumps(grammar_explanations(deck), ensure_ascii=False, separators=(',', ':')).replace('</', '<\\/'))
    doc = doc.replace('{gram_drills}', json.dumps(grammar_drills(deck), ensure_ascii=False, separators=(',', ':')).replace('</', '<\\/'))
    open(OUT, 'w', encoding='utf-8').write(doc)
    vocab = sum(1 for i in deck['items'] if i['ty'] == 'mot')
    exprs = sum(1 for i in deck['items'] if i['ty'] == 'expression')
    print('wrote %s: %d items (%d mots, %d expressions), %d lessons' % (
        OUT, len(deck['items']), vocab, exprs, len(deck['lessons'])))


if __name__ == '__main__':
    main()
