# CLAUDE.md
# The Johll Family Portal
# Build contract for Claude Code

Repo: `harmanjohll/johll` (public; its GitHub Actions logs are public too)
Owner: Harman Johll
Status: Phase 1, version 1 built on 30 November 2026: the family's own portal with five shared sections (decision 5.6), deployed to Cloudflare on merge to `main`. Alerts to closed phones are built and not yet proven on a real phone. The public demo on GitHub Pages remains, with an invented week and the family's names only in encrypted form. No AI key.

## 1. Read this file fully before every session

This file is the complete specification for the family portal: what it is for, the principles and ethics that bind it, the architecture, the data model, the phases with their acceptance gates, and the voice of the system. Read all of it before every session. Disagreements with anything here are raised with Harman as a question, never resolved silently.

Companion files:

* `docs/research.md`: the evidence behind the decisions, with sources and a list of facts still unverified.
* `docs/household.md`: the household sheet Harman completes. It replaces guessing about who is served.

## 2. Mission

One portal that runs the family. It holds schedules and reminders, bookings that alert the right people and ripple into other appointments, activities and classes, the small updates that keep everyone posted, and home admin (groceries, chores, maintenance). Each person controls exactly which notifications reach them and how.

Shared calendars are not the goal; the family already has those. The portal is the hub. Other apps are spokes it links out to and takes information in from.

## 3. The thesis

Three findings from the research drive every feature choice.

1. **The gap is the ripple.** Existing products turn a forwarded email into an event and stop. None that we found clearly does clash detection across people, "who is driving", or cascading reschedules. A change to one commitment should show everything it touches, like a perturbation moving through a coupled system.
2. **Adoption is the risk, not features.** Family apps fail in three ways: one parent becomes the data entry clerk; the app goes unopened; the vendor dies and takes the data. Our answers: anyone can capture from anything; notifications come to the person; the family owns the data and can export it plainly.
3. **Tools do not redistribute mental load on their own.** The thinking work of a household (anticipate, identify, decide, monitor) is the hidden labour. The portal should take over anticipating and monitoring, and give every responsibility one clear owner.

## 4. The through line

This is the architecture of the Singapore Primary Science Lab (`harmanjohll/johllygoodlearning`) at family scale:

* **Compass**: what today and this week hold, for each person.
* **Coach**: the nudges, calibrated and never nagging.
* **Mirror**: the honest picture of time, load and connection.

The Science Lab becomes one spoke of the portal.

## 5. Decisions already taken (23 November 2026)

* Bookings are recorded first. Real booking with outside providers by an agent comes later, provider by provider.
* The portal sends its own notifications. For the family WhatsApp group it drafts a message that a person posts with one tap. A bot cannot officially join an existing WhatsApp group; see `docs/research.md`.
* Phones in the family are mixed, iPhone and Android.
* All eight core ideas are in scope, sequenced by phase (section 9).
* Google Calendar remains where event times live. The portal's database holds what Google cannot model.

### 5.1 Decisions taken on 24 November 2026

* The household is four people, known in this repo only by the codes `H`, `K`, `A1` and `A2`. One car; both parents drive. `A2` is 8 with limited phone access: nothing is pushed to her, and her items show on the board.
* Names depend on who is looking and on context. One function, `nameFor` in `app/js/names.js`, chooses between three registers: personal (what the viewer calls that person), family (what everyone uses; the board and the WhatsApp group draft), and formal (the given name; anything sent outside the family). Text that mentions a person carries a token such as `{A2}`, never a name.
* Real names and pet names live only in `app/js/data/names.enc.json`, encrypted. A four digit family code unlocks them on a device, where they stay unlocked until that device is locked.
* The code is never written into this repo: not in code, tests, commit messages or documents.
* Dinner is part of the portal: who cooks, requests to the cook, what is likely in the house, and receipts that fill the pantry.

### 5.2 Decisions taken on 24 November 2026, later the same day

* The portal is to behave like a household assistant: it knows routines and preferences, adapts, reminds and leads. The interface must teach itself; phone layout first, desktop second; typing and voice.
* **One surface.** Home is the front door for everyone: one lead sentence, a short stack of cards that are each one decision with a reason, what is next, and a box to tell or ask. Every other screen stays, one tap away, as something Home draws on. No screen is added to the main navigation without removing one.
* **Three layers, built in this order.**
  1. Rules (done in the prototype): reminders, clashes, escalation, routing, routines. Needs nothing.
  2. Always on: acting when the app is closed. Needs a small server (a free Cloudflare account) and proper sign in. No AI key. Real schedules may enter at this point.
  3. Understanding: free questions, voice notes, school letters, real receipts. Needs an AI key, held on that server and never in the page.
* Until layer 3, the ask box recognises a fixed set of questions and commands by pattern (`app/js/engine/ask.js`). When it does not understand, it says so, shows what it can do, and offers to leave the message in triage for a person. It must never pretend.
* Learning is counting and being told, and it is always visible: the "What I know" screen lists every routine and preference held, with its source and a way to remove it.
* The assistant has no brand name in the app; it speaks as the portal. A name can be chosen later.

### 5.3 Decisions taken on 25 November 2026

After a scan of the best assistants, safety apps and integrations (see `docs/research.md`, sections 9 to 11):

* **Honest labels.** Every connection and safety feature is marked "Works today" or "Waits for the server". A waiting feature is shown as a design to judge, never as if it worked.
* **Connections are per person.** Each person chooses what the portal links to, the direction, and what is shared (full details or busy only). A parent manages a young child's; a parent can see that a teenager has a connection but cannot change it. Today only the calendar file and tap to share work; a calendar feed, notifications, "send to the portal" and two way Google Calendar wait for the server.
* **Safety means helping the family look after itself**, not watching it: a rule based scam check that keeps nothing, a family safe word that is never typed in, arrival check in with no map (the person travelling starts it and chooses who is told, and only if overdue), dated reminders that hold no document numbers, and short "what to do" plans. Medical and emergency details wait for proper sign in.
* **The rules table** (`app/js/engine/policy.js`) is code. Each automation is trusted at one of three levels: suggest; ask, then act; act, then tell. A step up is earned only by repeated acceptance, anyone can pull it back, and anything that leaves the portal or changes a plan can never go above "ask". No model may change this table.
* **Adventures.** Quests the family works through together (a food trail, walks) and places it has been, with ratings from each person. The portal offers the next stop when everyone is free. The published site carries only invented, labelled samples; what the family adds is real family data and is kept on the device only, encrypted, until the server exists.
* **Not to be built:** live location tracking, reading anyone's messages, storing passwords or bank logins, and any AI that sends, pays, books or unlocks without a tap.

### 5.4 Decisions taken on 30 November 2026

* **A trip is a third kind of adventure**, beside quests and places. One object with a life: planned, under way, done. When it ends it becomes an entry on the one family timeline, and its scrapbook is the same object with more pages. Holidays are added one after another in the same way.
* **Doors for adding a trip.** Type it in; or open a sealed family file, for a trip planned elsewhere (a chat, a planner). A file is encrypted with the family key that every signed in family device already holds, so no code is typed. Opening a file always shows a preview and asks; the newer revision is named, and nothing is replaced silently. Any trip can be saved as a sealed file to pass on. Reading forwarded booking emails waits for the server.
* **What a trip never holds:** booking references, PINs, card or document numbers. The check is code (`validateTrip` in `app/js/engine/trips.js`) and runs on every file, whoever made it.
* **Real trips never enter the repo, sealed or not.** Trip files are built outside it. The published site carries invented sample trips only.
* **The portal does not rebuild a planner that already works.** A trip holds the spine (stops, journeys, where we sleep, what is still open) and links out for depth.
* **Trips follow the real date** once the family's own data is showing; the rest of the prototype stays on the sample week until the server exists. Home says so by its "Sample data" mark.
* **Scrapbooks, with data in Google Drive, are the next round.** Each trip gets a folder in a shared family Drive folder (`trip.json` and photos), read and written after a person signs in with Google. Drive sits behind a real sign in, so real trip data may live there; it also gives every phone the same copy, which ends the need for sealed files. Until then a trip holds lines of text, ratings and a link to its photo folder. Whether a static site can do this with no server of ours is to be verified at source first (`docs/research.md`, section 12).

### 5.5 Decisions taken on 30 November 2026, later the same day

* **Phase 1 has begun, with Harman's sign off.** The trigger was a plain need: a notice for the whole family (what, when, where, what to bring, things to note) must reach every phone. Nothing in the browser alone can do that.
* **The server lives in `server/`**: one Worker (`server/src/worker.js`) and a D1 database (`server/schema.sql`). It answers `/api` and serves the app's own files from the same address. Its logic is plain modules with tests that run against a local database stand in (`tests/server.test.js`).
* **Sign in is by personal invite link**, as section 9 says: a link works once and binds one device; tokens are stored only as hashes; only a parent invites; a parent can remove any device. The first phone joins by a setup phrase: a secret Harman invents, typed once into the portal. It is refused for good once any phone has joined, wrong tries are limited to five an hour, and it is never written to a log. (An earlier design printed the first link in a job log; that was withdrawn on finding the repo is public.)
* **Names on the real portal are typed in the app by a parent** and live in the database, never in the repo. The family code and the encrypted names file belong to the public demo only.
* **A notice is a commitment** with people, one named owner, needs (the bring list) and acknowledgements. Posting it counts as having seen it. The reminder plan is code: at once, 7pm the evening before, one hour before, and a chase to the owner three hours before only if someone has not answered.
* **Deploys run from GitHub** (`.github/workflows/deploy.yml`, `server/deploy.sh`) using two repository secrets, the Cloudflare token and the setup phrase, so neither passes through a chat. Because the repo is public, nothing secret, no invite link and no family detail may ever be printed by a job. The job does nothing until the secret exists.
* **Two sites from now on.** GitHub Pages stays the public demo with invented data. The Worker's address is the real portal, and real family data lives only there, behind sign in. The app asks `/api/health` on load: no answer means the demo, and nothing changes there.
* **On the real portal, a phone is one person.** The viewer switch gives way to "People and phones". Notices are real and sit at the top of Home, marked "Real, shared"; the week, dinner and the rest remain the invented sample and stay marked as such until they move to the server.
* **Built:** the server core, the app's sign in by link, the notice form and cards (`app/js/views/notice.js`), and people and phones (`app/js/views/people.js`). Checked against a local stand in for the server, never yet on Cloudflare or a real phone.
* **Not yet built:** notifications when the app is closed (web push and the minute job). Until then a notice is seen when the portal is opened, and the app refreshes each minute while open.
* **Tuesday** (Harman's personal assistant) was surveyed: it has no way to reach a phone, so nothing there replaces this work. To reuse later: its Google Cloud project, with a separate sign in client limited to Drive and Calendar. Once the portal can notify phones, Tuesday may send through the portal. The two do not share a server, a key or a sign in.

### 5.7 Decisions taken on 30 November 2026: how the portal is deployed

* **GitHub Actions is disabled for Harman's whole GitHub account** (the banner on the Actions tab says so; only GitHub Support can reverse it). `.github/workflows/deploy.yml` is kept but dormant.
* **First deploys ran from a Claude Code session**, with the Cloudflare token saved as a network secret on Harman's own environment and never shown in chat. This is a stopgap.
* **The lasting arrangement:** Cloudflare builds from the repository and deploys on every change to `main` (the `portal` Worker's Settings, Builds; the exact settings are in `server/README.md`). The build is `server/build.sh`: it packs the app's files and touches no secret and no database. Once this is proven, the stopgap token is deleted.
* **The Worker looks after its own tables** (`server/src/schema.js`): on start it checks a version marker and creates what is missing. No outside tool needs database access to deploy. To change the tables, add statements and raise `VERSION`.
* **`GET /api/health` reports the build id**, so a deploy can be confirmed from outside.
* **The Worker carries the app's own files inside itself** (`server/gen-static.mjs` packs them at deploy time; `server/src/static.js` serves them). Cloudflare's separate file upload could not be used from the session, and one upload that carries everything is simpler everywhere. The demo's sealed names file is left out of the pack.
* **The portal's address:** `https://portal.harmanjohll-fb7.workers.dev`. The database id is in `server/wrangler.toml`; it is not a secret.
* **The setup phrase is set by Harman in Cloudflare's dashboard** (the Worker's Variables and Secrets), never by a script that could show it.

### 5.8 Decisions taken on 30 November 2026: the portal is the family's planner

Harman asked to use the portal as the planner for trips, with photos. This replaces the line in 5.4 that a trip holds only the spine and links out for depth.

* **A trip holds its plan.** `trip.plan` is a list of things to do; each sits on a day, or on no day yet (an idea). The time is a clock time, a part of the day, or empty. Anyone in the family adds, changes, moves or removes an item (`dayOf`, `planOn`, `ideasOf` in `app/js/engine/trips.js`; the planner in `app/js/views/trip.js`).
* **Day by day** shows each day in order, journeys and plans together, with where the family sleeps. **Ideas** holds places and things not yet given a day.
* **The trip is one tap from anywhere.** On Home the current trip comes first: today's plan while away, the first day's plan beforehand, and "Open the plan". The Calendar shows what a trip holds on each of its days, in the local time of the place, without copying it.
* **Photos live in the portal's own database** (`server/src/photos.js`, table `photos`), not in Google Drive. The phone shrinks each picture to two sizes before sending; only signed in family members can see them; a removed picture is wiped. A trip holds up to 400. Originals stay on the phone. Drive is no longer needed for scrapbooks; it may return later as a place for full size originals.
* **Not rebuilt from the old planner:** the budget tracker and the automatic scheduler that arranged activities into slots. The plan it produced was carried over as plain items.

### 5.6 Decisions taken on 30 November 2026: the reset

Harman called a halt: the project had become too complicated. The definition he confirmed:

* **The app is a family portal, private to the four of them.** Each person signs in on their own phone. Everything in it is shared.
* **Version 1 has five sections and nothing else:** Notices (tell the family; each person taps "Got it"), Calendar (the family's real week), Trips (shared, with the scrapbook), Adventures (shared quests and ratings), Favourites (each person's favourite things).
* **Everything else already built** (dinner, rota, the simulator, safety, connections, the sample week) stays in the public demo and is hidden on the real portal until asked for. Nothing is deleted.
* **Build order:** close the security hole; show only the five sections on the real portal; shared trips and adventures; calendar; favourites; alerts to closed phones last.
* **It is switched on after the family's December trip**, not before. Nothing is merged or deployed without Harman.
* **No Google link and no AI in version 1.** Considered and set aside for now: a Google Family calendar as the messenger, Notion as a ready made alternative. Notion remains the honest fallback if looking after software proves unwelcome.
* **Built on 30 November 2026, on the branch, not yet deployed:** all five sections. Shared documents on the server (`server/src/docs.js`: trips, quests, places, favourites; a save from an older revision is refused and answered with the other copy, and the app then shows theirs and asks for the change again). Real calendar entries (`listWeek`, `updateEvent` in `server/src/notices.js`; `app/js/engine/cal.js`; `app/js/views/calendar.js`) with double bookings named. Favourites (`app/js/views/favourites.js`): each person keeps their own; a parent keeps the list for the child with no phone. Home on the real portal (`app/js/views/live-home.js`). The real portal's navigation is Home, Calendar, Adventures, Favourites; the demo's other screens cannot be reached there.
* **Alerts to closed phones are built but unproven** (`server/src/push.js`, `sw.js`, the minute job in `server/wrangler.toml`): standard web push written against the platform's own cryptography, with the sender key made once by the deploy script and kept as a secret. Each phone turns alerts on under People and phones. Proven only by round trip tests here; real delivery needs the deployed portal and a real phone, and iPhone needs the portal on the home screen first.
* **Checked how:** 95 unit tests; three browser phones against a local stand in for the server, through every section, with accessibility checks in light and dark. Never yet on Cloudflare or a real phone.
* **Harman builds to understand.** Process and product both matter; explanations should make the machinery clear, in plain words.

## 6. Principles

* **Code decides, the model words.** Clash detection, routing and scheduling are deterministic code. The language model reads messages and phrases proposals; it never decides a clash and never acts alone.
* **Confirm before commit.** Anything extracted by the model, and any move or cancellation, is a proposal until a person taps to confirm.
* **Sender states intent, receiver decides delivery.** Notification contracts belong to the person receiving.
* **One owner per responsibility.** Ownership includes the noticing, not only the doing.
* **Spine first, spokes one at a time.** The portal must not become a super app that does everything badly.
* **Swappable channels.** Notification channels sit behind one layer so that a channel can be added or replaced without redesign.
* **Honest about limits.** If a fact is unverified or an integration is not possible, say so; do not invent.
* **The app drives.** A person should never have to go looking. What needs them comes to Home as a card, and every card says why it is there. A child's Home is their day in a few plain lines, with nothing to manage.

### 6.1 The coordination grammar (added 23 November 2026)

Eight rules drawn from tools that coordinate real operations: on call rotas, sports team apps, shift scheduling, hospital handoffs, kitchen displays and delivery dispatch. Every feature should obey them.

1. One named owner, with an end time. Covers are overrides, not edits.
2. Silence escalates. Every alert that matters has an acknowledgement deadline, then a named next person.
3. Severity decides the channel. Low urgency goes to the board and never escalates.
4. Changes are proposals. Swaps need acceptance; an expired proposal means no change.
5. Handoffs follow a structure and end in a read back.
6. One ambient board, ageing by colour, answers "what is happening" without a notification.
7. Notify on change, once. Chase only those who have not answered.
8. Privacy has graded levels, and every override is visible to the person watched.

Every notification states its reason ("Why: you follow Leo"), so nobody has to guess why they were told.

### 6.2 Patterns the portal must not contain

Streaks, points or badges, presence dots, read receipts for children, and schedulers that hide their reasons.

## 7. Ethics and protect list

### 7.1 Never acceptable
* Surveillance. Location and status sharing are opt in per person and off by default. Every person, children included, can see what the system holds about them.
* Dark patterns: no fake urgency, no guilt, no streak anxiety.
* Gamified chore rewards for children. The motivation research suggests rewards crowd out a child's own drive.
* Sending family data to any model tier that trains on it. Paid tiers only.
* Acting on a person's behalf (sending, booking, paying, cancelling) without that person's confirmation.

### 7.2 Data rules
* Data minimisation: first names, no identity numbers. Raw photos and voice recordings are deleted after extraction.
* Secrets live in the hosting platform's secret store or repository secrets, never in the repo and never in chat.
* Plain exports (calendar files, spreadsheets) must always work, so the data outlives the system.
* Every change to a commitment is written to an audit log.
* **The name lock is a diary lock, not a safe.** The site is public, so the encrypted names file is public, and a four digit code has only 10,000 possibilities. It keeps names from search engines and casual visitors; it would not stop someone determined. It therefore guards names and pet names only. Real schedules, venues, school details or anything about health must not enter the repo until the portal sits behind a proper sign in (Phase 1).

### 7.3 Distress
If anything a family member writes suggests distress, the system does not diagnose. It responds once, briefly, suggests speaking to a trusted adult, and does not escalate to others without that person knowing.

## 8. Architecture

### 8.1 Stack
* **Portal**: an installable web app, opened from the home screen on iPhone and Android. Vanilla HTML, CSS and JavaScript. No framework and no build step unless unavoidable. The same shell provides a kitchen display mode.
* **Backend**: one Cloudflare Worker in JavaScript, a D1 database, a scheduled job every minute for reminders, and web push to each installed device.
* **Calendar**: Google Calendar, synchronised by polling with sync tokens. Do not build on watch channels.
* **Intelligence**: a Claude Haiku class model called through a small typed tool set: create a commitment, move a commitment, find conflicts, create a task, add a list item, assign, remind, ask for clarification. Every tool call is validated against a schema.
* **Channel layer**: web push first; tap to share for WhatsApp; official WhatsApp direct messages may be added later behind the same layer.

### 8.2 Data model (D1 tables)
* `members`: person, role, whether they drive, quiet hours.
* `devices`: installed devices and their push subscriptions.
* `commitments`: events and bookings, fixed or flexible, with owner and status, linked to a Google event where one exists.
* `commitment_people`: who attends, who drives, who must be told.
* `needs`: what a commitment requires (driver, kit, payment, consent form).
* `resources`: shared things with limited capacity (the car, the helper's hours).
* `tasks`: follow up work with one assignee, optionally born from a commitment.
* `reminders`: target, due time, status, attempts, escalation target, send key.
* `notification_rules` and `follows`: each person's contracts and what they follow.
* `activities` and `terms`: classes as seasons, with fees, kit, contacts, attendance and renewal dates.
* `playbooks`: rules by commitment type that generate needs and tasks.
* `pending_actions`: proposals awaiting a tap to confirm, with expiry.
* `status_updates`: one tap updates and who they affect.
* `captures`: things forwarded or snapped, before and after extraction.
* `lists`: groceries, chores, maintenance.
* `facts`: household memory.
* `audit_log` and `sync_state`.

Store times in UTC with the zone `Asia/Singapore`.

### 8.3 Notification contracts
Four tiers, from quietest to loudest:

1. **Ambient**: appears on the board only.
2. **Digest**: gathered into a batch, about three times a day.
3. **Nudge**: a notification to the person.
4. **Interrupt**: a notification that repeats and escalates to a named person if unacknowledged.

A person follows another person or an activity at a chosen tier. Quiet hours defer everything below interrupt.

### 8.4 Reminder engine
* Poll every minute for due reminders; do not schedule one alarm per reminder.
* Sends are idempotent: mark as sending with a send key in the same update, then mark as sent.
* Retries use backoff. Snooze rewrites the due time. Escalation goes to the named person after a set wait.

## 9. Phased delivery

Each phase ends with a gate. Do not start the next phase until Harman signs off in writing.

### Phase 0: the contract
Write this file, `docs/research.md` and `docs/household.md`.

A clickable prototype is part of Phase 0, so the contract can be judged by using it. It lives at the repo root (`index.html`, `app/`) and runs entirely in the browser. Because the site is published publicly, every time, venue and event in it is invented, and the only real family data it holds is the encrypted names file described in 5.1 and 7.2. Its coordination logic in `app/js/engine/` is written as pure functions with tests (`npm test`) and is intended to be kept for Phases 1 and 2. Its look is a starting point, set by tokens in `app/css/tokens.css`.

**Gate.** Harman approves the contract and completes the household sheet.

### Phase 1: the spine (graph and notification contracts)
* Worker and database schema; sign in by personal invite link bound to a device.
* Installable portal shell; a Today view per person; manual entry of commitments with people and needs.
* Notification contracts as in 8.3.
* Reminder engine as in 8.4.
* Tap to share: draft a WhatsApp message and open the share sheet.
* Read from Google Calendar so existing events appear.

**Gate.** One iPhone and one Android phone receive correctly tiered notifications. A commitment entered by one person reaches only those whose rules say it should.

### Phase 2: cascades and forecast
* Playbooks: a commitment type implies needs and follow up tasks.
* Deterministic clash detection per person and per resource; a ripple preview; proposals stored as pending actions and applied only on confirmation; write back to Google Calendar.
* The week ahead pressure map (red days) and a what if mode.

**Gate.** "Dentist moved to Thursday 4pm" produces the correct clashes, proposals, tasks and notifications, and nothing changes before confirmation.

### Phase 3: capture, seasons and home admin
* Universal capture: typed text, a photo or screenshot, a voice note, a forwarded email. The model extracts; the person confirms.
* Activities as seasons.
* Groceries, chores, and maintenance with need based recurrence; document and expiry tracking; household memory.
* Dinner and pantry for real: reading forwarded FairPrice and RedMart order emails and photos of paper receipts with the model, confirmed by a person before the pantry changes. The pantry always says "likely", because a receipt shows what came in and never what was eaten.

**Gate.** A Parents Gateway screenshot and a forwarded booking email each become a correct, confirmed commitment. At this gate, raise the parked second brain idea (section 11) with Harman.

### Phase 4: status and spokes
* One tap status, sent only to those affected.
* A launchpad of deep links to Parents Gateway, HealthHub, condo booking and grocery apps.
* Kitchen display mode.
* The Science Lab spoke: study sessions proposed in real free windows.

**Gate.** A status update reaches only the affected people; the display mode runs unattended for a week.

### Phase 5: mirror and agents
* The connection ledger (family time and one to one time) and the planning load view.
* Negotiating agents that propose swaps for human approval.
* Exploration of bookings made by an agent.

**Gate.** Defined with Harman when Phase 4 closes.

## 10. Voice

* **Nudges**: brief, specific, calm. State what, when and who. Never nag; never guilt.
* **Proposals**: say what would change and what it touches, then ask. "Move the dentist to Thursday 4pm? It clashes with football."
* **Mirror**: neutral and factual. No cheerleading, no doom.
* In all system text: no hyphens or dashes of any kind; use commas, semicolons and colons. No emoji in system speech.

## 11. Parked ideas

* **A Johll second brain for the whole family** (raised 23 November 2026). Harman has a personal knowledge core tied to the `Tuesday` repo. The idea is a shared one for all Johlls, possibly a layer per person plus a family layer. The natural seed is the household memory built in Phase 3. Open questions: what is private per person and what is shared, and how it relates to `Tuesday`. Raise again at the Phase 3 gate.
* Official WhatsApp direct messages for the few alerts that must not be missed.

## 12. Conventions

* One feature branch per phase. A pull request per phase only when Harman asks for one; its body lists the gate items as checkboxes.
* Commit messages in the imperative mood with a short subject.
* `main` stays deployable at all times.
* Tests: unit tests for clash detection, notification routing and reminder idempotency, since these pure functions are the heart of the system. Scenario tests for each phase gate. Browser checks at 390px and 768px, with keyboard navigation and contrast.

## 13. What Harman must provide

* A Cloudflare account and an access token for deployment, stored as a secret.
* A model provider key, needed from Phase 3.
* The completed household sheet.
* Access to the blocked documentation sites from the build environment, so the unverified facts in `docs/research.md` can be checked at source.

*Last updated: 30 November 2026*
*Author: Harman Johll, with Claude (Anthropic)*
