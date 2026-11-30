// People and phones: a parent names the household, invites a phone and removes one.

import { emit, nameOf } from '../store.js';
import { esc, icon, avatar, toast } from '../ui.js';
import { live, devices, invite, removeDevice, saveNames, signOut, alertState, alertsOn, alertsOff, alertTest } from '../api.js';

let phones = null;
let link = null; // { member, url }
let alerts = null; // Where this phone stands on alerts.

const ALERT_TEXT = {
  on: 'On. This phone is told when the family needs you, even when the portal is closed.',
  off: 'Off. You see what is new only when you open the portal.',
  refused: 'This phone has refused alerts for the portal. To change that, allow notifications for this site in the phone\'s settings, then come back.',
  install: 'On an iPhone, first add the portal to the home screen: tap Share, then "Add to Home Screen". Open it from there and come back to this page.',
  cannot: 'This browser cannot show alerts. Try the phone\'s main browser.',
};
const checkAlerts = () => alertState().then((a) => { alerts = a; emit(); });

const load = () => { checkAlerts(); return devices().then((d) => { phones = d; emit(); }, (e) => toast(e.message)); };
const seen = (iso) => (iso ? new Intl.DateTimeFormat('en-SG', { timeZone: 'Asia/Singapore', day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit' }).format(new Date(iso)) : 'never');

export default {
  render() {
    if (!live.me) return `<header class="head"><h1 class="h1">People and phones</h1><p class="lede">This works on the family's own portal, after signing in.</p></header>`;
    const parent = live.me.role === 'adult';
    return `<p><a href="#/home">${icon('arrow-left')} Home</a></p>
      <header class="head"><h1 class="h1">People and phones</h1><p class="lede">Each phone belongs to one person and joins by a link that works once. A parent can remove any phone.</p></header>
      <section class="card stack" aria-label="Alerts on this phone">
        <h2 class="h2">${icon('bell')} Alerts on this phone</h2>
        <p>${alerts ? ALERT_TEXT[alerts] : 'Checking.'}</p>
        <div class="cluster">${alerts === 'off' ? `<button class="btn primary" data-act="alertsOn">Turn on alerts</button>` : ''}${alerts === 'on' ? `<button class="btn" data-act="alertsTest">Send me a test</button><button class="btn quiet" data-act="alertsOff">Turn off</button>` : ''}</div>
        <p class="meta">You are told when a notice is posted for you, the evening before, and an hour before. Each alert says why you are being told.</p>
      </section>
      ${live.members.map((m) => {
    const own = (phones || []).filter((p) => p.member === m.id);
    return `<section class="card stack" aria-label="${esc(nameOf(m.id))}">
        <div class="between"><h2 class="h2">${avatar(m.id)} ${esc(nameOf(m.id))} <span class="meta">${m.role === 'adult' ? 'Parent' : 'Child'}${m.hasDevice ? '' : ', no phone of their own'}</span></h2></div>
        ${parent ? `<div class="cols even"><label class="field">Name the family uses<input data-name="${m.id}" data-kind="family" type="text" maxlength="40" value="${esc(m.family)}" autocomplete="off"></label><label class="field">Given name<input data-name="${m.id}" data-kind="formal" type="text" maxlength="40" value="${esc(m.formal)}" autocomplete="off"></label></div>` : ''}
        ${own.map((p) => `<div class="between"><span>${icon('device-mobile')} ${esc(p.label || 'A phone')}${p.id === live.me.device ? ' <span class="badge accent">This one</span>' : ''} <span class="meta">last used ${seen(p.seen)}</span></span>${p.id === live.me.device ? '' : `<button class="btn small quiet" data-act="phoneRemove" data-id="${p.id}">Remove</button>`}</div>`).join('') || (phones ? `<p class="meta">No phone has joined.</p>` : '')}
        ${parent && m.hasDevice ? `<div class="cluster"><button class="btn small" data-act="phoneInvite" data-id="${m.id}">${icon('link')}Invite a phone</button></div>` : ''}
        ${link && link.member === m.id ? `<div class="stack tight" style="background:var(--bg);padding:12px;border-radius:12px"><label class="field">Send this link to ${esc(nameOf(m.id))}. It works once and lasts a week.<input id="invite-link" type="text" readonly value="${esc(link.url)}"></label><div class="cluster"><button class="btn small primary" data-act="phoneShare">${icon('share-network')}Share the link</button></div></div>` : ''}
      </section>`;
  }).join('')}
      <div class="cluster">${parent ? `<button class="btn primary" data-act="namesSave">Save the names</button>` : ''}<button class="btn quiet" data-act="phoneSignOut">Sign this phone out</button></div>`;
  },
  mount(view, changed) { if (changed && live.me) { phones = null; link = null; load(); } },
  actions: {
    alertsOn: (d, el) => { el.disabled = true; alertsOn().then(() => { toast('Alerts are on for this phone.'); checkAlerts(); }, (e) => { toast(e.message); checkAlerts(); }); },
    alertsOff: () => alertsOff().then(() => { toast('Alerts are off for this phone.'); checkAlerts(); }, (e) => toast(e.message)),
    alertsTest: () => alertTest().then((n) => toast(n ? 'Sent. It should arrive in a moment.' : 'Nothing was sent: this phone is not registered. Turn alerts off and on again.'), (e) => toast(e.message)),
    phoneInvite: (d) => invite(d.id).then((url) => { link = { member: d.id, url }; emit(); }, (e) => toast(e.message)),
    phoneShare: async () => {
      try { if (navigator.share) await navigator.share({ text: 'Your link to the family portal. Open it on your own phone.', url: link.url }); else { await navigator.clipboard.writeText(link.url); toast('Copied.'); } } catch (e) { /* Closed. */ }
    },
    phoneRemove: (d, el) => {
      if (!el.dataset.armed) { el.dataset.armed = '1'; el.textContent = 'Tap again to remove'; return; }
      removeDevice(d.id).then(load, (e) => toast(e.message));
    },
    namesSave: () => {
      const members = live.members.map((m) => ({ id: m.id, family: document.querySelector(`[data-name="${m.id}"][data-kind="family"]`).value, formal: document.querySelector(`[data-name="${m.id}"][data-kind="formal"]`).value }));
      saveNames(members).then(() => { window.dispatchEvent(new Event('johll:names')); toast('Saved. Every phone sees these names.'); }, (e) => toast(e.message));
    },
    phoneSignOut: (d, el) => {
      if (!el.dataset.armed) { el.dataset.armed = '1'; el.textContent = 'Tap again to sign out'; return; }
      signOut().then(() => { location.hash = '#/home'; emit(); });
    },
  },
};
