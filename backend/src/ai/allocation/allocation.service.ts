import { ConflictException, Injectable, NotFoundException } from '@nestjs/common';
import { InjectDrizzle } from '@nestjs/drizzle';
import { withSource } from '../../activity/activity-log.js';
import type { EventAccess } from '../../authz/event-access.service.js';
import type { OrgContext } from '../../authz/org-context.js';
import type { Database, Transaction } from '../../db/database.js';
import type { AiSuggestionRow } from '../../db/schema/index.js';
import { assertWritable } from '../../features/events/event-status.js';
import { checkPlacements } from '../../features/planning/allocation.js';
import { PlanningRuleService } from '../../features/planning/planning-rule.service.js';
import { VolunteersService } from '../../features/planning/volunteers.service.js';
import type { AiRunDto } from '../ai.api-schemas.js';
import { allocationPayloadSchema, type AllocationPayload } from '../ai.types.js';
import { AiRunsService } from '../runs/ai-runs.service.js';
import { AiSuggestionsRepository } from '../suggestions/ai-suggestions.repository.js';
import { AiSuggestionsService } from '../suggestions/ai-suggestions.service.js';
import { AllocationInputs } from './allocation-inputs.service.js';
import { pickPlacements, withoutPlacements } from './allocation.plan.js';
import type {
  AcceptNoteRulesInput,
  AcceptPlacementsResultDto,
  PlacementsInput,
} from './allocation.api-schemas.js';

/**
 * "Laat Mila verdelen", and taking over the proposal and the rules read from notes
 * (docs/info.md §7.7.1 C). A proposal is taken over bit by bit, so its placements don't go through
 * the shared accept.
 */
@Injectable()
export class AllocationService {
  constructor(
    @InjectDrizzle() private readonly db: Database,
    private readonly runs: AiRunsService,
    private readonly suggestions: AiSuggestionsService,
    private readonly rows: AiSuggestionsRepository,
    private readonly volunteers: VolunteersService,
    private readonly rules: PlanningRuleService,
    private readonly inputs: AllocationInputs,
  ) {}

  request(org: OrgContext, access: EventAccess): Promise<AiRunDto> {
    return this.runs.request(org, access, 'allocation');
  }

  /**
   * Saves rules read from notes, as the organizer set them. One that was added by hand meanwhile
   * is there already, so it doesn't hold up the others.
   */
  acceptNoteRules(
    org: OrgContext,
    access: EventAccess,
    input: AcceptNoteRulesInput,
  ): Promise<void> {
    return this.suggestions.accept(
      org,
      access,
      'planning_rule',
      input.items,
      (tx, { rule }, { scope }) =>
        this.rules.createInTransaction(tx, scope, access.event, [rule], 'volunteer_note', {
          skipExisting: true,
        }),
    );
  }

  /**
   * Takes over some of the proposal's placements as proposed assignments: all, a shift's or a
   * person's. Each is checked against the board as it is now and skipped when no longer
   * possible. The rest of the proposal stays; once nothing is left, the card is accepted.
   */
  async acceptPlacements(
    org: OrgContext,
    access: EventAccess,
    input: PlacementsInput,
  ): Promise<AcceptPlacementsResultDto> {
    assertWritable(access.event);
    return this.db.transaction(async (tx) => {
      const { row, payload, chosen } = await this.openProposal(tx, access, input);
      // The board may have changed since the proposal: check the solver's hard rules again
      // (shift limits, rules added since, people placed by hand) and skip what no longer fits.
      const board = await this.inputs.load(org.organizationId, access.event, tx);
      const { allowed } = checkPlacements(board, chosen);
      const { placed } = await this.volunteers.proposeInTransaction(
        tx,
        withSource(org, { type: 'ai_suggestion', id: row.id }),
        access.event,
        allowed,
      );
      await this.settle(tx, org, access, row, {
        ...payload,
        placements: withoutPlacements(payload, chosen),
        accepted: payload.accepted + placed.length,
      });
      return { placed: placed.length, skipped: chosen.length - placed.length };
    });
  }

  /** Drops placements from the proposal without taking them over. */
  async discardPlacements(
    org: OrgContext,
    access: EventAccess,
    input: PlacementsInput,
  ): Promise<void> {
    assertWritable(access.event);
    await this.db.transaction(async (tx) => {
      const { row, payload, chosen } = await this.openProposal(tx, access, input);
      await this.settle(tx, org, access, row, {
        ...payload,
        placements: withoutPlacements(payload, chosen),
      });
    });
  }

  /** The proposal and which of the asked placements it still holds. */
  private async openProposal(tx: Transaction, access: EventAccess, input: PlacementsInput) {
    // Locked, so two organizers taking over chips at once don't both act on the same ones.
    const row = await this.rows.lock(tx, access.event.id, input.suggestionId, 'allocation');
    if (!row) throw new NotFoundException('Suggestion not found');
    if (row.status !== 'pending') throw new ConflictException('The suggestion was already handled');
    const payload = allocationPayloadSchema.parse(row.payload);
    const chosen = pickPlacements(payload, input.placements);
    if (chosen.length === 0) throw new ConflictException('These placements are no longer proposed');
    return { row, payload, chosen };
  }

  /** Saves what is left of the proposal; with nothing left, decides the card. */
  private async settle(
    tx: Transaction,
    org: OrgContext,
    access: EventAccess,
    row: AiSuggestionRow,
    payload: AllocationPayload,
  ): Promise<void> {
    await this.rows.setPayload(tx, row, payload);
    if (payload.placements.length === 0) {
      const status = payload.accepted > 0 ? 'accepted' : 'rejected';
      await this.suggestions.decide(tx, org, access, row.id, 'allocation', status);
    }
    await this.suggestions.publish(tx, access);
  }
}
