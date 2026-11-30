#!/usr/bin/env bash
# Deploys the portal: packs the app's files into the Worker, brings the database's tables
# up to date, and publishes. This repo is public: nothing secret is ever printed here.
set -euo pipefail
cd "$(dirname "$0")"
W="npx --yes wrangler@4"

rm -rf public && mkdir -p public
cp -r ../index.html ../manifest.webmanifest ../sw.js ../app public/
node gen-static.mjs public src/static.gen.js

$W d1 execute johll --remote --file schema.sql --yes >/dev/null
$W deploy

# The setup phrase, where the deploy has it, goes straight to the Worker; it is never printed.
if [ -n "${SETUP_PHRASE:-}" ]; then printf '%s' "$SETUP_PHRASE" | $W secret put SETUP_PHRASE >/dev/null; fi

# Alerts need a sender key pair. It is made once and kept as a secret; making a new one
# would silently cut off every phone that has alerts on, so it is only made when the list
# of secrets can be read and the key is not in it. Nothing about it is printed.
if names=$($W secret list 2>/dev/null); then
  if ! printf '%s' "$names" | grep -q VAPID_PRIVATE; then
    node -e "crypto.subtle.generateKey({name:'ECDSA',namedCurve:'P-256'},true,['sign']).then(k=>crypto.subtle.exportKey('jwk',k.privateKey)).then(j=>process.stdout.write(JSON.stringify({kty:j.kty,crv:j.crv,x:j.x,y:j.y,d:j.d})))" | $W secret put VAPID_PRIVATE >/dev/null
    echo "Alerts: a sender key was made."
  fi
else
  echo "The list of secrets could not be read, so the alerts key was left alone."
fi

# Leave the checked in, empty copy in place so the working tree stays clean.
git checkout -- src/static.gen.js 2>/dev/null || true
