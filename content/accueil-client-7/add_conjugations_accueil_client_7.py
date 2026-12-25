#!/usr/bin/env python3
"""Hover conjugation tooltips for the vocab verbs of lecon-accueil-client-7.html.
Rebuilds from scratch each run (reverts existing tooltips first)."""
import re

PAGE = 'lecon-accueil-client-7.html'
TENSES = ['présent', 'passé composé', 'imparfait', 'futur', 'subjonctif']

VERBS = [{'match': 'décoller',
  'wrapped': 'décoller',
  'aux': 'avoir',
  'rows': [('je', ['décolle', 'ai décollé', 'décollais', 'décollerai', 'décolle']),
           ('tu', ['décolles', 'as décollé', 'décollais', 'décolleras', 'décolles']),
           ('il/elle', ['décolle', 'a décollé', 'décollait', 'décollera', 'décolle']),
           ('nous', ['décollons', 'avons décollé', 'décollions', 'décollerons', 'décollions']),
           ('vous', ['décollez', 'avez décollé', 'décolliez', 'décollerez', 'décolliez']),
           ('ils/elles', ['décollent', 'ont décollé', 'décollaient', 'décolleront', 'décollent'])]},
 {'match': 'financer',
  'wrapped': 'financer',
  'aux': 'avoir',
  'rows': [('je', ['finance', 'ai financé', 'finançais', 'financerai', 'finance']),
           ('tu', ['finances', 'as financé', 'finançais', 'financeras', 'finances']),
           ('il/elle', ['finance', 'a financé', 'finançait', 'financera', 'finance']),
           ('nous', ['finançons', 'avons financé', 'financions', 'financerons', 'financions']),
           ('vous', ['financez', 'avez financé', 'financiez', 'financerez', 'financiez']),
           ('ils/elles', ['financent', 'ont financé', 'finançaient', 'financeront', 'financent'])]}]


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
