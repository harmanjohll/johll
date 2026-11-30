#!/usr/bin/env bash
# Builds the portal for deploying: gathers the app's own files and packs them into the
# Worker. It touches no secret and no database. Cloudflare runs this, then publishes.
set -euo pipefail
cd "$(dirname "$0")"
rm -rf public && mkdir -p public
cp -r ../index.html ../manifest.webmanifest ../sw.js ../app public/
node gen-static.mjs public src/static.gen.js
