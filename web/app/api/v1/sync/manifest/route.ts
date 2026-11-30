import { preflight, publicGet } from '@/lib/points-api';
import { getSyncManifest } from '@/lib/sync-api';

// What a mirror polls: { formatVersion, generatedAt, players: { hash, count }, events: { [eventId]: hash } }
export const OPTIONS = preflight;
export const GET = publicGet('sync', () => getSyncManifest());
