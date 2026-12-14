import { pool } from './db';
import { isUniqueViolation } from './db-errors';

// A person giving their own account its player: picking themselves from the players
// (Profile, the registration form) or, when they aren't listed, creating their player.
// Callers turn the outcomes into text in their own words and language.

export type LinkOutcome = 'ok' | 'notFound' | 'taken' | 'alreadyLinked';

// Links the player to the account. A player that is itself an alias (a duplicate entry)
// links its main entry instead. onlyIfUnlinked: leave an account that already has a
// player alone (the registration form; Profile replaces the link).
export async function linkPlayerToAccount(userId: string, playerId: string, onlyIfUnlinked: boolean): Promise<LinkOutcome> {
  const selected = await pool.query<{ id: string; alias_id: string | null }>(
    'SELECT id, alias_id FROM players WHERE id::text = $1 AND NOT hidden',
    [playerId]
  );
  const row = selected.rows[0];
  if (!row) return 'notFound';
  try {
    const updated = await pool.query(
      `UPDATE users SET player_id = $1 WHERE id = $2${onlyIfUnlinked ? ' AND player_id IS NULL' : ''}`,
      [row.alias_id ?? row.id, userId]
    );
    return updated.rowCount ? 'ok' : 'alreadyLinked';
  } catch (err) {
    if (isUniqueViolation(err)) return 'taken';
    throw err;
  }
}

export type NewPlayer = { firstName: string; lastName: string; country: string | null };

export type CreateOutcome =
  | { kind: 'ok'; playerId: string }
  | { kind: 'nameRequired' | 'nameTooLong' | 'alreadyLinked' }
  // Visible players with the same name ("First Last · Country"): nothing was created.
  | { kind: 'sameName'; names: string[] };

// The new player's fields from a form or a call, trimmed.
export function readNewPlayer(raw: { first_name?: unknown; last_name?: unknown; country?: unknown }): NewPlayer {
  const text = (v: unknown) => (typeof v === 'string' ? v.trim().replace(/\s+/g, ' ') : '');
  return { firstName: text(raw.first_name), lastName: text(raw.last_name), country: text(raw.country) || null };
}

// Creates the account's player and links it, in one go. Unless confirmed, a visible
// player with the same name (case ignored) stops it, so the person can pick theirs.
export async function createPlayerForAccount(userId: string, player: NewPlayer, confirmed: boolean): Promise<CreateOutcome> {
  const { firstName, lastName, country } = player;
  if (!firstName || !lastName) return { kind: 'nameRequired' };
  if (firstName.length > 100 || lastName.length > 100 || (country?.length ?? 0) > 100) return { kind: 'nameTooLong' };

  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    // Lock the account row so two quick submits can't create two players.
    const user = await client.query<{ player_id: string | null }>('SELECT player_id FROM users WHERE id = $1 FOR UPDATE', [userId]);
    if (!user.rows[0] || user.rows[0].player_id) {
      await client.query('ROLLBACK');
      return { kind: 'alreadyLinked' };
    }

    if (!confirmed) {
      const same = await client.query<{ first_name: string; last_name: string; country: string | null }>(
        `SELECT first_name, last_name, country FROM players
         WHERE NOT hidden AND lower(first_name) = lower($1) AND lower(last_name) = lower($2)
         ORDER BY last_active DESC NULLS LAST LIMIT 5`,
        [firstName, lastName]
      );
      if (same.rows.length > 0) {
        await client.query('ROLLBACK');
        return {
          kind: 'sameName',
          names: same.rows.map((r) => [`${r.first_name} ${r.last_name}`, r.country].filter(Boolean).join(' · ')),
        };
      }
    }

    const now = new Date().toISOString();
    const created = await client.query<{ id: string }>(
      `INSERT INTO players
         (id, first_name, last_name, alias_id, gender, country, fpa_website_id, membership, created_at, last_active, hidden)
       VALUES (gen_random_uuid(), $1, $2, NULL, NULL, $3, NULL, NULL, $4, $4, false)
       RETURNING id`,
      [firstName, lastName, country, now]
    );
    await client.query('UPDATE users SET player_id = $1 WHERE id = $2', [created.rows[0].id, userId]);
    await client.query('COMMIT');
    return { kind: 'ok', playerId: created.rows[0].id };
  } catch (err) {
    await client.query('ROLLBACK').catch(() => {});
    throw err;
  } finally {
    client.release();
  }
}
