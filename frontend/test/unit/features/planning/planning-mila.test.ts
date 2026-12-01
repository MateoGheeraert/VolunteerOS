import { describe, expect, it } from 'vitest';
import type { AiSuggestion } from '@/api/generated/types.gen';
import {
  noteRuleItem,
  planningBarMessage,
  planningProposals,
} from '@/features/planning/mila/proposals';
import type { RuleSuggestion } from '@/features/planning/mila/schemas';

const base = {
  eventId: 'e0000000-0000-4000-8000-000000000001',
  status: 'pending' as const,
  title: 'Voorstel',
  explanation: '',
  citations: [],
  createdAt: '2026-11-25T10:00:00.000Z',
  seenAt: null,
  answer: null,
};

const team = {
  ...base,
  id: 't1',
  kind: 'team_suggestion',
  payload: { name: 'Afwas', description: null, defaultMeetingPoint: null, shifts: [] },
} as unknown as AiSuggestion;
const change = { ...base, id: 'c1', kind: 'shift_change', payload: {} } as unknown as AiSuggestion;
const rule = { ...base, id: 'r1', kind: 'planning_rule', payload: {} } as unknown as AiSuggestion;
const allocation = {
  ...base,
  id: 'a1',
  kind: 'allocation',
  payload: { placements: [], gaps: [], unplaced: [] },
} as unknown as AiSuggestion;
const task = { ...base, id: 'x1', kind: 'task_suggestion', payload: {} } as unknown as AiSuggestion;

describe("Mila's planning proposals", () => {
  it('sorts the event suggestions into what the planning page shows', () => {
    const proposals = planningProposals([team, change, rule, allocation, task]);
    expect(proposals.teams.map((s) => s.id)).toEqual(['t1']);
    expect(proposals.changes.map((s) => s.id)).toEqual(['c1']);
    expect(proposals.noteRules.map((s) => s.id)).toEqual(['r1']);
    expect(proposals.allocation?.id).toBe('a1');
  });

  it('counts the allocation as on screen, but not the rules that wait in their dialog', () => {
    const { onBoard } = planningProposals([team, change, rule, allocation]);
    expect(onBoard.map((s) => s.id)).toEqual(['t1', 'c1', 'a1']);
  });
});

describe("Mila's line on the planning page", () => {
  const idle = { suggesting: false, allocating: false, count: 0, hasTeams: true };

  it('says what she is doing, then what she proposed, then what she offers', () => {
    expect(planningBarMessage(idle)).toBe('idle');
    expect(planningBarMessage({ ...idle, hasTeams: false })).toBe('empty');
    expect(planningBarMessage({ ...idle, hasTeams: false, count: 2 })).toBe('suggestions');
    expect(planningBarMessage({ ...idle, count: 2, allocating: true })).toBe('allocating');
    expect(planningBarMessage({ ...idle, suggesting: true, allocating: true })).toBe('suggesting');
  });
});

describe('a rule read in a note, as the organizer set it', () => {
  const an = '00000000-0000-4000-8000-000000000001';
  const bo = '00000000-0000-4000-8000-000000000002';
  const suggestion = {
    ...base,
    id: 'r1',
    kind: 'planning_rule',
    payload: {
      kind: 'never_together',
      scope: 'organization',
      person: { volunteerId: an, name: 'An', candidates: [] },
      other: { volunteerId: null, name: 'Bo', candidates: [] },
      teamName: null,
      maxShifts: null,
      time: null,
      quote: 'niet met Bo',
      applicationId: 'x',
    },
  } as unknown as RuleSuggestion;

  it('is left out of "Alles toevoegen" until it is clear who is meant', () => {
    expect(noteRuleItem(suggestion)).toBeNull();
  });

  it('carries the person and the scope that were picked', () => {
    expect(noteRuleItem(suggestion, { otherId: bo, scope: 'event' })).toEqual({
      suggestionId: 'r1',
      rule: { kind: 'never_together', scope: 'event', volunteerId: an, otherVolunteerId: bo },
    });
  });
});
