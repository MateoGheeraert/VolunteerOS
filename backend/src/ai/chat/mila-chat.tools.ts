import { ForbiddenException, Injectable, Logger, NotFoundException } from '@nestjs/common';
import { tool, type ToolSet } from 'ai';
import { z } from 'zod';
import { EventAccessService, type EventAccess } from '../../authz/event-access.service.js';
import type { OrgContext } from '../../authz/org-context.js';
import { BudgetService } from '../../features/budget/budget.service.js';
import { EventsService } from '../../features/events/events.service.js';
import { LabelsService } from '../../features/labels/labels.service.js';
import { PlanningService } from '../../features/planning/planning.service.js';
import { PromotionRepository } from '../../features/promotion/promotion.repository.js';
import { PromotionService } from '../../features/promotion/promotion.service.js';
import { SuppliersService } from '../../features/suppliers/suppliers.service.js';
import { TasksService } from '../../features/tasks/tasks.service.js';
import { UploadsService } from '../../features/uploads/uploads.service.js';
import type { RefRegistry } from './chat-refs.js';
import {
  formatActivity,
  formatBudget,
  formatEditions,
  formatEvent,
  formatFiles,
  formatPlanning,
  formatPromotion,
  formatSuppliers,
  formatTasks,
  type EditionLine,
} from './chat-tool-format.js';
import { MilaChatRepository } from './mila-chat.repository.js';

const editionInput = z.object({
  edition: z
    .string()
    .optional()
    .describe('De ref van de editie, zoals E2 uit list_editions. Leeg laten voor dit event.'),
});

/**
 * Mila's read tools for one turn. They run as the organizer: each edition is loaded through the
 * same access check as the API (another organization's event is never in the chain, and an event
 * the organizer may not read gives nothing), and the same services decide what they may see of
 * it. What reaches the model is decided in chat-tool-format.ts.
 */
@Injectable()
export class MilaChatTools {
  private readonly logger = new Logger(MilaChatTools.name);

  constructor(
    private readonly access: EventAccessService,
    private readonly events: EventsService,
    private readonly tasks: TasksService,
    private readonly labels: LabelsService,
    private readonly planning: PlanningService,
    private readonly budget: BudgetService,
    private readonly suppliers: SuppliersService,
    private readonly promotion: PromotionService,
    private readonly promotionRepository: PromotionRepository,
    private readonly uploads: UploadsService,
    private readonly chat: MilaChatRepository,
  ) {}

  /** `editions`: the event of the chat first, then its previous editions, already registered. */
  build(org: OrgContext, editions: readonly EditionLine[], refs: RefRegistry): ToolSet {
    const inChain = new Set(editions.map((edition) => edition.id));

    /** Runs a read on one edition, as the organizer; problems become text for Mila. */
    const onEdition =
      (name: string, read: (access: EventAccess) => Promise<string>) =>
      async ({ edition }: { edition?: string | undefined }): Promise<string> => {
        const eventId = edition ? refs.get(edition)?.id : editions[0]?.id;
        if (!eventId || !inChain.has(eventId)) {
          return `Onbekende editie ${edition ?? ''}. Gebruik de refs uit list_editions.`;
        }
        let access: EventAccess;
        try {
          access = await this.access.assertCan(org, 'read', eventId);
        } catch (error) {
          if (error instanceof NotFoundException || error instanceof ForbiddenException) {
            return 'Geen toegang tot die editie.';
          }
          throw error;
        }
        try {
          return await read(access);
        } catch (error) {
          this.logger.warn(`${name} on ${eventId} failed: ${String(error)}`);
          return 'Dat kon ik nu niet lezen.';
        }
      };

    return {
      list_editions: tool({
        description:
          'Dit event en al zijn vorige edities, nieuwste eerst, elk met een ref (E1 is dit event).',
        inputSchema: z.object({}),
        execute: async () => formatEditions(editions, refs),
      }),
      get_event: tool({
        description:
          'De gegevens van het event (type, locatie, data, bezoekers) en zijn Publiek (doelgroep, leeftijd, regio, toegangsprijs, pitch, promotiebudget).',
        inputSchema: editionInput,
        execute: onEdition('get_event', async ({ event }) => {
          const [details, audience] = await Promise.all([
            this.events.get(org, event),
            this.promotionRepository.findAudience(event.id),
          ]);
          return formatEvent(details, audience ?? null, refs);
        }),
      }),
      get_tasks: tool({
        description:
          'De taken: titel, status, prioriteit, deadline, bij wie en labels. Alleen de taken die de organisator mag zien.',
        inputSchema: editionInput,
        execute: onEdition('get_tasks', async (access) => {
          const [tasks, labels] = await Promise.all([
            this.tasks.list(org, access),
            this.labels.list([access.event.id]),
          ]);
          const names = new Map(labels.map((label) => [label.id, label.name]));
          return formatTasks(tasks, names, refs, access.event.id);
        }),
      }),
      get_planning: tool({
        description:
          'De teams en shiften met hoeveel plaatsen ingevuld en bevestigd zijn, en hoeveel vrijwilligers zich inschreven. Geen namen van vrijwilligers.',
        inputSchema: editionInput,
        execute: onEdition('get_planning', async ({ event }) =>
          formatPlanning(await this.planning.board(event), refs, event.id),
        ),
      }),
      get_budget: tool({
        description:
          'De begroting: inkomsten en uitgaven met geraamde en werkelijke bedragen, leveranciers, en de totalen.',
        inputSchema: editionInput,
        execute: onEdition('get_budget', async (access) =>
          formatBudget(await this.budget.list(org, access), refs, access.event.id),
        ),
      }),
      get_suppliers: tool({
        description: 'De leveranciers die de begroting gebruikt en voor welke begrotingslijnen.',
        inputSchema: editionInput,
        execute: onEdition('get_suppliers', async (access) =>
          formatSuppliers(await this.suppliers.forEvent(org, access), refs, access.event.id),
        ),
      }),
      get_promotion: tool({
        description: 'Het promotiebudget, wat eraan uitgegeven is, en de promotietaken.',
        inputSchema: editionInput,
        execute: onEdition('get_promotion', async (access) =>
          formatPromotion(await this.promotion.state(org, access), refs, access.event.id),
        ),
      }),
      get_files: tool({
        description:
          'De bestanden van het event, alleen hun namen, en bij welke taak of begrotingslijn.',
        inputSchema: editionInput,
        execute: onEdition('get_files', async (access) => {
          const { uploads } = await this.uploads.list(org, access);
          return formatFiles(uploads, refs, access.event.id);
        }),
      }),
      get_activity: tool({
        description:
          'De laatste 50 wijzigingen aan het event: wat, wanneer en door welk soort persoon, nieuwste eerst.',
        inputSchema: editionInput,
        execute: onEdition('get_activity', async ({ event }) => {
          const { entries, titles } = await this.chat.listActivity(org.organizationId, event.id);
          return formatActivity(entries, titles, refs, event.id);
        }),
      }),
    };
  }
}
