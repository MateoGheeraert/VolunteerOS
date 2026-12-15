import {
  brusselsClock,
  brusselsDay,
  clockToMinutes,
  fromBrussels,
} from '../../common/brussels-time.js';
import { formatEuro, normalizeText } from '../shared/text.js';
import {
  ITEM_SPECS,
  type ChangeItemType,
  type ChangeOp,
  type ChangeValue,
  type FieldSpec,
} from './change-fields.js';

/**
 * Mila's changes to single items (docs/info.md §7.13 "Changing items"), as pure rules: what she
 * asks for becomes canonical values (change-fields.ts), a list of field changes with the old value
 * kept, and on accept the check whether the item moved on in the meantime and the patch for the
 * item's own service. MilaChangesService applies them.
 */

/** At most this many changes in one answer; above that she asks to narrow it down. */
export const MAX_CHANGES_PER_ANSWER = 20;

export type Result<T> = { ok: true; value: T } | { ok: false; error: string };
const ok = <T>(value: T): Result<T> => ({ ok: true, value });
const fail = <T>(error: string): Result<T> => ({ ok: false, error });

/** What Mila's words point to: the records of this turn, the event's labels, the members. */
export interface ResolveContext {
  /** A record a read tool returned this turn, on the event of the chat. */
  ref(ref: string): { type: string; id: string } | undefined;
  labels: readonly { id: string; name: string }[];
  members: readonly { userId: string; name: string }[];
}

/** The names the organizer reads instead of ids. */
export interface NameContext {
  nameOf(type: 'task' | 'supplier' | 'team', id: string): string | undefined;
  labelName(id: string): string | undefined;
  memberName(userId: string): string | undefined;
}

/** One field of a proposal: what it is now and what it becomes, also as the organizer reads it. */
export interface FieldChange {
  field: string;
  label: string;
  from: ChangeValue;
  to: ChangeValue;
  fromText: string;
  toText: string;
}

const DAY = /^\d{4}-\d{2}-\d{2}$/;
const DAY_TIME = /^(\d{4}-\d{2}-\d{2})[ T](\d{2}:\d{2})$/;

/** Whether a `YYYY-MM-DD` day exists: `Date.parse` rolls 31 February over to March. */
const realDay = (day: string) => {
  const at = Date.parse(`${day}T00:00:00Z`);
  return !Number.isNaN(at) && new Date(at).toISOString().slice(0, 10) === day;
};

/**
 * A number as Mila may write it in Flemish: "1.200" and "1 200" are twelve hundred, "1.200,50"
 * and "1200,50" have a decimal comma. NaN when it can't be read.
 */
export function parseFlemishNumber(raw: string): number {
  const text = raw
    .trim()
    .replace(/^€\s*/, '')
    .replace(/\s*(€|euro)$/i, '')
    .replace(/[\s\u00a0]/g, '');
  if (!/^-?[\d.,]+$/.test(text)) return Number.NaN;
  if (text.includes(',')) {
    const [whole, decimals, ...rest] = text.split(',');
    if (rest.length > 0 || !/^-?(\d{1,3}(\.\d{3})*|\d+)$/.test(whole ?? '')) return Number.NaN;
    return Number(`${(whole ?? '').replaceAll('.', '')}.${decimals ?? ''}`);
  }
  // Without a comma, dots in groups of three are thousands; one other dot is a decimal point.
  if (/^-?\d{1,3}(\.\d{3})+$/.test(text)) return Number(text.replaceAll('.', ''));
  return /^-?\d+(\.\d+)?$/.test(text) ? Number(text) : Number.NaN;
}

const isEmpty = (raw: unknown) =>
  raw === null || raw === undefined || (typeof raw === 'string' && raw.trim() === '');

/** Turns the value Mila gave for a field into its canonical form, or says why it can't. */
export function parseValue(
  spec: FieldSpec,
  raw: unknown,
  ctx: ResolveContext,
): Result<ChangeValue> {
  if (isEmpty(raw) || (Array.isArray(raw) && raw.length === 0 && spec.kind !== 'labels')) {
    return spec.clearable ? ok(spec.kind === 'labels' ? [] : null) : fail('mag niet leeg zijn');
  }
  switch (spec.kind) {
    case 'text': {
      if (typeof raw !== 'string') return fail('verwacht tekst');
      const value = raw.trim();
      return value.length > spec.max ? fail(`te lang (max ${spec.max} tekens)`) : ok(value);
    }
    case 'date': {
      if (typeof raw !== 'string' || !DAY.test(raw.trim())) return fail('verwacht JJJJ-MM-DD');
      const day = raw.trim();
      return realDay(day) ? ok(day) : fail('geen geldige dag');
    }
    case 'datetime': {
      const match = typeof raw === 'string' ? DAY_TIME.exec(raw.trim()) : null;
      if (!match) return fail('verwacht JJJJ-MM-DD UU:MM');
      const [, day, time] = match as unknown as [string, string, string];
      // fromBrussels throws on an impossible day or time, so check them first.
      if (!realDay(day) || clockToMinutes(time) === null) return fail('geen geldig tijdstip');
      const at = fromBrussels(day, time);
      return Number.isNaN(at.getTime()) ? fail('geen geldig tijdstip') : ok(at.toISOString());
    }
    case 'int': {
      const value = typeof raw === 'string' ? parseFlemishNumber(raw) : raw;
      if (typeof value !== 'number' || !Number.isInteger(value)) return fail('verwacht een getal');
      if (value < spec.min || value > spec.max) {
        return fail(`moet tussen ${spec.min} en ${spec.max} liggen`);
      }
      return ok(value);
    }
    case 'money': {
      const value = typeof raw === 'string' ? parseFlemishNumber(raw) : raw;
      if (typeof value !== 'number' || !Number.isFinite(value) || value < 0) {
        return fail('verwacht een bedrag in euro');
      }
      return ok(Math.round(value * 100));
    }
    case 'enum': {
      if (typeof raw !== 'string' || !Object.hasOwn(spec.values, raw)) {
        return fail(`kies uit ${Object.keys(spec.values).join(', ')}`);
      }
      return ok(raw);
    }
    case 'ref': {
      const record = typeof raw === 'string' ? ctx.ref(raw.trim()) : undefined;
      if (!record) return fail('onbekende ref: gebruik een ref uit je tools');
      if (record.type !== spec.to) return fail(`die ref is geen ${spec.to}`);
      return ok(record.id);
    }
    case 'labels': {
      const names = Array.isArray(raw) ? raw : [raw];
      const ids: string[] = [];
      for (const name of names) {
        if (typeof name !== 'string') return fail('verwacht labelnamen');
        // get_tasks shows labels with their ref ("Logistiek [K1]"): either one will do.
        const record = ctx.ref(name.trim());
        const label =
          record?.type === 'label'
            ? ctx.labels.find((l) => l.id === record.id)
            : ctx.labels.find((l) => normalizeText(l.name) === normalizeText(name));
        if (!label) return fail(`label "${name}" bestaat niet in dit event`);
        if (!ids.includes(label.id)) ids.push(label.id);
      }
      return ok(ids.sort());
    }
    case 'assignee': {
      if (typeof raw !== 'string') return fail('verwacht een naam');
      const name = raw.trim();
      if (name.length > 200) return fail('te lang (max 200 tekens)');
      const member = ctx.members.filter((m) => normalizeText(m.name) === normalizeText(name));
      // A member by that name gets it; anyone else is written down by name, as the form does.
      return ok(member.length === 1 ? `user:${member[0]?.userId}` : `name:${name}`);
    }
  }
}

const dayFormat = new Intl.DateTimeFormat('nl-BE', {
  weekday: 'short',
  day: 'numeric',
  month: 'short',
  year: 'numeric',
  timeZone: 'UTC',
});

/** A canonical value as the organizer reads it: "vr 19 dec 2026", "€ 1.200,00", "—". */
export function displayValue(spec: FieldSpec, value: ChangeValue, names: NameContext): string {
  if (value === null || (Array.isArray(value) && value.length === 0)) return '—';
  switch (spec.kind) {
    case 'text':
    case 'int':
      return String(value);
    case 'date':
      return dayFormat.format(new Date(`${String(value)}T00:00:00Z`));
    case 'datetime': {
      const at = new Date(String(value));
      return `${dayFormat.format(new Date(`${brusselsDay(at)}T00:00:00Z`))} ${brusselsClock(at)}`;
    }
    case 'money':
      return formatEuro(Number(value));
    case 'enum':
      return spec.values[String(value)] ?? String(value);
    case 'ref':
      return names.nameOf(spec.to, String(value)) ?? '(verwijderd)';
    case 'labels':
      return (value as string[]).map((id) => names.labelName(id) ?? '(verwijderd)').join(', ');
    case 'assignee': {
      const text = String(value);
      if (text.startsWith('user:')) return names.memberName(text.slice(5)) ?? '(onbekend lid)';
      return text.slice(5);
    }
  }
}

/** Whether two canonical values are the same; label lists in any order. */
export function sameValue(a: ChangeValue, b: ChangeValue): boolean {
  if (Array.isArray(a) && Array.isArray(b)) {
    return a.length === b.length && [...a].sort().every((v, i) => v === [...b].sort()[i]);
  }
  return a === b;
}

/**
 * The field changes of an update: each named field parsed, compared with what the item holds now
 * (`current`), and kept with that old value. Fields that wouldn't change are left out; nothing left
 * is "verandert niets".
 */
export function diffFields(
  type: ChangeItemType,
  current: Readonly<Record<string, ChangeValue>>,
  requested: Readonly<Record<string, unknown>>,
  ctx: ResolveContext,
  names: NameContext,
): Result<FieldChange[]> {
  const { fields, noun } = ITEM_SPECS[type];
  const changes: FieldChange[] = [];
  for (const [field, raw] of Object.entries(requested)) {
    const spec = fields[field];
    if (!spec) return fail(`"${field}" kun je bij een ${noun} niet aanpassen`);
    const parsed = parseValue(spec, raw, ctx);
    if (!parsed.ok) return fail(`${field}: ${parsed.error}`);
    const from = current[field] ?? null;
    if (sameValue(from, parsed.value)) continue;
    changes.push(fieldChange(field, spec, from, parsed.value, names));
  }
  return changes.length > 0 ? ok(changes) : fail('verandert niets');
}

/** The fields of a new item, each from empty; the item's required fields must be there. */
export function createFields(
  type: ChangeItemType,
  requested: Readonly<Record<string, unknown>>,
  ctx: ResolveContext,
  names: NameContext,
): Result<FieldChange[]> {
  const { fields, noun } = ITEM_SPECS[type];
  const missing = Object.entries(fields)
    .filter(([field, spec]) => spec.required && isEmpty(requested[field]))
    .map(([field]) => field);
  if (missing.length > 0) return fail(`een ${noun} heeft ${missing.join(' en ')} nodig`);
  const changes: FieldChange[] = [];
  for (const [field, raw] of Object.entries(requested)) {
    const spec = fields[field];
    if (!spec) return fail(`"${field}" bestaat niet bij een ${noun}`);
    if (isEmpty(raw)) continue;
    const parsed = parseValue(spec, raw, ctx);
    if (!parsed.ok) return fail(`${field}: ${parsed.error}`);
    changes.push(fieldChange(field, spec, null, parsed.value, names));
  }
  return ok(changes);
}

function fieldChange(
  field: string,
  spec: FieldSpec,
  from: ChangeValue,
  to: ChangeValue,
  names: NameContext,
): FieldChange {
  return {
    field,
    label: spec.label,
    from,
    to,
    fromText: displayValue(spec, from, names),
    toText: displayValue(spec, to, names),
  };
}

/**
 * The fields that moved on since Mila proposed the change: their value now differs from the one
 * she kept. Any of them closes the proposal as outdated; other fields don't matter.
 */
export function outdatedFields(
  changes: readonly Pick<FieldChange, 'field' | 'label' | 'from'>[],
  current: Readonly<Record<string, ChangeValue>>,
): string[] {
  return changes
    .filter((change) => !sameValue(change.from, current[change.field] ?? null))
    .map((change) => change.label);
}

/** Fields Mila knows by another name than the API: she gives euros, the API keeps cents. */
const ITEM_FIELD_NAMES: Readonly<Record<string, string>> = {
  estimated: 'estimatedCents',
  actual: 'actualCents',
};

/**
 * What the item's own service gets: the API's field names and values. The assignee is one of two
 * fields; setting one clears the other, as on the form.
 */
export function toPatch(
  changes: readonly Pick<FieldChange, 'field' | 'to'>[],
): Record<string, unknown> {
  const patch: Record<string, unknown> = {};
  for (const { field, to } of changes) {
    if (field === 'assignee') {
      const value = typeof to === 'string' ? to : null;
      patch.assigneeUserId = value?.startsWith('user:') ? value.slice(5) : null;
      patch.assigneeName = value?.startsWith('name:') ? value.slice(5) : null;
    } else {
      patch[ITEM_FIELD_NAMES[field] ?? field] = to;
    }
  }
  return patch;
}

/** The proposal's heading: "Tent huren: deadline, bij wie", "Shift Bar za 18:00 verwijderen". */
export function changeTitle(
  op: ChangeOp,
  type: ChangeItemType,
  itemName: string,
  changes: readonly Pick<FieldChange, 'label'>[],
): string {
  const { noun, neuter } = ITEM_SPECS[type];
  const title = (() => {
    switch (op) {
      case 'delete':
        return `${capitalize(noun)} ${itemName} verwijderen`;
      case 'create':
        return `${neuter ? 'Nieuw' : 'Nieuwe'} ${noun}: ${itemName}`;
      case 'update':
        return `${itemName}: ${changes.map((c) => c.label.toLowerCase()).join(', ')}`;
    }
  })();
  return title.length > 200 ? `${title.slice(0, 199)}…` : title;
}

const capitalize = (text: string) => text.charAt(0).toUpperCase() + text.slice(1);
