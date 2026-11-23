import { preflight, publicGet } from '@/lib/points-api';
import { getSyncPlayers } from '@/lib/sync-api';

// Every player, hidden ones included: { players: [{ id, firstName, lastName, country, fpaWebsiteId, aliasId, hidden }] }
export const OPTIONS = preflight;
export const GET = publicGet('sync', () => getSyncPlayers());
