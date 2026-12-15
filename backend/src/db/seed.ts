/**
 * Fills the dev database with a known state to click through features:
 *
 *   pnpm db:seed
 *
 * - Owner:  mateogheeraert04@gmail.com / Hallo1234
 * - Member: lid@volunteeros.test       / Hallo1234
 * - Organization "Chiro Sint-Jan (seed)" with the event "Kerstmarkt 2026" (labels, tasks in every
 *   status, an overdue task, a pending assignment request, a budget with income and costs in every
 *   state: estimated only, paid, over and under budget, labelled and linked to tasks) and its
 *   previous edition (with a settled budget that has lines this year's lacks, and a task with a
 *   cost but no budget line, for Mila's budget review). Suppliers (one archived, one never used)
 *   on the budget lines of both editions. Planning for the Kerstmarkt: teams, shifts and volunteers,
 *   partly placed (some confirmed, some proposed, some still waiting), registration open; notes
 *   on the sign-ups and planning rules for Mila, and last year's planning as her history.
 * - The event overview in its three states: the Kerstmarkt in mid-preparation (an overdue task,
 *   planning partly filled), its previous edition after the event (a result and two tasks left
 *   open), and "Spaghettiavond", a brand-new draft with nothing in it yet (Mila's setup state,
 *   and her teams and shifts without history: from the staffing catalogue).
 * - Promotie (Mila's promotion plan): the Publiek of the Kerstmarkt (families and neighbours, free
 *   entry, €300 promotion budget) and of the Spaghettiavond (no budget), and last year's Promotie
 *   tasks with the late printer on their budget line.
 * - The document review (docs/info.md §7.12): "Winterfuif", created from three documents. Mila read
 *   them and waits with proposals in every section, a few things she couldn't add ("Niet
 *   overgenomen"), a spreadsheet she could only read in part and a file with a password. The files
 *   are only rows: nothing is in storage, so opening one fails.
 * - Mila's chat (docs/info.md §7.13): one conversation of the owner on the Kerstmarkt, two
 *   questions with answers that cite budget lines of this year and last year, and a request that
 *   started her budget review from the chat: its proposal block has one line open and one turned
 *   down. Then changes she proposed herself (card 152): a deadline moved (open), one closed as
 *   outdated, and a budget line to remove (open).
 *
 * Keep this in step with the features: a new feature adds its data here.
 *
 * Re-runnable: the users are kept (password, name and verification are reset), the seed
 * organization is deleted with everything in it and created again. Other organizations of the
 * users are left alone. Dates are relative to today, so the event is always a few weeks away.
 *
 * The passwords are shorter than `minPasswordLength`: they are hashed here directly, and signing
 * in does not check the length.
 */
import { randomUUID } from 'node:crypto';
import { hashPassword } from 'better-auth/crypto';
import { and, eq, inArray, or } from 'drizzle-orm';
import { drizzle } from 'drizzle-orm/node-postgres';
import { SUGGESTION_PAYLOADS, type Citation } from '../ai/ai.types.js';
import { ITEM_SPECS } from '../ai/changes/change-fields.js';
import { displayValue } from '../ai/changes/change-rules.js';
import { PROMOTION_LABEL } from '../features/promotion/promotion-rules.js';
import * as schema from './schema/index.js';
import type { Transaction } from './database.js';

const PASSWORD = 'Hallo1234';
const ORG_SLUG = 'seed-chiro-sint-jan';

const USERS = {
  owner: { name: 'Mateo Gheeraert', email: 'mateogheeraert04@gmail.com' },
  member: { name: 'Lotte Peeters', email: 'lid@volunteeros.test' },
} as const;

if (process.env.NODE_ENV === 'production') {
  console.error('Refusing to seed: NODE_ENV is production.');
  process.exit(1);
}
const connectionString = process.env.DATABASE_URL_UNPOOLED || process.env.DATABASE_URL;
if (!connectionString) {
  console.error('Set DATABASE_URL (or DATABASE_URL_UNPOOLED) in backend/.env.');
  process.exit(1);
}

const db = drizzle({ connection: { connectionString }, schema, casing: 'snake_case' });

/** A calendar day `offset` days from today, as `YYYY-MM-DD`. */
function day(offset: number): string {
  const date = new Date();
  date.setUTCDate(date.getUTCDate() + offset);
  return date.toISOString().slice(0, 10);
}

/** `offset` days from today at `hour`:00 UTC. */
function at(offset: number, hour: number): Date {
  return new Date(`${day(offset)}T${String(hour).padStart(2, '0')}:00:00Z`);
}

/** Creates the user, or resets an existing one; either way with a credential account. */
async function upsertUser(tx: Transaction, { name, email }: { name: string; email: string }) {
  const password = await hashPassword(PASSWORD);
  const [existing] = await tx
    .select({ id: schema.user.id })
    .from(schema.user)
    .where(eq(schema.user.email, email));

  const id = existing?.id ?? randomUUID();
  if (existing) {
    await tx.update(schema.user).set({ name, emailVerified: true }).where(eq(schema.user.id, id));
  } else {
    await tx.insert(schema.user).values({ id, name, email, emailVerified: true });
  }

  const credential = and(
    eq(schema.account.userId, id),
    eq(schema.account.providerId, 'credential'),
  );
  const [account] = await tx
    .select({ id: schema.account.id })
    .from(schema.account)
    .where(credential);
  if (account) {
    await tx.update(schema.account).set({ password }).where(eq(schema.account.id, account.id));
  } else {
    await tx.insert(schema.account).values({
      id: randomUUID(),
      accountId: id,
      providerId: 'credential',
      userId: id,
      password,
    });
  }
  // Old sessions may point at the seed organization deleted below: sign in again after seeding.
  await tx.delete(schema.session).where(eq(schema.session.userId, id));
  return id;
}

/** Deletes the seed organization; its members, events, tasks and labels cascade. */
async function deleteSeedOrganization(tx: Transaction) {
  const [org] = await tx
    .select({ id: schema.organization.id })
    .from(schema.organization)
    .where(eq(schema.organization.slug, ORG_SLUG));
  if (!org) return;

  const events = await tx
    .select({ id: schema.event.id })
    .from(schema.event)
    .where(eq(schema.event.organizationId, org.id));
  const eventIds = events.map((e) => e.id);

  // History and email log don't cascade (they outlive what they describe), so clear them first.
  for (const table of [schema.activityLog, schema.emailDelivery]) {
    await tx
      .delete(table)
      .where(
        eventIds.length > 0
          ? or(eq(table.organizationId, org.id), inArray(table.eventId, eventIds))
          : eq(table.organizationId, org.id),
      );
  }
  await tx.delete(schema.organization).where(eq(schema.organization.id, org.id));
}

async function seed(tx: Transaction) {
  await deleteSeedOrganization(tx);
  const ownerId = await upsertUser(tx, USERS.owner);
  const memberId = await upsertUser(tx, USERS.member);

  const organizationId = randomUUID();
  await tx.insert(schema.organization).values({
    id: organizationId,
    name: 'Chiro Sint-Jan (seed)',
    slug: ORG_SLUG,
    createdAt: new Date(),
    category: 'youth_movement',
    legalForm: 'de_facto_association',
    description: 'Testorganisatie uit pnpm db:seed.',
    foundingYear: 1962,
    street: 'Kerkstraat',
    houseNumber: '12',
    postalCode: '9000',
    city: 'Gent',
    country: 'BE',
  });

  // An old join date: a new login starts in the user's oldest organization, so this makes the
  // seed organization the active one even when the user has others.
  const joinedAt = new Date('2000-01-01T00:00:00Z');
  await tx.insert(schema.member).values([
    { id: randomUUID(), organizationId, userId: ownerId, role: 'owner', createdAt: joinedAt },
    { id: randomUUID(), organizationId, userId: memberId, role: 'member', createdAt: joinedAt },
  ]);

  const startsAt = at(24, 13); // 14:00 in Brussels (winter time)
  const year = startsAt.getUTCFullYear();

  const [previous] = await tx
    .insert(schema.event)
    .values({
      organizationId,
      name: `Kerstmarkt ${year - 1}`,
      eventType: 'market',
      description: 'Kerstmarkt op het kerkplein met kraampjes, glühwein en een kerstman.',
      location: 'Kerkplein, Gent',
      startsAt: at(24 - 365, 13),
      endsAt: at(24 - 365, 22),
      setupStartsAt: at(24 - 365, 8),
      teardownEndsAt: at(24 - 365, 23),
      status: 'completed',
      expectedAttendance: 600,
      actualAttendance: 720,
      retrospective:
        'Glühwein was om 19u op: dubbele voorraad bestellen. Kassa had te weinig wisselgeld. ' +
        'Opbouw startte te laat, volgend jaar de tenten de avond ervoor zetten.',
    })
    .returning({ id: schema.event.id });

  const [kerstmarkt] = await tx
    .insert(schema.event)
    .values({
      organizationId,
      name: `Kerstmarkt ${year}`,
      eventType: 'market',
      description: 'Kerstmarkt op het kerkplein met kraampjes, glühwein en een kerstman.',
      location: 'Kerkplein, Gent',
      startsAt,
      endsAt: at(24, 22),
      status: 'published',
      previousEditionId: previous!.id,
      expectedAttendance: 800,
      // Made two months ago, so the countdown shows how much of the run-up is behind us.
      createdAt: at(-60, 9),
      // The tents go up the evening before (last year's lesson).
      setupStartsAt: at(23, 17),
      teardownEndsAt: at(24, 23),
      shiftsPerVolunteer: 1,
      publicSlug: `kerstmarkt-${year}-seed`,
      registrationOpen: true,
      registrationDeadline: at(17, 22),
    })
    .returning({ id: schema.event.id });
  const eventId = kerstmarkt!.id;

  const labels = await tx
    .insert(schema.label)
    .values([
      { eventId, name: 'Bar', color: 'orange' },
      { eventId, name: 'Kassa', color: 'green' },
      { eventId, name: 'Opbouw', color: 'blue' },
      { eventId, ...PROMOTION_LABEL },
    ])
    .returning({ id: schema.label.id, name: schema.label.name });
  const label = (name: string) => labels.find((l) => l.name === name)!.id;

  type SeedTask = Omit<typeof schema.task.$inferInsert, 'eventId' | 'createdByUserId'> & {
    labels: string[];
  };
  const tasks: SeedTask[] = [
    {
      title: 'Glühwein en drank bestellen',
      description: 'Dubbele voorraad glühwein t.o.v. vorig jaar (was om 19u op).',
      status: 'in_progress',
      priority: 'high',
      dueDate: day(7),
      assigneeUserId: ownerId,
      labels: ['Bar'],
    },
    {
      title: 'Affiches ophangen in de buurt',
      status: 'todo',
      priority: 'medium',
      dueDate: day(-2), // overdue
      assigneeUserId: memberId,
      labels: ['Promotie'],
    },
    {
      title: 'Facebook-evenement aanmaken',
      status: 'done',
      priority: 'low',
      dueDate: day(-10),
      assigneeUserId: memberId,
      labels: ['Promotie'],
    },
    {
      title: 'Wisselgeld ophalen bij de bank',
      description: 'Minstens €300 in muntjes en briefjes van €5.',
      status: 'todo',
      priority: 'high',
      dueDate: day(22),
      labels: ['Kassa'],
    },
    {
      title: 'Tenten opzetten',
      description: 'De avond voordien, zie retrospectief van vorig jaar.',
      status: 'todo',
      priority: 'medium',
      dueDate: day(23),
      labels: ['Opbouw'],
    },
    {
      title: 'Kerstman regelen',
      status: 'in_progress',
      priority: 'medium',
      dueDate: day(14),
      assigneeName: 'Nonkel Jos',
      labels: [],
    },
    {
      title: 'Vergunning aanvragen bij de stad',
      status: 'done',
      priority: 'high',
      dueDate: day(-20),
      assigneeUserId: ownerId,
      labels: [],
    },
    {
      title: 'Kraampjes verdelen onder de standhouders',
      status: 'todo',
      priority: 'low',
      labels: ['Opbouw', 'Kassa'],
    },
    // A cost without a budget line yet: Mila's budget review picks it up.
    {
      title: 'Springkasteel reserveren voor de kinderen',
      status: 'todo',
      priority: 'low',
      dueDate: day(10),
      labels: [],
    },
  ];

  const inserted = await tx
    .insert(schema.task)
    .values(tasks.map(({ labels: _labels, ...t }) => ({ ...t, eventId, createdByUserId: ownerId })))
    .returning({ id: schema.task.id, title: schema.task.title });
  const taskId = (title: string) => inserted.find((t) => t.title === title)!.id;

  const links = tasks.flatMap((t) => t.labels.map((name) => ({ title: t.title, name })));
  await tx
    .insert(schema.taskLabelLink)
    .values(links.map(({ title, name }) => ({ taskId: taskId(title), labelId: label(name) })));

  // The member asked for an unassigned task: something for the owner to approve or decline.
  await tx
    .insert(schema.taskAssignmentRequest)
    .values({ taskId: taskId('Tenten opzetten'), userId: memberId });

  // The budget shares the event's labels; two more that only budget lines use.
  const budgetLabels = await tx
    .insert(schema.label)
    .values([
      { eventId, name: 'Sponsoring', color: 'teal' },
      { eventId, name: 'Huur', color: 'yellow' },
    ])
    .returning({ id: schema.label.id, name: schema.label.name });
  const anyLabel = (name: string) => [...labels, ...budgetLabels].find((l) => l.name === name)!.id;

  const supplierId = await insertSuppliers(tx, organizationId, ownerId);

  await insertBudget(tx, eventId, ownerId, anyLabel, taskId, supplierId, [
    // Income: some still estimated only, some already in.
    {
      type: 'income',
      title: 'Standgeld kraampjes',
      estimated: 180000,
      actual: 165000,
      labels: ['Kassa'],
      task: 'Kraampjes verdelen onder de standhouders',
    },
    {
      type: 'income',
      title: 'Verkoop glühwein en drank',
      estimated: 320000,
      actual: null,
      labels: ['Bar'],
    },
    {
      type: 'income',
      title: 'Sponsoring bakkerij Van Damme',
      estimated: 25000,
      actual: 25000,
      labels: ['Sponsoring'],
      supplier: 'Bakkerij Van Damme',
      notes: 'Logo op de affiche in ruil.',
    },
    {
      type: 'income',
      title: 'Subsidie stad Gent',
      estimated: 50000,
      actual: null,
      labels: ['Sponsoring'],
    },
    { type: 'income', title: 'Tombola', estimated: null, actual: 31250, labels: ['Kassa'] },
    // Expenses: one over budget, one under, one not paid yet.
    {
      type: 'expense',
      title: 'Glühwein en drank',
      estimated: 145000,
      actual: 138765,
      labels: ['Bar'],
      supplier: 'Drankenhandel Peeters',
      task: 'Glühwein en drank bestellen',
      notes: 'Dubbele voorraad t.o.v. vorig jaar.',
    },
    {
      type: 'expense',
      title: 'Tenten huren',
      estimated: 90000,
      actual: null,
      labels: ['Huur', 'Opbouw'],
      supplier: 'Tentenverhuur Ardenne',
      task: 'Tenten opzetten',
    },
    {
      type: 'expense',
      title: 'Affiches drukken',
      estimated: 12000,
      actual: 13420,
      labels: ['Promotie'],
      supplier: 'Drukkerij Vanden Broele',
      task: 'Affiches ophangen in de buurt',
    },
    {
      type: 'expense',
      title: 'Kerstmanpak huren',
      estimated: 4500,
      actual: null,
      labels: ['Huur'],
      supplier: 'Feestkledij Lieve',
      task: 'Kerstman regelen',
    },
    {
      type: 'expense',
      title: 'Vergunning stad',
      estimated: 7500,
      actual: 7500,
      labels: [],
      task: 'Vergunning aanvragen bij de stad',
    },
    {
      type: 'expense',
      title: 'Verlichting en elektriciteit',
      estimated: 18000,
      actual: null,
      labels: ['Opbouw'],
      supplier: 'Klank & Licht Decock',
    },
  ]);

  await insertPlanning(tx, organizationId, eventId, previous!.id, ownerId);

  // Last year's tasks: all done but two that were forgotten, for the overview's wrap-up. The
  // Promotie ones are the history Mila's promotion plan learns from.
  const previousTasks = await tx
    .insert(schema.task)
    .values([
      {
        eventId: previous!.id,
        title: 'Glühwein bestellen',
        status: 'done',
        priority: 'high',
        assigneeUserId: ownerId,
        createdByUserId: ownerId,
      },
      {
        eventId: previous!.id,
        title: 'Bedankkaartje naar de sponsors sturen',
        status: 'todo',
        priority: 'low',
        assigneeUserId: memberId,
        createdByUserId: ownerId,
      },
      {
        eventId: previous!.id,
        title: 'Affiches ophangen in de buurt',
        description: 'Bakker, apotheek, cafés en de school.',
        status: 'done',
        priority: 'medium',
        dueDate: day(24 - 365 - 12),
        assigneeUserId: memberId,
        createdByUserId: ownerId,
      },
      {
        eventId: previous!.id,
        title: 'Facebook-evenement aanmaken',
        status: 'done',
        priority: 'low',
        dueDate: day(24 - 365 - 35),
        assigneeUserId: memberId,
        createdByUserId: ownerId,
      },
      {
        eventId: previous!.id,
        title: 'Flyers meegeven via de lagere school',
        status: 'todo',
        priority: 'low',
        dueDate: day(24 - 365 - 21),
        createdByUserId: ownerId,
      },
    ])
    .returning({ id: schema.task.id, title: schema.task.title });
  const previousTaskId = (title: string) => previousTasks.find((t) => t.title === title)?.id;

  // The Kerstmarkt's Publiek: families and neighbours, free entry, €300 for promotion.
  await tx.insert(schema.eventAudience).values({
    eventId,
    audiences: ['families', 'young_families', 'neighbours'],
    description: 'Gezinnen met kinderen uit de wijk en buren rond het kerkplein.',
    region: 'Gent (Sint-Amandsberg)',
    entryPriceCents: 0,
    pitch:
      'Twintig kraampjes met ambachten, warme glühwein en chocomelk, en om 16u komt de kerstman ' +
      'met zijn slee langs voor de kinderen.',
    promotionBudgetCents: 30000,
  });

  // A brand-new event: no tasks, planning or budget yet. The overview's empty states (and Mila
  // offering to set up the tasks).
  const [spaghettiavond] = await tx
    .insert(schema.event)
    .values({
      organizationId,
      name: `Spaghettiavond ${year + 1}`,
      eventType: 'meal',
      location: 'Parochiezaal Sint-Jan, Gent',
      startsAt: at(75, 17),
      endsAt: at(75, 22),
      // The hall is free from the afternoon: room for Mila to suggest setup and teardown shifts.
      setupStartsAt: at(75, 13),
      teardownEndsAt: at(75, 23),
      status: 'draft',
      expectedAttendance: 250,
    })
    .returning({ id: schema.event.id });
  // Its Publiek is filled in, without a promotion budget: Mila keeps the plan free or cheap.
  await tx.insert(schema.eventAudience).values({
    eventId: spaghettiavond!.id,
    audiences: ['families', 'neighbours', 'associations'],
    description: 'Ouders van de leden, oud-leiding en de buurt.',
    ageMin: 0,
    ageMax: 99,
    region: 'Gent',
    entryPriceCents: 1500,
    pitch: 'Spaghetti à volonté, ook vegetarisch, en een dessertbuffet gemaakt door de leiding.',
  });

  // Last year's budget, settled: every line has its actual amount.
  const previousLabels = await tx
    .insert(schema.label)
    .values([
      { eventId: previous!.id, name: 'Bar', color: 'orange' },
      { eventId: previous!.id, name: 'Kassa', color: 'green' },
      { eventId: previous!.id, name: 'Huur', color: 'yellow' },
      { eventId: previous!.id, ...PROMOTION_LABEL },
    ])
    .returning({ id: schema.label.id, name: schema.label.name });
  const previousLabel = (name: string) => previousLabels.find((l) => l.name === name)!.id;
  await tx
    .insert(schema.taskLabelLink)
    .values(
      [
        'Affiches ophangen in de buurt',
        'Facebook-evenement aanmaken',
        'Flyers meegeven via de lagere school',
      ].map((title) => ({ taskId: previousTaskId(title)!, labelId: previousLabel('Promotie') })),
    );
  await insertBudget(tx, previous!.id, ownerId, previousLabel, previousTaskId, supplierId, [
    {
      type: 'income',
      title: 'Standgeld kraampjes',
      estimated: 150000,
      actual: 157500,
      labels: ['Kassa'],
    },
    {
      type: 'income',
      title: 'Verkoop glühwein en drank',
      estimated: 250000,
      actual: 212040,
      labels: ['Bar'],
      notes: 'Om 19u uitverkocht.',
    },
    {
      type: 'expense',
      title: 'Glühwein en drank',
      estimated: 80000,
      actual: 78230,
      labels: ['Bar'],
      supplier: 'Drankenhandel Peeters',
    },
    {
      type: 'expense',
      title: 'Tenten huren',
      estimated: 85000,
      actual: 85000,
      labels: ['Huur'],
      supplier: 'Tentenverhuur Ardenne',
    },
    {
      type: 'expense',
      title: 'Affiches drukken',
      estimated: 10000,
      actual: 11980,
      labels: ['Promotie'],
      supplier: 'Drukkerij De Kopie',
      task: 'Affiches ophangen in de buurt',
      notes: 'Te laat geleverd: dit jaar een andere drukker.',
    },
    // This year's budget has these under another name, or not yet: what Mila's budget review
    // compares (the permit is "Vergunning stad" this year; the other three are missing).
    {
      type: 'expense',
      title: 'Toelating evenement gemeente',
      estimated: 7500,
      actual: 7500,
      labels: [],
    },
    {
      type: 'expense',
      title: 'Verzekering BA organisator',
      estimated: 18500,
      actual: 18500,
      labels: [],
      notes: 'Eéndagspolis via de verzekeraar van de Chiro.',
    },
    {
      type: 'expense',
      title: 'Afvalcontainer',
      estimated: 12000,
      actual: 14350,
      labels: [],
    },
    {
      type: 'expense',
      title: 'Unisono kerstmuziek',
      estimated: 15000,
      actual: 16280,
      labels: [],
      notes: 'Achtergrondmuziek op het plein.',
    },
  ]);
  await insertDocumentReview(tx, organizationId, ownerId, supplierId, year);
  await insertMilaConversation(tx, organizationId, eventId, previous!.id, ownerId);
}

/**
 * Mila's chat (docs/info.md §7.13): the owner asked her about last year's waste container and this
 * year's stall fees on the Kerstmarkt, and her answers cite the budget lines of both editions. A
 * question needed more steps than a turn has, so its answer failed with `step_limit`. Last, the
 * owner asked her to check the budget: she started the budget review (card 149), whose proposals
 * show under her answer, one still open and one turned down.
 */
async function insertMilaConversation(
  tx: Transaction,
  organizationId: string,
  eventId: string,
  previousId: string,
  userId: string,
) {
  const line = async (onEvent: string, title: string) => {
    const [row] = await tx
      .select({ id: schema.budgetEntry.id })
      .from(schema.budgetEntry)
      .where(and(eq(schema.budgetEntry.eventId, onEvent), eq(schema.budgetEntry.title, title)));
    return { type: 'budget_entry' as const, id: row!.id, eventId: onEvent, label: title };
  };
  const container = { ref: 'B1', ...(await line(previousId, 'Afvalcontainer')) };
  const stalls = { ref: 'B2', ...(await line(eventId, 'Standgeld kraampjes')) };

  const [conversation] = await tx
    .insert(schema.milaConversation)
    .values({
      organizationId,
      eventId,
      userId,
      title: 'Wat kostte de afvalcontainer vorig jaar?',
      createdAt: at(-2, 20),
      updatedAt: at(-1, 9),
    })
    .returning({ id: schema.milaConversation.id });
  const message = { conversationId: conversation!.id, organizationId };
  await tx.insert(schema.milaMessage).values([
    {
      ...message,
      role: 'user',
      content: 'Wat kostte de afvalcontainer vorig jaar?',
      status: 'done',
      createdAt: at(-2, 20),
    },
    {
      ...message,
      role: 'assistant',
      content:
        'Vorig jaar was de afvalcontainer geraamd op € 120,00, maar hij kostte € 143,50 [B1]. Dit jaar staat hij nog niet in de begroting: voeg hem best toe, met wat marge.',
      sources: [container],
      status: 'done',
      model: 'openai:gpt-5.4',
      createdAt: at(-2, 20),
    },
    {
      ...message,
      role: 'user',
      content: 'En hoeveel standgeld rekenen we dit jaar?',
      status: 'done',
      createdAt: at(-2, 21),
    },
    {
      ...message,
      role: 'assistant',
      content: 'Je rekent dit jaar op € 1.800,00 standgeld van de kraampjes [B2].',
      sources: [stalls],
      status: 'done',
      model: 'openai:gpt-5.4',
      createdAt: at(-2, 21),
    },
    {
      ...message,
      role: 'user',
      content: 'Vergelijk alle taken van de laatste vijf edities met die van dit jaar.',
      status: 'done',
      createdAt: at(-1, 9),
    },
    {
      ...message,
      role: 'assistant',
      content: '',
      status: 'failed',
      failureReason: 'step_limit',
      createdAt: at(-1, 9),
    },
    {
      ...message,
      role: 'user',
      content: 'Kijk mijn begroting eens na, let vooral op het afval.',
      status: 'done',
      createdAt: at(-1, 10),
    },
  ]);
  const [started] = await tx
    .insert(schema.milaMessage)
    .values({
      ...message,
      role: 'assistant',
      content: 'Ik kijk je begroting na, met extra aandacht voor het afval.',
      status: 'done',
      model: 'openai:gpt-5.4',
      createdAt: at(-1, 10),
    })
    .returning();

  const instruction = 'Let vooral op het afval.';
  const [run] = await tx
    .insert(schema.aiRun)
    .values({
      organizationId,
      eventId,
      feature: 'budget_review',
      trigger: 'on_demand',
      status: 'succeeded',
      requestedByUserId: userId,
      instruction,
      promptVersion: 'budget-review@4+request',
      model: 'openai:gpt-5.4-mini',
      // What the block shows under "Niet voorgesteld".
      dropped: [{ title: 'Containerhuur', reason: 'exists' }],
      startedAt: at(-1, 10),
      finishedAt: at(-1, 10),
    })
    .returning({ id: schema.aiRun.id });
  await tx
    .insert(schema.milaMessageRun)
    .values({ messageId: started!.id, runId: run!.id, organizationId, createdAt: at(-1, 10) });

  const insurance = await line(previousId, 'Verzekering BA organisator');
  const request: Citation = { type: 'request', id: eventId, label: instruction };
  const fromLastYear = (title: string, actualCents: number) => ({
    type: 'expense' as const,
    title,
    origin: 'previous_edition' as const,
    estimate: {
      basis: 'previous_edition' as const,
      cents: actualCents,
      source: { eventName: 'Kerstmarkt 2025', title, actualCents, attendance: null },
      targetAttendance: null,
      scaled: false,
    },
    labelIds: [],
    supplier: null,
    task: null,
  });
  const base = { organizationId, eventId, runId: run!.id, kind: 'budget_line' as const };
  await tx.insert(schema.aiSuggestion).values([
    {
      ...base,
      dedupKey: 'budget_line:afvalcontainer',
      title: 'Afvalcontainer',
      explanation:
        'Vorig jaar kostte de afvalcontainer € 143,50, meer dan geraamd. Hij staat nog niet in je begroting.',
      payload: SUGGESTION_PAYLOADS.budget_line.parse(fromLastYear('Afvalcontainer', 14350)),
      citations: [{ type: 'budget_entry', id: container.id, label: container.label }, request],
      createdAt: at(-1, 10),
    },
    {
      ...base,
      dedupKey: 'budget_line:verzekering ba organisator',
      status: 'rejected',
      title: 'Verzekering BA organisator',
      explanation: 'Vorig jaar betaalden jullie € 185,00 voor een eendagspolis.',
      payload: SUGGESTION_PAYLOADS.budget_line.parse(
        fromLastYear('Verzekering BA organisator', 18500),
      ),
      citations: [{ type: 'budget_entry', id: insurance.id, label: insurance.label }],
      resolvedAt: at(-1, 11),
      resolvedByUserId: userId,
      createdAt: at(-1, 10),
    },
  ]);

  // Card 152: she proposed changes herself. A deadline moved (open), a deadline the owner had
  // changed by hand since (closed as outdated), and a budget line to remove (open, in red).
  await tx.insert(schema.milaMessage).values({
    ...message,
    role: 'user',
    content:
      'Verschuif de deadline van de kerstman met een week, en schrap de lijn voor het kerstmanpak.',
    status: 'done',
    createdAt: at(-1, 12),
  });
  const [changed] = await tx
    .insert(schema.milaMessage)
    .values({
      ...message,
      role: 'assistant',
      content:
        'Ik zette twee wijzigingen klaar: de deadline van de kerstman en het schrappen van de lijn.',
      status: 'done',
      model: 'openai:gpt-5.4',
      createdAt: at(-1, 12),
    })
    .returning();
  const [holder] = await tx
    .insert(schema.aiRun)
    .values({
      organizationId,
      eventId,
      feature: 'mila_chat',
      trigger: 'on_demand',
      status: 'succeeded',
      requestedByUserId: userId,
      startedAt: at(-1, 12),
      finishedAt: at(-1, 12),
    })
    .returning({ id: schema.aiRun.id });
  await tx
    .insert(schema.milaMessageRun)
    .values({ messageId: changed!.id, runId: holder!.id, organizationId, createdAt: at(-1, 12) });

  const taskTitled = async (title: string) => {
    const [row] = await tx
      .select({ id: schema.task.id, dueDate: schema.task.dueDate })
      .from(schema.task)
      .where(and(eq(schema.task.eventId, eventId), eq(schema.task.title, title)));
    return row!;
  };
  const santa = await taskTitled('Kerstman regelen');
  const permit = await taskTitled('Vergunning aanvragen bij de stad');
  const noNames = {
    nameOf: () => undefined,
    labelName: () => undefined,
    memberName: () => undefined,
  };
  const deadline = (from: string | null, to: string) => ({
    field: 'dueDate',
    label: 'Deadline',
    from,
    to,
    fromText: displayValue(ITEM_SPECS.task.fields.dueDate!, from, noNames),
    toText: displayValue(ITEM_SPECS.task.fields.dueDate!, to, noNames),
  });
  const weekLater = (date: string | null) =>
    new Date(Date.parse(`${date ?? day(14)}T00:00:00Z`) + 7 * 86_400_000)
      .toISOString()
      .slice(0, 10);
  const castle = await line(eventId, 'Kerstmanpak huren');
  const change = { organizationId, eventId, runId: holder!.id, kind: 'item_change' as const };
  await tx.insert(schema.aiSuggestion).values([
    {
      ...change,
      dedupKey: 'change:seed-santa',
      title: 'Kerstman regelen: deadline',
      explanation: 'Je vroeg om de deadline een week later te leggen.',
      payload: SUGGESTION_PAYLOADS.item_change.parse({
        op: 'update',
        itemType: 'task',
        itemId: santa.id,
        itemName: 'Kerstman regelen',
        changes: [deadline(santa.dueDate, weekLater(santa.dueDate))],
        notes: [],
      }),
      citations: [{ type: 'task', id: santa.id, label: 'Kerstman regelen' }],
      createdAt: at(-1, 12),
    },
    {
      ...change,
      dedupKey: 'change:seed-permit',
      status: 'dismissed_stale',
      title: 'Vergunning aanvragen bij de stad: deadline',
      explanation: 'De deadline was verstreken.',
      payload: SUGGESTION_PAYLOADS.item_change.parse({
        op: 'update',
        itemType: 'task',
        itemId: permit.id,
        itemName: 'Vergunning aanvragen bij de stad',
        changes: [deadline('2026-01-01', weekLater(permit.dueDate))],
        notes: [],
        outdated: ['Deadline'],
      }),
      citations: [{ type: 'task', id: permit.id, label: 'Vergunning aanvragen bij de stad' }],
      resolvedAt: at(-1, 13),
      createdAt: at(-1, 12),
    },
    {
      ...change,
      dedupKey: 'change:seed-castle',
      title: 'Begrotingslijn Kerstmanpak huren verwijderen',
      explanation: 'Je vroeg om de lijn voor het kerstmanpak te schrappen.',
      payload: SUGGESTION_PAYLOADS.item_change.parse({
        op: 'delete',
        itemType: 'budget_entry',
        itemId: castle.id,
        itemName: 'Kerstmanpak huren',
        changes: [],
        notes: [],
      }),
      citations: [{ type: 'budget_entry', id: castle.id, label: 'Kerstmanpak huren' }],
      createdAt: at(-1, 12),
    },
  ]);
}

/**
 * The Kerstmarkt's volunteers: three teams with shifts (setup the evening before, bar and cash
 * desk on the day), and volunteers who signed up. Some are placed and confirmed, some only
 * proposed, a few still wait for a shift: the planning card shows it partly filled.
 *
 * For Mila (docs/info.md §7.7.1): last year's planning (with an "Afbraak" team this year lacks,
 * and a late bar of 4 for 720 visitors), notes on this year's sign-ups that read as rules ("pas
 * vanaf 17u", "graag samen met Arthur"), two volunteers called Jan for the "which one?" question,
 * and a few rules the organizer already gave. Open places are left for "Laat Mila verdelen",
 * some of them for a gap nobody can fill.
 */
async function insertPlanning(
  tx: Transaction,
  organizationId: string,
  eventId: string,
  previousEventId: string,
  assignedByUserId: string,
) {
  const teams = await tx
    .insert(schema.team)
    .values([
      { eventId, name: 'Bar', defaultMeetingPoint: 'Achter de toog' },
      { eventId, name: 'Kassa', defaultMeetingPoint: 'Kassahokje aan de ingang' },
      { eventId, name: 'Opbouw', defaultMeetingPoint: 'Kerkplein' },
    ])
    .returning({ id: schema.team.id, name: schema.team.name });
  const teamId = (name: string) => teams.find((t) => t.name === name)!.id;

  const shiftSpecs = [
    { key: 'opbouw', team: 'Opbouw', startsAt: at(23, 17), endsAt: at(23, 20), capacity: 6 },
    { key: 'bar-early', team: 'Bar', startsAt: at(24, 13), endsAt: at(24, 17), capacity: 4 },
    { key: 'bar-late', team: 'Bar', startsAt: at(24, 17), endsAt: at(24, 22), capacity: 4 },
    { key: 'kassa-early', team: 'Kassa', startsAt: at(24, 13), endsAt: at(24, 17), capacity: 2 },
    { key: 'kassa-late', team: 'Kassa', startsAt: at(24, 17), endsAt: at(24, 22), capacity: 2 },
  ];
  const shifts = await tx
    .insert(schema.shift)
    .values(
      shiftSpecs.map(({ team, startsAt, endsAt, capacity }) => ({
        eventId,
        teamId: teamId(team),
        meetingPoint: null,
        startsAt,
        endsAt,
        capacity,
      })),
    )
    .returning({ id: schema.shift.id });
  const shiftId = (key: string) => shifts[shiftSpecs.findIndex((spec) => spec.key === key)]!.id;

  // [name, available shifts, preferred team, placed on (shift, status), note]
  type Person = [
    string,
    string[],
    string | null,
    [string, 'proposed' | 'confirmed'] | null,
    string | null,
  ];
  const people: Person[] = [
    [
      'Emma Claes',
      ['bar-early', 'bar-late'],
      'Bar',
      ['bar-early', 'confirmed'],
      'Mag ik weer aan de toog? Vorig jaar was super!',
    ],
    ['Noah Wouters', ['bar-late'], 'Bar', ['bar-late', 'confirmed'], null],
    ['Louise Jacobs', ['kassa-early', 'kassa-late'], 'Kassa', ['kassa-early', 'confirmed'], null],
    ['Arthur Maes', ['opbouw'], 'Opbouw', ['opbouw', 'confirmed'], null],
    ['Marie Mertens', ['opbouw', 'bar-early'], null, ['opbouw', 'confirmed'], null],
    [
      'Jules Willems',
      ['bar-early', 'kassa-early'],
      'Bar',
      ['bar-early', 'proposed'],
      'Eerste keer dat ik help, ik ben benieuwd!',
    ],
    ['Olivia Goossens', ['kassa-late'], 'Kassa', ['kassa-late', 'proposed'], null],
    ['Lucas Dubois', ['opbouw'], 'Opbouw', ['opbouw', 'proposed'], null],
    ['Elena Hermans', ['bar-late', 'kassa-late'], null, ['bar-late', 'proposed'], null],
    [
      'Victor Lambert',
      ['bar-early', 'bar-late'],
      'Bar',
      null,
      'Ik werk overdag, ik kan pas vanaf 17u.',
    ],
    [
      'Nora De Smet',
      ['opbouw'],
      'Opbouw',
      null,
      'Graag samen met Arthur, we rijden samen naar het kerkplein.',
    ],
    ['Finn Aerts', ['kassa-early'], 'Kassa', null, 'Ik moet om 17u weg voor een verjaardagsfeest.'],
    [
      'Pieter Janssens',
      ['opbouw', 'bar-late'],
      null,
      null,
      'Ik help graag bij de opbouw, sleuren is mijn ding.',
    ],
    [
      'Sara Peeters',
      ['bar-late', 'kassa-late'],
      null,
      null,
      'Zet me aub niet aan de kassa, ik ben slecht met wisselgeld.',
    ],
    ['Jan Peeters', ['bar-late', 'kassa-late'], null, null, null],
    ['Jan De Wit', ['opbouw', 'bar-early'], null, null, null],
  ];
  const volunteerIds = new Map<string, string>();
  for (const [name, available, preferred, placement, notes] of people) {
    const [volunteer] = await tx
      .insert(schema.volunteer)
      .values({
        organizationId,
        name,
        email: `${name.toLowerCase().replaceAll(' ', '.')}@voorbeeld.test`,
      })
      .returning({ id: schema.volunteer.id });
    volunteerIds.set(name, volunteer!.id);
    const [application] = await tx
      .insert(schema.volunteerApplication)
      .values({
        eventId,
        volunteerId: volunteer!.id,
        source: 'public',
        availableShiftIds: available.map(shiftId),
        preferredTeamId: preferred ? teamId(preferred) : null,
        notes,
        consentedAt: at(-20, 10),
      })
      .returning({ id: schema.volunteerApplication.id });
    if (placement) {
      await tx.insert(schema.assignment).values({
        applicationId: application!.id,
        shiftId: shiftId(placement[0]),
        status: placement[1],
        assignedByUserId,
      });
    }
  }
  const volunteerId = (name: string) => volunteerIds.get(name)!;

  // Rules the organizer gave earlier: two about the person, one for this market only.
  await tx.insert(schema.planningRule).values([
    {
      organizationId,
      kind: 'not_team',
      volunteerId: volunteerId('Jan De Wit'),
      teamName: 'Bar',
      source: 'organizer',
      createdByUserId: assignedByUserId,
    },
    {
      organizationId,
      kind: 'never_together',
      volunteerId: volunteerId('Lucas Dubois'),
      otherVolunteerId: volunteerId('Jules Willems'),
      source: 'organizer',
      createdByUserId: assignedByUserId,
    },
    {
      organizationId,
      eventId,
      kind: 'only_team',
      volunteerId: volunteerId('Olivia Goossens'),
      teamName: 'Kassa',
      source: 'organizer',
      createdByUserId: assignedByUserId,
    },
  ]);

  await insertPreviousPlanning(tx, previousEventId, volunteerId, assignedByUserId);
}

/**
 * Last year's planning, all confirmed: the history Mila moves to this year's dates. It had an
 * "Afbraak" team this year lacks, and a late bar of 4 for 720 visitors (800 expected now).
 */
async function insertPreviousPlanning(
  tx: Transaction,
  eventId: string,
  volunteerId: (name: string) => string,
  assignedByUserId: string,
) {
  const day = 24 - 365;
  const teams = await tx
    .insert(schema.team)
    .values([
      { eventId, name: 'Bar', defaultMeetingPoint: 'Achter de toog' },
      { eventId, name: 'Kassa', defaultMeetingPoint: 'Kassahokje aan de ingang' },
      { eventId, name: 'Opbouw', defaultMeetingPoint: 'Kerkplein' },
      {
        eventId,
        name: 'Afbraak',
        description: 'Kraampjes afbreken en het plein proper achterlaten.',
        defaultMeetingPoint: 'Kerkplein',
      },
    ])
    .returning({ id: schema.team.id, name: schema.team.name });
  const teamId = (name: string) => teams.find((t) => t.name === name)!.id;
  const shiftSpecs = [
    { key: 'opbouw', team: 'Opbouw', startsAt: at(day, 8), endsAt: at(day, 12), capacity: 5 },
    { key: 'bar-early', team: 'Bar', startsAt: at(day, 13), endsAt: at(day, 17), capacity: 3 },
    { key: 'bar-late', team: 'Bar', startsAt: at(day, 17), endsAt: at(day, 22), capacity: 4 },
    { key: 'kassa-early', team: 'Kassa', startsAt: at(day, 13), endsAt: at(day, 17), capacity: 2 },
    { key: 'kassa-late', team: 'Kassa', startsAt: at(day, 17), endsAt: at(day, 22), capacity: 2 },
    { key: 'afbraak', team: 'Afbraak', startsAt: at(day, 21), endsAt: at(day, 22), capacity: 5 },
  ];
  const shifts = await tx
    .insert(schema.shift)
    .values(
      shiftSpecs.map(({ team, startsAt, endsAt, capacity }) => ({
        eventId,
        teamId: teamId(team),
        meetingPoint: null,
        startsAt,
        endsAt,
        capacity,
      })),
    )
    .returning({ id: schema.shift.id });
  const shiftId = (key: string) => shifts[shiftSpecs.findIndex((spec) => spec.key === key)]!.id;

  const placed: [string, string][] = [
    ['Emma Claes', 'bar-late'],
    ['Noah Wouters', 'bar-late'],
    ['Victor Lambert', 'bar-late'],
    ['Sara Peeters', 'bar-early'],
    ['Louise Jacobs', 'kassa-early'],
    ['Jan Peeters', 'kassa-late'],
    ['Arthur Maes', 'opbouw'],
    ['Nora De Smet', 'opbouw'],
    ['Pieter Janssens', 'afbraak'],
    ['Lucas Dubois', 'afbraak'],
  ];
  for (const [name, key] of placed) {
    const [application] = await tx
      .insert(schema.volunteerApplication)
      .values({
        eventId,
        volunteerId: volunteerId(name),
        source: 'public',
        availableShiftIds: [shiftId(key)],
        consentedAt: at(-380, 10),
      })
      .returning({ id: schema.volunteerApplication.id });
    await tx.insert(schema.assignment).values({
      applicationId: application!.id,
      shiftId: shiftId(key),
      status: 'confirmed',
      assignedByUserId,
    });
  }
}

interface SeedBudgetLine {
  type: 'income' | 'expense';
  title: string;
  /** Euro cents. */
  estimated: number | null;
  actual: number | null;
  labels: string[];
  task?: string;
  /** The supplier's name. */
  supplier?: string;
  notes?: string;
}

/**
 * The organization's suppliers, in every category the budget uses: a printer that was dropped
 * after last year (archived) and a sanitation company nobody used yet. Returns a lookup by name.
 */
async function insertSuppliers(tx: Transaction, organizationId: string, createdByUserId: string) {
  const rows = await tx
    .insert(schema.supplier)
    .values(
      (
        [
          {
            name: 'Drankenhandel Peeters',
            category: 'drinks',
            contactName: 'Koen Peeters',
            email: 'bestellingen@drankenhandelpeeters.be',
            phone: '09 228 14 70',
            website: 'https://www.drankenhandelpeeters.be',
            notes: 'Levert op vrijdag voor 14u. Leeggoed wordt maandag opgehaald.',
          },
          {
            name: 'Bakkerij Van Damme',
            category: 'food',
            contactName: 'Els Van Damme',
            email: 'els@bakkerijvandamme.be',
            phone: '09 225 33 81',
            notes: 'Sponsort elk jaar in ruil voor een logo op de affiche.',
          },
          {
            name: 'Tentenverhuur Ardenne',
            category: 'tents_and_furniture',
            contactName: 'Marc Lambert',
            email: 'info@tentenardenne.be',
            phone: '+32 475 12 34 56',
            website: 'https://tentenardenne.be',
            notes: 'Opbouw door hun ploeg, wij leveren 4 helpers.',
          },
          {
            name: 'Klank & Licht Decock',
            category: 'sound_and_light',
            contactName: 'Pieter Decock',
            email: 'pieter@klankenlichtdecock.be',
            phone: '0496 55 21 09',
          },
          {
            name: 'Drukkerij Vanden Broele',
            category: 'printing',
            email: 'offerte@vandenbroele.be',
            website: 'https://www.vandenbroele.be',
          },
          {
            name: 'Drukkerij De Kopie',
            category: 'printing',
            phone: '09 233 40 12',
            notes: 'Affiches vorig jaar te laat geleverd.',
            archivedAt: at(-200, 10),
          },
          {
            name: 'Feestkledij Lieve',
            category: 'rental',
            contactName: 'Lieve Martens',
            phone: '0479 88 10 42',
          },
          {
            name: 'Toiletwagens Vermeulen',
            category: 'sanitation',
            website: 'https://www.toiletwagensvermeulen.be',
            notes: 'Offerte gevraagd voor de zomerbar.',
          },
        ] satisfies Omit<
          typeof schema.supplier.$inferInsert,
          'organizationId' | 'createdByUserId'
        >[]
      ).map((values) => ({ ...values, organizationId, createdByUserId })),
    )
    .returning({ id: schema.supplier.id, name: schema.supplier.name });
  return (name: string) => rows.find((row) => row.name === name)!.id;
}

/**
 * Budget lines with their labels. `createdAt` is spread over the past days in list order, so
 * "newest first" shows the last line on top.
 */
async function insertBudget(
  tx: Transaction,
  eventId: string,
  createdByUserId: string,
  labelId: (name: string) => string,
  taskId: (title: string) => string | undefined,
  supplierId: (name: string) => string,
  lines: SeedBudgetLine[],
) {
  const entries = await tx
    .insert(schema.budgetEntry)
    .values(
      lines.map((line, index) => ({
        eventId,
        createdByUserId,
        type: line.type,
        title: line.title,
        estimatedCents: line.estimated,
        actualCents: line.actual,
        notes: line.notes ?? null,
        taskId: line.task ? (taskId(line.task) ?? null) : null,
        supplierId: line.supplier ? supplierId(line.supplier) : null,
        createdAt: at(index - lines.length, 9),
      })),
    )
    .returning({ id: schema.budgetEntry.id });
  const links = lines.flatMap((line, index) =>
    line.labels.map((name) => ({ budgetEntryId: entries[index]!.id, labelId: labelId(name) })),
  );
  if (links.length > 0) await tx.insert(schema.budgetEntryLabelLink).values(links);
}

/**
 * "Winterfuif", set up from documents (docs/info.md §7.12): last year's script, this year's budget
 * spreadsheet (read only in part: it is long) and a meeting report with a password. Mila's proposals
 * wait in every section of the review; three things she read can't be added.
 */
async function insertDocumentReview(
  tx: Transaction,
  organizationId: string,
  ownerId: string,
  supplierId: (name: string) => string,
  year: number,
) {
  const [fuif] = await tx
    .insert(schema.event)
    .values({
      organizationId,
      name: `Winterfuif ${year + 1}`,
      eventType: 'party',
      startsAt: at(45, 15), // 16:00 in Brussels
      endsAt: at(45, 23),
      status: 'draft',
    })
    .returning();
  const eventId = fuif!.id;

  const files = [
    { name: `Draaiboek winterfuif ${year}.docx`, subject: 'earlier_event', kb: 38 },
    { name: `Begroting winterfuif ${year + 1}.xlsx`, subject: 'this_event', kb: 212 },
    { name: 'Verslag eerste vergadering.docx', subject: 'this_event', kb: 41 },
  ] as const;
  const uploads = await tx
    .insert(schema.upload)
    .values(
      files.map(({ name, kb }) => {
        const id = randomUUID();
        return {
          id,
          organizationId,
          storageKey: `orgs/${organizationId}/uploads/${id}`,
          name,
          mimeType: name.endsWith('.xlsx')
            ? 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'
            : 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
          sizeBytes: kb * 1024,
          status: 'ready' as const,
          uploadedByUserId: ownerId,
        };
      }),
    )
    .returning();
  await tx.insert(schema.eventUpload).values(uploads.map(({ id }) => ({ uploadId: id, eventId })));
  const [script, budget, report] = uploads as [
    (typeof uploads)[number],
    (typeof uploads)[number],
    (typeof uploads)[number],
  ];

  const [run] = await tx
    .insert(schema.aiRun)
    .values({
      organizationId,
      eventId,
      feature: 'document_review',
      trigger: 'on_demand',
      status: 'succeeded',
      requestedByUserId: ownerId,
      promptVersion: 'document-review@1',
      model: 'openai:gpt-5.4-mini',
      startedAt: at(0, 8),
      finishedAt: at(0, 8),
    })
    .returning();

  const cite = (file: typeof script, where: string, quote: string): Citation => ({
    type: 'document',
    id: file.id,
    label: `${file.name}, ${where}`,
    quote,
  });
  const fromScript = (paragraph: number, quote: string) =>
    cite(script, `alinea ${paragraph}`, quote);
  const fromBudget = (row: number, quote: string) =>
    cite(budget, `rij ${row} op blad Begroting`, quote);

  const proposals: { title: string; payload: unknown; citations: Citation[] }[] = [
    {
      title: 'Locatie',
      payload: { type: 'event_field', field: 'location', value: 'Chirolokaal Sint-Jan, Gent' },
      citations: [fromScript(1, `WINTERFUIF ${year} – Chirolokaal Sint-Jan, Gent`)],
    },
    {
      title: 'Opbouw begint',
      payload: { type: 'event_field', field: 'setupStartsAt', value: at(44, 17).toISOString() },
      citations: [fromScript(6, 'Opbouw: vrijdag vanaf 18u, 6 man (tap, podium, verlichting)')],
    },
    {
      title: 'Doelgroepen',
      payload: { type: 'audience', field: 'audiences', value: ['young_adults', 'students'] },
      citations: [fromScript(2, 'Voor jongeren van 16 tot 25 en studenten uit de buurt')],
    },
    {
      title: 'Toegangsprijs',
      payload: { type: 'audience', field: 'entryPriceCents', value: 500 },
      citations: [fromBudget(4, 'Inkom | 5 | 420 | 2100')],
    },
    {
      title: 'Tap en frigo reserveren',
      payload: {
        type: 'task',
        title: 'Tap en frigo reserveren',
        description: 'Bij Drankenhandel Peeters, met 2 vaten extra in reserve.\nVorige keer: Jonas',
        priority: 'high',
        status: 'todo',
        dueDate: day(24),
        assignee: null,
        promotion: false,
      },
      citations: [fromScript(4, 'Tap + frigo reserveren bij Peeters (Jonas), 3 weken op voorhand')],
    },
    {
      title: 'Toelating aanvragen bij de stad',
      payload: {
        type: 'task',
        title: 'Toelating aanvragen bij de stad',
        description: 'Ook de sluitingsuur-afwijking tot 1u vragen.',
        priority: 'high',
        status: 'todo',
        dueDate: day(10),
        assignee: null,
        promotion: false,
      },
      citations: [fromScript(5, 'Toelating stad: 5 weken ervoor, sluitingsuur 1u aanvragen')],
    },
    {
      title: 'Extra ijs halen',
      payload: {
        type: 'task',
        title: 'Extra ijs halen',
        description: 'Om 22:00.\nBij de nachtwinkel aan de kerk.\nVorige keer: Ruben',
        priority: 'medium',
        status: 'todo',
        dueDate: day(45),
        assignee: null,
        promotion: false,
      },
      citations: [fromScript(12, '22u Ruben haalt extra ijs bij de nachtwinkel aan de kerk')],
    },
    {
      title: 'Affiches ophangen op de campus',
      payload: {
        type: 'task',
        title: 'Affiches ophangen op de campus',
        description: 'Hogeschool en de twee studentenhomes.',
        priority: 'medium',
        status: 'todo',
        dueDate: day(31),
        assignee: null,
        promotion: true,
      },
      citations: [fromScript(8, 'Affiches: campus + homes, 2 weken ervoor')],
    },
    {
      title: 'Instagram-post met de line-up',
      payload: {
        type: 'task',
        title: 'Instagram-post met de line-up',
        description: null,
        priority: 'low',
        status: 'todo',
        dueDate: day(38),
        assignee: null,
        promotion: true,
      },
      citations: [fromScript(9, 'Line-up posten op Insta, week ervoor')],
    },
    {
      title: 'Bar',
      payload: {
        type: 'team',
        name: 'Bar',
        description: null,
        meetingPoint: 'Achter de toog',
        shifts: [
          {
            startsAt: at(45, 15).toISOString(),
            endsAt: at(45, 19).toISOString(),
            capacity: 4,
            requested: null,
          },
          {
            startsAt: at(45, 19).toISOString(),
            endsAt: at(45, 23).toISOString(),
            capacity: 5,
            // Last year the bar ran until 2u; this year's party ends at midnight.
            requested: { startsAt: at(45, 19).toISOString(), endsAt: at(46, 1).toISOString() },
          },
        ],
      },
      citations: [
        fromScript(13, 'Bar 16u-20u: Lisa, Jonas, Ruben, Emma'),
        fromScript(14, 'Bar 20u-2u: Arne, Noor, Wout, Lisa, Emma'),
      ],
    },
    {
      title: 'Opbouw',
      payload: {
        type: 'team',
        name: 'Opbouw',
        description: 'Tap, podium en verlichting.',
        meetingPoint: null,
        shifts: [
          {
            startsAt: at(44, 17).toISOString(),
            endsAt: at(44, 21).toISOString(),
            capacity: 6,
            requested: null,
          },
        ],
      },
      citations: [fromScript(6, 'Opbouw: vrijdag vanaf 18u, 6 man (tap, podium, verlichting)')],
    },
    {
      title: 'Huur tap en frigo',
      payload: {
        type: 'budget_line',
        entryType: 'expense',
        title: 'Huur tap en frigo',
        estimatedCents: 18000,
        notes: null,
        supplier: {
          id: supplierId('Drankenhandel Peeters'),
          name: 'Drankenhandel Peeters',
          archived: false,
        },
      },
      citations: [fromBudget(7, 'Huur tap en frigo | Drankenhandel Peeters | 180')],
    },
    {
      title: 'Verkoop drank',
      payload: {
        type: 'budget_line',
        entryType: 'income',
        title: 'Verkoop drank',
        estimatedCents: 240000,
        notes: 'Vorig jaar 2.100 euro bij 380 bezoekers.',
        supplier: null,
      },
      citations: [fromBudget(3, 'Verkoop drank | | 2400')],
    },
    {
      title: 'DJ',
      payload: {
        type: 'budget_line',
        entryType: 'expense',
        title: 'DJ',
        estimatedCents: 25000,
        notes: 'Inclusief geluid.',
        supplier: { id: null, name: 'DJ Sander', archived: false },
      },
      citations: [fromBudget(9, 'DJ (met geluid) | DJ Sander | 250')],
    },
    {
      title: 'DJ Sander',
      payload: {
        type: 'supplier',
        name: 'DJ Sander',
        category: 'sound_and_light',
        contactName: 'Sander Wouters',
        email: null,
        phone: '0478 21 43 65',
        website: null,
      },
      citations: [
        fromBudget(9, 'DJ (met geluid) | DJ Sander | 250'),
        fromScript(15, 'DJ Sander (0478 21 43 65) start om 21u'),
      ],
    },
  ];
  await tx.insert(schema.aiSuggestion).values(
    proposals.map(({ title, payload, citations }, index) => ({
      organizationId,
      eventId,
      runId: run!.id,
      kind: 'document_proposal' as const,
      dedupKey: `document:seed:${index}`,
      title,
      explanation: '',
      payload: SUGGESTION_PAYLOADS.document_proposal.parse(payload),
      citations,
    })),
  );

  const [review] = await tx
    .insert(schema.documentReview)
    .values({
      organizationId,
      eventId,
      context: 'Dit is ons eerste overleg. Dit jaar sluiten we om middernacht, niet om 2u.',
      createdByUserId: ownerId,
      result: {
        eventStartsAt: fuif!.startsAt.toISOString(),
        eventEndsAt: fuif!.endsAt.toISOString(),
        documents: [
          { uploadId: script.id, state: 'read' },
          { uploadId: budget.id, state: 'cut', readUpTo: 'rij 212 op blad Begroting' },
          { uploadId: report.id, state: 'unreadable', reason: 'password' },
        ],
        notTaken: [
          {
            title: 'Programma (3 regels)',
            reason: 'timetable',
            citations: [
              fromScript(10, '21u DJ Sander begint'),
              fromScript(11, '23u30 verrassingsact'),
              fromScript(16, '1u45 laatste ronde'),
            ],
          },
          {
            title: 'Afwas',
            reason: 'no_times',
            citations: [fromScript(17, 'Afwas: Noor en Lisa')],
          },
          {
            title: 'Glazen huren',
            reason: 'no_amount',
            citations: [fromBudget(8, 'Glazen huren | | nog vragen')],
          },
        ],
        leftOut: 0,
      },
    })
    .returning();
  await tx.insert(schema.documentReviewSource).values(
    files.map(({ subject }, position) => ({
      uploadId: uploads[position]!.id,
      reviewId: review!.id,
      subject,
      position,
    })),
  );
}

try {
  await db.transaction(seed);
  console.log('Seeded. Sign in with (password Hallo1234):');
  console.log(`  owner   ${USERS.owner.email}`);
  console.log(`  member  ${USERS.member.email}`);
} finally {
  await db.$client.end();
}
