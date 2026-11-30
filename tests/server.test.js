import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { DatabaseSync } from 'node:sqlite';
import { handle } from '../server/src/worker.js';
import { reminderPlan } from '../server/src/notices.js';
import { runDue, message } from '../server/src/reminders.js';
import { Refused } from '../server/src/util.js';

// A stand in for the Cloudflare database, with the same small interface, on SQLite.
function fakeD1() {
  const sql = new DatabaseSync(':memory:');
  sql.exec(readFileSync(new URL('../server/schema.sql', import.meta.url), 'utf8'));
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
