import type { Metadata } from 'next';
import { getTranslations } from 'next-intl/server';
import { Suspense } from 'react';
import { FormError } from '@/components/form-error';
import { Skeleton } from '@/components/ui/skeleton';
import { isOrgAdmin } from '@/features/members/permissions';
import { todayInBrussels } from '@/features/tasks/task-rules';
import { TasksView } from '@/features/tasks/tasks-view';
import { getMilaState } from '@/server/ai/queries';
import { getActiveMember, listMembers } from '@/server/auth';
import { getEvent, listEventManagers } from '@/server/events/queries';
import { listLabels } from '@/server/labels/queries';
import { listTasks } from '@/server/tasks/queries';

export const metadata: Metadata = { title: 'Taken' };

export default function EventTasksPage({
  params,
  searchParams,
}: PageProps<'/events/[eventId]/tasks'>) {
  return (
    <Suspense fallback={<Skeleton className="h-96 rounded-card bg-card" />}>
      <EventTasks params={params} searchParams={searchParams} />
    </Suspense>
  );
}

/**
 * The event's preparation tasks. The backend decides what each person sees (managers: all;
 * members: their own and unassigned ones) and may do; `canManage` only decides which controls show.
 */
async function EventTasks({
  params,
  searchParams,
}: Pick<PageProps<'/events/[eventId]/tasks'>, 'params' | 'searchParams'>) {
  const { eventId } = await params;
  // `?task=` opens that task, e.g. from a source chip in Mila's chat.
  const { task: openTask } = await searchParams;
  const [event, tasks, labels, me, members, managers, mila, t] = await Promise.all([
    getEvent(eventId),
    listTasks(eventId),
    listLabels(eventId),
    getActiveMember(),
    listMembers(),
    listEventManagers(eventId),
    getMilaState(eventId),
    getTranslations(),
  ]);
  const canManage = isOrgAdmin(me.role) || managers.some((manager) => manager.userId === me.userId);
  const readOnly = event.status === 'archived';

  return (
    <div className="flex flex-col gap-4">
      {readOnly && <FormError message={t('tasks.readOnly')} />}
      <TasksView
        tasks={tasks}
        mila={mila}
        mode="event"
        event={{ id: event.id, endsAt: event.endsAt }}
        userId={me.userId}
        canManage={canManage}
        readOnly={readOnly}
        today={todayInBrussels()}
        initialOpenId={typeof openTask === 'string' ? openTask : undefined}
        labels={labels}
        members={members
          .map((member) => ({ userId: member.user.id, name: member.user.name }))
          .sort((a, b) => a.name.localeCompare(b.name, 'nl'))}
      />
    </div>
  );
}
