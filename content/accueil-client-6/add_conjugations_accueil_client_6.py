#!/usr/bin/env python3
"""Hover conjugation tooltips for the vocab verbs of lecon-accueil-client-6.html.
Rebuilds from scratch each run (reverts existing tooltips first)."""
import re

PAGE = 'lecon-accueil-client-6.html'
TENSES = ['présent', 'passé composé', 'imparfait', 'futur', 'subjonctif']

VERBS = [{'match': 'réserver',
  'wrapped': 'réserver',
  'aux': 'avoir',
  'rows': [('je', ['réserve', 'ai réservé', 'réservais', 'réserverai', 'réserve']),
           ('tu', ['réserves', 'as réservé', 'réservais', 'réserveras', 'réserves']),
           ('il/elle', ['réserve', 'a réservé', 'réservait', 'réservera', 'réserve']),
           ('nous', ['réservons', 'avons réservé', 'réservions', 'réserverons', 'réservions']),
           ('vous', ['réservez', 'avez réservé', 'réserviez', 'réserverez', 'réserviez']),
           ('ils/elles', ['réservent', 'ont réservé', 'réservaient', 'réserveront', 'réservent'])]},
 {'match': 'plaisanter',
  'wrapped': 'plaisanter',
  'aux': 'avoir',
  'rows': [('je', ['plaisante', 'ai plaisanté', 'plaisantais', 'plaisanterai', 'plaisante']),
           ('tu', ['plaisantes', 'as plaisanté', 'plaisantais', 'plaisanteras', 'plaisantes']),
           ('il/elle', ['plaisante', 'a plaisanté', 'plaisantait', 'plaisantera', 'plaisante']),
           ('nous', ['plaisantons', 'avons plaisanté', 'plaisantions', 'plaisanterons', 'plaisantions']),
           ('vous', ['plaisantez', 'avez plaisanté', 'plaisantiez', 'plaisanterez', 'plaisantiez']),
           ('ils/elles', ['plaisantent', 'ont plaisanté', 'plaisantaient', 'plaisanteront', 'plaisantent'])]},
 {'match': 'raccompagner',
  'wrapped': 'raccompagner',
  'aux': 'avoir',
  'rows': [('je', ['raccompagne', 'ai raccompagné', 'raccompagnais', 'raccompagnerai', 'raccompagne']),
           ('tu', ['raccompagnes', 'as raccompagné', 'raccompagnais', 'raccompagneras', 'raccompagnes']),
           ('il/elle', ['raccompagne', 'a raccompagné', 'raccompagnait', 'raccompagnera', 'raccompagne']),
           ('nous', ['raccompagnons', 'avons raccompagné', 'raccompagnions', 'raccompagnerons', 'raccompagnions']),
           ('vous', ['raccompagnez', 'avez raccompagné', 'raccompagniez', 'raccompagnerez', 'raccompagniez']),
           ('ils/elles', ['raccompagnent', 'ont raccompagné', 'raccompagnaient', 'raccompagneront', 'raccompagnent'])]}]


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
