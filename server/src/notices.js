// Notices: something the family needs to know about, with a time, a place, one named
// owner, what to bring and things to note. Each person it is for acknowledges it.

import { randomToken, iso, Refused, audit } from './util.js';

const HOUR = 3600000;
const clean = (x, max) => String(x ?? '').trim().slice(0, max);

// When each person is reminded. Code decides this, never a model.
//   new:    at once, to everyone but the person who posted it
//   before: 7pm Singapore time the evening before, if that is still ahead
//   soon:   one hour before
//   chase:  to the owner, three hours before, only if someone has still not acknowledged
export function reminderPlan(notice, people, now) {
  const start = Date.parse(notice.starts_at);
  const plan = [];
  for (const p of people) {
    if (p !== notice.created_by) plan.push({ member: p, kind: 'new', due: now });
    const sg = new Date(start + 8 * HOUR);
    const eve = Date.UTC(sg.getUTCFullYear(), sg.getUTCMonth(), sg.getUTCDate() - 1, 19) - 8 * HOUR;
    if (eve > now) plan.push({ member: p, kind: 'before', due: eve });
    if (start - HOUR > now) plan.push({ member: p, kind: 'soon', due: start - HOUR });
  }
  if (start - 3 * HOUR > now) plan.push({ member: notice.owner_id, kind: 'chase', due: start - 3 * HOUR });
  return plan;
}

export async function createNotice(db, now, me, input) {
  const title = clean(input.title, 120);
  const start = Date.parse(input.startsAt);
  if (!title) throw new Refused(400, 'Say what it is.');
  if (Number.isNaN(start)) throw new Refused(400, 'Give the date and time.');
  const members = (await db.prepare('SELECT id, has_device FROM members').all()).results;
  const ids = members.map((m) => m.id);
  const people = [...new Set((input.people?.length ? input.people : ids).filter((p) => ids.includes(p)))];
  if (!people.length) throw new Refused(400, 'Say who it is for.');
  const owner = ids.includes(input.owner) ? input.owner : me.id;
  const end = Date.parse(input.endsAt);
  const notice = { id: randomToken(8), title, starts_at: iso(start), ends_at: Number.isNaN(end) ? null : iso(end), place: clean(input.place, 120), notes: clean(input.notes, 600), owner_id: owner, created_by: me.id, created_at: iso(now) };
  const statements = [
    db.prepare('INSERT INTO commitments (id, title, starts_at, ends_at, place, notes, owner_id, created_by, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)')
      .bind(notice.id, notice.title, notice.starts_at, notice.ends_at, notice.place, notice.notes, notice.owner_id, notice.created_by, notice.created_at),
    ...people.map((p) => db.prepare('INSERT INTO commitment_people (commitment_id, member_id) VALUES (?, ?)').bind(notice.id, p)),
    // The person who posts it has, by posting, seen it.
    db.prepare('INSERT INTO acks (commitment_id, member_id, at) VALUES (?, ?, ?)').bind(notice.id, me.id, iso(now)),
    ...(input.bring || []).map((b) => clean(b, 80)).filter(Boolean).slice(0, 20).map((label) => db.prepare('INSERT INTO needs (id, commitment_id, label) VALUES (?, ?, ?)').bind(randomToken(6), notice.id, label)),
    // Nothing is pushed to a person with no device of their own; their items show on the board.
    ...reminderPlan(notice, people.filter((p) => members.find((m) => m.id === p).has_device), now)
      .map((r) => db.prepare('INSERT INTO reminders (id, commitment_id, member_id, kind, due_at) VALUES (?, ?, ?, ?, ?)').bind(randomToken(8), notice.id, r.member, r.kind, iso(r.due))),
  ];
  await db.batch(statements);
  await audit(db, now, me.id, 'notice posted', notice.id);
  return getNotice(db, me, notice.id);
}

async function mine(db, me, id) {
  const row = await db.prepare("SELECT c.* FROM commitments c WHERE c.id = ? AND c.status = 'active' AND (c.created_by = ? OR c.owner_id = ? OR EXISTS (SELECT 1 FROM commitment_people p WHERE p.commitment_id = c.id AND p.member_id = ?))").bind(id, me.id, me.id, me.id).first();
  if (!row) throw new Refused(404, 'No such notice.');
  return row;
}

async function shape(db, me, c) {
  const people = (await db.prepare('SELECT p.member_id FROM commitment_people p JOIN members m ON m.id = p.member_id WHERE p.commitment_id = ? ORDER BY m.rowid').bind(c.id).all()).results.map((r) => r.member_id);
  const acked = (await db.prepare('SELECT member_id FROM acks WHERE commitment_id = ?').bind(c.id).all()).results.map((r) => r.member_id);
  const bring = (await db.prepare('SELECT id, label, done_by AS doneBy FROM needs WHERE commitment_id = ? ORDER BY rowid').bind(c.id).all()).results;
  return {
    id: c.id, title: c.title, startsAt: c.starts_at, endsAt: c.ends_at, place: c.place, notes: c.notes, owner: c.owner_id, by: c.created_by, people, bring,
    acked: people.filter((p) => acked.includes(p)), waiting: people.filter((p) => !acked.includes(p)), mineToAck: people.includes(me.id) && !acked.includes(me.id),
    why: c.owner_id === me.id ? 'You own this' : people.includes(me.id) ? 'This is for you' : 'You posted this',
  };
}

export async function getNotice(db, me, id) { return shape(db, me, await mine(db, me, id)); }

// What is ahead for this person: notices for them, owned by them or posted by them.
export async function listNotices(db, now, me) {
  const rows = (await db.prepare("SELECT c.* FROM commitments c WHERE c.status = 'active' AND c.starts_at >= ? AND (c.created_by = ? OR c.owner_id = ? OR EXISTS (SELECT 1 FROM commitment_people p WHERE p.commitment_id = c.id AND p.member_id = ?)) ORDER BY c.starts_at")
    .bind(iso(now - 6 * HOUR), me.id, me.id, me.id).all()).results;
  return Promise.all(rows.map((c) => shape(db, me, c)));
}

export async function ack(db, now, me, id) {
  await mine(db, me, id);
  await db.prepare('INSERT INTO acks (commitment_id, member_id, at) VALUES (?, ?, ?) ON CONFLICT DO NOTHING').bind(id, me.id, iso(now)).run();
  await audit(db, now, me.id, 'notice acknowledged', id);
  return getNotice(db, me, id);
}

export async function tick(db, now, me, id, needId, done) {
  await mine(db, me, id);
  await db.prepare('UPDATE needs SET done_by = ?, done_at = ? WHERE id = ? AND commitment_id = ?').bind(done ? me.id : null, done ? iso(now) : null, needId, id).run();
  return getNotice(db, me, id);
}

export async function cancel(db, now, me, id) {
  const c = await mine(db, me, id);
  if (c.owner_id !== me.id && c.created_by !== me.id && me.role !== 'adult') throw new Refused(403, 'Only the owner, the person who posted it, or a parent can cancel this.');
  await db.batch([
    db.prepare("UPDATE commitments SET status = 'cancelled' WHERE id = ?").bind(id),
    db.prepare("UPDATE reminders SET status = 'skipped' WHERE commitment_id = ? AND status = 'pending'").bind(id),
  ]);
  await audit(db, now, me.id, 'notice cancelled', id);
}
