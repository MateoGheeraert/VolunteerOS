import { describe, expect, it } from 'vitest';
import type { DocumentProposal, DocumentReview } from '@/api/generated/types.gen';
import { bySection, phaseOf, supplierOfLine } from '@/features/document-review/review';

const proposal = (id: string, payload: DocumentProposal['payload']): DocumentProposal => ({
  id,
  title: id,
  payload,
  citations: [],
});
const task = (id: string, promotion = false) =>
  proposal(id, {
    type: 'task',
    title: id,
    description: null,
    priority: 'medium',
    status: 'todo',
    dueDate: null,
    assignee: null,
    promotion,
  });
const line = (
  supplier: Extract<DocumentProposal['payload'], { type: 'budget_line' }>['supplier'],
) =>
  ({
    type: 'budget_line',
    entryType: 'expense',
    title: 'Tent',
    estimatedCents: 35_000,
    notes: null,
    supplier,
  }) as const;
const tentpalace = proposal('sup', {
  type: 'supplier',
  name: 'Tentpalace',
  category: 'rental',
  contactName: null,
  email: null,
  phone: null,
  website: null,
});

describe('bySection', () => {
  it('puts promotion apart from the other tasks, in the order of the page', () => {
    const sections = bySection([
      tentpalace,
      task('Affiches', true),
      task('Tent huren'),
      proposal('loc', { type: 'event_field', field: 'location', value: 'Dorpsplein' }),
    ]);
    expect(
      sections.map(({ section, proposals }) => [section, proposals.map(({ id }) => id)]),
    ).toEqual([
      ['event', ['loc']],
      ['tasks', ['Tent huren']],
      ['promotion', ['Affiches']],
      ['suppliers', ['sup']],
    ]);
  });
});

describe('phaseOf', () => {
  const run = (status: NonNullable<DocumentReview['run']>['status']) =>
    ({ status }) as DocumentReview['run'];
  it('follows the run until the review is finished', () => {
    expect(phaseOf({ finishedAt: null, run: null })).toBe('reading');
    expect(phaseOf({ finishedAt: null, run: run('running') })).toBe('reading');
    expect(phaseOf({ finishedAt: null, run: run('failed') })).toBe('failed');
    expect(phaseOf({ finishedAt: null, run: run('succeeded') })).toBe('choosing');
    expect(phaseOf({ finishedAt: '2026-12-02T10:00:00Z', run: run('running') })).toBe('finished');
  });
});

describe('supplierOfLine', () => {
  it('says whether the supplier comes along with the line', () => {
    const all = [tentpalace];
    const none = new Set<string>();
    expect(supplierOfLine(line(null), all, none)).toBeNull();
    expect(
      supplierOfLine(line({ id: 'x', name: 'Brouwerij', archived: false }), all, none),
    ).toEqual({
      name: 'Brouwerij',
      state: 'existing',
    });
    expect(supplierOfLine(line({ id: 'x', name: 'Oud', archived: true }), all, none)).toMatchObject(
      {
        state: 'archived',
      },
    );
    const proposed = line({ id: null, name: 'tentpalace', archived: false });
    expect(supplierOfLine(proposed, all, none)).toMatchObject({ state: 'new' });
    expect(supplierOfLine(proposed, all, new Set(['sup']))).toMatchObject({ state: 'off' });
  });
});
