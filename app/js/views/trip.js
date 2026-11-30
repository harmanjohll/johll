// Trips: the list on Adventures, one trip in full, the family timeline, and the
// doors for adding a trip: type it in, or open a sealed family file.

import { state, set, commit, member, nameOf, saveAdventures, todayIso, dayToIso } from '../store.js';
import { esc, icon, avatar, toast, download, plural, worksBadge } from '../ui.js';
import { isUnlocked, sealFamily, openFamily } from '../names.js';
import { live, listPhotos, addPhoto, removePhoto } from '../api.js';
import {
  tripStatus, daysUntil, nights, tripDays, openItems, stopOn, legsOn, nextLeg, stopAverage, tripFavourite,
  validateTrip, importPlan, applyImport, timeline, fmtIso, fmtSpan, fmtClock, isIso, diffDays, dayOf, ideasOf, fmtWhen,
} from '../engine/trips.js';

let pending = null; // A trip read from a file, waiting for a yes: { trip, plan }
const photos = new Map(); // trip id -> the pictures in its scrapbook, once loaded
let uploading = 0;
function loadPhotos(id) {
  if (!live.me || photos.has(id)) return;
  photos.set(id, []);
  listPhotos(id).then((list) => { photos.set(id, list); set({}); }, () => { photos.delete(id); });
}
let planEdit = null; // The plan item being added or changed: { id: item id or null, date }

const LEG_ICON = { flight: 'airplane-tilt', ferry: 'boat', train: 'train', car: 'car', bus: 'bus', walk: 'person-simple-walk' };
const STATUS = { paid: ['Paid', 'accent'], booked: ['Booked', 'accent'], open: ['To book', 'amber'] };
const badge = (status) => { const s = STATUS[status]; return s ? `<span class="badge ${s[1]}">${s[0]}</span>` : ''; };

export const tripParam = () => new URLSearchParams(location.hash.split('?')[1] || '').get('trip');
const trips = () => state.adventures.trips || [];
const find = (id) => trips().find((t) => t.id === id);
const val = (id) => (document.getElementById(id)?.value || '').trim();
const isAdult = () => member(state.viewer).adult;

// Every change to a trip raises its revision, so a file made later is known to be newer.
function change(trip, what, fn) {
  commit(what, () => { fn(); trip.rev = (trip.rev || 0) + 1; });
  saveAdventures();
}

function whenLine(t, today) {
  const status = tripStatus(t, today);
  if (status === 'underway') return `Day ${diffDays(t.from, today) + 1} of ${diffDays(t.from, t.to) + 1}`;
  if (status === 'done') return 'Done';
  const n = daysUntil(t, today);
  return n === 0 ? 'Leaves today' : n === 1 ? 'Leaves tomorrow' : `In ${n} days`;
}

// The list of trips ahead, shown on Adventures.
export function tripsSection() {
  const today = todayIso();
  const ahead = trips().filter((t) => tripStatus(t, today) !== 'done').sort((a, b) => a.from.localeCompare(b.from));
  const rows = ahead.map((t) => {
    const open = openItems(t).length;
    return `<a class="item trip-row" href="#/adventures?trip=${encodeURIComponent(t.id)}">
      <div class="between"><span><b>${esc(t.title)}</b> <span class="meta">${fmtSpan(t.from, t.to)}</span></span><span class="badge ${tripStatus(t, today) === 'underway' ? 'accent' : 'calm'}">${whenLine(t, today)}</span></div>
      <div class="meta">${esc((t.stops || []).map((s) => s.place).join(', ') || 'No stops yet')}${open ? `. ${plural(open, 'thing')} still open` : '. Everything is sorted'}</div>
    </a>`;
  }).join('');
  return `<section class="card flush" aria-label="Trips">
    <div class="item"><div class="between"><h2 class="h2">${icon('suitcase-rolling')} Trips</h2><span class="meta">Planned, under way, then kept on the timeline</span></div></div>
    ${rows || `<div class="item"><p class="meta">No trips ahead. Add one below, or open a trip file.</p></div>`}
    ${pending ? importPreview() : ''}
    <div class="item stack">
      <form class="cluster"><label class="sr" for="trip-title">Name of the trip</label><input class="input" id="trip-title" style="flex:2;min-width:160px" type="text" maxlength="60" placeholder="A new trip"><label class="sr" for="trip-from">First day</label><input class="input" id="trip-from" style="width:150px" type="date"><label class="sr" for="trip-to">Last day</label><input class="input" id="trip-to" style="width:150px" type="date"><button class="btn" type="button" data-act="addTrip">${icon('plus')}Add</button></form>
      <div class="between"><label class="btn small" for="trip-file">${icon('upload-simple')}Open a trip file</label><input class="sr" id="trip-file" type="file" accept=".johll,.json,application/json" data-on="tripFile"><span class="meta">${live.me ? 'A trip planned elsewhere arrives as a file. Once opened here it is on every phone.' : 'A trip planned elsewhere arrives as a sealed file that only this family\'s devices can open.'}</span></div>
      <div class="between"><span class="meta">Forward a booking email and have the portal read it</span>${worksBadge('later')}</div>
    </div>
  </section>`;
}

function importPreview() {
  const { trip: t, plan } = pending;
  const say = {
    add: 'This is new. It will be added to your trips.',
    replace: `You already have this trip. The file is newer, so it would replace yours (yours is version ${plan.mine?.rev || 0}, the file is version ${t.rev || 0}).`,
    same: 'You already have exactly this version. Opening it changes nothing.',
    older: `Your copy is newer than this file (yours is version ${plan.mine?.rev || 0}, the file is version ${t.rev || 0}). Replacing would lose what you changed since.`,
  }[plan.action];
  return `<div class="item stack" style="background:var(--bg)" role="region" aria-label="Trip file to open">
    <b>${esc(t.title)}</b>
    <p class="meta">${fmtSpan(t.from, t.to)}. ${plural((t.stops || []).length, 'stop')}, ${plural((t.legs || []).length, 'journey')}, ${plural((t.plan || []).length, 'plan item')}, ${plural(openItems(t).length, 'thing')} still open.</p>
    <p>${say}${state.adventures.sample ? ' The samples will be cleared, since this is real.' : ''}</p>
    <div class="cluster">${plan.action === 'same' ? '' : `<button class="btn primary small" data-act="tripImportYes">${plan.action === 'add' ? 'Add it' : plan.action === 'older' ? 'Replace mine anyway' : 'Replace mine'}</button>`}<button class="btn small quiet" data-act="tripImportNo">${plan.action === 'same' ? 'Close' : 'Cancel'}</button></div>
  </div>`;
}

// One timeline of what the family has done, newest first.
export function timelineSection() {
  const entries = timeline(state.adventures, todayIso(), dayToIso);
  const years = [...new Set(entries.map((e) => e.year))];
  const KIND = { trip: 'suitcase-rolling', quest: 'compass', place: 'map-pin' };
  const row = (e) => {
    const body = `<span class="tl-icon">${icon(KIND[e.kind])}</span><span class="tl-body"><b>${esc(e.title)}</b>${e.line ? `<span class="meta">${esc(e.line)}</span>` : ''}</span>`;
    if (e.kind === 'trip') return `<a class="tl-row" href="#/adventures?trip=${encodeURIComponent(e.id)}">${body}<span class="meta">Open ${icon('caret-right')}</span></a>`;
    return `<div class="tl-row">${body}${e.kind === 'place' && e.own ? `<button class="btn small quiet" data-act="dropPlace" data-id="${e.id}" aria-label="Remove ${esc(e.title)}">${icon('x')}</button>` : e.kind === 'quest' ? `<span class="meta">${fmtIso(e.date)}</span>` : ''}</div>`;
  };
  return `<section class="card flush" aria-label="Our timeline">
    <div class="item"><div class="between"><h2 class="h2">${icon('clock-counter-clockwise')} Our timeline</h2><span class="meta">Trips, quest stops and places, newest first</span></div></div>
    ${years.map((y) => `<div class="item stack tight"><h3 class="h3 mono">${y}</h3>${entries.filter((e) => e.year === y).map(row).join('')}</div>`).join('') || `<div class="item"><p class="meta">Nothing yet. A trip moves here when it ends.</p></div>`}
    <div class="item"><form class="cluster"><label class="sr" for="place-year">Year</label><input class="input" id="place-year" style="width:92px" type="number" min="1990" max="2100" value="${todayIso().slice(0, 4)}"><label class="sr" for="place-where">Where</label><input class="input" id="place-where" style="flex:1;min-width:120px" type="text" maxlength="60" placeholder="Somewhere you went before"><label class="sr" for="place-line">One line</label><input class="input" id="place-line" style="flex:2;min-width:140px" type="text" maxlength="100" placeholder="One line to remember it by"><button class="btn" type="button" data-act="addPlace">${icon('plus')}Add</button></form></div>
  </section>`;
}

function routeList(t, status) {
  const v = state.viewer;
  const items = [
    ...(t.legs || []).map((l) => ({ key: `${l.date} ${l.time || '00:00'} a`, leg: l })),
    ...(t.stops || []).map((s) => ({ key: `${s.from} 99:99 b`, stop: s })),
  ].sort((a, b) => a.key.localeCompare(b.key));
  return items.map(({ leg, stop }) => {
    if (leg) {
      return `<li class="rt-leg"><span class="rt-when mono">${fmtIso(leg.date)}${leg.time ? `<br>${fmtClock(leg.time)}` : ''}</span><span class="rt-dot">${icon(LEG_ICON[leg.kind] || 'arrow-right')}</span>
        <span class="rt-body"><span>${esc(leg.what)}</span>${leg.note ? `<span class="meta">${esc(leg.note)}</span>` : ''}</span><span>${badge(leg.status)}</span></li>`;
    }
    const avg = stopAverage(t, stop.id);
    const mine = (t.ratings?.[stop.id] || {})[v];
    const chips = Object.entries(t.ratings?.[stop.id] || {}).map(([id, n]) => `<span class="chip">${avatar(id, 'sm')}${n}</span>`).join('');
    const rate = status === 'planned' ? '' : `<label class="field rt-rate"><span class="sr">Your rating for ${esc(stop.place)}</span><select data-on="tripRate" data-id="${t.id}" data-v="${stop.id}"><option value="">Rate it</option>${[5, 4, 3, 2, 1].map((n) => `<option value="${n}" ${mine === n ? 'selected' : ''}>${n} out of 5</option>`).join('')}</select></label>`;
    return `<li class="rt-stop"><span class="rt-when mono">${fmtIso(stop.from)}<br>${plural(nights(stop), 'night')}</span><span class="rt-dot">${icon('map-pin')}</span>
      <span class="rt-body"><b>${esc(stop.place)}</b>${stop.country ? ` <span class="meta">${esc(stop.country)}</span>` : ''}
        <span class="meta">${icon('bed')} ${esc(stop.stay || 'Nowhere to stay yet')}</span>${stop.note ? `<span class="meta">${esc(stop.note)}</span>` : ''}
        ${chips || avg != null ? `<span class="cluster">${chips}${avg != null ? `<span class="mono"><b>${avg.toFixed(1)}</b> / 5</span>` : ''}</span>` : ''}${rate}</span>
      <span>${badge(stop.status)}</span></li>`;
  }).join('');
}

// The planner: every day of the trip in order, journeys and plans together, and a list
// of ideas not yet given a day. Anyone in the family can add, change or move an item.
function planForm(t, item, date) {
  const days = tripDays(t);
  const on = item ? item.date : date;
  return `<form class="stack tight pl-form" onsubmit="return false" aria-label="${item ? 'Change this' : 'Add to the plan'}">
    <label class="field">What<input id="pl-text" type="text" maxlength="200" value="${item ? esc(item.text) : ''}" placeholder="Husky ride, a museum, dinner somewhere" autocomplete="off"></label>
    <div class="cols even"><label class="field">Day<select id="pl-date"><option value="">An idea, no day yet</option>${days.map((d) => `<option value="${d}" ${d === on ? 'selected' : ''}>${fmtIso(d)}${stopOn(t, d) ? `, ${esc(stopOn(t, d).place)}` : ''}</option>`).join('')}</select></label>
      <label class="field">When<input id="pl-time" type="text" maxlength="20" list="pl-parts" value="${item ? esc(item.time || '') : ''}" placeholder="15:00, or Morning"><datalist id="pl-parts">${['Morning', 'Lunch', 'Afternoon', 'Dinner', 'Evening', 'Night'].map((x) => `<option value="${x}">`).join('')}</datalist><span class="help">A time such as 15:00, a part of the day, or empty.</span></label></div>
    <label class="field">Note<input id="pl-note" type="text" maxlength="400" value="${item ? esc(item.note || '') : ''}" placeholder="Where, cost, a link, what to bring"></label>
    <div class="cluster"><button class="btn primary small" type="button" data-act="planSave" data-id="${t.id}">${item ? 'Save' : 'Add'}</button><button class="btn small quiet" type="button" data-act="planClose">Cancel</button>${item ? `<button class="btn small quiet" type="button" data-act="planDrop" data-id="${t.id}" data-v="${item.id}">Remove</button>` : ''}</div>
  </form>`;
}

function planRow(t, p) {
  if (planEdit && planEdit.id === p.id) return planForm(t, p, p.date);
  return `<div class="pl-row ${p.kind || 'plan'}"><span class="mono pl-time">${esc(fmtWhen(p.time))}</span><span class="pl-body"><span class="pl-text">${esc(p.text)}</span>${p.note ? `<span class="meta">${esc(p.note)}</span>` : ''}</span><button class="btn small quiet" data-act="planOpen" data-id="${t.id}" data-v="edit|${p.id}" aria-label="Change: ${esc(p.text)}">${icon('pencil-simple')}</button></div>`;
}

function plannerBlock(t, today) {
  const ideas = ideasOf(t);
  const adding = (date) => planEdit && planEdit.id == null && planEdit.date === date;
  return `<section class="card flush" aria-label="Day by day">
    <div class="item"><div class="between"><h2 class="h2">${icon('calendar-check')} Day by day</h2><span class="meta">Times are local to where you are that day</span></div></div>
    ${tripDays(t).map((d) => {
    const stop = stopOn(t, d);
    const rows = dayOf(t, d);
    return `<div class="item stack tight ${d === today ? 'pl-today' : ''}">
      <div class="between"><h3 class="h3">${fmtIso(d)}${stop ? ` <span class="meta">${esc(stop.place)}</span>` : ''}${d === today ? ' <span class="badge accent">Today</span>' : ''}</h3>${adding(d) ? '' : `<button class="btn small quiet" data-act="planOpen" data-id="${t.id}" data-v="new|${d}" aria-label="Add to ${fmtIso(d)}">${icon('plus')}Add</button>`}</div>
      ${rows.map((r) => (r.leg ? `<div class="pl-row leg"><span class="mono pl-time">${r.leg.time ? fmtClock(r.leg.time) : ''}</span><span class="pl-body"><span class="pl-text">${icon(LEG_ICON[r.leg.kind] || 'arrow-right')} ${esc(r.leg.what)}</span>${r.leg.note ? `<span class="meta">${esc(r.leg.note)}</span>` : ''}</span><span>${badge(r.leg.status)}</span></div>` : planRow(t, r.item))).join('') || (adding(d) ? '' : '<span class="meta">Nothing planned.</span>')}
      ${stop && d !== stop.to ? `<span class="meta">${icon('bed')} ${esc(stop.stay || 'Nowhere to stay yet')}</span>` : ''}
      ${adding(d) ? planForm(t, null, d) : ''}
    </div>`;
  }).join('')}
  </section>
  <section class="card flush" aria-label="Ideas">
    <div class="item"><div class="between"><h2 class="h2">${icon('lightbulb')} Ideas</h2><span class="meta">Places and things to do, not yet on a day</span></div></div>
    <div class="item stack tight">${ideas.map((p) => planRow(t, p)).join('') || (adding('') ? '' : '<span class="meta">None yet. Note anything that sounds good; give it a day later.</span>')}
      ${adding('') ? planForm(t, null, '') : `<div class="cluster"><button class="btn small" data-act="planOpen" data-id="${t.id}" data-v="new|">${icon('plus')}Add an idea</button></div>`}</div>
  </section>`;
}

function todayBlock(t, today) {
  const stop = stopOn(t, today);
  const legs = legsOn(t, today);
  const next = legs.length ? null : nextLeg(t, today);
  return `<section class="card stack" aria-label="Today on the trip">
    <div class="between"><h2 class="h2">${icon('sun-horizon')} Today, ${fmtIso(today)}</h2><span class="badge accent">${whenLine(t, today)}</span></div>
    ${stop ? `<p><b>${esc(stop.place)}</b>${stop.stay ? `. Tonight: ${esc(stop.stay)}` : ''}</p>` : '<p>Travelling.</p>'}
    ${legs.map((l) => `<p>${icon(LEG_ICON[l.kind] || 'arrow-right')} ${l.time ? `<b class="mono">${fmtClock(l.time)}</b> ` : ''}${esc(l.what)}</p>`).join('')}
    ${next ? `<p class="meta">Next journey: ${esc(next.what)}, ${fmtIso(next.date)}${next.time ? ` at ${fmtClock(next.time)}` : ''}</p>` : ''}
  </section>`;
}

function photoBlock(t, def, days) {
  loadPhotos(t.id);
  const list = photos.get(t.id) || [];
  const dates = [...new Set(list.map((p) => p.date))].sort();
  return `<div class="item stack">
    <div class="between"><b>${icon('images')} Photos</b><span class="meta">${list.length ? plural(list.length, 'picture') : 'None yet'}</span></div>
    ${dates.map((d) => `<div class="stack tight"><span class="meta mono">${d ? fmtIso(d) : 'No day'}${d && stopOn(t, d) ? `, ${esc(stopOn(t, d).place)}` : ''}</span><div class="ph-grid">${list.filter((p) => p.date === d).map((p) => `<figure class="ph"><a href="/api/photos/${p.id}/large" target="_blank" rel="noopener"><img src="/api/photos/${p.id}" alt="${esc(p.caption || `A picture from ${t.title}`)}" loading="lazy"></a>${p.caption ? `<figcaption class="meta">${esc(p.caption)}</figcaption>` : ''}${p.by === live.me.id || live.me.role === 'adult' ? `<button class="btn small quiet ph-x" data-act="photoDrop" data-id="${t.id}" data-v="${p.id}" aria-label="Remove this picture">${icon('x')}</button>` : ''}</figure>`).join('')}</div></div>`).join('')}
    <form class="cluster" onsubmit="return false"><label class="sr" for="ph-day">Which day</label><select class="input" id="ph-day" style="width:150px">${days.map((d) => `<option value="${d}" ${d === def ? 'selected' : ''}>${fmtIso(d)}</option>`).join('')}</select><label class="sr" for="ph-caption">A few words</label><input class="input" id="ph-caption" style="flex:1;min-width:140px" type="text" maxlength="160" placeholder="A few words, if you like"><label class="btn ${uploading ? '' : 'primary'}" for="ph-file">${icon('camera')}${uploading ? `Adding ${uploading}` : 'Add photos'}</label><input class="sr" id="ph-file" type="file" accept="image/*" multiple data-on="photoFiles" data-id="${t.id}"></form>
    <p class="meta">Pictures are made smaller on this phone before they are sent, and only the family can see them. Your originals stay on your phone.</p>
  </div>`;
}

function memoriesBlock(t, today, status) {
  const days = tripDays(t);
  const mems = (t.memories || []).slice().sort((a, b) => a.date.localeCompare(b.date));
  const byDay = [...new Set(mems.map((m) => m.date))];
  const def = status === 'underway' ? today : days[0];
  const photos = (t.links || []).find((l) => l.kind === 'photos');
  return `<section class="card flush" aria-label="Scrapbook">
    <div class="item stack tight"><div class="between"><h2 class="h2">${icon('book-open')} Scrapbook</h2><span class="meta">${mems.length ? plural(mems.length, 'line') : 'Empty so far'}</span></div>
      <p class="meta">A line a day is enough. Each person adds their own; together they become the story of the trip.</p></div>
    ${byDay.map((d) => `<div class="item stack tight"><h3 class="h3 mono">${fmtIso(d)}${stopOn(t, d) ? ` <span class="meta">${esc(stopOn(t, d).place)}</span>` : ''}</h3>
      ${mems.filter((m) => m.date === d).map((m) => `<div class="between"><span class="mem">${avatar(m.by, 'sm')}<span>${esc(m.text)}</span></span>${m.by === state.viewer || isAdult() ? `<button class="btn small quiet" data-act="tripMemDrop" data-id="${t.id}" data-v="${m.id}" aria-label="Remove this line">${icon('x')}</button>` : ''}</div>`).join('')}</div>`).join('')}
    <div class="item"><form class="cluster"><label class="sr" for="mem-day">Which day</label><select class="input" id="mem-day" style="width:150px">${days.map((d) => `<option value="${d}" ${d === def ? 'selected' : ''}>${fmtIso(d)}</option>`).join('')}</select><label class="sr" for="mem-text">What happened</label><input class="input" id="mem-text" style="flex:1;min-width:180px" type="text" maxlength="160" placeholder="One line to remember the day by"><button class="btn" type="button" data-act="tripMemAdd" data-id="${t.id}">${icon('plus')}Add</button></form></div>
    ${live.me ? photoBlock(t, def, days) : `<div class="item stack tight">
      <div class="between"><b>${icon('images')} Photos</b>${photos ? `<a class="btn small" href="${esc(photos.url)}" target="_blank" rel="noopener">Open the photo folder</a>` : ''}</div>
      <form class="cluster"><label class="sr" for="photo-link">Link to the photo folder</label><input class="input" id="photo-link" style="flex:1;min-width:200px" type="url" placeholder="Paste the link to a shared Google Drive folder" value="${photos ? esc(photos.url) : ''}"><button class="btn" type="button" data-act="tripPhotos" data-id="${t.id}">Save the link</button></form>
      <div class="between"><span class="meta">Photos on the pages themselves are on the family's own portal</span></div>
    </div>`}
  </section>`;
}

function editBlock(t) {
  const first = t.from;
  return `<details class="card"><summary class="h2">${icon('pencil-simple')} Change the trip</summary>
    <div class="stack" style="margin-top:12px">
      <form class="stack tight"><b>Add a stop</b><div class="cluster"><label class="sr" for="stop-place">Place</label><input class="input" id="stop-place" style="flex:2;min-width:140px" type="text" maxlength="60" placeholder="Place"><label class="sr" for="stop-from">Arrive</label><input class="input" id="stop-from" style="width:150px" type="date" value="${first}" min="${t.from}" max="${t.to}"><label class="sr" for="stop-to">Leave</label><input class="input" id="stop-to" style="width:150px" type="date" value="${t.to}" min="${t.from}" max="${t.to}"><label class="sr" for="stop-stay">Where you sleep</label><input class="input" id="stop-stay" style="flex:2;min-width:140px" type="text" maxlength="80" placeholder="Where you sleep, if booked"><button class="btn" type="button" data-act="tripStopAdd" data-id="${t.id}">${icon('plus')}Add</button></div></form>
      <form class="stack tight"><b>Add a journey</b><div class="cluster"><label class="sr" for="leg-kind">How</label><select class="input" id="leg-kind" style="width:120px">${['flight', 'train', 'ferry', 'car', 'bus'].map((k) => `<option value="${k}">${k.charAt(0).toUpperCase()}${k.slice(1)}</option>`).join('')}</select><label class="sr" for="leg-date">Day</label><input class="input" id="leg-date" style="width:150px" type="date" value="${first}" min="${t.from}" max="${t.to}"><label class="sr" for="leg-time">Time</label><input class="input" id="leg-time" style="width:120px" type="time"><label class="sr" for="leg-what">From where to where</label><input class="input" id="leg-what" style="flex:2;min-width:160px" type="text" maxlength="80" placeholder="From where to where"><button class="btn" type="button" data-act="tripLegAdd" data-id="${t.id}">${icon('plus')}Add</button></div></form>
      <div class="cluster"><button class="btn small quiet" data-act="tripDrop" data-id="${t.id}">${icon('trash')}Remove this trip</button><span class="meta">It can be brought back from History.</span></div>
    </div></details>`;
}

// One trip, in full.
export function tripPage(id) {
  const t = find(id);
  const back = `<p><a href="#/adventures">${icon('arrow-left')} All adventures</a></p>`;
  if (!t) return `${back}<header class="head"><h1 class="h1">Trip not found</h1><p class="lede">It is not on this device. If it is the family's own, sign in; if it came as a file, open the file from Adventures.</p></header>`;
  const today = todayIso();
  const status = tripStatus(t, today);
  const open = openItems(t);
  const done = (t.open || []).filter((o) => o.done);
  const fav = tripFavourite(t);
  const links = (t.links || []).filter((l) => l.kind !== 'photos');
  return `${back}
    <header class="head">
      <h1 class="h1">${esc(t.title)}</h1>
      <p class="lede">${fmtSpan(t.from, t.to)}. ${plural(diffDays(t.from, t.to), 'night')}. <span class="badge ${status === 'underway' ? 'accent' : 'calm'}">${whenLine(t, today)}</span></p>
      <div class="cluster">${(t.people || []).map((p) => `<span class="chip">${avatar(p, 'sm')}${esc(nameOf(p))}</span>`).join('')}</div>
    </header>
    ${t.sample ? `<div class="banner">${icon('info')}<div><b>A sample trip.</b> Every place and time is invented. Changes to it are not kept.</div></div>` : ''}
    ${status === 'underway' ? todayBlock(t, today) : ''}
    ${status !== 'done' ? `<section class="card flush" aria-label="Still open">
      <div class="item"><div class="between"><h2 class="h2">${icon('list-checks')} Still open</h2><span class="mono">${open.length}</span></div></div>
      ${open.map((o) => (o.stay ? `<div class="item"><span>${icon('warning')} ${esc(o.what)}</span></div>` : `<label class="item todo-row"><input type="checkbox" data-on="tripOpen" data-id="${t.id}" data-v="${o.id}"><span><span>${esc(o.what)}</span>${o.why ? `<span class="meta">${esc(o.why)}</span>` : ''}</span></label>`)).join('') || `<div class="item"><p class="meta">Nothing. Everything is sorted.</p></div>`}
      ${done.length ? `<div class="item"><details><summary class="meta">Done: ${done.length}</summary>${done.map((o) => `<label class="todo-row" style="margin-top:8px"><input type="checkbox" checked data-on="tripOpen" data-id="${t.id}" data-v="${o.id}"><span class="meta">${esc(o.what)}</span></label>`).join('')}</details></div>` : ''}
      <div class="item"><form class="cluster"><label class="sr" for="open-what">Something to do</label><input class="input" id="open-what" style="flex:1;min-width:180px" type="text" maxlength="100" placeholder="Something still to do or book"><button class="btn" type="button" data-act="tripOpenAdd" data-id="${t.id}">${icon('plus')}Add</button></form></div>
    </section>` : ''}
    <section class="card flush" aria-label="The route">
      <div class="item"><div class="between"><h2 class="h2">${icon('path')} The route</h2>${fav ? `<span class="meta">${icon('star')} Favourite so far: ${esc(fav.place)}</span>` : ''}</div></div>
      <div class="item"><ol class="rt">${routeList(t, status) || '<li class="meta">No stops or journeys yet. Add them below.</li>'}</ol></div>
      ${links.length ? `<div class="item cluster">${links.map((l) => `<a class="btn small" href="${esc(l.url)}" target="_blank" rel="noopener">${icon('arrow-square-out')}${esc(l.label)}</a>`).join('')}</div>` : ''}
    </section>
    ${plannerBlock(t, today)}
    ${memoriesBlock(t, today, status)}
    <section class="card stack" aria-label="Keep a copy">
      <h2 class="h2">${icon(live.me ? 'download-simple' : 'share-network')} ${live.me ? 'Keep a copy' : 'Pass it on'}</h2>
      <p class="meta">${live.me ? 'This trip is shared: every signed in phone sees the same one. You can also save a plain copy to keep outside the portal.' : 'Until the family\'s shared store exists, each phone keeps its own copy. Save the trip as a sealed file and send it; only this family\'s signed in devices can open it. The newest version wins, and the portal always asks first.'}</p>
      <div class="cluster"><button class="btn" data-act="tripExport" data-id="${t.id}">${icon('download-simple')}${live.me ? 'Save a copy' : 'Save as a sealed file'}</button><span class="meta">Version ${t.rev || 0}</span></div>
    </section>
    ${isAdult() ? editBlock(t) : ''}`;
}

const cleared = () => ({ sample: false, quests: state.adventures.quests.map((q) => ({ id: q.id, icon: q.icon, title: q.title, blurb: q.blurb, stops: [] })), places: [], trips: [] });

export const tripActions = {
  photoDrop: (d, el) => {
    if (!el.dataset.armed) { el.dataset.armed = '1'; el.classList.add('armed'); toast('Tap the cross again to remove the picture.'); return; }
    removePhoto(d.v).then(() => { photos.set(d.id, (photos.get(d.id) || []).filter((p) => p.id !== d.v)); set({}); }, (e) => toast(e.message));
  },
  planOpen: (d) => { const [mode, v] = d.v.split('|'); planEdit = mode === 'new' ? { id: null, date: v } : { id: v, date: null }; set({}); document.getElementById('pl-text')?.focus(); },
  planClose: () => { planEdit = null; set({}); },
  planSave: (d) => {
    const t = find(d.id);
    const text = val('pl-text');
    if (!text) { document.getElementById('pl-text').focus(); return; }
    const next = { date: val('pl-date'), time: val('pl-time'), text, note: val('pl-note') };
    const id = planEdit && planEdit.id;
    planEdit = null;
    change(t, `Trip plan: ${id ? 'changed' : 'added'}, ${text}`, () => {
      t.plan ||= [];
      const at = t.plan.findIndex((p) => p.id === id);
      if (at >= 0) Object.assign(t.plan[at], next); else t.plan.push({ id: `p${Date.now()}`, kind: 'plan', by: state.viewer, ...next });
    });
  },
  planDrop: (d, el) => {
    if (!el.dataset.armed) { el.dataset.armed = '1'; el.textContent = 'Tap again to remove'; return; }
    const t = find(d.id);
    planEdit = null;
    change(t, 'Trip plan: removed an item', () => { t.plan = (t.plan || []).filter((p) => p.id !== d.v); });
  },
  addTrip: () => {
    const title = val('trip-title');
    const from = val('trip-from');
    const to = val('trip-to') || from;
    if (!title) { document.getElementById('trip-title').focus(); return; }
    if (!isIso(from) || !isIso(to) || to < from) { toast('Give the first and last day, in order.'); document.getElementById('trip-from').focus(); return; }
    const id = `trip-${Date.now()}`;
    commit(`Added a trip: ${title}`, () => { state.adventures.trips.push({ id, rev: 1, title, from, to, people: state.members.map((m) => m.id), stops: [], legs: [], open: [], links: [], memories: [], ratings: {}, own: true }); });
    saveAdventures();
    location.hash = `#/adventures?trip=${id}`;
  },
  tripImportNo: () => { pending = null; set({}); },
  tripImportYes: () => {
    const { trip } = pending;
    pending = null;
    commit(`Opened a trip file: ${trip.title}`, () => {
      if (state.adventures.sample) state.adventures = cleared();
      state.adventures.trips = applyImport(state.adventures.trips, trip);
    });
    saveAdventures();
    toast('The trip is on this device now.');
    location.hash = `#/adventures?trip=${encodeURIComponent(trip.id)}`;
  },
  tripExport: async (d) => {
    const t = find(d.id);
    if (live.me) { download(`${t.id}.json`, JSON.stringify(t, null, 2), 'application/json'); toast('Saved a copy to this device.'); return; }
    if (t.sample) { toast('This is a sample. Only your own trips can be saved as a file.'); return; }
    const box = await sealFamily('trip', t);
    if (!box) { toast('Sign in first. A trip file is sealed with the family key.'); return; }
    download(`${t.id}.johll`, JSON.stringify(box), 'application/json');
    toast('Saved. Send the file to the family; they open it from Adventures.');
  },
  tripOpenAdd: (d) => {
    const what = val('open-what');
    if (!what) { document.getElementById('open-what').focus(); return; }
    const t = find(d.id);
    change(t, `Trip: added to do, ${what}`, () => { t.open.push({ id: `op${Date.now()}`, what, why: '', done: false, by: state.viewer }); });
  },
  tripMemAdd: (d) => {
    const text = val('mem-text');
    if (!text) { document.getElementById('mem-text').focus(); return; }
    const t = find(d.id);
    const date = val('mem-day');
    change(t, `Trip: a line for ${fmtIso(date)}`, () => { (t.memories ||= []).push({ id: `m${Date.now()}`, date, by: state.viewer, text }); });
  },
  tripMemDrop: (d) => { const t = find(d.id); change(t, 'Trip: removed a scrapbook line', () => { t.memories = t.memories.filter((m) => m.id !== d.v); }); },
  tripPhotos: (d) => {
    const url = val('photo-link');
    const t = find(d.id);
    if (url && !/^https:\/\/[^\s]+$/.test(url)) { toast('That does not look like a link. It should start with https.'); return; }
    change(t, url ? 'Trip: saved the photo folder link' : 'Trip: removed the photo folder link', () => { t.links = (t.links || []).filter((l) => l.kind !== 'photos'); if (url) t.links.push({ kind: 'photos', label: 'Photos', url }); });
    toast(url ? 'Saved. The button opens the folder.' : 'Removed.');
  },
  tripStopAdd: (d) => {
    const t = find(d.id);
    const place = val('stop-place');
    const from = val('stop-from');
    const to = val('stop-to');
    if (!place) { document.getElementById('stop-place').focus(); return; }
    if (!isIso(from) || !isIso(to) || to < from) { toast('Give the day you arrive and the day you leave, in order.'); return; }
    const stay = val('stop-stay');
    change(t, `Trip: added a stop, ${place}`, () => { t.stops.push({ id: `st${Date.now()}`, place, country: '', from, to, stay, status: stay ? 'booked' : 'open' }); t.stops.sort((a, b) => a.from.localeCompare(b.from)); });
  },
  tripLegAdd: (d) => {
    const t = find(d.id);
    const what = val('leg-what');
    const date = val('leg-date');
    if (!what) { document.getElementById('leg-what').focus(); return; }
    if (!isIso(date)) { toast('Give the day of the journey.'); return; }
    change(t, `Trip: added a journey, ${what}`, () => { t.legs.push({ id: `lg${Date.now()}`, date, time: val('leg-time'), kind: val('leg-kind'), what, status: 'booked' }); });
  },
  tripDrop: (d) => {
    const t = find(d.id);
    commit(`Removed a trip: ${t.title}`, () => { state.adventures.trips = state.adventures.trips.filter((x) => x.id !== d.id); });
    saveAdventures();
    toast('Removed. History can bring it back.');
    location.hash = '#/adventures';
  },
};

export const tripInputs = {
  photoFiles: async (value, d, el, type) => {
    if (type !== 'change' || !el.files || !el.files.length) return;
    const files = [...el.files].slice(0, 20);
    const date = val('ph-day');
    const caption = val('ph-caption');
    el.value = '';
    uploading = files.length;
    set({});
    let failed = '';
    for (const f of files) {
      try { const p = await addPhoto(d.id, date, files.length === 1 ? caption : '', f); photos.set(d.id, [...(photos.get(d.id) || []), p]); } catch (e) { failed = e.message; }
      uploading -= 1;
      set({});
    }
    toast(failed ? `Not all were added. ${failed}` : files.length === 1 ? 'Added.' : `Added ${files.length} pictures.`);
  },
  tripOpen: (checked, d) => { const t = find(d.id); const o = t.open.find((x) => x.id === d.v); change(t, `Trip: ${checked ? 'done' : 'reopened'}, ${o.what}`, () => { o.done = checked; }); },
  tripRate: (value, d, el, type) => {
    if (type !== 'change') return;
    const t = find(d.id);
    change(t, 'Trip: rated a stop', () => { t.ratings ||= {}; t.ratings[d.v] ||= {}; if (value) t.ratings[d.v][state.viewer] = Number(value); else delete t.ratings[d.v][state.viewer]; });
  },
  tripFile: async (value, d, el, type) => {
    if (type !== 'change' || !el.files || !el.files[0]) return;
    const file = el.files[0];
    el.value = '';
    if (!live.me && !isUnlocked()) { toast('Sign in first. Trip files open only on a signed in family device.'); return; }
    let trip;
    try {
      const read = JSON.parse(await file.text());
      // On the family's own portal a plain trip file is accepted: the portal itself is the lock.
      trip = live.me && !read.johll ? read : await openFamily('trip', read);
    } catch (e) { toast('This file could not be opened. It was not made for this family, or it is damaged.'); return; }
    const problems = validateTrip(trip);
    if (problems.length) { toast(`This trip file was refused. ${problems[0]}`); return; }
    delete trip.sample;
    pending = { trip, plan: importPlan(state.adventures.sample ? [] : state.adventures.trips, trip) };
    set({});
  },
};

export const tripUnmount = () => { pending = null; planEdit = null; };
