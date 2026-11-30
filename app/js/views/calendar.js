// The family's real calendar: one week at a time, shared by everyone.

import { state, emit, nameOf } from '../store.js';
import { dayOf as tripDay, stopOn, fmtClock, fmtWhen } from '../engine/trips.js';
import { esc, icon, avatar, toast } from '../ui.js';
import { live, week, addEvent, changeEvent, cancelEvent } from '../api.js';
import { todaySg, addDay, startOfDay, toInstant, weekOf, byDay, clashes, clockOf, time24, dayLabel, dayOfInstant } from '../engine/cal.js';

let from = null;      // First day shown.
let entries = null;   // null while loading.
let editing = null;   // 'new', or the id being changed.
let failed = '';

const val = (id) => (document.getElementById(id)?.value || '').trim();
const fail = (e) => toast(e.message || 'That did not go through. Try again.');

export async function loadWeek() {
  if (!live.me) return;
  from ||= todaySg();
  try { entries = await week(startOfDay(from), startOfDay(addDay(from, 7))); failed = ''; } catch (e) { entries = entries || []; failed = e.message; }
  emit();
}

function form(e) {
  const day = e ? dayOfInstant(e.startsAt) : from;
  const people = e ? e.people : live.members.map((m) => m.id);
  return `<form class="card stack" onsubmit="return false" aria-label="${e ? 'Change the entry' : 'Add to the calendar'}">
    <h2 class="h2">${e ? 'Change it' : 'Add to the calendar'}</h2>
    <label class="field">What is it<input id="c-title" type="text" maxlength="120" value="${e ? esc(e.title) : ''}" placeholder="Piano lesson" autocomplete="off"></label>
    <div class="cols even"><label class="field">Date<input id="c-date" type="date" value="${day}"></label><label class="field">From<input id="c-start" type="time" step="300" value="${e ? time24(e.startsAt) : ''}"></label><label class="field">Until<input id="c-end" type="time" step="300" value="${e && e.endsAt ? time24(e.endsAt) : ''}"><span class="help">Leave empty if unsure.</span></label></div>
    <label class="field">Where<input id="c-place" type="text" maxlength="120" value="${e ? esc(e.place) : ''}"></label>
    <fieldset class="stack tight" style="border:0;padding:0;margin:0"><legend class="field">Who is going</legend><div class="cluster">${live.members.map((m) => `<label class="chip"><input type="checkbox" data-going="${m.id}" ${people.includes(m.id) ? 'checked' : ''}> ${avatar(m.id, 'sm')}${esc(nameOf(m.id))}</label>`).join('')}</div></fieldset>
    <label class="field">Notes<textarea id="c-notes" rows="2" maxlength="600">${e ? esc(e.notes) : ''}</textarea></label>
    <div class="cluster"><button class="btn primary" type="button" data-act="calSave">${e ? 'Save the change' : 'Add it'}</button><button class="btn quiet" type="button" data-act="calClose">Cancel</button>${e ? `<button class="btn quiet" type="button" data-act="calRemove" data-id="${e.id}">Remove it</button>` : ''}</div>
  </form>`;
}

// What the family's trips hold on a day. Shown as written, in the local time of the place.
function tripRows(d) {
  const out = [];
  for (const t of state.adventures.trips || []) {
    if (d < t.from || d > t.to) continue;
    const stop = stopOn(t, d);
    const rows = tripDay(t, d);
    out.push(`<a class="cal-trip" href="#/adventures?trip=${encodeURIComponent(t.id)}"><b>${icon('suitcase-rolling')} ${esc(t.title)}${stop ? `: ${esc(stop.place)}` : ''}</b><span class="meta">Local time. Open the trip ${icon('caret-right')}</span></a>
      ${rows.map((r) => `<div class="cal-row"><span class="mono cal-time">${r.leg ? (r.leg.time ? fmtClock(r.leg.time) : '') : esc(fmtWhen(r.item.time))}</span><span class="cal-body"><span>${esc(r.leg ? r.leg.what : r.item.text)}</span></span><span></span></div>`).join('')}`);
  }
  return out.join('');
}

function row(e, clash) {
  const mine = e.people.includes(live.me.id);
  return `<div class="cal-row ${mine ? 'mine' : ''}">
    <span class="mono cal-time">${clockOf(e.startsAt)}${e.endsAt ? `<br><span class="meta">to ${clockOf(e.endsAt)}</span>` : ''}</span>
    <span class="cal-body"><b>${esc(e.title)}</b>${e.kind === 'notice' ? ' <span class="badge accent">Notice</span>' : ''}
      ${e.place ? `<span class="meta">${esc(e.place)}</span>` : ''}
      <span class="cluster">${e.people.map((p) => avatar(p, 'sm')).join('')}</span>
      ${clash ? clash.map((c) => `<span class="badge amber">${icon('warning')} ${esc(c.who.map((p) => (p === live.me.id ? 'You' : nameOf(p))).join(' and '))} also ${c.who.length === 1 && c.who[0] !== live.me.id ? 'has' : 'have'}: ${esc(c.with)}</span>`).join('') : ''}
      ${e.notes ? `<span class="meta">${esc(e.notes)}</span>` : ''}</span>
    ${e.kind === 'event' ? `<button class="btn small quiet" data-act="calEdit" data-id="${e.id}" aria-label="Change ${esc(e.title)}">${icon('pencil-simple')}</button>` : '<span></span>'}
  </div>`;
}

export default {
  render() {
    if (!live.me) return `<header class="head"><h1 class="h1">Calendar</h1><p class="lede">The family's real calendar is on the family's own portal, after signing in.</p></header>`;
    from ||= todaySg();
    const today = todaySg();
    const days = weekOf(from);
    const grouped = byDay(entries || [], days);
    const clash = clashes(entries || []);
    const edit = editing && editing !== 'new' ? (entries || []).find((e) => e.id === editing) : null;
    return `<header class="head"><h1 class="h1">Calendar</h1><p class="lede">The family's week. Everyone sees it, and anyone can add to it.</p></header>
      <div class="between"><div class="cluster"><button class="btn small" data-act="calWeek" data-v="-7" aria-label="The week before">${icon('caret-left')}</button><button class="btn small" data-act="calWeek" data-v="0">This week</button><button class="btn small" data-act="calWeek" data-v="7" aria-label="The week after">${icon('caret-right')}</button></div>
        ${editing ? '' : `<button class="btn primary" data-act="calNew">${icon('plus')}Add</button>`}</div>
      ${failed ? `<div class="banner amber">${icon('warning')}<div>${esc(failed)}</div></div>` : ''}
      ${editing ? form(edit) : ''}
      ${entries == null ? '<p class="meta">Loading the week.</p>' : days.map((d) => `<section class="card flush" aria-label="${dayLabel(d, today)}">
        <div class="item"><h2 class="h3 ${d === today ? 'cal-today' : ''}">${dayLabel(d, today)}</h2></div>
        ${tripRows(d) ? `<div class="item">${tripRows(d)}</div>` : ''}
        ${grouped[d].length || !tripRows(d) ? `<div class="item">${grouped[d].map((e) => row(e, clash[e.id])).join('') || '<span class="meta">Nothing on.</span>'}</div>` : ''}
      </section>`).join('')}`;
  },
  mount(view, changed) { if (changed) { editing = null; loadWeek(); } },
  actions: {
    calWeek: (d) => { from = d.v === '0' ? todaySg() : addDay(from, Number(d.v)); entries = null; emit(); loadWeek(); },
    calNew: () => { editing = 'new'; emit(); document.getElementById('c-title')?.focus(); },
    calEdit: (d) => { editing = d.id; emit(); window.scrollTo(0, 0); },
    calClose: () => { editing = null; emit(); },
    calRemove: (d, el) => {
      if (!el.dataset.armed) { el.dataset.armed = '1'; el.textContent = 'Tap again to remove it for everyone'; return; }
      cancelEvent(d.id).then(() => { editing = null; toast('Removed.'); loadWeek(); }, fail);
    },
    calSave: async (d, el) => {
      const title = val('c-title');
      const date = val('c-date');
      const start = val('c-start');
      const end = val('c-end');
      if (!title) { document.getElementById('c-title').focus(); return; }
      if (!date || !start) { toast('Give the date and the start time.'); return; }
      if (end && end <= start) { toast('It ends before it starts.'); return; }
      const people = [...document.querySelectorAll('[data-going]')].filter((x) => x.checked).map((x) => x.dataset.going);
      if (!people.length) { toast('Choose who is going.'); return; }
      const input = { title, startsAt: toInstant(date, start), endsAt: end ? toInstant(date, end) : '', place: val('c-place'), notes: val('c-notes'), people };
      el.disabled = true;
      try {
        if (editing === 'new') await addEvent(input); else await changeEvent(editing, input);
        if (date < from || date >= addDay(from, 7)) from = date;
        editing = null;
        toast('Saved. Everyone sees it.');
        await loadWeek();
      } catch (e) { el.disabled = false; fail(e); }
    },
  },
};
