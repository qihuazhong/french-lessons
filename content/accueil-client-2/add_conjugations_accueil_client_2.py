#!/usr/bin/env python3
"""Hover conjugation tooltips for the vocab verbs of lecon-accueil-client-2.html.
Rebuilds from scratch each run (reverts existing tooltips first)."""
import re

PAGE = 'lecon-accueil-client-2.html'
TENSES = ['présent', 'passé composé', 'imparfait', 'futur', 'subjonctif']

VERBS = [
    {'match': 'accueillir', 'wrapped': 'accueillir', 'aux': 'avoir', 'rows': [
        ('je', ['accueille', 'ai accueilli', 'accueillais', 'accueillerai', 'accueille']),
        ('tu', ['accueilles', 'as accueilli', 'accueillais', 'accueilleras', 'accueilles']),
        ('il/elle', ['accueille', 'a accueilli', 'accueillait', 'accueillera', 'accueille']),
        ('nous', ['accueillons', 'avons accueilli', 'accueillions', 'accueillerons', 'accueillions']),
        ('vous', ['accueillez', 'avez accueilli', 'accueilliez', 'accueillerez', 'accueilliez']),
        ('ils/elles', ['accueillent', 'ont accueilli', 'accueillaient', 'accueilleront', 'accueillent']),
    ]},
    {'match': 's’occuper de', 'wrapped': 's’occuper de', 'aux': 'être', 'rows': [
        ('je', ['m’occupe', 'me suis occupé(e)', 'm’occupais', 'm’occuperai', 'm’occupe']),
        ('tu', ['t’occupes', 't’es occupé(e)', 't’occupais', 't’occuperas', 't’occupes']),
        ('il/elle', ['s’occupe', 's’est occupé(e)', 's’occupait', 's’occupera', 's’occupe']),
        ('nous', ['nous occupons', 'nous sommes occupé(e)s', 'nous occupions', 'nous occuperons', 'nous occupions']),
        ('vous', ['vous occupez', 'vous êtes occupé(e)(s)', 'vous occupiez', 'vous occuperez', 'vous occupiez']),
        ('ils/elles', ['s’occupent', 'se sont occupé(e)s', 's’occupaient', 's’occuperont', 's’occupent']),
    ]},
    {'match': 'vérifier', 'wrapped': 'vérifier', 'aux': 'avoir', 'rows': [
        ('je', ['vérifie', 'ai vérifié', 'vérifiais', 'vérifierai', 'vérifie']),
        ('tu', ['vérifies', 'as vérifié', 'vérifiais', 'vérifieras', 'vérifies']),
        ('il/elle', ['vérifie', 'a vérifié', 'vérifiait', 'vérifiera', 'vérifie']),
        ('nous', ['vérifions', 'avons vérifié', 'vérifiions', 'vérifierons', 'vérifiions']),
        ('vous', ['vérifiez', 'avez vérifié', 'vérifiiez', 'vérifierez', 'vérifiiez']),
        ('ils/elles', ['vérifient', 'ont vérifié', 'vérifiaient', 'vérifieront', 'vérifient']),
    ]},
    {'match': 'réserver', 'wrapped': 'réserver', 'aux': 'avoir', 'rows': [
        ('je', ['réserve', 'ai réservé', 'réservais', 'réserverai', 'réserve']),
        ('tu', ['réserves', 'as réservé', 'réservais', 'réserveras', 'réserves']),
        ('il/elle', ['réserve', 'a réservé', 'réservait', 'réservera', 'réserve']),
        ('nous', ['réservons', 'avons réservé', 'réservions', 'réserverons', 'réservions']),
        ('vous', ['réservez', 'avez réservé', 'réserviez', 'réserverez', 'réserviez']),
        ('ils/elles', ['réservent', 'ont réservé', 'réservaient', 'réserveront', 'réservent']),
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
