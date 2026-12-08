'use client';

import { History, MessageSquarePlus, Trash2 } from 'lucide-react';
import { useAction } from 'next-safe-action/hooks';
import { useTranslations } from 'next-intl';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useEffect, useRef, useState } from 'react';
import { toast } from 'sonner';
import type {
  MilaChatEvent,
  MilaConversation,
  MilaConversationDetail,
  MilaMessage,
} from '@/api/generated/types.gen';
import {
  MILA_NAME,
  MILA_QUESTION_MAX,
  MilaAvatar,
  MilaFailure,
  MilaInput,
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
import { useConfirm } from '@/features/planning/confirm-dialog';
import { formatDateTime } from '@/lib/format';
import { cn } from '@/lib/utils';
import { deleteMilaConversation } from '@/server/ai/actions';
import { answerParts, readLines, sourceHref, streamingText } from './chat-view';

const STARTERS = ['missing', 'budget', 'lastYear'] as const;

type Failure = NonNullable<MilaMessage['failureReason']>;

/** A message as shown: `refused` when the backend said no (409) before storing anything. */
type ChatMessage = MilaMessage & { refused?: boolean };

/**
 * Mila's chat on one event (docs/info.md §7.13): the organizer's conversation with her, her
 * answer streaming in with what she is reading, and chips for her sources. A new conversation
 * starts with three questions to pick from.
 */
export function MilaChat({
  eventId,
  conversations,
  current,
}: {
  eventId: string;
  conversations: MilaConversation[];
  current: MilaConversationDetail | null;
}) {
  const t = useTranslations('mila.chat');
  const tAll = useTranslations();
  const router = useRouter();
  const base = `/events/${eventId}/mila`;
  const [conversationId, setConversationId] = useState(current?.id ?? null);
  const [messages, setMessages] = useState<ChatMessage[]>(current?.messages ?? []);
  const [draft, setDraft] = useState('');
  const [busy, setBusy] = useState(false);
  const [reading, setReading] = useState<string | null>(null);
  const [live, setLive] = useState('');
  const [confirmDialog, confirm] = useConfirm();
  const end = useRef<HTMLDivElement>(null);

  const remove = useAction(deleteMilaConversation.bind(null, eventId, conversationId ?? ''), {
    onSuccess: () => router.replace(base),
    onError: ({ error }) => toast.error(tAll(error.serverError?.message ?? 'common.genericError')),
  });

  useEffect(() => {
    end.current?.scrollIntoView({ block: 'end', behavior: 'smooth' });
  }, [messages.length, live]);

  /** Shows a failed answer for a question the backend never got to store. */
  const failLocally = (question: string, reason: Failure, refused = false) =>
    setMessages((before) => [
      ...before,
      localMessage('user', question, 'done', null),
      { ...localMessage('assistant', '', 'failed', reason), refused },
    ]);

  async function ask(question: string) {
    const text = question.trim();
    if (!text || busy) return;
    setBusy(true);
    setDraft('');
    setLive('');
    let started = false;
    let answerId: string | null = null;
    let startedNew = false;
    let savedId = conversationId;
    try {
      const response = await fetch(`/api/events/${eventId}/ai/chat`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ question: text, ...(conversationId && { conversationId }) }),
      });
      if (!response.ok || !response.body) {
        failLocally(text, 'failed', response.status === 409);
        return;
      }
      const reader = response.body.pipeThrough(new TextDecoderStream()).getReader();
      let buffer = '';
      for (;;) {
        const { done, value } = await reader.read();
        if (done) break;
        const { lines, rest } = readLines(buffer + value);
        buffer = rest;
        for (const line of lines) {
          const event = JSON.parse(line) as MilaChatEvent;
          switch (event.type) {
            case 'start':
              started = true;
              startedNew = savedId === null;
              savedId = event.conversation.id;
              answerId = event.answer.id;
              setConversationId(savedId);
              setMessages((before) => [...before, event.question, event.answer]);
              break;
            case 'tool':
              setReading(event.name);
              break;
            case 'text':
              setReading(null);
              setLive((before) => before + event.delta);
              break;
            case 'done':
            case 'failed':
              setMessages((before) =>
                before.map((message) => (message.id === event.answer.id ? event.answer : message)),
              );
              setLive('');
              break;
          }
        }
      }
    } catch {
      if (!started) failLocally(text, 'failed');
    } finally {
      // The stream broke off before her saved answer came: it is not coming any more.
      const cut = answerId;
      if (cut) {
        setMessages((before) =>
          before.map((message) =>
            message.id === cut && message.status === 'answering'
              ? { ...message, status: 'failed', failureReason: 'failed' }
              : message,
          ),
        );
      }
      setLive('');
      setBusy(false);
      setReading(null);
      // A new conversation gets its address; the list takes the latest order.
      if (startedNew && savedId) router.replace(`${base}?gesprek=${savedId}`);
      else router.refresh();
    }
  }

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
    <section className="flex min-h-[60vh] flex-col overflow-hidden rounded-card bg-mila-tint shadow-soft">
      {confirmDialog}
      <header className="flex flex-wrap items-center gap-2 border-b border-mila/10 px-4 py-3 sm:px-6">
        <MilaAvatar size="sm" />
        <h2 className="mr-auto font-bold text-mila-ink">{t('title', { name: MILA_NAME })}</h2>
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
            {conversations.map((conversation) => (
              <DropdownMenuItem key={conversation.id} asChild>
                <Link
                  href={`${base}?gesprek=${conversation.id}`}
                  className={cn(
                    'flex flex-col items-start gap-0.5',
                    conversation.id === conversationId && 'font-bold',
                  )}
                >
                  <span className="line-clamp-1">{conversation.title}</span>
                  <span className="text-xs text-muted-foreground">
                    {formatDateTime(conversation.updatedAt)}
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
        <Button variant="mila-soft" size="sm" asChild>
          <Link href={base}>
            <MessageSquarePlus aria-hidden />
            {t('newConversation')}
          </Link>
        </Button>
      </header>

      <div
        className="flex flex-1 flex-col gap-4 overflow-y-auto px-4 py-5 sm:px-6"
        aria-live="polite"
      >
        {messages.length === 0 ? (
          <Starters disabled={busy} onPick={(question) => void ask(question)} />
        ) : (
          messages.map((message) =>
            message.role === 'user' ? (
              <Question key={message.id} text={message.content} />
            ) : (
              <Answer
                key={message.id}
                message={message}
                live={live}
                reading={message.status === 'answering' ? reading : null}
              />
            ),
          )
        )}
        <div ref={end} />
      </div>

      <div className="border-t border-mila/10 bg-card/60 px-4 py-3 sm:px-6">
        <MilaInput
          value={draft}
          onValueChange={setDraft}
          onSend={(question) => void ask(question)}
          placeholder={t('placeholder', { name: MILA_NAME })}
          sendLabel={t('send')}
          disabled={busy}
          maxLength={MILA_QUESTION_MAX}
        />
      </div>
    </section>
  );
}

function Starters({ disabled, onPick }: { disabled: boolean; onPick: (question: string) => void }) {
  const t = useTranslations('mila.chat');
  return (
    <div className="m-auto flex max-w-md flex-col items-center gap-4 py-6 text-center">
      <MilaAvatar size="lg" />
      <p className="text-sm text-mila-ink/80">{t('intro')}</p>
      <ul className="flex flex-wrap justify-center gap-2">
        {STARTERS.map((key) => (
          <li key={key}>
            <Button
              variant="outline"
              size="sm"
              className="bg-card"
              disabled={disabled}
              onClick={() => onPick(t(`starters.${key}`))}
            >
              {t(`starters.${key}`)}
            </Button>
          </li>
        ))}
      </ul>
    </div>
  );
}

function Question({ text }: { text: string }) {
  const t = useTranslations('mila.chat');
  return (
    <div className="flex justify-end">
      <p className="max-w-[85%] rounded-card rounded-tr-sm bg-primary px-4 py-3 whitespace-pre-wrap text-primary-foreground">
        <span className="sr-only">{t('you')}: </span>
        {text}
      </p>
    </div>
  );
}

function Answer({
  message,
  live,
  reading,
}: {
  message: ChatMessage;
  live: string;
  reading: string | null;
}) {
  const t = useTranslations('mila.chat');
  const tCommon = useTranslations('mila.common');
  const answering = message.status === 'answering';
  const shown = answering ? streamingText(live) : '';

  let body;
  if (message.status === 'failed') {
    body = (
      <p className="text-mila-ink">
        {message.refused ? (
          tCommon('refused.unavailable')
        ) : (
          <MilaFailure reason={message.failureReason} />
        )}
      </p>
    );
  } else if (answering) {
    body = (
      <>
        {shown && <p className="whitespace-pre-wrap">{shown}</p>}
        <MilaThinking>
          {reading
            ? t(`reading.${READ_TOOLS.has(reading) ? (reading as ReadTool) : 'other'}`, {
                name: MILA_NAME,
              })
            : t('thinking', { name: MILA_NAME })}
        </MilaThinking>
      </>
    );
  } else {
    body = (
      <p className="leading-relaxed whitespace-pre-wrap">
        {answerParts(message.content, message.sources).map((part, index) =>
          part.kind === 'text' ? (
            <span key={index}>{part.text}</span>
          ) : (
            <Link
              key={index}
              href={sourceHref(part.source)}
              title={part.source.label}
              className="mx-0.5 inline-flex max-w-48 translate-y-[-1px] items-center rounded-full bg-mila-tint px-2 py-0.5 align-middle text-xs font-bold text-mila-ink outline-none hover:bg-mila/15 focus-visible:ring-[3px] focus-visible:ring-mila-bright/50"
            >
              <span className="truncate">{part.source.label}</span>
            </Link>
          ),
        )}
      </p>
    );
  }

  return (
    <div className="flex items-start gap-3">
      <MilaAvatar size="sm" className="mt-1 shrink-0" />
      <div className="flex min-w-0 max-w-[85%] flex-col gap-2 rounded-card rounded-tl-sm bg-card px-4 py-3 shadow-soft">
        {body}
      </div>
    </div>
  );
}

const READ_TOOL_NAMES = [
  'list_editions',
  'get_event',
  'get_tasks',
  'get_planning',
  'get_budget',
  'get_suppliers',
  'get_promotion',
  'get_files',
  'get_activity',
] as const;
type ReadTool = (typeof READ_TOOL_NAMES)[number];
const READ_TOOLS: ReadonlySet<string> = new Set(READ_TOOL_NAMES);

/** A message shown only here: the backend refused before storing anything. */
function localMessage(
  role: MilaMessage['role'],
  content: string,
  status: MilaMessage['status'],
  failureReason: MilaMessage['failureReason'],
): MilaMessage {
  return {
    id: crypto.randomUUID(),
    role,
    content,
    sources: [],
    status,
    failureReason,
    createdAt: new Date().toISOString(),
  };
}
