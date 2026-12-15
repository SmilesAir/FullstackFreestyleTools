'use client';

import { CURRENCIES } from '@/lib/registration-payment';

// Buttons to tick currencies (at least one stays ticked), kept in the order of CURRENCIES.
// Used by the ways to pay and by priced questions.
export function CurrencyPicker({ value, onChange, label }: { value: string[]; onChange: (currencies: string[]) => void; label: string }) {
  return (
    <div role="group" aria-label={label} className="flex flex-wrap gap-1">
      {CURRENCIES.map((c) => {
        const on = value.includes(c);
        return (
          <button
            key={c}
            type="button"
            aria-pressed={on}
            disabled={on && value.length === 1}
            onClick={() => onChange(CURRENCIES.filter((x) => (x === c ? !on : value.includes(x))))}
            className={`cursor-pointer rounded border px-2 py-1 text-xs disabled:cursor-default ${on ? 'border-blue-600 bg-blue-600 text-white' : 'border-gray-300 hover:bg-gray-50'}`}
          >
            {c}
          </button>
        );
      })}
    </div>
  );
}
