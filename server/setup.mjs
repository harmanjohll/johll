// First run only. Prints the SQL that names the household by code and makes one invite
// for the first parent, and does nothing at all once any phone has joined.
// Usage: node setup.mjs <sha256 of the invite token, in hex>
export function setupSql(tokenHash, now = Date.now()) {
  if (!/^[0-9a-f]{64}$/.test(tokenHash)) throw new Error('The token hash is not valid.');
  const at = new Date(now).toISOString();
  const until = new Date(now + 7 * 86400000).toISOString();
  return [
    "INSERT OR IGNORE INTO members (id, role, has_device) VALUES ('H', 'adult', 1), ('K', 'adult', 1), ('A1', 'child', 1), ('A2', 'child', 0);",
    `INSERT INTO invites (token_hash, member_id, created_at, expires_at) SELECT '${tokenHash}', 'H', '${at}', '${until}' WHERE NOT EXISTS (SELECT 1 FROM devices);`,
  ].join('\n');
}

if (import.meta.url === `file://${process.argv[1]}`) console.log(setupSql(process.argv[2]));
