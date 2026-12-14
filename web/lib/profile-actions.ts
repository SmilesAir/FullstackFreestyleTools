'use server';

import { revalidatePath } from 'next/cache';
import { redirect } from 'next/navigation';
import { auth, signIn } from '@/auth';
import { disconnectLogin, isOAuthProvider, setConnectIntent } from './auth-logins';
import { pool } from './db';
import { createPlayerForAccount, linkPlayerToAccount, readNewPlayer } from './player-self-link';
import { sendDiscordDM } from './discord';
import { getT } from './i18n/server';

export type ActionState = { error: string | null };

async function currentUserId(): Promise<string> {
  const session = await auth();
  if (!session?.user?.id) redirect('/login');
  return session.user.id;
}

export async function linkPlayer(_prevState: ActionState, formData: FormData): Promise<ActionState> {
  const userId = await currentUserId();
  const playerId = String(formData.get('player_id') ?? '').trim();
  const t = await getT();
  if (!playerId) return { error: t.profile.pickPlayer };

  try {
    const outcome = await linkPlayerToAccount(userId, playerId, false);
    if (outcome === 'taken') return { error: t.profile.playerTaken };
    if (outcome !== 'ok') return { error: t.profile.linkFailed };
    return { error: null };
  } catch (err) {
    return { error: err instanceof Error ? err.message : t.profile.linkFailed };
  }
}

export type CreateOwnPlayerState = ActionState & { sameName?: string[] };

// A player who isn't in the database yet adds themselves (see lib/player-self-link.ts).
// When a player with the same name exists, their names come back (sameName) so the person
// can pick theirs instead, or send again with confirm=1 when none of them is them.
export async function createOwnPlayer(_prevState: CreateOwnPlayerState, formData: FormData): Promise<CreateOwnPlayerState> {
  const userId = await currentUserId();
  const t = await getT();
  const player = readNewPlayer({
    first_name: formData.get('first_name'),
    last_name: formData.get('last_name'),
    country: formData.get('country'),
  });
  let outcome;
  try {
    outcome = await createPlayerForAccount(userId, player, formData.get('confirm') === '1');
  } catch (err) {
    return { error: err instanceof Error ? err.message : t.profile.createFailed };
  }
  if (outcome.kind === 'sameName') return { error: null, sameName: outcome.names };
  if (outcome.kind !== 'ok') return { error: t.profile[outcome.kind] };
  revalidatePath('/profile');
  return { error: null };
}

// Starts a Google/Discord sign-in that connects that sign-in to this account (see
// lib/auth-logins.ts): afterwards it opens this account, whatever its email.
export async function connectSignIn(provider: string): Promise<void> {
  const userId = await currentUserId();
  if (!isOAuthProvider(provider)) return;
  await setConnectIntent(userId, provider);
  // Redirects to the provider, and from there back to Profile.
  await signIn(provider, { redirectTo: '/profile?connect=done' });
}

export async function disconnectSignIn(provider: string): Promise<ActionState> {
  const userId = await currentUserId();
  if (!isOAuthProvider(provider)) return { error: (await getT()).profile.unknownSignIn };
  const error = await disconnectLogin(userId, provider);
  if (!error) revalidatePath('/profile');
  return { error };
}

export async function unlinkPlayer() {
  const userId = await currentUserId();
  await pool.query('UPDATE users SET player_id = NULL WHERE id = $1', [userId]);
}

const DISCORD_ID_RE = /^\d{15,25}$/;

export async function setDiscordId(_prevState: ActionState, formData: FormData): Promise<ActionState> {
  const userId = await currentUserId();
  const raw = String(formData.get('discord_id') ?? '').trim();

  if (raw && !DISCORD_ID_RE.test(raw)) return { error: (await getT()).profile.badDiscordId };

  await pool.query('UPDATE users SET discord_id = $1 WHERE id = $2', [raw || null, userId]);
  return { error: null };
}

export async function sendTestDiscordDM(): Promise<ActionState> {
  const userId = await currentUserId();

  const result = await pool.query<{
    discord_id: string | null;
    first_name: string | null;
    last_name: string | null;
    country: string | null;
    membership: number | null;
  }>(
    `SELECT u.discord_id, p.first_name, p.last_name, p.country, p.membership
     FROM users u
     LEFT JOIN players p ON p.id = u.player_id
     WHERE u.id = $1`,
    [userId]
  );
  const row = result.rows[0];
  const t = await getT();
  if (!row?.discord_id) return { error: t.profile.setDiscordFirst };

  const lines = [t.discord.testDm];

  if (row.first_name) {
    lines.push('');
    lines.push(t.discord.testDmLinkedPlayer);
    lines.push(`${row.first_name} ${row.last_name}`);
    const details = [row.country, row.membership ? `FPA# ${row.membership}` : null].filter(Boolean).join(' · ');
    if (details) lines.push(details);
  } else {
    lines.push('');
    lines.push(t.discord.testDmNoPlayer);
  }

  const sent = await sendDiscordDM(row.discord_id, lines.join('\n'));

  return sent.ok ? { error: null } : { error: sent.error };
}
