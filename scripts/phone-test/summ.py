"""Print a short summary of report.json (run after phone.py)."""
import sys; sys.stdout.reconfigure(encoding="utf-8")
import json, pathlib
import tempfile
OUTDIR = pathlib.Path(tempfile.gettempdir(), "sc-clock-phone-test"); OUTDIR.mkdir(exist_ok=True)
R = json.load(open(OUTDIR / "report.json"))
for r in R:
    b = r["boot"]
    esc = [e for e in b["escapes"] if not e["clipped"]]
    print(r["scheme"], r["w"], "bg", r["bg"], "docW", b["docScrollW"], "vw", b["vw"],
          "escapes", esc[:4], "dead", b["dead"], "errs", r["errors"][:3])
    print("   small:", [(s["name"], s["w"], s["h"]) for s in b["small"]])
print()
for r in R:
    if "flows" in r:
        print("=====", r["scheme"], r["w"])
        f = dict(r["flows"]); panels = f.pop("panels")
        for k, v in f.items(): print("  ", k, "=", v)
        for pid, st in panels.items(): print("   panel", pid, st)
