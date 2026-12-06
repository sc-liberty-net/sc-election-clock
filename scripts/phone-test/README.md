# Phone test

Drives the clock in an emulated phone (Chromium, touch, 3× screen) and reads numbers back: page width, tap-target sizes, taps that land on the wrong thing, focus after each control, tooltip behaviour, and the county menu across clock ticks. Recovered 2026-12-06 from the 2026-10-04 phone pass.

Needs Python with Playwright (`pip install playwright`, then `playwright install chromium`). The page is served straight from this project folder; nothing is fetched from the live site. Screenshots and report files go to a `sc-clock-phone-test` folder in the system temp directory, not into the project.

| Script | What it checks |
|---|---|
| `phone.py` | Main pass, 9 widths × dark/light: overflow, small or blocked taps, tooltip, 2027 view, every panel |
| `phone2.py` | Focus after year change and county pick, Check button focus, 2027 tooltip, frame times |
| `phone3.py` | Citations bar fits on one line; tooltip overlap |
| `offlinks.py` | Off-year buttons: tap height and where focus goes |
| `t80.py` | Task 80: county menu keeps focus through midnight and a 7-hour tab wake (fake clock) |
| `summ.py` | Short summary of `phone.py`'s report |
| `after.py` | Combined summary of `phone.py`, `phone2.py` and `phone3.py` |

Run from the project folder, e.g. `python scripts/phone-test/phone.py` then `python scripts/phone-test/summ.py`. A clean run shows `escapes []`, `dead []`, `small: []` and `errs []` on every row.

Emulation can't prove real-hardware behaviour (actual finger size, iOS Safari quirks, real network). Do one pass on a real phone too.
