import { fromBrussels, normalizeClock } from '../../common/brussels-time.js';
import { MAX_BUDGET_CENTS } from '../../db/schema/index.js';
import type {
  AudienceProposalField,
  DocumentProposalPayload,
  EventProposalField,
} from '../ai.types.js';
import { amountsIn } from './document-amounts.js';
import type { SourceRef } from './document-review.context.js';
import type { EventAreaOutput } from './document-review.output-schema.js';
import {
  cleanBlock,
  cleanLine,
  groundOf,
  type Calendar,
  type Ground,
  type NotTaken,
  type PlannedProposal,
  type PlanState,
} from './plan-shared.js';

/** Build-up and teardown further from the event than this are misread. */
const MAX_WINDOW_MS = 14 * 24 * 60 * 60 * 1000;
const MAX_ATTENDANCE = 9_999_999;

const EVENT_TITLES: Record<EventProposalField, string> = {
  description: 'Beschrijving',
  location: 'Locatie',
  expectedAttendance: 'Verwachte bezoekers',
  setupStartsAt: 'Opbouw begint',
  teardownEndsAt: 'Afbraak eindigt',
};
const AUDIENCE_TITLES: Record<AudienceProposalField, string> = {
  audiences: 'Doelgroepen',
  description: 'Omschrijving publiek',
  ages: 'Leeftijd',
  region: 'Regio',
  entryPriceCents: 'Toegangsprijs',
  pitch: 'Pitch',
  promotionBudgetCents: 'Promotiebudget',
};

export interface EventPlan {
  proposals: PlannedProposal[];
  notTaken: NotTaken[];
  /** The event's hours when the proposed build-up and teardown are added. */
  window: { startsAt: Date; endsAt: Date };
}

/** The event's own fields and its Publiek: only what is still empty. */
export function planEventArea(
  output: EventAreaOutput,
  refs: ReadonlyMap<string, SourceRef>,
  state: PlanState,
  calendar: Calendar,
): EventPlan {
  const { event, audience } = state;
  const proposals: PlannedProposal[] = [];
  const notTaken: NotTaken[] = [];

  const propose = (
    key: string,
    title: string,
    filledIn: boolean,
    ground: Ground | null,
    payload: DocumentProposalPayload | null,
  ) => {
    if (!ground || !payload) return;
    if (filledIn) {
      notTaken.push({ title, reason: 'already_there', citations: ground.citations });
      return;
    }
    proposals.push({
      kind: 'document_proposal',
      dedupKey: `document:${key}`,
      title,
      explanation: '',
      payload,
      citations: ground.citations,
    });
  };
  const eventField = (
    field: EventProposalField,
    ground: Ground | null,
    value: string | null,
    filledIn: boolean,
  ) =>
    propose(
      `event:${field}`,
      EVENT_TITLES[field],
      filledIn,
      ground,
      value === null ? null : { type: 'event_field', field, value },
    );
  const ground = (item: { cites: string[] } | null) => (item ? groundOf(item.cites, refs) : null);

  eventField(
    'description',
    ground(output.description),
    cleanBlock(output.description?.value, 2000),
    Boolean(event.description),
  );
  eventField(
    'location',
    ground(output.location),
    cleanLine(output.location?.value, 200),
    Boolean(event.location),
  );
  const attendance = output.expectedAttendance?.value ?? 0;
  eventField(
    'expectedAttendance',
    ground(output.expectedAttendance),
    attendance > 0 && attendance <= MAX_ATTENDANCE ? String(attendance) : null,
    event.expectedAttendance !== null,
  );

  /** A day and time as a moment; null when it isn't one. */
  const momentOf = (item: EventAreaOutput['buildUpStart']): Date | null => {
    const itemGround = ground(item);
    const clock = item && normalizeClock(item.time);
    const day = item && itemGround && calendar.dayOf(item.date, itemGround);
    return clock && day ? fromBrussels(day, clock) : null;
  };
  const setup = momentOf(output.buildUpStart);
  const setupFits =
    setup !== null &&
    setup < event.startsAt &&
    event.startsAt.getTime() - setup.getTime() <= MAX_WINDOW_MS;
  eventField(
    'setupStartsAt',
    ground(output.buildUpStart),
    setupFits ? setup.toISOString() : null,
    event.setupStartsAt !== null,
  );
  const teardown = momentOf(output.teardownEnd);
  const teardownFits =
    teardown !== null &&
    teardown > event.endsAt &&
    teardown.getTime() - event.endsAt.getTime() <= MAX_WINDOW_MS;
  eventField(
    'teardownEndsAt',
    ground(output.teardownEnd),
    teardownFits ? teardown.toISOString() : null,
    event.teardownEndsAt !== null,
  );

  const audienceField = (
    item: { cites: string[] } | null,
    payload: Extract<DocumentProposalPayload, { type: 'audience' }> | null,
    filledIn: boolean,
  ) => {
    if (!payload) return;
    propose(
      `audience:${payload.field}`,
      AUDIENCE_TITLES[payload.field],
      filledIn,
      ground(item),
      payload,
    );
  };
  const textField = (
    field: 'description' | 'region' | 'pitch',
    item: { value: string; cites: string[] } | null,
    max: number,
  ) => {
    const value = cleanBlock(item?.value, max);
    audienceField(
      item,
      value ? { type: 'audience', field, value } : null,
      Boolean(audience?.[field]),
    );
  };
  /** Money counts only when it stands in the cited text; free entry is a word. */
  const moneyField = (
    field: 'entryPriceCents' | 'promotionBudgetCents',
    item: EventAreaOutput['entryPrice'],
  ) => {
    const cents = Math.round((item?.value ?? -1) * 100);
    const text = ground(item)?.text ?? '';
    const free = field === 'entryPriceCents' && cents === 0 && /gratis|vrij|free/i.test(text);
    const written = cents > 0 && cents <= MAX_BUDGET_CENTS && amountsIn(text).has(cents);
    audienceField(
      item,
      free || written ? { type: 'audience', field, value: cents } : null,
      (audience?.[field] ?? null) !== null,
    );
  };

  const audiences = [...new Set(output.audiences?.values ?? [])];
  audienceField(
    output.audiences,
    audiences.length > 0 ? { type: 'audience', field: 'audiences', value: audiences } : null,
    (audience?.audiences.length ?? 0) > 0,
  );
  textField('description', output.audienceDescription, 1000);
  const ages = output.ages && agesOf(output.ages);
  audienceField(
    output.ages,
    ages ? { type: 'audience', field: 'ages', value: ages } : null,
    (audience?.ageMin ?? null) !== null || (audience?.ageMax ?? null) !== null,
  );
  textField('region', output.region, 120);
  moneyField('entryPriceCents', output.entryPrice);
  textField('pitch', output.pitch, 2000);
  moneyField('promotionBudgetCents', output.promotionBudget);

  return {
    proposals,
    notTaken,
    window: {
      startsAt: event.setupStartsAt ?? (setupFits ? setup : event.startsAt),
      endsAt: event.teardownEndsAt ?? (teardownFits ? teardown : event.endsAt),
    },
  };
}

/** An age range that makes sense, or null. */
function agesOf({ min, max }: { min: number | null; max: number | null }) {
  const valid = (age: number | null) => age === null || (age >= 0 && age <= 120);
  if ((min === null && max === null) || !valid(min) || !valid(max)) return null;
  if (min !== null && max !== null && min > max) return null;
  return { min, max };
}
