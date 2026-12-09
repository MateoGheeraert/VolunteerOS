import { ForbiddenException, Injectable, Logger, NotFoundException } from '@nestjs/common';
import { tool, type Tool } from 'ai';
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
import type { ChatTool } from './chat.types.js';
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
import { CHAT_TOOL_DESCRIPTIONS, editionInput } from './mila-chat.prompt.js';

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
  build(
    org: OrgContext,
    editions: readonly EditionLine[],
    refs: RefRegistry,
  ): Record<ChatTool, Tool> {
    const inChain = new Set(editions.map((edition) => edition.id));
    // Checked once per edition in a turn: her tools often read the same edition several times.
    const accessTo = new Map<string, Promise<EventAccess>>();
    const accessOf = (eventId: string) => {
      let access = accessTo.get(eventId);
      if (!access) {
        access = this.access.assertCan(org, 'read', eventId);
        accessTo.set(eventId, access);
      }
      return access;
    };

    /** Runs a read on one edition, as the organizer; problems become text for Mila. */
    const onEdition =
      (name: ChatTool, read: (access: EventAccess) => Promise<string>) =>
      async ({ edition }: { edition?: string | undefined }): Promise<string> => {
        const eventId = edition ? refs.get(edition)?.id : editions[0]?.id;
        if (!eventId || !inChain.has(eventId)) {
          return `Onbekende editie ${edition ?? ''}. Gebruik de refs uit list_editions.`;
        }
        let access: EventAccess;
        try {
          access = await accessOf(eventId);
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
        description: CHAT_TOOL_DESCRIPTIONS.list_editions,
        inputSchema: z.object({}),
        execute: async () => formatEditions(editions, refs),
      }),
      get_event: tool({
        description: CHAT_TOOL_DESCRIPTIONS.get_event,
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
        description: CHAT_TOOL_DESCRIPTIONS.get_tasks,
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
        description: CHAT_TOOL_DESCRIPTIONS.get_planning,
        inputSchema: editionInput,
        execute: onEdition('get_planning', async ({ event }) =>
          formatPlanning(await this.planning.board(event), refs, event.id),
        ),
      }),
      get_budget: tool({
        description: CHAT_TOOL_DESCRIPTIONS.get_budget,
        inputSchema: editionInput,
        execute: onEdition('get_budget', async (access) =>
          formatBudget(await this.budget.list(org, access), refs, access.event.id),
        ),
      }),
      get_suppliers: tool({
        description: CHAT_TOOL_DESCRIPTIONS.get_suppliers,
        inputSchema: editionInput,
        execute: onEdition('get_suppliers', async (access) =>
          formatSuppliers(await this.suppliers.forEvent(org, access), refs, access.event.id),
        ),
      }),
      get_promotion: tool({
        description: CHAT_TOOL_DESCRIPTIONS.get_promotion,
        inputSchema: editionInput,
        execute: onEdition('get_promotion', async (access) =>
          formatPromotion(await this.promotion.state(org, access), refs, access.event.id),
        ),
      }),
      get_files: tool({
        description: CHAT_TOOL_DESCRIPTIONS.get_files,
        inputSchema: editionInput,
        execute: onEdition('get_files', async (access) => {
          const { uploads } = await this.uploads.list(org, access);
          return formatFiles(uploads, refs, access.event.id);
        }),
      }),
      get_activity: tool({
        description: CHAT_TOOL_DESCRIPTIONS.get_activity,
        inputSchema: editionInput,
        execute: onEdition('get_activity', async (access) => {
          // Task titles only as far as get_tasks would show them (TasksService.list).
          const visibleTasks = access.canManage
            ? undefined
            : new Set((await this.tasks.list(org, access)).map((task) => task.id));
          const { entries, titles } = await this.chat.listActivity(
            org.organizationId,
            access.event.id,
            visibleTasks,
          );
          return formatActivity(entries, titles, refs, access.event.id);
        }),
      }),
    };
  }
}
