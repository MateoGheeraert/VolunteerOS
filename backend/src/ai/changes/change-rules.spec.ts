import { describe, expect, it } from 'vitest';
import { ITEM_SPECS } from './change-fields.js';
import {
  changeTitle,
  createFields,
  diffFields,
  displayValue,
  outdatedFields,
  parseValue,
  toPatch,
  type NameContext,
  type ResolveContext,
} from './change-rules.js';

const ctx: ResolveContext = {
  ref: (ref) =>
    ({
      T1: { type: 'task', id: 'task-1' },
      L1: { type: 'supplier', id: 'supplier-1' },
      G1: { type: 'team', id: 'team-1' },
    })[ref],
  labels: [
    { id: 'label-b', name: 'Bar' },
    { id: 'label-a', name: 'Catering' },
  ],
  members: [
    { userId: 'user-jan', name: 'Jan Peeters' },
    { userId: 'user-sara', name: 'Sara' },
  ],
};

const names: NameContext = {
  nameOf: (_type, id) => ({ 'task-1': 'Tent huren', 'supplier-1': 'Brouwerij Het Anker' })[id],
  labelName: (id) => ({ 'label-a': 'Catering', 'label-b': 'Bar' })[id],
  memberName: (id) => ({ 'user-jan': 'Jan Peeters' })[id],
};

const task = ITEM_SPECS.task.fields;
const entry = ITEM_SPECS.budget_entry.fields;

describe('parseValue', () => {
  it('reads a day, a Belgian clock time and euros', () => {
    expect(parseValue(task.dueDate!, '2026-12-19', ctx)).toEqual({ ok: true, value: '2026-12-19' });
    expect(parseValue(ITEM_SPECS.shift.fields.startsAt!, '2026-12-19 18:00', ctx)).toEqual({
      ok: true,
      value: '2026-12-19T17:00:00.000Z',
    });
    expect(parseValue(entry.estimated!, 1200.5, ctx)).toEqual({ ok: true, value: 120050 });
    expect(parseValue(entry.estimated!, '1200,50', ctx)).toEqual({ ok: true, value: 120050 });
  });

  it('reads amounts and numbers as a Fleming writes them', () => {
    const amount = (raw: unknown) => parseValue(entry.estimated!, raw, ctx);
    expect(amount('1.200')).toEqual({ ok: true, value: 120000 });
    expect(amount('1.200,50')).toEqual({ ok: true, value: 120050 });
    expect(amount('€ 1 200')).toEqual({ ok: true, value: 120000 });
    expect(amount('12.5')).toEqual({ ok: true, value: 1250 });
    expect(amount('1,2,3')).toMatchObject({ ok: false });
    expect(amount('1.20.0')).toMatchObject({ ok: false });
    const visitors = ITEM_SPECS.event.fields.expectedAttendance!;
    expect(parseValue(visitors, '1.000', ctx)).toEqual({ ok: true, value: 1000 });
  });

  it('refuses days and times that do not exist, without throwing', () => {
    const startsAt = ITEM_SPECS.shift.fields.startsAt!;
    expect(parseValue(task.dueDate!, '2026-02-30', ctx)).toEqual({
      ok: false,
      error: 'geen geldige dag',
    });
    for (const raw of [
      '2026-12-11 25:00',
      '2026-13-01 10:00',
      '2026-02-30 10:00',
      '2026-12-11 10:60',
    ]) {
      expect(parseValue(startsAt, raw, ctx)).toEqual({ ok: false, error: 'geen geldig tijdstip' });
    }
  });

  it('takes only the values an enum lists, not inherited names', () => {
    expect(parseValue(task.status!, 'constructor', ctx)).toMatchObject({ ok: false });
    expect(parseValue(task.status!, 'done', ctx)).toEqual({ ok: true, value: 'done' });
  });

  it('takes a label by its ref as well as by its name', () => {
    const withRef: ResolveContext = {
      ...ctx,
      ref: (ref) => (ref === 'K1' ? { type: 'label', id: 'label-a' } : ctx.ref(ref)),
    };
    expect(parseValue(task.labelIds!, ['K1', 'bar'], withRef)).toEqual({
      ok: true,
      value: ['label-a', 'label-b'],
    });
  });

  it('gives a member by name, and writes anyone else down by name', () => {
    expect(parseValue(task.assignee!, 'jan peeters', ctx)).toEqual({
      ok: true,
      value: 'user:user-jan',
    });
    expect(parseValue(task.assignee!, 'Tante Lies', ctx)).toEqual({
      ok: true,
      value: 'name:Tante Lies',
    });
  });

  it('turns label names into sorted ids, and refuses an unknown one', () => {
    expect(parseValue(task.labelIds!, ['catering', 'Bar'], ctx)).toEqual({
      ok: true,
      value: ['label-a', 'label-b'],
    });
    expect(parseValue(task.labelIds!, ['Muziek'], ctx)).toEqual({
      ok: false,
      error: 'label "Muziek" bestaat niet in dit event',
    });
  });

  it('only takes a ref of the right kind that a tool returned', () => {
    expect(parseValue(entry.supplierId!, 'L1', ctx)).toEqual({ ok: true, value: 'supplier-1' });
    expect(parseValue(entry.supplierId!, 'T1', ctx)).toEqual({
      ok: false,
      error: 'die ref is geen supplier',
    });
    expect(parseValue(entry.supplierId!, 'L9', ctx).ok).toBe(false);
  });

  it('empties a field only when the item can be without it', () => {
    expect(parseValue(task.dueDate!, null, ctx)).toEqual({ ok: true, value: null });
    expect(parseValue(task.title!, '', ctx)).toEqual({ ok: false, error: 'mag niet leeg zijn' });
  });
});

describe('displayValue', () => {
  it('shows values as the organizer reads them', () => {
    expect(displayValue(task.dueDate!, '2026-12-19', names)).toBe('za 19 dec 2026');
    expect(displayValue(entry.estimated!, 120000, names)).toBe('€ 1.200,00');
    expect(displayValue(task.status!, 'done', names)).toBe('klaar');
    expect(displayValue(task.assignee!, 'user:user-jan', names)).toBe('Jan Peeters');
    expect(displayValue(task.assignee!, 'name:Tante Lies', names)).toBe('Tante Lies');
    expect(displayValue(task.labelIds!, ['label-a', 'label-b'], names)).toBe('Catering, Bar');
    expect(displayValue(task.dueDate!, null, names)).toBe('—');
  });
});

describe('diffFields', () => {
  const current = { title: 'Tent huren', dueDate: '2026-12-12', assignee: null, labelIds: [] };

  it('keeps the old value of each field it changes, and leaves the same value out', () => {
    expect(
      diffFields(
        'task',
        current,
        { dueDate: '2026-12-19', title: 'Tent huren', assignee: 'Jan Peeters' },
        ctx,
        names,
      ),
    ).toEqual({
      ok: true,
      value: [
        {
          field: 'dueDate',
          label: 'Deadline',
          from: '2026-12-12',
          to: '2026-12-19',
          fromText: 'za 12 dec 2026',
          toText: 'za 19 dec 2026',
        },
        {
          field: 'assignee',
          label: 'Bij wie',
          from: null,
          to: 'user:user-jan',
          fromText: '—',
          toText: 'Jan Peeters',
        },
      ],
    });
  });

  it('refuses a field the form has not, and a change that changes nothing', () => {
    expect(diffFields('task', current, { createdBy: 'x' }, ctx, names)).toEqual({
      ok: false,
      error: '"createdBy" kun je bij een taak niet aanpassen',
    });
    expect(diffFields('task', current, { title: 'Tent huren' }, ctx, names)).toEqual({
      ok: false,
      error: 'verandert niets',
    });
  });
});

describe('createFields', () => {
  it('needs the required fields of a new item', () => {
    expect(createFields('supplier', { name: 'Tentverhuur Peeters' }, ctx, names)).toEqual({
      ok: false,
      error: 'een leverancier heeft category nodig',
    });
    const created = createFields(
      'supplier',
      { name: 'Tentverhuur Peeters', category: 'tents_and_furniture', phone: '' },
      ctx,
      names,
    );
    expect(created.ok && created.value.map((c) => [c.field, c.to, c.toText])).toEqual([
      ['name', 'Tentverhuur Peeters', 'Tentverhuur Peeters'],
      ['category', 'tents_and_furniture', 'tenten en meubilair'],
    ]);
  });
});

describe('outdatedFields', () => {
  it('names the changed fields whose value moved on, ignoring the others', () => {
    const changes = [
      { field: 'dueDate', label: 'Deadline', from: '2026-12-12' },
      { field: 'labelIds', label: 'Labels', from: ['label-b', 'label-a'] },
    ];
    expect(
      outdatedFields(changes, {
        dueDate: '2026-12-12',
        labelIds: ['label-a', 'label-b'],
        title: 'iets anders',
      }),
    ).toEqual([]);
    expect(outdatedFields(changes, { dueDate: '2026-12-15', labelIds: ['label-a'] })).toEqual([
      'Deadline',
      'Labels',
    ]);
  });
});

describe('toPatch', () => {
  it('hands euro amounts to the API as its cents fields', () => {
    expect(
      toPatch([
        { field: 'estimated', to: 120000 },
        { field: 'actual', to: null },
      ]),
    ).toEqual({ estimatedCents: 120000, actualCents: null });
  });

  it('splits the assignee into its two fields', () => {
    expect(toPatch([{ field: 'assignee', to: 'user:user-jan' }])).toEqual({
      assigneeUserId: 'user-jan',
      assigneeName: null,
    });
    expect(
      toPatch([
        { field: 'assignee', to: null },
        { field: 'dueDate', to: null },
      ]),
    ).toEqual({
      assigneeUserId: null,
      assigneeName: null,
      dueDate: null,
    });
  });
});

describe('changeTitle', () => {
  it('says what happens to which item', () => {
    expect(changeTitle('update', 'task', 'Tent huren', [{ label: 'Deadline' }])).toBe(
      'Tent huren: deadline',
    );
    expect(changeTitle('delete', 'shift', 'Bar za 18:00', [])).toBe(
      'Shift Bar za 18:00 verwijderen',
    );
    expect(changeTitle('create', 'label', 'Bar', [])).toBe('Nieuw label: Bar');
  });
});
