CREATE EXTENSION IF NOT EXISTS pgcrypto;
CREATE EXTENSION IF NOT EXISTS pg_trgm;

-- Renames (idempotent): results -> divisions, result_teams -> teams,
-- result_team_players -> team_players, plus their FK columns. Runs BEFORE the
-- CREATE TABLE IF NOT EXISTS statements below so an already-deployed database
-- is renamed in place (rows, PKs and FKs carry over) instead of getting a
-- second, empty table created under the new name. Constraint names keep their
-- old prefixes; that is cosmetic.
DO $$
BEGIN
  IF to_regclass('public.results') IS NOT NULL AND to_regclass('public.divisions') IS NULL THEN
    ALTER TABLE results RENAME TO divisions;
  END IF;
  IF to_regclass('public.result_teams') IS NOT NULL AND to_regclass('public.teams') IS NULL THEN
    ALTER TABLE result_teams RENAME TO teams;
  END IF;
  IF to_regclass('public.result_team_players') IS NOT NULL AND to_regclass('public.team_players') IS NULL THEN
    ALTER TABLE result_team_players RENAME TO team_players;
  END IF;
  IF EXISTS (SELECT 1 FROM information_schema.columns WHERE table_schema = 'public' AND table_name = 'teams' AND column_name = 'result_id') THEN
    ALTER TABLE teams RENAME COLUMN result_id TO division_id;
  END IF;
  IF EXISTS (SELECT 1 FROM information_schema.columns WHERE table_schema = 'public' AND table_name = 'team_players' AND column_name = 'result_team_id') THEN
    ALTER TABLE team_players RENAME COLUMN result_team_id TO team_id;
  END IF;
  IF EXISTS (SELECT 1 FROM information_schema.columns WHERE table_schema = 'public' AND table_name = 'ranking_points' AND column_name = 'results_id') THEN
    ALTER TABLE ranking_points RENAME COLUMN results_id TO division_id;
  END IF;
END
$$;
ALTER INDEX IF EXISTS idx_results_event_id RENAME TO idx_divisions_event_id;
ALTER INDEX IF EXISTS idx_result_teams_result_id RENAME TO idx_teams_division_id;
ALTER INDEX IF EXISTS idx_rtp_result_team_id RENAME TO idx_team_players_team_id;
ALTER INDEX IF EXISTS idx_rtp_player_id RENAME TO idx_team_players_player_id;
ALTER INDEX IF EXISTS idx_ranking_points_results_id RENAME TO idx_ranking_points_division_id;

CREATE TABLE IF NOT EXISTS players (
  id             uuid PRIMARY KEY,
  first_name     text NOT NULL,
  last_name      text NOT NULL,
  alias_id       uuid REFERENCES players(id) ON DELETE SET NULL DEFERRABLE INITIALLY DEFERRED,
  gender         text,
  country        text,
  fpa_website_id text,
  membership     integer,
  created_at     timestamptz NOT NULL,
  last_active    timestamptz NOT NULL,
  hidden         boolean NOT NULL DEFAULT false
);
CREATE INDEX IF NOT EXISTS idx_players_alias_id ON players(alias_id);

-- Idempotent for the already-deployed database (CREATE TABLE IF NOT EXISTS above
-- is a no-op once the table exists, so the hidden column needs adding explicitly).
ALTER TABLE players ADD COLUMN IF NOT EXISTS hidden boolean NOT NULL DEFAULT false;
CREATE INDEX IF NOT EXISTS idx_players_hidden ON players(hidden);

-- Trigram indexes power fuzzy/typo-tolerant name search (similarity(), the % operator).
CREATE INDEX IF NOT EXISTS idx_players_first_name_trgm ON players USING gin (first_name gin_trgm_ops);
CREATE INDEX IF NOT EXISTS idx_players_last_name_trgm ON players USING gin (last_name gin_trgm_ops);

CREATE TABLE IF NOT EXISTS events (
  id          uuid PRIMARY KEY,
  event_name  text NOT NULL,
  start_date  date NOT NULL,
  end_date    date NOT NULL,
  created_at  timestamptz NOT NULL,
  fpa_id      text,
  post_name   text
);

CREATE TABLE IF NOT EXISTS divisions (
  id            uuid PRIMARY KEY,
  event_id      uuid NOT NULL REFERENCES events(id) ON DELETE CASCADE,
  division_name text NOT NULL,
  raw_text      text NOT NULL,
  is_hidden     boolean,
  created_at    timestamptz NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_divisions_event_id ON divisions(event_id);

-- Marks an event as a test/practice event: excluded from the Rankings
-- Generator's event list and shown muted in the Event Editor's calendar.
-- Independent from is_hidden below (an event can be both, either, or neither).
ALTER TABLE events ADD COLUMN IF NOT EXISTS is_test boolean NOT NULL DEFAULT false;

-- Hides an event from the Rankings Generator; still fully visible/editable in
-- every tool that manages events directly. Toggled in the Event Editor.
-- Distinct from divisions.is_hidden above (division-level draft/published) -
-- queries touching both must qualify (e.is_hidden / d.is_hidden).
ALTER TABLE events ADD COLUMN IF NOT EXISTS is_hidden boolean NOT NULL DEFAULT false;

CREATE TABLE IF NOT EXISTS teams (
  id           uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  division_id  uuid NOT NULL REFERENCES divisions(id) ON DELETE CASCADE,
  round_number integer NOT NULL,
  pool_id      text NOT NULL,
  place        integer,
  points       numeric,
  play_order   integer
);
CREATE INDEX IF NOT EXISTS idx_teams_division_id ON teams(division_id);

CREATE TABLE IF NOT EXISTS team_players (
  id              uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  team_id         uuid NOT NULL REFERENCES teams(id) ON DELETE CASCADE,
  player_id       uuid NOT NULL REFERENCES players(id) ON DELETE RESTRICT
);
CREATE INDEX IF NOT EXISTS idx_team_players_team_id ON team_players(team_id);
CREATE INDEX IF NOT EXISTS idx_team_players_player_id ON team_players(player_id);

-- A player judging one pool of a round. Tied to the pool by (division, round,
-- pool letter), not to team rows, so re-seeding or rearranging never loses them.
CREATE TABLE IF NOT EXISTS pool_judges (
  id            uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  division_id   uuid NOT NULL REFERENCES divisions(id) ON DELETE CASCADE,
  round_number  integer NOT NULL,
  pool_id       text NOT NULL,
  player_id     uuid NOT NULL REFERENCES players(id) ON DELETE RESTRICT,
  category_type text NOT NULL,
  UNIQUE (division_id, round_number, pool_id, player_id)
);
CREATE INDEX IF NOT EXISTS idx_pool_judges_player_id ON pool_judges(player_id);

-- One row per pool (division + round + letter) holding pool-level state; `locked`
-- is the first use (the Head Judge's lock toggle, freezing that pool's scores,
-- teams and judges), so later pool-specific settings have a home without another
-- one-off table. No row is required for an ordinary pool: missing reads as
-- locked = false. Unlocking sets locked back to false rather than deleting the
-- row, so it keeps whatever else gets added to it later.
CREATE TABLE IF NOT EXISTS pools (
  division_id  uuid NOT NULL REFERENCES divisions(id) ON DELETE CASCADE,
  round_number integer NOT NULL,
  pool_id      text NOT NULL,
  locked       boolean NOT NULL DEFAULT false,
  PRIMARY KEY (division_id, round_number, pool_id)
);

-- Whether a pool's results are visible on its public permalink (before, only the
-- teams and judges show; after, the full results, judges never named), and the
-- short code that permalink resolves ("freestylejudge.com/r/<code>"): a plain
-- lookup key, not a secret, generated the first time it's needed.
ALTER TABLE pools ADD COLUMN IF NOT EXISTS results_published boolean NOT NULL DEFAULT false;
ALTER TABLE pools ADD COLUMN IF NOT EXISTS short_code text;
CREATE UNIQUE INDEX IF NOT EXISTS idx_pools_short_code ON pools(short_code) WHERE short_code IS NOT NULL;

-- One row per performance: a team playing once in a pool. Created when the Head
-- Judge starts the routine (started_at is the timer starting) and marked
-- cancelled if it is cancelled; finished is set when the head judge moves on.
-- Judge notes and scores hang off it. team_id can go away (teams are edited);
-- routine_players keeps who competed.
CREATE TABLE IF NOT EXISTS routines (
  id           uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  event_id     uuid NOT NULL REFERENCES events(id) ON DELETE CASCADE,
  division_id  uuid REFERENCES divisions(id) ON DELETE SET NULL,
  round_number integer NOT NULL,
  pool_id      text NOT NULL,
  team_id      uuid REFERENCES teams(id) ON DELETE SET NULL,
  started_at   timestamptz NOT NULL,
  ended_at     timestamptz,
  status       text NOT NULL DEFAULT 'running' CHECK (status IN ('running', 'cancelled', 'finished')),
  created_at   timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_routines_event ON routines(event_id, status);

-- Who competed in a routine, fixed when it starts (aliases resolved to the main player).
CREATE TABLE IF NOT EXISTS routine_players (
  routine_id uuid NOT NULL REFERENCES routines(id) ON DELETE CASCADE,
  player_id  uuid NOT NULL REFERENCES players(id) ON DELETE RESTRICT,
  PRIMARY KEY (routine_id, player_id)
);
CREATE INDEX IF NOT EXISTS idx_routine_players_player ON routine_players(player_id);

-- The Head Judge tool's live state for an event: which pool and team are
-- playing and when the routine's first throw was clicked (NULL = not started).
-- One row per event.
CREATE TABLE IF NOT EXISTS event_play_state (
  event_id           uuid PRIMARY KEY REFERENCES events(id) ON DELETE CASCADE,
  division_id        uuid REFERENCES divisions(id) ON DELETE SET NULL,
  round_number       integer,
  pool_id            text,
  team_id            uuid REFERENCES teams(id) ON DELETE SET NULL,
  routine_started_at timestamptz,
  updated_at         timestamptz NOT NULL DEFAULT now()
);
-- The running routine (NULL when none is running).
ALTER TABLE event_play_state ADD COLUMN IF NOT EXISTS routine_id uuid REFERENCES routines(id) ON DELETE SET NULL;
-- When the Head Judge readied the judges for the next routine (NULL = not
-- readied). Only while no routine is running; starting the routine clears it.
ALTER TABLE event_play_state ADD COLUMN IF NOT EXISTS judges_ready_at timestamptz;

-- What a judge pressed during a routine under the Fpa2027 judging system
-- (Execution: large_error, medium_error, minor_error, average_completion,
-- clean_completion; Artistic Impression: teamwork_*, music_*, form_*; Difficulty:
-- bad, average, good). For Execution and Artistic Impression only the note type
-- is stored; point values live in the event's judging settings. A Difficulty
-- note also keeps where the judge tapped on the numberline (line_position, 0 to
-- 1), the numberline score that was (position x the line's range then:
-- line_value) and the rating's multiplier then, separately; its points are
-- line_value x multiplier. `id` is made by the judge's screen so a resent note
-- is stored once; noted_at is the press, on the server's clock. player_id is
-- the judge.
CREATE TABLE IF NOT EXISTS fpa2027_judge_notes (
  id            uuid PRIMARY KEY,
  routine_id    uuid NOT NULL REFERENCES routines(id) ON DELETE CASCADE,
  event_id      uuid NOT NULL REFERENCES events(id) ON DELETE CASCADE,
  player_id     uuid NOT NULL REFERENCES players(id) ON DELETE RESTRICT,
  category_type text NOT NULL,
  note_type     text NOT NULL,
  noted_at      timestamptz NOT NULL
);
ALTER TABLE fpa2027_judge_notes ADD COLUMN IF NOT EXISTS line_position numeric CHECK (line_position BETWEEN 0 AND 1);
ALTER TABLE fpa2027_judge_notes ADD COLUMN IF NOT EXISTS line_value numeric;
ALTER TABLE fpa2027_judge_notes ADD COLUMN IF NOT EXISTS multiplier numeric;
CREATE INDEX IF NOT EXISTS idx_fpa2027_notes_routine ON fpa2027_judge_notes(routine_id, category_type, note_type);
CREATE INDEX IF NOT EXISTS idx_fpa2027_notes_judge ON fpa2027_judge_notes(player_id);

-- The score a judge submits for a routine: one per routine, judge and category.
-- Keeps what cannot be recreated (the baseline the computer made, the judge's
-- change, the settings used); note counts are read from fpa2027_judge_notes,
-- which are locked once a score is submitted.
-- One judge's finished ranking of a Simple Ranking pool's teams, best first
-- (see web/lib/simple-ranking.ts). judge_token is a random id the judge's
-- browser makes up and keeps, so the same phone re-submitting replaces its row
-- instead of counting twice; there is no login and no assignment of judges.
CREATE TABLE IF NOT EXISTS simple_ranking_ballots (
  id           uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  event_id     uuid NOT NULL REFERENCES events(id) ON DELETE CASCADE,
  division_id  uuid NOT NULL REFERENCES divisions(id) ON DELETE CASCADE,
  round_number integer NOT NULL,
  pool_id      text NOT NULL,
  judge_token  text NOT NULL,
  ranking      jsonb NOT NULL,
  submitted_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (division_id, round_number, pool_id, judge_token)
);

CREATE TABLE IF NOT EXISTS fpa2027_judge_scores (
  id                uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  routine_id        uuid NOT NULL REFERENCES routines(id) ON DELETE CASCADE,
  judge_player_id   uuid NOT NULL REFERENCES players(id) ON DELETE RESTRICT,
  category_type     text NOT NULL,
  baseline_estimate numeric NOT NULL,
  adjust_percent    numeric NOT NULL DEFAULT 0,
  score             numeric NOT NULL,
  settings          jsonb NOT NULL,
  submitted_at      timestamptz NOT NULL DEFAULT now(),
  UNIQUE (routine_id, judge_player_id, category_type)
);
CREATE INDEX IF NOT EXISTS idx_fpa2027_scores_judge ON fpa2027_judge_scores(judge_player_id);

-- Every version of every score above, oldest first: a row is added in the same
-- statement as each write to fpa2027_judge_scores (web/lib/score-history.ts), so
-- a changed score can be seen and its earlier values read back. Only ever
-- inserted (except that a submit which has to save twice, because a note
-- arrived while it saved, corrects its own version). `source` is what made the change: 'judge' (the judge's screen),
-- 'backup' (a judge's backup score), 'adjust_start' (the Head Judge moved the
-- routine's start) or 'settings' (the Head Judge changed the judging settings).
-- `changed_by_user` is the signed-in Head Judge for the last two (no FK: the
-- local server's users may differ); judges don't sign in, so for theirs
-- `client_ip` is kept instead.
CREATE TABLE IF NOT EXISTS fpa2027_judge_score_history (
  id                uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  routine_id        uuid NOT NULL REFERENCES routines(id) ON DELETE CASCADE,
  judge_player_id   uuid NOT NULL REFERENCES players(id) ON DELETE RESTRICT,
  category_type     text NOT NULL,
  baseline_estimate numeric NOT NULL,
  adjust_percent    numeric NOT NULL,
  score             numeric NOT NULL,
  settings          jsonb NOT NULL,
  source            text NOT NULL,
  changed_by_user   uuid,
  client_ip         text,
  -- clock_timestamp, not now(): versions written in one transaction still sort in order.
  changed_at        timestamptz NOT NULL DEFAULT clock_timestamp()
);
CREATE INDEX IF NOT EXISTS idx_fpa2027_score_history_key
  ON fpa2027_judge_score_history(routine_id, judge_player_id, category_type, changed_at);

-- Counts of each note type per routine, judge and category, straight from the notes.
CREATE OR REPLACE VIEW fpa2027_judge_note_counts AS
  SELECT routine_id, player_id AS judge_player_id, category_type, note_type, count(*) AS n,
         COALESCE(sum(line_value * multiplier), 0) AS points
  FROM fpa2027_judge_notes
  GROUP BY routine_id, player_id, category_type, note_type;

-- When each judge's screen last asked the server for news (its poll), so the
-- Head Judge can see who is connected. Ephemeral: written by the judge's poll,
-- never synced between the local server and Neon, and not part of backups.
CREATE TABLE IF NOT EXISTS judge_presence (
  event_id  uuid NOT NULL REFERENCES events(id) ON DELETE CASCADE,
  player_id uuid NOT NULL REFERENCES players(id) ON DELETE CASCADE,
  seen_at   timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (event_id, player_id)
);

-- Published rankings and ratings, one row per type and date (what the Rankings
-- Generator publishes and the public points API serves). `key` is
-- "<type>-<division>_<date>", e.g. ranking-open_2026-9-25 (exactly one "_"):
-- ranking-open, ranking-women and rating-open. `data` is the array the public API
-- returns; `meta` holds the counts, the date range and the parameters used.
CREATE TABLE IF NOT EXISTS points_snapshots (
  key         text PRIMARY KEY,
  type        text NOT NULL,
  division    text NOT NULL,
  date        text NOT NULL,
  created_at  timestamptz NOT NULL DEFAULT now(),
  is_hidden   boolean NOT NULL DEFAULT false,
  data        jsonb NOT NULL,
  meta        jsonb NOT NULL DEFAULT '{}'
);

CREATE TABLE IF NOT EXISTS rankings (
  id            uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  player_id     uuid NOT NULL REFERENCES players(id) ON DELETE RESTRICT,
  category      text NOT NULL,
  rank          integer,
  points        numeric,
  results_count integer
);
CREATE INDEX IF NOT EXISTS idx_rankings_player_id ON rankings(player_id);
CREATE INDEX IF NOT EXISTS idx_rankings_category ON rankings(category);

CREATE TABLE IF NOT EXISTS ranking_points (
  id          uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  ranking_id  uuid NOT NULL REFERENCES rankings(id) ON DELETE CASCADE,
  division_id uuid REFERENCES divisions(id) ON DELETE SET NULL,
  points      numeric NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_ranking_points_ranking_id ON ranking_points(ranking_id);
CREATE INDEX IF NOT EXISTS idx_ranking_points_division_id ON ranking_points(division_id);

-- Login accounts for the web app (web/). Not part of the JSON migration —
-- never truncated by migrate.js's reload.
CREATE TABLE IF NOT EXISTS users (
  id            uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  email         text NOT NULL UNIQUE,
  password_hash text,
  created_at    timestamptz NOT NULL DEFAULT now()
);
ALTER TABLE users ADD COLUMN IF NOT EXISTS is_admin boolean NOT NULL DEFAULT false;
-- Nullable: OAuth-only accounts (Google/Discord) have no password.
ALTER TABLE users ALTER COLUMN password_hash DROP NOT NULL;

-- Self-service linking: which player row is this login? (one user <-> one player)
ALTER TABLE users ADD COLUMN IF NOT EXISTS player_id uuid REFERENCES players(id) ON DELETE SET NULL;
CREATE UNIQUE INDEX IF NOT EXISTS idx_users_player_id_unique ON users(player_id);

-- Discord snowflake ID, for a future bot to @mention/DM this user.
-- Auto-filled on Discord OAuth sign-in; also manually editable on /profile.
ALTER TABLE users ADD COLUMN IF NOT EXISTS discord_id text;

-- The Discord username at last sign-in, purely for display (e.g. the Permissions user
-- list) when there's nothing better to show - notably when email is the placeholder
-- address synthesized for a Discord account with no email of its own (lib/auth-logins.ts).
ALTER TABLE users ADD COLUMN IF NOT EXISTS discord_username text;

-- The language the site is shown in for this account ('en' or 'es'), chosen on Profile or
-- with the language switch. Signed-out devices keep theirs in the `lang` cookie instead.
ALTER TABLE users ADD COLUMN IF NOT EXISTS language text NOT NULL DEFAULT 'en';

-- The Control Panel tools this account starred (tool keys from web/lib/tools.ts), shown first.
ALTER TABLE users ADD COLUMN IF NOT EXISTS starred_tools text[] NOT NULL DEFAULT '{}';

-- Each Google/Discord sign-in connected to an account, by the provider's permanent
-- account id (not its email, which can differ between providers or change). A sign-in
-- found here opens its account; otherwise the account with the same email does (and
-- the sign-in is recorded here), otherwise a new account is made. Profile's
-- "Connect" adds a row for the signed-in account.
CREATE TABLE IF NOT EXISTS user_logins (
  provider            text        NOT NULL,              -- 'google' | 'discord'
  provider_account_id text        NOT NULL,              -- the provider's id for the account
  user_id             uuid        NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  email               text,                              -- the provider's email, when last seen
  created_at          timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (provider, provider_account_id)
);
CREATE INDEX IF NOT EXISTS idx_user_logins_user ON user_logins(user_id);

-- Permissions: one flag per tool, bundled into named groups, groups assigned to users.
-- is_admin (above) bypasses this entirely.
CREATE TABLE IF NOT EXISTS permission_groups (
  id         uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  name       text NOT NULL UNIQUE,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS group_permissions (
  group_id       uuid NOT NULL REFERENCES permission_groups(id) ON DELETE CASCADE,
  permission_key text NOT NULL,
  PRIMARY KEY (group_id, permission_key)
);

CREATE TABLE IF NOT EXISTS user_permission_groups (
  user_id  uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  group_id uuid NOT NULL REFERENCES permission_groups(id) ON DELETE CASCADE,
  PRIMARY KEY (user_id, group_id)
);

-- Generic app-wide key/value settings (Discord bot token today, more later),
-- editable via the admin-only Settings tool instead of redeploying env vars.
CREATE TABLE IF NOT EXISTS app_settings (
  key        text PRIMARY KEY,
  value      text,
  updated_at timestamptz NOT NULL DEFAULT now()
);

-- Fixed-window request counters backing the public API's rate limiter.
-- bucket_key embeds the window (e.g. "1.2.3.4:rankings:29123456"), so a plain
-- upsert-and-increment is all a check needs; expired rows are swept lazily.
CREATE TABLE IF NOT EXISTS api_rate_limits (
  bucket_key text PRIMARY KEY,
  count      integer NOT NULL DEFAULT 0,
  expires_at timestamptz NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_api_rate_limits_expires_at ON api_rate_limits(expires_at);

-- One row per billed Claude call (the parse-with-Claude tools), for the cost shown in
-- Settings. Tokens are the API's own usage report; cost_usd is worked out at the time
-- from the list price (NULL when the model's price isn't known). No foreign key: a log
-- outlives users. Deliberately not in the backup tables, so restoring an old backup
-- never erases the spending history.
CREATE TABLE IF NOT EXISTS claude_usage (
  id            bigserial PRIMARY KEY,
  created_at    timestamptz NOT NULL DEFAULT now(),
  feature       text NOT NULL,
  model         text NOT NULL,
  input_tokens  integer NOT NULL DEFAULT 0,
  output_tokens integer NOT NULL DEFAULT 0,
  cost_usd      numeric(12,6),
  stop_reason   text,
  user_id       uuid
);
CREATE INDEX IF NOT EXISTS idx_claude_usage_created_at ON claude_usage(created_at);
-- Prompt caching (the support chat): tokens read from and written to the cache,
-- billed at their own rates (see web/lib/claude-pricing.ts).
ALTER TABLE claude_usage ADD COLUMN IF NOT EXISTS cache_read_tokens integer NOT NULL DEFAULT 0;
ALTER TABLE claude_usage ADD COLUMN IF NOT EXISTS cache_write_tokens integer NOT NULL DEFAULT 0;

-- The support chat's conversations (Head Judge and Event Creator), kept 90 days
-- so admins can see what people ask (Settings). Rows older than that are
-- deleted as new ones arrive. Left out of backups, like claude_usage.
CREATE TABLE IF NOT EXISTS support_chat_messages (
  id              bigserial PRIMARY KEY,
  conversation_id uuid NOT NULL,
  user_id         uuid,
  page            text NOT NULL,
  role            text NOT NULL CHECK (role IN ('user', 'assistant')),
  content         text NOT NULL,
  stop_reason     text,
  created_at      timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_support_chat_created_at ON support_chat_messages(created_at);
CREATE INDEX IF NOT EXISTS idx_support_chat_conversation ON support_chat_messages(conversation_id);

-- Metadata for full-database backups; the actual gzipped dump lives in Vercel
-- Blob (blob_url), not here. Deliberately has NO foreign key to any other
-- table (not even users) — a backup's own record must survive independent of
-- whatever a restore does to the tables it describes.
CREATE TABLE IF NOT EXISTS backups (
  id         uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  filename   text NOT NULL,
  blob_url   text NOT NULL,
  size_bytes bigint NOT NULL,
  kind       text NOT NULL CHECK (kind IN ('manual', 'automatic', 'uploaded', 'pre_restore')),
  created_at timestamptz NOT NULL DEFAULT now()
);

-- Event Creator: a `divisions` row is one division of one event. These columns
-- hold the division's setup; teams live in `teams` (round_number = 0,
-- pool_id = 'roster' is the unseeded roster; 1 = Finals, 2 = Semifinals,
-- 3 = Quarterfinals, 4 = Preliminaries).
-- pool_config JSONB holds per-round length and per-pool judge assignments,
-- which have no natural per-row home in teams.
ALTER TABLE divisions ADD COLUMN IF NOT EXISTS rules_id text NOT NULL DEFAULT 'Fpa2020';
ALTER TABLE divisions ADD COLUMN IF NOT EXISTS head_judge_player_id uuid REFERENCES players(id) ON DELETE SET NULL;
ALTER TABLE divisions ADD COLUMN IF NOT EXISTS director_player_ids uuid[] NOT NULL DEFAULT '{}';
ALTER TABLE divisions ADD COLUMN IF NOT EXISTS pool_config jsonb NOT NULL DEFAULT '{}';
-- Routine length for the whole division (UI offers 3/4/5 minutes; Open Co-op defaults to 4).
ALTER TABLE divisions ADD COLUMN IF NOT EXISTS routine_seconds integer NOT NULL DEFAULT 180;

-- Order a team plays within its pool (1 = first); NULL until someone arranges the pool.
-- Separate from place, which is the result after the pool has played.
ALTER TABLE teams ADD COLUMN IF NOT EXISTS play_order integer;

-- The time calls the team asked for, set by the Head Judge: seconds left in the
-- routine when each is called out (0 = "Time"). NULL means the default, {0}.
ALTER TABLE teams ADD COLUMN IF NOT EXISTS timecalls integer[];

-- Whether the event is being judged right now. Only playing events list their
-- judges on the public landing page; toggled in the Event Creator's Events tab.
ALTER TABLE events ADD COLUMN IF NOT EXISTS is_playing boolean NOT NULL DEFAULT false;

-- The Discord channel the bot posts the event's play orders and results to
-- (set in the Event Creator), and the thread it keeps there: created by the
-- bot on its first post, replaced if deleted, cleared when the channel changes.
ALTER TABLE events ADD COLUMN IF NOT EXISTS discord_channel_id text;
ALTER TABLE events ADD COLUMN IF NOT EXISTS discord_thread_id text;

-- The event's unlisted Announcer link (/a/<code>), handed out by the Head
-- Judge's "Copy announcer link". A lookup key, not a secret: the page only
-- shows the pools and who is up.
ALTER TABLE events ADD COLUMN IF NOT EXISTS announcer_code text;
CREATE UNIQUE INDEX IF NOT EXISTS idx_events_announcer_code ON events(announcer_code) WHERE announcer_code IS NOT NULL;

-- The head judge's tunables for the event, keyed by judging system (rules id)
-- and then category, e.g. {"Fpa2027": {"Ex": {"noteWeights": {"large_error": -3}}}}.
-- Anything missing falls back to the defaults in code.
ALTER TABLE events ADD COLUMN IF NOT EXISTS judging_settings jsonb NOT NULL DEFAULT '{}';

-- The event's 2-digit judge PIN ("00" to "99"), shown on the Head Judge page and
-- entered once on each judging device (a signed cookie remembers it). Made the
-- first time the Head Judge opens the event; until then, and for test events,
-- judging needs no PIN. A new PIN signs every device out.
ALTER TABLE events ADD COLUMN IF NOT EXISTS judge_pin text;

-- Wrong judge PINs per event and client (a hash of the IP), for the
-- exponentially growing wait between guesses. Kept on whichever database is
-- serving; never synced. A right PIN, a quiet hour or a new PIN clears it.
CREATE TABLE IF NOT EXISTS judge_pin_attempts (
  event_id       uuid NOT NULL REFERENCES events(id) ON DELETE CASCADE,
  client_key     text NOT NULL,
  failures       integer NOT NULL DEFAULT 0,
  locked_until   timestamptz,
  last_failed_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (event_id, client_key)
);

-- Named copies of one judging system's settings. Loading a preset copies its
-- values into an event, so later edits never reach back. "Fpa-Official" is what
-- a new event starts with.
CREATE TABLE IF NOT EXISTS judging_presets (
  id         uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  rules_id   text NOT NULL,
  name       text NOT NULL,
  settings   jsonb NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE UNIQUE INDEX IF NOT EXISTS idx_judging_presets_name ON judging_presets(rules_id, lower(name));

-- The event a preset belongs to: its event preset, made from the event's
-- settings when its first routine starts and loaded back into the event each
-- time the head judge chooses it. Null for presets shared across events. One
-- per event and judging system.
ALTER TABLE judging_presets ADD COLUMN IF NOT EXISTS event_id uuid REFERENCES events(id) ON DELETE CASCADE;
CREATE UNIQUE INDEX IF NOT EXISTS idx_judging_presets_event ON judging_presets(event_id, rules_id) WHERE event_id IS NOT NULL;

-- Whether this event is bridged to the live legacy app's DynamoDB table
-- (freestyle-judge-production-dataTable). Off by default for every event, old
-- and new; an admin turns it on deliberately once they're ready to link a
-- specific event, so nothing bidirectional happens until then.
ALTER TABLE events ADD COLUMN IF NOT EXISTS bridge_enabled boolean NOT NULL DEFAULT false;

-- The event's committee: the people who review its pools and results. Set in the
-- Event Creator's Events tab; one list for the whole event (directors are per division).
ALTER TABLE events ADD COLUMN IF NOT EXISTS committee_player_ids uuid[] NOT NULL DEFAULT '{}';

-- Extra people the Set Judges panel offers for the event, besides the players on
-- its teams (people who judge but don't compete). Set in the Event Creator's Events tab.
ALTER TABLE events ADD COLUMN IF NOT EXISTS judge_player_ids uuid[] NOT NULL DEFAULT '{}';

-- The bridge's own memory of what it last agreed between the two sides, per
-- synced "thing" (an event's roster/division setup, or one round's pool
-- layout, or one pool's finished result). Neither side has a reliable
-- last-modified timestamp, so reconciliation 3-way diffs against these stored
-- snapshots (current-dynamo vs last-known vs current-postgres) instead.
CREATE TABLE IF NOT EXISTS bridge_sync_state (
  entity_type       text NOT NULL CHECK (entity_type IN ('event_roster', 'pool_layout', 'pool_result')),
  entity_key        text NOT NULL,
  dynamo_snapshot   jsonb,
  postgres_snapshot jsonb,
  last_synced_at    timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (entity_type, entity_key)
);

-- A field where both sides changed to different values since the last sync:
-- left for a person to resolve rather than guessed at automatically.
CREATE TABLE IF NOT EXISTS bridge_conflicts (
  id             uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  entity_type    text NOT NULL,
  entity_key     text NOT NULL,
  field          text NOT NULL,
  dynamo_value   jsonb,
  postgres_value jsonb,
  detected_at    timestamptz NOT NULL DEFAULT now(),
  resolved_at    timestamptz,
  resolution     text CHECK (resolution IN ('dynamo', 'postgres', 'ignored'))
);
CREATE INDEX IF NOT EXISTS idx_bridge_conflicts_open ON bridge_conflicts(entity_type, entity_key) WHERE resolved_at IS NULL;

-- A team's routine music, set by its players on Player Activity. Keyed by the
-- division and the team's players (sorted ids, as time calls are copied between
-- a team's rows), not a teams row, so it covers rounds not seeded yet.
-- round_number 0 = every round; 1 Finals, 2 Semifinals, 3 Quarterfinals,
-- 4 Preliminaries (ROUNDS in lib/event-creator.ts) replaces it for that round.
-- An uploaded file wins over a link when both are set.
CREATE TABLE IF NOT EXISTS team_music (
  division_id  uuid NOT NULL REFERENCES divisions(id) ON DELETE CASCADE,
  player_ids   uuid[] NOT NULL,
  round_number integer NOT NULL,
  file_url     text,   -- private Vercel Blob URL of the MP3, played through /api/team-music
  file_name    text,   -- the file's original name, for display
  link         text,   -- a YouTube or Spotify URL in standard form (lib/team-music-links.ts)
  updated_at   timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (division_id, player_ids, round_number)
);

-- Event Registration (web/app/event-registration): a sign-up form an event's staff build
-- and embed on the tournament's own website (/embed/register/<form id>). Kept apart from
-- rosters and results: registering adds nobody to a division or team. One form per event.
-- questions: the ordered questions, each {id, type, label, help, required, options}
-- (web/lib/registration.ts); style: how the embed looks (accent, theme, button text).
CREATE TABLE IF NOT EXISTS registration_forms (
  id          uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  event_id    uuid NOT NULL UNIQUE REFERENCES events(id) ON DELETE CASCADE,
  title       text NOT NULL DEFAULT '',
  intro       text NOT NULL DEFAULT '',
  is_open     boolean NOT NULL DEFAULT false,
  questions   jsonb NOT NULL DEFAULT '[]',
  style       jsonb NOT NULL DEFAULT '{}',
  created_at  timestamptz NOT NULL DEFAULT now(),
  updated_at  timestamptz NOT NULL DEFAULT now()
);

-- One signed-in account's registration for a form, always as the account's linked player
-- (an account with no player can't register). name is the player's name when they
-- registered. answers is keyed by question id (a per-division answer by division id inside
-- it, a meals answer by date). paid is set by hand by staff in the Event Registration tool
-- (payment itself happens outside the app).
CREATE TABLE IF NOT EXISTS registrations (
  id            uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  form_id       uuid NOT NULL REFERENCES registration_forms(id) ON DELETE CASCADE,
  user_id       uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  player_id     uuid NOT NULL REFERENCES players(id) ON DELETE RESTRICT,
  name          text NOT NULL,
  email         text,
  answers       jsonb NOT NULL DEFAULT '{}',
  paid          boolean NOT NULL DEFAULT false,
  paid_at       timestamptz,
  paid_by       uuid REFERENCES users(id) ON DELETE SET NULL,
  payment_note  text NOT NULL DEFAULT '',
  created_at    timestamptz NOT NULL DEFAULT now(),
  updated_at    timestamptz NOT NULL DEFAULT now(),
  UNIQUE (form_id, user_id)
);
CREATE INDEX IF NOT EXISTS idx_registrations_form_id ON registrations(form_id);

-- Payments (web/lib/registration-payment.ts): the packages players pick from and the ways
-- to pay, shown in the form's Pay tab. Payment goes straight to the organizers (Venmo,
-- Revolut, bank transfer, PayPal); the app only shows the details, amounts and notes.
-- payment: {packages: [{id, name, description, prices: {USD: 120, COP: 450000}}], packageCurrencies: [USD, COP],
--           methods: [{id, type, currencies, username, ..., feePercent, feeFixed, instructions}],
--           donations: {enabled, intro, amounts: {USD: [10, 25, 50]}}}  (the Donate tab: no sign-in, nothing recorded)
ALTER TABLE registration_forms ADD COLUMN IF NOT EXISTS payment jsonb NOT NULL DEFAULT '{}';
-- The package the player picked in the Pay tab (or staff set), by its id in the form's
-- payment; package_name as it was then, so one renamed or removed later still reads right.
ALTER TABLE registrations ADD COLUMN IF NOT EXISTS package_id text;
ALTER TABLE registrations ADD COLUMN IF NOT EXISTS package_name text NOT NULL DEFAULT '';
-- What staff recorded as received when ticking Paid (null: ticked before amounts were
-- kept); the player's total minus it is what's still owed.
ALTER TABLE registrations ADD COLUMN IF NOT EXISTS paid_amount numeric;
ALTER TABLE registrations ADD COLUMN IF NOT EXISTS paid_currency text;
-- A live copy of the registrations in a Google Sheet (web/lib/registration-sheet.ts),
-- written by the app's service account after every change:
-- {spreadsheetId, tab, locale, lastSyncedAt, lastError}; '{}' = no sheet linked.
ALTER TABLE registration_forms ADD COLUMN IF NOT EXISTS sheet jsonb NOT NULL DEFAULT '{}';

-- The Judging Trainer's Detailed Examples: YouTube videos of what each judge's buttons
-- mean. section: a note type (lib/judging.ts), or 'difficulty' for the Difficulty judge's
-- one section (EXAMPLE_SECTIONS in web/lib/judging-examples.ts).
CREATE TABLE IF NOT EXISTS judging_examples (
  id                uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  section           text NOT NULL,
  youtube_id        text NOT NULL,
  start_seconds     integer NOT NULL DEFAULT 0,
  short_description text NOT NULL,
  description       text NOT NULL DEFAULT '',
  sort_order        integer NOT NULL DEFAULT 0,
  created_at        timestamptz NOT NULL DEFAULT now(),
  updated_at        timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_judging_examples_section ON judging_examples(section, sort_order);
-- Where the clip stops playing (null = the video's end).
ALTER TABLE judging_examples ADD COLUMN IF NOT EXISTS end_seconds integer;
-- A Difficulty example's mark: where the move sits on the numberline (0 bottom to 1 top)
-- and its completion ('good', 'average' or 'bad'). Both null = no mark; set together.
ALTER TABLE judging_examples ADD COLUMN IF NOT EXISTS diff_position double precision;
ALTER TABLE judging_examples ADD COLUMN IF NOT EXISTS diff_rating text;

-- The embed's sign-in hand-off (web/lib/registration-queries.ts): the embed makes a random
-- code and opens /register/<form>/connect?n=<code>; once the player has signed in there and
-- pressed Continue, a row here names their account, and the embed collects it as a token.
-- Good for 10 minutes (collecting again in that time is allowed, in case a reply is lost);
-- older rows are deleted. Not backed up.
CREATE TABLE IF NOT EXISTS registration_handoffs (
  nonce       text PRIMARY KEY,
  form_id     uuid NOT NULL REFERENCES registration_forms(id) ON DELETE CASCADE,
  user_id     uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  created_at  timestamptz NOT NULL DEFAULT now()
);
