"""Follow-up pass: focus after year change and county pick, 2027 tooltip; writes report2.json."""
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
    if f.is_file():
        route.fulfill(status=200, body=f.read_bytes(), content_type=mimetypes.guess_type(str(f))[0] or "application/octet-stream")
    else:
        route.fulfill(status=404, body="")

def active(page):
    return page.evaluate("(() => { const a = document.activeElement; return a ? a.tagName + (a.id ? '#' + a.id : '') + (a.className ? '.' + a.className : '') : null })()")

def tip(page):
    return page.evaluate("""(() => { const f = document.getElementById('nowFull'), b = document.getElementById('nowBar');
      const cs = getComputedStyle(f); return {brief: b.classList.contains('brief'), vis: cs.visibility, op: cs.opacity}; })()""")

res = {}
with sync_playwright() as pw:
    for w, h in [(360, 780), (390, 844), (412, 780)]:
        br = pw.chromium.launch()
        ctx = br.new_context(viewport={"width": w, "height": h}, device_scale_factor=3, is_mobile=True, has_touch=True, color_scheme="dark")
        page = ctx.new_page(); page.route(BASE + "**", serve)
        page.goto(BASE + "index.html"); page.wait_for_timeout(1500)
        r = {}

        # A. Occlusion recheck: every held-races bar with its parent panel OPEN; inline links by first client rect
        r["held"] = []
        for pid in page.evaluate("[...document.querySelectorAll('details.grp')].map(d => d.id)"):
            page.locator(f"#{pid} > summary").tap(); page.wait_for_timeout(300)
            for i in range(page.locator(f"#{pid} .heldwrap > summary").count()):
                s = page.locator(f"#{pid} .heldwrap > summary").nth(i)
                s.scroll_into_view_if_needed()
                hit = s.evaluate("""el => { const r = el.getBoundingClientRect(); const x = r.left + r.width/2, y = r.top + r.height/2;
                    const t = document.elementFromPoint(x, y); return {ok: !!t && (t === el || el.contains(t)), h: Math.round(r.height), w: Math.round(r.width),
                    hit: t ? t.tagName + '.' + t.className : null} }""")
                s.tap(); page.wait_for_timeout(250)
                hit["opens"] = s.evaluate("el => el.parentElement.open")
                s.tap(); page.wait_for_timeout(150)
                r["held"].append((pid, hit))
            page.locator(f"#{pid} > summary").tap(); page.wait_for_timeout(200)
        r["footer_links"] = page.evaluate("""(() => [...document.querySelectorAll('footer a')].map(a => { a.scrollIntoView({block:'center'});
            const q = a.getClientRects()[0]; const t = document.elementFromPoint(q.left + q.width/2, q.top + q.height/2);
            return [a.textContent.trim().slice(0, 30), !!t && (t === a || a.contains(t)), Math.round(q.height)] }))()""")

        # B. Special panel and its held list stay open across clock ticks
        page.evaluate("scrollTo(0,0)")
        page.locator("#special > summary").tap(); page.wait_for_timeout(300)
        hw = page.locator("#spBody .heldwrap > summary")
        if hw.count():
            hw.first.scroll_into_view_if_needed(); hw.first.tap(); page.wait_for_timeout(200)
            before = page.evaluate("document.querySelector('#spBody .heldwrap').open")
            node = page.evaluate_handle("document.querySelector('#spBody .heldwrap')")
            page.wait_for_timeout(3200)
            r["sp_held_open_after_3s"] = [before, page.evaluate("document.querySelector('#spBody .heldwrap') ? document.querySelector('#spBody .heldwrap').open : null"),
                                          node.evaluate("n => n.isConnected")]
        # C. County select: focus it, change by keyboard, see if node survives and where focus lands
        sel = page.locator("#spCountySel")
        sel.scroll_into_view_if_needed(); sel.focus()
        r["sel_focus_before"] = active(page)
        h0 = page.evaluate_handle("document.getElementById('spCountySel')")
        page.evaluate("""(() => { const s = document.getElementById('spCountySel'); s.selectedIndex = 2; s.dispatchEvent(new Event('change', {bubbles:true})); })()""")
        page.wait_for_timeout(300)
        r["sel_node_survives"] = h0.evaluate("n => n.isConnected")
        r["sel_focus_after"] = active(page)
        page.wait_for_timeout(2200)
        r["sel_focus_after_2_ticks"] = active(page)
        page.locator("#special > summary").tap(); page.wait_for_timeout(200)

        # D. Check button by keyboard
        page.focus("#checkBtn"); page.keyboard.press("Enter"); page.wait_for_timeout(50)
        r["check_kbd_disabled_now"] = page.is_disabled("#checkBtn")
        r["check_kbd_focus_busy"] = active(page)
        page.wait_for_timeout(8000)
        r["check_kbd_focus_done"] = active(page)

        # E. Off-year: now-bar tooltip at 2027
        page.evaluate("scrollTo(0,0)")
        page.tap("#nextYear"); page.wait_for_timeout(500)
        r["tip_2027_boot"] = tip(page)
        if r["tip_2027_boot"]["brief"]:
            page.tap("#nowBrief"); page.wait_for_timeout(300)
            r["tip_2027_tap"] = tip(page)
            r["tip_rect_vs_vw"] = page.evaluate("(() => { const q = document.getElementById('nowFull').getBoundingClientRect(); return [Math.round(q.left), Math.round(q.right), document.documentElement.clientWidth] })()")
            page.screenshot(path=str(OUT / f"tip2027-{w}.png"))
            page.tap("#pageSub"); page.wait_for_timeout(300)
            r["tip_2027_tap_away"] = tip(page)
            page.evaluate("""(() => { const el = document.getElementById('nowBrief'), b = el.getBoundingClientRect();
                for (const t of ['pointerover','pointerenter','pointerdown','pointermove','pointermove','pointerup'])
                  el.dispatchEvent(new PointerEvent(t, {pointerType:'touch', bubbles:true, clientX:b.left+4, clientY:b.top+4, isPrimary:true})); })()""")
            page.wait_for_timeout(200)
            r["tip_2027_touch_pointer_only"] = tip(page)
        page.tap("#prevYear"); page.wait_for_timeout(300)

        # F. Frame cost at 4x CPU throttle with the biggest panel open, clock ticking
        cdp = ctx.new_cdp_session(page)
        cdp.send("Emulation.setCPUThrottlingRate", {"rate": 4})
        page.locator("#grp-assembly > summary").scroll_into_view_if_needed()
        page.locator("#grp-assembly > summary").tap(); page.wait_for_timeout(500)
        r["throttled"] = page.evaluate("""() => new Promise(res => {
            const lt = []; const po = new PerformanceObserver(l => l.getEntries().forEach(e => lt.push(Math.round(e.duration))));
            po.observe({type: 'longtask', buffered: false});
            const fr = []; let last = performance.now(); const end = last + 5000;
            (function f(t) { fr.push(t - last); last = t; if (t < end) requestAnimationFrame(f); else {
               po.disconnect(); fr.sort((a,b)=>a-b);
               const p = q => Math.round(fr[Math.floor(q*(fr.length-1))]*10)/10;
               res({frames: fr.length, p50: p(.5), p95: p(.95), max: p(1), longtasks: lt}); } })(last);
            requestAnimationFrame(f => {});
        })""")
        # scroll jitter through the long panel: overshoot and return with touch-like wheel steps
        t0 = page.evaluate("performance.now()")
        for dy in [600, 900, -300, 1200, -500, 800]:
            page.mouse.wheel(0, dy); page.wait_for_timeout(60)
        r["scrollX_after_jitter"] = page.evaluate("scrollX")
        cdp.send("Emulation.setCPUThrottlingRate", {"rate": 1})
        res[w] = r
        br.close()

(OUTDIR / "report2.json").write_text(json.dumps(res, indent=1, ensure_ascii=False), encoding="utf-8")
