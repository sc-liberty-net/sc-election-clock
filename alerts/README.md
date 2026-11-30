# Election Alerts

Visitors sign up on the Election Clock. They get an email when a race is newly scheduled
in their area, and reminders before each one. The list lives in a Google Sheet.

## The Pieces

| File | What It Does |
| --- | --- |
| `Code.js` | The Google side: takes sign-ups, keeps the Sheet, sends the email on two timers. |
| `Logic.js` | The rules: who hears about which race, and what the emails say. Tested on its own. |
| `appsscript.json` | Google's settings for the script: Eastern time, and a web address anyone can post to. |
| `test/logic.test.js` | `node --test test/logic.test.js` from this folder. Run after any change to `Logic.js`. |

On the page, the sign-up box is the `Get Election Alerts` section of `index.html`. It
stays in **preview** (saves nothing, says so) until `ALERTS_URL` in its script is filled in.

## Who Hears About What

- **Just my area** (the default): races in their county, plus statewide races. If they
  gave a town, other towns' city and town council races are left out. County, school,
  district and referendum races still come through.
- **All of South Carolina**: every race.
- A race the state lists with no county reaches only people whose town it names, and
  "All of South Carolina" subscribers.
- **ZIP** is saved but not used for matching yet. It is there for district races (state
  House, school board) once those are matched.
- **Liberty News** is a separate yes/no. Alerts never depend on it.

## When Email Goes Out

| Timer | Sends |
| --- | --- |
| Every 6 hours | "Newly scheduled" alerts for races that appeared on the state's calendar since the last check. |
| Every morning, 8 a.m. | The same, plus reminders 35–30 days out (register by the date given), 7 days out, and the day before. Also any confirm emails the daily limit held back. |

One email per person per run, however many races it covers. The first run ever only
records what is already on the calendar, so nobody gets 160 alerts at once.

**The daily limit.** A regular Gmail account sends to about 100 people a day; paid
Google Workspace about 1,500. When the limit is reached, the rest wait for the next run
(reminder windows are several days wide, and a new-race alert stays news for three days).
Once the list outgrows that, alerts need a mail service; `Code.js` sends through
`MailApp` in exactly two places, so that change is contained.

## Turning It On

1. **Pick the Google account that owns the list.** Everything the script makes belongs to it,
   and the mail comes from it.
2. Create the script and Sheet in that account, push these files, and deploy it as a web app.
   Claude does this with `clasp`, under that account's login.
3. **The owner opens the Sheet → Extensions → Apps Script → runs `setup`** and approves
   Google's permission screen. That one click makes the tabs, the settings and the two
   timers. Nothing else can.
4. In the **Settings** tab: put your own email in `TEST_RECIPIENTS`, and fill `ORG_LINE`
   (who sends the email, and a mailing address).
5. Put the web app's `/exec` address into `ALERTS_URL` in `index.html` and publish the page.
6. Sign up from your phone with the test address, confirm from the email, and check the row.
   **Election Alerts → Preview the next morning run** shows what would go out, sending nothing.
7. Go live: set `TEST_MODE` to exactly `FALSE`. Until then, mail goes only to `TEST_RECIPIENTS`.

## The Sheet

| Tab | Holds |
| --- | --- |
| Settings | Test mode, test addresses, the sender line, the page and data addresses. |
| Subscribers | One row per person: email, county, town, ZIP, which elections, Liberty News, status. |
| Elections Seen | Every race the script has seen, and when it first appeared. |
| Sent | Every alert sent, so nothing goes twice. |
| Log | Each run's summary, and anything that failed. |

Status is **Pending** until they click the confirm link, **Confirmed** after, and **Stopped**
if they click the stop link in any email. Only Confirmed rows get alerts.
