// Run from the alerts folder:  node --test test/
const test = require('node:test');
const assert = require('node:assert');
const L = require('../Logic.js');

const gray = { title: 'Town of Gray Court Special Election', date: '2027-01-20', type: 'Special', counties: ['Laurens'], where: 'Laurens County', url: 'https://scvotes.gov/x' };
const clinton = { title: 'City of Clinton Municipal Election', date: '2027-01-20', type: 'General', counties: ['Laurens'], where: 'Laurens County' };
const council = { title: 'Laurens County Council District 3 Special Election', date: '2027-01-20', type: 'Special', counties: ['Laurens'], where: 'Laurens County' };
const nchas = { title: 'City of North Charleston Special Election (CHARLESTON)', date: '2027-01-13', type: 'Special', counties: ['Charleston', 'Dorchester'] };
const statewide = { title: 'Statewide Primary', date: '2028-06-13', type: 'Primary', counties: [], where: 'Statewide' };

const local = { id: 'S1', county: 'Laurens', town: '', scope: 'Local', confirmedMs: 0, stopToken: 'b'.repeat(32) };
const grayTown = Object.assign({}, local, { id: 'S2', town: 'Gray Court' });
const allSC = { id: 'S3', county: 'York', town: '', scope: 'All SC', confirmedMs: 0, stopToken: 'c'.repeat(32) };
const york = { id: 'S4', county: 'York', town: '', scope: 'Local', confirmedMs: 0, stopToken: 'd'.repeat(32) };

test('sign-up: needs a real email and a real county; town and ZIP optional', () => {
  assert.equal(L.validateSignup({ email: 'A@B.org', county: 'laurens' }).answers.county, 'Laurens');
  assert.equal(L.validateSignup({ email: 'A@B.org', county: 'laurens' }).answers.email, 'a@b.org');
  assert.equal(L.validateSignup({ email: 'nope', county: 'Laurens' }).field, 'email');
  assert.equal(L.validateSignup({ email: 'a@b.org', county: 'Narnia' }).field, 'county');
  assert.equal(L.validateSignup({ email: 'a@b.org', county: 'York', zip: '30301' }).field, 'zip');
  assert.equal(L.validateSignup({ email: 'a@b.org', county: 'York', zip: '29730' }).ok, true);
  assert.equal(L.validateSignup({ email: 'a@b.org', county: 'York', website: 'x' }).reason, 'bot');
  assert.equal(L.validateSignup({ email: 'a@b.org', county: 'York', scope: 'state' }).answers.scope, 'All SC');
  assert.equal(L.validateSignup({ email: 'a@b.org', county: 'York' }).answers.liberty, 'No');
  assert.equal(L.validateSignup({ email: 'a@b.org', county: 'York', town: '=HYPERLINK("x")' }).answers.town[0], "'");
});

test('matching: local hears its county; town narrows only city elections; statewide reaches everyone', () => {
  assert.ok(L.matches(local, gray) && L.matches(local, clinton) && L.matches(local, council));
  assert.ok(L.matches(grayTown, gray));
  assert.ok(!L.matches(grayTown, clinton), 'another town\'s city election is left out');
  assert.ok(L.matches(grayTown, council), 'county races still reach a town-level subscriber');
  assert.ok(!L.matches(york, gray));
  assert.ok(L.matches(allSC, gray), 'All SC hears every race');
  assert.ok(L.matches(york, statewide) && L.matches(grayTown, statewide));
});

test('matching on the feed\'s real quirks', () => {
  const mcc = { title: 'Town of McCormick Special Election', date: '2027-01-20', counties: ['Mccormick'] };
  assert.ok(L.matches({ county: 'McCormick', town: '', scope: 'Local' }, mcc), 'county matched regardless of case');
  const bethune = { title: 'Bethune Mayor Special Election', date: '2027-01-20', counties: [], where: 'Statewide' };
  assert.ok(!L.isStatewide(bethune), 'blank counties is not statewide');
  assert.ok(!L.matches({ county: 'York', town: '', scope: 'Local' }, bethune));
  assert.ok(L.matches({ county: 'Kershaw', town: 'Bethune', scope: 'Local' }, bethune), 'placed by town');
  assert.ok(L.matches({ county: 'York', town: '', scope: 'All SC' }, bethune));
  const nc = { title: 'City of North Charleston Special Election', date: '2027-01-20', counties: ['Charleston'] };
  assert.ok(!L.matches({ county: 'Charleston', town: 'Charleston', scope: 'Local' }, nc), 'Charleston is not North Charleston');
  const hh = { title: 'Town of Hilton Head General Election', date: '2027-01-20', counties: ['Beaufort'] };
  assert.ok(L.matches({ county: 'Beaufort', town: 'Hilton Head Island', scope: 'Local' }, hh));
  assert.equal(L.placeOf({ title: 'Town of Ward Special Election' }), 'ward');
  assert.equal(L.placeOf({ title: 'General Election - Peak' }), 'peak');
  assert.equal(L.placeOf({ title: 'City Of Abbeville  Dis 2  Special Election' }), 'abbeville');
  assert.ok(L.isStatewide({ title: 'US Senate Special Republican Primary', counties: [] }));
});

test('election key collapses county-split copies', () => {
  assert.equal(L.electionKey(nchas), L.electionKey(Object.assign({}, nchas, { title: 'City of North Charleston Special Election (DORCHESTER)' })));
});

test('reminder windows: registration reminder never after the 30-day cutoff', () => {
  const e = { date: '2027-03-01' };
  assert.equal(L.dueReminder(e, '2027-01-25'), 'r35'); // 35 days
  assert.equal(L.dueReminder(e, '2027-01-30'), 'r35'); // 30 days: last day to register
  assert.equal(L.dueReminder(e, '2027-01-31'), null);  // 29 days: too late, say nothing
  assert.equal(L.dueReminder(e, '2027-02-22'), 'r7');
  assert.equal(L.dueReminder(e, '2027-02-28'), 'r1');
  assert.equal(L.dueReminder(e, '2027-03-01'), 'r1');
  assert.equal(L.dueReminder(e, '2027-03-02'), null);
});

test('plan: new race alert goes once, only to people signed up before it appeared', () => {
  const now = Date.UTC(2026, 11, 1);
  const fs = { [L.electionKey(gray)]: now - 3600e3 };
  const late = Object.assign({}, local, { id: 'S9', confirmedMs: now });
  const none = { has: () => false };
  let plan = L.planRun([gray], fs, [local, late, york], none, '2026-12-01', false, now);
  assert.deepEqual(plan.map(p => p.sub.id), ['S1']);
  assert.equal(plan[0].items[0].kind, 'new');
  const sent = { has: k => k === 'S1|' + L.electionKey(gray) + '|new' };
  assert.equal(L.planRun([gray], fs, [local], sent, '2026-12-01', false, now).length, 0);
  // four days later it is no longer news
  assert.equal(L.planRun([gray], fs, [local], none, '2026-12-05', false, now + 4 * 86400e3).length, 0);
});

test('plan: a new race inside a reminder window is one message, and covers that reminder', () => {
  const now = Date.UTC(2027, 0, 15);
  const fs = { [L.electionKey(gray)]: now };
  const plan = L.planRun([gray], fs, [local], { has: () => false }, '2027-01-15', true, now);
  assert.equal(plan[0].items.length, 1);
  assert.equal(plan[0].items[0].kind, 'new');
  assert.equal(plan[0].items[0].alsoCovers, 'r7');
});

test('plan: reminders only on the morning run, one email per person, past races ignored', () => {
  const past = Object.assign({}, council, { date: '2026-11-01' });
  const plan = L.planRun([gray, council, past], {}, [local], { has: () => false }, '2027-01-19', true, 0);
  assert.equal(plan.length, 1);
  assert.equal(plan[0].items.length, 2);
  assert.equal(L.planRun([gray], {}, [local], { has: () => false }, '2027-01-19', false, 0).length, 0);
});

test('email: escapes titles, carries a stop link and the sender line', () => {
  const evil = Object.assign({}, gray, { title: 'Town of <b>X</b> Special Election' });
  const m = L.composeEmail({ sub: local, items: [{ e: evil, kind: 'r7' }] }, { siteUrl: 'https://s/', orgLine: 'Paid for by X, PO Box 1' }, '2027-01-13');
  assert.ok(!m.htmlBody.includes('<b>X</b>'));
  assert.ok(m.htmlBody.includes('https://s/?stop=' + local.stopToken));
  assert.ok(m.body.includes('Paid for by X, PO Box 1'));
  assert.match(m.subject, /^One week out: /);
  const r35 = L.composeEmail({ sub: local, items: [{ e: gray, kind: 'r35' }] }, { siteUrl: 'https://s/', orgLine: '' }, '2026-12-18');
  assert.ok(r35.body.includes('registered by Mon, Dec 21, 2026'), r35.body);
});
