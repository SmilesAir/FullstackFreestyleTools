'use client';

import { useState } from 'react';
import type { ExampleResult } from '@/lib/judging-examples-actions';
import {
  clipRange,
  MAX_DESCRIPTION,
  MAX_SHORT_DESCRIPTION,
  parseDiffMark,
  parseExampleClip,
  DIFFICULTY_SECTION,
  type ExampleInput,
} from '@/lib/judging-examples';
import { useT } from '@/lib/i18n/client';
import { DiffMarkInput } from './DiffMark';

const field = 'w-full rounded border border-gray-300 bg-background px-2 py-1.5 text-sm font-normal';

// The boxes for one example, used in place to add one (in the list) and to edit one
// (under its video), for an example in `section` (Difficulty's also have a mark). `onSave` saves it and answers what the server said; whoever
// opened the form closes it once saved.
export function ExampleForm({
  section,
  initial,
  onSave,
  onCancel,
  onDirty,
}: {
  section: string;
  initial: ExampleInput;
  onSave: (input: ExampleInput) => Promise<ExampleResult>;
  onCancel: () => void;
  // Whether there is typing that closing the form would lose.
  onDirty: (dirty: boolean) => void;
}) {
  const t = useT();
  const [input, setInput] = useState(initial);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const parsed = parseExampleClip(input.link, input.end);
  const range = parsed.error === null ? clipRange(parsed.clip) : null;
  const length = parsed.error === null && parsed.clip.endSeconds !== null ? parsed.clip.endSeconds - parsed.clip.startSeconds : null;

  function change(part: Partial<ExampleInput>) {
    const next = { ...input, ...part };
    setInput(next);
    onDirty(
      next.link !== initial.link ||
        next.end !== initial.end ||
        next.shortDescription !== initial.shortDescription ||
        next.description !== initial.description ||
        next.diffPosition !== initial.diffPosition ||
        next.diffRating !== initial.diffRating
    );
  }

  async function save() {
    if (parsed.error !== null) return setError(t.trainer.examples[parsed.error]);
    if (!input.shortDescription.trim()) return setError(t.trainer.examples.needsShort);
    const mark = parseDiffMark(section, input.diffPosition, input.diffRating);
    if (mark.error !== null) return setError(t.trainer.examples[mark.error]);
    setSaving(true);
    setError(null);
    const result: ExampleResult = await onSave(input).catch(() => ({ error: t.trainer.examples.saveFailed }));
    if (result.error === null) return;
    setError(result.error);
    setSaving(false);
  }

  return (
    <form
      noValidate
      onSubmit={(e) => {
        e.preventDefault();
        void save();
      }}
      className="flex flex-col gap-2 rounded border border-gray-300 p-3"
    >
      <label className="flex flex-col gap-1 text-xs font-medium">
        {t.trainer.examples.link}
        <input
          type="url"
          autoFocus
          value={input.link}
          onChange={(e) => change({ link: e.target.value })}
          placeholder="https://www.youtube.com/watch?v=…"
          className={field}
        />
      </label>
      <p className="text-xs text-gray-600">{t.trainer.examples.linkHelp}</p>
      <label className="flex flex-col gap-1 text-xs font-medium">
        {t.trainer.examples.end}
        <input value={input.end} onChange={(e) => change({ end: e.target.value })} placeholder="26:34" className={field} />
      </label>
      <p className="text-xs text-gray-600">{t.trainer.examples.endHelp}</p>
      {range && <p className="text-xs font-medium">{t.trainer.examples.clip(range, length)}</p>}
      <label className="flex flex-col gap-1 text-xs font-medium">
        {t.trainer.examples.short}
        <input
          value={input.shortDescription}
          maxLength={MAX_SHORT_DESCRIPTION}
          onChange={(e) => change({ shortDescription: e.target.value })}
          className={field}
        />
      </label>
      <label className="flex flex-col gap-1 text-xs font-medium">
        {t.trainer.examples.long}
        <textarea
          rows={6}
          value={input.description}
          maxLength={MAX_DESCRIPTION}
          onChange={(e) => change({ description: e.target.value })}
          className={field}
        />
      </label>
      {section === DIFFICULTY_SECTION && (
        <DiffMarkInput
          position={input.diffPosition}
          rating={input.diffRating}
          onChange={(diffPosition, diffRating) => change({ diffPosition, diffRating })}
        />
      )}
      {error && <p className="text-sm text-red-600">{error}</p>}
      <div className="flex gap-2">
        <button
          type="submit"
          disabled={saving}
          className="cursor-pointer rounded bg-blue-600 px-3 py-1.5 text-sm font-medium text-white hover:bg-blue-700 disabled:opacity-50"
        >
          {saving ? t.common.saving : t.common.save}
        </button>
        <button
          type="button"
          disabled={saving}
          onClick={onCancel}
          className="cursor-pointer rounded border border-gray-300 px-3 py-1.5 text-sm disabled:opacity-50"
        >
          {t.common.cancel}
        </button>
      </div>
    </form>
  );
}
