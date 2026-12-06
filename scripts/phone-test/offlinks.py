"""Off-year buttons: tap height of each link/button at phone widths; prints JSON."""
import json, mimetypes, pathlib
from playwright.sync_api import sync_playwright

ROOT = pathlib.Path(__file__).resolve().parents[2]  # the project folder
BASE = "http://clock.test/"

def serve(route):
    p = route.request.url[len(BASE):].split("?")[0] or "index.html"
    f = ROOT / p
    route.fulfill(status=200 if f.is_file() else 404, body=f.read_bytes() if f.is_file() else b"",
                  content_type=mimetypes.guess_type(str(f))[0] or "application/octet-stream")

out = {}
with sync_playwright() as pw:
    br = pw.chromium.launch()
    for w in [320, 360, 390, 412, 521, 861]:
        ctx = br.new_context(viewport={"width": w, "height": 800}, device_scale_factor=3, is_mobile=True, has_touch=True, color_scheme="dark")
        page = ctx.new_page(); page.route(BASE + "**", serve)
        page.goto(BASE + "index.html"); page.wait_for_timeout(1000)
        page.tap("#nextYear"); page.wait_for_timeout(400)
        page.locator("#offJump").scroll_into_view_if_needed()
        out[w] = page.evaluate("""(() => [...document.querySelectorAll('.offlinks a, .offlinks button')].map(e => {
            const r = e.getBoundingClientRect(); const t = document.elementFromPoint(r.left + r.width/2, r.top + r.height/2);
            return {t: e.textContent.trim().slice(0, 20), h: Math.round(r.height), top: Math.round(r.top), right: Math.round(r.right),
                    vw: document.documentElement.clientWidth, hitOk: !!t && (t === e || e.contains(t))} }))()""")
        page.tap("#offJump"); page.wait_for_timeout(300)
        out[str(w) + "_after"] = [page.text_content("#yearLabel"),
                                  page.evaluate("document.activeElement.id"),
                                  page.evaluate("document.documentElement.scrollWidth - document.documentElement.clientWidth")]
        ctx.close()
    br.close()
print(json.dumps(out, ensure_ascii=False))
