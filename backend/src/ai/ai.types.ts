import { z } from 'zod';
import { MAX_BUDGET_CENTS } from '../db/schema/budget.js';
import type { AiSuggestionKind } from '../db/schema/index.js';
import { planningRuleKindEnum } from '../db/schema/planning.js';
import { promotionAudienceEnum } from '../db/schema/promotion.js';
import { supplierCategoryEnum } from '../db/schema/suppliers.js';
import { CHANGE_ITEM_TYPES, CHANGE_OPS } from './changes/change-fields.js';
import { UNREADABLE_REASONS } from './source-documents/source-document.js';

/**
 * Shapes stored in the AI tables' JSON columns. The schema files import the types; the services
 * validate with the Zod schemas on every write and read.
 */

/**
 * A stored record an AI output is based on. `label` is what the UI shows ("Taak: Tent huren").
 * `catalog`: an action from the promotion catalogue; its id is the catalogue key.
 * `checklist`: an item of Mila's checklist of typical event costs (its `id` is the item's key).
 */
export const citationSchema = z.object({
  // `catalog`: a promotion action; `team`, `shift`: the previous edition's or this event's;
  // `catalogue`: a staffing rule of thumb; `note`: a volunteer's note on their application;
  // `request`: what the organizer asked Mila for; `budget_entry`: a budget line;
  // `checklist`: an item of the typical event costs; `document`: a row or paragraph of a source
  // document, whose id is the upload's.
  type: z.enum([
    'event',
    'task',
    'memory',
    'catalog',
    'team',
    'shift',
    'catalogue',
    'note',
    'request',
    'budget_entry',
    'checklist',
    'document',
  ]),
  id: z.string(),
  label: z.string(),
  /** The words it is based on, for a source document. */
  quote: z.string().optional(),
});
export type Citation = z.infer<typeof citationSchema>;

/** Event fields the agent may propose a value for (and map a question's answer to). */
export const AI_EVENT_FIELDS = ['description', 'location', 'expectedAttendance'] as const;
export type AiEventField = (typeof AI_EVENT_FIELDS)[number];

export const taskSuggestionPayloadSchema = z.object({
  title: z.string().min(1).max(200),
  description: z.string().max(2000).nullable(),
  priority: z.enum(['low', 'medium', 'high']),
  /** Suggested due date: counted back from the event's start, or the date the organizer named. */
  dueDate: z.iso.date().nullable(),
  /** This event's labels that fit the task. Missing on tasks proposed before 9 December 2026. */
  labelIds: z.array(z.uuid()).max(20).optional(),
});
export type TaskSuggestionPayload = z.infer<typeof taskSuggestionPayloadSchema>;

export const questionPayloadSchema = z.object({
  /** Answer options to pick from; empty means free text only. */
  options: z.array(z.string().min(1).max(100)).max(6),
  /** The event field the answer fills in, or null when it goes to memory. */
  // A union rather than .nullable(): the OpenAPI export drops null from a nullable enum.
  eventField: z.union([z.enum(AI_EVENT_FIELDS), z.null()]),
});
export type QuestionPayload = z.infer<typeof questionPayloadSchema>;

export const updateEventPayloadSchema = z.object({
  field: z.enum(AI_EVENT_FIELDS),
  /** Always text; numbers are parsed when the suggestion is accepted. */
  value: z.string().min(1).max(2000),
});
export type UpdateEventPayload = z.infer<typeof updateEventPayloadSchema>;

/** Kinds of promotion action, shared by the catalogue and Mila's output (docs/info.md §7.11). */
export const PROMO_ACTION_TYPES = [
  'offline',
  'social',
  'partnership',
  'giveaway',
  'listing',
  'press',
  'word_of_mouth',
] as const;
export type PromoActionType = (typeof PROMO_ACTION_TYPES)[number];
export const PROMO_EFFORTS = ['low', 'medium', 'high'] as const;
export type PromoEffort = (typeof PROMO_EFFORTS)[number];

/** One action of a promotion plan, as the planner checked it. */
export const promoActionPayloadSchema = z.object({
  /** The catalogue action it adapts; null when it repeats a past-edition task instead. */
  catalogKey: z.string().max(100).nullable(),
  title: z.string().min(1).max(200),
  type: z.enum(PROMO_ACTION_TYPES),
  /** Who it reaches, in words ("studenten van de hogeschool"). */
  audience: z.string().max(200),
  /** When to do it, in whole weeks before the event starts (after moving a past date to today). */
  weeksBefore: z.number().int().min(0).max(52),
  dueDate: z.iso.date(),
  estimatedCostCents: z.number().int().min(0).max(MAX_BUDGET_CENTS),
  effort: z.enum(PROMO_EFFORTS),
  /** How to do it, step by step: becomes the task's description. */
  howTo: z.string().max(2000),
});
export type PromoActionPayload = z.infer<typeof promoActionPayloadSchema>;

/** The answer an organizer gave to a question card. */
export const questionAnswerSchema = z.object({ text: z.string().min(1).max(1000) });
export type QuestionAnswer = z.infer<typeof questionAnswerSchema>;

const cents = () => z.number().int().min(0);

/**
 * Where the estimate of a proposed budget line comes from. Always computed by the server, never by
 * the model: the previous edition's actual amount (scaled by the visitors when the line grows with
 * them), or the middle of a richtprijs range from Mila's checklist.
 */
export const budgetLineEstimateSchema = z.discriminatedUnion('basis', [
  z.object({
    basis: z.literal('previous_edition'),
    cents: cents(),
    /** The previous edition's line, as it was settled. */
    source: z.object({
      eventName: z.string(),
      title: z.string(),
      actualCents: cents(),
      /** The previous edition's actual visitors; null when unknown. */
      attendance: z.number().int().nullable(),
    }),
    /** This event's expected visitors, when the amount was scaled to them. */
    targetAttendance: z.number().int().nullable(),
    /** True when the line grows with the visitors and both visitor numbers are known. */
    scaled: z.boolean(),
  }),
  z.object({
    basis: z.literal('richtprijs'),
    cents: cents(),
    checklistKey: z.string(),
    minCents: cents(),
    maxCents: cents(),
  }),
  /** The amount the organizer wrote in their request; the server found it in their words. */
  z.object({ basis: z.literal('request'), cents: cents() }),
]);
export type BudgetLineEstimate = z.infer<typeof budgetLineEstimateSchema>;

/**
 * Why Mila proposes the line: last year had it, the checklist, a task, typical for the event, or
 * (`request`) the organizer asked for it ("we verkopen ook hotdogs").
 */
export const BUDGET_LINE_ORIGINS = [
  'previous_edition',
  'checklist',
  'task',
  'typical',
  'request',
] as const;

/** A budget line Mila proposes. Only ever an estimate: she never fills in an actual amount. */
export const budgetLinePayloadSchema = z.object({
  type: z.enum(['income', 'expense']),
  title: z.string().min(1).max(200),
  origin: z.enum(BUDGET_LINE_ORIGINS),
  /** Null when nothing backs an amount: the organizer fills it in. */
  estimate: z.union([budgetLineEstimateSchema, z.null()]),
  /** This event's labels, matched by name to the previous edition's line. */
  labelIds: z.array(z.uuid()).max(20),
  /** The previous edition's supplier, unless it was archived since. */
  supplier: z.union([z.object({ id: z.uuid(), name: z.string() }), z.null()]),
  /** The event's task the cost belongs to. */
  task: z.union([z.object({ id: z.uuid(), title: z.string() }), z.null()]),
  /**
   * The actual amount, only ever the one the organizer wrote in their request ("het kostte
   * 9300"): Mila never fills one in herself. Missing on lines proposed before 9 December 2026.
   */
  actualCents: z.union([cents(), z.null()]).optional(),
});
export type BudgetLinePayload = z.infer<typeof budgetLinePayloadSchema>;

const signedCents = () => z.number().int();

/**
 * The numbers behind Mila's insight on a budget, all computed by the server (the model only puts
 * them in words). Amounts are planned amounts: the estimate, else the actual amount.
 */
export const budgetInsightPayloadSchema = z.object({
  /**
   * What the figures are about: the current budget, the previous edition's budget scaled to this
   * one (an empty budget with history), or nothing yet.
   */
  basis: z.enum(['current', 'previous_edition', 'none']),
  expectedAttendance: z.number().int().nullable(),
  previousEdition: z.union([
    z.object({ name: z.string(), attendance: z.number().int().nullable() }),
    z.null(),
  ]),
  incomeCents: cents(),
  expenseCents: cents(),
  resultCents: signedCents(),
  /** Variable lines grow with the visitors; fixed ones don't. */
  split: z.object({
    fixedIncomeCents: cents(),
    variableIncomeCents: cents(),
    fixedExpenseCents: cents(),
    variableExpenseCents: cents(),
  }),
  /** From the previous edition's actual amounts and visitors; null without them. */
  perVisitor: z.union([
    z.object({
      incomeCents: cents(),
      expenseCents: cents(),
      lines: z.array(
        z.object({ type: z.enum(['income', 'expense']), title: z.string(), cents: cents() }),
      ),
    }),
    z.null(),
  ]),
  /** The result at fewer or more visitors: variable lines scale, fixed ones stay. */
  scenarios: z.array(
    z.object({
      attendance: z.number().int(),
      changePercent: z.number().int(),
      resultCents: signedCents(),
      differenceCents: signedCents(),
    }),
  ),
});
export type BudgetInsightPayload = z.infer<typeof budgetInsightPayloadSchema>;

// ── The planning page (docs/info.md §7.7.1) ──────────────────────────────────────────────────────

const isoDateTime = z.iso.datetime({ offset: true });

/**
 * The times the organizer or Mila asked for, when they ran past the event's hours and the shift
 * was cut to them; absent or null when the shift is as asked.
 */
const requestedTimes = z.object({ startsAt: isoDateTime, endsAt: isoDateTime }).nullish();

/** `team_suggestion`: a new team with its shifts. */
export const teamSuggestionPayloadSchema = z.object({
  name: z.string().min(1).max(100),
  description: z.string().max(2000).nullable(),
  defaultMeetingPoint: z.string().max(200).nullable(),
  shifts: z
    .array(
      z.object({
        startsAt: isoDateTime,
        endsAt: isoDateTime,
        capacity: z.number().int().min(1).max(500),
        requested: requestedTimes,
      }),
    )
    .min(1)
    .max(8),
});
export type TeamSuggestionPayload = z.infer<typeof teamSuggestionPayloadSchema>;

/**
 * `shift_change` on an existing team: an extra shift (`add_shift`) or another capacity for one
 * (`capacity`, with `shiftId` and the capacity it has now).
 */
export const shiftChangePayloadSchema = z.object({
  type: z.enum(['add_shift', 'capacity']),
  teamId: z.uuid(),
  teamName: z.string(),
  shiftId: z.uuid().nullable(),
  startsAt: isoDateTime,
  endsAt: isoDateTime,
  fromCapacity: z.number().int().nullable(),
  capacity: z.number().int().min(1).max(500),
  requested: requestedTimes,
  /**
   * For add_shift: where its volunteers meet, when the organizer named one ("verzamelen in de
   * keuken"); null takes the team's. Missing on cards proposed before 9 December 2026.
   */
  meetingPoint: z.string().max(200).nullish(),
});
export type ShiftChangePayload = z.infer<typeof shiftChangePayloadSchema>;

/** A field's value in an `item_change`, in its canonical form (src/ai/changes/change-fields.ts). */
const changeValueSchema = z.union([z.string(), z.number(), z.array(z.string()), z.null()]);

/**
 * `item_change`: a change Mila proposes from the chat to one item (docs/info.md §7.13 "Changing
 * items"). `update` keeps each field's old value (`from`), so accepting can tell the item moved
 * on; `create` has no item yet and only `to`s; `delete` has no fields. `notes` say what goes with
 * it ("2 begrotingslijnen verwijzen naar deze taak", "geldt voor alle events"). `outdated`: the
 * fields that had changed when it was accepted, so it was closed instead.
 */
export const itemChangePayloadSchema = z.object({
  op: z.enum(CHANGE_OPS),
  itemType: z.enum(CHANGE_ITEM_TYPES),
  itemId: z.uuid().nullable(),
  itemName: z.string(),
  changes: z.array(
    z.object({
      field: z.string(),
      label: z.string(),
      from: changeValueSchema,
      to: changeValueSchema,
      fromText: z.string(),
      toText: z.string(),
    }),
  ),
  notes: z.array(z.string()),
  outdated: z.array(z.string()).optional(),
});
export type ItemChangePayload = z.infer<typeof itemChangePayloadSchema>;

/**
 * Who a rule is about, as Mila understood the name. `volunteerId` set: resolved. Null with
 * candidates: the name fits several people and the organizer picks one.
 */
export const personPickSchema = z
  .object({
    name: z.string(),
    volunteerId: z.uuid().nullable(),
    candidates: z.array(z.object({ volunteerId: z.uuid(), name: z.string() })),
  })
  .meta({ id: 'RulePersonPick' });
export type PersonPick = z.infer<typeof personPickSchema>;

/** A rule Mila read, before the organizer confirms it: a chip, or a card from a note. */
export const ruleDraftSchema = z
  .object({
    kind: z.enum(planningRuleKindEnum.enumValues),
    scope: z.enum(['organization', 'event']),
    person: personPickSchema,
    other: personPickSchema.nullable(),
    teamName: z.string().nullable(),
    maxShifts: z.number().int().nullable(),
    time: z.string().nullable(),
    /** The words it was read from. */
    quote: z.string(),
  })
  .meta({ id: 'RuleDraft' });
export type RuleDraft = z.infer<typeof ruleDraftSchema>;

/** `planning_rule`: a rule read from a volunteer's note. */
export const planningRulePayloadSchema = ruleDraftSchema.extend({ applicationId: z.uuid() });
export type PlanningRulePayload = z.infer<typeof planningRulePayloadSchema>;

export const placementSchema = z
  .object({
    applicationId: z.uuid(),
    shiftId: z.uuid(),
    reasons: z.array(z.enum(['preferred_team', 'prefers_team', 'together', 'previous_team'])),
  })
  .meta({ id: 'AllocationPlacement' });

/** `allocation`: the solver's proposal, minus the placements already taken over or dropped. */
export const allocationPayloadSchema = z.object({
  placements: z.array(placementSchema),
  gaps: z.array(
    z
      .object({
        shiftId: z.uuid(),
        missing: z.number().int(),
        reason: z.enum(['nobody_available', 'busy', 'max_shifts', 'rules']),
      })
      .meta({ id: 'AllocationGap' }),
  ),
  unplaced: z.array(
    z
      .object({
        applicationId: z.uuid(),
        missing: z.number().int(),
        reason: z.enum(['no_shifts_marked', 'shifts_full', 'busy', 'rules']),
      })
      .meta({ id: 'AllocationUnplaced' }),
  ),
  /** Placements proposed in total, and taken over so far. */
  proposed: z.number().int(),
  accepted: z.number().int(),
  /** Rules the solver applied, and how many of them Mila read from notes in this run. */
  rulesApplied: z.number().int(),
  rulesFromNotes: z.number().int(),
});
export type AllocationPayload = z.infer<typeof allocationPayloadSchema>;

// ── The document review (docs/info.md §7.12) ─────────────────────────────────────────────────────

/** Event fields a document can fill in; moments as ISO date-times, the rest as text. */
export const EVENT_PROPOSAL_FIELDS = [
  'description',
  'location',
  'expectedAttendance',
  'setupStartsAt',
  'teardownEndsAt',
] as const;
export type EventProposalField = (typeof EVENT_PROPOSAL_FIELDS)[number];

const audienceProposal = <Field extends string, Value extends z.ZodType>(
  field: Field,
  value: Value,
) => z.object({ type: z.literal('audience'), field: z.literal(field), value });
const audienceProposalSchema = z.discriminatedUnion('field', [
  audienceProposal('audiences', z.array(z.enum(promotionAudienceEnum.enumValues)).min(1)),
  audienceProposal('description', z.string().min(1).max(1000)),
  audienceProposal(
    'ages',
    z.object({
      min: z.number().int().min(0).max(120).nullable(),
      max: z.number().int().min(0).max(120).nullable(),
    }),
  ),
  audienceProposal('region', z.string().min(1).max(120)),
  audienceProposal('entryPriceCents', z.number().int().min(0).max(MAX_BUDGET_CENTS)),
  audienceProposal('pitch', z.string().min(1).max(2000)),
  audienceProposal('promotionBudgetCents', z.number().int().min(0).max(MAX_BUDGET_CENTS)),
]);
export type AudienceProposalField = z.infer<typeof audienceProposalSchema>['field'];

/** `document_proposal`: one thing a source document says, as it would be added to the event. */
export const documentProposalPayloadSchema = z.union([
  z.object({
    type: z.literal('event_field'),
    field: z.enum(EVENT_PROPOSAL_FIELDS),
    value: z.string().min(1).max(2000),
  }),
  audienceProposalSchema,
  z.object({
    type: z.literal('task'),
    title: z.string().min(1).max(200),
    description: z.string().max(2500).nullable(),
    priority: z.enum(['low', 'medium', 'high']),
    status: z.enum(['todo', 'done']),
    dueDate: z.iso.date().nullable(),
    /** A member, or someone without an account (`userId` null). */
    assignee: z.object({ userId: z.string().nullable(), name: z.string() }).nullable(),
    /** Gets the Promotie label. */
    promotion: z.boolean(),
  }),
  z.object({
    type: z.literal('team'),
    name: z.string().min(1).max(100),
    description: z.string().max(2000).nullable(),
    meetingPoint: z.string().max(200).nullable(),
    shifts: z
      .array(
        z.object({
          startsAt: isoDateTime,
          endsAt: isoDateTime,
          capacity: z.number().int().min(1).max(500),
          requested: requestedTimes,
        }),
      )
      .min(1),
  }),
  z.object({
    type: z.literal('budget_line'),
    entryType: z.enum(['income', 'expense']),
    title: z.string().min(1).max(200),
    /** Never an actual amount, also when the document says it was paid. */
    estimatedCents: z.number().int().min(1).max(MAX_BUDGET_CENTS),
    notes: z.string().max(2000).nullable(),
    /** `id` null: a supplier that is proposed along. An archived one isn't linked. */
    supplier: z
      .object({ id: z.uuid().nullable(), name: z.string(), archived: z.boolean() })
      .nullable(),
  }),
  z.object({
    type: z.literal('supplier'),
    name: z.string().min(1).max(120),
    category: z.enum(supplierCategoryEnum.enumValues),
    contactName: z.string().max(120).nullable(),
    email: z.string().max(320).nullable(),
    phone: z.string().max(40).nullable(),
    website: z.string().max(200).nullable(),
  }),
]);
export type DocumentProposalPayload = z.infer<typeof documentProposalPayloadSchema>;

/**
 * Why something in a document can't be added: a cost without an amount, a shift without times or
 * outside the event's hours, a line of the program (events have no timetable yet), or the event
 * has it already.
 */
export const NOT_TAKEN_REASONS = [
  'no_amount',
  'no_times',
  'outside_hours',
  'timetable',
  'already_there',
] as const;
export type NotTakenReason = (typeof NOT_TAKEN_REASONS)[number];

/** What a run found out next to its proposals (`document_review.result`). */
export const documentReviewResultSchema = z.object({
  /** The event's dates it was read for: when they change, the proposals no longer fit. */
  eventStartsAt: isoDateTime,
  eventEndsAt: isoDateTime,
  documents: z.array(
    z.discriminatedUnion('state', [
      z.object({ uploadId: z.uuid(), state: z.literal('read') }),
      z.object({ uploadId: z.uuid(), state: z.literal('cut'), readUpTo: z.string() }),
      z.object({
        uploadId: z.uuid(),
        state: z.literal('unreadable'),
        reason: z.enum(UNREADABLE_REASONS),
      }),
    ]),
  ),
  notTaken: z.array(
    z.object({
      title: z.string(),
      reason: z.enum(NOT_TAKEN_REASONS),
      citations: z.array(citationSchema),
    }),
  ),
  /** Proposals that fell off at the limit. */
  leftOut: z.number().int(),
});
export type DocumentReviewResult = z.infer<typeof documentReviewResultSchema>;

/** The payload schema of each kind: what `ai_suggestion.payload` is checked against. */
export const SUGGESTION_PAYLOADS = {
  task_suggestion: taskSuggestionPayloadSchema,
  question: questionPayloadSchema,
  update_event: updateEventPayloadSchema,
  promo_action: promoActionPayloadSchema,
  team_suggestion: teamSuggestionPayloadSchema,
  shift_change: shiftChangePayloadSchema,
  planning_rule: planningRulePayloadSchema,
  allocation: allocationPayloadSchema,
  budget_line: budgetLinePayloadSchema,
  budget_insight: budgetInsightPayloadSchema,
  document_proposal: documentProposalPayloadSchema,
  item_change: itemChangePayloadSchema,
} as const satisfies Record<AiSuggestionKind, z.ZodType>;

/**
 * Something a run's planner left out of its result, and why: `exists`, `duplicate`, `unbacked`,
 * `over_budget`, `outside_hours`… (each feature's planner names its own reasons). Kept on the run
 * so Mila's chat can say what she didn't propose.
 */
export const droppedItemSchema = z.object({
  title: z.string().max(200),
  reason: z.string().max(40),
});
export type DroppedItem = z.infer<typeof droppedItemSchema>;

/** At most this many dropped items are kept on a run. */
export const MAX_DROPPED_KEPT = 30;

/** A planner's dropped items as a run keeps them. */
export const toDroppedItems = (
  items: readonly { title: string; reason: string }[],
): DroppedItem[] =>
  items.slice(0, MAX_DROPPED_KEPT).map(({ title, reason }) => ({
    title: title.trim().slice(0, 200),
    reason: reason.slice(0, 40),
  }));
