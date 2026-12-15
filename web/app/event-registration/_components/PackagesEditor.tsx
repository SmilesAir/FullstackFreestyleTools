'use client';

import { useT } from '@/lib/i18n/client';
import { newPaymentId, type PaymentPackage } from '@/lib/registration-payment';
import { CurrencyPicker } from './CurrencyPicker';

const moveItem = <T,>(list: T[], index: number, by: number) => {
  const next = [...list];
  const [item] = next.splice(index, 1);
  next.splice(Math.max(0, Math.min(next.length, index + by)), 0, item);
  return next;
};

// The packages players pick from in the form's Package question: the currencies they're
// priced in, then each package's name, description and prices, in the order players see
// them. waysToPay: the currencies the ways to pay take (the default, and named in the help).
export function PackagesEditor({
  packages,
  currencies,
  waysToPay,
  onChange,
}: {
  packages: PaymentPackage[];
  currencies: string[]; // [] until ticked: the ways to pay's
  waysToPay: string[];
  onChange: (change: { packages?: PaymentPackage[]; packageCurrencies?: string[] }) => void;
}) {
  const tr = useT().eventRegistration;
  const pricedIn = currencies.length ? currencies : waysToPay;
  const setPackages = (next: PaymentPackage[]) => onChange({ packages: next });
  const update = (id: string, change: Partial<PaymentPackage>) => setPackages(packages.map((p) => (p.id === id ? { ...p, ...change } : p)));
  const input = 'w-full rounded border border-gray-300 px-2 py-1.5 text-sm';
  const small = 'cursor-pointer rounded px-2 py-1 text-xs text-gray-600 hover:bg-gray-100 disabled:cursor-default disabled:opacity-30';

  return (
    <div className="flex flex-col gap-3">
      <p className="text-xs text-gray-500">{tr.packagesHelp}</p>
      <div className="flex flex-col gap-1 text-xs text-gray-600">
        {tr.currencies}
        <CurrencyPicker value={pricedIn} onChange={(next) => onChange({ packageCurrencies: next })} label={tr.currencies} />
        <span className="text-gray-500">{tr.pricesHelp(waysToPay.join(', '))}</span>
      </div>
      {packages.length === 0 && <p className="rounded border border-dashed border-gray-300 p-4 text-sm text-gray-500">{tr.noPackages}</p>}
      {packages.map((p, i) => (
        <div key={p.id} className="flex flex-col gap-2 rounded border border-gray-200 p-3">
          <div className="flex items-center gap-2">
            <input value={p.name} onChange={(e) => update(p.id, { name: e.target.value })} placeholder={tr.packageName} aria-label={tr.packageName} className={`${input} font-medium`} maxLength={100} />
            <span className="ml-auto flex">
              <button type="button" className={small} onClick={() => setPackages(moveItem(packages, i, -1))} disabled={i === 0} aria-label={tr.moveUp}>
                ↑
              </button>
              <button type="button" className={small} onClick={() => setPackages(moveItem(packages, i, 1))} disabled={i === packages.length - 1} aria-label={tr.moveDown}>
                ↓
              </button>
              <button type="button" className={`${small} text-red-600`} onClick={() => setPackages(packages.filter((x) => x.id !== p.id))} aria-label={tr.removePackage}>
                ✕
              </button>
            </span>
          </div>
          <textarea
            value={p.description}
            onChange={(e) => update(p.id, { description: e.target.value })}
            placeholder={tr.packageDescription}
            aria-label={tr.packageDescription}
            rows={2}
            className={`${input} text-xs`}
            maxLength={1000}
          />
          <div className="flex flex-wrap gap-3">
            {pricedIn.map((c) => (
              <label key={c} className="flex flex-col gap-1 text-xs text-gray-600">
                {tr.price(c)}
                <input
                  type="number"
                  min={0}
                  step={c === 'COP' ? 1000 : c === 'CZK' ? 100 : 1}
                  value={p.prices[c] ?? ''}
                  onChange={(e) => {
                    const n = Number(e.target.value);
                    const prices = { ...p.prices };
                    if (e.target.value && n > 0) prices[c] = n;
                    else delete prices[c];
                    update(p.id, { prices });
                  }}
                  className="w-32 rounded border border-gray-300 px-2 py-1.5 text-sm"
                />
              </label>
            ))}
          </div>
        </div>
      ))}
      <button
        type="button"
        onClick={() => setPackages([...packages, { id: newPaymentId(), name: '', description: '', prices: {} }])}
        className="cursor-pointer self-start rounded border border-gray-300 px-3 py-1.5 text-sm text-blue-700 hover:bg-blue-50"
      >
        {tr.addPackage}
      </button>
    </div>
  );
}
