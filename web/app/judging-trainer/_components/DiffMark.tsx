'use client';

import { DIFFICULTY_NOTES, type DifficultyRating } from '@/lib/judging';
import { TRAINER_SETTINGS } from '@/lib/judging-trainer';
import { NOTE_STYLE, NOTE_TINT } from '@/app/judge/_components/noteStyles';
import { Numberline } from '@/app/judge/_components/Numberline';
import { useT } from '@/lib/i18n/client';
import { noteLabel } from '@/lib/i18n/labels';

// A Difficulty example's mark: where the move sits on the trainer's numberline and
// how well it was completed. Drawn like the Diff Judge's own notes.

const LINE = TRAINER_SETTINGS.Diff.line!;

type Mark = { position: number; rating: DifficultyRating };

// Small, in the list: the Diff Judge's history chip (the rating's tint, a bar with a
// dot where the move sits, and the rating), without the time.
export function DiffMarkChip({ position, rating }: Mark) {
  const t = useT();
  const label = noteLabel(t, rating);
  return (
    <span
      aria-label={t.trainer.examples.markLabel(label)}
      className={`inline-flex items-center gap-1.5 self-start rounded-md px-2 py-1 ${NOTE_TINT[rating]}`}
    >
      <span className="relative h-6 w-1 shrink-0 rounded bg-black/20" aria-hidden="true">
        <span
          className="absolute left-1/2 h-2 w-2 -translate-x-1/2 rounded-full bg-current"
          style={{ bottom: `calc(${position * 100}% - 4px)` }}
        />
      </span>
      <span className="text-xs font-bold" aria-hidden="true">
        {label}
      </span>
    </span>
  );
}

// Large, beside the video: the completion in its colour over the numberline, with
// the named moves and the mark on it. Fills the height it is given.
export function DiffMarkPanel({ position, rating }: Mark) {
  const t = useT();
  return (
    <div className="flex h-full flex-col gap-2" aria-label={t.trainer.examples.markLabel(noteLabel(t, rating))}>
      <span className={`rounded-lg px-3 py-2 text-center text-lg font-bold ${NOTE_STYLE[rating]}`}>
        {noteLabel(t, rating)}
      </span>
      <Numberline line={LINE} marker={position} readOnly />
    </div>
  );
}

// The editor's mark: tap the numberline to place it, then pick its completion.
export function DiffMarkInput({
  position,
  rating,
  onChange,
}: {
  position: number | null;
  rating: DifficultyRating | null;
  onChange: (position: number | null, rating: DifficultyRating | null) => void;
}) {
  const t = useT();
  const text = t.trainer.examples;
  // Bad, Average, Good: the order of the Diff Judge's rating buttons.
  const ratings = [...DIFFICULTY_NOTES].reverse();
  return (
    <fieldset className="flex flex-col gap-2">
      <legend className="mb-1 text-xs font-medium">{text.mark}</legend>
      <p className="text-xs text-gray-600">{text.markHelp}</p>
      <div className="flex h-72">
        <Numberline line={LINE} marker={position} onPick={(p) => onChange(p, rating)} />
      </div>
      <div className="flex gap-1.5" role="group" aria-label={text.completion}>
        {ratings.map((r) => (
          <button
            key={r.type}
            type="button"
            aria-pressed={rating === r.type}
            onClick={() => onChange(position, r.type)}
            className={`min-w-0 flex-1 cursor-pointer rounded-lg px-1 py-2 text-sm font-bold transition ${
              rating === r.type ? `${NOTE_STYLE[r.type]} ring-2 ring-blue-600 ring-offset-2 ring-offset-background` : NOTE_TINT[r.type]
            }`}
          >
            {noteLabel(t, r.type)}
          </button>
        ))}
      </div>
      {(position !== null || rating !== null) && (
        <button
          type="button"
          onClick={() => onChange(null, null)}
          className="cursor-pointer self-start rounded border border-gray-300 px-2.5 py-1 text-sm hover:bg-gray-500/10"
        >
          {text.clearMark}
        </button>
      )}
    </fieldset>
  );
}
