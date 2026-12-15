'use client';

import { useMemo, useState, useTransition } from 'react';
import { useRouter } from 'next/navigation';
import { useLocale, useT } from '@/lib/i18n/client';
import { formatDay, formatShortDateTime } from '@/lib/i18n/format';
import { answerText, eventDays, type PublicForm, type Question } from '@/lib/registration';
import type { Registration } from '@/lib/registration-queries';
import { registrationRows } from '@/lib/registration-export';
import { removeRegistration, setPackage, setPaid } from '@/lib/registration-actions';
import {
  balanceDue,
  currenciesInUse,
  formatMoney,
  orderLines,
  orderTotal,
  packageCurrenciesOf,
  packagePrices,
  pricesText,
} from '@/lib/registration-payment';
import { INTL_LOCALE } from '@/lib/i18n/locales';

type Filter = 'all' | 'paid' | 'unpaid';

// The Registrations tab: everyone registered with every answer, whether they've paid
// (marked here by hand) and what they owe (package plus priced extras), totals per
// division, meals per day and extras, and a CSV download.
// names: the players picked as teammates, by id.
export function RegistrationsTable({
  form,
  registrations,
  names,
}: {
  form: PublicForm;
  registrations: Registration[];
  names: Record<string, string>;
}) {
  const t = useT();
  const tr = t.eventRegistration;
  const locale = useLocale();
  const [filter, setFilter] = useState<Filter>('all');
  const [search, setSearch] = useState('');

  const words = { yes: tr.yes, no: tr.no, with: tr.withTeammates, looking: tr.lookingTag };
  const playerName = (id: string) => names[id] ?? '?';
  const dayName = (d: string) => formatDay(locale, d);
  // An answer as text; the Package question's is the registration's package.
  const answerOf = (q: Question, r: Registration) =>
    q.type === 'package' ? r.packageName : answerText(q, r.answers, form.divisions, words, dayName, playerName);
  const shown = registrations.filter(
    (r) =>
      (filter === 'all' || (filter === 'paid') === r.paid) &&
      (!search || `${r.name} ${r.email ?? ''}`.toLowerCase().includes(search.toLowerCase()))
  );
  const paidCount = registrations.filter((r) => r.paid).length;

  // What a registration owes in each currency in use: the package picked plus the extras ticked.
  const intl = INTL_LOCALE[locale];
  const currencies = currenciesInUse(form.payment.methods);
  const priced = form.questions.filter((q) => q.type === 'priced_checkboxes');
  const withTotal = priced.length > 0 || form.payment.packages.length > 0;
  const linesOf = (r: Registration) => orderLines(form, r.answers, form.payment.packages.find((p) => p.id === r.packageId) ?? null);
  const owed = (r: Registration) => {
    const lines = linesOf(r);
    return pricesText(intl, Object.fromEntries(currencies.map((c) => [c, orderTotal(lines, c) ?? 0])), currencies);
  };
  // Paid with an amount recorded: what's still owed since (negative: paid too much).
  const balanceOf = (r: Registration) => (r.paid ? balanceDue(linesOf(r), r.paidAmount, r.paidCurrency) : null);
  const stillOwes = (r: Registration) => (balanceOf(r) ?? 0) > 0;

  const totals = useMemo(() => {
    const divisionQ = form.questions.find((q) => q.type === 'divisions');
    const perDivision = divisionQ
      ? form.divisions.map((d) => ({
          name: d.name,
          count: registrations.filter((r) => {
            const v = r.answers[divisionQ.id];
            return Array.isArray(v) && v.includes(d.id);
          }).length,
        }))
      : [];
    const meals = form.questions
      .filter((q) => q.type === 'meals')
      .map((q) => ({
        label: q.label,
        options: q.options,
        days: eventDays(form.startDate, form.endDate).map((day) => ({
          day,
          counts: q.options.map((o) =>
            registrations.filter((r) => {
              const v = r.answers[q.id];
              const ticked = v && typeof v === 'object' && !Array.isArray(v) ? v[day] : undefined;
              return Array.isArray(ticked) && ticked.includes(o);
            }).length
          ),
        })),
      }));
    // By package name as registered (a package since removed still counts), the form's own first.
    const names = [...new Set([...form.payment.packages.map((p) => p.name), ...registrations.map((r) => r.packageName).filter(Boolean)])];
    const perPackage = form.payment.packages.length
      ? [
          ...names.map((name) => ({ name, count: registrations.filter((r) => r.packageName === name).length })),
          { name: tr.noPackage, count: registrations.filter((r) => !r.packageName).length },
        ].filter((p) => p.count > 0)
      : [];
    // How many ticked each extra.
    const extras = form.questions
      .filter((q) => q.type === 'priced_checkboxes')
      .map((q) => ({
        label: q.label || tr.types.priced_checkboxes,
        counts: q.options.map((o) => ({
          name: o,
          count: registrations.filter((r) => {
            const v = r.answers[q.id];
            return Array.isArray(v) && v.includes(o);
          }).length,
        })),
      }));
    return { perDivision, meals, perPackage, extras };
  }, [form, registrations, tr.noPackage, tr.types.priced_checkboxes]);

  const downloadCsv = () => {
    const cell = (s: string) => (/[",\n\r]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s);
    const csv = registrationRows(form, registrations, names, tr, locale).map((row) => row.map(cell).join(',')).join('\r\n');
    const url = URL.createObjectURL(new Blob(['﻿', csv], { type: 'text/csv;charset=utf-8' }));
    const a = document.createElement('a');
    a.href = url;
    a.download = `${(form.title || form.eventName).replace(/[^\w\- ]+/g, '').trim() || 'registrations'}.csv`;
    a.click();
    URL.revokeObjectURL(url);
  };

  if (registrations.length === 0) {
    return <p className="text-sm text-gray-500">{form.isOpen ? tr.noRegistrationsYet : tr.noRegistrationsClosed}</p>;
  }

  return (
    <div className="flex flex-col gap-5">
      <div className="flex flex-wrap items-center gap-3 text-sm">
        <span>
          {tr.registeredCount(registrations.length)} · <span className="text-green-700">{tr.paidCount(paidCount)}</span> ·{' '}
          <span className="text-amber-700">{tr.unpaidCount(registrations.length - paidCount)}</span>
        </span>
        <div role="group" className="flex overflow-hidden rounded border border-gray-300 text-xs">
          {(['all', 'unpaid', 'paid'] as const).map((f) => (
            <button
              key={f}
              type="button"
              aria-pressed={filter === f}
              onClick={() => setFilter(f)}
              className={`cursor-pointer px-2 py-1 ${filter === f ? 'bg-foreground text-background' : 'hover:bg-gray-50'}`}
            >
              {tr.filters[f]}
            </button>
          ))}
        </div>
        <input
          value={search}
          onChange={(e) => setSearch(e.target.value)}
          placeholder={tr.searchPlaceholder}
          className="rounded border border-gray-300 px-2 py-1 text-xs"
        />
        <button type="button" onClick={downloadCsv} className="ml-auto cursor-pointer rounded border border-gray-300 px-3 py-1 text-xs hover:bg-gray-50">
          {tr.downloadCsv}
        </button>
      </div>

      <div className="overflow-x-auto rounded border border-gray-200">
        <table className="min-w-full text-left text-xs">
          <thead className="bg-gray-50 text-gray-600">
            <tr>
              <th className="px-3 py-2 font-medium">{tr.paid}</th>
              {withTotal && <th className="px-3 py-2 font-medium">{tr.totalDue}</th>}
              <th className="px-3 py-2 font-medium">{tr.name}</th>
              {form.questions.map((q) => (
                <th key={q.id} className="min-w-32 px-3 py-2 font-medium">
                  {q.label}
                </th>
              ))}
              <th className="px-3 py-2 font-medium">{tr.registeredAt}</th>
              <th className="px-3 py-2" />
            </tr>
          </thead>
          <tbody className="divide-y divide-gray-200">
            {shown.map((r) => (
              <tr key={r.id} className={r.paid && !stillOwes(r) ? '' : 'bg-amber-50/40'}>
                <td className="px-3 py-2 align-top">
                  <PaidCell registration={r} form={form} balance={balanceOf(r)} />
                </td>
                {withTotal && <td className="px-3 py-2 align-top font-medium whitespace-nowrap">{owed(r)}</td>}
                <td className="px-3 py-2 align-top">
                  <div className="font-medium">{r.name}</div>
                  {r.email && <div className="text-gray-500">{r.email}</div>}
                </td>
                {form.questions.map((q) => (
                  <td key={q.id} className="max-w-64 px-3 py-2 align-top whitespace-pre-line">
                    {answerOf(q, r).replace(/; /g, '\n')}
                  </td>
                ))}
                <td className="px-3 py-2 align-top whitespace-nowrap text-gray-500">
                  {formatShortDateTime(locale, r.createdAt)}
                  {r.updatedAt !== r.createdAt && <div>{tr.changed(formatShortDateTime(locale, r.updatedAt))}</div>}
                </td>
                <td className="px-3 py-2 align-top">
                  <RemoveButton registration={r} />
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      {(totals.perDivision.length > 0 || totals.meals.length > 0 || totals.perPackage.length > 0 || totals.extras.length > 0) && (
        <div className="flex flex-wrap gap-8">
          {totals.perPackage.length > 0 && (
            <div className="flex flex-col gap-1">
              <h3 className="text-sm font-semibold">{tr.perPackage}</h3>
              <table className="text-xs">
                <tbody>
                  {totals.perPackage.map((p) => (
                    <tr key={p.name}>
                      <td className="py-0.5 pr-4">{p.name}</td>
                      <td className="text-right font-medium">{p.count}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
          {totals.extras.map((e, i) => (
            <div key={i} className="flex flex-col gap-1">
              <h3 className="text-sm font-semibold">{e.label}</h3>
              <table className="text-xs">
                <tbody>
                  {e.counts.map((o) => (
                    <tr key={o.name}>
                      <td className="py-0.5 pr-4">{o.name}</td>
                      <td className="text-right font-medium">{o.count}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          ))}
          {totals.perDivision.length > 0 && (
            <div className="flex flex-col gap-1">
              <h3 className="text-sm font-semibold">{tr.perDivision}</h3>
              <table className="text-xs">
                <tbody>
                  {totals.perDivision.map((d) => (
                    <tr key={d.name}>
                      <td className="py-0.5 pr-4">{d.name}</td>
                      <td className="text-right font-medium">{d.count}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
          {totals.meals.map((m) => (
            <div key={m.label} className="flex flex-col gap-1">
              <h3 className="text-sm font-semibold">{m.label}</h3>
              <table className="text-xs">
                <thead>
                  <tr>
                    <th />
                    {m.options.map((o) => (
                      <th key={o} className="px-3 font-medium">
                        {o}
                      </th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  {m.days.map((d) => (
                    <tr key={d.day}>
                      <td className="py-0.5 pr-4">{formatDay(locale, d.day)}</td>
                      {d.counts.map((c, i) => (
                        <td key={i} className="px-3 text-center font-medium">
                          {c}
                        </td>
                      ))}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}

// The Paid tick with the amount received, the package bought (picked by the player in the
// Pay tab, or set here), a note (e.g. "PayPal 12 Mar", "Revolut, cash") and who marked it.
// balance: what's still owed since the recorded payment (negative: paid too much; null:
// not paid, or no amount recorded, or the total isn't priced in the currency paid).
function PaidCell({ registration: r, form, balance }: { registration: Registration; form: PublicForm; balance: number | null }) {
  const tr = useT().eventRegistration;
  const locale = useLocale();
  const intl = INTL_LOCALE[locale];
  const router = useRouter();
  const [note, setNote] = useState(r.paymentNote);
  const [error, setError] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();
  // Entering the amount received: when ticking Paid, or editing it after.
  const [entry, setEntry] = useState<{ amount: string; currency: string } | null>(null);
  const packages = form.payment.packages;
  const current = packages.find((p) => p.id === r.packageId) ?? null;
  const currencies = [...new Set([...currenciesInUse(form.payment.methods), ...(r.paidCurrency ? [r.paidCurrency] : [])])];

  const save = (paid: boolean, newNote: string, amount?: { value: number; currency: string }) =>
    startTransition(async () => {
      const result = await setPaid(r.id, paid, newNote, amount);
      setError(result.error);
      if (!result.error) setEntry(null);
      router.refresh();
    });
  // The amount box starts with what was recorded, else the registration's total in the
  // first currency that has one.
  const openEntry = () => {
    if (r.paidAmount !== null && r.paidCurrency) return setEntry({ amount: String(r.paidAmount), currency: r.paidCurrency });
    const lines = orderLines(form, r.answers, current);
    const priced = currencies.find((c) => orderTotal(lines, c) !== null);
    setEntry({ amount: priced ? String(orderTotal(lines, priced)) : '', currency: priced ?? currencies[0] });
  };
  const entered = entry ? Number(entry.amount.replace(',', '.')) : NaN;
  const savePackage = (packageId: string) =>
    startTransition(async () => {
      const result = await setPackage(r.id, packageId);
      setError(result.error);
      router.refresh();
    });

  return (
    <div className="flex w-48 flex-col gap-1">
      {(packages.length > 0 || r.packageName) && (
        <div className="flex flex-col gap-0.5">
          <select
            value={current?.id ?? ''}
            disabled={pending}
            onChange={(e) => savePackage(e.target.value)}
            aria-label={tr.package}
            className={`rounded border border-gray-200 px-1 py-0.5 ${current || r.packageName ? 'font-medium' : 'text-gray-500'}`}
          >
            {/* A package since removed from the form shows by its name until changed. */}
            <option value="">{!current && r.packageName ? r.packageName : tr.noPackage}</option>
            {packages.map((p) => (
              <option key={p.id} value={p.id}>
                {p.name}
              </option>
            ))}
          </select>
          {current && <span className="text-gray-500">{packagePrices(INTL_LOCALE[locale], current, packageCurrenciesOf(form.payment))}</span>}
        </div>
      )}
      <label className="flex items-center gap-1.5">
        <input
          type="checkbox"
          checked={r.paid || !!entry}
          disabled={pending}
          // Ticking asks for the amount first; unticking clears it at once.
          onChange={(e) => (e.target.checked ? openEntry() : entry && !r.paid ? setEntry(null) : save(false, note))}
        />
        <span className={r.paid ? 'font-medium text-green-700' : 'text-amber-700'}>{r.paid ? tr.paid : tr.notPaid}</span>
      </label>
      {entry ? (
        <div className="flex flex-col gap-1 rounded border border-gray-200 p-1.5">
          <span className="text-gray-500">{tr.amountPaid}</span>
          <div className="flex gap-1">
            <input
              inputMode="decimal"
              value={entry.amount}
              onChange={(e) => setEntry({ ...entry, amount: e.target.value.replace(/[^\d.,]/g, '') })}
              aria-label={tr.amountPaid}
              className="w-24 rounded border border-gray-300 px-1.5 py-0.5"
              autoFocus
            />
            <select value={entry.currency} onChange={(e) => setEntry({ ...entry, currency: e.target.value })} aria-label={tr.currencies} className="rounded border border-gray-300 px-1 py-0.5">
              {currencies.map((c) => (
                <option key={c} value={c}>
                  {c}
                </option>
              ))}
            </select>
          </div>
          <div className="flex gap-2">
            <button
              type="button"
              disabled={pending || !entry.amount || !Number.isFinite(entered) || entered < 0}
              onClick={() => save(true, note, { value: entered, currency: entry.currency })}
              className="cursor-pointer rounded bg-green-700 px-2 py-0.5 text-white disabled:cursor-default disabled:opacity-50"
            >
              {tr.confirmPaid}
            </button>
            <button type="button" onClick={() => setEntry(null)} className="cursor-pointer text-gray-500 underline">
              {tr.cancel}
            </button>
          </div>
        </div>
      ) : (
        r.paid && (
          <div className="flex flex-col">
            <span>
              {r.paidAmount !== null && r.paidCurrency ? (
                tr.paidAmount(formatMoney(intl, r.paidAmount, r.paidCurrency))
              ) : (
                <span className="text-gray-500">{tr.paidNoAmount}</span>
              )}{' '}
              <button type="button" onClick={openEntry} className="cursor-pointer text-blue-700 underline">
                {tr.editAmount}
              </button>
            </span>
            {balance !== null && balance > 0 && r.paidCurrency && <span className="font-medium text-amber-700">{tr.stillOwes(formatMoney(intl, balance, r.paidCurrency))}</span>}
            {balance !== null && balance < 0 && r.paidCurrency && <span className="text-blue-700">{tr.overpaid(formatMoney(intl, -balance, r.paidCurrency))}</span>}
          </div>
        )
      )}
      <input
        value={note}
        onChange={(e) => setNote(e.target.value)}
        onBlur={() => note !== r.paymentNote && save(r.paid, note)}
        placeholder={tr.paymentNotePlaceholder}
        className="rounded border border-gray-200 px-1.5 py-0.5"
        maxLength={500}
      />
      {r.paid && r.paidAt && <span className="text-gray-400">{tr.markedPaidBy(r.paidByName ?? '?', formatShortDateTime(locale, r.paidAt))}</span>}
      {error && <span className="text-red-600">{error}</span>}
    </div>
  );
}

// Removing asks again first (the page has no pop-up dialogs).
function RemoveButton({ registration: r }: { registration: Registration }) {
  const tr = useT().eventRegistration;
  const router = useRouter();
  const [confirming, setConfirming] = useState(false);
  const [pending, startTransition] = useTransition();
  if (!confirming) {
    return (
      <button type="button" onClick={() => setConfirming(true)} className="cursor-pointer text-gray-400 hover:text-red-600" aria-label={tr.remove}>
        ✕
      </button>
    );
  }
  return (
    <span className="flex flex-col gap-1 whitespace-nowrap">
      <button
        type="button"
        disabled={pending}
        onClick={() =>
          startTransition(async () => {
            await removeRegistration(r.id);
            router.refresh();
          })
        }
        className="cursor-pointer text-red-600 underline"
      >
        {tr.confirmRemove(r.name)}
      </button>
      <button type="button" onClick={() => setConfirming(false)} className="cursor-pointer text-gray-500 underline">
        {tr.keep}
      </button>
    </span>
  );
}
