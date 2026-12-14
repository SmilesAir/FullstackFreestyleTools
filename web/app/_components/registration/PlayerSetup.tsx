'use client';

import { useEffect, useState, useTransition } from 'react';
import { useT } from '@/lib/i18n/client';
import { createMyPlayer, linkMyPlayer, type MyRegistrationState, type PlayerSetupResult } from '@/lib/registration-actions';
import type { PlayerOption } from '@/lib/registration-queries';

// The registration form, signed in with no player linked: registrations are made as the
// account's player, so the person picks themselves from the players, or, not listed,
// creates their player. Either links it to the account, and onDone shows the form.
export function PlayerSetup({
  formId,
  token,
  locale,
  search,
  onDone,
  onCheckAgain,
  checking,
  signedInAs,
  button,
  quiet,
}: {
  formId: string;
  token: string | null;
  locale: string;
  search: (q: string) => Promise<PlayerOption[]>;
  onDone: (state: MyRegistrationState) => void;
  onCheckAgain: () => void;
  checking: boolean;
  signedInAs: string | null;
  button: string;
  quiet: string;
}) {
  const tr = useT().eventRegistration;
  const [query, setQuery] = useState('');
  const [found, setFound] = useState<{ query: string; players: PlayerOption[] } | null>(null);
  const [creating, setCreating] = useState(false);
  const [first, setFirst] = useState('');
  const [last, setLast] = useState('');
  const [country, setCountry] = useState('');
  const [sameName, setSameName] = useState<string[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();
  const typed = query.trim();
  const input = 'w-full max-w-sm rounded border border-[var(--line)] bg-[var(--field)] px-3 py-1.5 text-sm';

  // Searches a moment after typing stops; results are kept with the words they were for.
  useEffect(() => {
    if (typed.length < 2) return;
    let current = true;
    const timer = setTimeout(async () => {
      const players = await search(typed).catch(() => []);
      if (current) setFound({ query: typed, players });
    }, 250);
    return () => {
      current = false;
      clearTimeout(timer);
    };
  }, [typed, search]);

  const run = (call: () => Promise<PlayerSetupResult>) => {
    setError(null);
    startTransition(async () => {
      let result: PlayerSetupResult;
      try {
        result = await call();
      } catch {
        return setError(tr.setupFailed);
      }
      if (result.error) return setError(result.error);
      if (result.sameName) return setSameName(result.sameName);
      if (result.state) onDone(result.state);
    });
  };

  const pick = (p: PlayerOption) => run(() => linkMyPlayer(formId, token, p.id, locale));

  const startCreating = () => {
    // Start from what they searched: first word, then the rest.
    const [f = '', ...rest] = typed.split(/\s+/);
    setFirst(f);
    setLast(rest.join(' '));
    setSameName(null);
    setError(null);
    setCreating(true);
  };

  const create = (e: React.FormEvent) => {
    e.preventDefault();
    const confirmed = sameName !== null;
    run(() => createMyPlayer(formId, token, { first_name: first, last_name: last, country }, confirmed, locale));
  };

  // A changed name is a new name: check it for same-name players again.
  const edit = (set: (v: string) => void) => (e: React.ChangeEvent<HTMLInputElement>) => {
    set(e.target.value);
    setSameName(null);
  };

  const searching = typed.length >= 2 && found?.query !== typed;
  const shown = typed.length >= 2 && found?.query === typed ? found.players : [];

  return (
    <div className="flex flex-col gap-3 rounded border border-amber-400 p-3 text-sm">
      <p>{tr.whoAreYou}</p>
      <div className="flex flex-col gap-1">
        <input
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          placeholder={tr.searchYourName}
          aria-label={tr.searchYourName}
          className={input}
          maxLength={80}
          disabled={pending}
        />
        {typed.length >= 2 && (
          <ul className="max-w-sm overflow-hidden rounded border border-[var(--line)] bg-[var(--field)] shadow-sm">
            {shown.map((p) => (
              <li key={p.id}>
                <button
                  type="button"
                  onClick={() => pick(p)}
                  disabled={pending}
                  aria-label={tr.thisIsMe(p.name)}
                  className="flex w-full cursor-pointer items-baseline gap-2 px-3 py-1.5 text-left hover:bg-[var(--accent)] hover:text-white disabled:opacity-60"
                >
                  {p.name}
                  {p.country && <span className="text-xs opacity-70">{p.country}</span>}
                </button>
              </li>
            ))}
            {searching && <li className="px-3 py-1.5 text-xs text-[var(--muted)]">{tr.checking}</li>}
            {!searching && shown.length === 0 && <li className="px-3 py-1.5 text-xs text-[var(--muted)]">{tr.noPlayersFound}</li>}
          </ul>
        )}
      </div>

      {creating ? (
        <form onSubmit={create} className="flex flex-col gap-2 border-t border-[var(--line)] pt-3">
          <p className="text-[var(--muted)]">{tr.createHelp}</p>
          <label className="flex flex-col gap-1">
            {tr.firstName}
            <input value={first} onChange={edit(setFirst)} required maxLength={100} autoComplete="given-name" className={input} />
          </label>
          <label className="flex flex-col gap-1">
            {tr.lastName}
            <input value={last} onChange={edit(setLast)} required maxLength={100} autoComplete="family-name" className={input} />
          </label>
          <label className="flex flex-col gap-1">
            {tr.countryOptional}
            <input value={country} onChange={(e) => setCountry(e.target.value)} maxLength={100} autoComplete="country-name" className={input} />
          </label>
          {sameName && (
            <div className="flex max-w-sm flex-col gap-1 rounded border border-amber-400 p-2">
              <p>{tr.sameNameFound}</p>
              <ul className="list-disc pl-5">
                {sameName.map((name, i) => (
                  <li key={i}>{name}</li>
                ))}
              </ul>
              <p className="text-[var(--muted)]">{tr.sameNameHelp}</p>
            </div>
          )}
          <div className="flex flex-wrap items-center gap-2">
            <button type="submit" className={button} disabled={pending}>
              {pending ? tr.creating : sameName ? tr.createAnyway : tr.createMyPlayer}
            </button>
            <button type="button" className={quiet} onClick={() => setCreating(false)} disabled={pending}>
              {tr.cancel}
            </button>
          </div>
        </form>
      ) : (
        <button type="button" onClick={startCreating} className="self-start cursor-pointer underline" disabled={pending}>
          {tr.notListed}
        </button>
      )}

      {error && <p className="text-red-600">{error}</p>}

      <div className="flex flex-wrap items-center gap-2 text-xs text-[var(--muted)]">
        <span>{tr.linkedOnProfile}</span>
        <button type="button" className="cursor-pointer underline" onClick={onCheckAgain} disabled={checking || pending}>
          {checking ? tr.checking : tr.checkAgain}
        </button>
      </div>
      {signedInAs && <span className="text-xs text-[var(--muted)]">{tr.signedInAs(signedInAs)}</span>}
    </div>
  );
}
