import { describe, expect, it } from 'vitest';
import { proposalBlockLine, startOutcomeText } from './chat-proposals.js';

describe('proposalBlockLine', () => {
  it('calls her own changes wijzigingen, and a closed one outdated', () => {
    expect(
      proposalBlockLine({
        feature: 'mila_chat',
        status: 'succeeded',
        proposals: [
          { kind: 'item_change', status: 'accepted' },
          { kind: 'item_change', status: 'dismissed_stale' },
        ],
      }),
    ).toBe('(Voorstellen voor wijzigingen: 2: 1 aanvaard, 1 verouderd)');
  });

  it('counts what became of her proposals', () => {
    expect(
      proposalBlockLine({
        feature: 'task_suggestions',
        status: 'succeeded',
        proposals: [
          { kind: 'task_suggestion', status: 'accepted' },
          { kind: 'task_suggestion', status: 'accepted' },
          { kind: 'task_suggestion', status: 'pending' },
          { kind: 'question', status: 'rejected' },
          { kind: 'task_suggestion', status: 'accepted' },
        ],
      }),
    ).toBe('(Voorstellen voor taken: 5: 3 aanvaard, 1 niet nodig, 1 open)');
  });

  it('says which were replaced by a later run', () => {
    expect(
      proposalBlockLine({
        feature: 'shift_suggestions',
        status: 'succeeded',
        proposals: [
          { kind: 'team_suggestion', status: 'dismissed_stale' },
          { kind: 'shift_change', status: 'dismissed_stale' },
        ],
      }),
    ).toBe('(Voorstellen voor teams en shiften: 2: 2 vervangen)');
  });

  it('leaves out an insight, which has nothing to accept', () => {
    expect(
      proposalBlockLine({
        feature: 'budget_review',
        status: 'succeeded',
        proposals: [
          { kind: 'budget_insight', status: 'pending' },
          { kind: 'budget_line', status: 'pending' },
        ],
      }),
    ).toBe('(Voorstellen voor de begroting: 1: 1 open)');
  });

  it('says so when the run proposed nothing new', () => {
    expect(
      proposalBlockLine({ feature: 'promotion_plan', status: 'succeeded', proposals: [] }),
    ).toBe('(Voorstellen voor de promotie: geen nieuwe)');
  });

  it('says a run is still busy, or failed', () => {
    expect(
      proposalBlockLine({ feature: 'task_suggestions', status: 'queued', proposals: [] }),
    ).toBe('(Voorstellen voor taken: nog bezig)');
    expect(
      proposalBlockLine({ feature: 'task_suggestions', status: 'running', proposals: [] }),
    ).toBe('(Voorstellen voor taken: nog bezig)');
    expect(proposalBlockLine({ feature: 'budget_review', status: 'failed', proposals: [] })).toBe(
      '(Voorstellen voor de begroting: mislukt)',
    );
  });
});

describe('startOutcomeText', () => {
  it('tells her not to wait for a started run', () => {
    const text = startOutcomeText('started', 'shift_suggestions');
    expect(text).toContain('Gestart: voorstellen voor teams en shiften.');
    expect(text).toContain('Wacht er niet op');
  });

  it('tells her why nothing started', () => {
    expect(startOutcomeText('busy', 'budget_review')).toContain(
      'al bezig met een andere vraag over de begroting',
    );
    expect(startOutcomeText('cap_reached', 'task_suggestions')).toContain(
      'het AI-budget van deze maand is op',
    );
    expect(startOutcomeText('unavailable', 'task_suggestions')).toMatch(/^Niet gestart/);
    expect(startOutcomeText('failed', 'task_suggestions')).toMatch(/^Niet gestart/);
  });
});

describe('what a run left out', () => {
  it('names it with why, in the history line', () => {
    expect(
      proposalBlockLine({
        feature: 'promotion_plan',
        status: 'succeeded',
        proposals: [],
        dropped: [{ title: 'Giveaway op Facebook', reason: 'unbacked' }],
      }),
    ).toBe(
      '(Voorstellen voor de promotie: geen nieuwe; niet voorgesteld: Giveaway op Facebook (kon ik niet onderbouwen))',
    );
  });

  it('names at most five, and an unknown reason plainly', () => {
    const dropped = Array.from({ length: 7 }, (_, i) => ({ title: `T${i}`, reason: 'exists' }));
    dropped[0] = { title: 'T0', reason: 'something_new' };
    const line = proposalBlockLine({
      feature: 'task_suggestions',
      status: 'succeeded',
      proposals: [{ kind: 'task_suggestion', status: 'pending' }],
      dropped,
    });
    expect(line).toContain(
      '1: 1 open; niet voorgesteld: T0 (kon ik niet voorstellen), T1 (bestaat al)',
    );
    expect(line).toContain('T4 (bestaat al), en 2 meer)');
  });
});
