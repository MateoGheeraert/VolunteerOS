import { describe, expect, it } from 'vitest';
import { RefRegistry } from './chat-refs.js';
import {
  formatActivity,
  formatBudget,
  formatPlanning,
  formatSuppliers,
  formatTasks,
} from './chat-tool-format.js';

const EVENT = 'ev-2026';

describe('formatTasks', () => {
  it('lists each task with a ref, its state, deadline, labels and the member it is with', () => {
    const refs = new RefRegistry();
    const text = formatTasks(
      [
        {
          id: 'task-tent',
          title: 'Tent huren',
          status: 'in_progress',
          priority: 'high',
          dueDate: '2026-11-20',
          assignee: { type: 'member', userId: 'u1', name: 'An Peeters', active: true },
          labelIds: ['l-log'],
        },
        {
          id: 'task-flyers',
          title: 'Flyers bussen',
          status: 'todo',
          priority: 'low',
          dueDate: null,
          assignee: null,
          labelIds: [],
        },
      ],
      new Map([['l-log', 'Logistiek']]),
      refs,
      EVENT,
    );
    expect(text).toBe(
      [
        '[T1] Tent huren · bezig · prioriteit hoog · deadline 2026-11-20 · bij An Peeters · labels: Logistiek',
        '[T2] Flyers bussen · te doen · prioriteit laag · geen deadline · niemand toegewezen',
        'Labels van het event: Logistiek [K1]',
      ].join('\n'),
    );
    expect(refs.get('K1')).toEqual({
      ref: 'K1',
      type: 'label',
      id: 'l-log',
      eventId: EVENT,
      label: 'Logistiek',
    });
    expect(refs.get('T1')).toEqual({
      ref: 'T1',
      type: 'task',
      id: 'task-tent',
      eventId: EVENT,
      label: 'Tent huren',
    });
  });

  it('never names someone outside the team, who may be a volunteer', () => {
    const text = formatTasks(
      [
        {
          id: 't',
          title: 'Kassa',
          status: 'todo',
          priority: 'medium',
          dueDate: null,
          assignee: { type: 'external', name: 'Lotte Janssens' },
          labelIds: [],
        },
      ],
      new Map(),
      new RefRegistry(),
      EVENT,
    );
    expect(text).toBe(
      '[T1] Kassa · te doen · prioriteit gemiddeld · geen deadline · bij iemand buiten het team',
    );
  });

  it('says so when there are none', () => {
    expect(formatTasks([], new Map(), new RefRegistry(), EVENT)).toBe('Geen taken.');
  });
});

describe('formatPlanning', () => {
  it('gives teams and the coverage of each shift, and only counts of volunteers', () => {
    const refs = new RefRegistry();
    const text = formatPlanning(
      {
        teams: [{ id: 'team-bar', name: 'Bar' }],
        shifts: [
          {
            id: 'shift-1',
            teamId: 'team-bar',
            startsAt: '2026-12-12T17:00:00.000Z',
            endsAt: '2026-12-13T00:00:00.000Z',
            capacity: 5,
            assignedCount: 3,
            confirmedCount: 2,
          },
        ],
        applications: [
          { name: 'Lotte Janssens', email: 'lotte@example.be' },
          { name: 'Wout Claes', email: 'wout@example.be' },
        ],
      },
      refs,
      EVENT,
    );
    expect(text).toBe(
      [
        'Teams:',
        '[G1] Bar',
        'Shiften:',
        '[S1] Bar · 2026-12-12 18:00–01:00 · 3 van 5 plaatsen ingevuld, 2 bevestigd',
        'Vrijwilligers ingeschreven: 2',
      ].join('\n'),
    );
    expect(text).not.toContain('Lotte');
    expect(text).not.toContain('@');
  });
});

describe('formatBudget', () => {
  it('lists the lines without their notes, and the totals', () => {
    const text = formatBudget(
      [
        {
          id: 'b-tent',
          type: 'expense',
          title: 'Tent',
          estimatedCents: 80000,
          actualCents: 76000,
          supplier: { id: 's', name: 'Feestverhuur Peeters', archived: false },
          notes: 'Bel Jan op 0470 12 34 56',
        },
        {
          id: 'b-tickets',
          type: 'income',
          title: 'Tickets',
          estimatedCents: 150000,
          actualCents: null,
          supplier: null,
          notes: null,
        },
      ],
      new RefRegistry(),
      EVENT,
    );
    expect(text).toBe(
      [
        '[B1] Uitgave · Tent · geraamd € 800,00 · werkelijk € 760,00 · leverancier Feestverhuur Peeters',
        '[B2] Inkomst · Tickets · geraamd € 1.500,00 · nog geen werkelijk bedrag',
        'Totaal inkomsten: geraamd € 1.500,00, werkelijk € 0,00',
        'Totaal uitgaven: geraamd € 800,00, werkelijk € 760,00',
        'Resultaat: geraamd € 700,00, werkelijk € -760,00',
      ].join('\n'),
    );
  });
});

describe('formatSuppliers', () => {
  it('names the supplier and what it was used for, without contact details', () => {
    const refs = new RefRegistry();
    const text = formatSuppliers(
      [
        {
          supplier: { id: 'sup-1', name: 'Feestverhuur Peeters', category: 'Verhuur' },
          entries: [{ id: 'b-tent', title: 'Tent' }],
        },
      ],
      refs,
      EVENT,
    );
    expect(text).toBe('[L1] Feestverhuur Peeters (Verhuur) · gebruikt voor: Tent [B1]');
  });
});

describe('formatActivity', () => {
  it('says what happened to which record, when and by whom, without the changed values', () => {
    const text = formatActivity(
      [
        {
          id: 'act-1',
          action: 'created',
          entityType: 'task',
          entityId: 'task-tent',
          actorType: 'user',
          createdAt: new Date('2026-11-03T09:15:00.000Z'),
        },
        {
          id: 'act-2',
          action: 'updated',
          entityType: 'volunteer_application',
          entityId: 'app-1',
          actorType: 'volunteer',
          createdAt: new Date('2026-11-04T18:00:00.000Z'),
        },
      ],
      new Map([['task-tent', 'Tent huren']]),
      new RefRegistry(),
      EVENT,
    );
    expect(text).toBe(
      [
        '[A1] 2026-11-03 10:15 · task "Tent huren" · created · door een organisator',
        '[A2] 2026-11-04 19:00 · volunteer_application · updated · door een vrijwilliger',
      ].join('\n'),
    );
  });
});
