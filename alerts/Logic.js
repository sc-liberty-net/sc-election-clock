// Election Alerts — the pure logic. No Google services in this file, so the same
// code runs in Apps Script and under `node --test` (see test/logic.test.js).
// Everything that touches the Sheet, mail or the network is in Code.js.

var SC_COUNTIES = [
  'Abbeville', 'Aiken', 'Allendale', 'Anderson', 'Bamberg', 'Barnwell', 'Beaufort', 'Berkeley',
  'Calhoun', 'Charleston', 'Cherokee', 'Chester', 'Chesterfield', 'Clarendon', 'Colleton',
  'Darlington', 'Dillon', 'Dorchester', 'Edgefield', 'Fairfield', 'Florence', 'Georgetown',
  'Greenville', 'Greenwood', 'Hampton', 'Horry', 'Jasper', 'Kershaw', 'Lancaster', 'Laurens',
  'Lee', 'Lexington', 'McCormick', 'Marion', 'Marlboro', 'Newberry', 'Oconee', 'Orangeburg',
  'Pickens', 'Richland', 'Saluda', 'Spartanburg', 'Sumter', 'Union', 'Williamsburg', 'York'
];

// Reminder windows, in days before election day (inclusive). The registration one runs
// from 35 days out to the 30-day cutoff and never after it, so nobody is told to
// register for a race whose deadline has passed. A missed run catches up inside the window.
var REMINDERS = [
  { kind: 'r35', from: 35, to: 30 },
  { kind: 'r7', from: 7, to: 2 },
  { kind: 'r1', from: 1, to: 0 }
];
var REG_CUTOFF_DAYS = 30;

var EMAIL_RE = /^[^\s@<>()",;:]+@[^\s@<>()",;:]+\.[A-Za-z]{2,}$/;

function cleanText_(s, max) {
  s = String(s == null ? '' : s).replace(/[\u0000-\u001f\u007f<>]/g, ' ').replace(/\s+/g, ' ').trim();
  // A leading = + - @ would make the Sheet read the cell as a formula.
  if (/^[=+\-@]/.test(s)) s = "'" + s;
  return s.slice(0, max);
}

function canonicalEmail(e) { return String(e || '').trim().toLowerCase(); }

// Check a sign-up from the page. Returns { ok, answers } or { ok:false, reason, field }.
// reason 'bot' means the hidden field was filled; the caller tells a bot nothing.
function validateSignup(d) {
  if (!d || typeof d !== 'object') return { ok: false, reason: 'bad_request' };
  if (d.website) return { ok: false, reason: 'bot' };
  var email = canonicalEmail(d.email);
  if (!EMAIL_RE.test(email) || email.length > 254) return { ok: false, reason: 'invalid', field: 'email' };
  var county = SC_COUNTIES.filter(function (c) { return c.toLowerCase() === String(d.county || '').toLowerCase(); })[0];
  if (!county) return { ok: false, reason: 'invalid', field: 'county' };
  var zip = String(d.zip || '').trim();
  if (zip && !/^\d{5}$/.test(zip)) return { ok: false, reason: 'invalid', field: 'zip' };
  if (zip && !/^29\d{3}$/.test(zip)) return { ok: false, reason: 'invalid', field: 'zip' }; // SC ZIPs are 29xxx
  var scope = d.scope === 'state' ? 'All SC' : 'Local';
  return {
    ok: true,
    answers: {
      email: email,
      county: county,
      town: cleanText_(d.town, 60),
      zip: zip,
      scope: scope,
      liberty: d.liberty === true || d.liberty === 'yes' ? 'Yes' : 'No'
    }
  };
}

// Same collapse the page and Cronvass use: drop a trailing ALL-CAPS parenthetical,
// so "(CHARLESTON)" and "(DORCHESTER)" copies of one race share a key.
function electionKey(e) {
  var t = String(e.title || '').replace(/\s*\([A-Z][A-Z .'\-]*\)\s*$/, '').trim().toLowerCase();
  return t + '|' + e.date;
}

// Statewide by title only. The feed's "where" says "Statewide" whenever its county list
// is blank, and it leaves the list blank on some town races ("Bethune Mayor Special
// Election"), so trusting it would send a one-town race to every subscriber.
function isStatewide(e) {
  return /\bstatewide\b/i.test(e.title || '') || /^u\.?s\.? senate\b/i.test(e.title || '');
}

function norm_(s) {
  return String(s || '').toLowerCase().replace(/[^a-z0-9]+/g, ' ').replace(/\s+/g, ' ').trim();
}

function normTown_(s) { return norm_(s).replace(/^(?:city|town) of /, ''); }

// A city or town election, as the state's titles spell them: "Town of Gray Court Special
// Election", "Lyman Town Council Special Election", "West Pelzer Mayor Special Election",
// "General Election - Peak". County, school, district and referendum races are not.
function isMunicipal(e) {
  var t = String(e.title || '');
  return /^(?:city|town) of\b/i.test(t) || /\b(?:town|city) council\b/i.test(t) || /\bmayor\b/i.test(t) ||
    /^(?:general|special) election - /i.test(t);
}

var PLACE_STOP = /^(?:special|spec|general|gen|primary|runoff|election|elections|municipal|mayor|mayoral|council|town|city|dis|dist|district|ward|seat|referendum|\d+)$/;

// The place a town race is for, from its title: "City of Abbeville Dis 2 Special Election"
// -> "abbeville", "West Pelzer Mayor Special Election" -> "west pelzer",
// "General Election - Peak" -> "peak". Null if the title names no place.
function placeOf(e) {
  var t = norm_(e.title);
  var dash = /^(?:general|special) election (.+)$/.exec(t);
  if (dash && / - /.test(String(e.title))) t = dash[1];
  t = t.replace(/^(?:city|town) of /, '');
  var words = t.split(' '), out = [];
  // The first word is always the place ("Town of Ward Special Election").
  for (var i = 0; i < words.length && (i === 0 || !PLACE_STOP.test(words[i])); i++) out.push(words[i]);
  return out.length ? out.join(' ') : null;
}

// Same town, allowing one name to extend the other ("Hilton Head" / "Hilton Head Island"),
// but never a different town that shares a word ("Charleston" / "North Charleston").
function townInRace_(e, town) {
  var p = placeOf(e);
  if (!p) return true;
  return p === town || p.indexOf(town + ' ') === 0 || town.indexOf(p + ' ') === 0;
}

// Does this election concern this subscriber?
//   statewide races -> everyone
//   "All SC"        -> every race in the state
//   "Local"         -> races in their county; if they gave a town, other towns'
//                      city and town elections are left out. A town race the
//                      title can't place is kept, since a missed race costs more than a stray one.
//                      A race the feed gives no county reaches a local subscriber only
//                      through their town.
function matches(sub, e) {
  if (isStatewide(e)) return true;
  if (sub.scope === 'All SC') return true;
  var town = normTown_(sub.town);
  var counties = (e.counties || []).map(function (c) { return String(c).toLowerCase(); }); // the feed writes "Mccormick"
  if (counties.length === 0) return !!town && isMunicipal(e) && placeOf(e) != null && townInRace_(e, town);
  if (counties.indexOf(String(sub.county).toLowerCase()) === -1) return false;
  if (town && isMunicipal(e) && !townInRace_(e, town)) return false;
  return true;
}

// Whole days from `today` (YYYY-MM-DD, Eastern) to the election date.
function daysUntil(dateStr, today) {
  var a = Date.UTC(+today.slice(0, 4), +today.slice(5, 7) - 1, +today.slice(8, 10));
  var b = Date.UTC(+dateStr.slice(0, 4), +dateStr.slice(5, 7) - 1, +dateStr.slice(8, 10));
  return Math.round((b - a) / 86400000);
}

// Which reminder window is this election in today? Returns a kind or null.
function dueReminder(e, today) {
  var d = daysUntil(e.date, today);
  for (var i = 0; i < REMINDERS.length; i++) if (d <= REMINDERS[i].from && d >= REMINDERS[i].to) return REMINDERS[i].kind;
  return null;
}

function addDays_(dateStr, n) {
  var t = new Date(Date.UTC(+dateStr.slice(0, 4), +dateStr.slice(5, 7) - 1, +dateStr.slice(8, 10)) + n * 86400000);
  return t.toISOString().slice(0, 10);
}

// A race counts as "new" for a subscriber for this long after it first appears, so an
// alert held back by the day's mail quota still goes out on the next run.
var NEW_WINDOW_MS = 3 * 86400000;

// Plan one run. Returns [{ sub, items:[{ e, kind, alsoCovers }] }] — one email per subscriber at most.
//   elections : the current list (already deduplicated by Cronvass)
//   firstSeen : { electionKey: ms } for races that appeared after the baseline run
//   subs      : confirmed subscribers, each with id, county, town, scope, confirmedMs
//   sent      : a Set-like object { has(k) } of "subId|electionKey|kind"
//   today     : YYYY-MM-DD in Eastern time
//   reminders : whether this run sends reminders (the morning run) or only new-race alerts
//   nowMs     : the current time
function planRun(elections, firstSeen, subs, sent, today, reminders, nowMs) {
  var upcoming = elections.filter(function (e) { return daysUntil(e.date, today) >= 0; });
  var plan = [];
  subs.forEach(function (s) {
    var items = [];
    upcoming.forEach(function (e) {
      if (!matches(s, e)) return;
      var k = electionKey(e);
      var tag = function (kind) { return s.id + '|' + k + '|' + kind; };
      var rem = dueReminder(e, today);
      var fs = firstSeen[k];
      // New to the calendar since this person signed up, and recently enough to be news.
      var isNew = fs != null && fs >= (s.confirmedMs || 0) && nowMs - fs < NEW_WINDOW_MS;
      // A brand-new race that is already inside a reminder window gets one message, not two.
      if (isNew && !sent.has(tag('new'))) { items.push({ e: e, kind: 'new', alsoCovers: rem && !sent.has(tag(rem)) ? rem : null }); return; }
      if (reminders && rem && !sent.has(tag(rem))) items.push({ e: e, kind: rem });
    });
    if (items.length) {
      items.sort(function (a, b) { return a.e.date < b.e.date ? -1 : a.e.date > b.e.date ? 1 : 0; });
      plan.push({ sub: s, items: items });
    }
  });
  return plan;
}

function fmtDate(dateStr) {
  var M = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
  var D = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
  var t = new Date(Date.UTC(+dateStr.slice(0, 4), +dateStr.slice(5, 7) - 1, +dateStr.slice(8, 10)));
  return D[t.getUTCDay()] + ', ' + M[t.getUTCMonth()] + ' ' + t.getUTCDate() + ', ' + t.getUTCFullYear();
}

function escHtml(s) {
  return String(s == null ? '' : s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
}

function itemLine_(it, today) {
  var d = daysUntil(it.e.date, today);
  var when = d === 0 ? 'today' : d === 1 ? 'tomorrow' : 'in ' + d + ' days';
  var head = {
    'new': 'Newly scheduled',
    r35: 'Registration closes soon',
    r7: 'One week out',
    r1: d === 0 ? 'Election day is today' : 'Election day is tomorrow'
  }[it.kind];
  var regBy = fmtDate(addDays_(it.e.date, -REG_CUTOFF_DAYS));
  var note = {
    'new': 'Just added to the state’s calendar.',
    r35: 'To vote in it you must be registered by ' + regBy + '. Check your registration now.',
    r7: 'Election day is a week away. Check your polling place and what’s on your ballot.',
    r1: 'Polls are open 7:00 a.m. to 7:00 p.m. Bring a photo ID.'
  }[it.kind];
  if (it.kind === 'new' && d >= REG_CUTOFF_DAYS) note += ' Registration closes ' + regBy + '.';
  return { head: head, when: when, note: note };
}

// Build the email for one subscriber. cfg: { siteUrl, orgLine, senderName }
function composeEmail(entry, cfg, today) {
  var s = entry.sub, items = entry.items;
  var one = items.length === 1;
  var subject = one
    ? itemLine_(items[0], today).head + ': ' + items[0].e.title + ' — ' + fmtDate(items[0].e.date)
    : items.length + ' South Carolina elections coming up near you';
  var area = s.scope === 'All SC' ? 'all of South Carolina' : s.county + ' County' + (s.town ? ' (' + s.town + ')' : '');
  var stopUrl = cfg.siteUrl + '?stop=' + s.stopToken;
  var regUrl = 'https://vrems.scvotes.sc.gov/Voter/Login';

  var text = [], html = [];
  html.push('<div style="font-family:Arial,Helvetica,sans-serif;font-size:15px;line-height:1.5;color:#1a2437;max-width:560px">');
  items.forEach(function (it) {
    var L = itemLine_(it, today);
    text.push(L.head.toUpperCase() + ' — ' + it.e.title, fmtDate(it.e.date) + ' (' + L.when + ') · ' + (it.e.where || ''), L.note, it.e.url || '', '');
    html.push(
      '<div style="border-left:4px solid #f0c65f;padding:6px 0 6px 12px;margin:0 0 18px">' +
      '<div style="font-size:12px;letter-spacing:.06em;text-transform:uppercase;color:#6b7a90">' + escHtml(L.head) + '</div>' +
      '<div style="font-size:17px;font-weight:bold">' + escHtml(it.e.title) + '</div>' +
      '<div>' + escHtml(fmtDate(it.e.date)) + ' · ' + escHtml(L.when) + ' · ' + escHtml(it.e.where || '') + '</div>' +
      '<div style="color:#3d4a5e">' + escHtml(L.note) + '</div>' +
      (it.e.url ? '<div><a href="' + escHtml(it.e.url) + '">Details at scvotes.gov</a></div>' : '') +
      '</div>');
  });
  text.push('Check your registration: ' + regUrl, 'Every election, counting down: ' + cfg.siteUrl, '',
    'You get these because you signed up for election alerts for ' + area + ' at the SC Election Clock.',
    'Stop these emails: ' + stopUrl, cfg.orgLine);
  html.push(
    '<p><a href="' + regUrl + '">Check your registration</a> · <a href="' + escHtml(cfg.siteUrl) + '">See every election on the SC Election Clock</a></p>' +
    '<hr style="border:0;border-top:1px solid #d5dbe5;margin:22px 0 10px">' +
    '<p style="font-size:12px;color:#6b7a90">You get these because you signed up for election alerts for ' + escHtml(area) +
    ' at the SC Election Clock. <a href="' + escHtml(stopUrl) + '">Stop these emails</a>.<br>' + escHtml(cfg.orgLine) + '</p></div>');
  return { subject: subject, body: text.join('\n'), htmlBody: html.join('') };
}

function composeConfirm(sub, cfg) {
  var url = cfg.siteUrl + '?confirm=' + sub.confirmToken;
  var area = sub.scope === 'All SC' ? 'all of South Carolina' : sub.county + ' County' + (sub.town ? ' (' + sub.town + ')' : '');
  return {
    subject: 'Confirm your South Carolina election alerts',
    body: 'One click turns on election alerts for ' + area + ':\n' + url +
      '\n\nIf you did not sign up, ignore this email and nothing more will be sent.\n\n' + cfg.orgLine,
    htmlBody: '<div style="font-family:Arial,Helvetica,sans-serif;font-size:15px;line-height:1.5;color:#1a2437;max-width:560px">' +
      '<p>One click turns on election alerts for <b>' + escHtml(area) + '</b>.</p>' +
      '<p><a href="' + escHtml(url) + '" style="display:inline-block;background:#f0c65f;color:#1a2437;padding:12px 20px;border-radius:8px;font-weight:bold;text-decoration:none">Turn On My Alerts</a></p>' +
      '<p style="font-size:13px;color:#6b7a90">If you did not sign up, ignore this email and nothing more will be sent.<br>' + escHtml(cfg.orgLine) + '</p></div>'
  };
}

if (typeof module !== 'undefined') {
  module.exports = {
    SC_COUNTIES: SC_COUNTIES, REMINDERS: REMINDERS, validateSignup: validateSignup, canonicalEmail: canonicalEmail,
    electionKey: electionKey, isStatewide: isStatewide, isMunicipal: isMunicipal, placeOf: placeOf, matches: matches,
    daysUntil: daysUntil, dueReminder: dueReminder, planRun: planRun,
    composeEmail: composeEmail, composeConfirm: composeConfirm, fmtDate: fmtDate
  };
}
