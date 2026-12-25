#!/usr/bin/env python3
"""Hover conjugation tooltips for the vocab verbs of lecon-accueil-client-5.html.
Rebuilds from scratch each run (reverts existing tooltips first)."""
import re

PAGE = 'lecon-accueil-client-5.html'
TENSES = ['présent', 'passé composé', 'imparfait', 'futur', 'subjonctif']

VERBS = [{'match': 'se reposer',
  'wrapped': 'se reposer',
  'aux': 'être',
  'rows': [('je', ['me repose', 'me suis reposé(e)', 'me reposais', 'me reposerai', 'me repose']),
           ('tu', ['te reposes', 't’es reposé(e)', 'te reposais', 'te reposeras', 'te reposes']),
           ('il/elle', ['se repose', 's’est reposé(e)', 'se reposait', 'se reposera', 'se repose']),
           ('nous', ['nous reposons', 'nous sommes reposé(e)s', 'nous reposions', 'nous reposerons', 'nous reposions']),
           ('vous', ['vous reposez', 'vous êtes reposé(e)(s)', 'vous reposiez', 'vous reposerez', 'vous reposiez']),
           ('ils/elles', ['se reposent', 'se sont reposé(e)s', 'se reposaient', 'se reposeront', 'se reposent'])]}]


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
