// Notices: tell the family something, with a time, a place, one owner, what to bring
// and things to note. These are real and shared: they live on the family's server.

import { state, emit, nameOf } from '../store.js';
import { esc, icon, avatar, toast } from '../ui.js';
import { nameFor } from '../names.js';
import { live, postNotice, ackNotice, tickNeed, cancelNotice } from '../api.js';

const WHEN = new Intl.DateTimeFormat('en-SG', { timeZone: 'Asia/Singapore', weekday: 'short', day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit' });
export const fmtWhen = (iso) => WHEN.format(new Date(iso)).replace(/,/g, '').replace(/\s?([ap])m/i, '$1m');
const val = (id) => (document.getElementById(id)?.value || '').trim();
const list = (ids) => ids.map((p) => (p === live.me.id ? 'you' : nameOf(p))).join(', ');
const fail = (e) => toast(e.message || 'That did not go through. Try again.');

// The message a person can post to the family group, in the names everyone uses.
export function shareText(n) {
  return [n.title, `When: ${fmtWhen(n.startsAt)}`, n.place ? `Where: ${n.place}` : '', n.bring.length ? `Bring: ${n.bring.map((b) => b.label).join(', ')}` : '', n.notes ? `Note: ${n.notes}` : '', `Owner: ${nameFor(n.owner, { context: 'family' })}`].filter(Boolean).join('\n');
}

function card(n) {
  const me = live.me;
  const mayCancel = n.owner === me.id || n.by === me.id || me.role === 'adult';
  const sees = n.owner === me.id || n.by === me.id;
  return `<article class="jcard ${n.mineToAck ? 'notice-new' : ''}" aria-label="${esc(n.title)}">
    <div class="jcard-icon">${icon('megaphone')}</div>
    <div class="jcard-body">
      <h2 class="jcard-title">${esc(n.title)}</h2>
      <p><b class="mono">${fmtWhen(n.startsAt)}</b>${n.place ? `, ${esc(n.place)}` : ''}</p>
      ${n.notes ? `<p class="meta">${esc(n.notes)}</p>` : ''}
      ${n.bring.length ? `<div class="stack tight"><span class="meta">Bring</span>${n.bring.map((b) => `<label class="todo-row"><input type="checkbox" data-act="noticeTick" data-id="${n.id}" data-v="${b.id}" ${b.doneBy ? 'checked' : ''}><span><span>${esc(b.label)}</span>${b.doneBy ? `<span class="meta">${b.doneBy === me.id ? 'You have it' : `${esc(nameOf(b.doneBy))} has it`}</span>` : ''}</span></label>`).join('')}</div>` : ''}
      <p class="why">Why: ${n.why.toLowerCase()}. ${n.owner === me.id ? '' : `${esc(nameOf(n.owner))} owns it.`}</p>
      ${sees ? `<p class="meta">${n.waiting.length ? `Not seen yet by ${esc(list(n.waiting))}.` : 'Everyone has seen it.'}</p>` : ''}
      <div class="cluster">
        ${n.mineToAck ? `<button class="btn primary" data-act="noticeAck" data-id="${n.id}">Got it</button>` : `<span class="badge accent">${icon('check')} Seen</span>`}
        <button class="btn" data-act="noticeShare" data-id="${n.id}">${icon('share-network')}Share</button>
        ${mayCancel ? `<button class="btn quiet" data-act="noticeCancel" data-id="${n.id}">Cancel it</button>` : ''}
      </div>
    </div>
  </article>`;
}

// The block at the top of Home on the real portal.
export function noticesBlock() {
  const me = live.me;
  const kid = me.role === 'child';
  return `<section class="stack notices" aria-label="Family notices">
    <div class="between"><h2 class="h2">${icon('megaphone')} For the family</h2><span class="badge accent">Real, shared</span></div>
    ${live.error ? `<div class="banner amber">${icon('warning')}<div>${esc(live.error)}</div></div>` : ''}
    ${live.notices.map(card).join('') || `<p class="meta">Nothing posted. ${kid ? '' : 'Tell the family something and it appears on every phone.'}</p>`}
    <div class="cluster"><a class="btn primary" href="#/notice">${icon('plus')}Tell the family</a><a class="btn" href="#/people">${icon(me.role === 'adult' ? 'users' : 'bell')}${me.role === 'adult' ? 'People and phones' : 'Alerts and phones'}</a></div>
    <p class="meta">A notice reaches a phone at once if its alerts are on, and otherwise the next time it opens the portal.</p>
  </section>`;
}

export const noticeActions = {
  noticeAck: (d) => ackNotice(d.id).then(() => { emit(); toast('Thanks. The sender can see you have it.'); }, fail),
  noticeTick: (d, el) => tickNeed(d.id, d.v, el.checked).then(emit, (e) => { el.checked = !el.checked; fail(e); }),
  noticeCancel: (d, el) => {
    if (!el.dataset.armed) { el.dataset.armed = '1'; el.textContent = 'Tap again to cancel it for everyone'; return; }
    cancelNotice(d.id).then(() => { emit(); toast('Cancelled for everyone.'); }, fail);
  },
  noticeShare: async (d) => {
    const text = shareText(live.notices.find((n) => n.id === d.id));
    try { if (navigator.share) await navigator.share({ text }); else { await navigator.clipboard.writeText(text); toast('Copied. Paste it into the family group.'); } } catch (e) { /* The person closed the share sheet. */ }
  },
  noticePost: async (d, el) => {
    const title = val('n-title');
    const date = val('n-date');
    const time = val('n-time');
    if (!title) { document.getElementById('n-title').focus(); return; }
    if (!date || !time) { toast('Give the date and the time.'); document.getElementById(date ? 'n-time' : 'n-date').focus(); return; }
    const people = [...document.querySelectorAll('[data-person]')].filter((x) => x.checked).map((x) => x.dataset.person);
    if (!people.length) { toast('Choose who it is for.'); return; }
    el.disabled = true;
    try {
      await postNotice({ title, startsAt: `${date}T${time}:00+08:00`, place: val('n-place'), notes: val('n-notes'), owner: val('n-owner'), people, bring: val('n-bring').split(/[,\n]/).map((x) => x.trim()).filter(Boolean) });
      toast('Posted. It is on every signed in phone.');
      location.hash = '#/home';
    } catch (e) { el.disabled = false; fail(e); }
  },
};

// The form.
export default {
  render() {
    if (!live.me) return `<header class="head"><h1 class="h1">Tell the family</h1><p class="lede">This works on the family's own portal, after signing in. The public demo has no shared store.</p></header>`;
    const today = new Date(Date.now() + 8 * 3600000).toISOString().slice(0, 10);
    return `<p><a href="#/home">${icon('arrow-left')} Home</a></p>
      <header class="head"><h1 class="h1">Tell the family</h1><p class="lede">One notice, on every phone. Each person taps "Got it", and you see who has.</p></header>
      <form class="card stack" onsubmit="return false">
        <label class="field">What is it<input id="n-title" type="text" maxlength="120" placeholder="Collect the books at school" autocomplete="off"></label>
        <div class="cols even"><label class="field">Date<input id="n-date" type="date" min="${today}" value="${today}"></label><label class="field">Time<input id="n-time" type="time" step="300"></label></div>
        <label class="field">Where<input id="n-place" type="text" maxlength="120" placeholder="School hall"></label>
        <fieldset class="stack tight" style="border:0;padding:0;margin:0"><legend class="field">Who is it for</legend><div class="cluster">${live.members.map((m) => `<label class="chip"><input type="checkbox" data-person="${m.id}" checked> ${avatar(m.id, 'sm')}${esc(nameOf(m.id))}</label>`).join('')}</div><span class="meta">A person with no phone of their own sees it on a parent's phone.</span></fieldset>
        <label class="field">Who owns it<select id="n-owner">${live.members.filter((m) => m.hasDevice).map((m) => `<option value="${m.id}" ${m.id === live.me.id ? 'selected' : ''}>${esc(nameOf(m.id))}</option>`).join('')}</select><span class="help">One person makes sure it happens, and is told if someone has not seen it.</span></label>
        <label class="field">What to bring<input id="n-bring" type="text" maxlength="300" placeholder="Tote bags, own bottle"><span class="help">Separate with commas. Each becomes a tick box.</span></label>
        <label class="field">Things to note<textarea id="n-notes" rows="3" maxlength="600" placeholder="Anything else people should know"></textarea></label>
        <div class="cluster"><button class="btn primary" type="button" data-act="noticePost">Post it</button><a class="btn quiet" href="#/home">Cancel</a></div>
      </form>`;
  },
  actions: noticeActions,
};
