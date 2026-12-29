#!/usr/bin/env python3
"""Generates the README's SVGs, in the same style as the ascsrirama profile README.

    python docs/readme/build.py

It reuses the profile's components (terminal windows, shell prompts, neon headings, pills and
embedded fonts) from readMe/_build/build.py, which sits next to this repo, and writes into
docs/readme/.
"""
import sys
from pathlib import Path

HERE = Path(__file__).resolve().parent
PROFILE = HERE.parents[2] / 'readMe' / '_build'
sys.path.insert(0, str(PROFILE))
import build as b  # noqa: E402  (the profile README's builder)

b.OUT = HERE
# This README uses violet where the profile uses pink (prompts, taglines and accents).
for palette, violet in ((b.NIGHT, '#8b7bff'), (b.WIN, '#8b7bff'), (b.DAY, '#5b4bd6')):
    palette['pink'] = violet
WIN = b.WIN
VIOLET = WIN['pink']


def holo(s, y_top, y_bot, make, light=False, delay=0.0, stripes=True):
    """Heading text for this README: solid, with a hard offset shadow like the terminal windows,
    in place of the profile's neon glow. make(fill, dx) draws the text in a fill."""
    ink, shadow = ('#14284f', '#b9b0ff') if light else ('#e8f6ff', '#8b7bff')
    return f'<g transform="translate(3 3)">{make(shadow, 0)}</g>{make(ink, 0)}'


def stacked(make, ink, *shadows):
    """Solid text over a stack of hard shadows, each a further 3px down and right."""
    layers = [f'<g transform="translate({3 * k} {3 * k})">{make(c, 0)}</g>' for k, c in reversed(list(enumerate(shadows, 1)))]
    return ''.join(layers) + make(ink, 0)


# The profile's headings and cards call b.holo; point them at this version.
b.holo = holo


def hero():
    """The banner: a terminal window with the name, a tagline, and a little bar chart."""
    W, H = 800, 268
    s = b.Svg(W, H, 'Stepwise: sorting, pathfinding and data structures, one step at a time.')
    b.window(s, 1.5, 1.5, 791, H - 9, 'rama@asc: ~/stepwise — cat README.md', meta='v0.1.0')
    s.add(b.ps_line(s, 28, 62, '~/stepwise', './stepwise --help', WIN))
    size, y = 76, 150
    s.add(stacked(lambda fill, dx: s.text(26 + dx, y, 'STEPWISE', 'arch6', size, fill, ls=size * .02),
                  '#e8f6ff', WIN['cyan'], VIOLET))
    s.add(s.text(28, 188, 'sorting · pathfinding · data structures', 'mono4', 14, VIOLET),
          s.text(28, 212, 'one comparison at a time, in 2D or 3D, in your browser', 'mono4', 12, WIN['dim']))

    # The visualizer in miniature: indigo bars, one pair being compared, the end locked in.
    heights = [38, 62, 24, 80, 46, 92, 30, 70, 54, 104, 116, 128]
    colours = ['#4b4799'] * len(heights)
    colours[3] = colours[4] = WIN['cyan']
    for k in (9, 10, 11):
        colours[k] = WIN['amber']
    base, x0, bw, gap = H - 34, 560, 14, 4
    for i, (h, c) in enumerate(zip(heights, colours)):
        s.add(f'<rect x="{x0 + i * (bw + gap)}" y="{base - h}" width="{bw}" height="{h}" fill="{c}"/>')
    s.add(f'<path d="M{x0 - 6} {base + 0.5}H{x0 + len(heights) * (bw + gap) + 2}" stroke="{VIOLET}" stroke-opacity=".5"/>')
    s.save('hero.svg')


def card(file, obj, kind, title, summary, idx, folder, accent):
    """One part of the app, as a terminal window, in the accent of its wheel tab."""
    p = WIN
    pad = 26
    width = 791 - 2 * pad
    lines = b.wrap(summary, 'sans4', 15, width)
    y_meta = 60
    y_h3 = y_meta + 36
    y_txt = y_h3 + 30
    H = int(y_txt + 22 * (len(lines) - 1) + 30 + 9)
    s = b.Svg(800, H, f'{title}: {summary}')
    b.window(s, 1.5, 1.5, 791, H - 9, f'rama@asc: ~/stepwise — ls ./{folder}', meta=f'{idx}/3')
    s.add(f'<rect x="{pad}" y="{y_meta - 9}" width="9" height="9" fill="{accent}"/>',
          s.text(pad + 18, y_meta, f'OBJ-{obj} · {kind}', 'mono4', 11, accent, ls=1.54),
          stacked(lambda fill, dx: s.text(pad + dx, y_h3, title, 'mono6', 26, fill), accent, '#2a2359'))
    for i, ln in enumerate(lines):
        s.add(s.text(pad, y_txt + 22 * i, ln, 'sans4', 15, p['muted']))
    s.save(file)


if __name__ == '__main__':
    print(f'writing to {HERE}')
    hero()
    b.heading('h-about', 'About', '~/stepwise', 'cat about.md', 'ONE STEP AT A TIME')
    b.heading('h-inside', 'Inside', '~/stepwise', 'ls -la', 'SORTING · PATHS · STRUCTURES')
    b.heading('h-license', 'License', '~/stepwise', 'cat LICENSE', 'ALL RIGHTS RESERVED')
    card('c-sorting.svg', '01', 'ALGORITHMS', 'Sorting',
         'Bubble, selection, insertion, merge, quick and heap sort. Compared bars hop, swapped bars lift past '
         'each other, merge sort splits into a tree and merges back up, and heap sort draws its heap.',
         1, 'algorithms', VIOLET)
    card('c-pathfinding.svg', '02', 'PATHFINDING', 'Pathfinding',
         'Breadth-first and depth-first search on a maze, a graph or a directed graph. Nodes turn white, '
         'then grey, then black as they are found and explored, and you can pick the start and goal yourself.',
         2, 'pathfinding', WIN['amber'])
    card('c-structures.svg', '03', 'DATA STRUCTURES', 'Data structures',
         'A stack as a pile of plates and a queue as a line of bars. Every push, pop, peek, enqueue and '
         'dequeue is acted out and explained as it happens.',
         3, 'data-structures', WIN['cyan'])
