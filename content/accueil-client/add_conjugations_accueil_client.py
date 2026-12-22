#!/usr/bin/env python3
"""Hover conjugation tooltips for the vocab verbs of lecon-accueil-client.html.
Rebuilds from scratch each run (reverts existing tooltips first)."""
import re

PAGE = 'lecon-accueil-client.html'
TENSES = ['présent', 'passé composé', 'imparfait', 'futur', 'subjonctif']

VERBS = [
    {'match': 'confier', 'wrapped': 'confier', 'aux': 'avoir', 'rows': [
        ('je', ['confie', 'ai confié', 'confiais', 'confierai', 'confie']),
        ('tu', ['confies', 'as confié', 'confiais', 'confieras', 'confies']),
        ('il/elle', ['confie', 'a confié', 'confiait', 'confiera', 'confie']),
        ('nous', ['confions', 'avons confié', 'confiions', 'confierons', 'confiions']),
        ('vous', ['confiez', 'avez confié', 'confiiez', 'confierez', 'confiiez']),
        ('ils/elles', ['confient', 'ont confié', 'confiaient', 'confieront', 'confient']),
    ]},
    {'match': 'apprécier', 'wrapped': 'apprécier', 'aux': 'avoir', 'rows': [
        ('je', ['apprécie', 'ai apprécié', 'appréciais', 'apprécierai', 'apprécie']),
        ('tu', ['apprécies', 'as apprécié', 'appréciais', 'apprécieras', 'apprécies']),
        ('il/elle', ['apprécie', 'a apprécié', 'appréciait', 'appréciera', 'apprécie']),
        ('nous', ['apprécions', 'avons apprécié', 'appréciions', 'apprécierons', 'appréciions']),
        ('vous', ['appréciez', 'avez apprécié', 'appréciiez', 'apprécierez', 'appréciiez']),
        ('ils/elles', ['apprécient', 'ont apprécié', 'appréciaient', 'apprécieront', 'apprécient']),
    ]},
    {'match': 's’occuper de', 'wrapped': 's’occuper de', 'aux': 'être', 'rows': [
        ('je', ['m’occupe', 'me suis occupé(e)', 'm’occupais', 'm’occuperai', 'm’occupe']),
        ('tu', ['t’occupes', 't’es occupé(e)', 't’occupais', 't’occuperas', 't’occupes']),
        ('il/elle', ['s’occupe', 's’est occupé(e)', 's’occupait', 's’occupera', 's’occupe']),
        ('nous', ['nous occupons', 'nous sommes occupé(e)s', 'nous occupions', 'nous occuperons', 'nous occupions']),
        ('vous', ['vous occupez', 'vous êtes occupé(e)(s)', 'vous occupiez', 'vous occuperez', 'vous occupiez']),
        ('ils/elles', ['s’occupent', 'se sont occupé(e)s', 's’occupaient', 's’occuperont', 's’occupent']),
    ]},
]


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
