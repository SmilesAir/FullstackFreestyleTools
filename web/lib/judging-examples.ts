// The Judging Trainer's Detailed Examples (judging_examples in schema.sql), shared by
// the browser and the server: YouTube videos showing what each judge's buttons mean.

import { CATEGORY_NOTES, isRating, type DifficultyRating, type NoteCategory } from './judging';
import { parseMusicLink } from './team-music-links';

export type JudgingExample = {
  id: string;
  section: string;
  youtubeId: string;
  // Where the video starts playing, and where it stops (null = its end).
  startSeconds: number;
  endSeconds: number | null;
  // Beside the thumbnail in the list, and the heading under the video.
  shortDescription: string;
  // The text under the video.
  description: string;
  // A Difficulty example's mark: where the move sits on the numberline (0 bottom to 1
  // top) and how well it was completed. Both null = no mark.
  diffPosition: number | null;
  diffRating: DifficultyRating | null;
};

// What the add and edit forms send. `link` carries the clip's start; `end` is a link to
// the same video at the clip's end, or a time, or empty.
// The mark is only kept for the Difficulty section.
export type ExampleInput = {
  link: string;
  end: string;
  shortDescription: string;
  description: string;
  diffPosition: number | null;
  diffRating: DifficultyRating | null;
};

export const MAX_SHORT_DESCRIPTION = 120;
export const MAX_DESCRIPTION = 5000;

// Difficulty has one section for every mix of move and rating.
export const DIFFICULTY_SECTION = 'difficulty';

// Each judge's sections, in order: one per button (its note type). The keys are
// unique across judges; examples are stored by them.
export const EXAMPLE_SECTIONS: Record<NoteCategory, readonly string[]> = {
  Diff: [DIFFICULTY_SECTION],
  AI: CATEGORY_NOTES.AI.map((n) => n.type),
  Ex: CATEGORY_NOTES.Ex.map((n) => n.type),
};

export const isExampleSection = (section: unknown): section is string =>
  typeof section === 'string' && Object.values(EXAMPLE_SECTIONS).some((list) => list.includes(section));

// "90", "90s", "1m30s", "1h2m3s", "1:30", "1:02:03" as seconds; null for anything else.
function parseTime(text: string | null): number | null {
  if (!text) return null;
  if (/^\d{1,6}$/.test(text)) return Number(text);
  const m =
    text.match(/^(?:(\d{1,2}):)?(\d{1,3}):([0-5]\d)$/) ?? text.match(/^(?:(\d{1,2})h)?(?:(\d{1,4})m)?(?:(\d{1,6})s)?$/);
  return m ? Number(m[1] ?? 0) * 3600 + Number(m[2] ?? 0) * 60 + Number(m[3] ?? 0) : null;
}

// A YouTube link's video, and the moment it points at (null = none); null for anything else.
function parseVideoLink(text: string): { youtubeId: string; seconds: number | null } | null {
  const link = parseMusicLink(text);
  if (link?.kind !== 'youtube') return null;
  const params = new URL(text.trim()).searchParams;
  return { youtubeId: link.id, seconds: parseTime(params.get('t') ?? params.get('start')) };
}

type Video = Pick<JudgingExample, 'youtubeId' | 'startSeconds' | 'endSeconds'>;

// Why a clip can't be used (worded in the dictionaries, trainer.examples).
export type ClipError = 'badLink' | 'badEnd' | 'endOtherVideo' | 'endBeforeStart';

// The video and times the form's two boxes ask for.
export function parseExampleClip(link: string, end: string): { error: ClipError } | { error: null; clip: Video } {
  const video = parseVideoLink(link);
  if (!video) return { error: 'badLink' };
  const startSeconds = video.seconds ?? 0;
  const endText = end.trim();
  let endSeconds: number | null = null;
  if (endText) {
    const endVideo = parseVideoLink(endText);
    if (endVideo && endVideo.youtubeId !== video.youtubeId) return { error: 'endOtherVideo' };
    endSeconds = endVideo ? endVideo.seconds : parseTime(endText);
    if (endSeconds === null) return { error: 'badEnd' };
    if (endSeconds <= startSeconds) return { error: 'endBeforeStart' };
  }
  return { error: null, clip: { youtubeId: video.youtubeId, startSeconds, endSeconds } };
}

// Why a mark can't be used (worded in the dictionaries, trainer.examples).
export type MarkError = 'markNeedsRating' | 'markNeedsPosition';

export type DiffMark = Pick<JudgingExample, 'diffPosition' | 'diffRating'>;

// The mark to save for an example in `section`: none outside Difficulty, else a
// position (0 to 1, to a thousandth) with its rating, or neither.
export function parseDiffMark(section: string, position: unknown, rating: unknown): { error: MarkError } | { error: null; mark: DiffMark } {
  const none = { error: null, mark: { diffPosition: null, diffRating: null } } as const;
  if (section !== DIFFICULTY_SECTION) return none;
  const placed = typeof position === 'number' && Number.isFinite(position);
  const rated = isRating(rating);
  if (!placed && !rated) return none;
  if (!rated) return { error: 'markNeedsRating' };
  if (!placed) return { error: 'markNeedsPosition' };
  return { error: null, mark: { diffPosition: Math.round(Math.min(1, Math.max(0, position)) * 1000) / 1000, diffRating: rating } };
}

// 1579 as "26:19", 3723 as "1:02:03".
export function clipTime(seconds: number): string {
  const two = (n: number) => String(n).padStart(2, '0');
  const h = Math.floor(seconds / 3600);
  const m = Math.floor((seconds % 3600) / 60);
  return h > 0 ? `${h}:${two(m)}:${two(seconds % 60)}` : `${m}:${two(seconds % 60)}`;
}

// "26:19 – 26:34" ("26:19" for a start only); null for the whole video.
export function clipRange({ startSeconds, endSeconds }: Pick<Video, 'startSeconds' | 'endSeconds'>): string | null {
  if (endSeconds !== null) return `${clipTime(startSeconds)} – ${clipTime(endSeconds)}`;
  return startSeconds > 0 ? clipTime(startSeconds) : null;
}

export const exampleLink = ({ youtubeId, startSeconds }: Pick<Video, 'youtubeId' | 'startSeconds'>) =>
  `https://www.youtube.com/watch?v=${youtubeId}${startSeconds > 0 ? `&t=${startSeconds}s` : ''}`;

// enablejsapi: Replay clip sends the player a command.
export const exampleEmbedUrl = ({ youtubeId, startSeconds, endSeconds }: Video) =>
  `https://www.youtube-nocookie.com/embed/${youtubeId}?rel=0&enablejsapi=1${startSeconds > 0 ? `&start=${startSeconds}` : ''}` +
  `${endSeconds !== null ? `&end=${endSeconds}` : ''}`;

export const exampleThumbnail = (youtubeId: string) => `https://i.ytimg.com/vi/${youtubeId}/mqdefault.jpg`;
