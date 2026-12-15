import 'server-only';
import { after } from 'next/server';
import { pool } from './db';
import { getMode } from './db-mode';
import { dictionaries } from './i18n/dictionaries';
import { DEFAULT_LOCALE, isLocale, type Locale } from './i18n/locales';
import { divisionTeammates } from './registration';
import { registrationRows } from './registration-export';
import { getForm, listRegistrations, playerNames } from './registration-queries';
import { SheetError, ensureTab, replaceTab, sheetsConfigured, type SheetErrorCode } from './google-sheets';

// A form's registrations, copied live into a Google Sheet tab: after every change
// to a registration (or the form's questions) the whole tab is written again, so
// it always matches the Registrations tab, and one failed write is mended by the
// next. One way only: edits made in the sheet are written over. A daily cron
// (api/cron/registration-sheets) catches up on anything missed.

// registration_forms.sheet; {} when no sheet is linked. locale: the language of
// whoever linked it, for the headers and Yes/No.
export type SheetLink = {
  spreadsheetId: string;
  tab: string;
  locale: Locale;
  lastSyncedAt: string | null;
  lastError: SheetErrorCode | null;
};

export const SHEET_TAB = 'Registrations';

export function cleanSheetLink(raw: unknown): SheetLink | null {
  const s = (raw ?? {}) as Partial<SheetLink>;
  if (typeof s.spreadsheetId !== 'string' || !s.spreadsheetId) return null;
  return {
    spreadsheetId: s.spreadsheetId,
    tab: typeof s.tab === 'string' && s.tab ? s.tab : SHEET_TAB,
    locale: isLocale(s.locale) ? s.locale : DEFAULT_LOCALE,
    lastSyncedAt: typeof s.lastSyncedAt === 'string' ? s.lastSyncedAt : null,
    lastError: s.lastError === 'not_shared' || s.lastError === 'not_found' || s.lastError === 'other' ? s.lastError : null,
  };
}

export async function getSheetLink(formId: string): Promise<SheetLink | null> {
  const { rows } = await pool.query<{ sheet: unknown }>('SELECT sheet FROM registration_forms WHERE id = $1', [formId]);
  return cleanSheetLink(rows[0]?.sheet);
}

// Writes the form's registrations into the linked tab. Throws a SheetError when Google refuses.
export async function writeSheet(formId: string, link: Pick<SheetLink, 'spreadsheetId' | 'tab' | 'locale'>): Promise<void> {
  const form = await getForm(formId);
  if (!form) throw new SheetError('other', 'Form not found');
  const registrations = await listRegistrations(form.id);
  const names = await playerNames(registrations.flatMap((r) => Object.values(divisionTeammates(form, r.answers)).flat()));
  const rows = registrationRows(form, registrations, names, dictionaries[link.locale].eventRegistration, link.locale);
  const sheetId = await ensureTab(link.spreadsheetId, link.tab);
  await replaceTab(link.spreadsheetId, sheetId, rows);
}

// Syncs a linked form now, recording when, or why it failed. Never throws.
export async function syncSheet(formId: string): Promise<SheetErrorCode | null> {
  const link = await getSheetLink(formId);
  if (!link || !sheetsConfigured()) return null;
  let error: SheetErrorCode | null = null;
  try {
    await writeSheet(formId, link);
  } catch (e) {
    error = e instanceof SheetError ? e.code : 'other';
    console.error('[registration-sheet] sync failed', formId, e instanceof Error ? e.message : e);
  }
  // Only while still linked to the same sheet (it may have been unlinked meanwhile).
  await pool.query(
    `UPDATE registration_forms
     SET sheet = sheet || jsonb_build_object('lastSyncedAt', CASE WHEN $3::text IS NULL THEN to_jsonb(now()) ELSE sheet->'lastSyncedAt' END, 'lastError', $3::text)
     WHERE id = $1 AND sheet->>'spreadsheetId' = $2`,
    [formId, link.spreadsheetId, error]
  );
  return error;
}

const globalForSheetSync = globalThis as unknown as { sheetSync?: Map<string, { again: boolean }> };

// Call after a change to a form's registrations has been saved: the sheet is written
// once the action has answered. One write per form at a time; a change made meanwhile
// is written once it's done (each write reads the newest rows). Not on the local
// server: the hosted site's cron picks it up after the next sync.
export function queueSheetSync(formId: string | null | undefined) {
  if (!formId || !sheetsConfigured() || getMode() === 'local') return;
  after(() => run(formId));
}

async function run(formId: string) {
  const running = (globalForSheetSync.sheetSync ??= new Map());
  const state = running.get(formId);
  if (state) {
    state.again = true;
    return;
  }
  const mine = { again: false };
  running.set(formId, mine);
  try {
    do {
      mine.again = false;
      await syncSheet(formId);
    } while (mine.again);
  } finally {
    running.delete(formId);
  }
}
