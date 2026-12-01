'use server';

import { z } from 'zod';
import {
  allocationControllerAcceptNoteRules,
  allocationControllerAcceptPlacements,
  allocationControllerDiscardPlacements,
  allocationControllerRequest,
  planningRuleControllerCreate,
  planningRuleControllerRemove,
  planningRuleControllerUpdate,
  ruleDraftsControllerCreate,
  ruleDraftsControllerDraft,
  shiftSuggestionsControllerAcceptChanges,
  shiftSuggestionsControllerAcceptTeams,
  shiftSuggestionsControllerRequest,
} from '@/api/generated';
import {
  zAcceptNoteRules,
  zAcceptShiftChanges,
  zAcceptTeamSuggestions,
  zAllocationPlacements,
  zCreatePlanningRule,
  zCreateRulesFromDraft,
} from '@/api/generated/zod.gen';
import { askMilaSchema, instructionBody } from '@/features/ai/schemas';
import { ruleTextSchema } from '@/features/planning/mila/schemas';
import { msg } from '@/i18n/keys';
import { actionClient } from '../action-client';
import { asksMila } from './ask-mila';
import { revalidateEvent } from './revalidate';

/** Mila on the planning page (docs/info.md §7.7.1) and the planning rules. */

const id = z.uuid();
const handled = msg('mila.common.alreadyHandled');

/** "Stel teams en shiften voor", with what the organizer asks for (empty: Mila decides). Bind the event. */
export const requestShiftSuggestions = actionClient
  .metadata({ name: 'requestShiftSuggestions', ...asksMila })
  .bindArgsSchemas([id])
  .inputSchema(askMilaSchema)
  .action(async ({ parsedInput, bindArgsParsedInputs: [eventId] }) => {
    await shiftSuggestionsControllerRequest({
      path: { eventId },
      body: instructionBody(parsedInput),
    });
    revalidateEvent(eventId);
  });

/** "Laat Mila verdelen". Bind the event. */
export const requestAllocation = actionClient
  .metadata({ name: 'requestAllocation', ...asksMila })
  .bindArgsSchemas([id])
  .action(async ({ bindArgsParsedInputs: [eventId] }) => {
    await allocationControllerRequest({ path: { eventId } });
    revalidateEvent(eventId);
  });

/** "Vertel Mila iets over de planning": rule chips to check. Bind the event. */
export const draftRules = actionClient
  .metadata({ name: 'draftRules', ...asksMila })
  .bindArgsSchemas([id])
  .inputSchema(ruleTextSchema)
  .action(async ({ parsedInput, bindArgsParsedInputs: [eventId] }) => {
    const { data } = await ruleDraftsControllerDraft({ path: { eventId }, body: parsedInput });
    return data;
  });

/** Saves the chips the organizer kept. Bind the event and the drafting run. */
export const createDraftRules = actionClient
  .metadata({ name: 'createDraftRules', conflictMessage: msg('mila.planning.rules.duplicate') })
  .bindArgsSchemas([id, id])
  .inputSchema(zCreateRulesFromDraft)
  .action(async ({ parsedInput, bindArgsParsedInputs: [eventId, runId] }) => {
    await ruleDraftsControllerCreate({ path: { eventId, runId }, body: parsedInput });
    revalidateEvent(eventId);
  });

/** Team cards, as edited or as suggested. Bind the event. */
export const acceptTeamSuggestions = actionClient
  .metadata({
    name: 'acceptTeamSuggestions',
    conflictMessage: handled,
    conflictMessages: [{ prefix: 'name: ', message: msg('planning.teams.nameTaken') }],
  })
  .bindArgsSchemas([id])
  .inputSchema(zAcceptTeamSuggestions)
  .action(async ({ parsedInput, bindArgsParsedInputs: [eventId] }) => {
    await shiftSuggestionsControllerAcceptTeams({ path: { eventId }, body: parsedInput });
    revalidateEvent(eventId);
  });

/** Extra shifts and other capacities, as set by the organizer. Bind the event. */
export const acceptShiftChanges = actionClient
  .metadata({ name: 'acceptShiftChanges', conflictMessage: handled })
  .bindArgsSchemas([id])
  .inputSchema(zAcceptShiftChanges)
  .action(async ({ parsedInput, bindArgsParsedInputs: [eventId] }) => {
    await shiftSuggestionsControllerAcceptChanges({ path: { eventId }, body: parsedInput });
    revalidateEvent(eventId);
  });

/** Rules read from notes, as the organizer set them. Bind the event. */
export const acceptNoteRules = actionClient
  .metadata({ name: 'acceptNoteRules', conflictMessage: handled })
  .bindArgsSchemas([id])
  .inputSchema(zAcceptNoteRules)
  .action(async ({ parsedInput, bindArgsParsedInputs: [eventId] }) => {
    await allocationControllerAcceptNoteRules({ path: { eventId }, body: parsedInput });
    revalidateEvent(eventId);
  });

/** Takes over placements of her allocation. Bind the event. */
export const acceptPlacements = actionClient
  .metadata({ name: 'acceptPlacements', conflictMessage: handled })
  .bindArgsSchemas([id])
  .inputSchema(zAllocationPlacements)
  .action(async ({ parsedInput, bindArgsParsedInputs: [eventId] }) => {
    const { data } = await allocationControllerAcceptPlacements({
      path: { eventId },
      body: parsedInput,
    });
    revalidateEvent(eventId);
    return data;
  });

/** Drops placements from her allocation. Bind the event. */
export const discardPlacements = actionClient
  .metadata({ name: 'discardPlacements', conflictMessage: handled })
  .bindArgsSchemas([id])
  .inputSchema(zAllocationPlacements)
  .action(async ({ parsedInput, bindArgsParsedInputs: [eventId] }) => {
    await allocationControllerDiscardPlacements({ path: { eventId }, body: parsedInput });
    revalidateEvent(eventId);
  });

// ── Rules ──────────────────────────────────────────────────────────────────────────────────────

/** Bind the event. */
export const createPlanningRule = actionClient
  .metadata({ name: 'createPlanningRule', conflictMessage: msg('mila.planning.rules.duplicate') })
  .bindArgsSchemas([id])
  .inputSchema(zCreatePlanningRule)
  .action(async ({ parsedInput, bindArgsParsedInputs: [eventId] }) => {
    await planningRuleControllerCreate({ path: { eventId }, body: parsedInput });
    revalidateEvent(eventId);
  });

/** Bind the event and the rule. */
export const updatePlanningRule = actionClient
  .metadata({ name: 'updatePlanningRule', conflictMessage: msg('mila.planning.rules.duplicate') })
  .bindArgsSchemas([id, id])
  .inputSchema(zCreatePlanningRule)
  .action(async ({ parsedInput, bindArgsParsedInputs: [eventId, ruleId] }) => {
    await planningRuleControllerUpdate({ path: { eventId, ruleId }, body: parsedInput });
    revalidateEvent(eventId);
  });

/** Bind the event and the rule. */
export const deletePlanningRule = actionClient
  .metadata({ name: 'deletePlanningRule' })
  .bindArgsSchemas([id, id])
  .action(async ({ bindArgsParsedInputs: [eventId, ruleId] }) => {
    await planningRuleControllerRemove({ path: { eventId, ruleId } });
    revalidateEvent(eventId);
  });
