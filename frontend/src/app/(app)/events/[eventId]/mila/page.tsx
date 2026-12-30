import type { Metadata } from 'next';
import { notFound } from 'next/navigation';
import { Suspense } from 'react';
import { Skeleton } from '@/components/ui/skeleton';
import { MilaChat } from '@/features/mila-chat/mila-chat';
import { getMilaConversation, getMilaState, listMilaConversations } from '@/server/ai/queries';
import { getEvent } from '@/server/events/queries';
import { listLabels } from '@/server/labels/queries';
import { listSuppliers } from '@/server/suppliers/queries';
import { listTasks } from '@/server/tasks/queries';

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
 * The Mila tab (docs/info.md §7.13): her chat about the event, the page's full width.
 * `?gesprek=` opens one of the organizer's conversations; without it a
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

  const [conversations, event, labels, suppliers, tasks] = await Promise.all([
    listMilaConversations(eventId),
    getEvent(eventId),
    listLabels(eventId),
    listSuppliers(),
    listTasks(eventId),
  ]);
  // A deleted or unknown conversation starts a new one rather than a 404.
  const open = conversations.find((conversation) => conversation.id === gesprek);
  const current = open ? await getMilaConversation(eventId, open.id) : null;

  return (
    <MilaChat
      // A new conversation, or her answer finished after the page asked again (MilaChat waits for
      // one still being written), starts the chat afresh from what is stored.
      key={`${current?.id ?? 'new'}:${current?.messages.at(-1)?.status ?? ''}`}
      eventId={eventId}
      eventName={event.name}
      conversations={conversations}
      current={current}
      labels={labels}
      // As on the budget page: what a budget line she proposes may still link to.
      suppliers={suppliers.map((supplier) => ({
        id: supplier.id,
        name: supplier.name,
        archived: supplier.archivedAt !== null,
      }))}
      tasks={tasks.map((task) => ({ id: task.id }))}
    />
  );
}

function MilaSkeleton() {
  return (
    <Skeleton className="h-[calc(100dvh-7rem)] min-h-96 rounded-card bg-card md:h-[calc(100dvh-4rem)]" />
  );
}
