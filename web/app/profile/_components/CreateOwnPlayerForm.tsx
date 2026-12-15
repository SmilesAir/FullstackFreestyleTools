'use client';

import { useActionState } from 'react';
import { createOwnPlayer, type CreateOwnPlayerState } from '@/lib/profile-actions';
import { useT } from '@/lib/i18n/client';

// "Not listed? Create my player": a player who isn't in the database yet adds themselves
// and is linked to it. The name starts from what they typed in the search. When a player
// with the same name already exists, it shows them first and asks again.
export function CreateOwnPlayerForm({ initialName, onCancel }: { initialName: string; onCancel: () => void }) {
  const t = useT();
  const [state, formAction, pending] = useActionState<CreateOwnPlayerState, FormData>(createOwnPlayer, { error: null });
  const [first, ...rest] = initialName.trim().split(/\s+/);
  const input = 'rounded border border-gray-300 px-3 py-2';

  return (
    <form action={formAction} className="mt-3 flex flex-col gap-3 rounded border border-gray-300 p-3 text-sm">
      <p className="text-gray-600">{t.profile.createHelp}</p>
      <label className="flex flex-col gap-1">
        {t.profile.firstName}
        <input name="first_name" defaultValue={first ?? ''} required maxLength={100} autoComplete="given-name" className={input} />
      </label>
      <label className="flex flex-col gap-1">
        {t.profile.lastName}
        <input name="last_name" defaultValue={rest.join(' ')} required maxLength={100} autoComplete="family-name" className={input} />
      </label>
      <label className="flex flex-col gap-1">
        {t.profile.countryOptional}
        <input name="country" maxLength={100} autoComplete="country-name" className={input} />
      </label>

      {state.sameName && (
        <div className="flex flex-col gap-1 rounded border border-amber-400 bg-amber-50 p-2">
          <p>{t.profile.sameNameFound}</p>
          <ul className="list-disc pl-5">
            {state.sameName.map((name, i) => (
              <li key={i}>{name}</li>
            ))}
          </ul>
          <p className="text-gray-600">{t.profile.sameNameHelp}</p>
        </div>
      )}
      {state.error && <p className="text-red-600">{state.error}</p>}

      <div className="flex flex-wrap items-center gap-2">
        {state.sameName ? (
          // A submit button's name/value goes in the form data: confirm=1 skips the same-name check.
          <button
            type="submit"
            name="confirm"
            value="1"
            disabled={pending}
            className="rounded bg-foreground px-3 py-2 font-medium text-background disabled:opacity-50"
          >
            {pending ? t.profile.creating : t.profile.createAnyway}
          </button>
        ) : (
          <button type="submit" disabled={pending} className="rounded bg-foreground px-3 py-2 font-medium text-background disabled:opacity-50">
            {pending ? t.profile.creating : t.profile.createMyPlayer}
          </button>
        )}
        <button type="button" onClick={onCancel} disabled={pending} className="text-gray-600 underline">
          {t.profile.cancel}
        </button>
      </div>
    </form>
  );
}
