import { describe, expect, it } from 'vitest';
import type { SolverInput } from '../../features/planning/allocation.js';
import type { AllocationPayload, PlanningRulePayload } from '../ai.types.js';
import { placementsSchema } from './allocation.api-schemas.js';
import {
  MAX_PLACEMENTS,
  pickPlacements,
  planAllocation,
  waitingNoteRules,
  withoutPlacements,
} from './allocation.plan.js';

const id = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`;

/** One shift of two places, and two volunteers who can do it. */
const board = (overrides: Partial<SolverInput> = {}): SolverInput => ({
  shifts: [
    {
      id: id(1),
      teamId: id(2),
      teamName: 'Bar',
      startsAt: new Date('2026-12-12T13:00:00Z'),
      endsAt: new Date('2026-12-12T17:00:00Z'),
      capacity: 2,
      startClock: 14 * 60,
      endClock: 18 * 60,
    },
  ],
  volunteers: [id(11), id(12)].map((applicationId, index) => ({
    applicationId,
    volunteerId: id(21 + index),
    name: `Vrijwilliger ${index}`,
    wholeEvent: false,
    availableShiftIds: [id(1)],
    preferredTeamId: null,
    previousTeams: [],
  })),
  assignments: [],
  maxShiftsPerVolunteer: null,
  rules: [],
  ...overrides,
});

describe('planAllocation', () => {
  it('proposes the open places and says so', () => {
    const plan = planAllocation(board(), [], false);
    expect(plan).toMatchObject({
      title: 'Voorstel: 2 plaatsen',
      explanation: 'Ik stel 2 van de 2 open plaatsen voor.',
      payload: { proposed: 2, accepted: 0, rulesApplied: 0, rulesFromNotes: 0 },
    });
  });

  it('applies the rules from the notes on top of the confirmed ones', () => {
    const plan = planAllocation(
      board({ rules: [{ kind: 'not_team', volunteerId: id(21), teamName: 'Kassa' }] }),
      [{ kind: 'not_team', volunteerId: id(22), teamName: 'Bar' }],
      false,
    );
    expect(plan.payload).toMatchObject({ proposed: 1, rulesApplied: 2, rulesFromNotes: 1 });
    expect(plan.payload.placements.map((p) => p.applicationId)).toEqual([id(11)]);
    expect(plan.explanation).toContain('Ik hield rekening met 1 ding uit de notities.');
  });

  it('says when the notes could not be read, and when there is nothing to divide', () => {
    expect(planAllocation(board(), [], true).explanation).toContain('notities');
    expect(planAllocation(board({ shifts: [] }), [], false).explanation).toBe(
      'Alle plaatsen zijn al ingevuld: ik heb niets meer te verdelen.',
    );
  });
});

describe('a huge proposal', () => {
  it('never holds more placements than can be taken over in one request', () => {
    const people = MAX_PLACEMENTS + 20;
    const [shift] = board().shifts;
    const plan = planAllocation(
      board({
        shifts: [{ ...shift!, capacity: people }],
        volunteers: Array.from({ length: people }, (_, index) => ({
          ...board().volunteers[0]!,
          applicationId: id(100_000 + index),
          volunteerId: id(200_000 + index),
        })),
      }),
      [],
      false,
    );
    expect(plan.payload.placements).toHaveLength(MAX_PLACEMENTS);
    expect(plan.payload.proposed).toBe(MAX_PLACEMENTS);
    const request = {
      suggestionId: id(1),
      placements: plan.payload.placements.map(({ applicationId, shiftId }) => ({
        applicationId,
        shiftId,
      })),
    };
    expect(placementsSchema.safeParse(request).success).toBe(true);
    // The API's JSON limit (app.setup.ts).
    expect(JSON.stringify(request).length).toBeLessThan(1024 * 1024);
  });
});

describe('waitingNoteRules', () => {
  const payload = (overrides: Partial<PlanningRulePayload> = {}): PlanningRulePayload => ({
    kind: 'not_before',
    scope: 'event',
    person: { name: 'Pieter', volunteerId: id(21), candidates: [] },
    other: null,
    teamName: null,
    maxShifts: null,
    time: '18:00',
    quote: 'pas na 18u',
    applicationId: id(11),
    ...overrides,
  });

  it('keeps the open cards of earlier runs whose people are clear', () => {
    const card = (status: 'pending' | 'rejected', dedupKey: string, body: unknown = payload()) => ({
      status,
      dedupKey,
      payload: body,
    });
    const rules = waitingNoteRules(
      [
        card('pending', 'open'),
        card('rejected', 'rejected'),
        card('pending', 'new'),
        card('pending', 'broken', { kind: 'nonsense' }),
        card(
          'pending',
          'unclear',
          payload({
            kind: 'never_together',
            other: { name: 'Jan', volunteerId: null, candidates: [] },
          }),
        ),
      ],
      new Set(['new']),
    );
    expect(rules).toEqual([{ kind: 'not_before', volunteerId: id(21), time: '18:00' }]);
  });
});

describe('taking over a proposal', () => {
  const payload: AllocationPayload = {
    placements: [
      { applicationId: id(11), shiftId: id(1), reasons: [] },
      { applicationId: id(12), shiftId: id(1), reasons: ['preferred_team'] },
    ],
    gaps: [],
    unplaced: [],
    proposed: 2,
    accepted: 0,
    rulesApplied: 0,
    rulesFromNotes: 0,
  };

  it('picks what is still proposed and leaves the rest', () => {
    const asked = [
      { applicationId: id(12), shiftId: id(1) },
      { applicationId: id(12), shiftId: id(9) },
    ];
    const chosen = pickPlacements(payload, asked);
    expect(chosen).toEqual([asked[0]]);
    expect(withoutPlacements(payload, chosen)).toEqual([payload.placements[0]]);
    // Asked twice in one request: taken over once.
    expect(pickPlacements(payload, [asked[0]!, asked[0]!])).toEqual([asked[0]]);
  });
});
