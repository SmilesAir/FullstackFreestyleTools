import { NextResponse } from 'next/server';
import { pool } from '@/lib/db';
import { syncSheet } from '@/lib/registration-sheet';
import { sheetsConfigured } from '@/lib/google-sheets';

// Triggered by Vercel Cron once a day (see vercel.json): writes every linked Google
// Sheet again (lib/registration-sheet.ts), for any change whose live write was
// missed, e.g. one made on the local server. Only events not yet over. Vercel signs
// cron requests with CRON_SECRET; anything else is refused.
export async function GET(request: Request) {
  if (request.headers.get('authorization') !== `Bearer ${process.env.CRON_SECRET}`) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  }
  if (!sheetsConfigured()) return NextResponse.json({ ok: true, skipped: true });
  const { rows } = await pool.query<{ id: string }>(
    `SELECT f.id FROM registration_forms f JOIN events e ON e.id = f.event_id
     WHERE f.sheet ? 'spreadsheetId' AND e.end_date >= current_date - 1`
  );
  let failed = 0;
  for (const { id } of rows) if (await syncSheet(id)) failed++;
  return NextResponse.json({ ok: true, synced: rows.length - failed, failed });
}
