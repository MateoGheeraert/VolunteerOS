/**
 * What Mila may change from the chat (docs/info.md §7.13 "Changing items"): per kind of item, the
 * fields of its own edit form, how she gives a value, and how the organizer reads it. Pure.
 *
 * A field's value is kept in one canonical form, the same in the proposal's "from" and "to" and in
 * what the item holds now: text, a `YYYY-MM-DD` day, an ISO instant, a whole number, cents, an
 * enum value, an id, sorted label ids, or the assignee as `user:<id>` / `name:<text>`. `null` is
 * empty.
 */

export const CHANGE_ITEM_TYPES = [
  'event',
  'task',
  'budget_entry',
  'team',
  'shift',
  'supplier',
  'label',
  'upload',
] as const;
export type ChangeItemType = (typeof CHANGE_ITEM_TYPES)[number];

export const CHANGE_OPS = ['update', 'delete', 'create'] as const;
export type ChangeOp = (typeof CHANGE_OPS)[number];

export type ChangeValue = string | number | string[] | null;

export type FieldKind =
  | { kind: 'text'; max: number }
  | { kind: 'date' }
  | { kind: 'datetime' }
  | { kind: 'int'; min: number; max: number }
  | { kind: 'money' }
  | { kind: 'enum'; values: Readonly<Record<string, string>> }
  | { kind: 'ref'; to: 'task' | 'supplier' | 'team' }
  | { kind: 'labels' }
  | { kind: 'assignee' };

export type FieldSpec = FieldKind & {
  /** How the organizer reads the field's name ("Deadline"). */
  label: string;
  /** Whether it may be emptied; a field the item can't be without may not. */
  clearable: boolean;
  /** Needed to create the item. */
  required?: boolean;
};

export interface ItemSpec {
  /** The item in a sentence ("taak"). */
  noun: string;
  /** A "het" word: "nieuw label", not "nieuwe label". */
  neuter?: boolean;
  ops: readonly ChangeOp[];
  fields: Readonly<Record<string, FieldSpec>>;
}

const text = (label: string, max: number, clearable = true): FieldSpec => ({
  kind: 'text',
  max,
  label,
  clearable,
});

const TASK_STATUS = { todo: 'te doen', in_progress: 'bezig', done: 'klaar' } as const;
const PRIORITY = { low: 'laag', medium: 'normaal', high: 'hoog' } as const;
const ENTRY_TYPE = { income: 'inkomst', expense: 'uitgave' } as const;
const EVENT_TYPE = {
  market: 'markt',
  festival: 'festival',
  party: 'feest',
  quiz: 'quiz',
  meal: 'eetfestijn',
  sports: 'sport',
  camp: 'kamp',
  trip: 'uitstap',
  other: 'ander',
} as const;
const SUPPLIER_CATEGORY = {
  drinks: 'drank',
  food: 'eten',
  sound_and_light: 'licht en geluid',
  tents_and_furniture: 'tenten en meubilair',
  sanitation: 'sanitair',
  security: 'veiligheid',
  printing: 'drukwerk',
  transport: 'transport',
  rental: 'verhuur',
  other: 'ander',
} as const;
const LABEL_COLOR = {
  gray: 'grijs',
  red: 'rood',
  orange: 'oranje',
  yellow: 'geel',
  green: 'groen',
  teal: 'blauwgroen',
  blue: 'blauw',
  purple: 'paars',
} as const;

/**
 * The kinds of item and their fields. Adds of tasks, budget lines, teams and shifts go through
 * their feature's run, so those have no `create` here; events and suppliers can't be deleted in
 * the app, so not by Mila either.
 */
export const ITEM_SPECS: Readonly<Record<ChangeItemType, ItemSpec>> = {
  event: {
    noun: 'event',
    neuter: true,
    ops: ['update'],
    fields: {
      name: text('Naam', 200, false),
      eventType: { kind: 'enum', values: EVENT_TYPE, label: 'Soort', clearable: false },
      description: text('Beschrijving', 5000),
      location: text('Locatie', 500),
      startsAt: { kind: 'datetime', label: 'Begint', clearable: false },
      endsAt: { kind: 'datetime', label: 'Eindigt', clearable: false },
      setupStartsAt: { kind: 'datetime', label: 'Opbouw vanaf', clearable: true },
      teardownEndsAt: { kind: 'datetime', label: 'Afbraak tot', clearable: true },
      expectedAttendance: {
        kind: 'int',
        min: 0,
        max: 1_000_000,
        label: 'Verwachte bezoekers',
        clearable: true,
      },
      actualAttendance: {
        kind: 'int',
        min: 0,
        max: 1_000_000,
        label: 'Werkelijke bezoekers',
        clearable: true,
      },
      retrospective: text('Terugblik', 5000),
    },
  },
  task: {
    noun: 'taak',
    ops: ['update', 'delete'],
    fields: {
      title: text('Titel', 200, false),
      description: text('Beschrijving', 5000),
      status: { kind: 'enum', values: TASK_STATUS, label: 'Status', clearable: false },
      priority: { kind: 'enum', values: PRIORITY, label: 'Prioriteit', clearable: false },
      dueDate: { kind: 'date', label: 'Deadline', clearable: true },
      assignee: { kind: 'assignee', label: 'Bij wie', clearable: true },
      labelIds: { kind: 'labels', label: 'Labels', clearable: true },
    },
  },
  budget_entry: {
    noun: 'begrotingslijn',
    ops: ['update', 'delete'],
    fields: {
      type: { kind: 'enum', values: ENTRY_TYPE, label: 'Soort', clearable: false },
      title: text('Titel', 200, false),
      // In euros: toPatch hands them to the API as estimatedCents and actualCents.
      estimated: { kind: 'money', label: 'Geraamd', clearable: true },
      actual: { kind: 'money', label: 'Werkelijk', clearable: true },
      notes: text('Notities', 2000),
      taskId: { kind: 'ref', to: 'task', label: 'Taak', clearable: true },
      supplierId: { kind: 'ref', to: 'supplier', label: 'Leverancier', clearable: true },
      labelIds: { kind: 'labels', label: 'Labels', clearable: true },
    },
  },
  team: {
    noun: 'team',
    ops: ['update', 'delete'],
    fields: {
      name: text('Naam', 100, false),
      description: text('Beschrijving', 2000),
      defaultMeetingPoint: text('Verzamelpunt', 200),
    },
  },
  shift: {
    noun: 'shift',
    ops: ['update', 'delete'],
    fields: {
      teamId: { kind: 'ref', to: 'team', label: 'Team', clearable: false },
      startsAt: { kind: 'datetime', label: 'Begint', clearable: false },
      endsAt: { kind: 'datetime', label: 'Eindigt', clearable: false },
      capacity: { kind: 'int', min: 1, max: 500, label: 'Plaatsen', clearable: false },
      meetingPoint: text('Verzamelpunt', 200),
    },
  },
  supplier: {
    noun: 'leverancier',
    ops: ['update', 'create'],
    fields: {
      name: { ...text('Naam', 120, false), required: true },
      category: {
        kind: 'enum',
        values: SUPPLIER_CATEGORY,
        label: 'Categorie',
        clearable: false,
        required: true,
      },
      contactName: text('Contactpersoon', 120),
      email: text('E-mail', 320),
      phone: text('Telefoon', 40),
      website: text('Website', 200),
      notes: text('Notities', 2000),
    },
  },
  label: {
    noun: 'label',
    neuter: true,
    ops: ['update', 'delete', 'create'],
    fields: {
      name: { ...text('Naam', 50, false), required: true },
      color: {
        kind: 'enum',
        values: LABEL_COLOR,
        label: 'Kleur',
        clearable: false,
        required: true,
      },
    },
  },
  upload: {
    noun: 'bestand',
    neuter: true,
    ops: ['update', 'delete'],
    fields: { name: text('Naam', 255, false) },
  },
};

/** The fields of an item as Mila's tool description lists them. */
export function describeFields(type: ChangeItemType): string {
  const { fields } = ITEM_SPECS[type];
  return Object.entries(fields)
    .map(([name, spec]) => `${name} (${describeKind(spec)})`)
    .join(', ');
}

function describeKind(spec: FieldSpec): string {
  switch (spec.kind) {
    case 'text':
      return 'tekst';
    case 'date':
      return 'dag JJJJ-MM-DD';
    case 'datetime':
      return 'JJJJ-MM-DD UU:MM, Belgische tijd';
    case 'int':
      return 'geheel getal';
    case 'money':
      return 'bedrag in euro, bv. 1200,50';
    case 'enum':
      return Object.keys(spec.values).join('|');
    case 'ref':
      return `ref van een ${spec.to === 'task' ? 'taak' : spec.to === 'team' ? 'team' : 'leverancier'}`;
    case 'labels':
      return 'lijst van labelnamen of label-refs';
    case 'assignee':
      return 'naam van de persoon';
  }
}
