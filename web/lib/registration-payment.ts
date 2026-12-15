// Event Registration payments: the packages players pick from and the ways to pay,
// shown in the form's Pay tab. Payment goes straight to the organizers (no payment
// provider, no fees taken), so this only builds the details, links and notes; staff
// mark registrations paid by hand. Plain data with no server imports, so client
// components can use it too.

import type { Answers, PublicForm } from './registration';

export const METHOD_TYPES = ['venmo', 'revolut', 'bank_co', 'bank_iban', 'paypal', 'cash'] as const;
export type MethodType = (typeof METHOD_TYPES)[number];

// Currencies a method can take (one or more). Venmo is always USD and a Colombian bank
// transfer COP.
export const CURRENCIES = ['USD', 'EUR', 'GBP', 'COP', 'CAD', 'MXN', 'AUD', 'CHF', 'CZK'] as const;
export const FIXED_CURRENCY: Partial<Record<MethodType, string>> = { venmo: 'USD', bank_co: 'COP' };
// Paid in whole units (no cents): Colombian pesos, Czech crowns.
const WHOLE_UNITS = new Set(['COP', 'CZK']);
export const isWholeUnits = (currency: string) => WHOLE_UNITS.has(currency);

export const ID_TYPES = ['CC', 'CE', 'NIT', 'PP'] as const;

// One way to pay. Every field is always present (empty when the type doesn't use it).
export type PaymentMethod = {
  id: string;
  type: MethodType;
  // The currencies it takes, at least one (players see the amount in each).
  currencies: string[];
  username: string; // Venmo, Revolut (revtag), PayPal.me
  email: string; // PayPal
  // Bank transfer (Colombia); for IBAN, the bank's name and address
  bank: string;
  accountType: 'savings' | 'checking';
  accountNumber: string;
  holder: string;
  idType: string;
  idNumber: string;
  key: string; // Bre-B key, Nequi number…
  // Bank transfer (IBAN): also uses holder (account owner) and bank (bank name and address)
  iban: string;
  bic: string;
  // PayPal: added on top so the whole price reaches the organizers
  feePercent: number;
  feeFixed: number;
  instructions: string;
};

// A registration tier, priced in each of the packages' currencies.
export type PaymentPackage = { id: string; name: string; description: string; prices: Record<string, number> };

// Donations, in the form's Donate tab: open to anyone (no sign-in) and not recorded, paid
// with the same ways to pay. amounts: the suggested amounts per currency (donors can also
// type their own).
export type PaymentDonations = { enabled: boolean; intro: string; amounts: Record<string, number[]> };

// packageCurrencies: what the packages are priced in ([]: the ways to pay's currencies).
export type PaymentSettings = { packages: PaymentPackage[]; packageCurrencies: string[]; methods: PaymentMethod[]; donations: PaymentDonations };

export const EMPTY_DONATIONS: PaymentDonations = { enabled: false, intro: '', amounts: {} };
export const EMPTY_PAYMENT: PaymentSettings = { packages: [], packageCurrencies: [], methods: [], donations: EMPTY_DONATIONS };

// Whether the form has a Pay tab (packages, ways to pay or extras with prices) and a Donate tab.
export const hasPayment = (form: Pick<PublicForm, 'payment' | 'questions'>) =>
  form.payment.packages.length > 0 || form.payment.methods.length > 0 || form.questions.some((q) => q.type === 'priced_checkboxes');
export const canDonate = (p: PaymentSettings) => p.donations.enabled && p.methods.length > 0;

const MAX_SUGGESTED = 6;

export const newPaymentId = () => Math.random().toString(36).slice(2, 10);

export function newMethod(type: MethodType): PaymentMethod {
  return {
    id: newPaymentId(),
    type,
    currencies: [FIXED_CURRENCY[type] ?? (type === 'bank_iban' ? 'EUR' : 'USD')],
    username: '',
    email: '',
    bank: '',
    accountType: 'savings',
    accountNumber: '',
    holder: '',
    idType: 'CC',
    idNumber: '',
    key: '',
    iban: '',
    bic: '',
    feePercent: type === 'paypal' ? 5.4 : 0,
    feeFixed: type === 'paypal' ? 0.3 : 0,
    instructions: '',
  };
}

const ID = /^[a-z0-9]{1,20}$/i;
const text = (v: unknown, max = 100) => (typeof v === 'string' ? v.trim().slice(0, max) : '');
const num = (v: unknown, max: number) => {
  const n = typeof v === 'number' ? v : typeof v === 'string' ? Number(v) : NaN;
  return Number.isFinite(n) && n >= 0 ? Math.min(n, max) : 0;
};
// IBAN and BIC: uppercase, without spaces.
const compact = (v: unknown, max: number) => (typeof v === 'string' ? v.replace(/\s+/g, '').toUpperCase().slice(0, max) : '');
// Usernames as typed, without a leading @ or $ (Venmo, Revolut).
const handle = (v: unknown) => text(v).replace(/^[@$]+/, '').replace(/\s+/g, '');

export function cleanPayment(raw: unknown): PaymentSettings {
  const r = (raw && typeof raw === 'object' ? raw : {}) as Record<string, unknown>;
  const seen = new Set<string>();
  const packages: PaymentPackage[] = [];
  for (const p of Array.isArray(r.packages) ? r.packages.slice(0, 30) : []) {
    if (!p || typeof p !== 'object') continue;
    const o = p as Record<string, unknown>;
    if (typeof o.id !== 'string' || !ID.test(o.id) || seen.has(o.id)) continue;
    seen.add(o.id);
    const prices: Record<string, number> = {};
    const rawPrices = (o.prices && typeof o.prices === 'object' ? o.prices : {}) as Record<string, unknown>;
    for (const c of CURRENCIES) {
      const n = num(rawPrices[c], 1e9);
      if (n > 0) prices[c] = n;
    }
    packages.push({ id: o.id, name: text(o.name), description: text(o.description, 1000), prices });
  }
  const types = new Set<MethodType>();
  const methods: PaymentMethod[] = [];
  for (const m of Array.isArray(r.methods) ? r.methods : []) {
    if (!m || typeof m !== 'object') continue;
    const o = m as Record<string, unknown>;
    const type = o.type as MethodType;
    if (!METHOD_TYPES.includes(type) || types.has(type) || typeof o.id !== 'string' || !ID.test(o.id)) continue;
    types.add(type);
    const base = newMethod(type);
    // A list, or the one currency forms were saved with before methods took several.
    const asked = Array.isArray(o.currencies) ? o.currencies : [o.currency];
    const known = CURRENCIES.filter((c) => asked.includes(c));
    const fixed = FIXED_CURRENCY[type];
    const currencies = fixed ? [fixed] : known.length ? known : base.currencies;
    methods.push({
      ...base,
      id: o.id,
      currencies,
      username: type === 'venmo' || type === 'revolut' || type === 'paypal' ? handle(o.username) : '',
      email: type === 'paypal' ? text(o.email) : '',
      ...(type === 'bank_co' && {
        bank: text(o.bank),
        accountType: o.accountType === 'checking' ? 'checking' : 'savings',
        accountNumber: text(o.accountNumber, 40),
        holder: text(o.holder),
        idType: ID_TYPES.includes(o.idType as never) ? (o.idType as string) : 'CC',
        idNumber: text(o.idNumber, 40),
        key: text(o.key),
      }),
      ...(type === 'bank_iban' && {
        iban: compact(o.iban, 34),
        bic: compact(o.bic, 11),
        holder: text(o.holder),
        bank: text(o.bank, 200),
      }),
      feePercent: type === 'paypal' ? num(o.feePercent, 50) : 0,
      feeFixed: type === 'paypal' ? num(o.feeFixed, 1e6) : 0,
      instructions: text(o.instructions, 1000),
    });
  }
  // The packages' currencies as ticked, else (saved before they could be) those their prices are in.
  const ticked: unknown[] = Array.isArray(r.packageCurrencies) ? r.packageCurrencies : packages.flatMap((p) => Object.keys(p.prices));
  const packageCurrencies: string[] = CURRENCIES.filter((c) => ticked.includes(c));
  if (packageCurrencies.length) {
    for (const p of packages) p.prices = Object.fromEntries(Object.entries(p.prices).filter(([c]) => packageCurrencies.includes(c)));
  }
  return { packages, packageCurrencies, methods, donations: cleanDonations(r.donations) };
}

function cleanDonations(raw: unknown): PaymentDonations {
  const o = (raw && typeof raw === 'object' ? raw : {}) as Record<string, unknown>;
  const rawAmounts = (o.amounts && typeof o.amounts === 'object' ? o.amounts : {}) as Record<string, unknown>;
  const amounts: Record<string, number[]> = {};
  for (const c of CURRENCIES) {
    const list = Array.isArray(rawAmounts[c]) ? (rawAmounts[c] as unknown[]) : [];
    const clean = [...new Set(list.map((v) => num(v, 1e9)).filter((n) => n > 0))].slice(0, MAX_SUGGESTED);
    if (clean.length) amounts[c] = clean;
  }
  return { enabled: o.enabled === true, intro: text(o.intro, 1000), amounts };
}

// Whether a method is missing what players need to pay with it.
export function methodIncomplete(m: PaymentMethod): boolean {
  switch (m.type) {
    case 'venmo':
    case 'revolut':
      return !m.username;
    case 'paypal':
      return !m.username && !m.email;
    case 'bank_co':
      return !m.bank || !m.accountNumber || !m.holder;
    case 'bank_iban':
      return !m.iban || !m.holder;
    case 'cash':
      return false;
  }
}

// An IBAN in groups of four, as banks print it: "CZ50 2010 0000 …".
export const formatIban = (iban: string) => iban.replace(/\s+/g, '').replace(/(.{4})(?=.)/g, '$1 ');

// Whether an IBAN passes its check digits (mod 97), spaces and case ignored.
export function ibanValid(iban: string): boolean {
  const s = iban.replace(/\s+/g, '').toUpperCase();
  if (!/^[A-Z]{2}\d{2}[A-Z0-9]{10,30}$/.test(s)) return false;
  const digits = (s.slice(4) + s.slice(0, 4)).replace(/[A-Z]/g, (c) => String(c.charCodeAt(0) - 55));
  let rest = 0;
  for (const d of digits) rest = (rest * 10 + Number(d)) % 97;
  return rest === 1;
}

// The currencies the methods take, in the order they're listed (USD when there are none).
export function currenciesInUse(methods: PaymentMethod[]): string[] {
  const list = [...new Set(methods.flatMap((m) => m.currencies))];
  return list.length ? list : ['USD'];
}

// What the packages are priced in: as ticked, else the ways to pay's currencies.
export const packageCurrenciesOf = (p: PaymentSettings) => (p.packageCurrencies.length ? p.packageCurrencies : currenciesInUse(p.methods));

const roundUp = (n: number, currency: string) => (WHOLE_UNITS.has(currency) ? Math.ceil(n) : Math.ceil(n * 100 - 1e-6) / 100);

// What to send with a method for a price in one of its currencies, plus PayPal's fee on
// top ((price + fixed) / (1 - percent), so the fee leaves the whole price; the fixed part
// is the same number in each currency). Null without a price.
export function amountFor(m: PaymentMethod, price: number | null | undefined, currency: string): { amount: number; fee: number } | null {
  if (!price || price <= 0) return null;
  if (m.type !== 'paypal' || (!m.feePercent && !m.feeFixed)) return { amount: roundUp(price, currency), fee: 0 };
  const amount = roundUp((price + m.feeFixed) / (1 - m.feePercent / 100), currency);
  return { amount, fee: Math.round((amount - price) * 100) / 100 };
}

// The note sent with a payment, naming what it's for: "Worlds 2027 · Ann Lee · Full package".
export const paymentNote = (event: string, player: string, pkg: string | null) => [event, player, pkg].filter(Boolean).join(' · ');

// The amount as a link wants it: "120.00", or "450000" for COP (whole units).
const plainAmount = (amount: number, currency: string) => (WHOLE_UNITS.has(currency) ? String(Math.round(amount)) : amount.toFixed(2));

// Opens Venmo (the app on a phone) ready to pay: payee, amount and note filled in.
export function venmoLink(m: PaymentMethod, amount: number | null, note: string): string {
  const q = new URLSearchParams({ txn: 'pay', audience: 'private', recipients: m.username });
  if (amount) q.set('amount', plainAmount(amount, 'USD'));
  if (note) q.set('note', note);
  return `https://venmo.com/?${q.toString().replace(/\+/g, '%20')}`;
}

export const revolutLink = (m: PaymentMethod) => (m.username ? `https://revolut.me/${encodeURIComponent(m.username)}` : null);

// PayPal.me with the amount and currency filled in (PayPal.me can't carry a note).
export function paypalLink(m: PaymentMethod, due: { amount: number; currency: string } | null): string | null {
  if (!m.username) return null;
  const base = `https://www.paypal.com/paypalme/${encodeURIComponent(m.username)}`;
  return due ? `${base}/${plainAmount(due.amount, due.currency)}${due.currency}` : base;
}

export function formatMoney(intlLocale: string, amount: number, currency: string): string {
  const whole = WHOLE_UNITS.has(currency) || Number.isInteger(amount);
  return new Intl.NumberFormat(intlLocale, {
    style: 'currency',
    currency,
    minimumFractionDigits: whole ? 0 : 2,
    maximumFractionDigits: whole ? 0 : 2,
  }).format(amount);
}

// One line of what a player pays for: the package, then each extra ticked in a
// priced_checkboxes question. prices: by currency (empty: free).
export type OrderLine = { label: string; prices: Record<string, number> };

export function orderLines(form: Pick<PublicForm, 'questions'>, answers: Answers, pkg: PaymentPackage | null): OrderLine[] {
  const lines: OrderLine[] = pkg ? [{ label: pkg.name, prices: pkg.prices }] : [];
  const priced = form.questions.filter((q) => q.type === 'priced_checkboxes');
  for (const q of priced) {
    const ticked = answers[q.id];
    if (!Array.isArray(ticked)) continue;
    // In the form's order of options, naming the question when there are several.
    for (const o of q.options.filter((x) => ticked.includes(x))) {
      lines.push({ label: priced.length > 1 && q.label ? `${q.label}: ${o}` : o, prices: q.prices[o] ?? {} });
    }
  }
  return lines;
}

// What the lines add up to in a currency (0 when all are free): null when one of them
// isn't priced in it (a free line, with no prices at all, adds nothing).
export function orderSum(lines: OrderLine[], currency: string): number | null {
  let total = 0;
  for (const l of lines) {
    if (!Object.keys(l.prices).length) continue;
    if (!l.prices[currency]) return null;
    total += l.prices[currency];
  }
  return Math.round(total * 100) / 100;
}

// The same, null also when there's nothing to pay.
export function orderTotal(lines: OrderLine[], currency: string): number | null {
  const sum = orderSum(lines, currency);
  return sum ? sum : null;
}

// What's still owed after a recorded payment: the total in the currency paid minus the
// amount (negative: paid too much). Null without a recorded amount, or when the total
// isn't priced in that currency.
export function balanceDue(lines: OrderLine[], paidAmount: number | null, paidCurrency: string | null): number | null {
  if (paidAmount === null || !paidCurrency) return null;
  const sum = orderSum(lines, paidCurrency);
  return sum === null ? null : Math.round((sum - paidAmount) * 100) / 100;
}

// Prices by currency in the currencies in use: "€15 · 400 Kč".
export const pricesText = (intlLocale: string, prices: Record<string, number>, currencies: string[]) =>
  currencies
    .filter((c) => prices[c])
    .map((c) => formatMoney(intlLocale, prices[c], c))
    .join(' · ');

// A package's prices in the currencies in use: "US$120 · COP 450.000".
export const packagePrices = (intlLocale: string, pkg: PaymentPackage, currencies: string[]) => pricesText(intlLocale, pkg.prices, currencies);
