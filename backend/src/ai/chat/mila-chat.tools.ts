import {
  ConflictException,
  ForbiddenException,
  Injectable,
  Logger,
  NotFoundException,
} from '@nestjs/common';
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
import type { AiRunRow, MilaMessageRow } from '../../db/schema/index.js';
import { CHANGE_ITEM_TYPES, type ChangeItemType } from '../changes/change-fields.js';
import { MilaChangesService } from '../changes/mila-changes.service.js';
import { AiUsageService } from '../ai-usage.service.js';
import type { QueuedFeature } from '../runs/feature-runner.js';
import { AiRunsService } from '../runs/ai-runs.service.js';
import { PROPOSAL_FEATURES, startOutcomeText, type StartOutcome } from './chat-proposals.js';
import type { RefRegistry } from './chat-refs.js';
import { PROPOSAL_TOOLS, type ChatTool, type ProposalTool } from './chat.types.js';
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
import {
  CHAT_TOOL_DESCRIPTIONS,
  changeInput,
  editionInput,
  type ChangeInput,
  proposalInput,
  type ProposalInput,
} from './mila-chat.prompt.js';

/**
 * Mila's tools for one turn. They run as the organizer: each edition is loaded through the
 * same access check as the API (another organization's event is never in the chain, and an event
 * the organizer may not read gives nothing), and the same services decide what they may see of
 * it. What reaches the model is decided in chat-tool-format.ts.
 *
 * Her proposal tools start a feature's run on the event of the chat, exactly as its button does
 * (the chat needs the same 'manage' right), and tie it to her answer: its proposals show there as
 * a proposal block. She never changes anything herself (docs/info.md §7.13).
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
    private readonly runs: AiRunsService,
    private readonly usage: AiUsageService,
    private readonly changes: MilaChangesService,
  ) {}

  /**
   * `access`: to the event of the chat, as checked by the controller. `editions`: that event
   * first, then its previous editions, already registered. `answer`: her answer being written,
   * which the runs she starts belong to.
   */
  build(
    org: OrgContext,
    access: EventAccess,
    editions: readonly EditionLine[],
    refs: RefRegistry,
    answer: MilaMessageRow,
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

    const propose = (name: ProposalTool): Tool =>
      tool({
        description: CHAT_TOOL_DESCRIPTIONS[name],
        inputSchema: proposalInput,
        execute: async ({ request, only }: ProposalInput) => {
          const feature = PROPOSAL_FEATURES[name];
          const outcome = await this.start(org, access, answer, feature, request, only);
          return startOutcomeText(outcome, feature);
        },
      });
    const proposalTools = Object.fromEntries(
      PROPOSAL_TOOLS.map((name) => [name, propose(name)]),
    ) as Record<ProposalTool, Tool>;

    // The run that keeps this answer's changes, made with the first one (card 152).
    let holder: Promise<AiRunRow> | undefined;
    const holderRun = () =>
      (holder ??= this.changes.createHolder(org, access).then(async (run) => {
        await this.chat.linkRun(answer, run.id);
        return run;
      }));

    return {
      ...proposalTools,
      propose_changes: tool({
        description: CHAT_TOOL_DESCRIPTIONS.propose_changes,
        inputSchema: changeInput,
        execute: async ({ changes }: ChangeInput) => {
          try {
            return await this.proposeChanges(org, access, refs, holderRun, changes);
          } catch (error) {
            this.logger.warn(`propose_changes failed: ${String(error)}`);
            return 'Er ging iets mis: er is niets voorgesteld. Zeg dat, en dat het later opnieuw kan.';
          }
        },
      }),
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

  /**
   * Proposes Mila's changes, each to one item of the event of the chat (docs/info.md §7.13
   * "Changing items"). Her refs are mapped back to items: only records a tool returned this turn,
   * of this event, except suppliers, which belong to the organization. Returns per change what
   * became of it, for her to tell the organizer.
   */
  private async proposeChanges(
    org: OrgContext,
    access: EventAccess,
    refs: RefRegistry,
    holder: () => Promise<AiRunRow>,
    changes: ChangeInput['changes'],
  ): Promise<string> {
    const eventId = access.event.id;
    const ownRecord = (ref: string) => {
      const source = refs.get(ref);
      if (!source) return undefined;
      return source.type === 'supplier' || source.eventId === eventId ? source : undefined;
    };
    const ctx = { ...(await this.changes.resolveContext(org, access)), ref: ownRecord };
    const results: string[] = [];
    for (const change of changes) {
      const what = change.item ?? change.type ?? 'nieuw item';
      let itemType: ChangeItemType | undefined;
      let itemId: string | null = null;
      if (change.action === 'create') {
        itemType = change.type;
      } else {
        const source = change.item ? refs.get(change.item) : undefined;
        if (source && ownRecord(source.ref) === undefined) {
          results.push(`✗ ${what}: dat is van een vorige editie; die pas je niet aan.`);
          continue;
        }
        const type = source?.type as ChangeItemType | undefined;
        itemType =
          type && (CHANGE_ITEM_TYPES as readonly string[]).includes(type) ? type : undefined;
        itemId = source?.id ?? null;
        if (!source) {
          results.push(`✗ ${what}: onbekende ref. Lees het item eerst met een tool.`);
          continue;
        }
      }
      if (!itemType) {
        results.push(
          `✗ ${what}: dat soort item kun je niet ${change.action === 'create' ? 'toevoegen' : 'aanpassen'}.`,
        );
        continue;
      }
      // Each change is saved on its own: one that fails mustn't hide those already proposed.
      try {
        const outcome = await this.changes.propose(
          org,
          access,
          holder,
          {
            op: change.action,
            itemType,
            itemId,
            fields: change.fields ?? {},
            reason: change.reason,
          },
          ctx,
        );
        results.push(
          outcome.ok ? `✓ Voorgesteld: ${outcome.value}` : `✗ ${what}: ${outcome.error}`,
        );
      } catch (error) {
        this.logger.warn(`propose_changes on ${what} failed: ${String(error)}`);
        results.push(`✗ ${what}: er ging iets mis; dit is niet voorgesteld.`);
      }
    }
    const made = results.some((line) => line.startsWith('✓'));
    return [
      ...results,
      made
        ? 'De voorstellen verschijnen onder je antwoord, met knoppen. Zeg kort wat je voorstelde; beschrijf ze niet in detail en verzin er geen.'
        : 'Er is niets voorgesteld. Leg uit waarom.',
    ].join('\n');
  }

  /**
   * Starts a feature's run, or joins the one already busy with the same request, and ties it to
   * her answer. Over the month's cap nothing starts (docs/info.md §7.13 "Usage").
   */
  private async start(
    org: OrgContext,
    access: EventAccess,
    answer: MilaMessageRow,
    feature: QueuedFeature,
    request: string,
    only: boolean,
  ): Promise<StartOutcome> {
    if (!(await this.usage.withinCap(org.organizationId, 'on_demand'))) return 'cap_reached';
    try {
      const run = await this.runs.request(org, access, feature, request || undefined, only);
      await this.chat.linkRun(answer, run.id);
      return 'started';
    } catch (error) {
      if (error instanceof ConflictException) {
        if (error.message.startsWith('run_busy')) return 'busy';
        if (error.message.startsWith('unavailable')) return 'unavailable';
      }
      this.logger.warn(`${feature} from the chat failed: ${String(error)}`);
      return 'failed';
    }
  }
}
