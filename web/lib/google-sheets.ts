import 'server-only';
import { JWT } from 'google-auth-library';

// Writing to Google Sheets as the app's service account (GOOGLE_SA_EMAIL and
// GOOGLE_SA_KEY, the key's private_key; "\n" in it is read as a line break). An
// organizer shares their sheet with that address as Editor; the app can then
// write to it, and to nothing else. Without the two variables, sheets aren't
// offered (sheetsConfigured() is false).

export const serviceAccountEmail = () => process.env.GOOGLE_SA_EMAIL?.trim() || null;
const serviceAccountKey = () => process.env.GOOGLE_SA_KEY?.replace(/\\n/g, '\n').trim() || null;
export const sheetsConfigured = () => !!serviceAccountEmail() && !!serviceAccountKey();

// Why Google refused: not shared with the service account, no such sheet, or anything else.
export type SheetErrorCode = 'not_shared' | 'not_found' | 'other';
export class SheetError extends Error {
  constructor(public code: SheetErrorCode, message: string) {
    super(message);
  }
}

const globalForSheets = globalThis as unknown as { sheetsJwt?: JWT };

function client(): JWT {
  const email = serviceAccountEmail();
  const key = serviceAccountKey();
  if (!email || !key) throw new SheetError('other', 'Google Sheets is not set up on this server');
  return (globalForSheets.sheetsJwt ??= new JWT({ email, key, scopes: ['https://www.googleapis.com/auth/spreadsheets'] }));
}

async function call<T>(path: string, init?: { method: string; body: unknown }): Promise<T> {
  const { token } = await client().getAccessToken();
  const response = await fetch(`https://sheets.googleapis.com/v4/spreadsheets/${path}`, {
    method: init?.method ?? 'GET',
    headers: { Authorization: `Bearer ${token}`, ...(init ? { 'Content-Type': 'application/json' } : {}) },
    body: init ? JSON.stringify(init.body) : undefined,
    cache: 'no-store',
  });
  if (!response.ok) {
    const detail = await response.json().catch(() => null);
    const message = String(detail?.error?.message ?? response.statusText).slice(0, 300);
    throw new SheetError(response.status === 403 ? 'not_shared' : response.status === 404 ? 'not_found' : 'other', message);
  }
  return response.json() as Promise<T>;
}

// The id from a sheet's link (docs.google.com/spreadsheets/d/<id>/edit...), or the id itself.
export function parseSpreadsheetId(input: unknown): string | null {
  const text = String(input ?? '').trim();
  const id = text.match(/\/spreadsheets\/d\/([A-Za-z0-9_-]+)/)?.[1] ?? text;
  return /^[A-Za-z0-9_-]{20,100}$/.test(id) ? id : null;
}

export const spreadsheetUrl = (id: string) => `https://docs.google.com/spreadsheets/d/${id}/edit`;

// The tab's sheetId, adding the tab when the sheet has none by that name.
export async function ensureTab(spreadsheetId: string, title: string): Promise<number> {
  const found = await call<{ sheets: { properties: { sheetId: number; title: string } }[] }>(
    `${spreadsheetId}?fields=sheets.properties(sheetId,title)`
  );
  const tab = found.sheets.find((s) => s.properties.title === title);
  if (tab) return tab.properties.sheetId;
  const added = await call<{ replies: { addSheet: { properties: { sheetId: number } } }[] }>(`${spreadsheetId}:batchUpdate`, {
    method: 'POST',
    body: { requests: [{ addSheet: { properties: { title } } }] },
  });
  return added.replies[0].addSheet.properties.sheetId;
}

// Replaces everything in the tab with these rows, the first one a bold, frozen
// header. One request, so the sheet is never seen half written.
export async function replaceTab(spreadsheetId: string, sheetId: number, rows: string[][]): Promise<void> {
  const width = Math.max(1, ...rows.map((r) => r.length));
  await call(`${spreadsheetId}:batchUpdate`, {
    method: 'POST',
    body: {
      requests: [
        // Clear the tab's values and formats (a column that's gone leaves nothing behind).
        { updateCells: { range: { sheetId }, fields: 'userEnteredValue,userEnteredFormat' } },
        // The grid must hold the rows: a new tab has 1000 rows and 26 columns.
        {
          updateSheetProperties: {
            properties: { sheetId, gridProperties: { frozenRowCount: 1, columnCount: Math.max(26, width), rowCount: Math.max(1000, rows.length + 1) } },
            fields: 'gridProperties(frozenRowCount,columnCount,rowCount)',
          },
        },
        {
          updateCells: {
            start: { sheetId, rowIndex: 0, columnIndex: 0 },
            fields: 'userEnteredValue,userEnteredFormat.textFormat.bold',
            rows: rows.map((row, i) => ({
              values: row.map((text) => ({
                userEnteredValue: { stringValue: text },
                ...(i === 0 ? { userEnteredFormat: { textFormat: { bold: true } } } : {}),
              })),
            })),
          },
        },
      ],
    },
  });
}
