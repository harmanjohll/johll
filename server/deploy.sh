#!/usr/bin/env bash
# Deploys the portal: gathers the app's files, finds or creates the database, brings
# its tables up to date, and publishes the Worker. Prints the portal's address last.
set -euo pipefail
cd "$(dirname "$0")"
W="npx --yes wrangler@4"

rm -rf public && mkdir -p public
cp -r ../index.html ../manifest.webmanifest ../app public/

find_db() { $W d1 list --json | node -e "let s='';process.stdin.on('data',d=>s+=d).on('end',()=>{const d=JSON.parse(s).find(x=>x.name==='johll');console.log(d?d.uuid:'')})"; }
id=$(find_db)
if [ -z "$id" ]; then $W d1 create johll >/dev/null; id=$(find_db); fi
test -n "$id"
sed -i "s/SET_BY_DEPLOY/$id/" wrangler.toml

$W d1 execute johll --remote --file schema.sql --yes >/dev/null
$W deploy | tee deploy.log
grep -o 'https://[a-z0-9.-]*workers\.dev' deploy.log | head -1 > portal-url.txt
test -s portal-url.txt
