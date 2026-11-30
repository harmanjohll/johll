// Alerts that reach a phone when the portal is closed: standard web push, written
// against the platform's own cryptography with no added library.
//   - The sender proves who it is with a signed token (VAPID, RFC 8292).
//   - The message is encrypted so that only that phone can read it (RFC 8291, aes128gcm).
// The push services of Apple, Google and Mozilla carry it; they cannot read it.

const enc = new TextEncoder();
const b64u = {
  to: (buf) => btoa(String.fromCharCode(...new Uint8Array(buf))).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, ''),
  from: (s) => Uint8Array.from(atob(String(s).replace(/-/g, '+').replace(/_/g, '/')), (c) => c.charCodeAt(0)),
};
const concat = (...parts) => { const out = new Uint8Array(parts.reduce((n, p) => n + p.length, 0)); let at = 0; for (const p of parts) { out.set(p, at); at += p.length; } return out; };
const hkdf = async (salt, ikm, info, bytes) => new Uint8Array(await crypto.subtle.deriveBits({ name: 'HKDF', hash: 'SHA-256', salt, info }, await crypto.subtle.importKey('raw', ikm, 'HKDF', false, ['deriveBits']), bytes * 8));

// The sender's public key, as phones expect it: 65 bytes, base64url.
export function publicKeyOf(jwk) {
  return b64u.to(concat(new Uint8Array([4]), b64u.from(jwk.x), b64u.from(jwk.y)));
}

// A short lived signed token naming the push service it is for.
export async function vapidToken(jwk, endpoint, now, subject) {
  const key = await crypto.subtle.importKey('jwk', jwk, { name: 'ECDSA', namedCurve: 'P-256' }, false, ['sign']);
  const part = (o) => b64u.to(enc.encode(JSON.stringify(o)));
  const unsigned = `${part({ typ: 'JWT', alg: 'ES256' })}.${part({ aud: new URL(endpoint).origin, exp: Math.floor(now / 1000) + 12 * 3600, sub: subject })}`;
  const sig = await crypto.subtle.sign({ name: 'ECDSA', hash: 'SHA-256' }, key, enc.encode(unsigned));
  return `${unsigned}.${b64u.to(sig)}`;
}

// Encrypt a message for one phone. `keys` are the phone's own: p256dh and auth.
export async function encrypt(keys, text) {
  const phonePublic = b64u.from(keys.p256dh);
  const auth = b64u.from(keys.auth);
  const mine = await crypto.subtle.generateKey({ name: 'ECDH', namedCurve: 'P-256' }, true, ['deriveBits']);
  const myPublic = new Uint8Array(await crypto.subtle.exportKey('raw', mine.publicKey));
  const theirs = await crypto.subtle.importKey('raw', phonePublic, { name: 'ECDH', namedCurve: 'P-256' }, false, []);
  const shared = new Uint8Array(await crypto.subtle.deriveBits({ name: 'ECDH', public: theirs }, mine.privateKey, 256));
  const ikm = await hkdf(auth, shared, concat(enc.encode('WebPush: info\0'), phonePublic, myPublic), 32);
  const salt = crypto.getRandomValues(new Uint8Array(16));
  const cek = await hkdf(salt, ikm, enc.encode('Content-Encoding: aes128gcm\0'), 16);
  const nonce = await hkdf(salt, ikm, enc.encode('Content-Encoding: nonce\0'), 12);
  const key = await crypto.subtle.importKey('raw', cek, 'AES-GCM', false, ['encrypt']);
  // One record: the text, then the byte that marks the last record.
  const sealed = new Uint8Array(await crypto.subtle.encrypt({ name: 'AES-GCM', iv: nonce }, key, concat(enc.encode(text), new Uint8Array([2]))));
  const header = concat(salt, new Uint8Array([0, 0, 16, 0]), new Uint8Array([myPublic.length]), myPublic);
  return concat(header, sealed);
}

// Send to one subscription. Returns 'sent', or 'gone' if the phone no longer accepts it.
export async function sendTo(jwk, subscription, msg, now, subject, fetcher = fetch) {
  const body = await encrypt(subscription.keys, JSON.stringify(msg));
  const res = await fetcher(subscription.endpoint, {
    method: 'POST',
    headers: { 'content-encoding': 'aes128gcm', 'content-type': 'application/octet-stream', ttl: '86400', urgency: 'normal', authorization: `vapid t=${await vapidToken(jwk, subscription.endpoint, now, subject)}, k=${publicKeyOf(jwk)}` },
    body,
  });
  if (res.status === 404 || res.status === 410) return 'gone';
  if (!res.ok) throw new Error(`The push service answered ${res.status}.`);
  return 'sent';
}

// Send to every phone a person has turned alerts on for. A phone that has gone is
// forgotten. A person with no such phone is not an error: there is simply nobody to tell
// this way, and they see it when they open the portal.
export async function sendPush(env, memberId, msg, now = Date.now(), fetcher = fetch) {
  if (!env.VAPID_PRIVATE) throw new Error('Alerts are not set up on the server.');
  const jwk = JSON.parse(env.VAPID_PRIVATE);
  const rows = (await env.DB.prepare('SELECT id, push FROM devices WHERE member_id = ? AND revoked_at IS NULL AND push IS NOT NULL').bind(memberId).all()).results;
  let failed = null;
  let delivered = 0;
  for (const d of rows) {
    try {
      const out = await sendTo(jwk, JSON.parse(d.push), msg, now, env.PORTAL_ORIGIN || 'https://example.invalid', fetcher);
      if (out === 'gone') await env.DB.prepare('UPDATE devices SET push = NULL WHERE id = ?').bind(d.id).run(); else delivered += 1;
    } catch (e) { failed = e; }
  }
  if (failed && !delivered) throw failed;
  return delivered;
}
