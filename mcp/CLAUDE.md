# CLAUDE.md — mcp

Remote MCP server for Thrive, Hive and Forage on Cloudflare Workers: one Worker,
GitHub sign-in limited to the owner, so the apps' tools are reachable from the
phone, the desktop app and Claude Code. The plan and its split are in
[luketmoss/keel#367](https://github.com/luketmoss/keel/issues/367).

**Stack:** worker. The authoritative conventions for this project are in
`.claude/skills/stack-worker/SKILL.md` — read it before writing code here.

Workspace rules live in the root `CLAUDE.md` and `CONVENTIONS.md`. This file
covers only what is specific to mcp.

## Layout

```
mcp/
├── wrangler.toml
├── .dev.vars.example   # every secret the Worker reads
├── src/
│   ├── index.ts        # one resource server per MCP endpoint, and routing
│   ├── oauth.ts        # the authorization server and its list of resources
│   ├── auth.ts         # /authorize, /callback, /health: consent, GitHub sign-in
│   ├── allow.ts        # the one-GitHub-user-ID gate
│   ├── github.ts       # GitHub OAuth calls and PKCE helpers
│   ├── hive/           # /hive/mcp and /hive/write/mcp: api.ts (Apps Script client), tools.ts, index.ts
│   ├── thrive/         # /thrive/mcp and /thrive/write/mcp: the ported Thrive modules (JS) + index.ts
│   ├── forage/         # /forage/mcp and /forage/write/mcp (#713): api.ts, tools.ts, index.ts
│   ├── mode.js         # read vs write: the reminder line and the endpoints' instructions
│   ├── budget.js       # the write ceilings as plain functions (window logic, wording, vars)
│   ├── budget-do.ts    # WriteBudget, the hourly counter's Durable Object
│   ├── undo-format.js  # the wording of thrive_undo, hive_undo and forage_undo's lists
│   ├── call-context.js # state that belongs to one tool call (AsyncLocalStorage)
│   ├── consent.ts      # consent and message pages
│   ├── config.ts       # the Worker's public URL and resource URLs
│   └── env.ts          # the Env interface: every binding
├── test/               # `cloudflare:workers` stand-in; fixtures/ holds the retired
│                       # stdio servers' tool lists the ports are diffed against
├── docs/               # thrive-tools.md and forage-tools.md (references), thrive-agent-brief.md
└── docs/design/        # UX artifacts, one file per issue
```

## Sign-in

The Worker is its own OAuth authorization server (`@cloudflare/workers-oauth-provider`,
state in the `OAUTH_KV` namespace) and signs people in with GitHub. Only the
GitHub numeric user ID in the `ALLOWED_GITHUB_ID` secret gets a token; anyone
else sees "Not authorised" and no grant exists. The GitHub access token is used
once to read the user's ID and login, and is never stored.

Setup for a fresh account, once:

1. Create a GitHub OAuth app. Callback URL: `<PUBLIC_URL>/callback`. Put its
   client ID in `wrangler.toml` (`GITHUB_CLIENT_ID`).
2. `npx wrangler secret put GITHUB_CLIENT_SECRET` and
   `npx wrangler secret put ALLOWED_GITHUB_ID`.
3. In claude.ai, add one custom connector per endpoint (the six below).

Each endpoint is its own OAuth resource, so a token issued for one is refused at
the others.

Several Claude accounts (personal and work) can be signed in at once. They all
reach the Worker as the same client, claude.ai's, with the same GitHub user, so
the provider's default of revoking that user's earlier grants on a new sign-in
signed each account out of the other. `callback` passes
`revokeExistingGrants: false`; a grant left behind by a reconnect expires on the
provider's 30-day refresh-token lifetime. To add an endpoint: a folder like `src/hive/`, an entry in
`resources` in `src/index.ts`, and its URL in `resources` of the authorization
server (`src/oauth.ts`) and `src/config.ts`. `src/index.tokens.test.ts` mints a real token for each
endpoint and checks it is refused at every other: add the new path to its list.

## The six connectors (#409, #713)

Each app has a read connector and a write connector. Their tool lists are
disjoint and together are exactly the app's tools.

| Connector | URL | Serves | Normal state |
|---|---|---|---|
| `Thrive` | `<PUBLIC_URL>/thrive/mcp` | the 15 read tools | on |
| `Thrive (write)` | `<PUBLIC_URL>/thrive/write/mcp` | the 21 write tools | **off** |
| `Hive` | `<PUBLIC_URL>/hive/mcp` | the 4 read tools | on |
| `Hive (write)` | `<PUBLIC_URL>/hive/write/mcp` | the 5 write tools | **off** |
| `Forage` | `<PUBLIC_URL>/forage/mcp` | the 12 read tools | on |
| `Forage (write)` | `<PUBLIC_URL>/forage/write/mcp` | the 32 write tools | **off** |

**The write connectors are off unless you are writing.** claude.ai remembers the
toggle across chats, so turning `Thrive (write)` on to log a session leaves it on
in every later chat until you turn it off. Finish a writing session by switching
it off. The reminder at the end of every write is there to make forgetting
visible.

Why two endpoints: the Worker cannot see a conversation (both endpoints are
stateless and a token is per connector, not per chat), so the only per-chat
switch there is lives in claude.ai's "Search and tools". The split makes that
switch the write gate. Nothing the Worker does stops a write once the write
connector is on; the reminder and the endpoints' `instructions` only make that
state visible. Wording and edge cases:
[`docs/design/409-read-write-connectors.md`](docs/design/409-read-write-connectors.md).

- **Which tool is on which endpoint** is `READ_ONLY` in `src/thrive/tools.js`,
  `HIVE_READ_TOOLS` in `src/hive/tools.ts` and `FORAGE_READ_TOOLS` in
  `src/forage/tools.ts`; every other tool is a write tool.
  A new tool lands on the write endpoint unless it is added to those sets.
- **A successful write's result ends with** `— <App> (write) is on. Turn it off
  in Search and tools when you've finished writing.` A dry run, a refusal and a
  failed write do not carry it. "Wrote" is recorded where the request is sent
  (`markWrote()` in each app's `apiWrite`), per tool call.
- **After the deploy that ships this,** disconnect and reconnect `Thrive` and
  `Hive` once, so claude.ai drops their cached write tools.
- **Claude Code.** Not yet checked: whether a Claude Code session started in
  this repo lists the claude.ai write connectors while they are switched off in
  claude.ai. If it does, disable them in that session with `/mcp`. Record what
  was found here.

## Write limits (#410)

Two ceilings, both enforced in the Worker, both per app. Their values are `[vars]`
in `wrangler.toml`; changing one is a one-line deploy. A missing or malformed
value falls back to the default, never to "unlimited" (`parseLimits` in
`src/budget.js`).

| What | Var | Default | When it is hit |
|---|---|---|---|
| Rows in one call (Thrive's bulk tools) | `MAX_ROWS_PER_CALL` | 200 | The call is previewed, nothing written: `CAP — nothing written. This would write N rows, over the 200-row limit for one call.`, then the summary a success would give, then `Call again with confirm: true to write them.` |
| Write calls per rolling 60 minutes | `MAX_WRITES_PER_HOUR` | 120 | Every write tool for that app is refused until the window moves on: `Write limit reached for Thrive: 120 writes in the last hour. Writing resumes at HH:MM (America/Denver). Reads still work.` |
| Rows per rolling 60 minutes | `MAX_ROWS_PER_HOUR` | 600 | The same refusal, naming rows |

- **Per-call ceiling.** `thrive_schedule_workout`, `thrive_schedule_week`,
  `thrive_update_sets` and `thrive_create_template` count the rows they are about
  to write from the plan they already validated, and gain an optional `confirm`
  that does nothing at or under the ceiling. The destructive tools keep their own
  dry runs. Hive writes touch one row each, so Hive has no per-call path.
  `forage_import_recipe` counts the recipe, its lines and its steps from its own
  dry run, and takes the same `confirm` (#713).
- **Hourly budget.** The Worker cannot see sessions, so it is per app over an
  hour, not per session: a runaway loop lives inside one hour, and two sessions
  writing at once share the budget. There is **no `confirm` past it**, because a
  loop can send `confirm` as easily as anything else. Reads are never limited.
  A tool call is one write against it however many requests it sends, counted
  at its first request: a write whose request then fails still counts (it may
  have landed), a call refused before any request does not, and neither does a
  cap preview or `previewSetUpdates`.
- **Where the count lives.** One Durable Object per app (`WriteBudget`, binding
  `WRITE_BUDGET`, instance names `thrive`, `hive` and `forage`), holding only
  timestamps and row counts, never arguments or values. KV was rejected: it is
  eventually consistent and takes one write per second per key, so a fast loop
  would slip past it. A write endpoint with no `WRITE_BUDGET` binding answers 503
  rather than run unlimited.
- **Undo** (#412), when it lands, counts as a write like any other.

## Undo (#412)

`thrive_undo` and `hive_undo` are write tools: they are served only on the write
endpoints, count against the write limits above, and carry the reminder on a
successful undo. They are thin: the apps hold the record and do the reverting
(`getChangeLog` and `undoCall` in Thrive's Apps Script, `getAuditLog` and
`undoCall` in Hive's, #434 and #457).

- **Every write request carries `call_id`.** The Worker mints one id per tool
  call (`crypto.randomUUID()`, in `call-context.js` with the rest of the call's
  state, never in a module variable) and sends it on every write request that
  call makes, so `thrive_schedule_week`'s `appendSets` chunks and each
  `createWorkout` are one undoable unit. Reads and `previewSetUpdates` carry none.
  An undo keeps its own `call_id`: a payload that already names one (`undoCall`'s,
  the call to revert) is sent as it is, not stamped with the undo's id (#742).
- `thrive_undo {}` / `hive_undo {}` list the last 20 MCP calls, newest first:
  `<call_id> · <YYYY-MM-DD HH:MM America/Denver> · <actions> · <n> rows`.
- `{ call_id }` is a dry run, `{ call_id, confirm: true }` reverts. If any row
  has changed since the call, the app refuses the whole call and the tool says
  `Nothing undone —` and lists every changed row. The dry run is not a write and
  is not counted; a confirmed undo counts as one write of as many rows as the
  dry run reported.
- An undo that fails in transit is sent once, says it may or may not have
  applied, and points at the list.
- **The tools need the apps deployed first.** They call actions the Apps Script
  projects only have after the owner deploys #434 (Thrive) and #457 (Hive), and
  every write now sends `call_id`, which Thrive's `upsertJournal` rejects as an
  unknown field until #434 is deployed. Deploy the Apps Script first, then this.
- Both are `destructiveHint` tools: reverting is a write that can itself destroy
  later work. They join the list under "Approving the destructive tools" below.

## Hive

`/hive/mcp` and `/hive/write/mcp` serve the 9 Hive tools between them, ported from the stdio server (retired in
#372) and diffed against the tool list recorded from it
(`test/fixtures/hive-stdio-tools.json`, a frozen contract: change a tool on
purpose, then update the fixture by hand). Secrets:
`HIVE_API_URL` and `HIVE_API_KEY`, where the key is Hive's MCP-only
`MCP_API_KEY`, never its `API_KEY`. Hive items have no owner here (#647): the tools
neither take nor show one. Errors reaching Hive come back as tool errors with the key and
URL scrubbed. `hive_update_item` accepts `completed_at` and forwards it untouched; the rule
(a date or zoned timestamp, only in a terminal column, not more than 24 h ahead) is Apps Script's
(#458), and `hive_get_item` / `hive_list_items` / the update reply show an item's completed date.
The Apps Script must be redeployed before the Worker that sends it: an old script ignores the
field and still answers success.

`hive_update_item` also takes `board` to move an item to another board. Apps Script judges the status against the
target board, refuses a status the target lacks, moves the sub-tasks with their parent, and refuses to move a
sub-task alone. Same ordering: redeploy the Apps Script first.

`hive_delete_item` (#725) deletes an item and its sub-tasks through Apps Script's `deleteItem` (#244), which
dry-runs by default and wants the dry run's token back on `confirm: true`; a cascade that changed since the
preview is refused with a fresh one. The agent carries the token, so what is deleted is what it was shown. A
confirmed delete counts as one write of as many rows as the cascade, and `hive_undo` brings the items back.
No Apps Script deploy: `deleteItem` and its Audit Log rows have been live since #244 and #457.

## Board

Project option: `mcp`. Filter the board by it to see only this project's work.

## Testing

Not human-gated. `/test` runs `npm run typecheck`, `npm test` and
`npm run build`. Criteria about the deployed Worker, the claude.ai connector or
the phone app are verified by hand against the deployed Worker and recorded in
the PR; the stack skill says how.

## Deploying

The Worker is named `keel-mcp` (`wrangler.toml`). Its public URL, `PUBLIC_URL`
in `src/config.ts`, is the custom domain `https://keel-mcp.luketmoss.com`, not
`keel-mcp.luketmossbot.workers.dev`: some networks (a work laptop's) refuse
`*.workers.dev` with `ERR_SSL_VERSION_OR_CIPHER_MISMATCH`, and the OAuth sign-in
runs in the browser, so that network must reach the Worker. The folder and board
option stay `mcp`.

- **The domain is attached in the dashboard**, not in `wrangler.toml`:
  `luketmoss.com` is a zone in the `luketmossbot` Cloudflare account (DNS moved
  from Namecheap; Namecheap stays the registrar), and `keel-mcp.luketmoss.com` is
  a Custom Domain under keel-mcp → Domains. A deploy whose config names no routes
  leaves it alone, and declaring it would make every deploy need zone
  permissions on `CLOUDFLARE_API_TOKEN`.
- **`workers.dev` still answers**, but nothing should use it: the OAuth issuer
  and every resource URL are `PUBLIC_URL`, so a connector added at the old host
  fails sign-in.
- **Changing `PUBLIC_URL`** changes the issuer and every resource, so every
  existing grant stops working. In the same step, change the GitHub OAuth app's
  callback URL to `<PUBLIC_URL>/callback` (it allows one), then remove and re-add
  all six connectors in every claude.ai account that uses them.

Merge to `main` deploys, once the `CLOUDFLARE_API_TOKEN` repository secret
exists; until then the deploy job skips with a notice. Worker secrets are set
with `npx wrangler secret put`, never committed.

A pull request here merges unattended like any other (#745): `/ship` merges
it, then reports the `mcp.yml` run's `deploy` job, and a failed deploy is
reported, not reverted. What stands in for a person reading it is `/review`,
which blocks a change to the safety model — a tool moved onto a read connector,
a tool dropped from §Approving the destructive tools or its confirm step
removed, a change to authentication or error scrubbing — unless an acceptance
criterion asks for exactly that (`CONVENTIONS.md` §7. Code Review). An Apps
Script change the Worker depends on is deployed by `/ship` before that merge.

## Thrive

`/thrive/mcp` and `/thrive/write/mcp` serve the 36 Thrive tools between them, ported from the stdio server
(retired in #372) and diffed against the tool list recorded from it
(`test/fixtures/thrive-stdio-tools.json`, frozen the same way). The tool
reference and the agent brief are in `docs/thrive-tools.md` and
`docs/thrive-agent-brief.md`. The ported modules in `src/thrive/`
are plain JS with their original `node:test` suites (`npm run test:node`); only
`tools.test.js` changed, to build the server in-process instead of spawning it.
Secrets: `THRIVE_API_URL` and `THRIVE_API_KEY`, the MCP-only `MCP_API_KEY`, never
Thrive's `API_KEY` (the syncs hold that one).

Changes from the stdio server, all forced by running on a Worker:

- **Home time.** Relative dates (`today`, `+3d`) and a new workout's default time
  use America/Denver, the zone `domain.js` already treats as home. A Worker's
  clock is UTC, so reading local time would make every evening's "today" tomorrow.
- **A failed write says it may or may not have landed.** Writes are still sent
  once and never retried.
- The API URL and key come from `configureApi()` per request, not `process.env`.

A Thrive `apps-script/` change that alters a response shape also needs a matching
change here.

**Rest times (#583).** The scheduling and template tools take a `rest` parameter
(section, `rest_s`, `switch_s`), and `thrive_set_workout_rest` changes a planned or
active workout's. The Worker only checks and words it: the Apps Script API resolves
every set's `rest_target_s` (`resolveRestTargets`), from `rest_plans` on `appendSets`
when scheduling and through `setWorkoutRest` for a planned workout. Both need the
Apps Script deploy that ships them first; until then `rest_plans` is ignored and
`setWorkoutRest` is an unknown action. The rules are in `docs/thrive-tools.md`.

**Drinks (#522, #595).** `thrive_drinks` reads Thrive Sip's log through
`getDrinks`, each entry with its id, and `thrive_daily_summary` shows the summary's `water_ml`,
`coffee_cups` (#562), `alcohol_drinks` and `unwind_mg` (#592), with the day's water by noon and its longest
daytime water gap (`water_by_noon_ml`, `water_gap_max_s`, #827). Each entry is narrated by its own kind
(water, coffee, alcohol, or unwind in mg); a kind the Worker does not know is said by its raw kind and
amount, never as alcohol. Three write tools correct the log on any day:
`thrive_log_drink` (`logDrink`, one request per entry with a Worker-minted UUID and
`source: 'mcp'`, all under one `call_id`), `thrive_update_drink` (`updateDrinkAmount`,
water only, and `updateDrinkTime`) and `thrive_delete_drink` (`deleteDrink`, dry-run until
`confirm: true`). They find a drink by id in `getDrinks` over the last 400 days. The
API's change log records all four actions on the Drinks tab, so `thrive_undo` reverts
them. Moving a drink to another day is deliberately not a tool: delete and re-log.
**Deploy the Apps Script first**: until then `logDrink` refuses `source: 'mcp'` and the
drink writes are not logged for undo. `thrive_log_drink` takes `unwind` at 5 mg an entry (#592); an
API from before #590's deploy refuses it, and the tool passes that refusal on.

**Trail history (#691).** `thrive_trail_history` (read) answers when a trail was last visited and how
each pass compared with the time before, from the one `getWorkouts` request and each row's `trails`
(Workouts!AD, #688). It needs #688's migration and Apps Script deploy first: until then no row carries
`trails` and the tool says the API has not been updated. A blank `trails` on a tracked activity means
not tagged yet, never "not on this trail", so the answer counts those activities instead of saying no.
The grouping and like-for-like rules are a copy of the app's (`src/thrive/trails.js`, from
`thrive/frontend/src/trails/`), held in step by `test/fixtures/trails-rules-golden.json`, which both
sides' tests read; `mcp.yml` also runs on a change to the app's copy. A rule change edits the fixture
and both copies in one pull request, so `/review` reads both halves.

**Ride workouts and FTP (#774).** Thrive Spin's library and FTP, through #765's API actions, in seven tools: `thrive_list_ride_workouts`,
`thrive_get_ride_workout` and `thrive_ftp` (read), and `thrive_create_ride_workout`, `thrive_update_ride_workout`,
`thrive_delete_ride_workout` and `thrive_add_ftp` (write). The Worker holds no row mapping: `getRideWorkouts`, `saveRideWorkout`,
`deleteRideWorkout`, `getFtp` and `addFtp` are in `api.js`, and the steps rules and the wording are `ride-workouts.js`. Steps are
structured input (the v1 object or the bare list of blocks), checked here before any request so a mistake is named by position
("block 2, step 1: pct 301 is over 300"); the Worker never sends `duration_s` or a timestamp, and the API re-checks and stays the
authority. `thrive/apps-script/src/ride-workouts.js` is the rules' other copy, pinned by `test/fixtures/ride-steps-golden.json`, which
`ride-workouts.test.js` reads: a rule change edits both and the fixture. Create is not dry-run (it adds a row); update (the whole step
list is replaced, never patched) and delete are, and both carry `destructiveHint`. `thrive_add_ftp` is **`manual` only**: it has no
`source` or `ride_id` input, since a `ramp_test` row must name a ride only Spin recorded. It is dry-run by default, shows the current
FTP beside the new one, and refuses a future date and a value equal to the current FTP. All four writes are in the API's change log
(`RideWorkouts`, `FtpHistory`), so `thrive_undo` reverts them, and a confirmed one is one write of one row against the limits. Steps ride
in the URL like every write, so a workout over 5000 encoded characters is refused here, not truncated in transit. An update to an id not
in the library is refused (the API would add a row). An API from before #765's deploy answers the actions as unknown, and the tools
say its Apps Script needs the update. **Ordering:** #765's Apps Script (deployed as version 48) first, then this Worker. Reference:
`docs/thrive-tools.md` and `docs/thrive-agent-brief.md`.

## Forage

`/forage/mcp` and `/forage/write/mcp` (#713) serve Forage's tools: `forage_status`, `forage_search_foods`,
`forage_get_food`, `forage_search_recipes`, `forage_get_recipe`, `forage_cook_history`, `forage_list_plan`,
`forage_get_trip`, `forage_food_log`, `forage_list_usuals`, `forage_get_usual` and `forage_list_combos` (read),
and `forage_import_recipe`, `forage_add_food`, `forage_update_food`, `forage_delete_food`, `forage_update_recipe`,
`forage_log_cook`, `forage_rate_cook`, `forage_delete_recipe`, `forage_plan_meal`, `forage_move_meal`,
`forage_remove_meal`, `forage_plan_week`, `forage_start_trip`, `forage_set_trip_item`, `forage_close_trip`,
`forage_discard_trip`, `forage_add_to_trip`, `forage_remove_from_trip`, `forage_set_walkthrough`,
`forage_delete_walkthrough`, `forage_log_food`, `forage_log_estimate`, `forage_update_log`, `forage_delete_log`, `forage_save_usual`, `forage_delete_usual`, `forage_log_usual`, `forage_log_group`, `forage_log_meal`, `forage_copy_meal`, `forage_group_log`, `forage_hide_combo` and `forage_undo` (write); the
food tools are #707's, the recipe and cook tools #708's, the plan tools #709's, the trip tools #718's and #719's, the
walkthrough tools #711's, the food log tools #712's, the usual tools #877's, the log group, usual-logging and meal-copy tools #878's and the combo tools #879's (`forage_delete_log` also takes `ids`, 1 to 50, all or none). Every `main.js` action now has a tool or a `NO_TOOL` reason; the
table of every tool, and how to add one, is `docs/forage-tools.md`. Wording:
[`docs/design/713-forage-connectors.md`](docs/design/713-forage-connectors.md). Secrets: `FORAGE_API_URL` and
`FORAGE_API_KEY`, the Forage Apps Script's `API_KEY` (#703); the app never holds it, only this Worker and the
owner's hand-run scripts. Either missing: both endpoints answer 503, `Forage is not configured on this Worker.`
Every request is a form-encoded POST, so the key stays out of URLs, and errors are scrubbed of the key and URL.

- **The change log is the API's.** Every key-caller write appends one `MCPChangeLog` row per sheet row it changed
  (`forage/apps-script/src/change-log.js`, after Thrive's #434), under the payload's `call_id`. `forage_undo` is
  thin over `getChangeLog` and `undoCall`, which are key-only. Stricter than Thrive: an undo is refused when a row it
  would remove (a food, recipe, plan entry or trip) is now used by a row outside the call, naming the use.
- **`undoCall`'s payload `call_id` is the call to revert**, so `apiWrite` leaves a payload's own `call_id` alone
  rather than stamping the tool call's over it. The API logs the revert under an id it makes.
- **Ordering.** The Apps Script first: `clasp push` and a new web-app version (now `/ship`'s, #745), then the migration re-run
  (`forage/scripts/migrate-703-create-tabs.mjs`, which adds `MCPChangeLog` and raises `schema_version` to 2), then
  the two secrets, then this Worker. Until the API has the tab, every key write is refused ("MCPChangeLog tab
  missing"), and an API from before #713 answers `forage_undo` as unknown actions: the tool says to redeploy.
- **Parity.** `forage/apps-script/tests/mcp-parity.test.ts` fails when a `main.js` action has no tool and is on
  neither `NO_TOOL` nor `PENDING_TOOLS`, or is still pending once it has one. `forage.yml` also runs on a change
  to `mcp/src/forage/**`, so a Worker PR runs it too.

## Approving the destructive tools

The tools below are on the write connectors, `Thrive (write)`, `Hive (write)` and
`Forage (write)`; approval is set on that connector's tools.

`thrive_delete_workout`, `thrive_delete_exercise`, `thrive_update_template`
(it deletes the old rows), `thrive_set_journal_entry` (clearing a note is a
delete), `thrive_set_workout_rest` (it overwrites planned rest, #583),
`thrive_delete_drink` (#595), `thrive_update_ride_workout` and `thrive_delete_ride_workout` (#774; an update replaces the whole step list) and `thrive_undo` can destroy data. `hive_delete_item` (#725) and
`hive_undo` are the same for Hive, and `forage_undo` (#713), `forage_delete_food` (#707), `forage_delete_recipe` (#708), `forage_discard_trip` (#718), `forage_delete_walkthrough` (#711), `forage_delete_log` (#712) and `forage_delete_usual` (#877) for Forage; they get the same treatment. Reverting can itself destroy work done
since, so the app's conflict check is the first line and a human approval the second. Their dry-run-until-`confirm: true`
behaviour only prevents accidents; against prompt injection the one control is a
human approving each call.

**Approval is stored per device, not per connector.** Tapping "Always allow" on a
prompt switches it off on that device only, and a new device starts at the
default. So:

- **Never choose "Always allow" on those tools, `hive_delete_item`, `hive_undo`, `forage_undo`, `forage_delete_food`, `forage_delete_recipe`, `forage_discard_trip`, `forage_delete_walkthrough`, `forage_delete_log` and `forage_delete_usual` included, on any device.**
- On each device you use, set them to "Needs approval" in the connector's tool
  list, and check by calling one.

These tools also carry `destructiveHint` (and every read tool
`readOnlyHint`), which a client may or may not honour; nothing relies on it.

