// Shared family documents. Everything here is seen by every member; that is the point
// of the portal. Two phones can never silently overwrite each other: a save names the
// revision it started from, and a save from an older revision is refused.

import { iso, CODES, Refused, audit } from './util.js';
import { validateTrip } from '../../app/js/engine/trips.js';

const KINDS = ['trip', 'quest', 'place', 'favourites'];
const MAX_BYTES = 64 * 1024;
const ID = /^[a-z0-9][a-z0-9-]{0,63}$/i;
const text = (x, max) => typeof x === 'string' && x.length <= max;

// Each kind is checked before it is kept, whoever sent it.
export function problemsWith(kind, id, body, me, members) {
  if (!body || typeof body !== 'object' || Array.isArray(body)) return ['This is not valid.'];
  if (kind === 'trip') return body.id === id ? validateTrip(body) : ['The trip does not match its id.'];
  if (kind === 'quest') {
    if (!text(body.title, 80) || !body.title.trim()) return ['A quest needs a name.'];
    if (!Array.isArray(body.stops) || body.stops.length > 200) return ['The stops are not valid.'];
    for (const s of body.stops) {
      if (!s || !text(s.place, 80) || !s.id) return ['A stop has no place.'];
      for (const [who, n] of Object.entries(s.ratings || {})) if (!CODES.includes(who) || !(n >= 1 && n <= 5)) return ['A rating is not valid.'];
    }
    return [];
  }
  if (kind === 'place') return text(body.where, 80) && body.where.trim() && Number.isInteger(body.year) && body.year > 1900 && body.year < 2200 ? [] : ['A place needs a name and a year.'];
  if (kind === 'favourites') {
    const owner = id.replace(/^fav-/, '');
    if (!CODES.includes(owner) || id !== `fav-${owner}`) return ['Favourites belong to one person.'];
    // A person keeps their own list. A parent may keep it for someone with no phone.
    const noPhone = members.find((m) => m.id === owner)?.has_device === 0;
    if (owner !== me.id && !(me.role === 'adult' && noPhone)) return ['Only that person can change their favourites.'];
    if (!Array.isArray(body.items) || body.items.length > 300) return ['The list is not valid.'];
    for (const f of body.items) if (!f || !f.id || !text(f.name, 80) || !f.name.trim() || !text(f.category || '', 30) || !text(f.line || '', 160)) return ['A favourite needs a name.'];
    return [];
  }
  return ['Unknown kind.'];
}

const shape = (r) => ({ id: r.id, kind: r.kind, rev: r.rev, body: JSON.parse(r.body), updatedBy: r.updated_by, updatedAt: r.updated_at });

export async function listDocs(db, kinds) {
  const wanted = (kinds && kinds.length ? kinds : KINDS).filter((k) => KINDS.includes(k));
  if (!wanted.length) return [];
  const rows = (await db.prepare(`SELECT * FROM docs WHERE removed = 0 AND kind IN (${wanted.map(() => '?').join(',')}) ORDER BY updated_at`).bind(...wanted).all()).results;
  return rows.map(shape);
}

// rev is the revision the phone last saw: 0 for something new.
export async function saveDoc(db, now, me, id, kind, body, rev) {
  if (!KINDS.includes(kind) || !ID.test(String(id))) throw new Refused(400, 'That cannot be saved.');
  const json = JSON.stringify(body ?? null);
  if (json.length > MAX_BYTES) throw new Refused(413, 'That is too large to keep.');
  const members = (await db.prepare('SELECT id, has_device FROM members').all()).results;
  const problems = problemsWith(kind, id, body, me, members);
  if (problems.length) throw new Refused(400, problems[0]);
  const from = Number(rev) || 0;
  let done;
  if (from === 0) {
    // New, or returning after a removal. If a live copy already exists this changes nothing.
    done = await db.prepare('INSERT INTO docs (id, kind, body, rev, updated_by, updated_at) VALUES (?, ?, ?, 1, ?, ?) ON CONFLICT(id) DO UPDATE SET kind = excluded.kind, body = excluded.body, rev = docs.rev + 1, updated_by = excluded.updated_by, updated_at = excluded.updated_at, removed = 0 WHERE docs.removed = 1')
      .bind(id, kind, json, me.id, iso(now)).run();
  } else {
    done = await db.prepare('UPDATE docs SET body = ?, rev = rev + 1, updated_by = ?, updated_at = ? WHERE id = ? AND kind = ? AND rev = ? AND removed = 0').bind(json, me.id, iso(now), id, kind, from).run();
  }
  const row = await db.prepare('SELECT * FROM docs WHERE id = ?').bind(id).first();
  if (done.meta.changes !== 1) {
    const e = new Refused(409, 'Someone else changed this first.');
    e.current = row && !row.removed ? shape(row) : null;
    throw e;
  }
  await audit(db, now, me.id, `${kind} saved`, id);
  return shape(row);
}

export async function removeDoc(db, now, me, id, rev) {
  const row = await db.prepare('SELECT * FROM docs WHERE id = ? AND removed = 0').bind(id).first();
  if (!row) throw new Refused(404, 'It is not there.');
  if (row.kind === 'favourites') throw new Refused(400, 'Favourites are emptied, not removed.');
  const done = await db.prepare('UPDATE docs SET removed = 1, rev = rev + 1, updated_by = ?, updated_at = ? WHERE id = ? AND rev = ? AND removed = 0').bind(me.id, iso(now), id, Number(rev) || 0).run();
  if (done.meta.changes !== 1) { const e = new Refused(409, 'Someone else changed this first.'); e.current = shape(row); throw e; }
  await audit(db, now, me.id, `${row.kind} removed`, id);
}
