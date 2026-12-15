import type { Dictionary } from './i18n/dictionaries';
import { formatDay } from './i18n/format';
import { INTL_LOCALE, type Locale } from './i18n/locales';
import { answerText, type PublicForm, type Question } from './registration';
import { balanceDue, currenciesInUse, formatMoney, orderLines, orderTotal, pricesText } from './registration-payment';
import type { Registration } from './registration-queries';

// A form's registrations as a table of text: a header row, then one row per
// registration, every answer and what they owe and have paid. The same rows go
// into the Registrations tab's CSV download and the linked Google Sheet
// (lib/registration-sheet.ts), so both always have the same columns.
// names: the players picked as teammates, by id.

type Words = Dictionary['eventRegistration'];

// An answer as text; the Package question's is the registration's package.
export function answerOf(form: PublicForm, q: Question, r: Registration, tr: Words, locale: Locale, names: Record<string, string>): string {
  if (q.type === 'package') return r.packageName;
  const words = { yes: tr.yes, no: tr.no, with: tr.withTeammates, looking: tr.lookingTag };
  return answerText(q, r.answers, form.divisions, words, (d) => formatDay(locale, d), (id) => names[id] ?? '?');
}

export function registrationRows(
  form: PublicForm,
  registrations: Registration[],
  names: Record<string, string>,
  tr: Words,
  locale: Locale
): string[][] {
  const intl = INTL_LOCALE[locale];
  const currencies = currenciesInUse(form.payment.methods);
  const withTotal = form.questions.some((q) => q.type === 'priced_checkboxes') || form.payment.packages.length > 0;
  const withPackages = form.payment.packages.length > 0 || registrations.some((r) => r.packageName);
  const linesOf = (r: Registration) => orderLines(form, r.answers, form.payment.packages.find((p) => p.id === r.packageId) ?? null);
  const owed = (r: Registration) => {
    const lines = linesOf(r);
    return pricesText(intl, Object.fromEntries(currencies.map((c) => [c, orderTotal(lines, c) ?? 0])), currencies);
  };
  const balanceOf = (r: Registration) => (r.paid ? balanceDue(linesOf(r), r.paidAmount, r.paidCurrency) : null);
  const money = (n: number | null, currency: string | null) => (n === null || !currency ? '' : formatMoney(intl, n, currency));

  const header = [
    tr.name,
    tr.email,
    ...form.questions.map((q) => q.label),
    tr.registeredAt,
    ...(withPackages ? [tr.package] : []),
    ...(withTotal ? [tr.totalDue] : []),
    tr.paid,
    tr.amountPaid,
    tr.stillOwedColumn,
    tr.paymentNote,
  ];
  const rows = registrations.map((r) => [
    r.name,
    r.email ?? '',
    ...form.questions.map((q) => answerOf(form, q, r, tr, locale, names)),
    r.createdAt,
    ...(withPackages ? [r.packageName] : []),
    ...(withTotal ? [owed(r)] : []),
    r.paid ? tr.yes : tr.no,
    money(r.paidAmount, r.paidCurrency),
    money(balanceOf(r), r.paidCurrency),
    r.paymentNote,
  ]);
  return [header, ...rows];
}
