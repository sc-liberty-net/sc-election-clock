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

## Check on a real phone

None of these has been done yet. Each was flagged on 2026-10-04 as beyond what emulation can show.

- **Time pop-up (F1):** in 2027 at a narrow width, tap the short time line, then tap the Citations bar under the pop-up. Citations should open and the pop-up should close. Check this in both real Chrome and Safari.
- **Button focus (F2):** Safari on iPhone doesn't focus buttons on tap, so the focus fixes behave differently there. Check that nothing jumps or scrolls oddly after the year arrows, "Go To 2028" or a Check button.
- **County picker:** after choosing a county and pressing iOS's "Done", the picker should keep focus without reopening.
- **Older Safari (before 15):** it may scroll the page when focus is moved back to a control. The impact is low.
- **Smoothness:** with the Assembly panel open, the clock should still tick smoothly on a real phone's graphics chip.
- **Feel:** check double-tap zoom and scrolling.

**A deliberate trade-off:** the F1 fix lets taps pass through the time pop-up (`pointer-events: none`). As a result, a mouse user in a narrow desktop window can no longer hover onto the pop-up to keep it open or select its text. That was accepted for a tooltip that holds no controls.
