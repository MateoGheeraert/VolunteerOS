import { z } from 'zod';
import { promotionAudienceEnum, supplierCategoryEnum } from '../../db/schema/index.js';

/**
 * What the model returns: one shape per area, each from its own call. Every field is required
 * (nullable where optional), as strict structured output needs.
 */

const cites = z
  .array(z.string())
  .describe('The references of every record this comes from (A3, B12, R)');
const date = z
  .string()
  .nullable()
  .describe('As the document says: YYYY-MM-DD when the year is known, else MM-DD; null when none');
const time = z.string().nullable().describe('HH:MM, or null');

const text = z.object({ value: z.string(), cites }).nullable();
const euros = z
  .object({ value: z.number().describe('In euro, as written in the cited record'), cites })
  .nullable();
const moment = z.object({ date, time: z.string().describe('HH:MM'), cites }).nullable();

/** The event itself, its Publiek, and when the earlier events took place. */
export const eventAreaSchema = z.object({
  earlierEvents: z
    .array(z.object({ document: z.string().describe('The document letter'), date, cites }))
    .describe('Per document about an earlier event: the first day that event took place'),
  description: text.describe('What the event is, in two or three sentences'),
  location: text.describe('Where it takes place'),
  expectedAttendance: z.object({ value: z.number().int(), cites }).nullable(),
  buildUpStart: moment.describe('When the build-up starts'),
  teardownEnd: moment.describe('When the teardown ends'),
  audiences: z
    .object({ values: z.array(z.enum(promotionAudienceEnum.enumValues)), cites })
    .nullable(),
  audienceDescription: text,
  ages: z
    .object({ min: z.number().int().nullable(), max: z.number().int().nullable(), cites })
    .nullable(),
  region: text,
  entryPrice: euros.describe('0 when the entry is free'),
  pitch: text.describe('What makes it worth coming'),
  promotionBudget: euros,
});
export type EventAreaOutput = z.infer<typeof eventAreaSchema>;

/**
 * Work to be done, promotion included. The lines of a script that are no work are in the list too,
 * with their kind: judging each line goes better than leaving some out.
 */
export const tasksAreaSchema = z.object({
  tasks: z.array(
    z.object({
      kind: z
        .enum(['work', 'program', 'shift'])
        .describe('work: somebody has to do it; program: it only happens; shift: people staff it'),
      title: z.string().describe('A short action, at most 8 words'),
      description: z.string().nullable().describe('Details from the documents, or null'),
      priority: z.enum(['low', 'medium', 'high']),
      dueDate: date,
      before: z
        .object({ count: z.number().int(), unit: z.enum(['days', 'weeks', 'months']) })
        .nullable()
        .describe('How long before the event, only when written so ("twee weken ervoor")'),
      time: time.describe('The time of day it happens, for work during the event'),
      done: z.boolean().describe('The document says it is done'),
      assigneeRef: z.string().nullable().describe('The member reference (U1), or null'),
      assigneeName: z.string().nullable().describe('The one person named, as written, or null'),
      promotion: z.boolean().describe('It is about getting people to come'),
      cites,
    }),
  ),
});
export type TasksAreaOutput = z.infer<typeof tasksAreaSchema>;

/** Teams of helpers and their shifts. */
export const planningAreaSchema = z.object({
  teams: z.array(
    z.object({
      name: z.string(),
      description: z.string().nullable(),
      meetingPoint: z.string().nullable(),
      shifts: z.array(
        z.object({
          date,
          start: z.string().describe('HH:MM'),
          end: time.describe('HH:MM; null when the documents give no end'),
          people: z
            .number()
            .int()
            .nullable()
            .describe('How many: the number given, else how many names are listed, else null'),
          cites,
        }),
      ),
      cites,
    }),
  ),
});
export type PlanningAreaOutput = z.infer<typeof planningAreaSchema>;

/** Money, and who delivers. */
export const budgetAreaSchema = z.object({
  lines: z.array(
    z.object({
      type: z.enum(['income', 'expense']),
      title: z.string(),
      amount: z
        .number()
        .nullable()
        .describe('In euro, exactly as written in a cited record; null when there is none'),
      notes: z.string().nullable(),
      supplier: z.string().nullable().describe('The name of who delivers it, or null'),
      cites,
    }),
  ),
  suppliers: z.array(
    z.object({
      name: z.string(),
      category: z.enum(supplierCategoryEnum.enumValues),
      contactName: z.string().nullable(),
      email: z.string().nullable(),
      phone: z.string().nullable(),
      website: z.string().nullable(),
      cites,
    }),
  ),
});
export type BudgetAreaOutput = z.infer<typeof budgetAreaSchema>;

export interface DocumentReviewOutput {
  event: EventAreaOutput;
  tasks: TasksAreaOutput;
  planning: PlanningAreaOutput;
  budget: BudgetAreaOutput;
}
