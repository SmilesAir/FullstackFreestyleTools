'use client';

import { useState } from 'react';
import { useLocale, useT } from '@/lib/i18n/client';

// The Registered Names tab, in the staff tool and in the players' form (whose theme sets
// --line, --muted and --field; the tool's greys are the fallbacks): everyone registered, one per line in alphabetical order, to copy
// elsewhere: the button copies them all, and a selection dragged over the table copies
// just the names it covers.
export function NamesList({ names }: { names: string[] }) {
  const tr = useT().eventRegistration;
  const locale = useLocale();
  const [copied, setCopied] = useState(false);
  const sorted = [...names].sort((a, b) => a.localeCompare(b, locale, { sensitivity: 'base' }));
  const text = sorted.join('\n');

  const copy = async () => {
    try {
      await navigator.clipboard.writeText(text);
      setCopied(true);
    } catch {
      // Refused, as in an iframe without allow="clipboard-write": the names can still be selected.
      setCopied(false);
    }
  };

  if (!names.length) return <p className="rounded border border-dashed border-[var(--line,var(--color-gray-300))] p-6 text-sm text-[var(--muted,var(--color-gray-500))]">{tr.namesEmpty}</p>;

  return (
    <section className="flex max-w-md flex-col gap-2 text-sm">
      <div className="flex items-center gap-3">
        <button
          type="button"
          onClick={copy}
          className="cursor-pointer rounded border border-[var(--line,var(--color-gray-300))] px-3 py-1.5 text-sm hover:bg-[var(--field,var(--color-gray-50))]"
        >
          {copied ? tr.copiedShort : tr.namesCopyAll}
        </button>
        <span className="text-[var(--muted,var(--color-gray-500))]">{tr.namesCount(names.length)}</span>
      </div>
      <div className="overflow-x-auto rounded border border-[var(--line,var(--color-gray-200))]">
        <table className="min-w-full text-left text-sm">
          <thead className="bg-[var(--field,var(--color-gray-50))] text-[var(--muted,var(--color-gray-600))] select-none">
            <tr>
              <th className="w-10 px-3 py-2 text-right font-medium">#</th>
              <th className="px-3 py-2 font-medium">{tr.name}</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-[var(--line,var(--color-gray-200))]">
            {sorted.map((name, i) => (
              <tr key={i}>
                {/* Not selectable, so a dragged selection copies just the names. */}
                <td className="px-3 py-1.5 text-right text-[var(--muted,var(--color-gray-400))] tabular-nums select-none">{i + 1}</td>
                <td className="px-3 py-1.5">{name}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </section>
  );
}
