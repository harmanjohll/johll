// Home on the family's own portal: what needs you, what is next, and a way to tell the
// family something. Everything here is real and shared.

import { state, emit, nameOf, todayIso } from '../store.js';
import { esc, icon } from '../ui.js';
import { live, week } from '../api.js';
import { noticesBlock, noticeActions } from './notice.js';
import { todaySg, addDay, startOfDay, nextFor, clockOf, dayLabel, dayOfInstant } from '../engine/cal.js';
import { currentTrip, tripStatus, daysUntil, openItems, stopOn, fmtIso, dayOf as tripDay, fmtWhen, fmtClock } from '../engine/trips.js';

let ahead = null;

export async function loadAhead() {
  if (!live.me) return;
  try { ahead = await week(startOfDay(todaySg()), startOfDay(addDay(todaySg(), 14))); } catch (e) { ahead = ahead || []; }
  emit();
}

function lead() {
  const toAck = live.notices.filter((n) => n.mineToAck).length;
  const next = nextFor(ahead || [], live.me.id)[0];
  if (toAck) return `${toAck === 1 ? 'One notice needs' : `${toAck} notices need`} your "Got it".`;
  if (next) return `Nothing needs you. Next: ${next.title.charAt(0).toLowerCase()}${next.title.slice(1)}, ${dayLabel(dayOfInstant(next.startsAt), todaySg()).split(',')[0].toLowerCase()} at ${clockOf(next.startsAt)}.`;
  return 'All clear. Nothing is coming up for you.';
}

// The trip that matters now sits at the top of Home: the plan for today while away, or
// the first day's plan beforehand, one tap from the whole thing.
function tripCard() {
  const today = todayIso();
  const t = currentTrip(state.adventures, today);
  if (!t) return '';
  const away = tripStatus(t, today) === 'underway';
  const n = daysUntil(t, today);
  if (!away && n > 60) return '';
  const day = away ? today : t.from;
  const stop = stopOn(t, day);
  const rows = tripDay(t, day).slice(0, 6);
  const open = openItems(t).length;
  const href = `#/adventures?trip=${encodeURIComponent(t.id)}`;
  return `<section class="card flush" aria-label="${esc(t.title)}">
    <div class="item stack tight"><div class="between"><h2 class="h2">${icon('suitcase-rolling')} ${esc(t.title)}</h2><span class="badge accent">${away ? 'Under way' : n === 0 ? 'Today' : n === 1 ? 'Tomorrow' : `In ${n} days`}</span></div>
      <p class="meta">${away ? `Today, ${fmtIso(today)}${stop ? `: ${esc(stop.place)}` : ''}` : `It begins on ${fmtIso(t.from)}`}. ${open ? `${open} still open` : 'Everything is sorted'}.</p></div>
    ${rows.length ? `<div class="item">${rows.map((r) => `<div class="pl-row ${r.leg ? 'leg' : (r.item.kind || 'plan')}"><span class="mono pl-time">${r.leg ? (r.leg.time ? fmtClock(r.leg.time) : '') : esc(fmtWhen(r.item.time))}</span><span class="pl-body"><span class="pl-text">${esc(r.leg ? r.leg.what : r.item.text)}</span></span><span></span></div>`).join('')}</div>` : ''}
    <div class="item"><div class="cluster"><a class="btn primary" href="${href}">${icon('calendar-check')}Open the plan</a></div></div>
  </section>`;
}

export default {
  render() {
    const next = nextFor(ahead || [], live.me.id, Date.now(), 4);
    const today = todaySg();
    return `<header class="head"><p class="meta">${dayLabel(today, today)}</p><h1 class="h1">${esc(lead())}</h1></header>
      ${tripCard()}
      ${noticesBlock()}
      <section class="card flush" aria-label="Next for you">
        <div class="item"><div class="between"><h2 class="h2">${icon('calendar-blank')} Next for you</h2><a href="#/calendar">The whole week ${icon('caret-right')}</a></div></div>
        <div class="item">${ahead == null ? '<span class="meta">Loading.</span>' : next.map((e) => `<div class="cal-row"><span class="mono cal-time">${dayLabel(dayOfInstant(e.startsAt), today).split(',')[0]}<br>${clockOf(e.startsAt)}</span><span class="cal-body"><b>${esc(e.title)}</b>${e.place ? `<span class="meta">${esc(e.place)}</span>` : ''}</span><span></span></div>`).join('') || '<span class="meta">Nothing in the next two weeks.</span>'}</div>
      </section>`;
  },
  mount(view, changed) { if (changed) loadAhead(); },
  actions: noticeActions,
  focusAsk() {},
};
