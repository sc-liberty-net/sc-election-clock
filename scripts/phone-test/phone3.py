"""Citations bar on one line and tooltip overlap at each width; writes report3.json."""
import json, mimetypes, pathlib
import tempfile
OUTDIR = pathlib.Path(tempfile.gettempdir(), "sc-clock-phone-test"); OUTDIR.mkdir(exist_ok=True)
from playwright.sync_api import sync_playwright

ROOT = pathlib.Path(__file__).resolve().parents[2]  # the project folder
OUT = OUTDIR / "shots"; OUT.mkdir(exist_ok=True)
BASE = "http://clock.test/"

def serve(route):
    p = route.request.url[len(BASE):].split("?")[0] or "index.html"
    f = ROOT / p
    route.fulfill(status=200 if f.is_file() else 404, body=f.read_bytes() if f.is_file() else b"",
                  content_type=mimetypes.guess_type(str(f))[0] or "application/octet-stream")

TICK = """(() => { const s = document.querySelector('#provPanel > summary'), t = s.querySelector('.provtick'),
  ti = s.querySelector('.sp-title'), c = document.getElementById('provTier');
  const r = e => { const q = e.getBoundingClientRect(); return [Math.round(q.left), Math.round(q.top), Math.round(q.right), Math.round(q.bottom)] };
  return {sum: r(s), title: r(ti), tier: r(c), tick: r(t), tickOwnLine: t.getBoundingClientRect().top >= ti.getBoundingClientRect().bottom - 1} })()"""

res = {}
with sync_playwright() as pw:
    br = pw.chromium.launch()
    for w in [360, 370, 380, 389, 390, 412]:
        ctx = br.new_context(viewport={"width": w, "height": 800}, device_scale_factor=3, is_mobile=True, has_touch=True, color_scheme="dark")
        page = ctx.new_page(); page.route(BASE + "**", serve)
        page.goto(BASE + "index.html"); page.wait_for_timeout(1200)
        r = {"2026": page.evaluate(TICK)}
        page.tap("#nextYear"); page.wait_for_timeout(400)
        r["2027"] = page.evaluate(TICK)
        brief = page.evaluate("document.getElementById('nowBar').classList.contains('brief')")
        r["brief2027"] = brief
        if brief:
            # open the tooltip, then tap where it overlaps the Citations bar
            page.tap("#nowBrief"); page.wait_for_timeout(300)
            pt = page.evaluate("""(() => { const f = document.getElementById('nowFull').getBoundingClientRect(),
                s = document.querySelector('#provPanel > summary').getBoundingClientRect();
                const top = Math.max(f.top, s.top), bot = Math.min(f.bottom, s.bottom);
                return bot > top ? [Math.round((f.left + f.right) / 2), Math.round((top + bot) / 2)] : null })()""")
            r["overlap_point"] = pt
            if pt:
                r["hit_at_overlap"] = page.evaluate(f"(() => {{ const t = document.elementFromPoint({pt[0]}, {pt[1]}); return t.tagName + '#' + t.id + '.' + t.className }})()")
                page.touchscreen.tap(pt[0], pt[1]); page.wait_for_timeout(400)
                r["citations_opened_by_tap"] = page.evaluate("document.getElementById('provPanel').open")
                r["tip_after_tap_on_it"] = page.evaluate("getComputedStyle(document.getElementById('nowFull')).visibility")
                page.screenshot(path=str(OUT / f"tip-overlap-{w}.png"))
                # second tap on the same spot
                page.touchscreen.tap(pt[0], pt[1]); page.wait_for_timeout(400)
                r["citations_open_after_2nd_tap"] = page.evaluate("document.getElementById('provPanel').open")
                r["tip_after_2nd_tap"] = page.evaluate("getComputedStyle(document.getElementById('nowFull')).visibility")
        res[w] = r
        ctx.close()
    br.close()
(OUTDIR / "report3.json").write_text(json.dumps(res, indent=1), encoding="utf-8")
