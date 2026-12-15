'use client';

import { useState, useTransition } from 'react';
import { useRouter } from 'next/navigation';
import { useLocale, useT } from '@/lib/i18n/client';
import { formatShortDateTime } from '@/lib/i18n/format';
import { linkSheet, syncSheetNow, unlinkSheet, type ActionResult } from '@/lib/registration-actions';
import type { SheetLink } from '@/lib/registration-sheet';

const button = 'cursor-pointer rounded border border-gray-300 px-3 py-1.5 text-sm hover:bg-gray-50 disabled:cursor-default disabled:opacity-50';

// The Registrations tab's Google Sheet: link one (shared with the app's service
// account), see when it was last written, write it now, or unlink it.
// email: the service account's address; null when the server has no Google credentials.
export function SheetSync({ formId, link, email }: { formId: string; link: SheetLink | null; email: string | null }) {
  const tr = useT().eventRegistration;
  const locale = useLocale();
  const router = useRouter();
  const [url, setUrl] = useState('');
  const [copied, setCopied] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();
  const [doing, setDoing] = useState<'link' | 'sync' | 'unlink' | null>(null);

  const act = (what: 'link' | 'sync' | 'unlink', run: () => Promise<ActionResult>) => {
    setDoing(what);
    setError(null);
    startTransition(async () => {
      const result = await run();
      setError(result.error);
      if (!result.error && what === 'link') setUrl('');
      router.refresh();
    });
  };

  const copy = async () => {
    if (!email) return;
    await navigator.clipboard.writeText(email);
    setCopied(true);
  };

  return (
    <section className="flex flex-col gap-2 rounded border border-gray-200 p-4 text-sm">
      <h2 className="font-semibold">{tr.sheetTitle}</h2>
      {!email ? (
        <p className="text-gray-500">{tr.sheetNotConfigured}</p>
      ) : link ? (
        <>
          <div className="flex flex-wrap items-center gap-3">
            <a
              href={`https://docs.google.com/spreadsheets/d/${link.spreadsheetId}/edit`}
              target="_blank"
              rel="noreferrer"
              className="text-blue-700 underline"
            >
              {tr.sheetOpen}
            </a>
            <span className="text-gray-500">
              {link.lastSyncedAt ? tr.sheetLastSynced(formatShortDateTime(locale, link.lastSyncedAt)) : tr.sheetNeverSynced}
            </span>
            <button type="button" disabled={pending} onClick={() => act('sync', () => syncSheetNow(formId))} className={button}>
              {pending && doing === 'sync' ? tr.sheetSyncing : tr.sheetSyncNow}
            </button>
            <button
              type="button"
              disabled={pending}
              onClick={() => confirm(tr.sheetUnlinkConfirm) && act('unlink', () => unlinkSheet(formId))}
              className={button}
            >
              {tr.sheetUnlink}
            </button>
          </div>
          {link.lastError && !error && <p className="text-amber-700">{tr.sheetErrors[link.lastError](email)}</p>}
        </>
      ) : (
        <>
          <p className="max-w-3xl text-gray-600">{tr.sheetIntro}</p>
          <div className="flex flex-wrap items-center gap-2">
            <span>{tr.sheetStep1}</span>
            <code className="rounded bg-gray-100 px-2 py-1 text-xs">{email}</code>
            <button type="button" onClick={copy} className={button}>
              {copied ? tr.copied : tr.copyCode}
            </button>
          </div>
          <form
            className="flex flex-wrap items-center gap-2"
            onSubmit={(e) => {
              e.preventDefault();
              act('link', () => linkSheet(formId, url));
            }}
          >
            <span>{tr.sheetStep2}</span>
            <input
              value={url}
              onChange={(e) => setUrl(e.target.value)}
              placeholder={tr.sheetLinkPlaceholder}
              className="w-96 max-w-full rounded border border-gray-300 px-3 py-1.5 text-sm"
            />
            <button
              type="submit"
              disabled={pending || !url.trim()}
              className="cursor-pointer rounded bg-blue-600 px-4 py-1.5 text-sm font-medium text-white hover:bg-blue-700 disabled:cursor-default disabled:opacity-50"
            >
              {pending && doing === 'link' ? tr.sheetLinking : tr.sheetLink}
            </button>
          </form>
        </>
      )}
      {error && <p className="text-red-600">{error}</p>}
    </section>
  );
}
