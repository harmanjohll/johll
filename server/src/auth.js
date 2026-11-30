// Sign in by personal invite link. A link works once and binds one device.
// There are no passwords, and no outside identity service.

import { randomToken, hashToken, iso, CODES, Refused, audit } from './util.js';

const INVITE_DAYS = 7;

// First run only: name the household and get the first adult's link. Refused once any
// device exists, so the setup key is useless after the first sign in.
export async function setup(db, now, members) {
  const any = await db.prepare('SELECT COUNT(*) AS n FROM devices').first();
  if (any.n > 0) throw new Refused(409, 'The portal is already set up.');
  if (!Array.isArray(members) || !members.length) throw new Refused(400, 'Give the household members.');
  for (const m of members) {
    if (!CODES.includes(m.id) || !['adult', 'child'].includes(m.role)) throw new Refused(400, 'A member is not valid.');
    await db.prepare('INSERT INTO members (id, role, formal, family, has_device) VALUES (?, ?, ?, ?, ?) ON CONFLICT(id) DO UPDATE SET role = excluded.role, formal = excluded.formal, family = excluded.family, has_device = excluded.has_device')
      .bind(m.id, m.role, String(m.formal || ''), String(m.family || ''), m.hasDevice === false ? 0 : 1).run();
  }
  const first = members.find((m) => m.role === 'adult');
  if (!first) throw new Refused(400, 'There must be at least one adult.');
  await audit(db, now, null, 'setup', `${members.length} members`);
  return createInvite(db, now, null, first.id);
}

export async function createInvite(db, now, by, memberId) {
  const member = await db.prepare('SELECT id FROM members WHERE id = ?').bind(memberId).first();
  if (!member) throw new Refused(404, 'No such person.');
  const token = randomToken();
  await db.prepare('INSERT INTO invites (token_hash, member_id, created_by, created_at, expires_at) VALUES (?, ?, ?, ?, ?)')
    .bind(await hashToken(token), memberId, by, iso(now), iso(now + INVITE_DAYS * 86400000)).run();
  await audit(db, now, by, 'invite', memberId);
  return { token, member: memberId, expires: iso(now + INVITE_DAYS * 86400000) };
}

// Use an invite. The claim is one statement, so two phones cannot both win the same link.
export async function join(db, now, token, label = '') {
  const hash = await hashToken(String(token || ''));
  const claimed = await db.prepare('UPDATE invites SET used_at = ? WHERE token_hash = ? AND used_at IS NULL AND expires_at > ?').bind(iso(now), hash, iso(now)).run();
  if (claimed.meta.changes !== 1) throw new Refused(403, 'This link has been used or has expired. Ask a parent for a new one.');
  const invite = await db.prepare('SELECT member_id FROM invites WHERE token_hash = ?').bind(hash).first();
  const session = randomToken();
  const id = randomToken(8);
  await db.prepare('INSERT INTO devices (id, member_id, token_hash, label, created_at, last_seen) VALUES (?, ?, ?, ?, ?, ?)')
    .bind(id, invite.member_id, await hashToken(session), String(label).slice(0, 60), iso(now), iso(now)).run();
  await audit(db, now, invite.member_id, 'device joined', id);
  return { session, device: id, member: invite.member_id };
}

// Who is asking. Returns null for no session, a revoked device, or an unknown token.
export async function whoIs(db, now, session) {
  if (!session) return null;
  const row = await db.prepare('SELECT d.id AS device, d.member_id AS id, m.role AS role FROM devices d JOIN members m ON m.id = d.member_id WHERE d.token_hash = ? AND d.revoked_at IS NULL')
    .bind(await hashToken(session)).first();
  if (!row) return null;
  await db.prepare('UPDATE devices SET last_seen = ? WHERE id = ?').bind(iso(now), row.device).run();
  return row;
}

export async function revoke(db, now, me, deviceId) {
  const target = await db.prepare('SELECT member_id FROM devices WHERE id = ?').bind(deviceId).first();
  if (!target) throw new Refused(404, 'No such device.');
  if (me.role !== 'adult' && target.member_id !== me.id) throw new Refused(403, 'Only a parent can remove someone else\'s device.');
  await db.prepare('UPDATE devices SET revoked_at = ? WHERE id = ? AND revoked_at IS NULL').bind(iso(now), deviceId).run();
  await audit(db, now, me.id, 'device revoked', deviceId);
}

export async function listDevices(db, me) {
  const sql = 'SELECT id, member_id AS member, label, created_at AS created, last_seen AS seen FROM devices WHERE revoked_at IS NULL';
  const rows = me.role === 'adult' ? await db.prepare(`${sql} ORDER BY created_at`).all() : await db.prepare(`${sql} AND member_id = ? ORDER BY created_at`).bind(me.id).all();
  return rows.results;
}
