import type { SourceSubject } from '../../db/schema/index.js';
import type { Citation } from '../ai.types.js';
import { locationLabel, type SourceRecord } from '../source-documents/source-document.js';
import { DOCUMENT_AREA_PROMPTS, type DocumentArea } from './document-review.prompt.js';

export interface DocumentForPrompt {
  uploadId: string;
  name: string;
  subject: SourceSubject;
  records: readonly SourceRecord[];
}

export interface DocumentReviewContextInput {
  language: string;
  /** Brussels calendar day. */
  today: string;
  reviewId: string;
  event: {
    name: string;
    eventType: string;
    /** Brussels days and clock times. */
    startDate: string;
    startTime: string;
    endDate: string;
    endTime: string;
  };
  members: readonly { userId: string; name: string }[];
  /** The organizer's own words, if any. */
  context: string | null;
  documents: readonly DocumentForPrompt[];
}

/** A record the model saw: what citing it means. */
export interface SourceRef {
  citation: Citation;
  subject: 'request' | SourceSubject;
  /** The document's letter; null for the organizer's own words. */
  document: string | null;
  text: string;
}

export interface DocumentReviewContext {
  /** The prompt per area: the same sources, then what to look for. */
  prompts: Record<DocumentArea, string>;
  refs: ReadonlyMap<string, SourceRef>;
  /** U1 → user id. */
  memberRefs: ReadonlyMap<string, string>;
}

/** A citation shows this much of its record. */
const MAX_QUOTE = 500;
const quoteOf = (text: string): string =>
  text.length > MAX_QUOTE ? `${text.slice(0, MAX_QUOTE - 1)}…` : text;

const SUBJECTS: Record<SourceSubject, string> = {
  this_event: 'about this event',
  earlier_event: 'about an earlier event',
};

/** The sources as numbered records, with what each reference stands for. Pure. */
export function buildDocumentReviewContext(
  input: DocumentReviewContextInput,
): DocumentReviewContext {
  const refs = new Map<string, SourceRef>();
  const memberRefs = new Map<string, string>();
  const { event } = input;
  const lines = [
    `today: ${input.today}`,
    `output language: ${input.language}`,
    `event: ${event.name} (${event.eventType}), ${event.startDate} ${event.startTime} to ${event.endDate} ${event.endTime}`,
    '',
    'Members of the organization:',
  ];
  input.members.forEach((member, index) => {
    const ref = `U${index + 1}`;
    memberRefs.set(ref, member.userId);
    lines.push(`[${ref}] ${member.name}`);
  });
  if (input.members.length === 0) lines.push('none');

  if (input.context) {
    refs.set('R', {
      citation: {
        type: 'request',
        id: input.reviewId,
        label: 'Jouw toelichting',
        quote: quoteOf(input.context),
      },
      subject: 'request',
      document: null,
      text: input.context,
    });
    lines.push('', 'What the organizer wrote:', `[R] ${input.context}`);
  }

  input.documents.forEach((document, index) => {
    const letter = String.fromCharCode(65 + index);
    lines.push('', `Document ${letter}: "${document.name}", ${SUBJECTS[document.subject]}`);
    document.records.forEach((record, position) => {
      const ref = `${letter}${position + 1}`;
      refs.set(ref, {
        citation: {
          type: 'document',
          id: document.uploadId,
          label: `${document.name}, ${locationLabel(record.location)}`,
          quote: quoteOf(record.text),
        },
        subject: document.subject,
        document: letter,
        text: record.text,
      });
      lines.push(`[${ref}] ${record.text}`);
    });
  });

  // The sources come first, the same for every area, so the provider can reuse them.
  const sources = lines.join('\n');
  const prompt = (area: DocumentArea) => `${sources}\n\n---\n${DOCUMENT_AREA_PROMPTS[area]}`;
  return {
    prompts: {
      event: prompt('event'),
      tasks: prompt('tasks'),
      planning: prompt('planning'),
      budget: prompt('budget'),
    },
    refs,
    memberRefs,
  };
}
