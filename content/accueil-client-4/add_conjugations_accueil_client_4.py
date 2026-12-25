#!/usr/bin/env python3
"""Hover conjugation tooltips for the vocab verbs of lecon-accueil-client-4.html.
Rebuilds from scratch each run (reverts existing tooltips first)."""
import re

PAGE = 'lecon-accueil-client-4.html'
TENSES = ['présent', 'passé composé', 'imparfait', 'futur', 'subjonctif']

VERBS = [{'match': 'annuler',
  'wrapped': 'annuler',
  'aux': 'avoir',
  'rows': [('je', ['annule', 'ai annulé', 'annulais', 'annulerai', 'annule']),
           ('tu', ['annules', 'as annulé', 'annulais', 'annuleras', 'annules']),
           ('il/elle', ['annule', 'a annulé', 'annulait', 'annulera', 'annule']),
           ('nous', ['annulons', 'avons annulé', 'annulions', 'annulerons', 'annulions']),
           ('vous', ['annulez', 'avez annulé', 'annuliez', 'annulerez', 'annuliez']),
           ('ils/elles', ['annulent', 'ont annulé', 'annulaient', 'annuleront', 'annulent'])]},
 {'match': 'prévenir',
  'wrapped': 'prévenir',
  'aux': 'avoir',
  'rows': [('je', ['préviens', 'ai prévenu', 'prévenais', 'préviendrai', 'prévienne']),
           ('tu', ['préviens', 'as prévenu', 'prévenais', 'préviendras', 'préviennes']),
           ('il/elle', ['prévient', 'a prévenu', 'prévenait', 'préviendra', 'prévienne']),
           ('nous', ['prévenons', 'avons prévenu', 'prévenions', 'préviendrons', 'prévenions']),
           ('vous', ['prévenez', 'avez prévenu', 'préveniez', 'préviendrez', 'préveniez']),
           ('ils/elles', ['préviennent', 'ont prévenu', 'prévenaient', 'préviendront', 'préviennent'])]},
 {'match': 'porter',
  'wrapped': 'porter',
  'aux': 'avoir',
  'rows': [('je', ['porte', 'ai porté', 'portais', 'porterai', 'porte']),
           ('tu', ['portes', 'as porté', 'portais', 'porteras', 'portes']),
           ('il/elle', ['porte', 'a porté', 'portait', 'portera', 'porte']),
           ('nous', ['portons', 'avons porté', 'portions', 'porterons', 'portions']),
           ('vous', ['portez', 'avez porté', 'portiez', 'porterez', 'portiez']),
           ('ils/elles', ['portent', 'ont porté', 'portaient', 'porteront', 'portent'])]}]


def build_tooltip(v):
    title = v.get('title', v['wrapped'])
    parts = ['<span class="conj">']
    parts.append('<span class="c-title">%s <em>· auxiliaire : %s</em></span>' % (title, v['aux']))
    parts.append('<span class="c-grid">')
    parts.append('<span class="c-h"></span>' + ''.join('<span class="c-h">%s</span>' % t for t in TENSES))
    for pron, forms in v['rows']:
        parts.append('<span class="c-p">%s</span>' % pron)
        for f in forms:
            parts.append('<span>%s</span>' % f)
    parts.append('</span></span>')
    return ''.join(parts)


def main():
    src = open(PAGE, encoding='utf-8').read()
    done = 0
    for v in VERBS:
        pat = re.compile(
            r'><span class="verb">' + re.escape(v['wrapped']) +
            r'<span class="conj">.*?</span></span></span></span>', re.S)
        src = pat.sub('>' + v['wrapped'], src)
        if 'anchor' in v:
            old = v['anchor']
            new = v['insert'] % build_tooltip(v)
        else:
            old = '>%s<button' % v['match']
            suffix = v.get('suffix', '')
            new = '><span class="verb">%s%s</span>%s<button' % (v['wrapped'], build_tooltip(v), suffix)
        if old not in src:
            print('row not found: %s' % v['match'])
            continue
        src = src.replace(old, new, 1)
        done += 1
    open(PAGE, 'w', encoding='utf-8').write(src)
    print('wrapped %d verbs' % done)


if __name__ == '__main__':
    main()
