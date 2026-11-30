// Election Alerts — the Google side. A Google Apps Script bound to a Google Sheet:
//   * doPost       takes sign-ups, confirmations and unsubscribes from the Election Clock page
//   * checkNew     every 6 hours: reads the clock's election list, alerts on newly scheduled races
//   * morningRun   every morning: the same, plus 35/7/1-day reminders and any held confirm emails
// The rules (who hears about what, what the email says) are in Logic.js.
//
// Nothing is created by a deploy. The Sheet's owner runs setup() once from the editor;
// that click creates the tabs, the settings and the two timers, and that account sends the mail.
// The system starts in test mode: mail goes only to the addresses in TEST_RECIPIENTS.

var TAB = { CONFIG: 'Settings', SUBS: 'Subscribers', SEEN: 'Elections Seen', SENT: 'Sent', LOG: 'Log' };

var SUB_COLS = ['Signed Up', 'ID', 'Email', 'County', 'Town', 'ZIP', 'Alerts For', 'Liberty News',
  'Status', 'Confirmed At', 'Stopped At', 'Confirm Sent', 'Confirm Token', 'Stop Token', 'Source'];
var SEEN_COLS = ['Key', 'First Seen', 'Date', 'Type', 'Title', 'Counties', 'Baseline'];
var SENT_COLS = ['Sent At', 'Subscriber ID', 'Election Key', 'Kind', 'Test'];
var LOG_COLS = ['Time', 'Event', 'Detail'];

var DEFAULTS = [
  ['TEST_MODE', 'TRUE', 'While TRUE, mail goes only to TEST_RECIPIENTS. Set to exactly FALSE to go live.'],
  ['TEST_RECIPIENTS', '', 'Comma-separated emails that receive mail in test mode.'],
  ['SITE_URL', 'https://sc-liberty-net.github.io/sc-election-clock/', 'The Election Clock page. Confirm and stop links point here.'],
  ['DATA_URL', 'https://sc-liberty-net.github.io/sc-election-clock/data/elections.json', 'The election list Cronvass keeps current.'],
  ['SENDER_NAME', 'SC Election Clock', 'The "from" name on every email.'],
  ['ORG_LINE', '', 'Footer on every email: who sends it, and a mailing address.'],
  ['DAILY_RESERVE', '5', 'Emails per day held back for manual sends.']
];

var MAX_PER_MINUTE = 30;
var MAX_PER_EMAIL_HOUR = 3;
var RESEND_AFTER_MS = 10 * 60000;

// ---------------------------------------------------------------- setup and menu

function setup() {
  var ss = SpreadsheetApp.getActiveSpreadsheet();
  ensureTab_(ss, TAB.CONFIG, ['Setting', 'Value', 'What It Does']);
  var cfg = ss.getSheetByName(TAB.CONFIG);
  var have = cfg.getRange(1, 1, Math.max(cfg.getLastRow(), 1), 1).getValues().map(function (r) { return r[0]; });
  DEFAULTS.forEach(function (row) {
    if (have.indexOf(row[0]) === -1) cfg.appendRow(row);
  });
  ensureTab_(ss, TAB.SUBS, SUB_COLS);
  ensureTab_(ss, TAB.SEEN, SEEN_COLS);
  ensureTab_(ss, TAB.SENT, SENT_COLS);
  ensureTab_(ss, TAB.LOG, LOG_COLS);

  ScriptApp.getProjectTriggers().forEach(function (t) {
    if (['checkNew', 'morningRun'].indexOf(t.getHandlerFunction()) !== -1) ScriptApp.deleteTrigger(t);
  });
  ScriptApp.newTrigger('checkNew').timeBased().everyHours(6).create();
  ScriptApp.newTrigger('morningRun').timeBased().atHour(8).everyDays(1).inTimezone('America/New_York').create();
  log_('SETUP', 'Tabs, settings and timers in place. Test mode is ' + (isTest_(getConfig_()) ? 'ON' : 'OFF') + '.');
}

function ensureTab_(ss, name, cols) {
  var sh = ss.getSheetByName(name) || ss.insertSheet(name);
  if (sh.getLastRow() === 0) {
    sh.appendRow(cols);
    sh.setFrozenRows(1);
    sh.getRange(1, 1, 1, cols.length).setFontWeight('bold');
    return sh;
  }
  // A column that is missing stops the system rather than being skipped silently.
  var head = sh.getRange(1, 1, 1, sh.getLastColumn()).getValues()[0];
  cols.forEach(function (c) {
    if (head.indexOf(c) === -1) throw new Error('Tab "' + name + '" is missing the column "' + c + '". Add it back to row 1.');
  });
  return sh;
}

function onOpen() {
  SpreadsheetApp.getUi().createMenu('Election Alerts')
    .addItem('Preview the next morning run (sends nothing)', 'menuPreview')
    .addItem('Run the morning run now', 'morningRun')
    .addItem('Check for new races now', 'checkNew')
    .addSeparator()
    .addItem('Emails left today', 'menuQuota')
    .addToUi();
}

function menuQuota() {
  SpreadsheetApp.getUi().alert('This account can send ' + MailApp.getRemainingDailyQuota() + ' more emails today.');
}

function menuPreview() {
  var r = runAlerts_(true, true);
  SpreadsheetApp.getUi().alert(r.summary);
}

// ---------------------------------------------------------------- settings, tabs, log

function getConfig_() {
  var sh = SpreadsheetApp.getActiveSpreadsheet().getSheetByName(TAB.CONFIG);
  var out = {};
  if (!sh) return out;
  sh.getDataRange().getValues().slice(1).forEach(function (r) { out[String(r[0]).trim()] = String(r[1]).trim(); });
  return out;
}

// Anything but exactly FALSE is test mode, so a typo or a blank cell can never go live.
function isTest_(cfg) { return cfg.TEST_MODE !== 'FALSE'; }

function testList_(cfg) {
  return String(cfg.TEST_RECIPIENTS || '').split(',').map(function (s) { return canonicalEmail(s); }).filter(String);
}

function mailCfg_(cfg) {
  return {
    siteUrl: cfg.SITE_URL || DEFAULTS[2][1],
    orgLine: cfg.ORG_LINE || 'SC Election Clock',
    senderName: cfg.SENDER_NAME || 'SC Election Clock'
  };
}

function tab_(name) { return SpreadsheetApp.getActiveSpreadsheet().getSheetByName(name); }

function readRows_(name) {
  var sh = tab_(name);
  var v = sh.getDataRange().getValues();
  var head = v[0];
  return v.slice(1).map(function (r, i) {
    var o = { _row: i + 2 };
    head.forEach(function (h, j) { o[h] = r[j]; });
    return o;
  });
}

function colIndex_(name, col) {
  var head = tab_(name).getRange(1, 1, 1, tab_(name).getLastColumn()).getValues()[0];
  var i = head.indexOf(col);
  if (i === -1) throw new Error('Tab "' + name + '" is missing the column "' + col + '".');
  return i + 1;
}

function setCell_(name, row, col, value) { tab_(name).getRange(row, colIndex_(name, col)).setValue(value); }

function appendObj_(name, cols, obj) {
  var head = tab_(name).getRange(1, 1, 1, tab_(name).getLastColumn()).getValues()[0];
  tab_(name).appendRow(head.map(function (h) { return obj[h] == null ? '' : obj[h]; }));
}

function log_(event, detail) {
  try { tab_(TAB.LOG).appendRow([new Date(), event, String(detail || '').slice(0, 5000)]); } catch (e) { /* no log tab yet */ }
}

function token_() { return Utilities.getUuid().replace(/-/g, ''); }

function todayET_() { return Utilities.formatDate(new Date(), 'America/New_York', 'yyyy-MM-dd'); }

// ---------------------------------------------------------------- the web endpoint

function doGet() {
  return ContentService.createTextOutput('SC Election Clock alerts. Nothing to see here.');
}

function doPost(e) {
  var out;
  try { out = handlePost_(e); } catch (err) {
    log_('WEB_ERROR', err && err.stack ? err.stack : String(err));
    out = { ok: false, state: 'error' };
  }
  return ContentService.createTextOutput(JSON.stringify(out)).setMimeType(ContentService.MimeType.JSON);
}

function handlePost_(e) {
  var body = e && e.postData && e.postData.contents;
  if (!body || body.length > 5000) return { ok: false, state: 'bad_request' };
  var d;
  try { d = JSON.parse(body); } catch (err) { return { ok: false, state: 'bad_request' }; }

  if (d.action === 'confirm' || d.action === 'stop') return tokenAction_(d.action, String(d.token || ''));

  var check = validateSignup(d);
  if (!check.ok) {
    if (check.reason === 'bot') return { ok: true, state: 'check_email' }; // tell a bot nothing
    if (check.reason === 'invalid') return { ok: false, state: 'invalid', field: check.field };
    return { ok: false, state: 'bad_request' };
  }

  var cache = CacheService.getScriptCache();
  var mKey = 'rl:m:' + Math.floor(Date.now() / 60000);
  var perMin = Number(cache.get(mKey) || 0) + 1;
  cache.put(mKey, String(perMin), 120);
  if (perMin > MAX_PER_MINUTE) return { ok: false, state: 'busy' };
  var eKey = 'rl:e:' + check.answers.email;
  var perEmail = Number(cache.get(eKey) || 0) + 1;
  cache.put(eKey, String(perEmail), 3600);
  if (perEmail > MAX_PER_EMAIL_HOUR) return { ok: true, state: 'check_email' };

  var lock = LockService.getScriptLock();
  if (!lock.tryLock(10000)) return { ok: false, state: 'busy' };
  try {
    subscribe_(check.answers);
  } finally { lock.releaseLock(); }
  // The same answer whether the address is new, pending or already confirmed,
  // so nobody can use the form to learn who is on the list.
  return { ok: true, state: 'check_email' };
}

function subscribe_(a) {
  var cfg = getConfig_();
  var existing = readRows_(TAB.SUBS).filter(function (r) { return canonicalEmail(r['Email']) === a.email; })[0];
  if (existing && existing['Status'] === 'Confirmed') return; // already on; preferences change only through them
  if (existing && existing['Status'] === 'Pending') {
    var last = existing['Confirm Sent'] ? new Date(existing['Confirm Sent']).getTime() : 0;
    if (Date.now() - last > RESEND_AFTER_MS) sendConfirm_(rowToSub_(existing), existing._row, cfg);
    return;
  }
  var row = {
    'Signed Up': new Date(), 'ID': 'S' + token_().slice(0, 10).toUpperCase(), 'Email': a.email,
    'County': a.county, 'Town': a.town, 'ZIP': a.zip ? "'" + a.zip : '', 'Alerts For': a.scope,
    'Liberty News': a.liberty, 'Status': 'Pending', 'Confirm Token': token_(), 'Stop Token': token_(), 'Source': 'web'
  };
  if (existing) {
    // A person who stopped and signs up again starts over with fresh links and their new answers.
    ['County', 'Town', 'ZIP', 'Alerts For', 'Liberty News', 'Status', 'Confirm Token', 'Stop Token'].forEach(function (c) {
      setCell_(TAB.SUBS, existing._row, c, row[c]);
    });
    setCell_(TAB.SUBS, existing._row, 'Stopped At', '');
    setCell_(TAB.SUBS, existing._row, 'Confirm Sent', '');
    sendConfirm_(rowToSub_(Object.assign({}, existing, row)), existing._row, cfg);
    return;
  }
  appendObj_(TAB.SUBS, SUB_COLS, row);
  sendConfirm_(rowToSub_(row), tab_(TAB.SUBS).getLastRow(), cfg);
}

function rowToSub_(r) {
  return {
    id: String(r['ID']), email: canonicalEmail(r['Email']), county: String(r['County']), town: String(r['Town'] || ''),
    zip: String(r['ZIP'] || ''), scope: String(r['Alerts For']), status: String(r['Status']),
    confirmedMs: r['Confirmed At'] ? new Date(r['Confirmed At']).getTime() : 0,
    confirmToken: String(r['Confirm Token']), stopToken: String(r['Stop Token'])
  };
}

// Returns true if sent. A held or failed send leaves Confirm Sent blank for the morning run.
function sendConfirm_(sub, row, cfg) {
  if (!mayMail_(sub.email, cfg)) return false;
  if (MailApp.getRemainingDailyQuota() <= Number(cfg.DAILY_RESERVE || 5)) { log_('CONFIRM_HELD_QUOTA', sub.id); return false; }
  var m = composeConfirm(sub, mailCfg_(cfg));
  try {
    MailApp.sendEmail({ to: sub.email, subject: m.subject, body: m.body, htmlBody: m.htmlBody, name: mailCfg_(cfg).senderName });
  } catch (err) { log_('CONFIRM_FAILED', sub.id + ' ' + err); return false; }
  setCell_(TAB.SUBS, row, 'Confirm Sent', new Date());
  return true;
}

function mayMail_(email, cfg) {
  return !isTest_(cfg) || testList_(cfg).indexOf(canonicalEmail(email)) !== -1;
}

function tokenAction_(action, token) {
  if (!/^[a-f0-9]{32}$/.test(token)) return { ok: false, state: 'not_found' };
  var col = action === 'confirm' ? 'Confirm Token' : 'Stop Token';
  var lock = LockService.getScriptLock();
  if (!lock.tryLock(10000)) return { ok: false, state: 'busy' };
  try {
    var r = readRows_(TAB.SUBS).filter(function (x) { return String(x[col]) === token; })[0];
    if (!r) return { ok: false, state: 'not_found' };
    var s = rowToSub_(r);
    var area = s.scope === 'All SC' ? 'all of South Carolina' : s.county + ' County' + (s.town ? ' (' + s.town + ')' : '');
    if (action === 'stop') {
      if (r['Status'] !== 'Stopped') {
        setCell_(TAB.SUBS, r._row, 'Status', 'Stopped');
        setCell_(TAB.SUBS, r._row, 'Stopped At', new Date());
      }
      return { ok: true, state: 'stopped' };
    }
    if (r['Status'] === 'Stopped') return { ok: false, state: 'stopped' };
    if (r['Status'] !== 'Confirmed') {
      setCell_(TAB.SUBS, r._row, 'Status', 'Confirmed');
      setCell_(TAB.SUBS, r._row, 'Confirmed At', new Date());
    }
    return { ok: true, state: 'confirmed', area: area };
  } finally { lock.releaseLock(); }
}

// ---------------------------------------------------------------- the alert runs

function checkNew() { runAlerts_(false, false); }

function morningRun() {
  sendHeldConfirms_();
  runAlerts_(true, false);
}

function sendHeldConfirms_() {
  var cfg = getConfig_();
  readRows_(TAB.SUBS).forEach(function (r) {
    if (r['Status'] === 'Pending' && !r['Confirm Sent']) sendConfirm_(rowToSub_(r), r._row, cfg);
  });
}

function fetchElections_(cfg) {
  var url = (cfg.DATA_URL || DEFAULTS[3][1]) + '?t=' + Date.now(); // past the Pages cache
  var res = UrlFetchApp.fetch(url, { muteHttpExceptions: true });
  if (res.getResponseCode() !== 200) throw new Error('Election list returned HTTP ' + res.getResponseCode());
  var data = JSON.parse(res.getContentText());
  if (!data || !Array.isArray(data.elections)) throw new Error('Election list has no "elections" array');
  return data.elections;
}

// reminders: the morning run. dryRun: plan and report, change nothing, send nothing.
function runAlerts_(reminders, dryRun) {
  var cfg = getConfig_();
  var lock = LockService.getScriptLock();
  if (!lock.tryLock(30000)) { log_('RUN_SKIPPED', 'another run holds the lock'); return { summary: 'Another run is in progress. Try again in a minute.' }; }
  try {
    var elections;
    try { elections = fetchElections_(cfg); } catch (err) {
      log_('FETCH_FAILED', String(err));
      return { summary: 'Could not read the election list: ' + err };
    }

    // Record races not seen before. The first run ever is the baseline: everything on the
    // calendar that day is marked as already known, so nobody gets 160 "new election" alerts.
    var seenRows = readRows_(TAB.SEEN);
    var firstSeen = {}, known = {};
    seenRows.forEach(function (r) {
      known[r['Key']] = true;
      if (r['Baseline'] !== 'Yes') firstSeen[r['Key']] = new Date(r['First Seen']).getTime();
    });
    var baseline = seenRows.length === 0;
    var now = new Date();
    var added = 0;
    elections.forEach(function (e) {
      var k = electionKey(e);
      if (known[k]) return;
      known[k] = true;
      added++;
      if (!baseline) firstSeen[k] = now.getTime();
      if (!dryRun) appendObj_(TAB.SEEN, SEEN_COLS, {
        'Key': k, 'First Seen': now, 'Date': e.date, 'Type': e.type, 'Title': e.title,
        'Counties': (e.counties || []).join(', '), 'Baseline': baseline ? 'Yes' : ''
      });
    });
    if (baseline && !dryRun) log_('BASELINE', added + ' races already on the calendar marked as known.');

    var test = isTest_(cfg);
    var subs = readRows_(TAB.SUBS)
      .filter(function (r) { return r['Status'] === 'Confirmed'; })
      .map(rowToSub_)
      .filter(function (s) { return mayMail_(s.email, cfg); });
    var sentSet = {};
    readRows_(TAB.SENT).forEach(function (r) { sentSet[r['Subscriber ID'] + '|' + r['Election Key'] + '|' + r['Kind']] = true; });
    var sent = { has: function (k) { return !!sentSet[k]; } };

    var plan = planRun(elections, firstSeen, subs, sent, todayET_(), reminders, now.getTime());
    var summary = (dryRun ? 'Preview — nothing sent. ' : '') + (test ? 'TEST MODE (test recipients only). ' : '') +
      added + ' new race(s) found. ' + subs.length + ' subscriber(s) eligible. ' + plan.length + ' email(s) ' +
      (dryRun ? 'would go out' : 'planned') + '.';
    if (dryRun) {
      var lines = plan.slice(0, 15).map(function (p) {
        return p.sub.email + ': ' + p.items.map(function (it) { return it.kind + ' ' + it.e.title + ' ' + it.e.date; }).join('; ');
      });
      return { summary: summary + (lines.length ? '\n\n' + lines.join('\n') : '') };
    }

    var reserve = Number(cfg.DAILY_RESERVE || 5), mc = mailCfg_(cfg), today = todayET_();
    var sentCount = 0, held = 0, failed = 0;
    for (var i = 0; i < plan.length; i++) {
      if (MailApp.getRemainingDailyQuota() <= reserve) { held = plan.length - i; break; }
      var p = plan[i], m = composeEmail(p, mc, today);
      try {
        MailApp.sendEmail({ to: p.sub.email, subject: m.subject, body: m.body, htmlBody: m.htmlBody, name: mc.senderName });
      } catch (err) { failed++; log_('SEND_FAILED', p.sub.id + ' ' + err); continue; }
      sentCount++;
      p.items.forEach(function (it) {
        [it.kind, it.alsoCovers].filter(Boolean).forEach(function (kind) {
          tab_(TAB.SENT).appendRow([new Date(), p.sub.id, electionKey(it.e), kind, test ? 'Yes' : '']);
        });
      });
    }
    summary += ' Sent ' + sentCount + '.' + (held ? ' Held ' + held + ' for tomorrow (daily email limit).' : '') + (failed ? ' Failed ' + failed + '.' : '');
    log_(reminders ? 'MORNING_RUN' : 'CHECK_NEW', summary);
    return { summary: summary };
  } finally { lock.releaseLock(); }
}
