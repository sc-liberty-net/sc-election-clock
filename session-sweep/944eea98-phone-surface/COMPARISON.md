# Sweep: 944eea98, SC Election Clock (phone surface pass)

Swept through 2026-12-07T07:37:42Z. 97 entries, one slice, read inline. The Oct 4 reviewer's report (agent a72364df7debc552e) was pulled from the transcript separately. No profile, so it was compared by hand against README.md, alerts/README.md, scripts/phone-test/README.md, index.html, the Room and the Logbook entry.

## N, new (not recorded anywhere)
- **N1: Real-phone checks never done** (Claude, 2026-10-04 13:12 and 13:23; reviewer item 6):
  - F1: does the tap go through the pop-up in real Chrome and Safari?
  - F2: Safari on iPhone doesn't focus buttons on tap.
  - Refocusing the county picker after iOS's "Done" button.
  - `preventScroll` in Safari older than 15.
  - Smoothness on a real phone's graphics chip.
  - Double-tap zoom and scroll feel.

  scripts/phone-test/README.md says only "do one pass on a real phone", in general terms.
- **N2: Mouse users lose hover-to-keep-open on the time pop-up** (reviewer item 4). This was a deliberate trade for F1 and isn't written down anywhere.

## G, gap (the reviewer saw an unrelated problem; it was never logged)
- **G1: Two stale code comments in index.html**, wrong before the Oct 4 change. Still present on 2026-12-07:
  - Lines 225–226 say the arrows were "fixed 40px … flex down to 32px". They are 44px tall now.
  - Lines 859–860 say the dot "needs no right margin". It has a 6px margin.

  Under the CLAUDE.md rule on unrelated problems, these should have been logged in the Room.
- **G2: Style nit.** index.html:378 uses `@media (max-width: 400px)` where the file's own convention is container queries. It works as written.

## Already there
- Email sign-up advice: superseded by alerts/ (built by another session), which covers storage, county targeting and the Gmail daily limit.
- Petition-tree fit: superseded by alerts/.
- Task 80, task 81, every lesson and the scripts: in the Room, the Logbook and the project.

## Not carried forward
- Closeout and sweep housekeeping turns: process only.

## Where each went
- N1, N2: scripts/phone-test/README.md, "Check on a real phone" section (2026-12-07, Ethan's yes).
- G1, G2: Mission Control Room task 199, flagged unrelated (2026-12-07, Ethan's yes).
