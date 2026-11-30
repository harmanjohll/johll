// The reminder engine. A job runs every minute, takes what is due, and sends each
// reminder exactly once, even if two runs overlap or a run is repeated.

import { randomToken, iso } from './util.js';

const MAX_ATTEMPTS = 4;
const WORDS = { new: 'New', before: 'Tomorrow', soon: 'In one hour', chase: 'Not everyone has seen this' };

export function message(kind, c, waiting = []) {
  const when = new Intl.DateTimeFormat('en-SG', { timeZone: 'Asia/Singapore', weekday: 'short', day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit' }).format(new Date(c.starts_at));
  return {
    title: `${WORDS[kind]}: ${c.title}`,
    body: [when, c.place, kind === 'chase' ? `Still to confirm: ${waiting.join(', ')}` : ''].filter(Boolean).join('. '),
    why: kind === 'chase' ? 'Why: you own this, and it is three hours away' : 'Why: this is for you',
    notice: c.id,
  };
}

// send(reminder, message) delivers to that person's devices; it throws if delivery failed.
export async function runDue(db, now, send) {
  const due = (await db.prepare("SELECT r.*, c.title, c.starts_at, c.place, c.status AS c_status FROM reminders r JOIN commitments c ON c.id = r.commitment_id WHERE r.status = 'pending' AND r.due_at <= ? ORDER BY r.due_at LIMIT 50").bind(iso(now)).all()).results;
  const out = { sent: 0, skipped: 0, failed: 0 };
  for (const r of due) {
    // Claim it. If another run got there first, this changes nothing and we move on.
    const key = randomToken(8);
    const claim = await db.prepare("UPDATE reminders SET status = 'sending', send_key = ?, attempts = attempts + 1 WHERE id = ? AND status = 'pending'").bind(key, r.id).run();
    if (claim.meta.changes !== 1) continue;
    const finish = (status) => db.prepare('UPDATE reminders SET status = ?, sent_at = ? WHERE id = ? AND send_key = ?').bind(status, iso(now), r.id, key).run();

    const acked = (await db.prepare('SELECT member_id FROM acks WHERE commitment_id = ?').bind(r.commitment_id).all()).results.map((x) => x.member_id);
    const people = (await db.prepare('SELECT member_id FROM commitment_people WHERE commitment_id = ?').bind(r.commitment_id).all()).results.map((x) => x.member_id);
    const waiting = people.filter((p) => !acked.includes(p));
    // Notify on change, once; chase only when someone has not answered. A reminder that
    // is very late (the job was down) is dropped rather than sent after the event.
    const stale = Date.parse(r.starts_at) < now;
    const pointless = r.c_status !== 'active' || stale || (r.kind === 'chase' && !waiting.length) || (r.kind === 'new' && acked.includes(r.member_id));
    if (pointless) { await finish('skipped'); out.skipped += 1; continue; }
    try {
      await send(r, message(r.kind, { id: r.commitment_id, title: r.title, starts_at: r.starts_at, place: r.place }, waiting));
      await finish('sent'); out.sent += 1;
    } catch (e) {
      // Back off: one minute, then four, then nine. After that it is marked failed.
      const again = r.attempts + 1 < MAX_ATTEMPTS;
      await db.prepare('UPDATE reminders SET status = ?, due_at = ? WHERE id = ? AND send_key = ?').bind(again ? 'pending' : 'failed', iso(now + (r.attempts + 1) ** 2 * 60000), r.id, key).run();
      out.failed += 1;
    }
  }
  return out;
}
