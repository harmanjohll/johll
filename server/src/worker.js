// The family portal's server: one Worker. It answers /api, and hands everything else
// to the app's own files. Every answer about family data needs a signed in device.

import { Refused } from './util.js';
import * as auth from './auth.js';
import * as notices from './notices.js';
import { runDue } from './reminders.js';
import * as docs from './docs.js';
import { sendPush, publicKeyOf } from './push.js';
import { serveFile } from './static.js';
import * as photos from './photos.js';
import { ensureSchema } from './schema.js';
import { BUILD } from './static.gen.js';

const COOKIE = 'jp';
const YEAR = 31536000;
const json = (body, status = 200, headers = {}) => new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store', ...headers } });
const cookieOf = (request) => (request.headers.get('cookie') || '').split(/;\s*/).map((p) => p.split('=')).find(([k]) => k === COOKIE)?.[1] || null;
const setCookie = (value, age) => `${COOKIE}=${value}; Path=/; Max-Age=${age}; HttpOnly; Secure; SameSite=Lax`;

export async function handle(request, env, now = Date.now()) {
  const url = new URL(request.url);
  const path = url.pathname.replace(/\/+$/, '');
  const method = request.method;
  const db = env.DB;
  // A request that changes something must come from the portal's own pages.
  if (method !== 'GET' && request.headers.get('origin') && request.headers.get('origin') !== url.origin) throw new Refused(403, 'Not from the portal.');
  // A photo upload carries the picture itself; everything else that is sent is JSON.
  const upload = method === 'POST' && path === '/api/photos';
  const body = method === 'POST' && !upload ? await request.json().catch(() => ({})) : {};

  // fresh: nobody has joined yet, so the app offers the setup phrase instead of "ask a parent".
  // build: which version is running, so a deploy can be confirmed from outside.
  if (path === '/api/health') return json({ ok: true, fresh: await auth.isFresh(db), build: BUILD });
  if (path === '/api/claim' && method === 'POST') {
    const claimed = await auth.claim(db, now, env.SETUP_PHRASE, body.phrase, body.label);
    return json({ member: claimed.member }, 200, { 'set-cookie': setCookie(claimed.session, YEAR) });
  }
  if (path === '/api/join' && method === 'POST') {
    const joined = await auth.join(db, now, body.token, body.label);
    return json({ member: joined.member }, 200, { 'set-cookie': setCookie(joined.session, YEAR) });
  }

  const me = await auth.whoIs(db, now, cookieOf(request));
  if (!me) throw new Refused(401, 'Sign in with your invite link.');

  if (path === '/api/me' && method === 'GET') {
    const members = (await db.prepare('SELECT id, role, formal, family, has_device AS hasDevice FROM members ORDER BY rowid').all()).results;
    return json({ me: { id: me.id, role: me.role, device: me.device }, members });
  }
  if (path === '/api/members' && method === 'POST') { await auth.setNames(db, now, me, body.members); return json({ ok: true }); }
  if (path === '/api/signout' && method === 'POST') { await auth.revoke(db, now, me, me.device); return json({ ok: true }, 200, { 'set-cookie': setCookie('', 0) }); }
  if (path === '/api/devices' && method === 'GET') return json({ devices: await auth.listDevices(db, me) });
  let m = path.match(/^\/api\/devices\/([0-9a-f]+)\/revoke$/);
  if (m && method === 'POST') { await auth.revoke(db, now, me, m[1]); return json({ ok: true }); }
  if (path === '/api/invites' && method === 'POST') {
    if (me.role !== 'adult') throw new Refused(403, 'Only a parent can invite a device.');
    const invite = await auth.createInvite(db, now, me.id, body.member);
    return json({ invite: `${url.origin}/#/join?t=${invite.token}`, member: invite.member, expires: invite.expires });
  }
  // Alerts: the phone asks for the sender's public key, then hands over its subscription.
  if (path === '/api/push/key' && method === 'GET') return json({ key: env.VAPID_PRIVATE ? publicKeyOf(JSON.parse(env.VAPID_PRIVATE)) : null });
  if (path === '/api/push' && method === 'POST') {
    const sub = body.subscription;
    const ok = sub == null || (typeof sub.endpoint === 'string' && /^https:\/\//.test(sub.endpoint) && sub.endpoint.length < 1000 && sub.keys && typeof sub.keys.p256dh === 'string' && typeof sub.keys.auth === 'string');
    if (!ok) throw new Refused(400, 'That is not a valid subscription.');
    await db.prepare('UPDATE devices SET push = ? WHERE id = ?').bind(sub ? JSON.stringify({ endpoint: sub.endpoint, keys: { p256dh: sub.keys.p256dh, auth: sub.keys.auth } }) : null, me.device).run();
    return json({ ok: true });
  }
  // A person can send themselves one alert, to see that it arrives.
  if (path === '/api/push/test' && method === 'POST') {
    const n = await sendPush({ ...env, PORTAL_ORIGIN: url.origin }, me.id, { title: 'Alerts are working', body: 'This phone will be told when the family needs you.', why: 'Why: you asked for a test' }, now);
    return json({ sent: n });
  }

  if (path === '/api/notices' && method === 'GET') return json({ notices: await notices.listNotices(db, now, me) });
  if (path === '/api/notices' && method === 'POST') return json({ notice: await notices.createNotice(db, now, me, body) }, 201);
  m = path.match(/^\/api\/notices\/([0-9a-f]+)(?:\/(ack|cancel|needs)(?:\/([0-9a-f]+))?)?$/);
  if (m) {
    const [, id, verb, needId] = m;
    if (!verb && method === 'GET') return json({ notice: await notices.getNotice(db, me, id) });
    if (verb === 'ack' && method === 'POST') return json({ notice: await notices.ack(db, now, me, id) });
    if (verb === 'cancel' && method === 'POST') { await notices.cancel(db, now, me, id); return json({ ok: true }); }
    if (verb === 'needs' && needId && method === 'POST') return json({ notice: await notices.tick(db, now, me, id, needId, Boolean(body.done)) });
  }
  if (path === '/api/photos' && method === 'GET') return json({ photos: await photos.listPhotos(db, url.searchParams.get('trip')) });
  if (upload) return json({ photo: await photos.addPhoto(db, now, me, url.searchParams.get('trip'), url.searchParams.get('date') || '', url.searchParams.get('caption') || '', await request.arrayBuffer()) }, 201);
  m = path.match(/^\/api\/photos\/([0-9a-f]+)(\/large|\/remove)?$/);
  if (m && method === 'GET' && m[2] !== '/remove') {
    // A picture never changes once kept, so the phone may hold on to its copy.
    return new Response(await photos.getPhoto(db, m[1], m[2] ? 'large' : 'small'), { headers: { 'content-type': 'image/jpeg', 'cache-control': 'private, max-age=31536000, immutable', 'x-content-type-options': 'nosniff' } });
  }
  if (m && method === 'POST' && m[2] === '/remove') { await photos.removePhoto(db, now, me, m[1]); return json({ ok: true }); }

  if (path === '/api/week' && method === 'GET') return json({ entries: await notices.listWeek(db, me, url.searchParams.get('from'), url.searchParams.get('to')) });
  if (path === '/api/events' && method === 'POST') return json({ entry: await notices.createNotice(db, now, me, body, 'event') }, 201);
  m = path.match(/^\/api\/events\/([0-9a-f]+)(\/cancel)?$/);
  if (m && method === 'POST') {
    if (m[2]) { await notices.cancelEvent(db, now, me, m[1]); return json({ ok: true }); }
    return json({ entry: await notices.updateEvent(db, now, me, m[1], body) });
  }

  if (path === '/api/docs' && method === 'GET') return json({ docs: await docs.listDocs(db, (url.searchParams.get('kinds') || '').split(',').filter(Boolean)) });
  m = path.match(/^\/api\/docs\/([A-Za-z0-9-]+)(\/remove)?$/);
  if (m && method === 'POST') {
    try {
      if (m[2]) { await docs.removeDoc(db, now, me, m[1], body.rev); return json({ ok: true }); }
      return json({ doc: await docs.saveDoc(db, now, me, m[1], body.kind, body.body, body.rev) });
    } catch (e) {
      // A refused save comes back with the other person's copy, so the phone can show it.
      if (e instanceof Refused && e.status === 409) return json({ error: e.message, current: e.current }, 409);
      throw e;
    }
  }
  throw new Refused(404, 'Nothing here.');
}

export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    env = { ...env, PORTAL_ORIGIN: env.PORTAL_ORIGIN || url.origin };
    if (!url.pathname.startsWith('/api/')) return serveFile(request);
    try { await ensureSchema(env.DB); return await handle(request, env); } catch (e) {
      if (e instanceof Refused) return json({ error: e.message }, e.status);
      console.error(e);
      return json({ error: 'Something went wrong on the server.' }, 500);
    }
  },
  // Every minute, once notifications are switched on (see wrangler.toml).
  async scheduled(event, env, ctx) {
    ctx.waitUntil(ensureSchema(env.DB).then(() => runDue(env.DB, Date.now(), (r, msg) => sendPush(env, r.member_id, msg))));
  },
};
