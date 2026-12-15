'use client';

import { useLocale } from '@/lib/i18n/client';
import { INTL_LOCALE } from '@/lib/i18n/locales';
import { packageCurrenciesOf, packagePrices, type PaymentSettings } from '@/lib/registration-payment';

// The form's packages as cards to pick one from, each with its prices and description:
// the Register tab's Package question, and the Pay tab of forms without one.
export function PackageChoices({
  payment,
  selectedId,
  onChoose,
  name,
}: {
  payment: PaymentSettings;
  selectedId: string | null;
  onChoose: (packageId: string) => void;
  name: string; // the radio group's
}) {
  const intl = INTL_LOCALE[useLocale()];
  const currencies = packageCurrenciesOf(payment);
  return (
    <div className="flex flex-col gap-2">
      {payment.packages.map((p) => (
        <label
          key={p.id}
          className={`flex cursor-pointer items-start gap-3 rounded border p-3 text-sm ${
            p.id === selectedId ? 'border-[var(--accent)] ring-1 ring-[var(--accent)]' : 'border-[var(--line)]'
          }`}
        >
          <input type="radio" name={name} checked={p.id === selectedId} onChange={() => onChoose(p.id)} className="mt-1 accent-[var(--accent)]" />
          <span className="flex min-w-0 flex-1 flex-col gap-0.5">
            <span className="flex flex-wrap items-baseline justify-between gap-x-3">
              <span className="font-semibold">{p.name}</span>
              <span className="font-medium">{packagePrices(intl, p, currencies)}</span>
            </span>
            {p.description && <span className="whitespace-pre-line text-xs text-[var(--muted)]">{p.description}</span>}
          </span>
        </label>
      ))}
    </div>
  );
}
