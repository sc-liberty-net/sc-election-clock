"""Remake the link-preview card and the PNG icons.

Writes og.png (1200x630) from scripts/card.html, and apple-touch-icon.png (180x180)
and favicon-32.png from favicon.svg, into the project folder. favicon.svg is the
source of the mark; edit it, or card.html for the card's words, then run:

    python scripts/make-card.py

Needs Python Playwright with Chromium. The card is drawn in Segoe UI, so run it on
Windows or the type will change.
"""
import pathlib
from playwright.sync_api import sync_playwright

proj = pathlib.Path(__file__).resolve().parent.parent
svg = (proj / 'favicon.svg').read_text()
# Home screen: full bleed with a wider margin; the phone rounds the corners itself.
square = (svg.replace('viewBox="0 0 100 100"', 'viewBox="-12 -12 124 124"')
             .replace('<rect width="100" height="100" rx="22" ', '<rect x="-12" y="-12" width="124" height="124" '))
assert square != svg and 'rx=' not in square, 'favicon.svg no longer has the expected frame'

with sync_playwright() as p:
    b = p.chromium.launch()
    pg = b.new_page(viewport={'width': 1300, 'height': 800})
    pg.goto((proj / 'scripts' / 'card.html').as_uri())
    pg.locator('#card').screenshot(path=str(proj / 'og.png'))
    for name, size, art in [('apple-touch-icon.png', 180, square), ('favicon-32.png', 32, svg)]:
        pg = b.new_page(viewport={'width': size, 'height': size})
        pg.set_content('<style>*{margin:0}svg{display:block;width:%dpx;height:%dpx}</style>%s'
                       % (size, size, art))
        pg.screenshot(path=str(proj / name), omit_background=True)
    b.close()
print('wrote og.png, apple-touch-icon.png, favicon-32.png')
