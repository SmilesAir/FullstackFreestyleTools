'use server';

import { getCurrentUserAccess } from './authz';
import { pool } from './db';
import { isMissingColumn, isMissingTable } from './db-errors';
import { isUuid } from './db-guard';
import { getMode } from './db-mode';
import { getT } from './i18n/server';
import {
  isExampleSection,
  MAX_DESCRIPTION,
  MAX_SHORT_DESCRIPTION,
  parseDiffMark,
  parseExampleClip,
  type ExampleInput,
  type JudgingExample,
} from './judging-examples';
import { listJudgingExamples } from './judging-examples-queries';

// `examples` is the whole list after the change; `id` the example added.
export type ExampleResult = { error: string } | { error: null; examples: JudgingExample[]; id?: string };

// Runs a change for someone with the Judge Trainer Editor permission, then reads the
// list again. `change` answers an error, or what it did.
async function edit(change: () => Promise<{ error: string | null; id?: string }>): Promise<ExampleResult> {
  const t = (await getT()).trainer.examples;
  const access = await getCurrentUserAccess();
  if (!access || (!access.isAdmin && !access.permissions.has('judge_trainer_editor'))) return { error: t.noAccess };
  // The local database's examples are never sent to Neon.
  if (getMode() === 'local') return { error: t.notOnLocal };
  try {
    const done = await change();
    if (done.error !== null) return { error: done.error };
    return { error: null, examples: await listJudgingExamples(), id: done.id };
  } catch (err) {
    console.error('Could not save the judging example', err);
    return { error: isMissingTable(err) || isMissingColumn(err) ? t.noTable : t.saveFailed };
  }
}

type Cleaned = { error: string } | { error: null; values: (string | number | null)[] };

// The values to save, in the order the INSERT and UPDATE below list them.
async function clean(section: string, input: ExampleInput): Promise<Cleaned> {
  const t = (await getT()).trainer.examples;
  const parsed = parseExampleClip(String(input?.link ?? ''), String(input?.end ?? ''));
  if (parsed.error !== null) return { error: t[parsed.error] };
  const { youtubeId, startSeconds, endSeconds } = parsed.clip;
  const shortDescription = String(input.shortDescription ?? '').trim();
  if (!shortDescription) return { error: t.needsShort };
  if (shortDescription.length > MAX_SHORT_DESCRIPTION) return { error: t.shortMax(MAX_SHORT_DESCRIPTION) };
  const description = String(input.description ?? '').trim();
  if (description.length > MAX_DESCRIPTION) return { error: t.longMax(MAX_DESCRIPTION) };
  const mark = parseDiffMark(section, input.diffPosition, input.diffRating);
  if (mark.error !== null) return { error: t[mark.error] };
  const { diffPosition, diffRating } = mark.mark;
  return { error: null, values: [youtubeId, startSeconds, endSeconds, shortDescription, description, diffPosition, diffRating] };
}

// Adds an example at the end of its section.
export async function addExample(section: string, input: ExampleInput): Promise<ExampleResult> {
  return edit(async () => {
    if (!isExampleSection(section)) return { error: (await getT()).errors.invalidRequest };
    const cleaned = await clean(section, input);
    if (cleaned.error !== null) return cleaned;
    const { rows } = await pool.query<{ id: string }>(
      `INSERT INTO judging_examples (section, youtube_id, start_seconds, end_seconds, short_description, description, diff_position, diff_rating, sort_order)
       SELECT $1::text, $2::text, $3::int, $4::int, $5::text, $6::text, $7::float8, $8::text, COALESCE(MAX(sort_order), 0) + 1
       FROM judging_examples WHERE section = $1::text
       RETURNING id`,
      [section, ...cleaned.values]
    );
    return { error: null, id: rows[0].id };
  });
}

export async function updateExample(id: string, input: ExampleInput): Promise<ExampleResult> {
  return edit(async () => {
    if (!isUuid(id)) return { error: (await getT()).errors.invalidRequest };
    const { rows } = await pool.query<{ section: string }>('SELECT section FROM judging_examples WHERE id = $1', [id]);
    if (!rows[0]) return { error: (await getT()).errors.notFound };
    const cleaned = await clean(rows[0].section, input);
    if (cleaned.error !== null) return cleaned;
    const result = await pool.query(
      `UPDATE judging_examples
       SET youtube_id = $2, start_seconds = $3, end_seconds = $4, short_description = $5, description = $6,
           diff_position = $7, diff_rating = $8, updated_at = now()
       WHERE id = $1`,
      [id, ...cleaned.values]
    );
    return { error: result.rowCount ? null : (await getT()).errors.notFound };
  });
}

export async function deleteExample(id: string): Promise<ExampleResult> {
  return edit(async () => {
    if (!isUuid(id)) return { error: (await getT()).errors.invalidRequest };
    await pool.query('DELETE FROM judging_examples WHERE id = $1', [id]);
    return { error: null };
  });
}

// Moves an example one place up (-1) or down (1) in its section, numbering the
// section afresh. At an end its place doesn't change.
export async function moveExample(id: string, by: -1 | 1): Promise<ExampleResult> {
  return edit(async () => {
    if (!isUuid(id) || (by !== -1 && by !== 1)) return { error: (await getT()).errors.invalidRequest };
    // Sorting the moved one 1.5 places over puts it just past its neighbour.
    await pool.query(
      `WITH placed AS (
         SELECT e.id, row_number() OVER (ORDER BY e.sort_order, e.created_at, e.id) AS n
         FROM judging_examples e
         WHERE e.section = (SELECT section FROM judging_examples WHERE id = $1::uuid)
       ), renumbered AS (
         SELECT id, row_number() OVER (ORDER BY CASE WHEN id = $1::uuid THEN n + 1.5 * $2::int ELSE n END) AS n
         FROM placed
       )
       UPDATE judging_examples e SET sort_order = r.n FROM renumbered r WHERE e.id = r.id`,
      [id, by]
    );
    return { error: null };
  });
}

// Puts a section's examples in the order given (dragged in the list). Ids that aren't in
// the section are ignored; any of the section's examples left out (one another editor
// has just added, say) keep their order after the ones given.
export async function reorderExamples(section: string, ids: string[]): Promise<ExampleResult> {
  return edit(async () => {
    if (!isExampleSection(section) || !Array.isArray(ids) || ids.length > 1000 || !ids.every(isUuid))
      return { error: (await getT()).errors.invalidRequest };
    await pool.query(
      `WITH given AS (
         SELECT g.id, g.n FROM unnest($2::uuid[]) WITH ORDINALITY AS g(id, n)
       ), placed AS (
         SELECT e.id, row_number() OVER (ORDER BY g.n NULLS LAST, e.sort_order, e.created_at, e.id) AS n
         FROM judging_examples e LEFT JOIN given g ON g.id = e.id
         WHERE e.section = $1::text
       )
       UPDATE judging_examples e SET sort_order = p.n FROM placed p WHERE e.id = p.id`,
      [section, ids]
    );
    return { error: null };
  });
}
