'use client';

import { useRef, useState } from 'react';
import type { DifficultyRating, NoteCategory } from '@/lib/judging';
import {
  addExample,
  deleteExample,
  moveExample,
  updateExample,
  type ExampleResult,
} from '@/lib/judging-examples-actions';
import {
  clipRange,
  clipTime,
  DIFFICULTY_SECTION,
  EXAMPLE_SECTIONS,
  exampleEmbedUrl,
  exampleLink,
  exampleThumbnail,
  type JudgingExample,
} from '@/lib/judging-examples';
import { MusicEmbed } from '@/app/_components/MusicEmbed';
import { NOTE_STYLE } from '@/app/judge/_components/noteStyles';
import { useT } from '@/lib/i18n/client';
import { categoryLabel, noteFullLabel } from '@/lib/i18n/labels';
import { DiffMarkChip, DiffMarkPanel } from './DiffMark';
import { ExampleForm } from './ExampleForm';

const JUDGES: NoteCategory[] = ['Diff', 'AI', 'Ex'];

const small =
  'cursor-pointer rounded border border-gray-300 px-2.5 py-1 text-sm hover:bg-gray-500/10 disabled:cursor-not-allowed disabled:opacity-40';

// Whether an example has a Difficulty mark to show.
const hasMark = (e: JudgingExample): e is JudgingExample & { diffPosition: number; diffRating: DifficultyRating } =>
  e.diffPosition !== null && e.diffRating !== null;

// Which form is open: adding to a section, or editing an example.
type Form = { add: string } | { edit: string } | null;

// Videos of what each judge's buttons mean: a scrolling list on the left (a section per
// button), and the chosen video with its text. Editors add and change them in place.
export function DetailedExamples({
  examples,
  onExamples,
  canEdit,
}: {
  examples: JudgingExample[];
  onExamples: (examples: JudgingExample[]) => void;
  canEdit: boolean;
}) {
  const t = useT();
  const text = t.trainer.examples;
  const [judge, setJudge] = useState<NoteCategory>('Diff');
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [form, setForm] = useState<Form>(null);
  const [dirty, setDirty] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const player = useRef<HTMLIFrameElement>(null);

  const sections = EXAMPLE_SECTIONS[judge].map((key) => ({
    key,
    title: key === DIFFICULTY_SECTION ? categoryLabel(t, 'Diff') : noteFullLabel(t, key),
    style: NOTE_STYLE[key] ?? 'bg-slate-700 text-white',
    items: examples.filter((e) => e.section === key),
  }));
  const listed = sections.flatMap((s) => s.items);
  // Nothing chosen (or the chosen one is another judge's, or gone): the first.
  const selected = listed.find((e) => e.id === selectedId) ?? listed[0] ?? null;
  const siblings = selected ? listed.filter((e) => e.section === selected.section) : [];
  const place = selected ? siblings.findIndex((e) => e.id === selected.id) : -1;
  const editing = form !== null && 'edit' in form && form.edit === selected?.id;

  // Plays the clip from its start again, still stopping at its end (a seek would lose
  // the end, so the player loads the clip afresh).
  function replay({ youtubeId, startSeconds, endSeconds }: JudgingExample) {
    const frame = player.current;
    frame?.contentWindow?.postMessage(
      JSON.stringify({
        event: 'command',
        func: 'loadVideoById',
        args: [{ videoId: youtubeId, startSeconds, endSeconds }],
        id: 1,
        channel: 'widget',
      }),
      new URL(frame.src).origin
    );
  }

  // Opens or closes a form; false if the person keeps what they were typing.
  function openForm(next: Form): boolean {
    if (dirty && !window.confirm(text.discardConfirm)) return false;
    setForm(next);
    setDirty(false);
    setError(null);
    return true;
  }

  // After a form is saved: shows the new list and the saved example.
  function saved(result: ExampleResult, id?: string): ExampleResult {
    if (result.error === null) {
      onExamples(result.examples);
      setForm(null);
      setDirty(false);
      setError(null);
      const show = id ?? result.id;
      if (show) setSelectedId(show);
    }
    return result;
  }

  // The buttons that change the list straight away.
  async function run(action: () => Promise<ExampleResult>) {
    setBusy(true);
    setError(null);
    const result: ExampleResult = await action().catch(() => ({ error: text.saveFailed }));
    if (result.error === null) onExamples(result.examples);
    else setError(result.error);
    setBusy(false);
  }

  return (
    <main className="flex w-full flex-1 flex-col-reverse justify-end gap-4 px-4 py-4 lg:h-[calc(100dvh-var(--judge-top-offset,0px))] lg:flex-none lg:flex-row lg:justify-start lg:overflow-hidden">
      <aside className="flex flex-col gap-3 lg:min-h-0 lg:w-80 lg:shrink-0">
        <div className="flex flex-wrap gap-1" role="group" aria-label={text.judge}>
          {JUDGES.map((j) => (
            <button
              key={j}
              type="button"
              aria-pressed={judge === j}
              onClick={() => {
                if (j !== judge && openForm(null)) setJudge(j);
              }}
              className={`cursor-pointer rounded border px-3 py-1.5 text-sm font-medium ${
                judge === j ? 'border-blue-600 bg-blue-600 text-white' : 'border-gray-300 hover:bg-gray-500/10'
              }`}
            >
              {t.trainer.views[j]}
            </button>
          ))}
        </div>

        <div className="flex flex-col gap-5 pb-20 lg:min-h-0 lg:flex-1 lg:overflow-y-auto lg:pr-2">
          {sections.map((section) => (
            <section key={section.key} className="flex flex-col gap-2">
              <h2 className={`rounded px-3 py-1.5 text-sm font-bold ${section.style}`}>{section.title}</h2>
              {section.items.length === 0 ? (
                <p className="px-1 text-sm text-gray-500">{text.empty}</p>
              ) : (
                <ul className="flex flex-col gap-1">
                  {section.items.map((e) => (
                    <li key={e.id}>
                      <button
                        type="button"
                        aria-current={e.id === selected?.id}
                        onClick={() => {
                          if (e.id === selected?.id || openForm(null)) setSelectedId(e.id);
                        }}
                        className={`flex w-full cursor-pointer items-center gap-3 rounded border p-1.5 text-left text-sm ${
                          e.id === selected?.id
                            ? 'border-blue-600 bg-blue-600/10'
                            : 'border-transparent hover:bg-gray-500/10'
                        }`}
                      >
                        <span className="relative w-28 shrink-0">
                          {/* eslint-disable-next-line @next/next/no-img-element -- YouTube's own thumbnail, already small */}
                          <img
                            src={exampleThumbnail(e.youtubeId)}
                            alt=""
                            loading="lazy"
                            className="aspect-video w-full rounded bg-gray-500/20 object-cover"
                          />
                          {/* Clips of one video share its picture: the times tell them apart. */}
                          {clipRange(e) && (
                            <span className="absolute right-1 bottom-1 rounded bg-black/80 px-1 text-[11px] leading-4 tabular-nums text-white">
                              {clipRange(e)}
                            </span>
                          )}
                        </span>
                        <span className="flex min-w-0 flex-col gap-1">
                          <span className="wrap-anywhere">{e.shortDescription}</span>
                          {hasMark(e) && <DiffMarkChip position={e.diffPosition} rating={e.diffRating} />}
                        </span>
                      </button>
                    </li>
                  ))}
                </ul>
              )}
              {canEdit &&
                (form !== null && 'add' in form && form.add === section.key ? (
                  <ExampleForm
                    section={section.key}
                    initial={{ link: '', end: '', shortDescription: '', description: '', diffPosition: null, diffRating: null }}
                    onDirty={setDirty}
                    onCancel={() => openForm(null)}
                    onSave={async (input) => saved(await addExample(section.key, input))}
                  />
                ) : (
                  <button
                    type="button"
                    onClick={() => openForm({ add: section.key })}
                    className="cursor-pointer rounded border border-dashed border-gray-400 px-3 py-2 text-sm text-blue-600 hover:bg-gray-500/10"
                  >
                    {text.add}
                  </button>
                ))}
            </section>
          ))}
        </div>
      </aside>

      <div className="min-w-0 lg:flex-1 lg:overflow-y-auto">
        {selected === null ? (
          <p className="text-sm text-gray-600">{text.noneForJudge}</p>
        ) : (
          // The video is never so big that its text is pushed off the screen.
          <article
            className={`mx-auto flex w-full flex-col gap-3 lg:pb-20 ${
              hasMark(selected) ? 'max-w-[min(78rem,calc(65dvh*16/9+14rem))]' : 'max-w-[min(64rem,calc(65dvh*16/9))]'
            }`}
          >
            {/* A Difficulty mark sits beside the video (under it on a phone). */}
            <div className="flex flex-col gap-3 sm:flex-row">
              <MusicEmbed
                key={`${selected.id}:${selected.youtubeId}:${selected.startSeconds}:${selected.endSeconds}`}
                ref={player}
                kind="youtube"
                embedUrl={exampleEmbedUrl(selected)}
                className="aspect-video w-full min-w-0 sm:flex-1"
              />
              {hasMark(selected) && (
                <div className="h-72 shrink-0 sm:h-auto sm:w-52">
                  <DiffMarkPanel position={selected.diffPosition} rating={selected.diffRating} />
                </div>
              )}
            </div>
            {/* YouTube's own play button can carry on past the clip's end. */}
            {selected.endSeconds !== null && (
              <button
                type="button"
                onClick={() => replay(selected)}
                className={`${small} self-start`}
              >
                {text.replay}
              </button>
            )}
            {editing ? (
              <ExampleForm
                key={selected.id}
                section={selected.section}
                initial={{
                  link: exampleLink(selected),
                  end: selected.endSeconds === null ? '' : clipTime(selected.endSeconds),
                  shortDescription: selected.shortDescription,
                  description: selected.description,
                  diffPosition: selected.diffPosition,
                  diffRating: selected.diffRating,
                }}
                onDirty={setDirty}
                onCancel={() => openForm(null)}
                onSave={async (input) => saved(await updateExample(selected.id, input), selected.id)}
              />
            ) : (
              <>
                <h1 className="text-xl font-semibold wrap-anywhere">{selected.shortDescription}</h1>
                {selected.description && (
                  <p className="text-sm leading-relaxed whitespace-pre-line wrap-anywhere">{selected.description}</p>
                )}
                {canEdit && (
                  <div className="flex flex-wrap gap-2">
                    <button
                      type="button"
                      disabled={busy}
                      onClick={() => {
                        if (openForm({ edit: selected.id })) setSelectedId(selected.id);
                      }}
                      className={small}
                    >
                      {t.common.edit}
                    </button>
                    <button
                      type="button"
                      disabled={busy || place <= 0}
                      onClick={() => {
                        setSelectedId(selected.id);
                        void run(() => moveExample(selected.id, -1));
                      }}
                      className={small}
                    >
                      {text.moveUp}
                    </button>
                    <button
                      type="button"
                      disabled={busy || place === siblings.length - 1}
                      onClick={() => {
                        setSelectedId(selected.id);
                        void run(() => moveExample(selected.id, 1));
                      }}
                      className={small}
                    >
                      {text.moveDown}
                    </button>
                    <button
                      type="button"
                      disabled={busy}
                      onClick={() => {
                        if (window.confirm(text.deleteConfirm(selected.shortDescription)))
                          void run(() => deleteExample(selected.id));
                      }}
                      className={`${small} text-red-600`}
                    >
                      {t.common.delete}
                    </button>
                  </div>
                )}
              </>
            )}
            {error && <p className="text-sm text-red-600">{error}</p>}
          </article>
        )}
      </div>
    </main>
  );
}
