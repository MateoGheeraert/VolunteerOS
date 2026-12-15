'use client';

import { useChat } from '@ai-sdk/react';
import { DefaultChatTransport } from 'ai';
import { History, MessageSquarePlus, Trash2 } from 'lucide-react';
import { useAction } from 'next-safe-action/hooks';
import { useTranslations } from 'next-intl';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useEffect, useRef, useState, type ComponentProps, type ReactNode } from 'react';
import { toast } from 'sonner';
import type { Components, ExtraProps } from 'streamdown';
import type {
  MilaChatTool,
  MilaConversation,
  MilaConversationDetail,
  Label,
  MilaProposalBlock,
} from '@/api/generated/types.gen';
import {
  Conversation,
  ConversationContent,
  ConversationScrollButton,
} from '@/components/mila/elements/conversation';
import { Message, MessageContent, MessageResponse } from '@/components/mila/elements/message';
import {
  PromptInput,
  PromptInputFooter,
  PromptInputSubmit,
  PromptInputTextarea,
} from '@/components/mila/elements/prompt-input';
import { Suggestion, Suggestions } from '@/components/mila/elements/suggestion';
import {
  MILA_NAME,
  MILA_QUESTION_MAX,
  MilaAvatar,
  MilaFailure,
  MilaThinking,
} from '@/components/mila';
import { Button } from '@/components/ui/button';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import { useAiLive } from '@/features/ai/use-ai-live';
import { pickableNow, type PickableNow } from '@/features/budget/mila/schemas';
import { useConfirm } from '@/features/planning/confirm-dialog';
import { formatDateTime } from '@/lib/format';
import { cn } from '@/lib/utils';
import { deleteMilaConversation } from '@/server/ai/actions';
import {
  answerMarkdown,
  blocksByMessage,
  isSourceLink,
  streamingText,
  toChatMessages,
  type MilaUIMessage,
} from './chat-view';
import type { PickableSupplier } from '@/features/suppliers/supplier-picker';
import { ProposalBlock } from './proposal-block';

const STARTERS = ['missing', 'budget', 'lastYear'] as const;

/** How often the page asks again for an answer the backend is still writing. */
const WAIT_MS = 3000;

/** One column for the conversation and the input, so it reads well on any screen. */
const COLUMN = 'mx-auto w-full max-w-3xl';

/**
 * Mila's chat on one event (docs/info.md §7.13), the whole page: the organizer's conversation with
 * her, her answer streaming in with what she reads, and her sources as chips. Built on the AI
 * SDK's `useChat` and the AI Elements components. The backend keeps the conversation, so a
 * question goes out alone, with the conversation it belongs to. Under an answer that started
 * runs, their proposals (ProposalBlock): kept current by the AI stream, which refreshes the page.
 */
export function MilaChat({
  eventId,
  eventName,
  conversations,
  current,
  labels,
  suppliers,
  tasks,
}: {
  eventId: string;
  eventName: string;
  conversations: MilaConversation[];
  current: MilaConversationDetail | null;
  /** The event's labels, for the budget lines she proposes. */
  labels: Label[];
  /** The organization's suppliers and the event's tasks: a budget line she proposes may name ones gone since. */
  suppliers: PickableSupplier[];
  tasks: { id: string }[];
}) {
  const t = useTranslations('mila.chat');
  const tAll = useTranslations();
  const router = useRouter();
  const base = `/events/${eventId}/mila`;
  const [conversationId, setConversationId] = useState(current?.id ?? null);
  const [reading, setReading] = useState<MilaChatTool | null>(null);
  const [confirmDialog, confirm] = useConfirm();
  // Where the answer being written belongs, for when it's done.
  const answering = useRef<string | null>(null);
  const startedNew = useRef(false);
  const [refused, setRefused] = useState(false);
  const [transport] = useState(() => chatTransport(eventId, setRefused));
  useAiLive(eventId);
  const blocks = blocksByMessage(current?.messages ?? []);

  const { messages, sendMessage, status, stop } = useChat<MilaUIMessage>({
    messages: toChatMessages(current?.messages ?? []),
    transport,
    onData: (part) => {
      if (part.type === 'data-conversation') {
        answering.current = part.data.id;
        setConversationId(part.data.id);
      } else if (part.type === 'data-reading') {
        setReading(part.data.tool);
      }
    },
    onFinish: () => {
      setReading(null);
      // A new conversation gets its address; the list takes the latest order.
      if (startedNew.current && answering.current) {
        router.replace(`${base}?gesprek=${answering.current}`);
      } else {
        router.refresh();
      }
      startedNew.current = false;
    },
    onError: () => setReading(null),
  });

  const busy = status === 'submitted' || status === 'streaming';
  // `busy` comes with the next render: two quick submits would both get through without this.
  const sending = useRef(false);
  const ask = (question: string) => {
    const text = question.trim();
    if (!text || busy || sending.current) return;
    sending.current = true;
    startedNew.current = conversationId === null;
    void sendMessage({ text }, { body: conversationId ? { conversationId } : {} }).finally(() => {
      sending.current = false;
    });
  };

  // An answer stored as still being written (she was stopped, and the page came back before the
  // backend saved it): ask again until it is done; the page then starts the chat afresh.
  const waiting = !busy && current?.messages.at(-1)?.status === 'answering';
  useEffect(() => {
    if (!waiting) return;
    const timer = setTimeout(() => router.refresh(), WAIT_MS);
    return () => clearTimeout(timer);
  }, [waiting, router]);

  const remove = useAction(deleteMilaConversation.bind(null, eventId, conversationId ?? ''), {
    onSuccess: () => router.replace(base),
    onError: ({ error }) => toast.error(tAll(error.serverError?.message ?? 'common.genericError')),
  });
  async function onDelete() {
    const ok = await confirm({
      title: t('deleteTitle'),
      body: t('deleteBody', { name: MILA_NAME }),
      confirmLabel: t('deleteConfirm'),
      destructive: true,
    });
    if (ok) remove.execute();
  }

  return (
    <div
      data-mila-chat
      className="flex h-[calc(100dvh-7rem)] min-h-96 flex-col md:h-[calc(100dvh-4rem)]"
    >
      {confirmDialog}
      <div className="flex items-center gap-1">
        <p className="mr-auto flex min-w-0 items-center gap-2 font-bold text-mila-ink">
          <MilaAvatar size="xs" />
          <span className="truncate">{t('about', { name: MILA_NAME, event: eventName })}</span>
        </p>
        <DropdownMenu>
          <DropdownMenuTrigger asChild>
            <Button variant="ghost" size="sm">
              <History aria-hidden />
              {t('conversations')}
            </Button>
          </DropdownMenuTrigger>
          <DropdownMenuContent align="end" className="w-72">
            <DropdownMenuLabel>{t('conversations')}</DropdownMenuLabel>
            <DropdownMenuSeparator />
            {conversations.length === 0 && (
              <DropdownMenuItem disabled>{t('noConversations')}</DropdownMenuItem>
            )}
            {conversations.map((item) => (
              <DropdownMenuItem key={item.id} asChild>
                <Link
                  href={`${base}?gesprek=${item.id}`}
                  className={cn(
                    'flex flex-col items-start gap-0.5',
                    item.id === conversationId && 'font-bold',
                  )}
                >
                  <span className="line-clamp-1">{item.title}</span>
                  <span className="text-xs text-muted-foreground">
                    {formatDateTime(item.updatedAt)}
                  </span>
                </Link>
              </DropdownMenuItem>
            ))}
          </DropdownMenuContent>
        </DropdownMenu>
        {conversationId && (
          <Button
            variant="ghost"
            size="icon-sm"
            onClick={() => void onDelete()}
            disabled={busy || remove.isPending}
            aria-label={t('delete')}
            title={t('delete')}
          >
            <Trash2 aria-hidden />
          </Button>
        )}
        <Button variant="ghost" size="sm" asChild>
          <Link href={base}>
            <MessageSquarePlus aria-hidden />
            {t('newConversation')}
          </Link>
        </Button>
      </div>

      <Conversation className="min-h-0">
        <ConversationContent className={cn(COLUMN, 'gap-6 px-0 py-6')}>
          {messages.length === 0 ? (
            <Welcome />
          ) : (
            messages.map((message, index) =>
              message.role === 'user' ? (
                <Message key={message.id} from="user">
                  <MessageContent className="rounded-card bg-primary px-4 py-3 text-base whitespace-pre-wrap text-primary-foreground group-[.is-user]:rounded-card group-[.is-user]:bg-primary group-[.is-user]:text-primary-foreground">
                    {questionOf(message)}
                  </MessageContent>
                </Message>
              ) : (
                <Answer
                  key={message.id}
                  eventId={eventId}
                  labels={labels}
                  pickable={pickableNow(suppliers, tasks)}
                  blocks={blocks.get(message.id)}
                  message={message}
                  live={busy && index === messages.length - 1}
                  reading={reading}
                />
              ),
            )
          )}
          {busy && messages.at(-1)?.role === 'user' && (
            <MilaLine>
              <Reading tool={reading} />
            </MilaLine>
          )}
          {status === 'error' && (
            <MilaLine>
              <p>
                {refused ? (
                  tAll('mila.common.refused.unavailable')
                ) : (
                  <MilaFailure reason="failed" />
                )}
              </p>
            </MilaLine>
          )}
        </ConversationContent>
        <ConversationScrollButton />
      </Conversation>

      <div className={cn(COLUMN, 'flex flex-col gap-3 pt-2')}>
        {messages.length === 0 && (
          <Suggestions>
            {STARTERS.map((key) => (
              <Suggestion
                key={key}
                suggestion={t(`starters.${key}`)}
                onClick={ask}
                disabled={busy}
                className="bg-card"
              />
            ))}
          </Suggestions>
        )}
        <PromptInput
          onSubmit={({ text }) => ask(text)}
          className="rounded-card bg-card shadow-soft"
        >
          <PromptInputTextarea
            placeholder={t('placeholder', { name: MILA_NAME })}
            aria-label={t('placeholder', { name: MILA_NAME })}
            maxLength={MILA_QUESTION_MAX}
            className="text-base"
          />
          <PromptInputFooter className="justify-end">
            <PromptInputSubmit
              status={status}
              onStop={() => void stop()}
              variant="mila"
              size="icon-sm"
              aria-label={busy ? t('stop') : t('send')}
            />
          </PromptInputFooter>
        </PromptInput>
      </div>
    </div>
  );
}

/** An empty conversation: who she is and what she does. The starters sit above the input. */
function Welcome() {
  const t = useTranslations('mila.chat');
  return (
    <div className="m-auto flex max-w-md flex-col items-center gap-4 py-10 text-center">
      <MilaAvatar size="lg" />
      <h2 className="text-xl font-bold text-mila-ink">{t('title', { name: MILA_NAME })}</h2>
      <p className="text-muted-foreground">{t('intro')}</p>
    </div>
  );
}

/** Her answer: saved with its source chips, still streaming, or why it failed. */
function Answer({
  eventId,
  labels,
  pickable,
  blocks,
  message,
  live,
  reading,
}: {
  eventId: string;
  labels: Label[];
  pickable: PickableNow;
  /** As the page last loaded them; undefined for an answer the page hasn't loaded yet. */
  blocks: MilaProposalBlock[] | undefined;
  message: MilaUIMessage;
  live: boolean;
  reading: MilaChatTool | null;
}) {
  const saved = message.parts.find((part) => part.type === 'data-answer')?.data;
  const proposals = (blocks ?? saved?.proposals ?? []).map((block) => (
    <ProposalBlock
      key={block.run.id}
      eventId={eventId}
      block={block}
      labels={labels}
      pickable={pickable}
    />
  ));

  if (saved?.status === 'answering') {
    return (
      <MilaLine>
        <Reading tool={null} />
      </MilaLine>
    );
  }
  if (saved?.status === 'failed') {
    return (
      <MilaLine>
        <p>
          <MilaFailure reason={saved.failureReason} />
        </p>
        {proposals}
      </MilaLine>
    );
  }
  if (saved) {
    return (
      <MilaLine>
        <MessageResponse components={ANSWER_COMPONENTS}>
          {answerMarkdown(saved.content, saved.sources)}
        </MessageResponse>
        {proposals}
      </MilaLine>
    );
  }

  const text = streamingText(
    message.parts.flatMap((part) => (part.type === 'text' ? [part.text] : [])).join(''),
  );
  return (
    <MilaLine>
      {text && <MessageResponse isAnimating={live}>{text}</MessageResponse>}
      {live ? (
        <Reading tool={reading} />
      ) : (
        // The stream broke off before her saved answer came.
        !text && (
          <p>
            <MilaFailure reason="failed" />
          </p>
        )
      )}
    </MilaLine>
  );
}

/** Mila speaking: her face beside her words, no bubble. */
function MilaLine({ children }: { children: ReactNode }) {
  return (
    <Message from="assistant" className="max-w-full flex-row items-start gap-3">
      <MilaAvatar size="sm" className="shrink-0" />
      <MessageContent className="min-w-0 flex-1 pt-1 text-base leading-relaxed">
        {children}
      </MessageContent>
    </Message>
  );
}

/** "Mila leest de begroting…" while she uses a tool, "Mila denkt na…" otherwise. */
function Reading({ tool }: { tool: MilaChatTool | null }) {
  const t = useTranslations('mila.chat');
  return (
    <MilaThinking>
      {tool ? t(`reading.${tool}`, { name: MILA_NAME }) : t('thinking', { name: MILA_NAME })}
    </MilaThinking>
  );
}

/** A link in her answer: a chip for one of her sources, an ordinary link otherwise. */
function SourceChip({ href, children }: ComponentProps<'a'> & ExtraProps) {
  if (!href || !isSourceLink(href)) {
    return (
      <a href={href} target="_blank" rel="noreferrer" className="underline">
        {children}
      </a>
    );
  }
  return (
    <Link
      href={href}
      className="mx-0.5 inline-flex max-w-56 translate-y-[-1px] items-center rounded-full bg-mila-tint px-2.5 py-0.5 align-middle text-xs font-bold text-mila-ink no-underline outline-none hover:bg-mila/15 focus-visible:ring-[3px] focus-visible:ring-mila-bright/50"
    >
      <span className="truncate">{children}</span>
    </Link>
  );
}

/**
 * Sends a question to the Next route that passes it to Nest: only the question and its
 * conversation (passed to `sendMessage`), as the backend keeps the history. `onRefused` hears whether Mila said no (409).
 */
function chatTransport(eventId: string, onRefused: (refused: boolean) => void) {
  return new DefaultChatTransport<MilaUIMessage>({
    api: `/api/events/${eventId}/ai/chat`,
    // `body` is what `sendMessage` gave: the conversation, if there is one yet.
    prepareSendMessagesRequest: ({ messages, body }) => ({
      body: { ...body, question: questionOf(messages.at(-1)) },
    }),
    fetch: async (input, init) => {
      const response = await fetch(input, init);
      onRefused(response.status === 409);
      return response;
    },
  });
}

/** Streamdown renders her links with these. */
const ANSWER_COMPONENTS = { a: SourceChip } as Components;

/** The text of a question. */
function questionOf(message: MilaUIMessage | undefined): string {
  return (message?.parts ?? [])
    .flatMap((part) => (part.type === 'text' ? [part.text] : []))
    .join('');
}
