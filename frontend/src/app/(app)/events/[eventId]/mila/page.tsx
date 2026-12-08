import type { Metadata } from 'next';
import { notFound } from 'next/navigation';
import { Suspense } from 'react';
import { Skeleton } from '@/components/ui/skeleton';
import { MilaChat } from '@/features/mila-chat/mila-chat';
import { MilaSidePanel } from '@/features/mila-chat/mila-side-panel';
import { getManagerTasksContext } from '@/features/tasks/manager-tasks-context';
import { getMilaConversation, getMilaState, listMilaConversations } from '@/server/ai/queries';

export const metadata: Metadata = { title: 'Mila' };

export default function EventMilaPage({
  params,
  searchParams,
}: PageProps<'/events/[eventId]/mila'>) {
  return (
    <Suspense fallback={<MilaSkeleton />}>
      <EventMila params={params} searchParams={searchParams} />
    </Suspense>
  );
}

/**
 * The Mila tab (docs/info.md §7.13): her chat about the event, and beside it what she proposes
 * and asks for the tasks. `?gesprek=` opens one of the organizer's conversations; without it a
 * new one starts. Only where Mila shows (managers, AI on, not archived).
 */
async function EventMila({
  params,
  searchParams,
}: Pick<PageProps<'/events/[eventId]/mila'>, 'params' | 'searchParams'>) {
  const { eventId } = await params;
  const { gesprek } = await searchParams;
  const mila = await getMilaState(eventId);
  if (!mila) notFound();

  const [conversations, tasks] = await Promise.all([
    listMilaConversations(eventId),
    getManagerTasksContext(eventId),
  ]);
  // A deleted or unknown conversation starts a new one rather than a 404.
  const open = conversations.find((conversation) => conversation.id === gesprek);
  const current = open ? await getMilaConversation(eventId, open.id) : null;

  return (
    <div className="flex flex-col gap-5 lg:grid lg:grid-cols-3 lg:items-start">
      <div className="lg:col-span-2">
        <MilaChat
          key={current?.id ?? 'new'}
          eventId={eventId}
          conversations={conversations}
          current={current}
        />
      </div>
      {tasks && <MilaSidePanel state={mila} tasks={tasks} />}
    </div>
  );
}

function MilaSkeleton() {
  return (
    <div className="grid gap-5 lg:grid-cols-3">
      <Skeleton className="h-[60vh] rounded-card bg-card lg:col-span-2" />
      <Skeleton className="h-80 rounded-card bg-card" />
    </div>
  );
}
