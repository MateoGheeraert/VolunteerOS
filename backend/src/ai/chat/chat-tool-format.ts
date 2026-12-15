import { brusselsClock, brusselsDay } from '../../common/brussels-time.js';
import { budgetTotals } from '../../features/overview/overview-rules.js';
import type { BudgetEntryDto } from '../../features/budget/budget.schemas.js';
import type { TaskDto } from '../../features/tasks/tasks.schemas.js';
import { formatEuro } from '../shared/text.js';
import type { RefRegistry } from './chat-refs.js';

/**
 * What Mila's read tools hand the model: plain Dutch lines, each record under a ref. Pure, and
 * the one place that decides what of a record reaches the model. Never volunteer names or
 * contact details (§14 Rule 6), and no free text that could hold them (notes, descriptions,
 * changed values in the activity log): counts, titles and amounts.
 */

type DateLike = string | Date;

const at = (value: DateLike) => (typeof value === 'string' ? new Date(value) : value);
const dayAndTime = (value: DateLike) => `${brusselsDay(at(value))} ${brusselsClock(at(value))}`;
const lines = (rows: string[], empty: string) => (rows.length > 0 ? rows.join('\n') : empty);

export interface EditionLine {
  id: string;
  name: string;
  startsAt: DateLike;
  status: string;
}

/** The event and its previous editions, newest first; the first is the event of the chat. */
export function formatEditions(editions: readonly EditionLine[], refs: RefRegistry): string {
  return editions
    .map((edition, index) => {
      const ref = refs.add({
        type: 'event',
        id: edition.id,
        eventId: edition.id,
        label: edition.name,
      });
      const which = index === 0 ? 'dit event' : `${index} editie(s) terug`;
      return `[${ref}] ${edition.name} · ${brusselsDay(at(edition.startsAt))} · ${which}`;
    })
    .join('\n');
}

export interface EventDetails {
  id: string;
  name: string;
  eventType: string | null;
  location: string | null;
  startsAt: DateLike;
  endsAt: DateLike;
  status: string;
  expectedAttendance: number | null;
  actualAttendance: number | null;
}

export interface AudienceDetails {
  audiences: readonly string[];
  ageMin: number | null;
  ageMax: number | null;
  region: string | null;
  entryPriceCents: number | null;
  pitch: string | null;
  promotionBudgetCents: number | null;
}

const or = (value: string | number | null | undefined, empty = 'onbekend') =>
  value === null || value === undefined || value === '' ? empty : String(value);

/** The event's own fields and its Publiek. */
export function formatEvent(
  details: EventDetails,
  audience: AudienceDetails | null,
  refs: RefRegistry,
): string {
  const ref = refs.add({ type: 'event', id: details.id, eventId: details.id, label: details.name });
  const rows = [
    `[${ref}] ${details.name}`,
    `Type: ${or(details.eventType)}`,
    `Locatie: ${or(details.location)}`,
    `Van ${dayAndTime(details.startsAt)} tot ${dayAndTime(details.endsAt)}`,
    `Status: ${details.status}`,
    `Verwachte bezoekers: ${or(details.expectedAttendance)}`,
    `Werkelijke bezoekers: ${or(details.actualAttendance)}`,
  ];
  if (audience) {
    const age =
      audience.ageMin !== null || audience.ageMax !== null
        ? `${or(audience.ageMin, '?')}–${or(audience.ageMax, '?')} jaar`
        : 'onbekend';
    rows.push(
      'Publiek:',
      `Doelgroepen: ${audience.audiences.length > 0 ? audience.audiences.join(', ') : 'onbekend'}`,
      `Leeftijd: ${age}`,
      `Regio: ${or(audience.region)}`,
      `Toegang: ${audience.entryPriceCents === null ? 'onbekend' : audience.entryPriceCents === 0 ? 'gratis' : formatEuro(audience.entryPriceCents)}`,
      `Pitch: ${or(audience.pitch)}`,
      `Promotiebudget: ${audience.promotionBudgetCents === null ? 'onbekend' : formatEuro(audience.promotionBudgetCents)}`,
    );
  }
  return rows.join('\n');
}

const TASK_STATUS: Record<string, string> = {
  todo: 'te doen',
  in_progress: 'bezig',
  done: 'klaar',
};
const PRIORITY: Record<string, string> = { low: 'laag', medium: 'gemiddeld', high: 'hoog' };

export type TaskLine = Pick<
  TaskDto,
  'id' | 'title' | 'status' | 'priority' | 'dueDate' | 'assignee' | 'labelIds'
>;

/** Tasks with their state. A member is named; someone outside the team may be a volunteer. */
export function formatTasks(
  tasks: readonly TaskLine[],
  labelNames: ReadonlyMap<string, string>,
  refs: RefRegistry,
  eventId: string,
): string {
  const taskLines = lines(
    tasks.map((task) => {
      const ref = refs.add({ type: 'task', id: task.id, eventId, label: task.title });
      const who =
        task.assignee === null
          ? 'niemand toegewezen'
          : task.assignee.type === 'member'
            ? `bij ${task.assignee.name}`
            : 'bij iemand buiten het team';
      const labels = task.labelIds
        .map((id) => labelNames.get(id))
        .filter((name) => name !== undefined);
      return [
        `[${ref}] ${task.title}`,
        TASK_STATUS[task.status] ?? task.status,
        `prioriteit ${PRIORITY[task.priority] ?? task.priority}`,
        task.dueDate ? `deadline ${task.dueDate}` : 'geen deadline',
        who,
        ...(labels.length > 0 ? [`labels: ${labels.join(', ')}`] : []),
      ].join(' · ');
    }),
    'Geen taken.',
  );
  // The event's labels under refs, so she can change or remove one (card 152).
  const labelRefs = [...labelNames].map(
    ([id, name]) => `${name} [${refs.add({ type: 'label', id, eventId, label: name })}]`,
  );
  return labelRefs.length > 0
    ? `${taskLines}\nLabels van het event: ${labelRefs.join(', ')}`
    : taskLines;
}

export interface PlanningDetails {
  teams: readonly { id: string; name: string }[];
  shifts: readonly {
    id: string;
    teamId: string;
    startsAt: DateLike;
    endsAt: DateLike;
    capacity: number;
    assignedCount: number;
    confirmedCount: number;
  }[];
  /** Only counted: a volunteer's name or contact never reaches the model. */
  applications: readonly unknown[];
}

/** Teams, each shift's coverage, and how many volunteers signed up. */
export function formatPlanning(
  planning: PlanningDetails,
  refs: RefRegistry,
  eventId: string,
): string {
  const teamNames = new Map(planning.teams.map((team) => [team.id, team.name]));
  const teams = planning.teams.map((team) => {
    const ref = refs.add({ type: 'team', id: team.id, eventId, label: team.name });
    return `[${ref}] ${team.name}`;
  });
  const shifts = planning.shifts.map((shift) => {
    const team = teamNames.get(shift.teamId) ?? 'team onbekend';
    const when = `${dayAndTime(shift.startsAt)}–${brusselsClock(at(shift.endsAt))}`;
    const ref = refs.add({ type: 'shift', id: shift.id, eventId, label: `${team} ${when}` });
    return `[${ref}] ${team} · ${when} · ${shift.assignedCount} van ${shift.capacity} plaatsen ingevuld, ${shift.confirmedCount} bevestigd`;
  });
  return [
    'Teams:',
    lines(teams, 'Geen teams.'),
    'Shiften:',
    lines(shifts, 'Geen shiften.'),
    `Vrijwilligers ingeschreven: ${planning.applications.length}`,
  ].join('\n');
}

/** `notes` is accepted but never sent: free text can name people. */
export type BudgetLine = Pick<
  BudgetEntryDto,
  'id' | 'type' | 'title' | 'estimatedCents' | 'actualCents' | 'supplier' | 'notes'
>;

/** The budget lines, without their notes, and the totals. */
export function formatBudget(
  entries: readonly BudgetLine[],
  refs: RefRegistry,
  eventId: string,
): string {
  if (entries.length === 0) return 'Geen begrotingslijnen.';
  const rows = entries.map((entry) => {
    const ref = refs.add({ type: 'budget_entry', id: entry.id, eventId, label: entry.title });
    return [
      `[${ref}] ${entry.type === 'income' ? 'Inkomst' : 'Uitgave'}`,
      entry.title,
      entry.estimatedCents === null
        ? 'niet geraamd'
        : `geraamd ${formatEuro(entry.estimatedCents)}`,
      entry.actualCents === null
        ? 'nog geen werkelijk bedrag'
        : `werkelijk ${formatEuro(entry.actualCents)}`,
      ...(entry.supplier ? [`leverancier ${entry.supplier.name}`] : []),
    ].join(' · ');
  });
  const totals = budgetTotals([...entries]);
  const total = (label: string, side: { estimated: number; actual: number }) =>
    `${label}: geraamd ${formatEuro(side.estimated)}, werkelijk ${formatEuro(side.actual)}`;
  return [
    ...rows,
    total('Totaal inkomsten', totals.income),
    total('Totaal uitgaven', totals.expense),
    total('Resultaat', totals.result),
  ].join('\n');
}

export interface SupplierUse {
  supplier: { id: string; name: string; category: string | null };
  entries: readonly { id: string; title: string }[];
}

/** The suppliers the budget uses, without contact details, and for which lines. */
export function formatSuppliers(
  suppliers: readonly SupplierUse[],
  refs: RefRegistry,
  eventId: string,
): string {
  return lines(
    suppliers.map(({ supplier, entries }) => {
      const ref = refs.add({ type: 'supplier', id: supplier.id, eventId, label: supplier.name });
      const category = supplier.category ? ` (${supplier.category})` : '';
      const used = entries
        .map((entry) => {
          const line = refs.add({
            type: 'budget_entry',
            id: entry.id,
            eventId,
            label: entry.title,
          });
          return `${entry.title} [${line}]`;
        })
        .join(', ');
      return `[${ref}] ${supplier.name}${category} · gebruikt voor: ${used}`;
    }),
    'Geen leveranciers.',
  );
}

export interface PromotionDetails {
  budget: { budgetCents: number | null; spentCents: number; availableCents: number | null };
  tasks: readonly { id: string; title: string; status: string; dueDate: string | null }[];
}

/** The Promotie budget and the Promotie tasks. */
export function formatPromotion(
  promotion: PromotionDetails,
  refs: RefRegistry,
  eventId: string,
): string {
  const { budget } = promotion;
  const tasks = promotion.tasks.map((task) => {
    const ref = refs.add({ type: 'task', id: task.id, eventId, label: task.title });
    const due = task.dueDate ? `deadline ${task.dueDate}` : 'geen deadline';
    return `[${ref}] ${task.title} · ${TASK_STATUS[task.status] ?? task.status} · ${due}`;
  });
  return [
    `Promotiebudget: ${budget.budgetCents === null ? 'niet ingesteld' : formatEuro(budget.budgetCents)}`,
    `Uitgegeven aan promotie: ${formatEuro(budget.spentCents)}`,
    `Nog beschikbaar: ${budget.availableCents === null ? 'onbekend' : formatEuro(budget.availableCents)}`,
    'Promotietaken:',
    lines(tasks, 'Geen promotietaken.'),
  ].join('\n');
}

export interface FileLine {
  id: string;
  name: string;
  task: { title: string } | null;
  budgetEntry: { title: string } | null;
}

/** The event's files, by name only. */
export function formatFiles(
  files: readonly FileLine[],
  refs: RefRegistry,
  eventId: string,
): string {
  return lines(
    files.map((file) => {
      const ref = refs.add({ type: 'upload', id: file.id, eventId, label: file.name });
      const where = file.task
        ? ` · bij taak ${file.task.title}`
        : file.budgetEntry
          ? ` · bij begrotingslijn ${file.budgetEntry.title}`
          : '';
      return `[${ref}] ${file.name}${where}`;
    }),
    'Geen bestanden.',
  );
}

const ACTOR: Record<string, string> = {
  user: 'een organisator',
  volunteer: 'een vrijwilliger',
  ai: 'Mila',
  system: 'het systeem',
};

export interface ActivityLine {
  id: string;
  action: string;
  entityType: string;
  entityId: string;
  actorType: string;
  createdAt: Date;
}

/**
 * What happened, newest first: which record, when and by which kind of actor. Records with a
 * title (tasks, budget lines) are named; changed values and who exactly are left out.
 */
export function formatActivity(
  entries: readonly ActivityLine[],
  titles: ReadonlyMap<string, string>,
  refs: RefRegistry,
  eventId: string,
): string {
  return lines(
    entries.map((entry) => {
      const title = titles.get(entry.entityId);
      const what = title ? `${entry.entityType} "${title}"` : entry.entityType;
      const ref = refs.add({
        type: 'activity',
        id: entry.id,
        eventId,
        label: `${what} ${entry.action}`,
      });
      return `[${ref}] ${dayAndTime(entry.createdAt)} · ${what} · ${entry.action} · door ${ACTOR[entry.actorType] ?? entry.actorType}`;
    }),
    'Geen activiteit.',
  );
}
