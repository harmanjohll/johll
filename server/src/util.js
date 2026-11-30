// Small helpers shared by the server. Nothing here knows about HTTP.

const hex = (buf) => [...new Uint8Array(buf)].map((b) => b.toString(16).padStart(2, '0')).join('');

export function randomToken(bytes = 32) {
  return hex(crypto.getRandomValues(new Uint8Array(bytes)));
}

// Tokens are stored only as hashes, so a copy of the database cannot be used to sign in.
export async function hashToken(token) {
  return hex(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(token)));
}

export const iso = (ms) => new Date(ms).toISOString();
export const CODES = ['H', 'K', 'A1', 'A2'];

export class Refused extends Error {
  constructor(status, message) { super(message); this.status = status; }
}

export async function audit(db, now, who, what, detail = '') {
  await db.prepare('INSERT INTO audit_log (at, who, what, detail) VALUES (?, ?, ?, ?)').bind(iso(now), who, what, detail).run();
}
