import { Injectable } from '@nestjs/common';
import { InjectDrizzle } from '@nestjs/drizzle';
import { withSource } from '../../activity/activity-log.js';
import type { EventAccess } from '../../authz/event-access.service.js';
import type { OrgContext } from '../../authz/org-context.js';
import type { Database } from '../../db/database.js';
import { assertWritable } from '../../features/events/event-status.js';
import { PlanningRuleService } from '../../features/planning/planning-rule.service.js';
import { PlanningRepository } from '../../features/planning/planning.repository.js';
import { AiClient } from '../ai-client.service.js';
import { AiRunsService } from '../runs/ai-runs.service.js';
import { OUTPUT_LANGUAGE } from '../runs/run-context.js';
import type { CreateRulesFromDraftInput, RuleDraftResultDto } from './rule-drafts.api-schemas.js';
import { buildRuleTextContext } from './rule-drafts.context.js';
import { ruleTextOutputSchema } from './rule-drafts.output-schema.js';
import { planRuleText } from './rule-drafts.plan.js';
import { RULE_TEXT_PROMPT_VERSION, RULE_TEXT_SYSTEM } from './rule-drafts.prompt.js';

/**
 * "Vertel Mila iets over de planning": Mila turns the organizer's words into rule chips while
 * they wait; nothing is saved until they confirm the chips (and pick the person where a name was
 * ambiguous). The saved rules carry the drafting run as their source in the activity log.
 *
 * Routes have already authorized the event for 'manage'.
 */
@Injectable()
export class RuleDraftsService {
  constructor(
    @InjectDrizzle() private readonly db: Database,
    private readonly ai: AiClient,
    private readonly runs: AiRunsService,
    private readonly planning: PlanningRepository,
    private readonly rules: PlanningRuleService,
  ) {}

  draft(org: OrgContext, access: EventAccess, text: string): Promise<RuleDraftResultDto> {
    const { event } = access;
    return this.runs.inline(org, access, 'rule_drafting', async (run) => {
      const [teams, applications] = await Promise.all([
        this.planning.listTeams(event.id),
        this.planning.listApplications(event.id),
      ]);
      const context = buildRuleTextContext({
        language: OUTPUT_LANGUAGE,
        event: { name: event.name },
        teams,
        volunteers: applications.map((a) => ({ volunteerId: a.volunteerId, name: a.name })),
        text,
      });
      const { output, model } = await this.ai.generate({
        run,
        feature: 'rule_drafting',
        promptVersion: RULE_TEXT_PROMPT_VERSION,
        schema: ruleTextOutputSchema,
        system: RULE_TEXT_SYSTEM,
        prompt: context.prompt,
      });
      const draft = planRuleText(output, context);
      return { draft, model, promptVersion: RULE_TEXT_PROMPT_VERSION };
    });
  }

  /** Saves the chips the organizer kept, as they set them, all or none. */
  async create(
    org: OrgContext,
    access: EventAccess,
    runId: string,
    input: CreateRulesFromDraftInput,
  ): Promise<void> {
    assertWritable(access.event);
    const run = await this.runs.findDraft(access.event.id, runId, 'rule_drafting');
    await this.db.transaction((tx) =>
      this.rules.createInTransaction(
        tx,
        withSource(org, { type: 'ai_run', id: run.id }),
        access.event,
        input.rules,
        'organizer',
      ),
    );
  }
}
