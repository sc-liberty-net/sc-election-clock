"""Task 80: county menu keeps focus across clock ticks and tab-wake (fake time); prints JSON."""
import json, mimetypes, pathlib, datetime
from playwright.sync_api import sync_playwright

ROOT = pathlib.Path(__file__).resolve().parents[2]  # the project folder
BASE = "http://clock.test/"

def serve(route):
    p = route.request.url[len(BASE):].split("?")[0] or "index.html"
    f = ROOT / p
    route.fulfill(status=200 if f.is_file() else 404, body=f.read_bytes() if f.is_file() else b"",
                  content_type=mimetypes.guess_type(str(f))[0] or "application/octet-stream")

def active(page):
    return page.evaluate("(() => { const a = document.activeElement; return a ? a.tagName + (a.id ? '#' + a.id : '') : null })()")

res = {}
with sync_playwright() as pw:
    br = pw.chromium.launch()
    for scenario in ["pick", "midnight_on_select", "midnight_on_button", "wake_after_7h"]:
        ctx = br.new_context(viewport={"width": 390, "height": 844}, device_scale_factor=3, is_mobile=True, has_touch=True)
        page = ctx.new_page(); page.route(BASE + "**", serve)
        page.route("https://scvotes.gov/**", lambda r: r.abort())      # keep the wake path offline and deterministic
        # 23:58 UTC so the day key turns two minutes in
        page.clock.install(time=datetime.datetime(2026, 10, 4, 23, 58, tzinfo=datetime.timezone.utc))
        page.goto(BASE + "index.html"); page.wait_for_timeout(1500)
        page.locator("#special > summary").tap(); page.wait_for_timeout(300)
        node = page.evaluate_handle("document.getElementById('spCountySel')")
        r = {}
        if scenario == "pick":
            page.focus("#spCountySel")
            page.evaluate("(() => { const s = document.getElementById('spCountySel'); s.selectedIndex = 3; s.dispatchEvent(new Event('change', {bubbles:true})); })()")
            page.wait_for_timeout(200)
        elif scenario == "midnight_on_select":
            page.focus("#spCountySel")
            page.clock.run_for("00:03:00"); page.wait_for_timeout(200)
        elif scenario == "midnight_on_button":
            page.focus("#checkBtn")
            page.clock.run_for("00:03:00"); page.wait_for_timeout(200)
        elif scenario == "wake_after_7h":
            page.focus("#spCountySel")
            page.clock.fast_forward("07:00:00")
            page.evaluate("document.dispatchEvent(new Event('visibilitychange'))")
            page.clock.run_for("00:00:05"); page.wait_for_timeout(1500)
        r["old_select_replaced"] = not node.evaluate("n => n.isConnected")
        r["focus"] = active(page)
        r["select_value"] = page.evaluate("document.getElementById('spCountySel') && document.getElementById('spCountySel').value")
        r["scrollY_stable"] = page.evaluate("scrollY")
        res[scenario] = r
        ctx.close()
    br.close()
print(json.dumps(res, indent=1))
