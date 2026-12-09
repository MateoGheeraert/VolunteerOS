import type { Metadata } from 'next';
import { getTranslations } from 'next-intl/server';
import { Suspense } from 'react';
import { FormError } from '@/components/form-error';
import { Skeleton } from '@/components/ui/skeleton';
import { PlanningWithMila } from '@/features/planning/mila/planning-with-mila';
import { isOrgAdmin } from '@/features/members/permissions';
import { PlanningBoard } from '@/features/planning/planning-board';
import { getActiveMember } from '@/server/auth';
import { getMilaState } from '@/server/ai/queries';
import { getEvent, listEventManagers } from '@/server/events/queries';
import { getPlanning, listPlanningRules } from '@/server/planning/queries';

export const metadata: Metadata = { title: 'Planning' };

export default function EventPlanningPage({
  params,
  searchParams,
}: PageProps<'/events/[eventId]/planning'>) {
  return (
    <Suspense fallback={<Skeleton className="h-96 rounded-card bg-card" />}>
      <EventPlanning params={params} searchParams={searchParams} />
    </Suspense>
  );
}

/**
 * Teams, shifts and volunteers of the event. Everyone in the organization sees the board; only
 * admins and the event's managers change it (the backend enforces that, `canManage` only decides
 * which controls show). They also get Mila above the board (docs/info.md §7.7.1).
 */
async function EventPlanning({
  params,
  searchParams,
}: Pick<PageProps<'/events/[eventId]/planning'>, 'params' | 'searchParams'>) {
  const { eventId } = await params;
  // `?team=` or `?shift=` opens it, e.g. from a source chip in Mila's chat.
  const { team, shift } = await searchParams;
  const initialOpen = {
    team: typeof team === 'string' ? team : undefined,
    shift: typeof shift === 'string' ? shift : undefined,
  };
  const [event, planning, me, managers, t] = await Promise.all([
    getEvent(eventId),
    getPlanning(eventId),
    getActiveMember(),
    listEventManagers(eventId),
    getTranslations(),
  ]);
  const canManage = isOrgAdmin(me.role) || managers.some((manager) => manager.userId === me.userId);
  const readOnly = event.status === 'archived';
  const mila = await getMilaState(eventId);
  const rules = mila ? await listPlanningRules(eventId) : [];

  return (
    <div className="flex flex-col gap-4">
      {readOnly && <FormError message={t('planning.readOnly')} />}
      {mila ? (
        <PlanningWithMila
          event={event}
          planning={planning}
          state={mila}
          rules={rules}
          initialOpen={initialOpen}
        />
      ) : (
        <PlanningBoard
          event={event}
          planning={planning}
          canManage={canManage}
          readOnly={readOnly}
          initialOpen={initialOpen}
        />
      )}
    </div>
  );
}
