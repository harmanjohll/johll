// Sign in by personal invite link. A link works once and binds one device.
// There are no passwords, and no outside identity service.

import { randomToken, hashToken, iso, CODES, Refused, audit } from './util.js';

const INVITE_DAYS = 7;

// First visit only. The setup phrase is a secret the owner invents; typing it once makes
// that phone the first parent's. It is refused for good once any phone has joined, and
// wrong guesses are limited, so the phrase cannot be worked out by trying.
const CLAIM_TRIES = 5;
function samePhrase(a, b) {
  if (typeof a !== 'string' || typeof b !== 'string' || a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i += 1) diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return diff === 0;
}
export const isFresh = async (db) => (await db.prepare('SELECT COUNT(*) AS n FROM devices').first()).n === 0;

export async function claim(db, now, secret, phrase, label = '') {
  if (!(await isFresh(db))) throw new Refused(409, 'The portal is already set up. Ask a parent for an invite link.');
  if (typeof secret !== 'string' || secret.length < 12) throw new Refused(503, 'The setup phrase has not been set on the server yet.');
  const recent = await db.prepare("SELECT COUNT(*) AS n FROM audit_log WHERE what = 'claim refused' AND at > ?").bind(iso(now - 3600000)).first();
  if (recent.n >= CLAIM_TRIES) throw new Refused(429, 'Too many tries. Wait an hour, then try again.');
  if (!samePhrase(String(phrase || ''), secret)) { await audit(db, now, null, 'claim refused'); throw new Refused(403, 'That is not the setup phrase.'); }
  await db.prepare("INSERT OR IGNORE INTO members (id, role, has_device) VALUES ('H', 'adult', 1), ('K', 'adult', 1), ('A1', 'child', 1), ('A2', 'child', 0)").run();
  const session = randomToken();
  const id = randomToken(8);
  // One statement decides the winner if two phones try at the same moment.
  const made = await db.prepare("INSERT INTO devices (id, member_id, token_hash, label, created_at, last_seen) SELECT ?, 'H', ?, ?, ?, ? WHERE NOT EXISTS (SELECT 1 FROM devices)")
    .bind(id, await hashToken(session), String(label).slice(0, 60), iso(now), iso(now)).run();
  if (made.meta.changes !== 1) throw new Refused(409, 'The portal is already set up. Ask a parent for an invite link.');
  await audit(db, now, 'H', 'portal claimed', id);
  return { session, device: id, member: 'H' };
}

// Names are typed in the app by a parent and live only in the database.
export async function setNames(db, now, me, list) {
  if (me.role !== 'adult') throw new Refused(403, 'Only a parent can change names.');
  for (const m of Array.isArray(list) ? list : []) {
    if (!CODES.includes(m.id)) throw new Refused(400, 'No such person.');
    await db.prepare('UPDATE members SET formal = ?, family = ? WHERE id = ?').bind(String(m.formal || '').trim().slice(0, 40), String(m.family || '').trim().slice(0, 40), m.id).run();
  }
  await audit(db, now, me.id, 'names changed');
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
