// The link to the family's server. On the public demo there is no server, so `on`
// stays false and nothing else in the app changes. On the real portal, this holds who
// this phone belongs to and the family's notices.

export const live = { on: false, fresh: false, me: null, members: [], notices: [], error: '' };

async function call(method, path, body) {
  const res = await fetch(`/api/${path}`, { method, credentials: 'same-origin', headers: body ? { 'content-type': 'application/json' } : {}, body: body ? JSON.stringify(body) : undefined });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) { const e = new Error(data.error || 'The portal could not be reached.'); e.status = res.status; throw e; }
  return data;
}

// Is there a server behind this page at all?
export async function boot() {
  try {
    const res = await fetch('/api/health', { credentials: 'same-origin' });
    const data = res.ok ? await res.json().catch(() => null) : null;
    live.on = Boolean(data && data.ok === true);
    live.fresh = Boolean(data && data.fresh);
  } catch (e) { live.on = false; }
  if (live.on) await whoAmI();
  return live.on;
}

export async function whoAmI() {
  try {
    const data = await call('GET', 'me');
    live.me = data.me;
    live.members = data.members;
    await refresh();
  } catch (e) { live.me = null; if (e.status !== 401) live.error = e.message; }
  return live.me;
}

export async function refresh() {
  if (!live.me) return;
  try { live.notices = (await call('GET', 'notices')).notices; live.error = ''; } catch (e) { if (e.status === 401) live.me = null; else live.error = e.message; }
}

const deviceLabel = () => (/iPhone|iPad/.test(navigator.userAgent) ? 'iPhone' : /Android/.test(navigator.userAgent) ? 'Android phone' : 'Computer');

// First visit only: the setup phrase makes this phone the first parent's.
export async function claim(phrase) {
  await call('POST', 'claim', { phrase, label: deviceLabel() });
  live.fresh = false;
  return whoAmI();
}

export async function join(token) {
  await call('POST', 'join', { token, label: deviceLabel() });
  return whoAmI();
}

const put = (notice) => { live.notices = live.notices.map((n) => (n.id === notice.id ? notice : n)); return notice; };
export async function postNotice(input) { const { notice } = await call('POST', 'notices', input); live.notices = [...live.notices, notice].sort((a, b) => a.startsAt.localeCompare(b.startsAt)); return notice; }
export const ackNotice = async (id) => put((await call('POST', `notices/${id}/ack`)).notice);
export const tickNeed = async (id, need, done) => put((await call('POST', `notices/${id}/needs/${need}`, { done })).notice);
export async function cancelNotice(id) { await call('POST', `notices/${id}/cancel`); live.notices = live.notices.filter((n) => n.id !== id); }

export const devices = async () => (await call('GET', 'devices')).devices;
export const invite = async (member) => (await call('POST', 'invites', { member })).invite;
export const removeDevice = (id) => call('POST', `devices/${id}/revoke`);
export async function saveNames(members) { await call('POST', 'members', { members }); await whoAmI(); }
export async function signOut() { await call('POST', 'signout'); live.me = null; live.notices = []; }

// Names as the rest of the app expects them. A person with no name yet shows by code.
export function namesFromServer() {
  const people = {};
  for (const m of live.members) people[m.id] = { formal: m.formal || m.family || m.id, family: m.family || m.formal || m.id, by: {} };
  return { people };
}
