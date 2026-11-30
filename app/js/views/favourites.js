// Favourites: each person's favourite things, seen by everyone.

import { state, emit, nameOf, loadShared } from '../store.js';
import { esc, icon, avatar, toast } from '../ui.js';
import { live, saveFavourites } from '../api.js';

const CATEGORIES = ['Food', 'Places', 'Books', 'Films and shows', 'Music', 'Games', 'Other'];
const val = (id) => (document.getElementById(id)?.value || '').trim();
const mayEdit = (owner) => owner === live.me.id || (live.me.role === 'adult' && live.members.find((m) => m.id === owner)?.hasDevice === 0);

// Things this person rated five on a trip or a quest, and has not listed yet.
function suggestions(owner) {
  const have = new Set((live.favourites[owner] || []).map((f) => f.name.toLowerCase()));
  const out = [];
  for (const q of state.adventures.quests || []) for (const s of q.stops) if ((s.ratings || {})[owner] === 5) out.push({ name: s.place, category: 'Food', line: q.title });
  for (const t of state.adventures.trips || []) for (const s of t.stops || []) if ((t.ratings?.[s.id] || {})[owner] === 5) out.push({ name: s.place, category: 'Places', line: t.title });
  return out.filter((x) => !have.has(x.name.toLowerCase())).slice(0, 4);
}

function person(m) {
  const items = live.favourites[m.id] || [];
  const edit = mayEdit(m.id);
  const cats = [...new Set(items.map((f) => f.category || 'Other'))].sort((a, b) => CATEGORIES.indexOf(a) - CATEGORIES.indexOf(b));
  const sugg = edit ? suggestions(m.id) : [];
  return `<section class="card flush" aria-label="${esc(nameOf(m.id))}'s favourites">
    <div class="item"><div class="between"><h2 class="h2">${avatar(m.id)} ${esc(nameOf(m.id))}</h2><span class="mono">${items.length}</span></div></div>
    ${cats.map((c) => `<div class="item stack tight"><h3 class="h3">${esc(c)}</h3>${items.filter((f) => (f.category || 'Other') === c).map((f) => `<div class="between"><span><b>${esc(f.name)}</b>${f.line ? ` <span class="meta">${esc(f.line)}</span>` : ''}</span>${edit ? `<button class="btn small quiet" data-act="favDrop" data-id="${m.id}" data-v="${f.id}" aria-label="Remove ${esc(f.name)}">${icon('x')}</button>` : ''}</div>`).join('')}</div>`).join('') || `<div class="item"><p class="meta">Nothing yet.</p></div>`}
    ${sugg.length ? `<div class="item stack tight"><span class="meta">Rated five by ${m.id === live.me.id ? 'you' : esc(nameOf(m.id))}. Add as a favourite?</span><div class="cluster">${sugg.map((s) => `<button class="btn small" data-act="favSuggest" data-id="${m.id}" data-v="${esc(JSON.stringify(s))}">${icon('plus')}${esc(s.name)}</button>`).join('')}</div></div>` : ''}
    ${edit ? `<div class="item"><form class="cluster" onsubmit="return false"><label class="sr" for="fav-cat-${m.id}">Kind</label><select class="input" id="fav-cat-${m.id}" style="width:150px">${CATEGORIES.map((c) => `<option>${c}</option>`).join('')}</select><label class="sr" for="fav-name-${m.id}">What</label><input class="input" id="fav-name-${m.id}" style="flex:1;min-width:140px" type="text" maxlength="80" placeholder="${m.id === live.me.id ? 'A favourite of yours' : `A favourite of ${esc(nameOf(m.id))}`}"><label class="sr" for="fav-line-${m.id}">Why</label><input class="input" id="fav-line-${m.id}" style="flex:2;min-width:140px" type="text" maxlength="160" placeholder="One line on why"><button class="btn" type="button" data-act="favAdd" data-id="${m.id}">${icon('plus')}Add</button></form></div>` : ''}
  </section>`;
}

const save = (owner, items, done) => saveFavourites(owner, items).then(() => { emit(); if (done) toast(done); }, (e) => toast(e.status === 409 ? 'It changed on another phone. Open Favourites again and retry.' : (e.message || 'That could not be saved.')));

export default {
  render() {
    if (!live.me) return `<header class="head"><h1 class="h1">Favourites</h1><p class="lede">Favourites are on the family's own portal, after signing in.</p></header>`;
    const order = [...live.members].sort((a, b) => (a.id === live.me.id ? -1 : b.id === live.me.id ? 1 : 0));
    return `<header class="head"><h1 class="h1">Favourites</h1><p class="lede">Each person's favourite things. You keep your own list; everyone can read everyone's.</p></header>
      ${order.map(person).join('')}`;
  },
  // Opening the screen fetches what the others have added since.
  mount(view, changed) { if (changed && live.me) loadShared().catch(() => {}); },
  actions: {
    favAdd: (d) => {
      const name = val(`fav-name-${d.id}`);
      if (!name) { document.getElementById(`fav-name-${d.id}`).focus(); return; }
      save(d.id, [...(live.favourites[d.id] || []), { id: `f${Date.now()}`, category: val(`fav-cat-${d.id}`), name, line: val(`fav-line-${d.id}`) }]);
    },
    favSuggest: (d) => { const s = JSON.parse(d.v); save(d.id, [...(live.favourites[d.id] || []), { id: `f${Date.now()}`, ...s }], 'Added.'); },
    favDrop: (d) => save(d.id, (live.favourites[d.id] || []).filter((f) => f.id !== d.v)),
  },
};
