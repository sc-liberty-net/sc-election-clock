"""Print the combined summary of report.json, report2.json, report3.json (run after phone, phone2, phone3)."""
import sys; sys.stdout.reconfigure(encoding="utf-8")
import json, pathlib
import tempfile
OUTDIR = pathlib.Path(tempfile.gettempdir(), "sc-clock-phone-test"); OUTDIR.mkdir(exist_ok=True)
D = OUTDIR
R1 = json.load(open(D / "report.json", encoding="utf-8"))
R2 = json.load(open(D / "report2.json", encoding="utf-8"))
R3 = json.load(open(D / "report3.json", encoding="utf-8"))

print("== boot, all widths x schemes")
for r in R1:
    b = r["boot"]
    esc = [e for e in b["escapes"] if not e["clipped"]]
    small = sorted({(s["name"][:30], s["w"], s["h"]) for s in b["small"]})
    print(r["scheme"], r["w"], "docW-vw", b["docScrollW"] - b["vw"], "esc", len(esc), "errs", r["errors"][:2],
          "small", small)
print("== flows (focus)")
for r in R1:
    if "flows" in r:
        f = r["flows"]
        keys = ["focus_after_next", "focus_after_prev_to_floor", "kbd_focus_after_prev_to_floor", "focus_after_offJump",
                "year_after_offJump", "focus_after_county", "check_focus_busy", "check_focus_done", "check_label_done", "check_msg"]
        print(r["scheme"], r["w"], {k: f.get(k) for k in keys})
        bad = {p: s for p, s in f["panels"].items() if not (s["open"] and s["closed_again"] and s["overRight"] <= 0 and s["focus_closed"] == "SUMMARY")}
        print("   panels ok:", not bad, bad or "", {p: s["h_closed"] for p, s in f["panels"].items()})
print("== follow-up")
for w, r in R2.items():
    print(w, {k: r.get(k) for k in ["sel_focus_before", "sel_focus_after", "sel_focus_after_2_ticks", "check_kbd_focus_busy",
          "check_kbd_focus_done", "tip_2027_tap", "tip_2027_tap_away", "tip_2027_touch_pointer_only", "throttled", "sp_held_open_after_3s"]},
          "held", [(p, h["h"], h["ok"], h["opens"]) for p, h in r["held"]])
print("== citations bar + tooltip overlap")
for w, r in R3.items():
    print(w, "2026 bar h", r["2026"]["sum"][3] - r["2026"]["sum"][1], "dotOwnLine", r["2026"]["tickOwnLine"],
          "title h", r["2026"]["title"][3] - r["2026"]["title"][1], "dot right", r["2026"]["tick"][2], "bar right", r["2026"]["sum"][2],
          "| 2027 bar h", r["2027"]["sum"][3] - r["2027"]["sum"][1], "dotOwnLine", r["2027"]["tickOwnLine"],
          "| brief", r["brief2027"], {k: r.get(k) for k in ["hit_at_overlap", "citations_opened_by_tap", "tip_after_tap_on_it"]})
