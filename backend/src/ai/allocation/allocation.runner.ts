import { Injectable, Logger } from '@nestjs/common';
import type { Transaction } from '../../db/database.js';
import { PlanningRuleService } from '../../features/planning/planning-rule.service.js';
import { PlanningRepository } from '../../features/planning/planning.repository.js';
import { AiUnavailableError } from '../generate-structured.js';
import { buildNotesContext, type NotesContext } from '../rule-drafts/rule-drafts.context.js';
import { notesOutputSchema, type NotesOutput } from '../rule-drafts/rule-drafts.output-schema.js';
import { planNoteRules, ruleKey, type NotesPlan } from '../rule-drafts/rule-drafts.plan.js';
import { NOTES_PROMPT_VERSION, NOTES_SYSTEM } from '../rule-drafts/rule-drafts.prompt.js';
import type { Ask, FeatureRunner, RunContext } from '../runs/feature-runner.js';
import { OUTPUT_LANGUAGE } from '../runs/run-context.js';
import { AiSuggestionsRepository } from '../suggestions/ai-suggestions.repository.js';
import { AllocationInputs } from './allocation-inputs.service.js';
import { planAllocation, waitingNoteRules } from './allocation.plan.js';

interface Loaded {
  /** The prompt over the volunteers' notes; null when nobody wrote one. */
  notes: NotesContext | null;
}

/** What Mila read in the notes; null when there were none, or no model could read them. */
type Output = NotesOutput | null;

/**
 * Carries out "Laat Mila verdelen" (docs/info.md §7.7.1 C):
 * 1. Mila reads the volunteers' notes into rule cards (one model call, only when there are notes).
 * 2. The solver fills the open places, respecting the confirmed rules and the notes' rules that
 *    aren't rejected. It never touches existing assignments.
 * 3. The proposal is saved as one `allocation` card with the solver's reasons for every gap, and
 *    replaces the previous open proposal.
 */
@Injectable()
export class AllocationRunner implements FeatureRunner<Loaded, Output> {
  private readonly logger = new Logger(AllocationRunner.name);

  constructor(
    private readonly planning: PlanningRepository,
    private readonly rules: PlanningRuleService,
    private readonly suggestions: AiSuggestionsRepository,
    private readonly inputs: AllocationInputs,
  ) {}

  async load({ event }: RunContext): Promise<Loaded> {
    const [teams, applications] = await Promise.all([
      this.planning.listTeams(event.id),
      this.planning.listApplications(event.id),
    ]);
    const notes = applications
      .filter((a) => a.notes?.trim())
      .map((a) => ({ applicationId: a.id, volunteerId: a.volunteerId, text: a.notes! }));
    if (notes.length === 0) return { notes: null };
    return {
      notes: buildNotesContext({
        language: OUTPUT_LANGUAGE,
        event: { name: event.name },
        teams,
        volunteers: applications.map((a) => ({ volunteerId: a.volunteerId, name: a.name })),
        notes,
      }),
    };
  }

  async generate(ask: Ask, { notes }: Loaded, { run }: RunContext): Promise<Output> {
    if (!notes) return null;
    try {
      return await ask({
        promptVersion: NOTES_PROMPT_VERSION,
        schema: notesOutputSchema,
        system: NOTES_SYSTEM,
        prompt: notes.prompt,
      });
    } catch (error) {
      // The solver doesn't need the model: without the notes the proposal still helps.
      if (!(error instanceof AiUnavailableError)) throw error;
      this.logger.warn(`Run ${run.id} could not read the notes: ${error.message}`);
      return null;
    }
  }

  async persist(
    tx: Transaction,
    { run, event, owner }: RunContext,
    { notes }: Loaded,
    output: Output,
  ) {
    // Every card, decided or open: the planner must know them all.
    const cards = await this.suggestions.listOfKind(event.id, 'planning_rule', tx);
    let notesPlan: NotesPlan = { cards: [], solverRules: [], dropped: [] };
    if (notes && output) {
      const volunteerIds = [...notes.people.values()].map((person) => person.volunteerId);
      const confirmed = await this.rules.rulesFor(tx, run.organizationId, event.id, volunteerIds);
      notesPlan = planNoteRules(output, notes, {
        existingRuleKeys: new Set(confirmed.map(ruleKey)),
        decidedCards: new Map(cards.map((row) => [row.dedupKey, row.status])),
        openKeys: new Set(
          cards.filter((row) => row.status === 'pending').map((row) => row.dedupKey),
        ),
      });
    }
    // Note rules still waiting from earlier runs apply too, until the organizer decides.
    const waiting = waitingNoteRules(cards, new Set(notesPlan.cards.map((card) => card.dedupKey)));
    const plan = planAllocation(
      await this.inputs.load(run.organizationId, event, tx),
      [...notesPlan.solverRules, ...waiting],
      notes !== null && output === null,
    );

    await this.suggestions.dismissPending(tx, event.id, ['allocation']);
    await this.suggestions.upsert(tx, [
      ...notesPlan.cards.map((card) => ({ ...card, ...owner })),
      {
        kind: 'allocation',
        dedupKey: `allocation:${run.id}`,
        citations: [],
        ...plan,
        ...owner,
      },
    ]);
    return notesPlan.dropped.map(({ note, reason }) => ({ title: note, reason }));
  }
}
