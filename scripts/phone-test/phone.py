"""Main phone pass: every width x dark/light - overflow, tap sizes, tooltip, 2027 view, each panel; writes report.json + shots/."""
import json, mimetypes, pathlib, sys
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
        route.fulfill(status=200, body=f.read_bytes(),
                      content_type=mimetypes.guess_type(str(f))[0] or "application/octet-stream")
    else:
        route.fulfill(status=404, body="")

WIDTHS = [(360, 780), (390, 844), (412, 780), (519, 844), (521, 844),
          (719, 844), (721, 844), (859, 900), (861, 900)]
FULL = {360, 390, 412}

JS_BOOT = r"""
() => {
  const vw = document.documentElement.clientWidth;
  const out = {vw, docScrollW: document.documentElement.scrollWidth, escapes: [], dead: [], small: []};
  // off-canvas: any visible element whose right edge passes the viewport
  for (const el of document.querySelectorAll('body *')) {
    const cs = getComputedStyle(el);
    if (cs.visibility === 'hidden' || cs.display === 'none') continue;
    const r = el.getBoundingClientRect();
    if (r.width === 0 || r.height === 0) continue;
    if (r.right > vw + 0.5 || r.left < -0.5) {
      let p = el.parentElement, clipped = false;
      while (p && p !== document.body) {
        const pc = getComputedStyle(p);
        if (/(hidden|clip|auto|scroll)/.test(pc.overflowX)) {
          const pr = p.getBoundingClientRect();
          if (pr.right <= vw + 0.5 && pr.left >= -0.5) { clipped = true; break; }
        }
        p = p.parentElement;
      }
      out.escapes.push({el: el.tagName + (el.id ? '#' + el.id : '') + (el.className && typeof el.className === 'string' ? '.' + el.className.split(' ')[0] : ''),
                        left: Math.round(r.left), right: Math.round(r.right), clipped});
    }
  }
  // occlusion + size for every visible control in the first screen and below
  const ctl = document.querySelectorAll('button, a[href], summary, select, [tabindex]:not([tabindex="-1"])');
  for (const el of ctl) {
    const r = el.getBoundingClientRect();
    const cs = getComputedStyle(el);
    if (!r.width || !r.height || cs.visibility === 'hidden') continue;
    let hidden = false, p = el;
    while (p) { if (p.tagName === 'DETAILS' && !p.open && !p.querySelector(':scope > summary').contains(el)) { hidden = true; break; } p = p.parentElement; }
    if (hidden) continue;
    const name = (el.id ? '#' + el.id : el.tagName) + ' "' + (el.textContent || '').trim().slice(0, 28) + '"';
    if (el.tagName !== 'A' || el.classList.contains('checkbtn')) {
      if (r.height < 44 || r.width < 44) out.small.push({name, w: Math.round(r.width), h: Math.round(r.height)});
    }
    window.scrollTo(0, Math.max(0, r.top + scrollY - innerHeight / 2));
    const r2 = el.getClientRects()[0] || el.getBoundingClientRect();  // first line box: a wrapped link's overall box centre falls between lines
    const x = r2.left + r2.width / 2, y = r2.top + r2.height / 2;
    const hit = document.elementFromPoint(x, y);
    if (!hit || !(el === hit || el.contains(hit))) {
      out.dead.push({name, hit: hit ? hit.tagName + (hit.id ? '#' + hit.id : '') + '.' + (typeof hit.className === 'string' ? hit.className : '') : null});
    }
  }
  window.scrollTo(0, 0);
  return out;
}
"""

def active(page):
    return page.evaluate("""() => { const a = document.activeElement;
      return a ? a.tagName + (a.id ? '#' + a.id : '') : null }""")

def tooltip_state(page):
    return page.evaluate("""() => { const f = document.getElementById('nowFull'), b = document.getElementById('nowBar');
      const cs = getComputedStyle(f); return {brief: b.classList.contains('brief'), vis: cs.visibility, op: cs.opacity}; }""")

def run(pw, scheme, w, h, report):
    br = pw.chromium.launch()
    ctx = br.new_context(viewport={"width": w, "height": h}, device_scale_factor=3,
                         is_mobile=True, has_touch=True, color_scheme=scheme)
    page = ctx.new_page()
    errors = []
    page.on("pageerror", lambda e: errors.append(str(e)))
    page.on("console", lambda m: m.type == "error" and errors.append(m.text))
    page.route(BASE + "**", serve)
    page.goto(BASE + "index.html")
    page.wait_for_timeout(1500)
    r = {"scheme": scheme, "w": w}
    r["bg"] = page.evaluate("getComputedStyle(document.body).backgroundColor")
    r["boot"] = page.evaluate(JS_BOOT)
    page.screenshot(path=str(OUT / f"{scheme}-{w}-boot.png"))

    if w in FULL:
        f = {}
        # S2: now-bar tooltip by tap, then tap elsewhere, then synthesized touch pointermove
        f["tip_boot"] = tooltip_state(page)
        if f["tip_boot"]["brief"]:
            page.tap("#nowBrief"); page.wait_for_timeout(300)
            f["tip_after_tap"] = tooltip_state(page)
            f["tip_rect"] = page.evaluate("(() => { const r = document.getElementById('nowFull').getBoundingClientRect(); return [Math.round(r.left), Math.round(r.right), Math.round(r.top), Math.round(r.bottom)] })()")
            f["tip_covers"] = page.evaluate("""(() => { const r = document.getElementById('nowFull').getBoundingClientRect();
                const hit = document.elementFromPoint(r.left + r.width/2, r.top + r.height/2); return hit ? hit.tagName + '#' + hit.id + '.' + hit.className : null })()""")
            page.screenshot(path=str(OUT / f"{scheme}-{w}-tip.png"))
            page.tap("h1#pageTitle"); page.wait_for_timeout(300)
            f["tip_after_tap_away"] = tooltip_state(page)
            f["focus_after_tap_away"] = active(page)
            # touch pointermove onto then off the brief, no tap
            page.evaluate("""(() => { const b = document.getElementById('nowBrief').getBoundingClientRect();
              const ev = (t, x, y, el) => el.dispatchEvent(new PointerEvent(t, {pointerType:'touch', bubbles:true, clientX:x, clientY:y, isPrimary:true}));
              const el = document.getElementById('nowBrief');
              ev('pointerover', b.left+5, b.top+5, el); ev('pointerenter', b.left+5, b.top+5, el); ev('pointermove', b.left+5, b.top+5, el);
              ev('pointerup', b.left+5, b.top+5, el); })()""")
            page.wait_for_timeout(200)
            f["tip_after_touch_pointermove"] = tooltip_state(page)
        # S3: year nav by tap — next, then prev back to the floor
        f["prev_disabled_at_boot"] = page.is_disabled("#prevYear")
        page.tap("#nextYear"); page.wait_for_timeout(400)
        f["year_after_next"] = page.text_content("#yearLabel")
        f["focus_after_next"] = active(page)
        f["offyear_visible"] = page.is_visible("#offyear")
        page.screenshot(path=str(OUT / f"{scheme}-{w}-2027.png"), full_page=True)
        page.tap("#prevYear"); page.wait_for_timeout(400)
        f["year_after_prev"] = page.text_content("#yearLabel")
        f["focus_after_prev_to_floor"] = active(page)
        # keyboard path for the same: focus next, Enter, then prev with Enter
        page.focus("#nextYear"); page.keyboard.press("Enter"); page.wait_for_timeout(300)
        page.focus("#prevYear"); page.keyboard.press("Enter"); page.wait_for_timeout(300)
        f["kbd_focus_after_prev_to_floor"] = active(page)
        # S7: off-year jump button
        page.tap("#nextYear"); page.wait_for_timeout(300)
        page.tap("#offJump"); page.wait_for_timeout(400)
        f["year_after_offJump"] = page.text_content("#yearLabel")
        f["focus_after_offJump"] = active(page)
        f["offyear_visible_after_jump"] = page.is_visible("#offyear")
        # back to now
        for _ in range(3):
            if not page.is_disabled("#prevYear"): page.click("#prevYear"); page.wait_for_timeout(200)
        # S4: every panel bar — tap open, measure overflow, tap closed, focus
        panels = page.evaluate("[...document.querySelectorAll('details > summary')].filter(s => s.getBoundingClientRect().height).map((s,i) => (s.parentElement.id || ('details' + i)))")
        f["panels"] = {}
        for pid in panels:
            sel = f"#{pid} > summary" if not pid.startswith("details") else None
            if not sel: continue
            loc = page.locator(sel)
            if not loc.is_visible(): continue
            loc.scroll_into_view_if_needed()
            h0 = page.evaluate(f"document.getElementById('{pid}').getBoundingClientRect().height")
            loc.tap(); page.wait_for_timeout(450)
            st = page.evaluate(f"""(() => {{ const d = document.getElementById('{pid}'); const vw = document.documentElement.clientWidth;
               let worst = 0, who = null;
               for (const el of d.querySelectorAll('*')) {{ const r = el.getBoundingClientRect(); if (!r.width) continue;
                 if (r.right - vw > worst) {{ worst = r.right - vw; who = el.tagName + '.' + (typeof el.className==='string'?el.className:''); }} }}
               return {{open: d.open, h: Math.round(d.getBoundingClientRect().height), overRight: Math.round(worst), who,
                        docScrollW: document.documentElement.scrollWidth}} }})()""")
            st["h_closed"] = round(h0)
            st["focus_open"] = active(page)
            page.screenshot(path=str(OUT / f"{scheme}-{w}-open-{pid}.png"), full_page=False)
            loc.scroll_into_view_if_needed(); loc.tap(); page.wait_for_timeout(300)
            st["closed_again"] = not page.evaluate(f"document.getElementById('{pid}').open")
            st["focus_closed"] = active(page)
            f["panels"][pid] = st
        # S5: county select inside Special
        page.locator("#special > summary").tap(); page.wait_for_timeout(300)
        if page.locator("#spCountySel").count():
            opts = page.eval_on_selector("#spCountySel", "s => [...s.options].map(o => o.value)")
            f["county_opts"] = len(opts)
            if len(opts) > 1:
                page.select_option("#spCountySel", opts[1]); page.wait_for_timeout(300)
                f["focus_after_county"] = active(page)
                f["county_value_kept"] = page.eval_on_selector("#spCountySel", "s => s.value") == opts[1]
                f["county_overflow"] = page.evaluate("(() => { const s = document.getElementById('spCountySel'); return Math.round(s.getBoundingClientRect().right - document.documentElement.clientWidth) })()")
        page.locator("#special > summary").tap(); page.wait_for_timeout(200)
        # S6: check button — tap, focus while busy and after
        page.locator("#checkBtn").scroll_into_view_if_needed()
        page.tap("#checkBtn"); page.wait_for_timeout(150)
        f["check_focus_busy"] = active(page)
        f["check_busy_label"] = page.text_content("#checkLabel")
        page.wait_for_timeout(9000)
        f["check_focus_done"] = active(page)
        f["check_msg"] = (page.text_content("#feedMsg") or "")[:140]
        f["check_label_done"] = page.text_content("#checkLabel")
        # scroll-jitter: drag overshoot on the page via touch-scroll then measure horizontal scroll
        f["scrollX_after"] = page.evaluate("scrollX")
        r["flows"] = f

    r["errors"] = errors
    report.append(r)
    br.close()

with sync_playwright() as pw:
    report = []
    for scheme in ("dark", "light"):
        for (w, h) in WIDTHS:
            run(pw, scheme, w, h, report)
            print(scheme, w, "done", flush=True)
    (OUT.parent / "report.json").write_text(json.dumps(report, indent=1))
