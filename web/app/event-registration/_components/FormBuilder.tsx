'use client';

import { useMemo, useState, useTransition } from 'react';
import { useRouter } from 'next/navigation';
import { useT } from '@/lib/i18n/client';
import {
  PRESET_KEYS,
  PRESET_TYPES,
  QUESTION_TYPES,
  TYPES_WITH_OPTIONS,
  newQuestionId,
  type PresetKey,
  type PublicForm,
  type Question,
  type QuestionType,
} from '@/lib/registration';
import { copyFormFrom, saveForm, type MyRegistrationState } from '@/lib/registration-actions';
import { currenciesInUse, isWholeUnits } from '@/lib/registration-payment';
import { CurrencyPicker } from './CurrencyPicker';
import { PackagesEditor } from './PackagesEditor';
import { RegistrationForm } from '@/app/_components/registration/RegistrationForm';
import { EventOptions, type PickerEvent } from './EventPicker';

// Question types staff can add as their own question (the others come as ready-made ones).
const CUSTOM_TYPES: QuestionType[] = ['text', 'longtext', 'date', 'yesno', 'choice', 'checkboxes', 'priced_checkboxes'];

// The Form tab: the list of questions to add, the form's own settings and questions,
// and a live preview. `saved` false: the event has no form yet; the first Save makes it.
// copySources: the other events with a form, whose setup can be copied onto this one.
export function FormBuilder({
  form,
  saved: hasForm,
  copySources,
  registeredCount,
}: {
  form: PublicForm;
  saved: boolean;
  copySources: PickerEvent[];
  registeredCount: number;
}) {
  const tr = useT().eventRegistration;
  const router = useRouter();
  const [title, setTitle] = useState(form.title);
  const [intro, setIntro] = useState(form.intro);
  const [isOpen, setIsOpen] = useState(form.isOpen);
  // Packages are picked in the form's Package question. A form with packages from before
  // that (set on the Payment tab) gets the question added, to save.
  const needsPackageQuestion = form.payment.packages.length > 0 && !form.questions.some((q) => q.type === 'package');
  const [questions, setQuestions] = useState<Question[]>(() =>
    needsPackageQuestion
      ? [...form.questions, { id: newQuestionId(), type: 'package', label: tr.presets.package, help: '', required: true, options: [], currencies: [], prices: {} }]
      : form.questions
  );
  const [packages, setPackages] = useState(form.payment.packages);
  const [packageCurrencies, setPackageCurrencies] = useState(form.payment.packageCurrencies);
  const [savedJson, setSavedJson] = useState(() =>
    hasForm ? JSON.stringify([form.title, form.intro, form.isOpen, form.questions, form.payment.packages, form.payment.packageCurrencies]) : ''
  );
  const [message, setMessage] = useState<{ error: boolean; text: string } | null>(null);
  const [focusId, setFocusId] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();
  const current = JSON.stringify([title, intro, isOpen, questions, packages, packageCurrencies]);
  // Extras start out priced in the currencies of the Payment tab's ways to pay (as saved there).
  const currencies = currenciesInUse(form.payment.methods);
  const dirty = current !== savedJson;

  const update = (id: string, change: Partial<Question>) => setQuestions((qs) => qs.map((q) => (q.id === id ? { ...q, ...change } : q)));
  const move = (index: number, by: number) =>
    setQuestions((qs) => {
      const next = [...qs];
      const [q] = next.splice(index, 1);
      next.splice(Math.max(0, Math.min(next.length, index + by)), 0, q);
      return next;
    });
  const add = (q: Omit<Question, 'id'>) => {
    const id = newQuestionId();
    setQuestions((qs) => [...qs, { ...q, id }]);
    setFocusId(id);
  };
  const addPreset = (key: PresetKey) =>
    add({
      type: PRESET_TYPES[key],
      label: tr.presets[key],
      help: '',
      required: key === 'divisions' || key === 'package',
      options: key === 'meals' ? [tr.lunch, tr.dinner] : [],
      currencies: [],
      prices: {},
    });
  const presetAdded = (key: PresetKey) => questions.some((q) => q.type === PRESET_TYPES[key] && (key === 'package' || q.label === tr.presets[key]));

  const save = () =>
    startTransition(async () => {
      const result = await saveForm(form.eventId, { title, intro, isOpen, questions, packages, packageCurrencies });
      if (result.error) return setMessage({ error: true, text: result.error });
      setSavedJson(current);
      setMessage({ error: false, text: tr.saved });
      router.refresh();
    });

  const preview = useMemo<PublicForm>(
    () => ({ ...form, title, intro, isOpen: true, questions, payment: { ...form.payment, packages, packageCurrencies } }),
    [form, title, intro, questions, packages, packageCurrencies]
  );
  const previewState = useMemo<MyRegistrationState>(
    () => ({ signedIn: true, registrant: { playerId: 'preview', name: tr.previewName, email: null }, registration: null, invites: [], names: {} }),
    [tr.previewName]
  );
  const input = 'w-full rounded border border-gray-300 px-3 py-2 text-sm';
  const addRow = 'flex w-full cursor-pointer flex-col items-start gap-0.5 rounded px-2 py-1.5 text-left hover:bg-blue-50';

  return (
    <div className="grid grid-cols-1 gap-8 lg:grid-cols-[16rem_1fr] xl:grid-cols-[16rem_1fr_1fr]">
      {/* The questions that can be added */}
      <aside className="flex flex-col gap-4 lg:sticky lg:top-12 lg:self-start">
        <h2 className="text-sm font-semibold">{tr.questionsYouCanAdd}</h2>
        <div className="flex flex-col gap-1">
          <span className="px-2 text-xs font-medium tracking-wide text-gray-500 uppercase">{tr.readyMade}</span>
          {PRESET_KEYS.map((key) => (
            <button
              key={key}
              type="button"
              onClick={() => addPreset(key)}
              // One Package question per form.
              disabled={key === 'package' && presetAdded(key)}
              className={`${addRow} disabled:cursor-default disabled:hover:bg-transparent`}
            >
              <span className="text-sm text-blue-700">
                + {tr.presets[key]}
                {presetAdded(key) && <span className="ml-1 text-xs text-green-700">✓</span>}
              </span>
              <span className="text-xs text-gray-500">{tr.presetHelp[key]}</span>
            </button>
          ))}
        </div>
        <div className="flex flex-col gap-1">
          <span className="px-2 text-xs font-medium tracking-wide text-gray-500 uppercase">{tr.yourOwnQuestion}</span>
          {CUSTOM_TYPES.map((type) => (
            <button
              key={type}
              type="button"
              onClick={() => add({ type, label: '', help: '', required: false, options: [], currencies: type === 'priced_checkboxes' ? currencies : [], prices: {} })}
              className={addRow}
            >
              <span className="text-sm text-blue-700">+ {tr.types[type]}</span>
            </button>
          ))}
        </div>
      </aside>

      {/* The form itself */}
      <div className="flex min-w-0 flex-col gap-5">
        {copySources.length > 0 && (
          <CopyFromEvent eventId={form.eventId} sources={copySources} hasForm={hasForm} registeredCount={registeredCount} dirty={dirty} />
        )}
        {!hasForm && <p className="rounded border border-blue-200 bg-blue-50 px-3 py-2 text-sm text-blue-900">{tr.newFormNote}</p>}
        {needsPackageQuestion && dirty && <p className="rounded border border-amber-200 bg-amber-50 px-3 py-2 text-sm text-amber-900">{tr.packageQuestionAdded}</p>}
        <label className="flex items-center gap-2 text-sm">
          <input type="checkbox" checked={isOpen} onChange={(e) => setIsOpen(e.target.checked)} />
          <span className="font-medium">{tr.openForRegistration}</span>
        </label>
        <p className="-mt-3 text-xs text-gray-500">{tr.openHelp}</p>

        <label className="flex flex-col gap-1 text-sm">
          <span className="font-medium">{tr.formTitle}</span>
          <input value={title} onChange={(e) => setTitle(e.target.value)} placeholder={form.eventName} className={input} maxLength={200} />
        </label>
        <label className="flex flex-col gap-1 text-sm">
          <span className="font-medium">{tr.intro}</span>
          <textarea value={intro} onChange={(e) => setIntro(e.target.value)} placeholder={tr.introPlaceholder} rows={3} className={input} maxLength={4000} />
        </label>

        <div className="flex flex-col gap-3">
          <h2 className="text-sm font-semibold">{tr.questions}</h2>
          <p className="text-xs text-gray-500">{tr.nameAlwaysAsked}</p>
          {questions.length === 0 && <p className="rounded border border-dashed border-gray-300 p-4 text-sm text-gray-500">{tr.noQuestions}</p>}
          {questions.map((q, i) => (
            <QuestionEditor
              key={q.id}
              q={q}
              currencies={currencies}
              autoFocus={q.id === focusId}
              first={i === 0}
              last={i === questions.length - 1}
              onChange={(change) => update(q.id, change)}
              onMove={(by) => move(i, by)}
              onRemove={() => setQuestions((qs) => qs.filter((x) => x.id !== q.id))}
              packagesEditor={
                <PackagesEditor
                  packages={packages}
                  currencies={packageCurrencies}
                  waysToPay={currencies}
                  onChange={(c) => {
                    if (c.packages) setPackages(c.packages);
                    if (c.packageCurrencies) setPackageCurrencies(c.packageCurrencies);
                  }}
                />
              }
            />
          ))}
        </div>

        <div className="sticky bottom-0 flex flex-wrap items-center gap-3 border-t border-gray-200 bg-background py-3">
          <button
            type="button"
            onClick={save}
            disabled={pending || !dirty}
            className="cursor-pointer rounded bg-blue-600 px-4 py-2 text-sm font-medium text-white hover:bg-blue-700 disabled:cursor-default disabled:opacity-50"
          >
            {pending ? tr.saving : tr.save}
          </button>
          {dirty && <span className="text-xs text-amber-700">{hasForm ? tr.unsaved : tr.notSavedYet}</span>}
          {message && (message.error || !dirty) && <span className={`text-xs ${message.error ? 'text-red-600' : 'text-green-700'}`}>{message.text}</span>}
        </div>
      </div>

      {/* Preview */}
      <div className="flex min-w-0 flex-col gap-2 lg:col-start-2 xl:col-start-auto">
        <h2 className="text-sm font-semibold">{tr.preview}</h2>
        <p className="text-xs text-gray-500">{tr.previewHelp}</p>
        <div className="rounded-lg border border-gray-200 shadow-sm xl:sticky xl:top-12">
          <RegistrationForm form={preview} initial={previewState} mode="preview" />
        </div>
      </div>
    </div>
  );
}

// Copy from another event: pick one with a form and its whole setup (questions, payment,
// look) replaces this event's, after a warning when there's a form (or edits) to lose.
function CopyFromEvent({
  eventId,
  sources,
  hasForm,
  registeredCount,
  dirty,
}: {
  eventId: string;
  sources: PickerEvent[];
  hasForm: boolean;
  registeredCount: number;
  dirty: boolean;
}) {
  const tr = useT().eventRegistration;
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [sourceId, setSourceId] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();
  const source = sources.find((e) => e.id === sourceId);

  const copy = () => {
    if (!source) return;
    const warnings = [
      hasForm ? tr.confirmReplace(source.name) : null,
      hasForm && registeredCount > 0 ? tr.confirmReplaceRegistrations(registeredCount) : null,
      dirty ? tr.confirmDiscardEdits : null,
    ].filter(Boolean);
    if (warnings.length && !window.confirm(warnings.join('\n\n'))) return;
    startTransition(async () => {
      const result = await copyFormFrom(eventId, source.id);
      if (result.error) return setError(result.error);
      setOpen(false);
      router.push(`/event-registration?event=${eventId}&tab=form&copied=${Date.now()}`);
    });
  };

  if (!open) {
    return (
      <button
        type="button"
        onClick={() => setOpen(true)}
        className="cursor-pointer self-start rounded border border-gray-300 px-3 py-1.5 text-sm text-blue-700 hover:bg-blue-50"
      >
        {tr.copyFromEvent}
      </button>
    );
  }
  return (
    <div className="flex flex-col gap-2 rounded border border-gray-200 p-3">
      <label className="flex flex-col gap-1 text-sm">
        <span className="font-medium">{tr.copySourceLabel}</span>
        <select value={sourceId} onChange={(e) => setSourceId(e.target.value)} className="w-full rounded border border-gray-300 px-3 py-2 text-sm">
          <option value="">{tr.chooseEventOption}</option>
          <EventOptions events={sources} />
        </select>
      </label>
      <p className="text-xs text-gray-500">{tr.copyFromEventHelp}</p>
      <div className="flex flex-wrap items-center gap-2">
        <button
          type="button"
          onClick={copy}
          disabled={!source || pending}
          className="cursor-pointer rounded bg-blue-600 px-3 py-1.5 text-sm font-medium text-white hover:bg-blue-700 disabled:cursor-default disabled:opacity-50"
        >
          {pending ? tr.copying : tr.copyButton}
        </button>
        <button
          type="button"
          onClick={() => {
            setOpen(false);
            setError(null);
          }}
          disabled={pending}
          className="cursor-pointer rounded px-3 py-1.5 text-sm text-gray-600 hover:bg-gray-100"
        >
          {tr.cancel}
        </button>
        {error && <span className="text-xs text-red-600">{error}</span>}
      </div>
    </div>
  );
}

function QuestionEditor({
  q,
  currencies,
  autoFocus,
  first,
  last,
  onChange,
  onMove,
  onRemove,
  packagesEditor,
}: {
  q: Question;
  currencies: string[];
  autoFocus: boolean;
  first: boolean;
  last: boolean;
  onChange: (change: Partial<Question>) => void;
  onMove: (by: number) => void;
  onRemove: () => void;
  packagesEditor: React.ReactNode; // the Package question's
}) {
  const tr = useT().eventRegistration;
  const input = 'w-full rounded border border-gray-300 px-2 py-1.5 text-sm';
  const small = 'cursor-pointer rounded px-2 py-1 text-xs text-gray-600 hover:bg-gray-100 disabled:cursor-default disabled:opacity-30';
  // Options are edited as lines of text, kept as typed (blank lines and all).
  const [optionsText, setOptionsText] = useState(q.options.join('\n'));

  return (
    <div className="flex flex-col gap-2 rounded border border-gray-200 p-3">
      <div className="flex flex-wrap items-center gap-2">
        <select
          value={q.type}
          onChange={(e) => onChange({ type: e.target.value as QuestionType })}
          className="rounded border border-gray-300 px-2 py-1 text-xs"
          aria-label={tr.questionType}
        >
          {/* Package only as the ready-made question (one per form). */}
          {QUESTION_TYPES.filter((type) => type !== 'package' || q.type === 'package').map((type) => (
            <option key={type} value={type}>
              {tr.types[type]}
            </option>
          ))}
        </select>
        <div role="group" aria-label={tr.mandatoryOrOptional} className="flex overflow-hidden rounded border border-gray-300 text-xs">
          {[true, false].map((required) => (
            <button
              key={String(required)}
              type="button"
              onClick={() => onChange({ required })}
              aria-pressed={q.required === required}
              className={`cursor-pointer px-2 py-1 ${q.required === required ? (required ? 'bg-red-600 text-white' : 'bg-foreground text-background') : 'hover:bg-gray-50'}`}
            >
              {required ? tr.mandatory : tr.optionalLabel}
            </button>
          ))}
        </div>
        <span className="ml-auto flex">
          <button type="button" className={small} onClick={() => onMove(-1)} disabled={first} aria-label={tr.moveUp}>
            ↑
          </button>
          <button type="button" className={small} onClick={() => onMove(1)} disabled={last} aria-label={tr.moveDown}>
            ↓
          </button>
          <button type="button" className={`${small} text-red-600`} onClick={onRemove} aria-label={tr.removeQuestion}>
            ✕
          </button>
        </span>
      </div>
      <input
        value={q.label}
        onChange={(e) => onChange({ label: e.target.value })}
        placeholder={tr.questionText}
        className={input}
        maxLength={300}
        autoFocus={autoFocus}
      />
      <input value={q.help} onChange={(e) => onChange({ help: e.target.value })} placeholder={tr.helpText} className={`${input} text-xs`} maxLength={1000} />
      {q.type === 'priced_checkboxes' && <PricedOptions q={q} currencies={currencies} onChange={onChange} />}
      {q.type === 'package' && packagesEditor}
      {TYPES_WITH_OPTIONS.includes(q.type) && q.type !== 'priced_checkboxes' && (
        <label className="flex flex-col gap-1 text-xs text-gray-600">
          {q.type === 'meals' ? tr.mealOptions : tr.choices}
          <textarea
            value={optionsText}
            onChange={(e) => {
              setOptionsText(e.target.value);
              onChange({ options: [...new Set(e.target.value.split('\n').map((s) => s.trim()).filter(Boolean))] });
            }}
            rows={3}
            className={input}
          />
        </label>
      )}
      {tr.typeHelp[q.type] && <p className="text-xs text-gray-500">{tr.typeHelp[q.type]}</p>}
    </div>
  );
}

// A priced question's currencies, then its choices, one row each: its text and a price in
// each of those currencies. Rows are kept as typed (a blank one too) and saved without the
// blanks. defaults: the currencies of the ways to pay, for a question with none ticked yet.
function PricedOptions({ q, currencies: defaults, onChange }: { q: Question; currencies: string[]; onChange: (change: Partial<Question>) => void }) {
  const tr = useT().eventRegistration;
  const currencies = q.currencies.length ? q.currencies : defaults;
  const [rows, setRows] = useState(() => (q.options.length ? q.options.map((name) => ({ name, prices: q.prices[name] ?? {} })) : [{ name: '', prices: {} }]));
  const commit = (next: { name: string; prices: Record<string, number> }[]) => {
    setRows(next);
    const options: string[] = [];
    const prices: Question['prices'] = {};
    for (const row of next) {
      const name = row.name.trim();
      if (!name || options.includes(name)) continue;
      options.push(name);
      if (Object.keys(row.prices).length) prices[name] = row.prices;
    }
    onChange({ options, prices, currencies });
  };
  const setRow = (i: number, change: Partial<(typeof rows)[number]>) => commit(rows.map((row, j) => (j === i ? { ...row, ...change } : row)));
  const small = 'cursor-pointer rounded px-2 py-1 text-xs text-red-600 hover:bg-gray-100';
  return (
    <div className="flex flex-col gap-2">
      <div className="flex flex-col gap-1 text-xs text-gray-600">
        {tr.currencies}
        <CurrencyPicker value={currencies} onChange={(next) => onChange({ currencies: next })} label={tr.currencies} />
      </div>
      {rows.map((row, i) => (
        <div key={i} className="flex flex-wrap items-end gap-2">
          <label className="flex min-w-40 flex-1 flex-col gap-1 text-xs text-gray-600">
            {tr.optionName}
            <input value={row.name} onChange={(e) => setRow(i, { name: e.target.value })} className="rounded border border-gray-300 px-2 py-1.5 text-sm" maxLength={100} />
          </label>
          {currencies.map((c) => (
            <label key={c} className="flex flex-col gap-1 text-xs text-gray-600">
              {tr.price(c)}
              <input
                type="number"
                min={0}
                step={isWholeUnits(c) ? 100 : 1}
                value={row.prices[c] ?? ''}
                onChange={(e) => {
                  const n = Number(e.target.value);
                  const prices = { ...row.prices };
                  if (e.target.value && n > 0) prices[c] = n;
                  else delete prices[c];
                  setRow(i, { prices });
                }}
                className="w-28 rounded border border-gray-300 px-2 py-1.5 text-sm"
              />
            </label>
          ))}
          <button type="button" className={small} onClick={() => commit(rows.filter((_, j) => j !== i))} aria-label={tr.removeOption}>
            ✕
          </button>
        </div>
      ))}
      <button
        type="button"
        onClick={() => setRows((rs) => [...rs, { name: '', prices: {} }])}
        className="cursor-pointer self-start rounded border border-gray-300 px-3 py-1 text-xs text-blue-700 hover:bg-blue-50"
      >
        {tr.addOption}
      </button>
      <p className="text-xs text-gray-500">{tr.pricesHelp(defaults.join(', '))}</p>
    </div>
  );
}
