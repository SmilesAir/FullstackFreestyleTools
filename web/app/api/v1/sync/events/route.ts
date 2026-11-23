import { badRequest, preflight, publicGet } from '@/lib/points-api';
import { getSyncEvents } from '@/lib/sync-api';

// Finished events by id: ?ids=<id>,<id>,… (1 to 50) → { events: [...] }, in the
// order asked, unknown or unfinished ones left out.
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const MAX_IDS = 50;

export const OPTIONS = preflight;
export const GET = publicGet('sync', async (request) => {
  const raw = new URL(request.url).searchParams.get('ids');
  const ids = raw ? raw.split(',').map((s) => s.trim()) : [];
  if (ids.length === 0) return badRequest('ids is required: a comma-separated list of 1 to 50 event ids.');
  if (ids.length > MAX_IDS) return badRequest(`At most ${MAX_IDS} ids per call.`);
  if (!ids.every((id) => UUID.test(id))) return badRequest('Every id must be a UUID.');
  // Lower case so a repeat in another case is still one event.
  return getSyncEvents([...new Set(ids.map((id) => id.toLowerCase()))]);
});
