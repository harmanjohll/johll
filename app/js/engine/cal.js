// The family's real calendar. Pure functions. Instants are ISO strings in UTC; days and
// clock times are always shown in Singapore time, which is eight hours ahead all year.

const SG = 8 * 3600000;
const DAY = 86400000;
const WEEKDAYS = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const pad = (n) => String(n).padStart(2, '0');
const sg = (instant) => new Date(Date.parse(instant) + SG);

// The Singapore calendar day an instant falls on, as YYYY-MM-DD.
export const dayOfInstant = (instant) => sg(instant).toISOString().slice(0, 10);
export const todaySg = (now = Date.now()) => new Date(now + SG).toISOString().slice(0, 10);
export const addDay = (day, n) => new Date(Date.parse(`${day}T00:00:00Z`) + n * DAY).toISOString().slice(0, 10);
// Midnight in Singapore at the start of a day, as an instant.
export const startOfDay = (day) => `${day}T00:00:00+08:00`;
export const toInstant = (day, time) => `${day}T${time}:00+08:00`;

export function clockOf(instant) {
  const d = sg(instant);
  const h = d.getUTCHours();
  const m = d.getUTCMinutes();
  const hh = h % 12 === 0 ? 12 : h % 12;
  return `${hh}${m ? `:${pad(m)}` : ''}${h >= 12 ? 'pm' : 'am'}`;
}
export const time24 = (instant) => { const d = sg(instant); return `${pad(d.getUTCHours())}:${pad(d.getUTCMinutes())}`; };

export function dayLabel(day, today) {
  const d = new Date(`${day}T00:00:00Z`);
  const name = day === today ? 'Today' : day === addDay(today, 1) ? 'Tomorrow' : WEEKDAYS[d.getUTCDay()];
  return `${name}, ${d.getUTCDate()} ${MONTHS[d.getUTCMonth()]}`;
}

export const weekOf = (from) => Array.from({ length: 7 }, (_, i) => addDay(from, i));

// Entries under the day they start on, each day in time order.
export function byDay(entries, days) {
  const out = Object.fromEntries(days.map((d) => [d, []]));
  for (const e of entries) { const d = dayOfInstant(e.startsAt); if (out[d]) out[d].push(e); }
  for (const d of days) out[d].sort((a, b) => a.startsAt.localeCompare(b.startsAt));
  return out;
}

const endOf = (e) => (e.endsAt ? Date.parse(e.endsAt) : Date.parse(e.startsAt) + 3600000);

// A person cannot be in two places. Returns, for each entry id, who is double booked and
// with what. An entry with no end is taken to last an hour.
export function clashes(entries) {
  const out = {};
  for (let i = 0; i < entries.length; i += 1) {
    for (let j = i + 1; j < entries.length; j += 1) {
      const a = entries[i];
      const b = entries[j];
      if (Date.parse(a.startsAt) >= endOf(b) || Date.parse(b.startsAt) >= endOf(a)) continue;
      const both = a.people.filter((p) => b.people.includes(p));
      if (!both.length) continue;
      (out[a.id] ||= []).push({ with: b.title, who: both });
      (out[b.id] ||= []).push({ with: a.title, who: both });
    }
  }
  return out;
}

// What is next for one person: the next few things they are in, from now.
export function nextFor(entries, who, now = Date.now(), count = 3) {
  return entries.filter((e) => e.people.includes(who) && endOf(e) >= now).sort((a, b) => a.startsAt.localeCompare(b.startsAt)).slice(0, count);
}
