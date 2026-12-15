# Backend

- Contains all data — stored in Neon Postgres, has players, events, tournament results, and rankings

### Data structure

**Player table**

| Field           | Type              | Description                                              |
| --------------- | ----------------- | ---------------------------------------------------------- |
| id              | uuid               | Random GUID, primary key                                   |
| first_name      | text               | First name(s)                                               |
| last_name       | text               | Last name(s)                                                 |
| alias_id        | uuid, nullable     | ID of the primary entry for this player, if this is an alias |
| gender          | text, nullable     | M / F / X                             |
| country         | text, nullable     | Country code                    |
| fpa_website_id  | text, nullable     | ID of the player on the FPA website            |
| membership      | integer            | Membership status/level                  |
| created_at      | timestamp          | When the record was created                    |
| last_active     | timestamp          | When the player was last active                      |

**Events table**

| Field       | Type           | Description                                     |
| ----------- | -------------- | ------------------------------------------------ |
| id          | uuid           | Random GUID, primary key                          |
| event_name  | text           | Name of the event                                  |
| start_date  | date           | Event start date                                   |
| end_date    | date           | Event end date                                     |
| created_at  | timestamp      | When the record was created                        |
| fpa_id      | text, nullable | ID of the event on the FPA website                 |
| post_name   | text, nullable | URL slug for the event's FPA website post          |
| is_playing  | boolean        | Whether the event is being judged now (default false); playing events list their pool's judges on the public landing page |
| judging_settings | jsonb     | The head judge's tunables, keyed by judging system then category (default `{}`; anything missing uses the defaults in code) |

**Divisions table** (one row per division of an event; formerly `results`)

| Field         | Type            | Description                                    |
| ------------- | --------------- | ------------------------------------------------ |
| id            | uuid            | Random GUID, primary key                          |
| event_id      | uuid            | Foreign key to events                                      |
| division_name | text            | Division name (e.g. "Open Pairs")                 |
| raw_text      | text, nullable  | Original raw results text                          |
| is_hidden     | boolean, nullable         | Whether the result is hidden from public view      |
| created_at    | timestamp       | When the record was created                        |

Each division is broken into rounds/pools/teams, so divisions also need child tables to normalize that nesting (`round_number = 0`, `pool_id = 'roster'` is the unseeded roster; 1 = Finals, 2 = Semifinals, 3 = Quarterfinals, 4 = Preliminaries):

**Teams table** (formerly `result_teams`)

| Field        | Type      | Description                          |
| ------------ | --------- | --------------------------------------- |
| id           | uuid      | Random GUID, primary key                 |
| division_id    | uuid      | Foreign key to divisions                          |
| round_number | integer   | Round number                             |
| pool_id      | text      | Pool label (e.g. "A")                    |
| place        | integer   | Result: placement within the pool once it has played |
| points       | integer   | Points earned                            |
| play_order   | integer   | Order the team plays within its pool (1 = first), nullable |

**Pool judges table**

| Field         | Type | Description                                                   |
| ------------- | ---- | ------------------------------------------------------------- |
| id            | uuid | Random GUID, primary key                                      |
| division_id   | uuid | Foreign key to divisions                                      |
| round_number  | integer | Round number (same numbering as teams)                     |
| pool_id       | text | Pool label (same as teams, e.g. "poolA")                      |
| player_id     | uuid | Foreign key to players: the judge                             |
| category_type | text | What they judge: Diff, AI or Ex (Goe rules: GoeDiff, GoeTech, GoeSub); one per player per pool |

**Event play state table** (the Head Judge tool's live state; one row per event)

| Field              | Type        | Description                                              |
| ------------------ | ----------- | -------------------------------------------------------- |
| event_id           | uuid        | Primary key, foreign key to events                       |
| division_id        | uuid        | The playing pool's division (foreign key to divisions)   |
| round_number       | integer     | The playing pool's round                                 |
| pool_id            | text        | The playing pool (e.g. "poolA")                          |
| team_id            | uuid        | The team that is up (foreign key to teams)               |
| routine_started_at | timestamptz | When the first throw was clicked; null = not started     |
| routine_id         | uuid        | The running routine (foreign key to routines); null = none |
| updated_at         | timestamptz | Last change                                              |

**Judging presets table** (named copies of one judging system's settings, shared across events)

| Field      | Type        | Description                                                  |
| ---------- | ----------- | ------------------------------------------------------------ |
| id         | uuid        | Random GUID, primary key                                     |
| rules_id   | text        | The judging system it belongs to (Fpa2020, Fpa2027, ...)     |
| name       | text        | Preset name, unique per system ignoring case                 |
| settings   | jsonb       | That system's values, all categories                         |
| created_at | timestamptz | When it was first saved                                      |
| updated_at | timestamptz | Last replaced                                                |

**Routines table** (one row per performance: a team playing once in a pool; created when the Head Judge starts the routine)

| Field        | Type        | Description                                                       |
| ------------ | ----------- | ----------------------------------------------------------------- |
| id           | uuid        | Random GUID, primary key                                          |
| event_id     | uuid        | Foreign key to events                                             |
| division_id  | uuid        | Foreign key to divisions (nullable)                               |
| round_number | integer     | Round (same numbering as teams)                                   |
| pool_id      | text        | Pool label (e.g. "poolA")                                         |
| team_id      | uuid        | The team that played (foreign key to teams, nullable: teams are edited) |
| started_at   | timestamptz | When the timer started                                            |
| ended_at     | timestamptz | When it was cancelled or finished (nullable)                      |
| status       | text        | running, cancelled or finished; cancelled routines are left out of statistics |
| created_at   | timestamptz | When the row was created                                          |

**Routine players table** (who competed in a routine, fixed when it starts; aliases resolved to the main player)

| Field      | Type | Description                                 |
| ---------- | ---- | ------------------------------------------- |
| routine_id | uuid | Foreign key to routines (part of the primary key) |
| player_id  | uuid | Foreign key to players (part of the primary key)  |

**Fpa2027 judge notes table** (what a judge pressed during a routine on the public judge screens)

| Field         | Type        | Description                                              |
| ------------- | ----------- | -------------------------------------------------------- |
| id            | uuid        | Primary key, made by the judge's screen (a resend is stored once) |
| routine_id    | uuid        | Foreign key to routines                                  |
| event_id      | uuid        | Foreign key to events                                    |
| player_id     | uuid        | Foreign key to players: the judge                        |
| category_type | text        | Diff, AI or Ex                                           |
| note_type     | text        | Execution: large_error, medium_error, minor_error, average_completion, clean_completion. Artistic Impression: teamwork_*, music_*, form_*. Difficulty: bad, average, good (the rating) |
| line_position | numeric     | Difficulty only: where the judge tapped on the numberline, 0 (bottom) to 1 (top) |
| line_value    | numeric     | Difficulty only: the numberline score, line_position x the line's range at the time |
| multiplier    | numeric     | Difficulty only: the rating's multiplier at the time (points = line_value x multiplier) |
| noted_at      | timestamptz | When the judge pressed, on the server's clock            |

A note counts for every player in `routine_players` of its routine. `fpa2027_judge_note_counts` is a view of counts per routine, judge, category and note type (and, for Difficulty, the sum of points).

**Fpa2027 judge scores table** (the score a judge submits: one per routine, judge and category)

| Field             | Type        | Description                                                |
| ----------------- | ----------- | ---------------------------------------------------------- |
| id                | uuid        | Random GUID, primary key                                   |
| routine_id        | uuid        | Foreign key to routines                                    |
| judge_player_id   | uuid        | Foreign key to players: the judge                          |
| category_type     | text        | Diff, AI or Ex                                             |
| baseline_estimate | numeric     | What the computer suggested, worked out on the server from the notes |
| adjust_percent    | numeric     | The judge's change to it, in percent                       |
| score             | numeric     | The final score                                            |
| settings          | jsonb       | The weights and estimate settings used                     |
| submitted_at      | timestamptz | When it was submitted                                      |

A judge's notes for a routine are locked once they submit.

**Team players table** (formerly `result_team_players`)

| Field           | Type | Description               |
| --------------- | ---- | ---------------------------- |
| id              | uuid | Random GUID, primary key      |
| team_id  | uuid | Foreign key to teams             |
| player_id       | uuid | Foreign key to players                  |

**Rankings table**

Summary data of ranking

| Field         | Type    | Description                                       |
| ------------- | ------- | ---------------------------------------------------- |
| id            | uuid    | Random GUID, primary key                              |
| category      | text    | Ranking category (e.g. "ranking-open")                 |
| publish_date | date | Date of the rankings          |

**Ranking points table**

One row per player per rankings

| Field       | Type    | Description                     |
| ----------- | ------- | ----------------------------------- |
| id          | uuid    | Random GUID, primary key             |
| ranking_id  | uuid    | Foreign key to Rankings table                 |
| player_id     | uuid    | Foreign key to players                                          |
| points      | numeric | Points earned from this result         |

**Judging examples table** (the Judging Trainer's Detailed Examples)

| Field             | Type    | Description                                                       |
| ----------------- | ------- | ----------------------------------------------------------------- |
| id                | uuid    | Random GUID, primary key                                          |
| section           | text    | The note type (button) it is an example of, or `difficulty`       |
| youtube_id        | text    | The YouTube video                                                 |
| start_seconds     | integer | Where the video starts                                            |
| end_seconds       | integer, nullable | Where it stops (null = the video's end)                 |
| short_description | text    | Beside the thumbnail in the list, and the heading under the video |
| description       | text    | The text under the video                                          |
| diff_position     | double, nullable | A Difficulty example's mark: where the move sits on the numberline (0 bottom, 1 top) |
| diff_rating       | text, nullable   | The mark's completion: `good`, `average` or `bad` (set together with diff_position) |
| sort_order        | integer | Its place within the section                                      |
| created_at        | timestamp | When it was added                                               |
| updated_at        | timestamp | When it was last edited                                         |

**Registration forms table** (Event Registration: an event's sign-up form, embedded on the tournament's own site. Kept apart from rosters: registering adds nobody to a division or team)

| Field      | Type        | Description                                                  |
| ---------- | ----------- | ------------------------------------------------------------ |
| id         | uuid        | Random GUID, primary key; the embed is `/embed/register/<id>` |
| event_id   | uuid        | Foreign key to events; one form per event                     |
| title      | text        | Shown above the form (the event's name when empty)            |
| intro      | text        | Text above the questions (fees, how to pay, deadlines)        |
| is_open    | boolean     | Players can register / change answers only while open (default false) |
| questions  | jsonb       | Ordered questions `{id, type, label, help, required, options}` (types in `web/lib/registration.ts`) |
| style      | jsonb       | The embed's look: `{accent, theme, buttonText, showEventInfo}` |
| payment    | jsonb       | The form's Pay tab: `{packages: [{id, name, description, prices: {USD, COP, …}}], methods: [{id, type, currency, …}]}` in the order players see them; types venmo, revolut, bank_co, paypal (`web/lib/registration-payment.ts`). Paid directly to the organizers: the app only shows details, amounts and notes |
| created_at, updated_at | timestamptz | |

**Registrations table** (one signed-in account's registration for a form)

| Field        | Type        | Description                                                  |
| ------------ | ----------- | ------------------------------------------------------------ |
| id           | uuid        | Random GUID, primary key                                     |
| form_id      | uuid        | Foreign key to registration_forms; unique with user_id        |
| user_id      | uuid        | Foreign key to users: who registered                          |
| player_id    | uuid        | The account's linked player: registrations are always as a player (no player linked, no registration) |
| name, email  | text        | The player's name and the account's email when they registered |
| answers      | jsonb       | By question id (per-division answers by division id, meals by date) |
| paid         | boolean     | Marked by hand by staff in Event Registration                 |
| paid_at, paid_by | timestamptz, uuid | When and by whom it was first marked paid           |
| payment_note | text        | Staff's note (e.g. PayPal / Revolut reference)                |
| package_id, package_name | text, text | The package picked in the Pay tab (or set by staff): its id in the form's payment, and its name as it was then |
| created_at, updated_at | timestamptz | |

**Registration handoffs table** (the embed's sign-in: a random code the embed opens `/register/<form>/connect?n=<code>` with; once the player signs in and presses Continue it names their account, and the embed collects it as a signed token. Good for 10 minutes (it can be collected again in that time, in case a reply is lost), not backed up)

| Field      | Type        | Description                          |
| ---------- | ----------- | ------------------------------------ |
| nonce      | text        | The embed's code, primary key        |
| form_id    | uuid        | Foreign key to registration_forms    |
| user_id    | uuid        | Foreign key to users                 |
| created_at | timestamptz | When Continue was pressed            |



### List of APIs

All public endpoints are read-only `GET`s that answer CORS (`Access-Control-Allow-Origin: *`, with an `OPTIONS` preflight), are rate limited, and cache well: `Cache-Control: public, max-age=60, s-maxage=600, stale-while-revalidate=3600`, so most requests are served by the CDN and a new publish shows within about 10 minutes.

**Points API** (feeds [ResultsRender](https://github.com/SmilesAir/ResultsRender); the same five calls and JSON shapes as PointsService and its sibling services), under `/api/v1/points/`:

| Endpoint | Returns |
|---|---|
| `getManifest` | `{ manifest: { "<type>-<division>_<date>": { key, date, divisionName, createdAt, dataPath, isHidden } } }`, one entry per published `ranking-open`, `ranking-women` and `rating-open` per date (e.g. `ranking-open_2026-9-25`) |
| `downloadPointsData/{key}` | `{ data: [...] }`: ranking rows `{ id, fullName, rank, points, resultsCount, pointsList: [{ resultsId, points }] }` or rating rows `{ id, fullName, rating, matchCount, highestRating, highestRatingDate, highestRank, highestRankDate }`; 404 for an unknown key |
| `getAllResults` | `{ results: { [resultsId]: { eventName, divisionName, ... } } }`: every division that has placed teams (`resultsId` is the division id used in the rankings' `pointsList`) |
| `getAllEvents` | `{ allEventSummaryData: { [eventId]: { eventName, startDate, endDate } } }` |
| `getAllPlayers` | `{ players: { [playerId]: { firstName, lastName } } }` for the players in published rankings and ratings |

To point ResultsRender at this app, change the URL map in its `client/source/endpoints.js` (production and development) to:

```js
const base = "https://<this site>/api/v1/points"
GET_PLAYER_DATA:     `${base}/getAllPlayers`,
GET_EVENT_DATA:      `${base}/getAllEvents`,
GET_RESULTS_DATA:    `${base}/getAllResults`,
GET_POINTS_MANIFEST: `${base}/getManifest`,
GET_POINTS_DATA:     `${base}/downloadPointsData/<key>`,
```

**Sync API** (for [fpa-api](https://github.com/fluid-movement/fpa-api), which keeps a copy of the results), under `/api/v1/sync/`. It only has *finished* events: not a test, not playing, ended before today, with at least one visible division that has teams in round 1 or later, and every one of those teams placed. Hidden divisions and round 0 never appear.

| Endpoint | Returns |
|---|---|
| `manifest` | `{ formatVersion, generatedAt, players: { hash, count }, events: { [eventId]: hash } }`: a hash is the MD5 of that payload's JSON as Postgres builds it, so a client fetches only what changed |
| `events?ids=<id>,<id>,…` | `{ events: [{ id, name, startDate, endDate, fpaId, postName, divisions: [{ id, name, rounds: [{ number, pools: [{ pool, teams: [{ place, points, playerIds }] }] }] }] }] }` for 1 to 50 ids, in the order asked; unknown or unfinished ids are left out, a bad list is a 400 |
| `players` | `{ players: [{ id, firstName, lastName, country, fpaWebsiteId, aliasId, hidden }] }`: every player, hidden ones too |

`playerIds` are the ids as entered, so some are aliases: follow `aliasId` (it may chain). The manifest and the payloads are built by the same SQL (`web/lib/sync-api.ts`), so a hash always matches what `events` and `players` return. The full contract is fpa-api's `docs/SYNC_API.md`.

**Rankings API** (existing): `GET /api/v1/rankings?category=ranking-open&page=1&country=` gives the live ranking (the one the last publish put there).

**Rate limits** (one results-page view is about 8 calls, and normal traffic is about 3,000 calls a month): per IP 30 calls per minute, per IP 500 per day, and 10,000 per 30 days for everyone together. All three are settings on the admin Settings page. A refused call is HTTP 429 with `Retry-After`; every answer carries `X-RateLimit-Limit`, `X-RateLimit-Remaining` and `X-RateLimit-Reset` for the tightest window. The limits are counted in one query per call.

### Rankings Generator

`/rankings-generator` (permission *Rankings Generator*) replaces PointsService's manual page. **Events**: every event with played divisions, newest first, one button for the last 2 years, any event or division can be ticked off. **Settings**: every constant of the calculation (K for open and women, major and worlds bonuses and their event names, results counted per player, the divisions that count, the ratings' K factors, starting rating and the rest), edited live and savable as the defaults. **Preview**: the open and women rankings and the open ratings for the current selection and settings. **Published**: publish a version (open and women rankings and open ratings, stored with the settings used), hide or delete versions. Publishing also replaces the live rankings the Event Creator seeds from. Ratings always use every event.

It reproduces PointsService's calculation (checked with `node scripts/verify-points.cjs`, which runs the library on `Planning/AllFrisbeeData-*.json` and compares with that service's own published output: the women's ranking, the open ranking and the ratings agree apart from what was edited after they were published). Deliberate differences: the ratings' major and worlds K factors are the intended 48 and 64 (PointsService's code swapped them; set 64 and 48 to reproduce its numbers), and hidden divisions are left out of both. Rounds are read in PointsService's order (the Finals, then the earliest round on) unless the *Round order* setting is changed.

### Results Parser

`/results-parser` (permission *Results Parser*) enters the results of events that ran outside the system, the way EventResultsService's enter-results widget did. Pick an event (or create one) and a division, then add rounds, pools, teams, places and players, or paste the results into **Fill from Claude** and check what it filled in. Claude reads the text with the Anthropic API key from Settings (the same one the Event Creator uses), each name is matched against the players (unsure or unknown names are flagged, with a button to create a new player), and nothing is saved until **Save results**. Places run per pool, 1, 2, 3 (a tie repeats the number, 1, 1, 3), and the editor shows what is wrong before it lets you save. Saving replaces that division's results and publishes them, so the Rankings Generator counts them; **Hide it** takes them back out. Unsaved work is kept in the browser. It needs the server on Postgres (Neon), not the local database. `node scripts/verify-results-parser.cjs` checks the validation rules and the mapping of Claude's answer.

### Claude integration (Settings)

The admin Settings page has a **Claude integration** section: the Anthropic API key, **every prompt** the app sends to Claude (its use, model, effort, output limit and the full system prompt), and **what the calls have cost** (this month, the last 30 days, all time, per prompt, plus the last 20 calls with who made them and how each ended). The prompts live in `web/lib/claude-prompts.ts` and the three call sites read them from there, so the page shows exactly what is sent; the list is read-only. Cost comes from the app's own log (`claude_usage`, one row per billed call: the tokens Anthropic reports for the call times the list price in `web/lib/claude-pricing.ts`, worked out when the call is made), so it is an estimate and the Anthropic Console is the actual bill. Calls before the log existed are not counted, and a call made while the server runs on the local database is logged there. The log is left out of backups on purpose, so restoring an old backup never erases the history. To add a model or change a price, edit `MODEL_PRICES`; `node scripts/verify-claude-usage.cjs` checks the arithmetic and the prompt list.

### Support chat

A chat button (bottom right) on Head Judge and the Event Creator opens a box that can be dragged by its title bar, where event staff ask Claude how to use the tools and run an event. Claude answers from a guide written for staff, `web/lib/support-guide.ts`, sent as part of the `support-chat` prompt (`web/lib/claude-prompts.ts`, model `claude-opus-5-5` at low effort); **update the guide when a tool's buttons or steps change**. The guide is cached between questions (prompt caching), so a chat's first question costs about 3 cents and each one after it well under 1 cent; cache reads and writes are logged and priced like other tokens. Answers stream from `/api/support-chat` (signed-in users with Head Judge or Event Creator access). The conversation is kept in the browser tab, so it carries between the two tools. **Settings → Support chat** sets the limits (questions per person per hour and per day, questions per day for everyone, and a monthly budget in dollars; any of them at 0 turns the chat off and hides the button) and lists the recent conversations: each question and answer is kept 90 days in `support_chat_messages` (left out of backups) so admins can see what the guide is missing.

### Simple Ranking

A division on **Simple Ranking** rules (the Event Creator's Rules dropdown) has no assigned judges: anyone can rank it from a **Judge** button on the main landing page, next to the assigned-judge buttons, whenever the event is turned on. Each judge puts the playing pool's teams in order from best to worst on their phone — up and down arrows always swap two teams' ranks (never just change a number), and an unranked team is inserted 1st (up) or 2nd (down); the ranks in use are always 1, 2, 3 … with no repeats. **Submit** unlocks once every team has a rank. The judge isn't identified: a random id kept in that browser is one ranking per pool, so re-sending replaces it rather than counting twice. The best team gets 1 point, the next 2, and so on; the team with the fewest points wins, and a tie goes to the team that plays later (see `sortPoolTeams` in `web/lib/event-creator-layout.ts`). The Head Judge's Results tab shows, for a Simple Ranking pool, how many judges sent a ranking, each team's count of every place it received, its total and final place (a tie marked "won on seed"), and a **Clear rankings** button. The rules are pure and unit-tested in `web/lib/simple-ranking.ts` (`node scripts/verify-simple-ranking.cjs`, including 2,000 random arrow presses that never produce a repeated or missing rank); ballots are stored in `simple_ranking_ballots` and sync from a local server to Neon like the Fpa2027 scores.

### Judging one judge at a time

A team's results combine every run of its routine in the pool that wasn't cancelled, so judges can score a team one at a time: start the team's routine again for the next judge (no cancel or restore needed) and every judge's score counts. Each judge's result is from the newest run where they submitted a score (a judge who scores again replaces their own earlier score; notes in a new run without a score keep the earlier score showing); each category's averaged graph line is from the newest run that has one. This applies everywhere results are shown: the Head Judge's Results tab, the public results page and the Discord results post (`combineTeamRoutines` in `web/lib/head-judge-results.ts`, checked by `node scripts/verify-pool-results.cjs`).

### Event Music

**Event Music** (`/event-music`, its own `event_music` permission) is for the computer that plays the teams' songs. It lists every playing event (hidden ones left out) and picks the only one by itself. The event's pools are laid out like the Head Judge's Results tab, each saying how many of its teams have no song; choosing a pool lists its teams in play order with their song, a **Play** button to test it and a **Set music** / **Change music** button. That opens the same dialog players use on My teams (an MP3 and/or a YouTube or Spotify link per round, or All rounds), but for any team and any round, finished and locked pools included; uploads go through `/api/team-music/upload` with the Event Music permission checked instead of the team being the user's own. A player pinned to the bottom of the screen always holds the song of the team that is up on the Head Judge's screen: testing another team's song switches it to "Testing" (with a way back), and when the Head Judge puts the next team up it goes back to that team, without playing until pressed. MP3s play through `/api/team-music/file`; YouTube and Spotify links play in their embedded players (Spotify only a 30-second preview unless the browser is signed in to Spotify). A team's song is its music for that round, else its All rounds music, with the MP3 used when both an MP3 and a link are set. Every team, in the player and in the list, has its time call buttons (refused while the pool is locked); Event Music is where staff set them. The Head Judge's Play tab only shows the playing team's time calls (no editing, no callouts), so a laptop running locally never has a change of its own that the sync would have to send up to Neon. The page polls `/api/event-music/state` as often as the Head Judge's screen and reads its data again when the event's teams (and their time calls) or its music change. Songs and players need the internet even when the Head Judge runs on the local server; use Event Music on the Vercel site then (the local server has no team music), which still follows the playing team within a few seconds.

**Announcer** (`/a/<code>`, no sign-in) is a read-only page for the announcer: the pool on stage with its teams in play order, the team that's up (and the one up next) and the routine timer. It is unlisted: the Head Judge's **Copy announcer link** (beside the event's name) hands out the event's link, an 8-character code kept in `events.announcer_code` (always made on Neon, and copied to the laptop in local mode, so it resolves on either). It shows every division the Head Judge sees, hidden ones too, and polls `/api/announcer/state` as often as the Head Judge's screen. **Print team lists** prints the chosen pools (the one on stage ticked to start), each on its own page with a box for handwritten notes under every team, up to 8 teams to a page.

### Judging Trainer examples

Each Judging Trainer screen has its own address, so a link can open one: `/judging-trainer?tab=` `diff`, `ai`, `ex`, `results`, `description` or `examples` (none, or anything else, is the Start Guide). Switching screens updates the address.

The **Judging Trainer** (`/judging-trainer`, any signed-in account) has a **Detailed Examples** tab: YouTube videos per judge, a section for each Execution and Artistic Impression button and one for Difficulty, each with a short description and a text under the video. The `judge_trainer_editor` permission (*Judge Trainer Editor*, or admin) shows the tools to add, edit, reorder and delete them in place (reorder by dragging a row's handle in the list, with its arrow keys, or with Move up / Move down; the server checks the permission on every change); it opens no tool of its own, so it has no Control Panel card. A link with a time (`t=1m30s`) starts the video there, and **End of clip** (a link to the same video at the end moment, or a time like `26:34`) stops it, so part of a longer video can be shown. A Difficulty example can also have a **mark**: tap the Diff Judge's numberline where the move sits and pick its completion (Bad, Average, Good). The list shows it as a chip like the Diff Judge's history, and the video has a large numberline with the mark beside it (under it on a phone). The mark is stored as a position on the line (0 to 1), so it stays put if the line's length changes. The clip is only the embedded player's start and end; nothing is copied. Editing needs the server on Postgres (Neon). The table is made by re-running `backend/schema.sql` (`npm run remote:setup`).

### Pool Review

**Pool Review** (`/pool-review`, read-only) is for directors and the committee to check pools before they're played: every pool that has teams and isn't published yet (`pools.results_published` off), by division and round in playing order, with its teams in play order and its judges by category. It covers events that aren't hidden and haven't ended (`end_date` today or later), playing or not. Access is automatic, from the signed-in user's linked player (or one of its aliases): a division's directors (`divisions.director_player_ids`) see that division, and an event's committee (`events.committee_player_ids`) sees all its divisions; the Control Panel shows the tool to them without any permission group. The `pool_review` permission (and admin) sees every division of every covered event. Access is worked out in `web/lib/pool-review-queries.ts` (`getPoolReviewScope`).

Each round in the Event Creator has a **Send for Review** button (beside Post Play Order/Judges to Discord; it doesn't need the event's channel) that DMs the division's directors and the event's committee, as the bot, naming the event, division, round and its pools, with a link to `<public_site_url>/pool-review?event=<id>` (`sendRoundForReview` in `web/lib/discord-posts.ts`). A person is reached through the Discord ID on the account linked to their player (or its alias), one DM per account; the result names who got it, who has no linked Discord and who couldn't be DMed.

### Pool locking

Each pool (a division's round + letter) has a **Lock**/**Unlock** button on the Head Judge's Pools tab. While locked, that pool's scores and notes, its teams (layout, add/remove, re-seeding, clearing the round) and its judges can't be changed — enforced on the server everywhere those are written, including from the Event Creator, so it isn't just a hidden button. Starting a routine in a locked pool is refused too (a routine is what notes and scores attach to), and locking itself is refused while a routine is running in that exact pool; unlocking is never refused. The Event Creator greys out a locked pool's controls with a 🔒 tag, and the Head Judge's Play tab shows a banner and disables Start while the playing pool is locked. The state lives in a generic `pools` table (one row per division/round/letter, `locked boolean`), left room for other pool-level settings later, and syncs from a local server to Neon like the play state.

### Public results permalinks

Every pool has a public, no-login permalink — a short code, not its ids (`freestylejudge.com/r/Yx7Kp2Qm`), generated the first time it's needed and fixed after that. A **Publish**/**Unpublish** toggle and the link itself (with Copy/View) sit at the top of that pool's results in the Head Judge, and the Pools tab shows a "📢 Published" badge alongside "🔒 Locked" (independent toggles — publishing doesn't require locking). The permalink itself never changes: before publishing it shows only the teams (play order) and the judges by name; after publishing, the full results, but a judge is never named — only "Difficulty #1", "Artistic Impression #2" and so on (Simple Ranking has no judges to name either way, being anonymous already). The page has Division/Round/Pool dropdowns to browse to any other pool of the event (browsing is open; only the results themselves are gated by publishing). The anonymization happens server-side in `web/lib/public-results.ts`, which is the page's only data source — a real judge name or id is never read into a value the page receives. The short code lives in the same `pools` table (`short_code text`, `results_published boolean`).


# Frontend

- **Judging tools**
  - Head Judge
  - Judge Interfaces
  - Event Creator — a new event starts with no divisions; add each one from its Rules type as needed, and it's published straight away. Teams can be pasted in any format for one division (its *Add teams* section) or for several divisions at once (the selected event's *Add teams to several divisions with Claude*, e.g. a spreadsheet with a heading row per division); Claude sorts them, names are matched to players, and any division the event doesn't have yet is created for it
  - Simple Rank Version — anonymous judges rank the playing pool from the main landing page's Judge button (see below)
- **Data tools**
  - **Player Editor** — search, create, and edit player records; hide/unhide instead of deleting; link duplicate entries via an alias picker (login required)
  - Events
  - Results Parser — enter results from events run outside the system, with Claude filling the form from pasted text (see below)
  - Rankings Generator — choose events, tune the settings, preview and publish the rankings and ratings (see below)
- **Public tools**
  - **Wiki** (`/wiki`, no sign-in; also in the Control Panel and the signed-out home page's header) — step-by-step guides for event staff: *Running an event as head judge* and *Running the system locally*. The pages are listed in `web/lib/wiki.ts`; each page's text is a component per language in `web/app/wiki/_pages/` (English and Spanish, kept in step). Screenshots are in `web/public/images/wiki/<language>/`, one set per language, taken from a demo event with invented names (never a real event's players or judges), with their sizes in `web/app/wiki/_pages/shots.ts`. When a button or step changes, update the Wiki pages and their screenshots along with `web/lib/support-guide.ts`
  - Results Viewer — a pool's public permalink (see above): a short code, no login, browsable by Division/Round/Pool
  - Rankings Viewer

### Embedding the registration form

A tournament's site shows the form from Event Registration's Embed tab: an iframe of `/embed/register/<form id>` (`?lang=en|es`) and a small script that sizes it. Inside another site this app's cookies are third-party, so Safari and Firefox (and often Chrome) don't send them, and the embed doesn't use any:

- **Signing in** happens in a window of its own (`/register/<form>/connect?n=<random code>`), a top-level page where the normal sign-in works (Google included). After the player presses Continue there, the embed swaps the code for a token signed with `AUTH_SECRET` (one form, 6 hours; `web/lib/registration-queries.ts`) and sends it in the body of each call instead of a cookie. Form state stays in the page.
- **CSRF**: Next.js checks server actions by comparing `Origin` with `Host`, not with a cookie; the iframe's own page is this site, so its calls pass.
- **Language** comes from `?lang=` and is sent with each call.
- **Framing**: `/embed/*` and `/register/<form>` send `Content-Security-Policy: frame-ancestors *` (`web/next.config.ts`); nothing sends `X-Frame-Options`.
- **Fallback**: "Or register in a new tab" opens `/register/<form>` as a normal page. A pop-up blocker turns the sign-in window into a tab, and the embed still collects the sign-in. `/register/<form>` put in an iframe by mistake signs in the same way as the embed.
- **Height**: the embed posts `{ type: "fft-registration-height", formId, height }` to the parent page; the snippet only accepts it from this site's origin.
- **Tabs and donations**: `?tab=pay|donate|players` (on the embed or `/register/<form>`) opens on that tab. The Donate tab (Payment tab → Accept donations) needs no sign-in and records nothing: suggested amounts or the donor's own, then the ways to pay with a "· Donation" note. The parent page can switch tabs by posting `{ type: "fft-registration-tab", formId, tab }` to the iframe; the snippet does this for `#donate` / `#pay` / `#register` in the page address and for `fftRegistrationTab('donate')`, so a Donate button can be `<a href="#donate">`.

### Registrations in a Google Sheet

Event Registration's Registrations tab can link a Google Sheet. The app then writes the registrations into the sheet's `Registrations` tab after every change: a registration, a package, Paid, a withdrawal, a deletion, or a change to the form's questions. It uses the same columns as the CSV download (`web/lib/registration-export.ts`), with headers in the language of the staff member who linked it. The write runs after the action has answered (`after()`), one at a time per form, and replaces the whole tab in a single request (`web/lib/registration-sheet.ts`, `web/lib/google-sheets.ts`). It's one-way: edits made in that tab are written over. A daily cron (`/api/cron/registration-sheets`) writes every linked sheet of events not yet over, catching anything missed, such as changes made on the local server, which doesn't write sheets itself.

The app writes as a Google service account, and organizers share their sheet with its address as Editor. One-time setup:

1. In Google Cloud Console, create (or pick) a project and enable the **Google Sheets API**.
2. Under **IAM & Admin → Service accounts**, create a service account (no roles needed), then **Keys → Add key → JSON**.
3. Set `GOOGLE_SA_EMAIL` (the key's `client_email`) and `GOOGLE_SA_KEY` (its `private_key`, `
` line breaks and all) in Vercel and `web/.env.local`.

Without these two variables, the Registrations tab says Google Sheets isn't set up.

# Running a local server at an event

At an event the devices share a hotspot with only a weak link to the internet. The Head Judge runs the app on a laptop with its own Postgres; the judges' phones open the laptop's address and never touch the internet. The laptop syncs with Neon in the background.

**One-time setup on the laptop**

1. **Install Postgres** ([download](https://www.postgresql.org/download/); on Windows use the EDB installer). Keep the default port 5432 and remember the `postgres` password you choose. You don't need to create a database: the app does that.
2. **Create the local database from the page.** Sign in **on the laptop itself** (`http://localhost:3000`, not its network address), open Head Judge, click the database pill, and in **Local database** open **Create the database and a login for me**. Enter the Postgres admin password and click **Create database and login**. In one step it:
   - makes a login just for this app (default `freestyle`, no admin rights) and a database it owns (default `freestyle_local`),
   - creates the tables (from `backend/schema.sql`),
   - saves the address, which uses that login and a generated password, so the saved address never holds the admin password.

   The admin password is used once, in memory, and never stored. Running it again is safe (it resets the login's password and saves the new address). *Advanced* lets you change the admin user, host and port.

Run the app on the laptop as usual. `npm run start:local` (after `npm run build`) also prints the addresses judges open and makes sure the app is reachable from the hotspot; the Head Judge page shows those addresses too, with a QR code.

**Already have a database, or prefer the terminal?** In **Local database** enter its address (e.g. `postgresql://user:password@localhost:5432/freestyle_local`), then **Test connection**, **Save** and **Set up tables**. Or put `LOCAL_DATABASE_URL=...` in `web/.env.local` and run `npm run local:setup`. An address saved on the page wins over the environment variable. The address must be on this computer or its local network.

**Where things are kept on the laptop**

| What | Where |
|---|---|
| The local database and its login | In Postgres (database `freestyle_local`, login `freestyle` unless you chose other names) |
| The saved address (with the login's generated password), which database is in use, the event downloaded, the last sync | `web/.local/db-mode.json` (only on this computer, ignored by git) |
| Safety backups of the local database, taken before anything in it is replaced (newest 20 kept) | `web/.local/backups/` |
| What was last sent to Neon (so each sync only sends what changed) | A small `local_sync_state` table inside the local database |

**At the event**

- Sign in on the laptop, open Head Judge, and click the database pill next to *Control Panel*. Choose the event, **Take event offline** (downloads it), then switch to **Local server**. Switch between routines: every screen changes at once.
- Judges scan the QR code (or open `http://<laptop address>:3000`) and pick their seat as usual. Their Play tab dots show who is connected. While on Local the Head Judge and judge screens poll every second.
- Event setup (pools, teams, judges, players) is edited on Neon only and is pulled down when it changes. What judging creates (routines, notes, scores, play state, judging settings, presets) is made locally and pushed to Neon every 30 s (`LOCAL_SYNC_INTERVAL_SECONDS`). **Sync now** in the pill does it at once, and switching back to Postgres sends everything first. Who is up (the playing pool and team) and when their routine started don't wait for that: each change is also sent to Neon on its own straight away (`web/lib/play-state-relay.ts`), so screens on another network, like Event Music and the Announcer on the Vercel site, follow the Head Judge and its timer within a few seconds.
- `npm run local:restore` lists the safety backups and `npm run local:restore -- <file name>` restores one (stop the server first).
- Google/Discord sign-in needs the internet: on the laptop use the email and password login (the account is copied down with the event).

**Starting over (back to a fresh laptop)**

1. Switch to **Postgres (Neon)** in the pill, then stop the server.
2. Drop the database and login in Postgres, e.g. in `psql -U postgres`: `DROP DATABASE freestyle_local WITH (FORCE); DROP ROLE freestyle;`
3. Delete the `web/.local` folder (this forgets the saved address, the downloaded event and the backups).
4. Start the server and repeat step 2 above.

Nothing on Neon is touched by any of this. Unsent local changes are lost if you drop the database first, so check the pill says nothing is waiting to send.

**If a phone can't reach the laptop:** allow the app through Windows Firewall for the hotspot network (it may be classed Public); make sure the hotspot has client/AP isolation off; use the address shown in the pill (the `.local` name is a backup for when the IP changes). If the page loads on the phone but never updates and nothing can be pressed, the server is `next dev` blocking other devices: `web/next.config.ts` already allows local network addresses (restart the server after changing it), and `npm run start:local` (after `npm run build`) has no such check.

# The old system at freestylejudge.com/old

freestylejudge.com is this app (on Vercel). The old FPA Judging System is still reachable at `/old`, so its events, results and admin tools keep working until it's retired.

| Address | Served by |
|---|---|
| `/`, `/r/…`, `/judge/…`, `/events`, `/head-judge`, `/login`, `/api/…`, … | This app |
| `/old` and anything under it (`/old/admin`, `/old?startup=…`, …) | Old system, from this app's copy in `web/public/old` |
| `/?startup=…`, `/?x=…`, `/?eventKey=…` (old links and permalinks) | Redirected to `/old` with the same query |
| `/admin`, `/quick`, `/creator`, `/viewer` (the old app's own pages) | Redirected to `/old/admin` etc. |
| `/new` (this app's home page until the switch) | Redirected to `/` |

The redirects are in `web/next.config.ts`. The old app's page (`index.html` and its one `bundle.js`) is copied into `web/public/old`, patched to run at `/old`: its router gets a `/old` basename, and its permalinks and "new Admin Wizard" link point under `/old`. It still calls its own APIs at their AWS addresses, so it's the same live system. `node scripts/fetch-legacy-site.mjs` (in `web/`) downloads the copy again and patches it. It stops without writing anything if a patch no longer matches exactly once. Rerun it only if the old app is ever redeployed.

**History**: until November 2026 the old system kept `/`. Vercel passed its requests through to its CloudFront distribution (`https://dgtjhs1oj3tvk.cloudfront.net`, set as `LEGACY_SITE_ORIGIN`), and this app's home page was at `/new`. DNS (Route 53) points the domain at Vercel: the apex A record is Vercel's address and `www` is a CNAME to `cname.vercel-dns.com`. `AUTH_URL=https://freestylejudge.com` is set, and the Google and Discord OAuth clients have `https://freestylejudge.com/api/auth/callback/…` redirect URLs. In December 2026 the domain names and their ACM certificate were removed from the old site's CloudFront distribution `E2ZYDVHUHB7W9Z`, and the certificate was deleted: it could no longer renew, because `www`'s CNAME to Vercel brings in Vercel's CAA records, which don't allow Amazon. So there's no DNS rollback to CloudFront any more; the distribution is still reachable at `https://dgtjhs1oj3tvk.cloudfront.net`.

**Retiring the old system**: delete `web/public/old`, `web/scripts/fetch-legacy-site.mjs` and the `/old` redirects and rewrites in `web/next.config.ts`, then follow *Handing off the project*, Phase 2.

# Handing off the project

Everything needed to move the project to a new owner, and to retire the old AWS system it replaces. Work through the phases in order: each one only relies on the ones before it.

**What runs where today**

| Service | What it's for | Needed long term? |
|---|---|---|
| Vercel project | Hosts the app; runs the daily backup check (`web/vercel.json`), which backs up every N days (Backups page) | Yes |
| Neon | The Postgres database (`DATABASE_URL`) | Yes |
| Vercel Blob | Stores the automatic and manual backups (`BLOB_READ_WRITE_TOKEN`) | Yes |
| GitHub `SmilesAir/FullstackFreestyleTools` | The code | Yes |
| Google Cloud OAuth client | "Sign in with Google" | Yes |
| Discord application (with a bot) | "Sign in with Discord", DMs, and the event thread posts | Yes |
| Anthropic API key | Claude in the Event Creator and Results Parser | Yes |
| AWS Route 53 Domains | Registration of `freestylejudge.com` | Moves to the new owner's registrar |
| AWS Route 53 hosted zone | DNS for `freestylejudge.com` | Replaced by the new DNS host |
| AWS DynamoDB `freestyle-judge-production-dataTable`, plus `player-name-service-production-playerTable` and its `infoTable` | The old system's live data, kept in step with Postgres by the bridge (`web/lib/bridge/`); players go one way, from Postgres to the old app | Only until the old system is retired |
| Everything else in AWS (us-west-2) | The old FPA Judging System and its services | Retired with it |

**Where the secrets live**

- **Vercel environment variables** (Production): `DATABASE_URL`, `AUTH_SECRET`, `AUTH_GOOGLE_ID`, `AUTH_GOOGLE_SECRET`, `AUTH_DISCORD_ID`, `AUTH_DISCORD_SECRET`, `BLOB_READ_WRITE_TOKEN`, `CRON_SECRET`, `GOOGLE_SA_EMAIL`, `GOOGLE_SA_KEY` (Google Sheets for Event Registration); while the bridge runs, the AWS keys the SDK reads (`AWS_ACCESS_KEY_ID`, `AWS_SECRET_ACCESS_KEY`) and optionally `BRIDGE_AWS_REGION`.
- **`web/.env.local`** on each developer machine: the same names, for local development.
- **Settings page** (stored in the database's `app_settings` table, so they move with the database): Discord bot token, Anthropic API key, public site address, public API rate limits.
- **Event laptops**: `web/.local/` holds the local database's address and password (see *Running a local server at an event*).

### Phase 1: Move the accounts to the new owner

Do each step, check the app still works (sign-in with all three methods, a page that reads the database, a Claude parse, a Discord test post), then revoke the old credential.

1. **GitHub**: transfer the repository to the new owner (Settings → Transfer), or add them as an owner of the organization it lives in.
2. **Vercel**: transfer the project to the new owner's team (Project Settings → Transfer), together with its Blob store. The environment variables and domains move with it; re-link the transferred GitHub repo if Vercel asks.
3. **Neon**: transfer the project to the new owner's Neon account, or have them create a project, restore a backup into it (Backups page) and change `DATABASE_URL`. Change the database password afterwards either way.
4. **Google sign-in**: the new owner creates an OAuth client in their Google Cloud project with redirect URL `https://<site>/api/auth/callback/google`, then replaces `AUTH_GOOGLE_ID` and `AUTH_GOOGLE_SECRET`.
5. **Discord**: transfer the Discord application to the new owner's team in the Developer Portal (this keeps the bot's membership in servers), or have them create one: redirect URL `https://<site>/api/auth/callback/discord`, replace `AUTH_DISCORD_ID` and `AUTH_DISCORD_SECRET`, reset the bot token and save it on the Settings page, and invite the new bot to the servers the events post to.
6. **Anthropic**: the new owner creates an API key on their account (console.anthropic.com) and saves it on the Settings page. Billing moves with it.
7. **Rotate the rest**: new `AUTH_SECRET` (signs everyone out once) and `CRON_SECRET` in Vercel.

### Phase 2: Retire the old system (after the switch to this app is complete)

1. **Stop the bridge**: turn it off for every event, then remove `web/lib/bridge/`, `web/lib/bridge-actions.ts`, the Settings page's bridge section, the Event Creator's bridge toggle, the `bridge_*` tables and the `@aws-sdk/*` packages. Remove the AWS keys from Vercel. The app then has no AWS code.
2. **Keep a copy of the old data**: export every DynamoDB table (DynamoDB → Exports to S3, then download) and download the S3 buckets that hold uploaded data, and keep them with the project's records.
3. **Serve freestylejudge.com from Vercel alone**: add the domain to the Vercel project (if it isn't already) and remove any rewrites or links that pointed at the old site.
4. **Delete the old stacks**: remove the old `serverless` services (the `*-production` and `*-development` CloudFront distributions, API Gateways, Lambdas, S3 buckets and DynamoDB tables in us-west-2). Check first whether *ResultsRender* (`results-render-production-host-bucket`) is still used: if it is, move it to Vercel as a static site and point it at this app's Points API (see *List of APIs*) before deleting.

### Phase 3: Move freestylejudge.com off AWS

1. **DNS**: create the records at the new DNS host (Vercel's DNS is simplest: it adds the app's own records itself). Copy anything else still in use from the Route 53 zone `freestylejudge.com`; the `acm-validations.aws` CNAMEs are only for AWS certificates and can be dropped. Then change the domain's name servers (Route 53 → Registered domains → freestylejudge.com → Name servers) to the new host's. Wait a day, check the site, then delete the hosted zone.
2. **Registration**: in Route 53 → Registered domains → freestylejudge.com, turn off the transfer lock and get the authorization code; start the transfer at the new owner's registrar with it and approve the confirmation email. It takes about 5–7 days and adds a year to the expiry (currently February 2027, auto-renew on). If the new owner also uses AWS, Route 53 can instead transfer the domain to their AWS account directly.
3. **Close out AWS**: once nothing is left, remove the IAM user and access keys the project used, and check the bill shows no charges for it the next month.

# Ideas

- Auth for everything
- Roles to control permissions
- Discord integration
- Claude chat support
- Easy handoff
