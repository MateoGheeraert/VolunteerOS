import { normalizeClock } from '../../common/brussels-time.js';
import type { DocumentProposalPayload } from '../ai.types.js';
import { normalizeText } from '../shared/text.js';
import { toSlot } from '../shift-suggestions/shift-suggestions.plan.js';
import type { SourceRef } from './document-review.context.js';
import type { PlanningAreaOutput } from './document-review.output-schema.js';
import {
  cleanBlock,
  cleanLine,
  groundOf,
  mergeCitations,
  type Calendar,
  type NotTaken,
  type PlannedProposal,
  type PlanState,
} from './plan-shared.js';

type TeamPayload = Extract<DocumentProposalPayload, { type: 'team' }>;
type ShiftPayload = TeamPayload['shifts'][number];

/** A team in one event has few shifts; more than this is misread. */
export const MAX_TEAM_SHIFTS = 20;
const MAX_CAPACITY = 500;

interface Hours {
  startsAt: Date;
  endsAt: Date;
}

/** Teams with their shifts, cut to the event's hours (docs/info.md §7.7.1). */
export function planPlanningArea(
  output: PlanningAreaOutput,
  refs: ReadonlyMap<string, SourceRef>,
  state: PlanState,
  calendar: Calendar,
  /** The event's hours with the build-up and teardown that are proposed along. */
  window: Hours,
): { proposals: PlannedProposal[]; notTaken: NotTaken[]; dropped: string[] } {
  const planned = new Map<string, PlannedProposal & { payload: TeamPayload; rank: number }>();
  const notTaken: NotTaken[] = [];
  const dropped: string[] = [];
  const existing = new Set(state.teamNames.map(normalizeText));

  for (const team of output.teams) {
    const name = cleanLine(team.name, 100);
    const teamGround = groundOf(team.cites, refs);
    if (!name || !teamGround) {
      dropped.push(`team: ${team.name}`);
      continue;
    }
    const key = normalizeText(name);
    if (existing.has(key)) {
      notTaken.push({ title: name, reason: 'already_there', citations: teamGround.citations });
      continue;
    }
    const shifts: ShiftPayload[] = [];
    let citations = teamGround.citations;
    for (const shift of team.shifts) {
      const ground = groundOf(shift.cites, refs) ?? teamGround;
      const start = normalizeClock(shift.start);
      const end = shift.end ? normalizeClock(shift.end) : null;
      const day = calendar.dayOf(shift.date, ground) ?? calendar.eventDay;
      if (!start || !end) {
        const label = `${name}, ${start ?? shift.start}`;
        notTaken.push({ title: label, reason: 'no_times', citations: ground.citations });
        continue;
      }
      const slot = toSlot(day, start, end, window, { trim: true });
      if (!slot) {
        notTaken.push({
          title: `${name}, ${day} ${start}–${end}`,
          reason: 'outside_hours',
          citations: ground.citations,
        });
        continue;
      }
      citations = mergeCitations(citations, ground.citations);
      const asked = slot.requested ?? slot;
      const planned: ShiftPayload = {
        startsAt: slot.startsAt.toISOString(),
        endsAt: slot.endsAt.toISOString(),
        capacity: Math.min(Math.max(shift.people ?? 1, 1), MAX_CAPACITY),
        requested: slot.requested && {
          startsAt: asked.startsAt.toISOString(),
          endsAt: asked.endsAt.toISOString(),
        },
      };
      if (!shifts.some((other) => sameTimes(other, planned))) shifts.push(planned);
    }
    if (shifts.length === 0) {
      // Every shift said why; a team without any has nothing to add.
      if (team.shifts.length === 0) {
        notTaken.push({ title: name, reason: 'no_times', citations: teamGround.citations });
      }
      continue;
    }

    const proposal = {
      kind: 'document_proposal' as const,
      dedupKey: `document:team:${key}`,
      title: name,
      explanation: '',
      payload: {
        type: 'team' as const,
        name,
        description: cleanBlock(team.description, 2000),
        meetingPoint: cleanLine(team.meetingPoint, 200),
        shifts: byStart(shifts).slice(0, MAX_TEAM_SHIFTS),
      },
      citations,
      rank: teamGround.rank,
    };
    const found = planned.get(key);
    planned.set(key, found ? mergeTeams(found, proposal) : proposal);
  }
  return {
    proposals: [...planned.values()].map(({ rank: _rank, ...proposal }) => proposal),
    notTaken,
    dropped,
  };
}

const sameTimes = (a: ShiftPayload, b: ShiftPayload) =>
  a.startsAt === b.startsAt && a.endsAt === b.endsAt;
const byStart = (shifts: ShiftPayload[]) =>
  shifts.toSorted((a, b) => a.startsAt.localeCompare(b.startsAt));

/**
 * The same team twice. One source that goes first decides its shifts; two of the same kind (two
 * lines of one script) are added up.
 */
function mergeTeams<Team extends PlannedProposal & { payload: TeamPayload; rank: number }>(
  a: Team,
  b: Team,
): Team {
  const [first, second] = b.rank < a.rank ? [b, a] : [a, b];
  const shifts =
    first.rank === second.rank
      ? byStart([
          ...first.payload.shifts,
          ...second.payload.shifts.filter(
            (shift) => !first.payload.shifts.some((other) => sameTimes(other, shift)),
          ),
        ]).slice(0, MAX_TEAM_SHIFTS)
      : first.payload.shifts;
  return {
    ...first,
    payload: { ...first.payload, shifts },
    citations: mergeCitations(first.citations, second.citations),
  };
}

/** A shift within hours that may be shorter than they were planned for; null when too short. */
export function cutShift(
  shift: Pick<ShiftPayload, 'startsAt' | 'endsAt' | 'requested'>,
  hours: Hours,
): Hours | null {
  const asked = shift.requested ?? shift;
  const startsAt = new Date(Math.max(Date.parse(asked.startsAt), hours.startsAt.getTime()));
  const endsAt = new Date(Math.min(Date.parse(asked.endsAt), hours.endsAt.getTime()));
  const whole =
    startsAt.getTime() === Date.parse(asked.startsAt) &&
    endsAt.getTime() === Date.parse(asked.endsAt);
  const long = endsAt.getTime() - startsAt.getTime() >= 60 * 60 * 1000;
  return (whole || long) && endsAt > startsAt ? { startsAt, endsAt } : null;
}
