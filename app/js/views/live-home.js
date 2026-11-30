// Home on the family's own portal: what needs you, what is next, and a way to tell the
// family something. Everything here is real and shared.

import { state, emit, nameOf, todayIso } from '../store.js';
import { esc, icon } from '../ui.js';
import { live, week } from '../api.js';
import { noticesBlock, noticeActions } from './notice.js';
import { todaySg, addDay, startOfDay, nextFor, clockOf, dayLabel, dayOfInstant } from '../engine/cal.js';
import { currentTrip, tripStatus, daysUntil, openItems, stopOn, fmtIso } from '../engine/trips.js';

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

function tripCard() {
  const today = todayIso();
  const t = currentTrip(state.adventures, today);
  if (!t) return '';
  const href = `#/adventures?trip=${encodeURIComponent(t.id)}`;
  if (tripStatus(t, today) === 'underway') { const s = stopOn(t, today); return `<a class="card trip-row stack tight" href="${href}"><b>${icon('suitcase-rolling')} ${esc(t.title)}: today, ${esc(s ? s.place : 'on the way')}</b>${s?.stay ? `<span class="meta">Tonight: ${esc(s.stay)}</span>` : ''}</a>`; }
  const n = daysUntil(t, today);
  if (n > 30) return '';
  const open = openItems(t).length;
  return `<a class="card trip-row stack tight" href="${href}"><b>${icon('suitcase-rolling')} ${esc(t.title)} ${n === 0 ? 'starts today' : n === 1 ? 'starts tomorrow' : `in ${n} days`}</b><span class="meta">From ${fmtIso(t.from)}. ${open ? `${open} still open` : 'Everything is sorted'}.</span></a>`;
}

export default {
  render() {
    const next = nextFor(ahead || [], live.me.id, Date.now(), 4);
    const today = todaySg();
    return `<header class="head"><p class="meta">${dayLabel(today, today)}</p><h1 class="h1">${esc(lead())}</h1></header>
      ${noticesBlock()}
      ${tripCard()}
      <section class="card flush" aria-label="Next for you">
        <div class="item"><div class="between"><h2 class="h2">${icon('calendar-blank')} Next for you</h2><a href="#/calendar">The whole week ${icon('caret-right')}</a></div></div>
        <div class="item">${ahead == null ? '<span class="meta">Loading.</span>' : next.map((e) => `<div class="cal-row"><span class="mono cal-time">${dayLabel(dayOfInstant(e.startsAt), today).split(',')[0]}<br>${clockOf(e.startsAt)}</span><span class="cal-body"><b>${esc(e.title)}</b>${e.place ? `<span class="meta">${esc(e.place)}</span>` : ''}</span><span></span></div>`).join('') || '<span class="meta">Nothing in the next two weeks.</span>'}</div>
      </section>`;
  },
  mount(view, changed) { if (changed) loadAhead(); },
  actions: noticeActions,
  focusAsk() {},
};
