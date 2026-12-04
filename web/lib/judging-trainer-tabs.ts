import type { NoteCategory } from './judging';

// The Judging Trainer's screens, in the bar's order.
export type TrainerView = 'guide' | NoteCategory | 'results' | 'description' | 'examples';

// Each screen's name in the address (/judging-trainer?tab=examples), so a link can open
// one. The guide, the first screen, has no tab in the address.
export const TRAINER_TABS: Record<TrainerView, string> = {
  guide: 'guide',
  Diff: 'diff',
  AI: 'ai',
  Ex: 'ex',
  results: 'results',
  description: 'description',
  examples: 'examples',
};

export const TRAINER_VIEWS = Object.keys(TRAINER_TABS) as TrainerView[];

// The screen a ?tab= value names; anything else (or none) is the guide.
export function trainerViewFromTab(tab: unknown): TrainerView {
  const name = typeof tab === 'string' ? tab.toLowerCase() : '';
  return TRAINER_VIEWS.find((v) => TRAINER_TABS[v] === name) ?? 'guide';
}

// The trainer's address for a screen, keeping any other query and the #.
export function trainerTabUrl(view: TrainerView, current: string): string {
  const url = new URL(current);
  if (view === 'guide') url.searchParams.delete('tab');
  else url.searchParams.set('tab', TRAINER_TABS[view]);
  return `${url.pathname}${url.search}${url.hash}`;
}
