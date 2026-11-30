// Photos in a trip's scrapbook. The phone shrinks each picture and sends two sizes in one
// upload: 4 bytes giving the length of the small one, then the small one, then the large.
// Only signed in family members can add, see or remove them.

import { randomToken, iso, Refused, audit } from './util.js';

const MAX_SMALL = 120 * 1024;
const MAX_LARGE = 700 * 1024;
const PER_TRIP = 400;
const isJpeg = (b) => b.length > 3 && b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff;
const bytesOf = (x) => (x instanceof Uint8Array ? x : new Uint8Array(x));

export async function addPhoto(db, now, me, tripId, date, caption, body) {
  const trip = await db.prepare("SELECT id FROM docs WHERE id = ? AND kind = 'trip' AND removed = 0").bind(String(tripId || '')).first();
  if (!trip) throw new Refused(404, 'That trip is not here.');
  if (date && !/^\d{4}-\d{2}-\d{2}$/.test(date)) throw new Refused(400, 'The day is not valid.');
  const all = new Uint8Array(body);
  if (all.length < 16 || all.length > MAX_SMALL + MAX_LARGE + 4) throw new Refused(413, 'That picture is too large to keep, even after shrinking.');
  const n = new DataView(all.buffer, all.byteOffset, 4).getUint32(0);
  const small = all.slice(4, 4 + n);
  const large = all.slice(4 + n);
  if (n < 4 || n > MAX_SMALL || large.length > MAX_LARGE || !isJpeg(small) || !isJpeg(large)) throw new Refused(400, 'That is not a picture the portal can keep.');
  const count = await db.prepare('SELECT COUNT(*) AS n FROM photos WHERE trip_id = ? AND removed = 0').bind(trip.id).first();
  if (count.n >= PER_TRIP) throw new Refused(409, `A trip can hold ${PER_TRIP} pictures. Remove some first.`);
  const id = randomToken(10);
  await db.prepare('INSERT INTO photos (id, trip_id, date, caption, added_by, created_at, small, large) VALUES (?, ?, ?, ?, ?, ?, ?, ?)')
    .bind(id, trip.id, date || '', String(caption || '').trim().slice(0, 160), me.id, iso(now), small, large).run();
  await audit(db, now, me.id, 'photo added', trip.id);
  return { id, date: date || '', caption: String(caption || '').trim().slice(0, 160), by: me.id };
}

export async function listPhotos(db, tripId) {
  return (await db.prepare('SELECT id, date, caption, added_by AS by FROM photos WHERE trip_id = ? AND removed = 0 ORDER BY date, created_at').bind(String(tripId || '')).all()).results;
}

export async function getPhoto(db, id, size) {
  const col = size === 'large' ? 'large' : 'small';
  const row = await db.prepare(`SELECT ${col} AS bytes FROM photos WHERE id = ? AND removed = 0`).bind(id).first();
  if (!row) throw new Refused(404, 'That picture is not here.');
  return bytesOf(row.bytes);
}

export async function removePhoto(db, now, me, id) {
  const row = await db.prepare('SELECT added_by, trip_id FROM photos WHERE id = ? AND removed = 0').bind(id).first();
  if (!row) throw new Refused(404, 'That picture is not here.');
  if (row.added_by !== me.id && me.role !== 'adult') throw new Refused(403, 'Only the person who added it, or a parent, can remove it.');
  // The picture itself is wiped, not only hidden.
  await db.prepare("UPDATE photos SET removed = 1, small = x'', large = x'' WHERE id = ?").bind(id).run();
  await audit(db, now, me.id, 'photo removed', row.trip_id);
}
