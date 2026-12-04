import { addDays, normalizeClock } from '../../common/brussels-time.js';
import type { Citation, DocumentProposalPayload } from '../ai.types.js';
import { cleanRef } from '../shared/cites.js';
import { normalizeText } from '../shared/text.js';
import { daysOf } from './document-dates.js';
import type { SourceRef } from './document-review.context.js';
import type { TasksAreaOutput } from './document-review.output-schema.js';
import {
  cleanBlock,
  cleanLine,
  groundOf,
  mergeCitations,
  type Calendar,
  type Ground,
  type NotTaken,
  type PlannedProposal,
  type PlanState,
} from './plan-shared.js';

type TaskPayload = Extract<DocumentProposalPayload, { type: 'task' }>;

/** Tasks, promotion included; the lines of the program are one line in `notTaken`. */
export function planTasksArea(
  output: TasksAreaOutput,
  refs: ReadonlyMap<string, SourceRef>,
  state: PlanState,
  calendar: Calendar,
): { proposals: PlannedProposal[]; notTaken: NotTaken[]; dropped: string[] } {
  const planned = new Map<string, PlannedProposal & { rank: number }>();
  const notTaken: NotTaken[] = [];
  const dropped: string[] = [];
  const existing = new Set(state.taskTitles.map(normalizeText));
  const program = new Map<string, Citation>();

  for (const item of output.tasks) {
    const title = cleanLine(item.title, 200);
    const ground = groundOf(item.cites, refs);
    if (!title || !ground) {
      dropped.push(`task: ${item.title}`);
      continue;
    }
    const key = normalizeText(title);
    const named = nameIn(item.assigneeName, ground.text);
    // A shift is the planning's. A line of the program that names who does it is work after all.
    if (item.kind === 'shift') continue;
    if (item.kind === 'program' && !named) {
      for (const citation of ground.citations) program.set(citation.label, citation);
      continue;
    }
    if (existing.has(key)) {
      notTaken.push({ title, reason: 'already_there', citations: ground.citations });
      continue;
    }
    const found = planned.get(key);
    const proposal = {
      kind: 'document_proposal' as const,
      dedupKey: `document:task:${key}`,
      title,
      explanation: '',
      payload: taskPayload(title, item, named, ground, state, calendar),
      citations: ground.citations,
      rank: ground.rank,
    };
    if (!found) {
      planned.set(key, proposal);
      continue;
    }
    // Found twice: the values of the source that goes first, and both sources.
    const first = proposal.rank < found.rank ? proposal : found;
    const second = first === found ? proposal : found;
    planned.set(key, {
      ...first,
      citations: mergeCitations(first.citations, second.citations),
    });
  }

  if (program.size > 0) {
    notTaken.push({
      title: `Programma (${program.size} ${program.size === 1 ? 'regel' : 'regels'})`,
      reason: 'timetable',
      citations: [...program.values()],
    });
  }
  return {
    proposals: [...planned.values()].map(({ rank: _rank, ...proposal }) => proposal),
    notTaken,
    dropped,
  };
}

function taskPayload(
  title: string,
  item: TasksAreaOutput['tasks'][number],
  /** The person the document names. */
  named: string | null,
  ground: Ground,
  state: PlanState,
  calendar: Calendar,
): TaskPayload {
  const time = item.time ? normalizeClock(item.time) : null;
  const description = [
    time && `Om ${time}.`,
    cleanBlock(item.description, 1800),
    // Who did it then needn't do it now.
    ground.earlier && named && `Vorige keer: ${named}`,
  ]
    .filter(Boolean)
    .join('\n');
  return {
    type: 'task',
    title,
    description: description || null,
    priority: item.priority,
    status: item.done && !ground.earlier ? 'done' : 'todo',
    dueDate: dueDateOf(item, time, ground, state, calendar),
    assignee: ground.earlier ? null : assigneeOf(named, item.assigneeRef, ground.text, state),
    promotion: item.promotion,
  };
}

/** A due date already past is dropped: it would only fill the board with overdue tasks. */
function dueDateOf(
  item: TasksAreaOutput['tasks'][number],
  time: string | null,
  ground: Ground,
  state: PlanState,
  calendar: Calendar,
): string | null {
  const days = item.before ? daysOf(item.before) : null;
  const before =
    days !== null && days >= 0 && days <= 366 ? addDays(calendar.eventDay, -days) : null;
  // A day the documents give goes before "8 weken ervoor": it is the more exact of the two.
  const day =
    calendar.dayOf(item.dueDate, ground) ??
    before ??
    // A time without a day is a step during the event.
    (time && !item.dueDate ? calendar.eventDay : null);
  return day && day >= state.today ? day : null;
}

const wordsOf = (text: string): string[] =>
  normalizeText(text)
    .split(/[^\p{L}\p{N}]+/u)
    .filter(Boolean);

/** A name only counts when the cited text has it: models like to fill in a member's. */
function nameIn(name: string | null, text: string): string | null {
  const named = cleanLine(name, 200);
  if (!named) return null;
  const words = new Set(wordsOf(text));
  return wordsOf(named).some((word) => words.has(word)) ? named : null;
}

/**
 * Who it is for: the member the name fits, or the name as typed. A name that fits several members
 * stays open, also when the model picked one.
 */
function assigneeOf(
  named: string | null,
  ref: string | null,
  text: string,
  state: PlanState,
): TaskPayload['assignee'] {
  const byRef = ref ? state.memberRefs.get(cleanRef(ref)) : undefined;
  const name = named ? normalizeText(named) : null;
  if (name) {
    const exact = state.members.filter((member) => normalizeText(member.name) === name);
    const fitting =
      exact.length > 0
        ? exact
        : state.members.filter((member) => normalizeText(member.name).split(' ')[0] === name);
    if (fitting.length > 1) return null;
    if (fitting.length === 1) return fitting[0]!;
  }
  // A nickname the model recognized; without a name in the text, the member's has to be there.
  const picked = state.members.find(({ userId }) => userId === byRef);
  if (picked && (named || nameIn(picked.name, text))) return picked;
  return named ? { userId: null, name: named } : null;
}
