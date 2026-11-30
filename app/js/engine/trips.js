// Trips: a holiday as one object with a life. Planned, then under way, then done,
// when it becomes an entry on the family timeline. Pure functions; dates are ISO days.

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const WEEKDAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
const ISO = /^\d{4}-\d{2}-\d{2}$/;
const CODES = ['H', 'K', 'A1', 'A2'];

const utc = (iso) => { const [y, m, d] = iso.split('-').map(Number); return Date.UTC(y, m - 1, d); };
export const isIso = (x) => typeof x === 'string' && ISO.test(x) && !Number.isNaN(utc(x)) && isoOf(utc(x)) === x;
export function isoOf(ms) { const d = new Date(ms); return `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, '0')}-${String(d.getUTCDate()).padStart(2, '0')}`; }
export const addDays = (iso, n) => isoOf(utc(iso) + n * 86400000);
export const diffDays = (a, b) => Math.round((utc(b) - utc(a)) / 86400000);
export const yearOf = (iso) => Number(iso.slice(0, 4));

export function fmtIso(iso, { year = false } = {}) {
  const d = new Date(utc(iso));
  return `${WEEKDAYS[d.getUTCDay()]} ${d.getUTCDate()} ${MONTHS[d.getUTCMonth()]}${year ? ` ${d.getUTCFullYear()}` : ''}`;
}

export function fmtSpan(from, to) {
  const a = new Date(utc(from));
  const b = new Date(utc(to));
  const sameMonth = a.getUTCMonth() === b.getUTCMonth() && a.getUTCFullYear() === b.getUTCFullYear();
  return sameMonth ? `${a.getUTCDate()} to ${b.getUTCDate()} ${MONTHS[b.getUTCMonth()]} ${b.getUTCFullYear()}`
    : `${a.getUTCDate()} ${MONTHS[a.getUTCMonth()]} to ${b.getUTCDate()} ${MONTHS[b.getUTCMonth()]} ${b.getUTCFullYear()}`;
}

// A 24 hour time such as "21:00", shown as the rest of the portal shows times.
export function fmtClock(time) {
  if (!time) return '';
  const [h, m] = time.split(':').map(Number);
  const suffix = h >= 12 ? 'pm' : 'am';
  const hh = h % 12 === 0 ? 12 : h % 12;
  return m ? `${hh}:${String(m).padStart(2, '0')}${suffix}` : `${hh}${suffix}`;
}

export function tripStatus(trip, today) {
  if (today < trip.from) return 'planned';
  if (today > trip.to) return 'done';
  return 'underway';
}

export const daysUntil = (trip, today) => diffDays(today, trip.from);
export const nights = (stop) => diffDays(stop.from, stop.to);
export const tripDays = (trip) => Array.from({ length: diffDays(trip.from, trip.to) + 1 }, (_, i) => addDays(trip.from, i));

// What still needs someone: things to do that are not done, and stays not yet booked.
export function openItems(trip) {
  const stays = (trip.stops || []).filter((s) => s.status === 'open').map((s) => ({ id: `stay-${s.id}`, what: `Book somewhere to stay: ${s.place}, ${fmtSpan(s.from, s.to)}`, stay: true }));
  const legs = (trip.legs || []).filter((l) => l.status === 'open').map((l) => ({ id: `leg-${l.id}`, what: `Book: ${l.what}, ${fmtIso(l.date)}`, stay: true }));
  return [...stays, ...legs, ...(trip.open || []).filter((o) => !o.done)];
}

// Where the family sleeps on a given night. The last morning belongs to the last stop.
export function stopOn(trip, date) {
  const stops = trip.stops || [];
  return stops.find((s) => date >= s.from && date < s.to) || stops.find((s) => date === s.to) || null;
}

const legKey = (l) => `${l.date} ${l.time || '99:99'}`;
export const legsOn = (trip, date) => (trip.legs || []).filter((l) => l.date === date).sort((a, b) => legKey(a).localeCompare(legKey(b)));
export function nextLeg(trip, date, time = '00:00') {
  return (trip.legs || []).filter((l) => legKey(l) >= `${date} ${time}`).sort((a, b) => legKey(a).localeCompare(legKey(b)))[0] || null;
}

export function stopAverage(trip, stopId) {
  const values = Object.values((trip.ratings || {})[stopId] || {});
  return values.length ? values.reduce((a, b) => a + b, 0) / values.length : null;
}

// The trip's best loved stop so far, by average rating.
export function tripFavourite(trip) {
  const rated = (trip.stops || []).filter((s) => stopAverage(trip, s.id) != null);
  if (!rated.length) return null;
  return rated.sort((a, b) => stopAverage(trip, b.id) - stopAverage(trip, a.id))[0];
}

// A trip must never carry the things the portal refuses to hold: booking references,
// PINs, card or document numbers. Checked on every import, whoever made the file.
const FORBIDDEN = /^(ref|reference|booking|bookingref|confirmation|pin|passport|card|cardnumber|password|nric|ticket|ticketno)$/i;

export function validateTrip(trip) {
  const problems = [];
  if (!trip || typeof trip !== 'object' || Array.isArray(trip)) return ['This is not a trip.'];
  if (!trip.id || typeof trip.id !== 'string') problems.push('The trip has no id.');
  if (!trip.title || typeof trip.title !== 'string') problems.push('The trip has no name.');
  if (!isIso(trip.from) || !isIso(trip.to)) problems.push('The trip dates are not valid.');
  else if (trip.to < trip.from) problems.push('The trip ends before it starts.');
  for (const p of trip.people || []) if (!CODES.includes(p)) problems.push('People must be given as codes, never as names.');
  for (const s of trip.stops || []) {
    if (!s.id || !s.place) problems.push('A stop has no place.');
    if (!isIso(s.from) || !isIso(s.to) || s.to < s.from) problems.push(`The dates for ${s.place || 'a stop'} are not valid.`);
  }
  for (const l of trip.legs || []) if (!l.id || !l.what || !isIso(l.date)) problems.push('A journey has no date or description.');
  if (trip.plan != null) {
    if (!Array.isArray(trip.plan) || trip.plan.length > 500) problems.push('The plan is not valid.');
    else for (const p of trip.plan) {
      const ok = p && typeof p.id === 'string' && typeof p.text === 'string' && p.text.trim() && p.text.length <= 200
        && (p.date === '' || isIso(p.date)) && typeof (p.time ?? '') === 'string' && (p.time ?? '').length <= 20
        && typeof (p.note ?? '') === 'string' && (p.note ?? '').length <= 400 && [undefined, 'plan', 'fixed', 'note'].includes(p.kind);
      if (!ok) { problems.push('Something in the plan is not valid.'); break; }
    }
  }
  const walk = (value, path) => {
    if (Array.isArray(value)) value.forEach((x) => walk(x, path));
    else if (value && typeof value === 'object') {
      for (const [k, x] of Object.entries(value)) {
        if (FORBIDDEN.test(k) && path !== 'ratings') problems.push(`It carries a "${k}" field. The portal does not hold booking references, PINs or document numbers.`);
        walk(x, k);
      }
    }
  };
  walk(trip, '');
  return [...new Set(problems)];
}

// Bringing a trip in from a file. Never silent: the caller shows what would happen and asks.
export function importPlan(trips, incoming) {
  const mine = (trips || []).find((t) => t.id === incoming.id);
  if (!mine) return { action: 'add' };
  const a = mine.rev || 0;
  const b = incoming.rev || 0;
  if (b > a) return { action: 'replace', mine };
  if (b === a) return { action: 'same', mine };
  return { action: 'older', mine };
}

export function applyImport(trips, incoming) {
  const rest = (trips || []).filter((t) => t.id !== incoming.id);
  return [...rest, incoming].sort((x, y) => x.from.localeCompare(y.from));
}

// One timeline of what the family has done: finished trips, quest stops, and places
// remembered by year only. Newest first. dayToIso turns a week day number into a date.
export function timeline(adventures, today, dayToIso) {
  const out = [];
  for (const t of adventures.trips || []) {
    if (tripStatus(t, today) !== 'done') continue;
    const fav = tripFavourite(t);
    out.push({ kind: 'trip', id: t.id, date: t.to, year: yearOf(t.to), title: t.title, line: [fmtSpan(t.from, t.to), (t.stops || []).map((s) => s.place).join(', '), fav ? `Favourite: ${fav.place}` : ''].filter(Boolean).join('. ') });
  }
  for (const q of adventures.quests || []) {
    for (const s of q.stops) {
      if (!s.done) continue;
      const date = dayToIso(s.day);
      out.push({ kind: 'quest', id: s.id, date, year: yearOf(date), title: `${s.place}, ${s.area}`, line: [q.title, s.note].filter(Boolean).join('. ') });
    }
  }
  for (const p of adventures.places || []) out.push({ kind: 'place', id: p.id, date: `${p.year}-00-00`, year: p.year, title: p.where, line: p.line || '', own: p.own });
  return out.sort((a, b) => b.date.localeCompare(a.date));
}

// The trip that matters now: one under way, else the next one planned.
export function currentTrip(adventures, today) {
  const trips = (adventures.trips || []).slice().sort((a, b) => a.from.localeCompare(b.from));
  return trips.find((t) => tripStatus(t, today) === 'underway') || trips.find((t) => tripStatus(t, today) === 'planned') || null;
}

// Planning. A trip's plan is a list of things to do: each sits on a day, or on no day
// yet (an idea). The time is a clock time such as "15:00", a part of the day such as
// "Morning", or empty.
const PARTS = { morning: 600, lunch: 720, 'early afternoon': 780, afternoon: 780, 'late afternoon': 900, dinner: 1080, evening: 1080, night: 1260 };
export function timeKey(time) {
  const t = String(time || '').trim().toLowerCase();
  const m = /^(\d{1,2}):(\d{2})$/.exec(t);
  if (m) return Number(m[1]) * 60 + Number(m[2]);
  return t in PARTS ? PARTS[t] : 1500; // No time: after everything timed.
}
// "15:00" reads as 3pm; a part of the day reads as written.
export const fmtWhen = (time) => (/^\d{1,2}:\d{2}$/.test(String(time || '').trim()) ? fmtClock(String(time).trim().padStart(5, '0')) : String(time || ''));
export const planOn = (trip, date) => (trip.plan || []).map((p, i) => [p, i]).filter(([p]) => p.date === date).sort((a, b) => timeKey(a[0].time) - timeKey(b[0].time) || a[1] - b[1]).map(([p]) => p);
export const ideasOf = (trip) => (trip.plan || []).filter((p) => !p.date);

// One day of a trip, in order: the journeys and the plan together.
export function dayOf(trip, date) {
  const legs = legsOn(trip, date).map((l) => ({ leg: l, key: timeKey(l.time || '') }));
  const items = planOn(trip, date).map((p) => ({ item: p, key: timeKey(p.time) }));
  return [...legs, ...items].map((x, i) => [x, i]).sort((a, b) => a[0].key - b[0].key || a[1] - b[1]).map(([x]) => x);
}
