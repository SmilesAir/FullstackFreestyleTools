import { getCurrentUserAccess } from '@/lib/authz';
import { getMode } from '@/lib/db-mode';
import { listJudgingExamples } from '@/lib/judging-examples-queries';
import { trainerViewFromTab } from '@/lib/judging-trainer-tabs';
import { TrainerApp } from './_components/TrainerApp';

export default async function JudgingTrainerPage({ searchParams }: PageProps<'/judging-trainer'>) {
  // Signed out: the layout sends them to /login.
  const access = await getCurrentUserAccess();
  const examples = access ? await listJudgingExamples() : [];
  // Examples are only edited on Neon (a laptop's local database is never sent up).
  const canEditExamples =
    !!access && (access.isAdmin || access.permissions.has('judge_trainer_editor')) && getMode() !== 'local';
  // A link can open one screen: /judging-trainer?tab=examples.
  const initialView = trainerViewFromTab((await searchParams).tab);
  return <TrainerApp initialView={initialView} initialExamples={examples} canEditExamples={canEditExamples} />;
}
