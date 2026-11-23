import 'server-only';
import { pool } from './db';

// The sync API (/api/v1/sync/*): finished events and every player, for a mirror
// (fpa-api) that polls the manifest and fetches only what changed. The contract
// is fpa-api's docs/SYNC_API.md. A hash is md5 of the JSON text Postgres builds,
// so the payloads are built in SQL, once, and both the manifest and the payload
// endpoints read them from the same expression: they cannot disagree.
// Player ids are raw (no alias resolving): clients follow aliasId themselves.

export const SYNC_FORMAT_VERSION = 1;

// Visible divisions' teams in round 1 or later: what a finished event shows, and
// what decides whether it is finished.
const PLAYED_TEAMS = `
  SELECT d.event_id, d.id AS division_id, t.id, t.round_number, t.pool_id, t.place, t.points
  FROM divisions d JOIN teams t ON t.division_id = d.id
  WHERE d.is_hidden IS NOT TRUE AND t.round_number >= 1`;

// One row per finished event: (id, event_json). $1 is a uuid[] to keep only those
// events, or null for all of them. Finished: not a test, not playing, ended before
// today, has played teams in a visible division and every one of them is placed.
// Built bottom-up (team → pool → round → division → event) with GROUP BYs, not a
// subquery per row: the manifest builds every event, and per-row subqueries made
// the planner's estimate high enough to switch on JIT, which alone took ~0.8s.
const EVENT_JSON = `
  WITH finished AS (
    SELECT e.* FROM events e
    WHERE e.is_test = false AND e.is_playing = false AND e.end_date < current_date
      AND ($1::uuid[] IS NULL OR e.id = ANY($1::uuid[]))
      AND EXISTS (SELECT 1 FROM (${PLAYED_TEAMS}) p WHERE p.event_id = e.id)
      AND NOT EXISTS (SELECT 1 FROM (${PLAYED_TEAMS}) p WHERE p.event_id = e.id AND p.place IS NULL)
  ),
  team_rows AS (
    SELECT p.event_id, p.division_id, p.round_number, p.id, p.place,
           upper(regexp_replace(p.pool_id, '^pool', '', 'i')) AS pool,
           jsonb_build_object(
             'place', p.place,
             'points', p.points,
             'playerIds', COALESCE(tp.player_ids, '[]'::jsonb)
           ) AS team
    FROM (${PLAYED_TEAMS}) p
    JOIN finished f ON f.id = p.event_id
    LEFT JOIN (SELECT team_id, jsonb_agg(player_id ORDER BY id) AS player_ids FROM team_players GROUP BY team_id) tp ON tp.team_id = p.id
  ),
  pool_rows AS (
    SELECT event_id, division_id, round_number, pool, jsonb_agg(team ORDER BY place, id) AS teams
    FROM team_rows GROUP BY event_id, division_id, round_number, pool
  ),
  round_rows AS (
    SELECT event_id, division_id, round_number,
           jsonb_agg(jsonb_build_object('pool', pool, 'teams', teams) ORDER BY pool) AS pools
    FROM pool_rows GROUP BY event_id, division_id, round_number
  ),
  division_rows AS (
    SELECT r.event_id, d.id, d.division_name,
           jsonb_agg(jsonb_build_object('number', r.round_number, 'pools', r.pools) ORDER BY r.round_number) AS rounds
    FROM round_rows r JOIN divisions d ON d.id = r.division_id
    GROUP BY r.event_id, d.id, d.division_name
  ),
  event_divisions AS (
    SELECT event_id, jsonb_agg(jsonb_build_object('id', id, 'name', division_name, 'rounds', rounds) ORDER BY division_name, id) AS divisions
    FROM division_rows GROUP BY event_id
  )
  SELECT f.id, jsonb_build_object(
    'id', f.id,
    'name', f.event_name,
    'startDate', to_char(f.start_date, 'YYYY-MM-DD'),
    'endDate', to_char(f.end_date, 'YYYY-MM-DD'),
    'fpaId', f.fpa_id,
    'postName', f.post_name,
    'divisions', ed.divisions
  ) AS event_json
  FROM finished f JOIN event_divisions ed ON ed.event_id = f.id`;

// The players array, every player (hidden ones too), by id.
const PLAYERS_JSON = `
  SELECT COALESCE(jsonb_agg(jsonb_build_object(
    'id', id,
    'firstName', first_name,
    'lastName', last_name,
    'country', country,
    'fpaWebsiteId', fpa_website_id,
    'aliasId', alias_id,
    'hidden', hidden
  ) ORDER BY id), '[]'::jsonb) AS players
  FROM players`;

export async function getSyncManifest() {
  const [players, events] = await Promise.all([
    pool.query<{ hash: string; count: number }>(`SELECT md5(players::text) AS hash, jsonb_array_length(players) AS count FROM (${PLAYERS_JSON}) x`),
    pool.query<{ id: string; hash: string }>(`SELECT id, md5(event_json::text) AS hash FROM (${EVENT_JSON}) x ORDER BY id`, [null]),
  ]);
  return {
    formatVersion: SYNC_FORMAT_VERSION,
    generatedAt: new Date().toISOString(),
    players: { hash: players.rows[0].hash, count: players.rows[0].count },
    events: Object.fromEntries(events.rows.map((r) => [r.id, r.hash])),
  };
}

// The given finished events, in the order of `ids` (already deduped); unknown or
// unfinished ones are left out.
export async function getSyncEvents(ids: string[]) {
  const result = await pool.query<{ event_json: unknown }>(
    `SELECT x.event_json FROM unnest($1::uuid[]) WITH ORDINALITY AS w(id, n)
     JOIN (${EVENT_JSON}) x ON x.id = w.id
     ORDER BY w.n`,
    [ids]
  );
  return { events: result.rows.map((r) => r.event_json) };
}

export async function getSyncPlayers() {
  const result = await pool.query<{ players: unknown[] }>(PLAYERS_JSON);
  return { players: result.rows[0].players };
}
