# The portal's server

One Cloudflare Worker (`src/worker.js`) with a D1 database. It answers `/api` and serves the app's own files, which are packed into it at build time.

## How it is deployed

Cloudflare builds and publishes on every change to `main` (Workers and Pages, the `portal` Worker, Settings, Builds). The settings there:

| Setting | Value |
|---|---|
| Repository | `harmanjohll/johll` |
| Branch | `main` |
| Root directory | `server` |
| Build command | `bash build.sh` |
| Deploy command | `npx wrangler deploy` |
| Builds for other branches | off |

The build needs no secret and no access to the database. The Worker creates and updates its own tables when it starts (`src/schema.js`).

## Secrets on the Worker

Set in Cloudflare (the Worker's Settings, Variables and Secrets), never in this repo:

* `SETUP_PHRASE`: typed once by the first parent to claim the portal. Useless after the first phone has joined.
* `VAPID_PRIVATE`: the sender key for alerts. Made once. Replacing it cuts off every phone that has alerts on, until each turns them on again.

## Checking what is live

`GET /api/health` answers `{ ok, fresh, build }`. `build` is the commit that was built.

## Running the tests

`npm test` at the repo root. The server's logic runs against a local stand in for the database.
