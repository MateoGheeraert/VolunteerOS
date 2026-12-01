import 'server-only';
import { connection } from 'next/server';
import { getActiveMember, listMembers } from '@/server/auth';
import { canManageEvent, getEvent } from '@/server/events/queries';
import { listLabels } from '@/server/labels/queries';
import { todayInBrussels } from './task-rules';
import type { TasksContextValue } from './tasks-context';

export type ManagerTasksContext = TasksContextValue & { event: { id: string; endsAt: string } };

/**
 * The task context for pages of an event that create tasks outside the task page (the overview's
 * hints, the Promotie tab). Null for people who don't manage the event: they create none.
 */
export async function getManagerTasksContext(eventId: string): Promise<ManagerTasksContext | null> {
  const [event, me, canManage] = await Promise.all([
    getEvent(eventId),
    getActiveMember(),
    canManageEvent(eventId),
  ]);
  if (!canManage) return null;

  const [labels, members] = await Promise.all([listLabels(eventId), listMembers()]);
  // "Today" belongs to the request: tell Next.js before reading the clock.
  await connection();
  return {
    mode: 'event',
    event: { id: event.id, endsAt: event.endsAt },
    userId: me.userId,
    canManage,
    readOnly: event.status === 'archived',
    today: todayInBrussels(),
    labels,
    members: members
      .map((member) => ({ userId: member.user.id, name: member.user.name }))
      .sort((a, b) => a.name.localeCompare(b.name, 'nl')),
  };
}
