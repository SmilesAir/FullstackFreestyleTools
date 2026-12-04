import 'server-only';
import { pool } from './db';
import { isMissingTable } from './db-errors';
import type { JudgingExample } from './judging-examples';

// Every example, each section's in its order.
export async function listJudgingExamples(): Promise<JudgingExample[]> {
  try {
    const { rows } = await pool.query<JudgingExample>(
      // end_seconds and the diff_ columns are read this way so a table made before it was added still works.
      `SELECT id, section, youtube_id AS "youtubeId", start_seconds AS "startSeconds",
              (to_jsonb(e)->>'end_seconds')::int AS "endSeconds",
              (to_jsonb(e)->>'diff_position')::float8 AS "diffPosition", to_jsonb(e)->>'diff_rating' AS "diffRating",
              short_description AS "shortDescription", description
       FROM judging_examples e ORDER BY section, sort_order, created_at, id`
    );
    return rows;
  } catch (err) {
    // A database the schema hasn't been re-run on: the trainer opens without examples.
    if (!isMissingTable(err)) throw err;
    console.warn('judging_examples is missing: re-run backend/schema.sql');
    return [];
  }
}
