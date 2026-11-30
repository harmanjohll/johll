import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { DatabaseSync } from 'node:sqlite';
import { handle } from '../server/src/worker.js';
import { reminderPlan } from '../server/src/notices.js';
import { runDue, message } from '../server/src/reminders.js';
import { Refused } from '../server/src/util.js';
import { STATEMENTS, VERSION, ensureSchema } from '../server/src/schema.js';

// A stand in for the Cloudflare database, with the same small interface, on SQLite.
function fakeD1(empty = false) {
  const sql = new DatabaseSync(':memory:');
  if (!empty) for (const st of STATEMENTS) sql.exec(st);
  const statement = (text, params = []) => ({
    bind: (...p) => statement(text, p),
    first: async () => sql.prepare(text).get(...params) ?? null,
    all: async () => ({ results: sql.prepare(text).all(...params) }),
    run: async () => ({ meta: { changes: Number(sql.prepare(text).run(...params).changes) } }),
    go: () => sql.prepare(text).run(...params),
  });
  return {
    prepare: (text) => statement(text),
    batch: async (list) => { sql.exec('BEGIN'); try { for (const s of list) s.go(); sql.exec('COMMIT'); } catch (e) { sql.exec('ROLLBACK'); throw e; } },
    raw: sql,
  };
}

const ORIGIN = 'https://portal.example.workers.dev';
const PHRASE = 'a long phrase used only in these tests';
const T0 = Date.UTC(2027, 0, 4, 2, 0); // Mon 4 Jan 2027, 10am in Singapore
const HOUR = 3600000;

function portal() {
  const env = { DB: fakeD1(), SETUP_PHRASE: PHRASE };
  const call = async (method, path, { body, cookie, now = T0, origin = ORIGIN } = {}) => {
    const headers = { 'content-type': 'application/json' };
    if (cookie) headers.cookie = `jp=${cookie}`;
    if (origin && method !== 'GET') headers.origin = origin;
    try {
      const res = await handle(new Request(ORIGIN + path, { method, headers, body: body ? JSON.stringify(body) : undefined }), env, now);
      return { status: res.status, data: await res.json(), cookie: (res.headers.get('set-cookie') || '').match(/jp=([0-9a-f]*)/)?.[1] };
    } catch (e) { if (e instanceof Refused) return { status: e.status, data: { error: e.message } }; throw e; }
  };
  const tokenOf = (link) => link.split('t=')[1];
  // Set up the household and sign every person with a device in.
  const everyone = async () => {
    const H = (await call('POST', '/api/claim', { body: { phrase: PHRASE, label: 'First phone' } })).cookie;
    const who = { H };
    for (const id of ['K', 'A1']) {
      const inv = await call('POST', '/api/invites', { cookie: H, body: { member: id } });
      who[id] = (await call('POST', '/api/join', { body: { token: tokenOf(inv.data.invite) } })).cookie;
    }
    return who;
  };
  return { env, call, tokenOf, everyone };
}

const books = (over = {}) => ({ title: 'Collect the books at school', startsAt: '2027-01-06T15:00:00+08:00', place: 'School hall', notes: 'Bring the order slip', bring: ['Tote bags', 'Own bottle'], owner: 'K', ...over });

test('nothing about the family is answered without a signed in device', async () => {
  const p = portal();
  assert.equal((await p.call('GET', '/api/health')).status, 200);
  for (const path of ['/api/me', '/api/notices', '/api/devices']) assert.equal((await p.call('GET', path)).status, 401);
  assert.equal((await p.call('POST', '/api/notices', { body: books() })).status, 401);
  assert.equal((await p.call('GET', '/api/me', { cookie: 'f'.repeat(64) })).status, 401);
});

test('the setup phrase claims the portal once, and never again', async () => {
  const p = portal();
  assert.equal((await p.call('GET', '/api/health')).data.fresh, true);
  assert.equal((await p.call('POST', '/api/claim', { body: { phrase: 'a guess' } })).status, 403);
  assert.equal((await p.call('POST', '/api/claim', { body: {} })).status, 403);
  const claimed = await p.call('POST', '/api/claim', { body: { phrase: PHRASE } });
  assert.equal(claimed.status, 200);
  assert.equal(claimed.data.member, 'H');
  assert.match(claimed.cookie, /^[0-9a-f]{64}$/);
  assert.deepEqual(p.env.DB.raw.prepare('SELECT id, role, has_device FROM members ORDER BY id').all().map((m) => `${m.id}:${m.role}:${m.has_device}`), ['A1:child:1', 'A2:child:0', 'H:adult:1', 'K:adult:1']);
  assert.equal((await p.call('GET', '/api/health')).data.fresh, false);
  assert.equal((await p.call('POST', '/api/claim', { body: { phrase: PHRASE } })).status, 409, 'the right phrase is useless once a phone has joined');
  assert.equal(JSON.stringify(p.env.DB.raw.prepare('SELECT * FROM audit_log').all()).includes(PHRASE), false, 'the phrase is never written down');
});

test('guessing the setup phrase is limited, and a missing phrase claims nothing', async () => {
  const p = portal();
  for (let i = 0; i < 5; i += 1) assert.equal((await p.call('POST', '/api/claim', { body: { phrase: `guess ${i}` } })).status, 403);
  assert.equal((await p.call('POST', '/api/claim', { body: { phrase: PHRASE } })).status, 429, 'even the right phrase waits after five wrong tries');
  assert.equal((await p.call('POST', '/api/claim', { body: { phrase: PHRASE }, now: T0 + 2 * HOUR })).status, 200, 'and works again after an hour');
  const q = portal();
  q.env.SETUP_PHRASE = undefined;
  assert.equal((await q.call('POST', '/api/claim', { body: { phrase: '' } })).status, 503);
  q.env.SETUP_PHRASE = 'short';
  assert.equal((await q.call('POST', '/api/claim', { body: { phrase: 'short' } })).status, 503, 'a short phrase is not accepted as a lock');
});

test('an invite link works once, expires, and is stored only as a hash', async () => {
  const p = portal();
  const H = (await p.call('POST', '/api/claim', { body: { phrase: PHRASE } })).cookie;
  const made = await p.call('POST', '/api/invites', { cookie: H, body: { member: 'K' } });
  assert.match(made.data.invite, /^https:\/\/portal\.example\.workers\.dev\/#\/join\?t=[0-9a-f]{64}$/);
  const token = p.tokenOf(made.data.invite);
  const joined = await p.call('POST', '/api/join', { body: { token } });
  assert.equal(joined.status, 200);
  assert.equal(joined.data.member, 'K');
  assert.equal((await p.call('POST', '/api/join', { body: { token } })).status, 403, 'a second use is refused');
  assert.equal((await p.call('POST', '/api/join', { body: { token: 'nonsense' } })).status, 403);
  const late = await p.call('POST', '/api/invites', { cookie: H, body: { member: 'A1' } });
  assert.equal((await p.call('POST', '/api/join', { body: { token: p.tokenOf(late.data.invite) }, now: T0 + 8 * 24 * HOUR })).status, 403, 'expired after a week');
  const dump = JSON.stringify([p.env.DB.raw.prepare('SELECT * FROM invites').all(), p.env.DB.raw.prepare('SELECT * FROM devices').all()]);
  assert.equal(dump.includes(token), false);
  assert.equal(dump.includes(joined.cookie), false);
});

test('names are typed in by a parent and kept in the database', async () => {
  const p = portal();
  const who = await p.everyone();
  assert.equal((await p.call('POST', '/api/members', { cookie: who.A1, body: { members: [{ id: 'A1', family: 'Boss' }] } })).status, 403);
  assert.equal((await p.call('POST', '/api/members', { cookie: who.K, body: { members: [{ id: 'A2', family: 'Small one', formal: 'Second child' }] } })).status, 200);
  const seen = (await p.call('GET', '/api/me', { cookie: who.A1 })).data.members.find((m) => m.id === 'A2');
  assert.equal(seen.family, 'Small one');
  assert.equal(seen.hasDevice, 0);
});

test('only a parent invites; a removed device is signed out at once', async () => {
  const p = portal();
  const who = await p.everyone();
  assert.equal((await p.call('POST', '/api/invites', { cookie: who.A1, body: { member: 'A1' } })).status, 403);
  const me = await p.call('GET', '/api/me', { cookie: who.A1 });
  assert.equal(me.data.me.id, 'A1');
  assert.equal(me.data.members.length, 4);
  assert.equal((await p.call('GET', '/api/devices', { cookie: who.A1 })).data.devices.length, 1, 'a child sees only their own device');
  const all = (await p.call('GET', '/api/devices', { cookie: who.H })).data.devices;
  assert.equal(all.length, 3);
  const childDevice = all.find((d) => d.member === 'A1').id;
  assert.equal((await p.call('POST', `/api/devices/${all.find((d) => d.member === 'K').id}/revoke`, { cookie: who.A1 })).status, 403);
  assert.equal((await p.call('POST', `/api/devices/${childDevice}/revoke`, { cookie: who.H })).status, 200);
  assert.equal((await p.call('GET', '/api/me', { cookie: who.A1 })).status, 401);
});

test('a request from another site cannot change anything', async () => {
  const p = portal();
  const who = await p.everyone();
  assert.equal((await p.call('POST', '/api/notices', { cookie: who.H, body: books(), origin: 'https://elsewhere.example' })).status, 403);
});

test('a notice reaches everyone it is for, with its details and a reason', async () => {
  const p = portal();
  const who = await p.everyone();
  const made = await p.call('POST', '/api/notices', { cookie: who.H, body: books() });
  assert.equal(made.status, 201);
  const n = made.data.notice;
  assert.equal(n.startsAt, '2027-01-06T07:00:00.000Z');
  assert.deepEqual(n.people, ['H', 'K', 'A1', 'A2'], 'with nobody named, it is for the whole family');
  assert.deepEqual(n.bring.map((b) => b.label), ['Tote bags', 'Own bottle']);
  assert.deepEqual(n.acked, ['H'], 'posting it counts as having seen it');
  assert.deepEqual(n.waiting, ['K', 'A1', 'A2']);
  const forK = (await p.call('GET', '/api/notices', { cookie: who.K })).data.notices[0];
  assert.equal(forK.why, 'You own this');
  assert.equal(forK.mineToAck, true);
  assert.equal(forK.place, 'School hall');
  assert.equal((await p.call('GET', '/api/notices', { cookie: who.A1 })).data.notices[0].why, 'This is for you');
  assert.equal((await p.call('POST', '/api/notices', { cookie: who.H, body: books({ title: ' ' }) })).status, 400);
  assert.equal((await p.call('POST', '/api/notices', { cookie: who.H, body: books({ startsAt: 'soon' }) })).status, 400);
});

test('a notice for two people is invisible to the others', async () => {
  const p = portal();
  const who = await p.everyone();
  const n = (await p.call('POST', '/api/notices', { cookie: who.H, body: books({ people: ['H', 'K'], owner: 'H' }) })).data.notice;
  assert.equal((await p.call('GET', '/api/notices', { cookie: who.A1 })).data.notices.length, 0);
  assert.equal((await p.call('GET', `/api/notices/${n.id}`, { cookie: who.A1 })).status, 404);
  assert.equal((await p.call('POST', `/api/notices/${n.id}/ack`, { cookie: who.A1 })).status, 404);
});

test('acknowledging and ticking are seen by everyone; cancelling is limited', async () => {
  const p = portal();
  const who = await p.everyone();
  const n = (await p.call('POST', '/api/notices', { cookie: who.H, body: books() })).data.notice;
  await p.call('POST', `/api/notices/${n.id}/ack`, { cookie: who.K });
  await p.call('POST', `/api/notices/${n.id}/ack`, { cookie: who.K });
  const ticked = await p.call('POST', `/api/notices/${n.id}/needs/${n.bring[0].id}`, { cookie: who.A1, body: { done: true } });
  assert.equal(ticked.data.notice.bring[0].doneBy, 'A1');
  const seen = (await p.call('GET', `/api/notices/${n.id}`, { cookie: who.H })).data.notice;
  assert.deepEqual(seen.acked, ['H', 'K']);
  assert.deepEqual(seen.waiting, ['A1', 'A2']);
  assert.equal(seen.bring[0].doneBy, 'A1');
  assert.equal((await p.call('POST', `/api/notices/${n.id}/cancel`, { cookie: who.A1 })).status, 403);
  assert.equal((await p.call('POST', `/api/notices/${n.id}/cancel`, { cookie: who.K })).status, 200);
  assert.equal((await p.call('GET', '/api/notices', { cookie: who.H })).data.notices.length, 0);
});

test('the reminder plan: at once, the evening before, an hour before, and a chase for the owner', () => {
  const start = Date.parse('2027-01-06T15:00:00+08:00');
  const plan = reminderPlan({ starts_at: new Date(start).toISOString(), created_by: 'H', owner_id: 'K' }, ['H', 'K'], T0);
  const of = (member, kind) => plan.find((r) => r.member === member && r.kind === kind);
  assert.equal(of('H', 'new'), undefined, 'the person who posted it is not told about it');
  assert.equal(of('K', 'new').due, T0);
  assert.equal(new Date(of('K', 'before').due).toISOString(), '2027-01-05T11:00:00.000Z', '7pm in Singapore the evening before');
  assert.equal(of('H', 'soon').due, start - HOUR);
  assert.equal(of('K', 'chase').due, start - 3 * HOUR);
  const tight = reminderPlan({ starts_at: new Date(T0 + 30 * 60000).toISOString(), created_by: 'H', owner_id: 'K' }, ['H', 'K'], T0);
  assert.deepEqual(tight.map((r) => r.kind), ['new'], 'nothing is planned for a time already past');
});

test('a reminder is sent once, even if the job runs twice or two runs overlap', async () => {
  const p = portal();
  const who = await p.everyone();
  await p.call('POST', '/api/notices', { cookie: who.H, body: books() });
  const sent = [];
  const send = async (r, msg) => { sent.push(`${r.member_id}:${r.kind}:${msg.title}`); };
  const [a, b] = await Promise.all([runDue(p.env.DB, T0 + 1000, send), runDue(p.env.DB, T0 + 1000, send)]);
  assert.equal(a.sent + b.sent, 2);
  assert.deepEqual(sent.sort(), ['A1:new:New: Collect the books at school', 'K:new:New: Collect the books at school']);
  assert.equal((await runDue(p.env.DB, T0 + 60000, send)).sent, 0);
  assert.equal(p.env.DB.raw.prepare("SELECT COUNT(*) AS n FROM reminders WHERE member_id = 'A2'").get().n, 0, 'nothing is pushed to a person with no device');
});

test('the owner is chased only if someone has not answered, and a failed send is retried then given up', async () => {
  const p = portal();
  const who = await p.everyone();
  const n = (await p.call('POST', '/api/notices', { cookie: who.H, body: books({ people: ['H', 'K', 'A1'] }) })).data.notice;
  const start = Date.parse(n.startsAt);
  const sent = [];
  const send = async (r, msg) => { sent.push({ to: r.member_id, kind: r.kind, body: msg.body, why: msg.why }); };
  await runDue(p.env.DB, T0, send);
  await p.call('POST', `/api/notices/${n.id}/ack`, { cookie: who.K });
  sent.length = 0;
  await runDue(p.env.DB, start - 3 * HOUR, send);
  const chase = sent.find((s) => s.kind === 'chase');
  assert.equal(chase.to, 'K');
  assert.match(chase.body, /Still to confirm: A1/);
  assert.match(chase.why, /you own this/);

  const q = portal();
  const w = await q.everyone();
  const m = (await q.call('POST', '/api/notices', { cookie: w.H, body: books({ people: ['H', 'K'] }) })).data.notice;
  await q.call('POST', `/api/notices/${m.id}/ack`, { cookie: w.K });
  const quiet = [];
  await runDue(q.env.DB, Date.parse(m.startsAt) - 3 * HOUR, async (r) => { quiet.push(r.kind); });
  assert.equal(quiet.includes('chase'), false, 'everyone has answered, so nobody is chased');
  assert.equal(quiet.includes('new'), false, 'K already acknowledged, so the first telling is dropped');

  const f = portal();
  const fw = await f.everyone();
  await f.call('POST', '/api/notices', { cookie: fw.H, body: books({ people: ['H', 'K'] }) });
  const broken = async () => { throw new Error('no route'); };
  let now = T0;
  for (let i = 0; i < 6; i += 1) { await runDue(f.env.DB, now, broken); now += 20 * 60000; }
  const row = f.env.DB.raw.prepare("SELECT status, attempts FROM reminders WHERE kind = 'new'").get();
  assert.equal(row.status, 'failed');
  assert.equal(row.attempts, 4);
});

test('a reminder message says what, when in Singapore time, where and why', () => {
  const msg = message('soon', { id: 'x', title: 'Collect the books at school', starts_at: '2027-01-06T07:00:00.000Z', place: 'School hall' });
  assert.equal(msg.title, 'In one hour: Collect the books at school');
  assert.match(msg.body, /Wed, 6 Jan/);
  assert.match(msg.body, /3:00\s?pm/i);
  assert.match(msg.body, /School hall/);
  assert.equal(msg.why, 'Why: this is for you');
});

// Shared documents: trips, quests, places, favourites.
const aTrip = (over = {}) => ({ id: 'trip-test', rev: 1, title: 'A test trip', from: '2027-03-10', to: '2027-03-15', people: ['H', 'K', 'A1', 'A2'], stops: [{ id: 'a', place: 'First town', from: '2027-03-10', to: '2027-03-12', stay: 'An inn', status: 'paid' }], legs: [], open: [], links: [], memories: [], ratings: {}, ...over });

test('a trip saved on one phone is on every other phone, and on no stranger\'s', async () => {
  const p = portal();
  const who = await p.everyone();
  const saved = await p.call('POST', '/api/docs/trip-test', { cookie: who.H, body: { kind: 'trip', body: aTrip(), rev: 0 } });
  assert.equal(saved.status, 200);
  assert.equal(saved.data.doc.rev, 1);
  const seen = await p.call('GET', '/api/docs?kinds=trip', { cookie: who.A1 });
  assert.equal(seen.data.docs.length, 1);
  assert.equal(seen.data.docs[0].body.title, 'A test trip');
  assert.equal(seen.data.docs[0].updatedBy, 'H');
  assert.equal((await p.call('GET', '/api/docs', {})).status, 401);
  assert.equal((await p.call('POST', '/api/docs/trip-test', { body: { kind: 'trip', body: aTrip(), rev: 1 } })).status, 401);
});

test('two phones cannot silently overwrite each other', async () => {
  const p = portal();
  const who = await p.everyone();
  await p.call('POST', '/api/docs/trip-test', { cookie: who.H, body: { kind: 'trip', body: aTrip(), rev: 0 } });
  const k = await p.call('POST', '/api/docs/trip-test', { cookie: who.K, body: { kind: 'trip', body: aTrip({ title: 'Renamed by K' }), rev: 1 } });
  assert.equal(k.data.doc.rev, 2);
  const stale = await p.call('POST', '/api/docs/trip-test', { cookie: who.H, body: { kind: 'trip', body: aTrip({ title: 'Renamed by H' }), rev: 1 } });
  assert.equal(stale.status, 409);
  assert.equal(stale.data.current.body.title, 'Renamed by K', 'the refusal carries the other copy');
  assert.equal(stale.data.current.rev, 2);
  const again = await p.call('POST', '/api/docs/trip-test', { cookie: who.H, body: { kind: 'trip', body: aTrip({ title: 'Merged' }), rev: 2 } });
  assert.equal(again.data.doc.rev, 3);
  assert.equal((await p.call('POST', '/api/docs/trip-test', { cookie: who.A1, body: { kind: 'trip', body: aTrip(), rev: 0 } })).status, 409, 'a "new" save cannot replace a live one');
});

test('what the portal refuses to keep is refused by the server too', async () => {
  const p = portal();
  const who = await p.everyone();
  const save = (id, kind, body) => p.call('POST', `/api/docs/${id}`, { cookie: who.H, body: { kind, body, rev: 0 } });
  const withRef = aTrip(); withRef.stops[0].ref = 'ABC123';
  const refused = await save('trip-test', 'trip', withRef);
  assert.equal(refused.status, 400);
  assert.match(refused.data.error, /booking references/);
  assert.equal((await save('trip-other', 'trip', aTrip())).status, 400, 'the id must match');
  assert.equal((await save('trip-test', 'trip', aTrip({ people: ['H', 'A name'] }))).status, 400);
  assert.equal((await save('q1', 'quest', { title: 'Noodles', stops: [{ id: 's1', place: 'A stall', ratings: { H: 9 } }] })).status, 400);
  assert.equal((await save('q1', 'quest', { title: 'Noodles', stops: [{ id: 's1', place: 'A stall', area: 'East', done: true, ratings: { H: 4 } }] })).status, 200);
  assert.equal((await save('pl1', 'place', { where: 'By the sea', year: 2025, line: '' })).status, 200);
  assert.equal((await save('pl2', 'place', { where: '', year: 2025 })).status, 400);
  assert.equal((await save('x', 'secrets', {})).status, 400);
  assert.equal((await save('big', 'place', { where: 'x', year: 2025, line: 'y'.repeat(70000) })).status, 413);
});

test('a removed trip is gone for everyone, and can be brought back', async () => {
  const p = portal();
  const who = await p.everyone();
  await p.call('POST', '/api/docs/trip-test', { cookie: who.H, body: { kind: 'trip', body: aTrip(), rev: 0 } });
  assert.equal((await p.call('POST', '/api/docs/trip-test/remove', { cookie: who.K, body: { rev: 5 } })).status, 409);
  assert.equal((await p.call('POST', '/api/docs/trip-test/remove', { cookie: who.K, body: { rev: 1 } })).status, 200);
  assert.equal((await p.call('GET', '/api/docs', { cookie: who.A1 })).data.docs.length, 0);
  const back = await p.call('POST', '/api/docs/trip-test', { cookie: who.H, body: { kind: 'trip', body: aTrip(), rev: 0 } });
  assert.equal(back.status, 200);
  assert.equal((await p.call('GET', '/api/docs', { cookie: who.A1 })).data.docs.length, 1);
});

test('favourites: each person keeps their own; a parent keeps them for the child with no phone', async () => {
  const p = portal();
  const who = await p.everyone();
  const fav = (cookie, owner, items, rev = 0) => p.call('POST', `/api/docs/fav-${owner}`, { cookie, body: { kind: 'favourites', body: { items }, rev } });
  const one = [{ id: 'f1', category: 'Food', name: 'Noodles', line: 'With extra vinegar' }];
  assert.equal((await fav(who.A1, 'A1', one)).status, 200);
  assert.equal((await fav(who.H, 'A1', one, 1)).status, 400, 'a parent cannot rewrite a teenager\'s list');
  assert.equal((await fav(who.A1, 'K', one)).status, 400);
  assert.equal((await fav(who.K, 'A2', one)).status, 200, 'a parent keeps the list for the child with no phone');
  assert.equal((await fav(who.A1, 'A2', one, 1)).status, 400);
  assert.equal((await fav(who.A1, 'A1', [{ id: 'f2', name: '  ' }], 1)).status, 400);
  assert.equal((await p.call('GET', '/api/docs?kinds=favourites', { cookie: who.H })).data.docs.length, 2, 'everyone sees everyone\'s');
  assert.equal((await p.call('POST', '/api/docs/fav-A1/remove', { cookie: who.A1, body: { rev: 1 } })).status, 400);
});

// The family calendar.
const entry = (over = {}) => ({ title: 'Piano', startsAt: '2027-01-07T16:00:00+08:00', endsAt: '2027-01-07T17:00:00+08:00', place: 'Music school', people: ['A2', 'K'], owner: 'K', ...over });

test('a calendar entry is seen by the whole family, asks nobody to answer, and reminds those going', async () => {
  const p = portal();
  const who = await p.everyone();
  const made = await p.call('POST', '/api/events', { cookie: who.H, body: entry() });
  assert.equal(made.status, 201);
  assert.equal(made.data.entry.kind, 'event');
  const week = (cookie) => p.call('GET', '/api/week?from=2027-01-04T00:00:00%2B08:00&to=2027-01-11T00:00:00%2B08:00', { cookie });
  assert.equal((await week(who.A1)).data.entries.length, 1, 'even someone not going sees the family calendar');
  assert.equal((await p.call('GET', '/api/notices', { cookie: who.K })).data.notices.length, 0, 'it is not a notice');
  const kinds = p.env.DB.raw.prepare('SELECT member_id, kind FROM reminders ORDER BY kind').all().map((r) => `${r.member_id}:${r.kind}`);
  assert.deepEqual(kinds, ['K:before', 'K:soon'], 'no "new" telling, no chase, and nothing to the child with no phone');
  assert.equal((await p.call('POST', '/api/events', { cookie: who.H, body: entry({ endsAt: '2027-01-07T15:00:00+08:00' }) })).status, 400);
  assert.equal((await p.call('GET', '/api/week?from=x&to=y', { cookie: who.H })).status, 400);
  assert.equal((await p.call('GET', '/api/week?from=2027-01-04&to=2027-01-11', {})).status, 401);
});

test('a notice for two people stays out of the others\' calendar; one for all is in it', async () => {
  const p = portal();
  const who = await p.everyone();
  await p.call('POST', '/api/notices', { cookie: who.H, body: books({ people: ['H', 'K'], owner: 'H' }) });
  await p.call('POST', '/api/notices', { cookie: who.H, body: books({ title: 'For everyone' }) });
  const week = await p.call('GET', '/api/week?from=2027-01-04T00:00:00%2B08:00&to=2027-01-11T00:00:00%2B08:00', { cookie: who.A1 });
  assert.deepEqual(week.data.entries.map((e) => e.title), ['For everyone']);
});

test('moving a calendar entry moves its reminders; cancelling stops them', async () => {
  const p = portal();
  const who = await p.everyone();
  const id = (await p.call('POST', '/api/events', { cookie: who.H, body: entry() })).data.entry.id;
  const moved = await p.call('POST', `/api/events/${id}`, { cookie: who.A1, body: { startsAt: '2027-01-08T10:00:00+08:00', endsAt: '2027-01-08T11:00:00+08:00', people: ['A1'] } });
  assert.equal(moved.status, 200);
  assert.equal(moved.data.entry.startsAt, '2027-01-08T02:00:00.000Z');
  assert.deepEqual(moved.data.entry.people, ['A1']);
  const due = p.env.DB.raw.prepare("SELECT member_id, kind, due_at FROM reminders WHERE status = 'pending' ORDER BY kind").all();
  assert.deepEqual(due.map((r) => `${r.member_id}:${r.kind}`), ['A1:before', 'A1:soon']);
  assert.equal(due[1].due_at, '2027-01-08T01:00:00.000Z');
  assert.equal((await p.call('POST', `/api/events/${id}/cancel`, { cookie: who.K })).status, 200);
  assert.equal(p.env.DB.raw.prepare("SELECT COUNT(*) AS n FROM reminders WHERE status = 'pending'").get().n, 0);
  assert.equal((await p.call('POST', `/api/events/${id}`, { cookie: who.K, body: { title: 'Back' } })).status, 404);
  const n = (await p.call('POST', '/api/notices', { cookie: who.H, body: books() })).data.notice;
  assert.equal((await p.call('POST', `/api/events/${n.id}`, { cookie: who.K, body: { title: 'Hijack' } })).status, 404, 'a notice cannot be edited as a calendar entry');
});

// Alerts to closed phones.
import { encrypt, vapidToken, publicKeyOf, sendTo, sendPush } from '../server/src/push.js';

const u8 = (s) => Uint8Array.from(atob(s.replace(/-/g, '+').replace(/_/g, '/')), (c) => c.charCodeAt(0));
const b64 = (buf) => btoa(String.fromCharCode(...new Uint8Array(buf))).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
const cat = (...p) => { const o = new Uint8Array(p.reduce((n, x) => n + x.length, 0)); let at = 0; for (const x of p) { o.set(x, at); at += x.length; } return o; };
const kdf = async (salt, ikm, info, n) => new Uint8Array(await crypto.subtle.deriveBits({ name: 'HKDF', hash: 'SHA-256', salt, info }, await crypto.subtle.importKey('raw', ikm, 'HKDF', false, ['deriveBits']), n * 8));

// What a phone does: its own key pair and secret, and the decryption the standard sets out.
async function aPhone() {
  const pair = await crypto.subtle.generateKey({ name: 'ECDH', namedCurve: 'P-256' }, true, ['deriveBits']);
  const pub = new Uint8Array(await crypto.subtle.exportKey('raw', pair.publicKey));
  const auth = crypto.getRandomValues(new Uint8Array(16));
  const read = async (body) => {
    const salt = body.slice(0, 16);
    const idlen = body[20];
    const sender = body.slice(21, 21 + idlen);
    const shared = new Uint8Array(await crypto.subtle.deriveBits({ name: 'ECDH', public: await crypto.subtle.importKey('raw', sender, { name: 'ECDH', namedCurve: 'P-256' }, false, []) }, pair.privateKey, 256));
    const te = new TextEncoder();
    const ikm = await kdf(auth, shared, cat(te.encode('WebPush: info\0'), pub, sender), 32);
    const cek = await kdf(salt, ikm, te.encode('Content-Encoding: aes128gcm\0'), 16);
    const nonce = await kdf(salt, ikm, te.encode('Content-Encoding: nonce\0'), 12);
    const plain = new Uint8Array(await crypto.subtle.decrypt({ name: 'AES-GCM', iv: nonce }, await crypto.subtle.importKey('raw', cek, 'AES-GCM', false, ['decrypt']), body.slice(21 + idlen)));
    assert.equal(plain.at(-1), 2, 'the last record is marked');
    return new TextDecoder().decode(plain.slice(0, -1));
  };
  return { keys: { p256dh: b64(pub), auth: b64(auth) }, read };
}
const senderKey = async () => { const k = await crypto.subtle.generateKey({ name: 'ECDSA', namedCurve: 'P-256' }, true, ['sign', 'verify']); return crypto.subtle.exportKey('jwk', k.privateKey); };

test('an alert is encrypted so that only that phone can read it', async () => {
  const phone = await aPhone();
  const other = await aPhone();
  const body = await encrypt(phone.keys, 'Collect the books at 3pm');
  assert.equal(new TextDecoder().decode(body).includes('books'), false);
  assert.deepEqual([...body.slice(16, 20)], [0, 0, 16, 0], 'record size 4096');
  assert.equal(body[20], 65);
  assert.equal(await phone.read(body), 'Collect the books at 3pm');
  await assert.rejects(() => other.read(body), 'another phone cannot read it');
  const again = await encrypt(phone.keys, 'Collect the books at 3pm');
  assert.notDeepEqual([...again.slice(0, 16)], [...body.slice(0, 16)], 'a fresh salt each time');
});

test('the sender proves who it is with a token the push service can check', async () => {
  const jwk = await senderKey();
  const token = await vapidToken(jwk, 'https://push.example.com/send/abc', T0, 'https://portal.example.workers.dev');
  const [h, c, sig] = token.split('.');
  const claims = JSON.parse(new TextDecoder().decode(u8(c)));
  assert.equal(JSON.parse(new TextDecoder().decode(u8(h))).alg, 'ES256');
  assert.equal(claims.aud, 'https://push.example.com');
  assert.equal(claims.exp, Math.floor(T0 / 1000) + 12 * 3600);
  const pub = await crypto.subtle.importKey('raw', u8(publicKeyOf(jwk)), { name: 'ECDSA', namedCurve: 'P-256' }, false, ['verify']);
  assert.equal(await crypto.subtle.verify({ name: 'ECDSA', hash: 'SHA-256' }, pub, u8(sig), new TextEncoder().encode(`${h}.${c}`)), true);
  assert.equal(u8(publicKeyOf(jwk)).length, 65);
});

test('an alert goes to every phone a person turned alerts on for; a phone that has gone is forgotten', async () => {
  const p = portal();
  const who = await p.everyone();
  const jwk = await senderKey();
  p.env.VAPID_PRIVATE = JSON.stringify(jwk);
  assert.equal((await p.call('GET', '/api/push/key', { cookie: who.K })).data.key, publicKeyOf(jwk));
  assert.equal((await p.call('GET', '/api/push/key', {})).status, 401);
  const phone = await aPhone();
  assert.equal((await p.call('POST', '/api/push', { cookie: who.K, body: { subscription: { endpoint: 'http://not-secure.example/x', keys: phone.keys } } })).status, 400);
  assert.equal((await p.call('POST', '/api/push', { cookie: who.K, body: { subscription: { endpoint: 'https://push.example.com/send/k', keys: phone.keys, extra: 'dropped' } } })).status, 200);
  assert.equal(p.env.DB.raw.prepare('SELECT push FROM devices WHERE push IS NOT NULL').get().push.includes('dropped'), false);
  const seen = [];
  const service = async (url, init) => { seen.push({ url, init }); return new Response('', { status: 201 }); };
  assert.equal(await sendPush(p.env, 'K', { title: 'In one hour: Piano', body: 'Music school', why: 'Why: this is for you' }, T0, service), 1);
  assert.equal(seen[0].url, 'https://push.example.com/send/k');
  assert.equal(seen[0].init.headers['content-encoding'], 'aes128gcm');
  assert.match(seen[0].init.headers.authorization, /^vapid t=[\w-]+\.[\w-]+\.[\w-]+, k=[\w-]+$/);
  assert.equal(JSON.parse(await phone.read(seen[0].init.body)).title, 'In one hour: Piano');
  assert.equal(await sendPush(p.env, 'A1', { title: 'x' }, T0, service), 0, 'nobody to tell this way is not an error');
  const gone = async () => new Response('', { status: 410 });
  assert.equal(await sendPush(p.env, 'K', { title: 'x' }, T0, gone), 0);
  assert.equal(p.env.DB.raw.prepare('SELECT COUNT(*) AS n FROM devices WHERE push IS NOT NULL').get().n, 0, 'the gone phone is forgotten');
  await p.call('POST', '/api/push', { cookie: who.K, body: { subscription: { endpoint: 'https://push.example.com/send/k', keys: phone.keys } } });
  await assert.rejects(() => sendPush(p.env, 'K', { title: 'x' }, T0, async () => new Response('', { status: 500 })), /answered 500/);
  p.env.VAPID_PRIVATE = undefined;
  await assert.rejects(() => sendPush(p.env, 'K', { title: 'x' }, T0, service), /not set up/);
});

test('the minute job delivers a due reminder through the push service, once', async () => {
  const p = portal();
  const who = await p.everyone();
  p.env.VAPID_PRIVATE = JSON.stringify(await senderKey());
  const phone = await aPhone();
  await p.call('POST', '/api/push', { cookie: who.K, body: { subscription: { endpoint: 'https://push.example.com/send/k', keys: phone.keys } } });
  await p.call('POST', '/api/notices', { cookie: who.H, body: books({ people: ['H', 'K'] }) });
  const got = [];
  const service = async (url, init) => { got.push(JSON.parse(await phone.read(init.body))); return new Response('', { status: 201 }); };
  const send = (r, msg) => sendPush(p.env, r.member_id, msg, T0, service);
  await runDue(p.env.DB, T0 + 1000, send);
  await runDue(p.env.DB, T0 + 61000, send);
  assert.equal(got.length, 1);
  assert.equal(got[0].title, 'New: Collect the books at school');
  assert.match(got[0].body, /School hall/);
  assert.equal(got[0].why, 'Why: this is for you');
});

// The app's own files, served by the Worker itself.
import { serveFile } from '../server/src/static.js';

test('the Worker serves the app\'s files, with the right type and a check for newer copies', async () => {
  const files = { '/index.html': ['text/html; charset=utf-8', 'abc', btoa('<p>hello</p>')], '/app/fonts/a.woff2': ['font/woff2', 'def', btoa('font')] };
  const get = (path, headers = {}, method = 'GET') => serveFile(new Request(`https://portal.example.workers.dev${path}`, { method, headers }), files);
  const home = get('/');
  assert.equal(home.status, 200);
  assert.equal(await home.text(), '<p>hello</p>');
  assert.equal(home.headers.get('content-type'), 'text/html; charset=utf-8');
  assert.equal(home.headers.get('cache-control'), 'no-cache');
  assert.equal(home.headers.get('x-frame-options'), 'DENY');
  assert.equal(get('/index.html', { 'if-none-match': '"abc"' }).status, 304);
  assert.equal(get('/app/fonts/a.woff2').headers.get('cache-control'), 'public, max-age=86400');
  assert.equal(get('/missing.js').status, 404);
  assert.equal(get('/../server/src/schema.js').status, 404);
  assert.equal(get('/index.html', {}, 'POST').status, 405);
});

// Photos in a trip's scrapbook.
const jpeg = (n) => { const b = new Uint8Array(n); b.set([0xff, 0xd8, 0xff, 0xe0]); return b; };
const packed = (small, large) => { const out = new Uint8Array(4 + small.length + large.length); new DataView(out.buffer).setUint32(0, small.length); out.set(small, 4); out.set(large, 4 + small.length); return out; };

test('photos: only the family adds, sees and removes them, and only pictures are kept', async () => {
  const p = portal();
  const who = await p.everyone();
  await p.call('POST', '/api/docs/trip-test', { cookie: who.H, body: { kind: 'trip', body: aTrip(), rev: 0 } });
  const send = async (cookie, query, bytes) => {
    const headers = { 'content-type': 'application/octet-stream', origin: ORIGIN };
    if (cookie) headers.cookie = `jp=${cookie}`;
    try { const res = await handle(new Request(`${ORIGIN}/api/photos?${query}`, { method: 'POST', headers, body: bytes }), p.env, T0); return { status: res.status, data: await res.json() }; } catch (e) { if (e instanceof Refused) return { status: e.status, data: { error: e.message } }; throw e; }
  };
  const fetchRaw = async (cookie, path) => { try { return await handle(new Request(ORIGIN + path, { headers: cookie ? { cookie: `jp=${cookie}` } : {} }), p.env, T0); } catch (e) { if (e instanceof Refused) return { status: e.status }; throw e; } };
  const good = packed(jpeg(2000), jpeg(50000));
  assert.equal((await send(null, 'trip=trip-test', good)).status, 401);
  assert.equal((await send(who.A1, 'trip=no-such-trip', good)).status, 404);
  assert.equal((await send(who.A1, 'trip=trip-test&date=tomorrow', good)).status, 400);
  assert.equal((await send(who.A1, 'trip=trip-test', packed(new Uint8Array(2000), jpeg(5000)))).status, 400, 'not a picture');
  assert.equal((await send(who.A1, 'trip=trip-test', packed(jpeg(2000), jpeg(900 * 1024)))).status, 413, 'too large');
  const added = await send(who.A1, 'trip=trip-test&date=2027-03-11&caption=By%20the%20lake', good);
  assert.equal(added.status, 201);
  assert.equal(added.data.photo.caption, 'By the lake');
  const id = added.data.photo.id;
  const list = await p.call('GET', '/api/photos?trip=trip-test', { cookie: who.K });
  assert.deepEqual(list.data.photos, [{ id, date: '2027-03-11', caption: 'By the lake', by: 'A1' }]);
  assert.equal((await p.call('GET', '/api/photos?trip=trip-test', {})).status, 401);
  assert.equal((await fetchRaw(null, `/api/photos/${id}`)).status, 401, 'a stranger with the address sees nothing');
  const small = await fetchRaw(who.K, `/api/photos/${id}`);
  assert.equal(small.headers.get('content-type'), 'image/jpeg');
  assert.equal((await small.arrayBuffer()).byteLength, 2000);
  assert.equal((await (await fetchRaw(who.K, `/api/photos/${id}/large`)).arrayBuffer()).byteLength, 50000);
  const second = (await send(who.K, 'trip=trip-test', good)).data.photo.id;
  assert.equal((await p.call('POST', `/api/photos/${second}/remove`, { cookie: who.A1 })).status, 403, 'a child cannot remove a parent\'s picture');
  assert.equal((await p.call('POST', `/api/photos/${id}/remove`, { cookie: who.H })).status, 200, 'a parent can remove any');
  assert.equal((await fetchRaw(who.K, `/api/photos/${id}`)).status, 404);
  assert.equal(p.env.DB.raw.prepare('SELECT length(large) AS n FROM photos WHERE id = ?').get(id).n, 0, 'a removed picture is wiped, not only hidden');
  assert.equal((await p.call('GET', '/api/photos?trip=trip-test', { cookie: who.K })).data.photos.length, 1);
});

// The Worker looks after its own tables.
test('the Worker creates its tables on an empty database, and leaves an up to date one alone', async () => {
  const db = fakeD1(true);
  const tables = () => db.raw.prepare("SELECT name FROM sqlite_master WHERE type = 'table' AND name NOT LIKE 'sqlite_%' ORDER BY name").all().map((r) => r.name);
  assert.deepEqual(tables(), []);
  assert.equal(await ensureSchema(db), true);
  assert.deepEqual(tables(), ['acks', 'audit_log', 'commitment_people', 'commitments', 'devices', 'docs', 'invites', 'members', 'meta', 'needs', 'photos', 'reminders']);
  assert.equal(db.raw.prepare("SELECT value FROM meta WHERE key = 'schema'").get().value, String(VERSION));
  assert.equal(await ensureSchema(db), false, 'the same start does not look again');
  db.raw.prepare("INSERT INTO members (id, role) VALUES ('H', 'adult')").run();
  const again = fakeD1(true);
  again.raw.exec('CREATE TABLE meta (key TEXT PRIMARY KEY, value TEXT NOT NULL)');
  again.raw.prepare("INSERT INTO meta (key, value) VALUES ('schema', ?)").run(String(VERSION));
  assert.equal(await ensureSchema(again), false, 'an up to date database is left alone');
});

test('a database made before the Worker managed its tables keeps its data and gains the marker', async () => {
  const db = fakeD1();
  db.raw.prepare("INSERT INTO members (id, role) VALUES ('H', 'adult')").run();
  db.raw.exec('DROP TABLE photos');
  assert.equal(await ensureSchema(db), true);
  assert.equal(db.raw.prepare('SELECT COUNT(*) AS n FROM members').get().n, 1, 'what was there is untouched');
  assert.equal(db.raw.prepare("SELECT COUNT(*) AS n FROM sqlite_master WHERE name = 'photos'").get().n, 1, 'a missing table is added');
});

test('the checked in copy of the packed files is the empty placeholder', async () => {
  const { FILES, BUILD } = await import('../server/src/static.gen.js');
  assert.deepEqual(Object.keys(FILES), [], 'a packed copy must never be committed; run git checkout on server/src/static.gen.js');
  assert.equal(BUILD, 'not built');
});
