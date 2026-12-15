# VolunteerOS — Project Context

> AI-assisted event management for community organizations.
>
> **Status:** In development, not in use yet  
> **Version:** 0.1  
> **Last updated:** December 2026

---

## 1. Project Overview

### What is VolunteerOS?

VolunteerOS is an AI-assisted event operations platform designed for small and medium-sized community organizations.

It combines event planning, task management, volunteer coordination, budgets, and supplier management into one simple workspace.

The platform helps organizers replace scattered spreadsheets, Google Forms, WhatsApp messages, and disconnected planning tools.

AI assists organizers with volunteer allocation, planning, recurring events, and administrative work.

### Mission

Make organizing community events simpler, smarter, and less time-consuming.

### Product Vision

A single platform where organizations can:

- Create and manage events.
- Plan and assign preparation tasks.
- Recruit and coordinate volunteers.
- Automatically generate volunteer schedules.
- Track event budgets, expenses, and income.
- Manage suppliers and their historical costs.
- Reuse information from previous events.
- Receive intelligent AI-powered suggestions.

The platform should remain simple enough for volunteers and organizers without technical experience.

### Core Principle

**VolunteerOS should be useful without AI. AI enhances existing workflows rather than replacing them.**

---

## 2. Target Audience

### Primary Audience

Small and medium-sized volunteer-run organizations coordinating community events.

Examples:

- Youth movements (KLJ, Chiro, Scouts).
- Student associations.
- Local festival committees.
- Christmas market organizers.
- Charity and fundraising organizations.
- Community groups.
- Sports clubs organizing events.
- Nonprofit associations.

### Ideal Initial Customer

An organization that:

- Organizes approximately 2–12 events per year.
- Coordinates 10–100 volunteers for its larger events.
- Has several people responsible for planning.
- Currently uses spreadsheets, messaging apps, and documents.
- Needs help organizing volunteers, tasks, and expenses.
- Has limited budgets and technical knowledge.

These are initial targeting assumptions, not validated customer statistics.

### Initial Market

Belgium, particularly Flanders.

The first version should support Dutch and be designed for internationalization.

English can be added later.

### Potential Future Customers

- Larger volunteer organizations.
- Community festivals with hundreds of volunteers.
- Nonprofit event networks.
- Small professional event organizers.

Professional event management is NOT the initial target.

---

## 3. Product Positioning

### Main Differentiation

VolunteerOS combines several operational workflows into one easy-to-use platform:

1. Event planning.
2. Task management.
3. Volunteer registration and scheduling.
4. Budget tracking.
5. Supplier management.
6. AI-powered assistance.

The application is **event-first**, not an organization ERP system.

Every operational workflow revolves around an event.

### Unique Value Proposition

"Plan your event, organize your volunteers, manage your tasks and costs — all in one place."

### Long-Term Differentiator

**Event Memory**

Recurring events become easier to organize because VolunteerOS remembers:

- Previous tasks.
- Earlier volunteer requirements.
- Suppliers.
- Historical costs.
- Budgets.
- Organizational decisions.
- Problems and lessons learned.

AI uses this history to suggest improvements for future editions.

### Important Competitive Reality

Several individual features already exist in other platforms.

VolunteerOS should compete on simplicity, integration, ease of adoption, and continuity between events.

It should NOT claim that AI scheduling or account-free registration are entirely new inventions.

---

## 4. Product Structure

### Organization

An organization is the permanent workspace.

Contains:

- Organization name and details.
- Organization members.
- Roles and permissions.
- Events.
- Supplier directory.
- Reusable information.
- Organization settings.

One user can eventually belong to multiple organizations.

#### Organization profile

Creating an organization (onboarding) asks only for its **name** and **category**. Everything else is optional and filled in later under Settings → Organisatie.

| Field | Notes |
| --- | --- |
| Name | Required. Renaming never changes the internal slug. |
| Category | Required, fixed list: youth movement (Jeugdbeweging), sports club (Sportclub), culture (Cultuur), school / parents' committee (School/oudercomité), neighbourhood committee (Buurtcomité), charity (Goed doel), student association (Studentenvereniging), religious / philosophical (Levensbeschouwelijk), other (Andere). |
| Legal form | De facto association (feitelijke vereniging), vzw, ivzw, foundation (stichting), company (vennootschap), other. |
| Description, website, founding year | Website must be an http(s) URL (a bare domain gets `https://`); founding year is not in the future. |
| Enterprise number | Belgian ondernemingsnummer, stored as 10 digits, shown as `0123.456.789`, checked with mod 97. Many youth movements (de facto associations) have none. |
| Peppol ID | `scheme:identifier`. Prefilled as `0208:<enterprise number>` when an enterprise number is entered and no Peppol ID is set; editable. Not used yet (future invoicing). |
| Insurance | Insurer and policy number of the volunteers' liability insurance (Belgian volunteer law). |
| Registered address | Street, house number, box, postal code, city, country (ISO-2, default BE). Same shape as personal addresses. |

Owners and admins edit the profile; members see it read-only. Every change is written to the activity log with the old and new values (the profile describes the organization, not a person).

### Event

An event is the central operational entity.

Contains:

- General information.
- Event organizers.
- Teams.
- Tasks.
- Volunteer shifts.
- Volunteer applications.
- Volunteer assignments.
- Budget entries.
- Event suppliers.
- Event status.

Example:

Organization: KLJ Merkem

Events:

- Christmas Market 2026.
- Summer Barbecue 2027.
- Fundraising Quiz 2027.

### General Architecture Principle

Organization-level data should be reusable.

Event-specific data should belong to an event.

Example:

A beverage supplier belongs to the organization.

A specific beverage order, quoted amount, and actual expense belong to an event.

---

## 5. User Roles

### 5.1 Organization Admin

Authenticated user.

Can:

- Manage organization settings.
- Invite and remove organization members.
- Manage permissions.
- Create and manage events.
- Access all organization events.
- Archive organization suppliers (every member creates and edits them).
- Access organization financial information.

### 5.2 Event Manager

Authenticated user.

Can:

- Manage assigned events.
- Create and update event tasks.
- Manage event volunteers.
- Create volunteer shifts.
- Generate and approve assignments.
- Publish volunteer schedules.
- Manage event budget entries.
- Pick suppliers on event budget entries.
- View event dashboards.

Access should be limited to assigned events unless additional permissions are granted.

### 5.3 Team Coordinator (P1)

Authenticated user.

Can:

- View assigned event teams.
- Manage relevant tasks.
- Manage relevant shifts.
- View assigned volunteers.
- Update operational information within the team.

Cannot manage organization-wide settings.

### 5.4 Volunteer

**No account required.**

Volunteers participate using:

- Public registration links.
- Email-based verification.
- Secure personal management links.

Can:

- Register for an event.
- Provide availability.
- Select preferred tasks or teams.
- Provide additional preferences.
- Receive assignment confirmations.
- View their own assignments.
- Request changes or cancellation (P1).

Volunteers must not be able to view other volunteers' private information.

---

## 6. Feature Priorities

Priorities:

- **P0:** MVP — essential functionality.
- **P1:** First major release.
- **P2:** Future functionality.

The priority reflects product importance, not necessarily implementation order.

---

## 7. P0 — MVP Features

### 7.1 Authentication and Organizations

Features:

- User registration and login.
- Create organization.
- Invite organization members by email.
- Admin and Event Manager roles.
- Event-level access permissions.
- Basic organization settings.
- Personal settings: name, email, password and profile.

Requirements:

- Multi-tenant data isolation.
- Secure authentication.
- Expiring and revocable invitations.
- Server-side authorization.

#### Personal settings (implemented)

"As an organizer, I want to change my name, email and password (and later delete my account), so that I control my own data."

`/settings` has three tabs: **Profiel** (`/settings/profile`), **Account** (`/settings/account`) and **Organisatie** (`/settings/organization`, the active organization's settings). The user menu links to it.

- **Profiel**: name, phone, address and birth date, each edited in place. Everything except the name is optional; a card on top (and a dot on the user menu) asks for what is still missing.
  - Phone: stored in E.164; numbers without a country code are read as Belgian (`0470 12 34 56` → `+32470123456`).
  - Address: structured (street, number, box, postal code, city, country as ISO code, default BE), saved as a whole. A Belgian postal code has four digits. No geocoding yet: proximity suggestions are a later AI story.
  - Birth date: anyone under 13 is refused (the Belgian age of digital consent under the GDPR). **Later rule, not built yet:** an unknown birth date will count as "minor" for age-restricted assignments (e.g. working the bar).
  - Address and birth date carry a short "Waarom vragen we dit?" note: suggestions close to home, and minimum ages for some tasks.
- **Account**: the email with its verification status (resend the link), changing the email, and changing the password.
  - Email verification: a link is sent at sign-up (valid 24 hours). It never blocks signing in; it only shows in the settings.
  - Changing the email sends a confirmation link to the **new** address; the email only changes when it is opened, and then counts as verified. The old address then gets a "your email was changed" notice. An address that already has an account is refused silently, so the answer doesn't reveal it.
  - Changing the password needs the current one and signs out other devices unless the user unticks that. A security notice is emailed (also after a password reset).
- **Who sees the profile**: the user sees all of their own. Anyone sharing an organization with them sees their phone; only owners and admins of a shared organization also see the address and birth date. Without a shared organization: nothing (404). Enforced in the backend (`GET /api/users/:userId/profile`).
- **Audit trail**: every change (profile fields, name, email change requested and confirmed, email verified, password changed or reset) is an account-level entry in the activity log, by field name only (see ActivityLog in section 13). Sign-ins and sign-outs are not logged. There is no screen for it yet.
- Not in this story: deleting the account (next story) and avatars.

### 7.2 Event Management

Features:

- Create event.
- Edit event.
- Archive event.
- Event name.
- Description.
- Date and time.
- Location.
- Event status.
- Assign event managers.

Statuses:

- Draft.
- Published.
- Completed.
- Archived.

**Event overview (dashboard, decided 24 November 2026).** One page per event that shows at a glance what still needs attention.

- **Header:** the event name, then one compact line: dates · location · "Vorige editie" (only when there is one). An "Bewerken" action for the other fields, and an "Vraag Mila" button that opens her Mila tab (§7.13). Beside it, when she has open questions, "n vragen voor jou" links to the task page, where they wait. The status banner (Mila proposing to publish or complete the event) stays above the cards.
- **Cards, in a fixed order** (they never reorder by urgency; the status colors draw the eye). Compact cards with only what needs attention. On desktop the small cards (Countdown, Budget) stack in the left column and the large ones (Tasks, Planning) in the right two columns, so no card stretches to its neighbour's height; on mobile they stack as Countdown, Tasks, Planning, Budget. Each card's title and its "Bekijk …" link open the module.
- **Phases follow the dates:** before the start, during (start to end) and after the end.
  - **Countdown:** days to go, a ring of the time elapsed since the event was created, and at most two upcoming milestones (registration closes, setup starts). During: "Nu bezig", with the end. After, it becomes **Wrap-up**: expected against actual attendance (asking for the actual number when it's missing), tasks left open, and a link to write the retrospective. This card has no status color.
  - **Tasks:** "8 van 12 taken klaar" with a stacked bar (done, in progress, to do); unassigned, in progress and overdue counts; the next three tasks (overdue first, then by due date); open assignment requests. Red when something is overdue; amber when an unfinished task is due within 7 days or a high-priority task is unassigned; green otherwise.
  - **Planning:** "12 van 15 plaatsen ingevuld" (proposed and confirmed both count, confirmed shown darker), applications, assigned and not yet assigned, a bar per team when there is more than one (filled against capacity), and whether the schedule is published. For whole-event commitment there are no positions: the card shows how many of the volunteers are placed, and its color follows that share (with the same thresholds). Green when full; amber when partly filled, or empty more than 21 days before the start; red when under half filled (or empty) within 21 days. Volunteers but no shifts yet: nothing to measure, so neutral. After the event: neutral.
  - **Budget:** "€420 uitgegeven van €600" (actual against estimated expenses), income estimated and actual, the projected result, and how many suppliers are linked. After the event it shows the result: actual income against actual costs. Before and during: red when actual expenses exceed the estimate (also when money is spent without any estimate), amber from 90%, green otherwise. After: red when the result is negative, green otherwise.
- **Status** shows as a badge in the card header ("Op schema", "Aandacht nodig", "Risico") and the icon circle's tone; the budget bar takes the status color too. Done tasks and filled places are always green. No colored side borders.
- **Empty states** have one clear next step. An empty Tasks or Budget card is neutral; an empty Planning card follows its colors, because no volunteers close to the event is a real risk.
- **Charts** are shadcn charts (Recharts), bars and one ring only: they stay readable at card size.
- **Data:** one endpoint, `GET /events/:id/overview`, returns the stats, the statuses and Mila's hints, all decided in the backend.
- **Who:** everyone who can open the event sees the cards; Mila's hints and their buttons only show for owners, admins and the event's managers.

**Mila on the overview: a balance, not a bombardment.**

- Mila only shows where she can act: the Tasks, Planning, Budget and Promotie cards (§7.7.1, §7.9, §7.11). Asking for shifts, a budget or a promotion plan opens the same dialog as on its page. On an archived event she is not shown.
- In an empty card she *is* the empty state ("Zal ik de eerste taken voor je opstellen?"), so a new event gets her help everywhere she can give it. This follows from the data, not from counting visits.
- In a card with data she only speaks when she has something concrete: pending suggestions to review, or a check for missing tasks that hasn't run in 14 days (only more than 7 days before the event). Never a generic "I can help", with one exception: without a promotion plan, the Promotie card offers one in a small chip.
- Her setup offer in an empty card is always shown in full (it is the empty state). Of her other hints at most one on the page is highlighted, chosen by priority, and none while the status banner shows; the rest are a small chip.
- A dismissed hint stays away for that user and event until its situation changes (`mila_hint_dismissal`: user, event, hint key and a fingerprint of the situation).
- Her task suggestions and her questions are on the task page.

### 7.3 Task Management

Each task belongs to one event and contains:

- Title.
- Description (plain text).
- Assignee: an organization member, a typed-in name for someone without an account, or nobody.
- Due date (a calendar day, no time).
- Status.
- Priority: low, medium (default) or high.
- Labels.
- Creator (kept as history).

Statuses:

- To do.
- In progress.
- Done.

Features:

- Create, edit, and delete (soft delete) tasks.
- Assign tasks.
- Mark tasks complete.
- A kanban board with one column per status (dragging the whole card changes its status), and a list view.
- Filter by status, assignee, priority and label; switch between "my tasks" and all tasks.
- Clicking a task opens it in a modal, laid out like a budget line's: managers get the task form (the same fields as a new task), then the files, then one row with "Opslaan" and the other actions (give back, ask for it, delete). Nothing saves until "Opslaan". Members read the task; the assignee who isn't a manager only gets a status select, saved the same way.
- "Mijn taken": one page with the user's tasks across all events that aren't archived.
- Taking yourself off a task and deleting a task each ask for confirmation, with a warning that someone new has to be found. A manager changing the assignee in the form confirms it with "Opslaan".
- Show overdue tasks: due before today (Europe/Brussels) and not done, in the red status color.
- Warn (without blocking) when a due date falls after the event.
- Every write is in the activity log.
- The event overview shows the task progress, the overdue and unassigned tasks and the next ones due (§7.2).

Who does what:

- Organization owners and admins, and the event's managers, see every task of the event and create, edit and delete them. They also maintain the labels and handle assignment requests.
- Other members see the tasks assigned to them and the unassigned ones. They change the status of their own tasks, can take themselves off a task (it becomes unassigned), and can ask to be assigned an unassigned task. A manager approves or declines; approving one request declines the others, and assigning or deleting the task closes them too.
- Labels are per event (names unique per event, ignoring case) with a color from a fixed palette, so "Bar" in one event doesn't clutter another.
- When a member is removed from the organization, the admin first sees how many unfinished tasks they have per event. Their unfinished tasks become unassigned and their open requests are cancelled. Done tasks keep them as assignee, shown as "no longer active". The same note shows on tasks they created.
- Tasks of an archived event are read-only; a completed event's tasks can still change.

Not in scope yet: notifications, comments, subtasks, copying tasks into a new edition, manual ordering within a column.

Avoid building a complete project-management application.

### 7.4 Volunteer Teams and Shifts

Organizers can create teams.

Examples:

- Bar.
- Food stand.
- Setup.
- Cleanup.
- Ticket desk.
- Parking.

Each shift contains:

- Event.
- Team.
- Location or meeting point.
- Start time.
- End time.
- Required capacity.
- Assigned volunteers.

Features:

- Create shifts.
- Edit shifts.
- Delete shifts when safe.
- View staffing coverage.
- Identify unfilled positions.
- Prevent overbooking.

Decided November 2026 (teams, shifts and the planning board):

- **Teams belong to one event.** Created inline with suggestion chips (Bar, Kassa, Opbouw, …); only the name is required. A team can have a default meeting point that pre-fills its new shifts. Deleting a team deletes its shifts and their assignments (asks first when confirmed people would go) and clears it as anyone's preferred team. Copying teams from a previous edition comes later (or from the AI agent).
- **Shifts fall within the event.** An event may have an optional setup start (before it starts) and teardown end (after it ends); shifts may fall anywhere in that window, past midnight included. Changing the event so existing shifts fall outside is refused until they are moved. A shift can be duplicated.
- **Capacity is a target, not a hard limit.** Placing someone on a full shift, or on a shift they didn't mark as available, shows a warning and needs a confirmation. Only placing a volunteer on two overlapping shifts is refused. Editing a shift so assignments no longer fit is allowed; the board flags them (amber).
- **Coverage** shows per shift and per team ("3 van 5"): red while unfilled, green when full, amber above capacity.
- **Assignments are proposed, then confirmed.** Dragging creates a proposal; organizers confirm one by one or all at once. The AI agent will only ever create proposals.
- **Board:** the Planning tab of an event, a lane per team with its shifts, day tabs for multi-day events, and on the right the volunteers (search, filter by preferred team, those who still need shifts first). Dragging a volunteer highlights the shifts they marked and their preferred team.
- **Who:** everyone in the organization sees the board; org owners, admins and the event's managers change it.

### 7.5 Public Volunteer Registration

Volunteers must not need accounts.

Organizers publish a registration page.

Volunteer registration fields:

- Name.
- Email.
- Available time slots.
- Preferred team or task.
- Optional free-text preferences.
- Required privacy information/consent where applicable.

Two registration modes:

**Self-service registration**

Volunteers select an available shift.

The system reserves or confirms the position according to event settings.

**Managed allocation**

Volunteers provide availability and preferences.

The organizer or scheduling engine proposes assignments.

The organizer approves assignments before publishing.

Decided November 2026: **the pilot only has managed allocation.** Self-service booking comes later, if pilots ask for it.

- **Public page** `/e/[publicSlug]`: the slug is the event name plus a random suffix (`kerstmarkt-2026-x7k2`), created the first time registration is opened and never changed. It accepts sign-ups only while the event is published, registration is open and the deadline (optional) hasn't passed; otherwise it shows the event with a "closed" message.
- **What the volunteer fills in:** name, email, optional phone, the shifts they can do (ticked per team; a wish, not a booking), an optional preferred team, notes, and a required privacy consent. The event asks either a number of shifts per volunteer (the form requires at least that many ticks, or "available the whole event") or the whole event.
- **The page never shows other volunteers or fill levels.**
- **Volunteers are stored per organization** (unique email, ignoring case), applications per event. Signing up again with the same email updates the application. Anyone who knows an address can overwrite that sign-up; the acknowledgement email sent on every submit tells the real owner. Secure edit links (`/v/[token]`) come later.
- **Spam:** a hidden honeypot field and 5 sign-ups per 10 minutes per IP address and event (in memory, per backend instance). No CAPTCHA.
- **Added by hand:** organizers add people who didn't use the link; email is optional for them.
- **Publishing the schedule** emails each volunteer their confirmed shifts (team, day, time, meeting point), with the publishing organizer as reply-to. Proposed assignments are never sent. Optionally, volunteers without a shift get a thank-you. After the first publish the board shows how many volunteers have unpublished changes; publishing again only emails those (an update, or "you're no longer scheduled"). People without an email address are listed with their shifts for the organizer to contact. One email per volunteer, so a failure for one doesn't stop the rest; failures are tried again on the next publish.

Features:

- Public registration URL.
- Registration deadlines.
- Capacity validation.
- Duplicate registration handling.
- Registration acknowledgement email.
- Secure volunteer management link.

Important distinction:

A registration acknowledgement is not necessarily an assignment confirmation.

### 7.6 Volunteer Scheduling

Organizers can:

- View volunteer applications.
- Manually assign volunteers.
- Generate proposed assignments.
- Review allocation suggestions.
- Adjust assignments.
- Approve and publish schedules.

Scheduling considers:

- Availability.
- Shift capacity.
- Time conflicts.
- Preferred teams.
- Volunteer preferences.

Hard constraints:

- No overlapping assignments for one volunteer.
- No invalid event or team assignments.

Warnings an organizer may confirm (decided November 2026; earlier drafts made these hard):

- Assignments outside the volunteer's marked availability.
- Exceeding shift capacity.

Soft constraints:

- Preferred team.
- Preferred shift.
- Balanced allocation.
- Volunteer requests.

For MVP, use a deterministic scheduling algorithm.

A simple rule-based or greedy allocation algorithm is sufficient initially.

Advanced optimization can be introduced later.

### 7.7 Initial AI Feature

**AI-assisted volunteer preference extraction**

Volunteers can provide natural-language preferences.

Example:

"I can help after 18:00, preferably at the bar, but I need to leave before 22:00."

AI extracts structured information.

Example result:

```json
{
  "availableFrom": "18:00",
  "availableUntil": "22:00",
  "preferredTeams": ["bar"]
}
```

Implementation principles:

- Use schema-validated structured outputs.
- Validate extracted information.
- Never invent volunteer availability.
- Do not let AI override explicit form fields.
- Allow organizers to review uncertain information.
- Provide deterministic fallbacks.
- Do not allow AI to publish schedules automatically.

The LLM interprets language.

The scheduling engine performs allocation.

These responsibilities must remain separate.

### 7.7.1 Mila on the Planning Page (decided November 2026)

Mila helps in two steps on the Planning tab: she suggests the **teams and shifts**, and later she proposes **who goes where**. The split of §7.7 holds: the model reads language (history, notes, the organizer's text); a pure, unit-tested solver does the allocation. Everything she makes is a proposal the organizer decides on; nothing reaches volunteers until the organizer publishes (§7.5).

**On the page.** One Mila line above the board (like the task page's): her message, "Stel teams en shiften voor", "Laat Mila verdelen", "Regels (n)", an input "Vertel Mila iets over de planning", and "Alles toevoegen (n)" when she proposes several teams or shift changes. Her proposals stand in the schedule itself, dashed and lavender: a new team as a lane below the real ones, an extra shift as a card among its team's shifts, another capacity as a line on the shift. The day tabs include days she proposes shifts on. Rules she read in the notes wait at the top of the Regels dialog. The overview's "Bekijk voorstellen" (`?mila=voorstellen`) scrolls to the first proposal, or opens Regels when only those wait.

**A. Teams and shifts ("Stel teams en shiften voor")** — a queued run, feature `shift_suggestions`. The button opens a dialog with an optional request ("twee shiften afwas en twee aan de bar, 18–21 en 21–01"). Empty: Mila proposes herself, as below. Filled: the request (`[R]` in the context, cited as `request`) replaces her own proposal; the request rules are added to the system prompt only then, so runs without one keep the plain prompt. A new run replaces the proposals still open; an explicit request may bring back a team rejected earlier.

- **Grounding, in this order:**
  1. The previous edition's teams and shifts, moved to the new dates in code: same day relative to the event's start, same clock time (Brussels), same capacity. The model sees the moved times; it never does date arithmetic.
  2. When there is no history (or for teams the history lacks): a staffing rules-of-thumb catalogue, typed TS constants per event type and team (`src/ai/shift-suggestions/staffing-catalogue.ts`), e.g. bar ≈ 1 volunteer per 75 visitors per hour at the peak, shifts of 3–4 hours, setup the day before. Code turns each rule into a headcount for this event's expected attendance and opening hours, so the model gets numbers, not formulas.
  - Plus the event's window (setup start to teardown end), its expected attendance (and the previous edition's actual one), and the teams and shifts it already has.
- **Two kinds of card, each citing its source** (a previous team or shift `P1`, a catalogue rule `C2`, the event `E`):
  - `team_suggestion`: one new team with its shifts ("Bar + 3 shiften"). Closed as stale once a team with that name exists.
  - `shift_change` on an existing team: an extra shift, or another capacity ("Bar laat 4 → 6, bij 800 bezoekers"). Closed as stale once its team or shift is gone, or already has that capacity or start.
- **Server-side rules:** uncited cards are dropped; a shift running past the event's window is cut to it (when at least an hour is left) and keeps the times asked for, shown on the card, instead of being dropped; capacity 1–500; at most 8 shifts per team and 10 cards per run; a team name that exists is not suggested again. Taking over the allocation checks every placement again against the board as it is then (shift limits, rules added since, people placed by hand) and skips what no longer fits. Time rules read the night after the event's day as the same night: a shift at 00:30 is "after 23:00".
- **Accepting** a team creates the team and its shifts in one transaction, through the planning service, with the card as the activity log's source. "Bewerken en toevoegen" opens a large dialog to change the team's name, description and meeting point, and to edit or untick shifts. Several team cards can be added at once with "Alles toevoegen".

**B. Planning rules** — the organizer's knowledge about people, kept as data (`planning_rule`).

- **Kinds.** Hard: not in team X, only in team X, A and B never together, at most N shifts, not before a time, not after a time. Soft: prefers team X, A and B preferably together. There is no age field.
- **Who they are about.** Every rule is about a volunteer (and a second one for the pair rules). Teams are named, not linked ("Bar"), so a rule still means something at the next edition, where the team is a new row. Times are clock times in Brussels ("18:00").
- **Scope.** Person rules are stored at **organization** level, so they carry over to every event: the default for what the organizer tells Mila. Event rules are stored on one event: the default for what a volunteer's note says, since a note is about this edition. Each rule chip lets the organizer switch ("altijd" / "enkel dit evenement"). Creating the next edition copies the event rules (like event memories); the organizer deletes what no longer holds.
- **"Vertel Mila iets over de planning"** (feature `rule_drafting`, while the organizer waits, like "Help me taken maken"): Mila turns the text into rule chips the organizer checks before anything is saved. Names are matched against this event's volunteers. When a name fits more than one person ("Jan"), the chip asks which one; the server finds such clashes itself, not only the model. A name that fits nobody is reported, not guessed.
- **Notes.** Each allocation run first lets Mila read the applications' notes and turn what they say into rule cards ("Pieter: niet vóór 18:00 (uit zijn notitie)"), citing the note. A rule must be about the note's own author. The run already respects these rules while they wait for a decision; a rejected one is never applied or suggested again.
- **"Regels" panel** (a dialog): the event's rules and the organization rules of its volunteers, with their source; edit, delete, add by hand.

**C. Allocation ("Laat Mila verdelen")** — a queued run, feature `allocation`.

1. Mila reads the notes (one model call, skipped when nobody wrote a note). When the model can't answer, the solver still runs without the notes, and she says so.
2. A pure greedy solver (`src/features/planning/allocation.ts`) fills **only open places, with volunteers who still have room**. It never moves or removes an existing assignment, proposed or confirmed.
   - Hard: marked availability (or the whole event), no overlap, the shift's capacity, the event's shifts per volunteer (or a lower "at most N" rule), and every hard rule.
   - Soft, as a score: the preferred team, "prefers team", "preferably together", an even spread (people with fewer shifts first), the same team as at the previous edition.
   - Deterministic: the open place with the fewest possible candidates goes first, its best-scoring candidate is placed, then the next; ties by name. Same input, same result.
3. Mila explains the result in her own words, built from the solver's reasons, not by the model: how many places she filled, and each gap with why ("Kassa laat: 1 plaats tekort, niemand anders is beschikbaar"), and who she could not place.

- **The proposal** is one `allocation` card holding its placements. They show as Mila's draft chips on the board (dashed, in her color), next to the real ones. Accept all, per shift or per person, or drop single chips. Accepted chips become assignments with status **proposed**, made by the organizer with the card as their source, checked again at that moment (a chip that now overlaps or overfills is skipped). Volunteers hear nothing until the organizer confirms and publishes.
- A new run replaces the previous proposal that is still open.

**D. On the overview.** The Planning card gets Mila's hint like the task card (§7.2): set up the teams when there are none, review her suggestions when some wait, or let her divide when there are open places and volunteers who could fill them.

**Who.** Everything here needs the right to manage the event (owners, admins, the event's managers). Sending volunteers' names and notes to the model is accepted for now.

### 7.8 Email Notifications

Initial email types:

- Organization invitation.
- Volunteer registration acknowledgement.
- Volunteer assignment confirmation.
- Assignment update.

Requirements:

- Transactional email provider.
- Reliable background delivery.
- Retry support.
- Delivery status tracking.
- Avoid duplicate emails.
- Secure personal links.
- Never confirm an assignment before it is published.

### 7.9 Basic Budget Management

Each event should support basic financial tracking.

Budget entry fields:

- Title.
- Type: income or expense.
- Estimated amount and actual amount: both optional, but an entry has at least one.
- Labels: the event's labels, the same ones its tasks use (there is no separate category).
- Optional linked task of the same event. Deleting the task clears the link; the entry stays.
- Optional supplier of the organization (§7.10).
- Notes.
- Files: invoices, receipts, quotes (see "File storage" under §11 Hosting).

Features:

- One list of income (green, +) and costs (red, −), newest first. A row on top adds a line without a dialog: + or −, description, labels, estimated and/or actual amount, Enter; the cursor goes back to the description for the next line. A sign typed before an amount wins over the + / − choice: "-500" makes a cost, "+500" an income (a + in one amount and a − in the other is refused). The column titles sort the list (description A–Z, amounts by what they do to the result, lines without that amount last); clicking a third time goes back to newest first. Lines are tagged in place; the task, notes and files are in the line's modal. No colored side stripes: the amount's color and sign show income or cost. Deleting is confirmed and takes its files along.
- Totals: income, expenses and the result (income minus expenses), each estimated and actual. A missing amount counts as 0 in its own column; an estimate is never used in place of an actual amount.
- Filter the list by type and by label; the totals follow the filters.
- Every org member reads the budget; owners, admins and the event's managers change it. Archived events are read-only.
- Every write is in the activity log (`budget_entry`): amounts, type, task and labels with their values, title and notes by name only.

Amounts are whole euro cents in an `integer` column, from 0 to € 9.999.999,99, never floats. The type says which way the money goes, so amounts are never negative. People type amounts as "12,50", "12.50" or "1.234,56" (`parseEuro` in `frontend/src/lib/money.ts`) and see them through `Intl.NumberFormat('nl-BE', EUR)`.

Do not build full accounting functionality: no VAT, invoices or bookkeeping.

Not built yet, on purpose:

- **Variance per entry**: the totals already show estimated against actual.
- The entries linked to a task in the task pane. (The budget is on the event overview since 24 November 2026, §7.2.)
- Mila on the budget beyond "bekijk mijn begroting" (below): break-even on a ticket price, explaining the differences between editions, reading receipts, subsidy tips.

#### Mila: "bekijk mijn begroting" (decided 25 November 2026)

One button on the budget page, **"Mila, bekijk mijn begroting"**, in Mila's bar above the list (managers only, not on archived events). It opens a dialog with an optional instruction: what she should take into account ("de zaal krijgen we gratis, en we verkopen dit jaar ook hotdogs"). It queues one background run of its own feature, `budget_review`, like "Zoek ontbrekende taken". What she does depends on the budget:

- **Empty budget:** a full draft, income and expenses.
- **Budget with lines:** the lines that are missing.
- **Always:** one insight card at the end.

Her proposals are two new suggestion kinds:

- `budget_line`: a line to add, decided one by one or several at once.
- `budget_insight`: what the numbers mean. Nothing to accept: each run replaces it.

**The organizer's instruction.** It is in the context as `[R]` and cited as `request`; the rules for it are added to the system prompt only when there is one, so reviews without one keep the plain prompt. What it rules out is not proposed (a verdict with `stillNeeded`/`applies` false); what it names as new becomes a line with origin `request` ("Op jouw vraag"). A new review replaces the lines still open; added and rejected ones stay, and an explicit instruction may bring back a rejected line.

**Every amount is backed.** Mila never fills in an actual amount herself, and she never approves or pays anything. The amount of a proposed line comes from code, never from the model, with two exceptions where code checks the number stands in the source: a document review (§7.12), and **amounts the organizer writes in their request** (decided 9 December 2026). "Voeg andere drank toe, geraamd 8500, werkelijk 9300" gives a line with that estimate and that actual amount: the model names them, and code keeps each only when it is in the organizer's words and the line cites the request. Theirs beat last year's amount. That is the only way a proposed line gets an actual amount. Otherwise the model only names what an amount is based on:

- **The previous edition's actual amount** of a line, scaled by the number of visitors when the line grows with visitors (drinks, food, tickets): "Kerstmarkt 2025: € 782 bij 720 bezoekers → ~€ 870 bij 800". Fixed costs (the tent, the permit, the posters) keep last year's amount. The card shows the calculation. Without both visitor numbers nothing is scaled.
- **A richtprijs** from Mila's checklist (below): a range, shown as "richtprijs € 100–€ 350 — vraag een offerte". The proposed estimate is the middle of the range.

**Labels (decided 9 December 2026):** a proposed line gets the labels of last year's line it continues, and the labels of this event that Mila picks for it ("Bar" for drinks), by name. Code keeps only labels the event has; she never makes a new one. The card shows them, as it shows the estimate next to an empty actual amount.

Scaled amounts and richtprijzen are rounded to € 10; a fixed cost keeps last year's exact amount. A line whose basis is missing, unknown or doesn't fit (an income line on a cost from the checklist, a previous line without an actual amount) keeps no amount: the planner drops the amount, and the organizer fills one in. A line without an amount can only be added through the form.

**Where forgotten lines come from:**

1. **A checklist of typical Belgian event costs**, as typed constants in code (`src/ai/budget-review/budget-checklist.ts`). Each item has a reason, when it applies, a richtprijs range and keywords: Unisono when there is music, the organizers' liability insurance, EHBO (Rode Kruis) and security above a number of visitors, the municipal permit, waste, toilets, power or a generator, the glass deposit, and a few more. Event type and visitor thresholds are filtered in code. Conditions only words can tell (is there music, a bar, is it outside) are left to Mila, from the event's description. An item whose keywords appear in a budget line or another proposal ("Verlichting en elektriciteit" has power) is never proposed.
2. **Lines the previous edition had and this one doesn't.** The code marks which ones have no line with the same title; Mila matches the rest by meaning ("Vergunning stad" is "Toelating evenement gemeente").
3. **Tasks that imply a cost but have no budget line** ("Springkasteel reserveren" without the rental). The proposed line links to the task.

For 1 and 2 Mila does not pick lines freely: she gives a verdict on **every** unmatched previous-edition line (covered by which current line? still needed?) and on **every** checklist item (does it apply? is it covered?), and the planner makes the lines from the uncovered ones. A small model skips items in a free list; a verdict per item can't be skipped. Her own free lines are only for task costs and, without any history, the typical income and costs of an empty budget.

**The insight.** The code works out the numbers; Mila explains them in a few sentences.

- The basis is the current budget. With an empty budget and a previous edition, it is that edition's lines, scaled as above (what the draft would be).
- A line's planned amount is its estimate, else its actual amount. The insight shows the expected result, split into fixed and variable (scales with visitors) income and costs.
- With a previous edition that has its actual number of visitors, it also shows per-visitor figures: income and costs per visitor, and per variable line ("drank: € 2,94 per bezoeker"). With an expected number of visitors, it shows scenarios at −25% and +25% visitors: variable lines scale, fixed ones stay. Mila puts it in words: "bij 600 i.p.v. 800 bezoekers: ~€ 420 minder; de tent blijft even duur."
- Without history: only the result and the fixed/variable split.
- Whether a line is variable is a fixed list of words in code (drinks, food, tickets, entrance, bar, tombola…), so the numbers never depend on the model.

**Accepting.**

- **"Bewerken en toevoegen"** opens the budget line form in a dialog, filled in with the type, the title, the estimate, the labels (the previous edition's line's labels that exist in this event by name), the supplier of the previous edition's line (unless it is archived since) and the linked task when there is one.
- **In the table.** Her lines stand in the budget table itself, above the real ones: dashed and lavender rows with her estimate in the estimated column, where it comes from, why, and what it is based on. Each row has **Toevoegen** (as proposed; a line without an amount opens the form), **Bewerken en toevoegen** and **Niet nodig**. With several lines, Mila's bar offers "Alles toevoegen (n)". Her insight stands under her bar. The overview's "Bekijk voorstellen" (`?mila=voorstellen`) scrolls to the first proposed row.
- Like every suggestion: the line is created by the normal budget service as the organizer, in the same transaction that marks the suggestion accepted, with the suggestion as its source in the activity log. A rejected line ("Niet nodig") doesn't come back for this event, unless the organizer asks for it again in so many words.

**On the overview** the Budget card gets Mila's hint (§7.2): on an empty budget she offers to make a draft. When lines wait for a decision she says so, e.g. "3 posten die vorige editie wel had", and links to them on the budget page. While she works, the card says so.

**Evals** (`src/ai/evals/budget-review.fixtures.ts`): the Kerstmarkt with history, the Spaghettiavond (empty, no history), a festival with music but no Unisono or insurance line, and the same festival where the organizer says the insurance is arranged and they sell hotdogs. The checks: every amount is backed, no actual amounts, the music event gets Unisono, and the instruction rules the insurance out and adds hotdog lines citing it.

### 7.10 Basic Supplier Management

One organization-level list of suppliers (the brewery, the sound and light company, the tent rental), so nobody has to search old emails every year, and so every edition shows who delivered what and at which cost.

Supplier fields:

- Name: required, at most 120 characters, unique within the organization ignoring case (archived suppliers count: creating a name that exists as archived suggests unarchiving it).
- Category: required, one of a fixed list: drinks, food, sound and light, tents and furniture, sanitation, security, printing, transport, rental, other.
- Contact person, email (must be valid), phone (free text), website (`https://` is added when no scheme is typed), notes: all optional.

A supplier is linked to an event only through the budget: a budget entry (income or expense) can reference one supplier. There is no separate event–supplier link; an invoice for two suppliers is two entries.

Features:

- `/suppliers`: a list with search (name, contact, email), a category filter and a "show archived" toggle. A new supplier opens in a dialog.
- `/suppliers/[id]`: the contact card and the usage history: every event whose budget references the supplier, newest first, with the actual total (the estimate, marked as such, when an entry has no actual amount yet), income and expenses apart, the entries, and their files (most likely the invoices). Deleted entries do not count; archived events do. Editing is in a modal.
- Budget entry: a supplier picker over the active suppliers, with "+ New supplier" (a dialog with name and category) inside it. The budget can be filtered by supplier.
- Event Suppliers tab: read-only, derived from the budget: each supplier used in the event with its category, contact, total, number of entries and files. An entry opens in the budget.
- Archive and unarchive, never delete. An archived supplier disappears from the list and the picker, but stays on the entries that already reference it (marked "archived") and keeps its page.
- Every org member sees suppliers and creates or edits them; owners and admins archive and unarchive. Every write is in the activity log (`supplier`).

Not built yet, on purpose:

- More than one contact per supplier.
- Files on the supplier itself (contracts, price lists): its page only gathers the files of its budget entries.
- Comparing a supplier across one chain of editions; the history is a flat list by date.
- Mila and suppliers.

MVP does not require order management, contract management, or invoice processing.

### 7.11 Mila: Promotieplan (decided 25 November 2026)

Volunteer organizers promote their event with whatever they did last year. Mila proposes a promotion plan that fits the event's audience, size, budget and remaining time, grounded in a fixed catalogue of Flemish promotion actions and in what the previous edition did. She only proposes; every action becomes a normal task (and optionally a budget line) when the organizer accepts it.

**Publiek (the event's audience), lean on purpose.**

- Its own table, `event_audience` (one row per event), edited in a Dialog from a one-line card at the bottom of the event's new **Promotie** tab. "Betalend" needs a price above zero. Event settings links to it.
- Fields, all optional:
  - **Doelgroepen**, multi-select from a fixed list: kinderen (<12), tieners (12–16), jongeren 16–25, studenten, jonge gezinnen, gezinnen, volwassenen, senioren, buurtbewoners, verenigingen/jeugdbewegingen, muziekliefhebbers, cultuurliefhebbers, sportievelingen.
  - **Omschrijving publiek**: free text.
  - **Leeftijd** from–to.
  - **Regio/gemeente**.
  - **Toegang**: free, or a price in € (`entry_price_cents`: 0 is free, empty is not filled in).
  - **Pitch**: what makes it worth coming, highlights and acts.
  - **Promotiebudget** (€).
- Expected attendance, event type and location stay on the event and are reused, not copied.
- A new edition (created with `previousEditionId`) gets a copy of the previous edition's Publiek.
- Out of scope: program, opening hours, practical info.

**Size band**, computed in code from expected attendance and passed to Mila: S below 300, M 300–2000, L above 2000. No band without expected attendance.

**Catalogue.** About 30 Flemish promotion actions as typed constants in the backend (`src/ai/promotion-plan/promotion-catalog.ts`): posters in local shops, flyers at schools and hogescholen, a line-up reveal series, a ticket giveaway with a partner, a UiTinVlaanderen listing, the municipal info magazine, a story takeover, word of mouth through the jeugdbewegingen, a WhatsApp chain, and so on. Each action has a key, a type (offline, social, partnership, giveaway, listing, press, word of mouth), the audiences and size bands it suits, a lead time in weeks before the event, a cost range, an effort (low, medium, high) and a how-to template. Mila only sees the actions that fit the size band, the time left and the budget.

**The plan run.** A queued run of the new feature `promotion_plan`, started from the Promotie tab, producing suggestions of the new kind `promo_action`.

- 6–10 actions, each with a type, target audience, weeks before the event, estimated cost, effort, why it fits, and a how-to.
- Context: the event, its Publiek and size band, the filtered catalogue (records C1…), the previous edition's history (records P1…), the Promotie tasks already planned, and the organizer's optional instruction.
- Every action must cite a catalogue item or a past-edition task. The planner drops uncited ones: Mila may adapt an action (the wording, the cost, the timing) but not invent one. The exception (decided 9 December 2026): an action the organizer asks for in so many words ("een giveaway van een consumptiekaart van 30 euro op Facebook") stands on their request when nothing in the catalogue or last year fits, with what they said (what, where, cost) and the rest filled in. It cites the request and is keyed by its title.
- The total estimated cost is checked **in code** against the promotiebudget minus what the Promotie-labelled budget lines already cost (actual amount, else the estimate). Over budget, the plan is trimmed: actions are kept in Mila's order while they fit, free ones always fit. Without a promotiebudget only free or cheap actions (at most €50 each) are allowed.
- Due date = event start minus `weeksBefore` weeks, never before today.

**History** (from the previous edition): its Promotie-labelled tasks and whether they were done, the budget lines labelled Promotie or linked to those tasks with their notes (so "Te laat geleverd: dit jaar een andere drukker" comes through), the retrospective, and expected against actual visitors. Ratings come later (card 128).

**Guards**, decided in code and shown on the tab:

- Blocked when the audience (no doelgroep chosen) is missing. (The event date is always set.)
- A warning listing the missing fields, with a link to Publiek, when the pitch or the expected attendance is missing.
- Less than 3 weeks before the start: a warning, and only last-minute actions (lead time within the weeks left).
- Once the event has started, and on archived events: disabled; on an archived event Mila isn't shown.

**Regenerate** replaces the pending promo suggestions only: they are closed, and the new run's actions are saved. Accepted actions never come back, and a rejected one only when the organizer's instruction asks for it (`[R]`, cited as `request`). An optional instruction box lets the organizer steer the run ("meer Instagram, geen drukwerk"); it is stored on the run (`ai_run.instruction`).

**Accept.** "Toevoegen" creates the action's task as proposed, "Alles toevoegen (n)" all of them, with an estimated expense when the action has a cost. "Bewerken en toevoegen" opens the TaskForm, prefilled: the action's title, the how-to as description, the due date, and the **Promotie** label (created, purple, when the event has none; the server always adds it), with a checkbox "Ook begrotingslijn toevoegen". The expense is labelled Promotie and linked to the new task. The task, the label and the budget line carry the suggestion as their source in the activity log.

**The Promotie tab:**

- Mila on top, in one line (like on the task page): what she is doing and one button. "Help me met een promotieplan" (or "Nieuw plan") opens a dialog with the guards' warnings, the budget she works with and the optional instruction. Blocked: the button opens the Publiek instead.
- A timeline: a vertical line with dots, in weeks before the event, ending at the event itself (tasks without a due date after it). Promotie tasks are solid dots (green with a check when done, red when overdue, in a red "Te laat" group on top) on white rows, with a "van Mila" badge when they came from her plan. Mila's pending actions are dashed dots on dashed lavender cards with the badge "Voorstel van {name}". A legend and the pilot metric "X voorgesteld · Y aanvaard · Z klaar" (actions suggested ever, accepted, and accepted ones whose task is done) sit above the line.
- **Eigen actie**: managers add their own promotion action from the timeline, in the task dialog with the Promotie label already on (`POST /events/:id/promotion/tasks` adds the label server-side, creating it when the event has none). Mila's context lists every Promotie task as already planned, so she plans around them.
- The Publiek at the bottom, in one line once filled in (audiences, visitors and size band, entry, promotion budget left, ages, region); the pitch and descriptions stay in its dialog.

**Dashboard card "Promotie"** (§7.2): the open and overdue Promotie tasks, the next one with its due date, and Mila's hint like the other cards: make a plan when there is none yet (no promo suggestion ever), fill in the Publiek when it is missing, or review the actions that wait. Red when `overduePromoTasks` (a pure, unit-tested rule in `overview-rules.ts`) finds an overdue Promotie task; neutral without Promotie tasks; green otherwise.

**Evals** (`pnpm ai:eval`, `promotion-plan.fixtures.ts`): a student party (16–25, M), a family day (gezinnen, S, no budget), the Kerstmarkt with history (the late printer note must come through), a nearly empty Publiek, and an event in two weeks. Code checks: different catalogue picks for the student party and the family day, cost within budget, no due dates in the past, everything cited.

Out of scope: writing the posts' text (a separate card), ratings, program and practical info.

### 7.12 Mila: an Event from Documents (decided 1 December 2026, built: cards 136–141)

Organizers already have most of an event on paper: last year's script, a budget spreadsheet, the report of a first meeting. When creating an event they give Mila those **source documents**, and she proposes what they say as tasks, planning, promotion, budget and suppliers. In one **document review** the organizer chooses what is added. (Card 136; it replaces the spreadsheet import of card 110, so column mapping, volunteer import and creating a past-edition event are dropped.)

**Input.** The new-event form gets an optional field "Documenten voor Mila".

- Up to 3 files: `.docx`, `.xlsx`, `.csv` or `.txt`. PDF and the old Office formats come later.
- Each file is marked "Over dit evenement" or "Over een vorig evenement". The organizer says so, because a wrong guess would make every date wrong. An earlier event need not exist in VolunteerOS, so this is apart from the previous edition.
- A text field (2,000 characters) for context ("dit is een eerste vergadering"). Mila can cite it: it steers her, rules things out ("dit jaar geen tombola") and can state facts.
- When sources disagree, the text field wins, then files about this event, then files about an earlier event.
- The files always stay in the event's files, also when nothing is added.
- The files are sent after the event is created. A failed upload offers "Opnieuw" or "Verder zonder dit bestand". Closing the tab leaves the event without a review, and nothing runs by itself.
- The field isn't shown when AI or file storage is off.
- Only at creation for now, but tied to the event, so a later report can follow.

**Reading** — a queued run of its own feature, `document_review` (`src/ai/document-review`, the files read by `src/ai/source-documents`).

- **Our own code turns the files into numbered rows and paragraphs**, so every proposal cites the ones it comes from. OpenAI's file input was rejected: it cuts spreadsheets to 1,000 rows per sheet and gives nothing to cite. The text is content, never instructions to Mila.
- **Only what the sources say.** Empty parts are for the Mila features that already fill them.
- **Four model calls side by side** over the same sources: event and Publiek, tasks and promotion, planning, budget and suppliers. One answer with everything may not fit a call's time limit, and a small model skips items in long lists. One failed call fails the run, so a review is never silently incomplete.
- **Limits:** 100,000 characters over all files, divided so one long file doesn't crowd out the others, and 100 proposals. The review says what was cut ("gelezen tot rij 812").
- **An unreadable file** (password, corrupt, only images) is named with the reason, and the others are read. When none can be read, or the run fails (also at the monthly cap), the review says why and offers "Opnieuw proberen". A wrong file can't be swapped.
- **The same item in two files** is one proposal citing both.

**Document review.** One page, "Voorstellen uit je documenten", grouped as Event, Taken, Planning, Promotie, Begroting and Leveranciers. This is the one exception to "in place, no checkboxes" (§11): there can be 100 proposals over five pages, some depend on each other, and the organizer has to see what Mila understood as a whole.

- After creating the event the organizer lands on it and sees her reading live; they can leave. It isn't in the sidebar: the overview has one line of Mila that links to it. Finishing leads to the overview.
- Sections collapse and have their own on/off switch. Each item shows its values and its source ("Uit: draaiboek.docx, rij 14") with the quoted text.
- Everything starts on. Nothing can be edited or added here; that is for the event's own pages.
- One button finishes the review: what is on is added in one transaction, what is off is rejected for good. Leaving before that changes nothing, and everything is on again on return.
- Until then the proposals show nowhere else.
- "Niet overgenomen" lists what she couldn't use, with the reason. It can't be selected.
- An item that exists by the time the review is finished is skipped and closed; it doesn't block the rest. So is a team whose shifts all fall outside the event's hours once a build-up or teardown is switched off; the page shows which shifts fall away or are cut before finishing.
- Something the event already has when Mila reads (a task of the same name, a filled-in field) goes to "Niet overgenomen" as already there.
- When the event's dates changed since she read, the review can't be finished until "Opnieuw lezen", which replaces the proposals.
- Owners, admins and the event's managers. The first to finish wins. Not shown on archived events. There is no undo: items are deleted on their own pages, and the activity log has the proposal as their source.

**What items become:**

- **Tasks.** From a file about this event: a member matched by name, else the name as typed, and unassigned when it is unclear; what the document calls done comes in as done. From an earlier event: unassigned, with "Vorige keer: {name}" in the description, and always to do. Something a person does during the event ("Jan haalt ijs om 21:00") is a task on that day, with the time in its description.
- **Dates.** Those of this event as written. Those of an earlier event are moved in code by their distance to that event's date, which Mila reads from the document; without it, tasks get no due date and shifts keep their clock time on the first day. "8 weken ervoor" counts back from this event, whichever event the document is about. A date only counts when the cited text says it ("1 december", "1/12"): one the model worked out or made up is dropped. A year that puts a date far from the event its document is about is one the model got wrong: then only the day and month count ("tegen 1 oktober" in a 2025 script is 1 October 2025, never 2026). A due date already past is dropped.
- **Planning.** Teams with shifts. People named in a shift only count towards its capacity: no volunteers or assignments are created. Shifts are cut to the event's hours as in §7.7.1; with less than an hour left they go to "Niet overgenomen".
- **Budget lines** with an estimate only, never an actual amount, also when the document says it was paid. The model reads the amount, and code drops it unless it appears in the cited row (the exception to §7.9). An earlier event's amount isn't scaled to visitors. Without an amount the item goes to "Niet overgenomen". The same title with two amounts in one kind of source (two "Drank" rows) is two lines.
- **Suppliers.** A known name is reused; a new one is created with its category and contact details. Switched off, its budget line is added without it. Without a cost it is only added to the organization's list. An archived supplier isn't linked, and the item says so.
- **Promotion.** A normal task with the Promotie label, since a document can't cite the catalogue (§7.11). Publiek fields that are still empty are proposed too. No other labels are proposed.
- **The event.** Description, location, expected attendance, build-up and teardown, when they are still empty.
- **Timetable lines** ("18:00 deuren open") are skipped until events have a timetable (card 135): one line in "Niet overgenomen".

**The automatic task suggestions** wait until the review is finished, so Mila looks for what is still missing.

**Evals:** a script, a budget spreadsheet, a meeting report, and all three together. They decide whether `gpt-5.4-mini` is good enough. **Result (2 December 2026):** of 29 code checks, a run fails 0 to 2, a different one each time (a missed task, a date that wasn't moved): the model varies, the planner's rules hold. Kept for now, as every proposal is checked by the organizer; whether a stronger model is worth its price is still open.

### 7.13 Mila's Chat: the Agent (decided 8 December 2026, acting from the chat 9 December 2026, changing items 15 December 2026; cards 142, 144–147, 152)

An organizer talks to Mila about one event in plain Dutch ("wat ontbreekt er nog?", "wat betaalden we vorig jaar voor de tent?"). She decides which data to read, in several steps, and answers with sources. She acts only through the same proposals as the features (card 145); she never changes anything herself.

- **Where:** a **Mila** tab on the event. "Vraag Mila" on the overview opens it. The chat is the whole page: no event header above it, no box around it, one reading column with the input at the bottom; her task helpers and questions stay on the task page as well. Links from the MilaBars on other pages to the chat, with the question filled in, are a separate P1 card. No side panel (§11). An empty conversation shows three starter questions: "Wat ontbreekt er nog?", "Hoe staat de begroting ervoor?", "Wat deden we vorig jaar?". Works on a phone.
- **Conversations:** kept per event and per organizer; only the organizer who started one sees it. They can start a new one at any time. Deleting one is a soft delete: hidden in the app and no longer read by Mila, but kept, and still counted in the pilot metrics. The GDPR pass (card 131, §14 Rule 6) adds them to the erasure flow, which will anonymize their content. Conversations don't feed `ai_memory`.
- **Read tools:** event and Publiek, tasks, teams and shifts with coverage, budget with totals, suppliers, promotion, files (names only), activity log. `list_editions` gives the whole chain of previous editions, and every read tool takes an edition, so Mila can go back as far as she needs. Tools run as the organizer, with the same organization and permission checks as the API: the activity log names a task only when the task list would show it to them. Volunteers are readable in full (changed 9 December 2026, card 145): `get_planning` names who stands on each shift, and `get_volunteers` gives name, contact details, availability, notes, application status and shifts, with the same rights as the volunteer pages. Before the pilot the GDPR pass (card 131) has to cover this, with EU-hosted models (§14 Rule 6).
- **Sources:** tool results carry record references (E, T3, S2, B4…), as the context builders do. Mila writes them as markers (`[T3]`), and the chat shows each as a chip linking to the item: a task, team, shift or budget line opens on the item itself, a supplier on its page, a file on the event's files (there is no page per file), the event and its history on the overview. Code drops markers that point to a record no tool returned (the editions in her instructions count as returned, as `list_editions` gives the same list); a missing source is checked by evals (card 146). An answer the data doesn't hold says so.
- **A turn is not a run:** each turn is a stored message with its own status and a `failure_reason` like a run's: `cap_reached`, `rate_limited` (the hourly limit), `step_limit` (still reading after the last step, also when she already wrote a first sentence) or `failed`. Mila being off is a 409 before a turn starts, not a stored failure. It streams while the organizer waits; an answer still being written after any turn could have ended (a crash, a redeploy) shows as failed. Usage is booked under the feature `mila_chat`, step by step, and counts in full up to the monthly cap, as the organizer asked for it. A step cut off by the turn's timeout or by the organizer stopping her is booked without tokens, as the provider reports none (as for the other features); a timeout as `timeout`, a stop as `error`. When the first provider fails before she said anything, the other takes over, but not after a timeout or a stop.
- **Limits:** 60 turns per hour per organization (counted under a lock, so questions sent at once can't slip past it), 8 tool steps per turn, 3 minutes per turn, the last 20 messages sent to the model, always starting with a question (older ones stay stored and visible). A limit gets a Dutch answer that says which one.
- **Models:** one model per provider for the whole turn (`mila_chat` in the catalog): Claude Sonnet 5.5 on Anthropic, OpenAI's larger 5.4 model on OpenAI. A first eval set runs with `pnpm ai:eval` (a question about last year, one the data can't answer, a request she can't do from the chat); the evals of card 146 add whole conversations and decide whether to split routing and answering. The other features use Claude Haiku 5.5 on Anthropic.
- **Acting: proposals (card 145).** Mila never changes anything herself; the features are her tools, and what she offers is a proposal like any other.
  - **Her tools:** task suggestions, teams and shifts, allocation, budget review and promotion plan start the same run as the page's button, with the organizer's words as its instruction (task suggestions and allocation take one too from card 145; allocation's model turns it into rules for that run, each also offered as a planning rule proposal to keep). Task drafting and rule drafting from the chat end as `task_suggestion` and `planning_rule` proposals instead of a draft. Changing, removing and adding single items is her own proposal tool (see **Changing items** below). Copying last year's structures stays card 105; "zet de taken van vorig jaar klaar" is task suggestions. The document review stays out of the chat.
  - **When:** she starts a run right away when the organizer asks for it; when it is her own idea, she offers it first and starts only after a yes.
  - **Only what was asked (decided 9 December 2026, after the first try):** a request for something specific ("voeg een lijn toe voor de DJ", "een taak om de tent te huren") starts the run for only that: it proposes nothing else, no budget insight, and leaves the page's other open proposals alone. A general question ("kijk mijn begroting na", "maak een promotieplan") is the whole run with the request taken into account, as the page's "Waar moet ik rekening mee houden?". She decides which per request. For the budget review and promotion plan the server keeps only the proposals citing the request; task suggestions and teams and shifts already stay within a request.
  - **What she left out (decided 9 December 2026):** a run keeps what its checks dropped and why (`aiRun.dropped`: "Tent huren: bestaat al", "Bar 23:00–02:00: valt buiten de uren van het event", "Giveaway: past niet in het promotiebudget"). The block shows it under the proposals as "Niet voorgesteld", and her history line names up to five, so she can explain why something is missing. Nothing she was asked for disappears without a word.
  - **What the organizer names comes through (decided 9 December 2026):** a task they ask for gets the due date they name ("tegen morgen", worked out from today; never in the past) and the event's labels that fit it, like a budget line; an extra shift gets the meeting point they name (else the team's). Assigning someone stays out of a new task proposal (it has no assignee); setting the assignee of an existing task is a change (see **Changing items**).
  - **Already there:** before starting, she checks whether what is asked already exists (a budget line, task, team or shift with the same meaning). Then it is a change: she starts no run and proposes the change instead (see **Changing items**).
  - **Changing items (decided 15 December 2026, card 152):** the organizer should only have to talk to Mila. She proposes changes, removals and single adds herself, inside the turn, through a chat tool: no feature run, no extra model call, booked under `mila_chat`. Nothing changes until the organizer accepts.
    - **What:** everything that belongs to the current event (tasks, budget lines, teams, shifts, volunteers, assignments, planning rules, labels, promotion actions, files, the event's own details) and suppliers, which belong to the organization: such a proposal says "geldt voor alle events". The timetable follows when card 135 builds it; volunteers, assignments and planning rules when card 150 lets her read volunteers (until then she says she can't and links to the item). Never organization settings, members, roles or permissions (§14 Rule 3), the organizer's own account, or a previous edition. Actions that aren't edits (sending the schedule, opening registration, telling volunteers, archiving, inviting) are card 154.
    - **Adds:** a single item no feature covers ("maak leverancier Tentverhuur Peeters aan", "zet Jan op de shift Bar zaterdag"). Adds a feature covers (tasks, budget lines, teams and shifts) keep starting their "only what was asked" run.
    - **One item per proposal**, possibly several fields; a request about several items gives several proposals in one block, at most 20 (above that she asks to narrow it down). Only the fields the item's own edit form can change, a task's assignee included; on accept the server applies it through the same service, validation and permissions as the manual edit.
    - **Which item:** only one a read tool returned in that turn; when the words match more than one, she asks which.
    - **Shows:** each changed field as old → new ("Deadline: 12 dec → vr 19 dec"); long text shows the new version, the old one behind "toon vorige".
    - **Changed in the meantime:** the proposal keeps the old value of each field it changes. If one of them has changed by the time it is accepted, it is closed as outdated ("verouderd: de deadline is intussen gewijzigd") and nothing is written. Other fields don't matter. Removing an item closes the proposals that point at it.
    - **Removing:** only when the organizer asks, never her own idea, and only what the app itself can delete (not an event, not a supplier). The proposal is the confirmation: red, "Verwijderen", and it names what goes with the item ("2 budgetlijnen verwijzen naar deze taak", "3 vrijwilligers staan op deze shift"). Changes and adds she may also propose on her own (an expired deadline).
    - **Deciding:** in the chat only ("Wijzigen", "Verwijderen", "Toevoegen", "Niet nodig"), with a link to the item; the item's page shows nothing. A block with several gets "Alles wijzigen", which never includes a removal.
    - **Shifts after the schedule was sent:** accepting does what the manual edit does; changed volunteers get the usual notice flag on the planning board, and telling them stays a separate action. The proposal says who is affected.
    - **No undo:** accepted is final. The organizer can ask her to change it back; the proposal knows the old values.
    - **Evals:** the right item, asking when two match, only the named fields, no removal unasked, nothing for a previous edition.
  - **Hand-off:** a queued run doesn't hold the turn. She says what she started and the turn ends; a proposal block in the conversation, tied to the run, fills in live when the run is done (no model call), or shows the run's failure in Dutch. The turn stays succeeded. Drafting runs finish inside the turn.
  - **Deciding:** each proposal can be accepted or rejected in the chat ("Toevoegen", "Overnemen", "Niet nodig") or in place on its page; both stay in sync. A link to the page goes with each block. Allocation proposals show the volunteers by name. Answering a `question` in the chat marks it answered; the rerun it causes shows on the task page only.
  - **Run rules stay:** one unfinished run per feature; the same request joins the running run, a different one gets `run_busy` and she says she is still busy. A whole run from the chat dismisses that page's pending proposals like the button does; the older block shows them as replaced. "Only what was asked" is part of the request: the same words asked as a whole run are a different request. Task suggestions are the exception: they always keep to the request, so the flag isn't kept and the same words join the running run either way.
  - **Memory:** after a reload a block shows each proposal's current status. In the history sent to the model a block is one line ("5 taken: 3 toegevoegd, 1 niet nodig, 1 open").
  - **Usage:** the run is booked under its own feature, the turn under `mila_chat`; both count toward the monthly cap, only the turn toward the 60 per hour. At the cap she says so and starts nothing.
- **Who:** the same rights as managing the event's tasks. Archived events: the tab is hidden and the backend answers 409 to every chat request, her conversations included.
- **Later:** organizing tips with RAG (card 147, P0, after the chat), and searching inside all editions' data (P1).

---

## 8. P1 — First Major Release

### 8.1 Recurring Events

- Duplicate existing events.
- Reuse task structures.
- Reuse team structures.
- Reuse shift requirements.
- Reuse supplier references.
- Reset task and assignment statuses.
- Preserve historical financial data.

### 8.2 AI Event Planning

Generate suggested tasks based on:

- Event description.
- Event type.
- Event size.
- Previous events.
- Historical tasks.

AI suggestions must be reviewed before being saved.

### 8.3 AI Event Memory

Compare current events with previous editions.

Suggestions might include:

- Tasks frequently forgotten.
- Suppliers used previously.
- Staffing shortages.
- Budget differences.
- Tasks consistently completed late.

Historical suggestions must reference actual stored data.

### 8.4 Advanced Permissions

- Team Coordinator role.
- Team-specific access.
- Finance-specific permissions if needed.

Avoid implementing a fully customizable RBAC engine unless customer requirements justify it.

### 8.5 Volunteer Management Improvements

- Shift cancellation requests.
- Shift swap requests.
- Availability updates.
- Automated reminders.
- Calendar invitations.

### 8.6 Supplier and Expense Improvements

- Purchases.
- Supplier quotes.
- Payment status.
- Task-to-supplier relationships.
- Task-to-budget relationships.

### 8.7 Event Evaluation

At the end of an event, organizers can record:

- What went well.
- What went wrong.
- Missing equipment.
- Volunteer problems.
- Supplier issues.
- Budget lessons.
- Suggestions for next year.

This information becomes part of event memory.

### 8.8 Exports

- Volunteer schedule export.
- Task list CSV export.
- Basic budget export.

---

## 9. P2 — Future Features

Potential additions:

- AI invoice and supplier quote extraction.
- AI-powered budget analysis.
- Advanced constraint-based volunteer scheduling.
- OR-Tools scheduling service.
- Equipment and inventory management.
- QR-based volunteer check-in.
- Volunteer skills and qualifications.
- Advanced scheduling fairness.
- Supplier email drafting.
- Advanced event reports.
- Accounting integrations.
- Multi-event financial analytics.
- AI conversational event assistant.
- Professional event-management workflows.
- Larger event support.

None of these are required to validate the MVP.

---

## 10. Core User Journeys

### Journey A — Create an Event

1. Admin creates organization.
2. Admin invites another organizer.
3. Event Manager creates event.
4. Manager enters event details, and may give Mila documents to set up the rest from (§7.12).
5. Manager creates tasks.
6. Manager creates teams and shifts.
7. Manager publishes volunteer signup.
8. Manager monitors preparation dashboard.

Success criterion:

An organizer should be able to create a small event and publish volunteer registration in approximately 15 minutes without training.

### Journey B — Volunteer Registration

1. Volunteer opens event link.
2. Volunteer views available roles and shifts.
3. Volunteer enters name and email.
4. Volunteer selects availability.
5. Volunteer selects preferences.
6. Volunteer optionally writes additional comments.
7. Volunteer submits registration.
8. System confirms receipt by email.
9. Volunteer receives assignment confirmation when applicable.

No account required.

### Journey C — Volunteer Allocation

1. Organizer opens volunteer planner.
2. Organizer sees registrations.
3. Organizer selects automatic allocation.
4. Scheduling engine generates proposals.
5. System reports staffing gaps and conflicts.
6. Organizer reviews assignments.
7. Organizer manually adjusts assignments.
8. Organizer approves schedule.
9. System publishes assignments.
10. Volunteers receive confirmation emails.

### Journey D — Manage Event Finances

1. Organizer creates a budget item.
2. Organizer enters expected expense.
3. Organizer labels it (e.g. "Catering") and optionally links a preparation task.
4. Organizer picks the supplier, records the actual expense and attaches the invoice.
5. The budget tab shows estimated against actual income, expenses and result; the supplier's page shows the cost and the invoice next to earlier editions.

### Journey E — Repeat an Event (P1)

1. Organizer selects previous event.
2. Organizer chooses "Create new edition."
3. System duplicates relevant event structure.
4. Organizer reviews proposed tasks and shifts.
5. Organizer confirms suppliers and budget assumptions.
6. New event is created independently.
7. Historical data remains preserved.

---

## 11. Recommended Tech Stack

The project should use a modern TypeScript-first stack.

Priorities:

- Fast development.
- Strong type safety.
- Low operational complexity.
- Good developer experience.
- Reliable production deployment.
- Support for AI integrations.
- Easy maintenance by a solo developer.

### Frontend

**Next.js (App Router)**

- React.
- TypeScript.
- Tailwind CSS.
- shadcn/ui.
- React Hook Form.
- Zod.
- TanStack Table for data-heavy interfaces.

Use server components where appropriate.

Use client components for interactive interfaces.

Decided November 2026:

- **Versions:** Next.js 16 (App Router, Turbopack, Cache Components and Partial Prefetching on), React 19, Tailwind v4 (CSS-first config), shadcn/ui (Radix base, "Maia" preset, restyled), Node 24. With Cache Components, anything that reads the request (session, params) sits behind `<Suspense>`; the rest of each page is a prerendered static shell.
- **Typed client:** `@hey-api/openapi-ts` (fetch client + Zod plugin) generates the SDK and the Zod schemas from `backend/openapi.json` into `frontend/src/api/generated/`. The output is gitignored and regenerated on `predev`, `prebuild` and in CI.
- **One way to reach Nest:** the generated SDK is configured once (`src/server/api.ts`, hey-api `runtimeConfigPath`): every call forwards the session cookie, `X-Internal-Secret` and `x-forwarded-for`, and a non-2xx answer throws a typed `ApiError`. That file imports `server-only`, so the SDK can't end up in the browser, and a lint rule allows SDK imports only under `src/server/`. No TanStack Query and no browser calls to Nest. The only exception is the Better Auth React client, which calls `/api/auth/*` through the Next.js route handler.
- **Contract checks:** breaking backend changes fail `tsc` in CI (the client is generated from the committed `openapi.json`). At runtime, every SDK call validates its request body and its response with the generated Zod schemas; a mismatch is logged as a contract violation. Better Auth reads (not in OpenAPI) are validated with small schemas in `src/server/auth.ts`. `better-auth`, `auth`, `zod` and `typescript` come from the pnpm catalog in `pnpm-workspace.yaml`, so both apps always use the same version.
- **Reads and writes (the convention):**
  - **Reads** live in `src/server/<feature>/queries.ts` (`server-only`), named `getX`/`listX`, each a one-liner around `query(sdkCall())`. `query()` turns API errors into pages: 401 → `/login`, no active organization → `/onboarding`, 403 → forbidden, 400/404 → not found. Server components call them behind `<Suspense>`.
  - **Writes** live in `src/server/<feature>/actions.ts` (`'use server'` once at the top), named with a verb (`createX`, `updateX`, `archiveX`), always built with `actionClient` from `src/server/action-client.ts` (next-safe-action): `.metadata({ name, apiFields? }).bindArgsSchemas([...])?.inputSchema(schema).action(...)`. Actions contain only the happy path; `toActionError` turns every failure into `{ message, fields? }`.
  - **Forms** use `useActionForm(action, schema, { defaultValues, onSuccess })` (`src/hooks/use-action-form.ts`); buttons use next-safe-action's `useAction`. Field and form errors are shown with `FormFieldError` / `FormError`.
  - **Schemas** shared by a form and its action live in `src/features/<feature>/schemas.ts` (`xFormSchema`). Their messages are translation keys (`msg('eventForm.validation.nameRequired')`), never text, so the same schema works on client and server; the UI translates when it shows them.
- **URLs:** no organization in the URL (`/events`, `/events/[eventId]/tasks`). The active organization lives in the Better Auth session and is changed with the organization switcher.
- **Route protection:** middleware only checks that the session cookie exists (redirect to `/login`). The `(app)` layout checks the real session server-side and sends users without an active organization to `/onboarding`. Nest still enforces all authorization.
- **i18n:** `next-intl`, `nl-BE` only, no locale prefix in URLs, every string in `messages/nl.json`. Dates and money use `Intl` (`nl-BE`, EUR). 24h time.
- **Timezone:** every event is in `Europe/Brussels` for the MVP. Forms convert Brussels time to UTC. No timezone setting.
- **Event form:** a start date and time and an end date and time. On a single-day event an end time before the start time means it runs past midnight (end on the next day); a later end date makes a multi-day event. Optional setup start and teardown end widen the window shifts may fall in.
- **Active organization on login:** every new Better Auth session starts in the user's oldest organization (a `session.create.before` hook in `backend/src/auth/auth.ts`), so returning organizers land on their events.
- **Auth flows in the first slice:** signup → `/onboarding` (organization name only; slug generated from the name with a numeric suffix if taken, never shown) → `/events`. `/invitations/[id]`: log in or sign up first, then Accept/Decline; accepting sets that organization as active. Password reset (`/forgot-password`, `/reset-password`) is included and needs Better Auth's `sendResetPassword` on the backend. Organizer email verification is deferred until just before the pilot.
- **Layout:** organizer app uses the shadcn `Sidebar` (organization level: Events, My tasks, Suppliers, Members; the user menu at the bottom also switches organizations). It collapses to a sheet on mobile. Inside an event, the sidebar shows a way back to the events list, an event switcher (which keeps the section you're on) and the event's sections (Overview, Tasks, Planning, Files, Budget, Suppliers, Settings) instead. Public volunteer pages (`/e/[publicSlug]`, later `/v/[token]`) use their own minimal mobile-first layout.
- **Folder layout:**

  ```text
  frontend/
    src/
      app/(auth)/  app/(app)/  app/(public)/   thin routes
      server/                       everything server-only
        api.ts  api-errors.ts  query.ts  action-client.ts  auth.ts  env.ts
        <feature>/{queries.ts, actions.ts}   mirrors backend features
      features/<feature>/           UI: components + schemas.ts (shared with server/)
      components/ui/                shadcn components, restyled
      components/layout/            sidebar, event header, tabs
      hooks/                        use-action-form.ts
      api/generated/                generated SDK + Zod (gitignored)
      lib/                          format.ts, navigation.ts, auth-client.ts
      i18n/  messages/nl.json
    test/
      unit/                         Vitest, mirrors src/ paths
      e2e/                          Playwright
  ```

- **Dev workflow:** root `pnpm dev` runs Nest and Next in parallel. `frontend/.env.example` has `BACKEND_URL=http://127.0.0.1:4000` and `INTERNAL_API_SECRET`, validated with Zod at startup.
- **Quality gates:** oxlint (type-aware), Prettier, `tsc`, Vitest unit tests in `test/unit/` (money, dates, form mapping, action error mapping); tests never sit next to source files. One Playwright smoke test (signup → create organization → create event) runs locally, not in CI yet. CI frontend job: generate client → lint → typecheck → test → build → Docker build (`output: 'standalone'`).
- **First frontend slice:** scaffold + auth (signup, login, password reset, onboarding, invitations) + organizer shell + events list/create/edit, end-to-end against Nest.

### Backend

**NestJS 12 (ESM) on Node.js 24 LTS** — a separate API in `backend/`, built as a modular monolith.

Decided November 2026 (replaces the earlier Next.js + tRPC plan):

- **REST, with the Drizzle tables as the single source of truth.** Each feature derives its request/response Zod schemas from its tables with `drizzle-zod`. Nest validates them natively with `StandardSchemaValidationPipe` (`@Body({ schema })`), and `@nestjs/swagger` turns the same schemas into OpenAPI. The document is committed as `backend/openapi.json`, CI checks that it is up to date, and the frontend generates its typed client (and form schemas) from it. There is no shared code package between backend and frontend.
- **Next.js is the only way in (backend-for-frontend).** Browsers never call Nest. Next.js server components, server actions and route handlers call Nest with the typed client and forward the user's cookie. `/api/auth/*` is forwarded by a Next.js route handler (`frontend/src/app/api/auth/[...all]/route.ts`; a plain rewrite can't add the internal secret), so the session cookie stays first-party on the Next.js origin.
- **Nest is private.** It listens on a private network only, with CORS disabled. Every request must carry the shared `X-Internal-Secret` header (except `/api/health` and, outside production, the API reference). This is defense in depth: Nest still authenticates and authorizes every request itself.
- **pnpm workspaces**: `backend`, `frontend`.
- **CI** (GitHub Actions): format, lint (oxlint, type-aware), type checks, unit and integration tests (Testcontainers), migration and OpenAPI sync checks, and the Docker build.

Do not introduce microservices prematurely.

### Database

**PostgreSQL**

Hosted on **Neon** (pooled connection string for the app, direct one for migrations). Development uses a `dev` branch branched from production. Integration tests run against a throwaway Postgres 17 container (Testcontainers) that is started and removed with each test run.

ORM: **Drizzle ORM** (decided), via the first-party `@nestjs/drizzle` module.

Reasons:

- Strong TypeScript integration.
- SQL-oriented approach.
- Explicit schemas and migrations.
- Good control over database queries (e.g. concurrent signup capacity).

Migrations are generated with `drizzle-kit generate` and committed as SQL. Never use `drizzle-kit push` against Neon.

### Authentication

**Better Auth**

For:

- Organizer authentication.
- Sessions.
- Organization invitations.
- Role management integration.

Authorization and tenant isolation must be enforced on the server.

Decided approach:

- **Better Auth organization plugin** handles organizations, membership, the organization roles (`owner`/`admin` = Organization Admin, `member` = organizer) and expiring/revocable invitations.
- **Event-level access** is a small hand-written authorization module in `backend/src/authz`: pure policy functions plus Nest guards (`@OrgScoped()`, `@RequireEventAccess()`). Event Managers are rows in `event_member`. No CASL or external permission service until the P1 Team Coordinator role demands it.
- **Tenant isolation is application-level**: every repository method takes the `organizationId` it works in, and events of other organizations answer 404. No Postgres row-level security in the MVP; revisit after the pilot.

Volunteer access should use separately designed email-based access links rather than full application accounts.

### Email

**Resend**

For:

- Organization invitations.
- Registration acknowledgements.
- Assignment confirmations.
- Assignment updates.
- Future reminders.

Implemented in `backend/src/email` (see "Email" in the backend README):

- Templates are React Email components in Dutch (`nl-BE`, informal "je"), sharing one layout: preheader, wordmark, content card with one call to action and a fallback link, and a footer saying why the recipient got the email. The plain-text version is generated from the HTML.
- One entry point, `EmailService.send({ template, to, props, idempotencyKey })`. Adding an email means adding a template file and one registry line; delivery, retries and logging are shared.
- Every send is recorded in `email_delivery` before the provider is called. The same idempotency key never sends twice; the key is also passed to Resend.
- Temporary provider errors (network, 5xx, rate limits) are tried up to 3 times with a short backoff (0.5 s, 1.5 s), inside the request.
- `EMAIL_PROVIDER=console` (the development default) prints emails; `resend` sends them and is required in production.
- `pnpm email:dev` previews the templates; `pnpm email:test --to <address>` sends each one through the real pipeline.

Planned: emails will be sent in the name of the VolunteerOS AI agent once it has a name and persona (sender name and copy are configurable per template).

### Background Jobs

Use a durable background-job system: **pg-boss** (decision below).

Required capabilities:

- Retries.
- Idempotency.
- Scheduled execution.
- Error tracking.
- Reliable email delivery.

**Decision (November 2026): emails are sent inside the request.** The only emails when this was decided were organization invitations and password resets, both sent while the user waits. They are sent inside the request, with quick retries and an idempotency key, and every send is logged in `email_delivery`. If sending fails after the retries, the request fails, so the organizer knows to try again (a failed invitation is canceled, never left pending).

**Open:** whether scheduled and bulk emails move to a job queue. Sending the schedule already emails every volunteer, one by one inside the request, which is the moment this was to be decided. pg-boss (below) runs already; nothing is decided for emails. A worker would call the same `EmailService.send`, so templates and the delivery log stay as they are.

**Decision (November 2026): pg-boss**, for the AI agent's runs, which start on their own (an event is created, a question is answered). Chosen over Graphile Worker and the hosted services because:

- it can add a job inside the caller's Drizzle transaction (`fromDrizzle(tx, sql)`), so a job exists exactly when the change that caused it commits;
- it has time-zone aware cron that is safe with several app instances, singleton keys, and retries with backoff;
- it is actively maintained and needs no new infrastructure.

How it is set up (`src/jobs`):

- It runs inside the Nest process (`JOB_WORKERS=on`) and keeps its tables in its own `pgboss` schema, which drizzle-kit doesn't manage.
- It connects over `DATABASE_URL_UNPOOLED`: Neon's pooler runs in transaction mode, which breaks the queue's session locks and LISTEN/NOTIFY.
- Tests set `JOB_WORKERS=off`: jobs are still added, but nothing processes them.
- Emails still go out inside the request, as decided above.
- Scheduled jobs use pg-boss cron in Europe/Brussels time (`JobsService.schedule`). The first one is the daily file cleanup (`upload-cleanup`, 03:30): see "File storage" under Hosting.

### AI

Use a provider abstraction around schema-validated LLM calls.

Start with one model/provider rather than building complex multi-model infrastructure.

AI features should use:

- Structured outputs.
- Zod validation.
- Explicit tool contracts.
- Logging.
- Evaluation datasets.
- Human review.
- Safe deterministic fallbacks.

**Decision (November 2026, confirmed 8 December 2026): the Vercel AI SDK, behind our own `ai` module in Nest, with OpenAI or Anthropic (Claude) as the provider. No agent framework (Mastra and the like); see `docs/adr/0001-agent-loop-on-ai-sdk-not-mastra.md`.**

- **Why:** the hard parts of the agent are ours: grounded context, authorization, suggestion cards, evals and cost control. A framework would mostly duplicate what Nest, Drizzle and the activity log already do. The AI SDK is a library: it drops into a Nest service, validates structured output with Zod, reports token usage, ships mock models for tests, and streams to the frontend. Mastra has its own agent loop, so adopting it would replace our model calls.
- **Decided 8 December 2026, without the planned spike (card 143).** Mila's chat agent (§7.13) is built on the AI SDK's own tool loop (`streamText` with tools) inside Nest. Mastra would add its own tables outside Drizzle, a second job system next to pg-boss, its own auth and frequent breaking releases, and the advantages don't outweigh that. Conversations, memory and RAG (tips about organising, as Markdown in the repo, searched with pgvector on Neon; a P0 card of its own, after the chat) are built on Drizzle. The chat only creates the same proposals as the features do; the organizer accepts them.
- **The chat in the browser (decided 8 December 2026):** the AI SDK's `useChat` (`@ai-sdk/react`) reads her answer as the AI SDK's UI message stream, and the chat is drawn with AI Elements (Vercel's chat components on shadcn/ui, copied into `frontend/src/components/mila/elements` and restyled as Mila). Same SDK on both sides, so one stream protocol; TanStack AI was considered and left out: a second AI library next to the AI SDK, and not yet 1.0.
- **Models in code, the provider in env:** each feature has its own primary model and fallback per provider in `src/ai/model-catalog.ts`, because features differ in what they need. `AI_PROVIDER` (`openai` or `anthropic`) picks which provider's models are used; switching is changing that one line and restarting. Each provider needs its own key (`OPENAI_API_KEY`, `ANTHROPIC_API_KEY`); without the chosen provider's key the AI features are off and the app works without suggestions. When the other provider's key is set too, a feature falls back to that provider's model when the primary fails. `MODEL_PRICES` converts token usage to euro cents for both, so the cap holds whichever answers.

**Mila (decided November 2026).** The agent is presented as Mila, with her picture (`frontend/public/mila_pf.png`) and her own purple colors (`--mila-*` in `globals.css`), so everything the AI proposes is recognisable at a glance. Her building blocks are in `frontend/src/components/mila`: MilaBar (with a live status), MilaAskDialog, MilaInput, MilaProposal (the dashed surface), MilaDecisionButtons, MilaHint, MilaAddAll, MilaPanel, MilaBubble (her questions), MilaThinking, MilaBadge and MilaAvatar, plus the `mila` and `mila-soft` button variants. Use them wherever AI shows up in the app. The prompts speak as Mila.

**The same everywhere (decided 1 December 2026):**

- **Where:** her bar above the content, her proposals in place (list, board, table or timeline), dashed and with the badge "Voorstel van {name}". No side panel and no checkboxes to select. One exception: the document review (§7.12) is a page of its own where the organizer switches proposals on and off.
- **Words and icons:** Plus "Toevoegen" for something new, Check "Overnemen" for a change to something that exists, Pencil "Bewerken en toevoegen" (a dialog), X "Niet nodig", and "Alles toevoegen (n)" in the bar. No success toast: the item appearing in place is the feedback.
- **Voice:** she speaks in the first person, and her name always comes from `{name}`. Help text without her picture next to it is neutral.
- **Archived events:** she isn't shown at all, and the backend refuses every request to her and every accept with a 409.
- **Code:** the shared hooks are in `features/ai`, each page's own part in `features/{tasks,planning,budget,promotion}/mila`.

**Mila helps with tasks in two ways (November 2026):**

- **"Zoek ontbrekende taken":** a task-suggestion run in the background. Mila compares the event with last year and with events like it, and her suggestions are decided on one by one.
- **"Help me taken maken":** the organizer types or pastes their own list. Mila turns it into tasks while they wait (`task_drafting`, `POST /events/:id/ai/task-drafts`): titles, deadlines resolved from "tegen 1 dec", members matched by name, and tasks that already exist flagged. The organizer checks and edits them in the dialog, and nothing is created until they click "Maak N taken aan". The created tasks carry the drafting run as their source in the activity log.
- **On the task page** Mila is one line above the board (`MilaBar`), and her suggested tasks stand in the list and in the board's first column as dashed proposals; her questions and event fields are cards above it. **On the overview** she speaks inside the cards, at most one highlighted hint at a time, and "Vraag Mila" opens her Mila tab (§7.2, §7.13).

How the agent works (`backend/src/ai`):

- **Runs.** Every AI action is a run (`ai_run`), queued as a pg-boss job and done in the background.
  - Triggers: creating an event (in its transaction), answering a question, or the organizer asking ("Zoek ontbrekende taken").
  - An event never has two unfinished runs of the same feature. Asking the same again returns the one that is busy; asking something else answers 409 (`run_busy`).
  - Exactly one worker claims a run. A run whose worker stopped is taken over by the job's retry, and the worker that lost it can't save anything any more. One that is unfinished for 30 minutes counts as lost (checked every 10 minutes and at the next request).
  - A failed run says why (`failure_reason`): `cap_reached`, `unavailable` or `failed`. A run nobody asked for stops at 80% of the cap and isn't reported on the page.
  - The result and the run's success are saved in one transaction. A question answered during a task-suggestion run queues another one, since its prompt didn't have the answer.
  - Drafting (`task_drafting`, `rule_drafting`) runs while the organizer waits, as a run without a job.
  - The page learns that a run started or ended through Server-Sent Events (`GET /events/:id/ai/stream`). Next.js proxies that stream (`app/api/events/[eventId]/ai/stream`), so Nest stays private. Postgres LISTEN/NOTIFY carries the updates between backend instances.
- **One shape per feature.** Each feature has its own folder with a thin controller and service, `*.api-schemas.ts` (HTTP), `*.output-schema.ts` (what the model returns) and pure context, prompt and plan files. A queued feature adds a `FeatureRunner` (`load`, one `generate`, `persist`); `AiRunExecutor` does what is the same for all. Asking is `POST /events/:id/ai/<feature>`, accepting is under `<feature>/accept…`, rejecting is shared.
- **One call, context gathered in code.** (The document review, §7.12, makes four side by side.)
  - A context builder turns the event, its previous edition, its tasks, the agent's memory and earlier answers into numbered records (E, P1, T1, M1). Ids never reach the model.
  - The model returns one Zod-validated object.
  - Tool calling is for the chat later; MCP is not planned yet.
- **Server-side rules (the planner).** The model's output only becomes suggestions after the planner, a set of pure, unit-tested functions.
  - Every task, field value and memory must cite a record that was sent; otherwise it is dropped.
  - Tasks that already exist are skipped.
  - At most 3 questions are open per event.
  - A field is never overwritten.
  - Due dates are counted back from the event start.
- **Suggestions (`ai_suggestion`).** One table for every kind: `task_suggestion`, `question`, `update_event`, `promo_action` (§7.11), `team_suggestion`, `shift_change`, `planning_rule` and `allocation` (§7.7.1), `budget_line` and `budget_insight` (§7.9), and `document_proposal` (§7.12), which only its document review shows.
  - Payloads are validated per kind when they are saved.
  - A dedup key per event means a rejected suggestion doesn't come back, unless the organizer asks for it again in an instruction (budget, shifts, promotion). A suggestion whose cause went away (the task was created by hand, the field was filled in) is closed as `dismissed_stale`.
  - The agent never changes domain data. Accepting runs the normal service as the organizer, in the same transaction, and the activity log records the suggestion as the change's source (`source_type`, `source_id`).
  - Answering a question fills in the event field it is about, or else becomes a memory.
- **Memory (`ai_memory`).** Facts that have no field on the event, at event or organization level.
  - The agent writes them without approval (its own notes, not domain data).
  - Event memories are copied to the next edition.
  - They are hidden from the normal screens; owners and admins see and delete them under Instellingen › Mila.
- **Costs (`ai_usage`).** One row per model call, with tokens and cost.
  - Each organization has a monthly cap (`AI_MONTHLY_CAP_CENTS`, default €10).
  - Runs the organizer didn't start stop at 80% of it.
  - On an invalid output the model is retried once; then the fallback model (if any) is tried; then the run fails and nothing changes.
- **Who.** Everything on an event needs the same rights as managing its tasks: owners, admins and the event's managers. Usage is visible to owners only.
- **Evals.**
  - The planner and context builder have unit tests (no model).
  - `pnpm ai:eval` runs live cases (`src/ai/evals`) against the configured models with code-based checks and a cost limit. They use `generateStructured`, the same function as the app, so timeouts and retries are the same; each configured model is tested on its own, without falling back; `AI_EVAL_ONLY` picks the sets.
  - CI runs it only on pull requests that touch `backend/src/ai`.
  - Bump the prompt version on every prompt change.
  - **Fixed dates.** Every case sets its own `today`, and the prompt tells the model that date; context builders and planners take `today` as an argument and never read the clock (only the services call `todayInBrussels()`). So a case dated 2026 runs the same in 2030. Keep it that way: a new case states its `today`, and a planner that needs the date gets it passed in. Integration tests that go through the services (which do read the clock) put their events relative to now (`inDays(…)`) or far ahead, never just a few weeks out.

### Scheduling Engine

MVP:

TypeScript scheduling service using deterministic rules.

Future:

Google OR-Tools if more advanced optimization becomes necessary.

The scheduling engine should remain logically separate from LLM interpretation.

### Hosting

Constraint: Next.js and Nest must run **on the same platform with private networking** (e.g. Railway or Fly.io; provider chosen near the pilot), because Nest is not exposed to the internet. Vercel-hosted Next.js cannot reach a private Nest service. Both apps ship as Docker images.

Recommended initial approach:

- Next.js and Nest on one platform with private networking.
- Managed PostgreSQL: Neon.
- Object storage: Cloudflare R2 (see below).
- Managed email provider.
- Managed background jobs.

Keep deployment simple.

**Decision (November 2026): Cloudflare R2 for files**, for attachments on events and tasks (quotes, floor plans, receipts). Chosen over AWS S3 because its free tier (10 GB stored, a million writes a month) covers the pilot and downloads are free. It is used only through the S3 API (`@aws-sdk/client-s3`), so moving to S3 or another S3-compatible store is a configuration change.

How it works (`src/storage`, `src/features/uploads`):

- **Buckets**: `volunteeros` (production) and `volunteeros-dev` (local development). Credentials are the `R2_*` variables; without them uploads are off and the app works without files. Each bucket needs a CORS rule allowing `PUT` from the app's origin.
- **Uploads and downloads never pass through Nest or Next.js** (Nest only reads the documents Mila reads, §7.12). Nest checks the file and signs a 5-minute upload URL; the browser PUTs the file straight to R2 (type and size are signed, so anything else is refused); Nest then checks what arrived and lists it. A file that differs is thrown away.
- **Downloads** go through a Next.js route (`/api/events/[eventId]/uploads/[uploadId]`) that asks Nest for a 5-minute signed link, after the access check, and redirects to it. Links are only made on click. Images and PDFs open in the browser; everything else downloads.
- **Keys** are `orgs/{organizationId}/uploads/{uploadId}`: no file names (they can hold personal data) and one prefix per organization.
- **Limits** (code constants, `upload-rules.ts`): 25 MB per file; PDF, JPEG, PNG, WebP, HEIC, Word, Excel, PowerPoint, OpenDocument text and spreadsheet, CSV and plain text, with an extension matching the type. SVG and HTML are refused: they can run scripts. 1 GB per organization, counting files still being uploaded.
- **Who**: everyone who can see an event sees its files; managers add and change them. Budget entry files follow the same rule. Task files follow the task: whoever sees the task sees them, its assignee may add them, and the uploader may change their own.
- **Deleting** soft-deletes the row (logged) and frees the space at once. The daily cleanup job removes the object from R2 30 days later and sets `purged_at`; uploads never confirmed are removed after a day. Rows are never removed. Deleting a task or a budget entry deletes its files.

Not built yet, on purpose:

- **Virus scanning** (known debt). Only signed-in organization members upload, script-capable types are refused, and non-image files always download instead of opening. Revisit before volunteers can upload.
- **Mila reading attachments** (e.g. amounts from receipts): a later AI feature. She will read the documents given when creating an event (§7.12).
- **Removing an event's or organization's files**: events are archived, not deleted, and organizations can't be deleted, so nothing triggers it yet. It belongs with the GDPR erasure work (§14 Rule 6, §15).
- Thumbnails, versions and moving a file to another task or event.

### Monitoring

Use:

- Sentry for error tracking.
- Structured application logging.
- AI request tracing.
- Basic usage analytics.
- Email delivery logs.

Never log sensitive volunteer data unnecessarily.

### Testing

Use:

- Vitest for unit and integration tests.
- Playwright for end-to-end testing.
- Database integration tests.
- Dedicated scheduling algorithm tests.
- AI structured-output evaluations.

Priority test areas:

- Organization isolation.
- Authorization.
- Volunteer registration.
- Concurrent signup capacity.
- Scheduling constraints.
- Email idempotency.
- Monetary calculations.

---

## 12. High-Level Architecture

Start with a modular monolith.

Repository layout:

```text
backend/                 NestJS API (private, reached only via the Next.js server)
└── src/
    ├── config/          env validation (Zod)
    ├── db/              Drizzle schema + committed SQL migrations
    ├── auth/            Better Auth instance, global AuthGuard, @Public/@CurrentUser
    ├── authz/           org context, event policies, guards
    ├── email/           EmailService (console in dev, Resend in production)
    ├── common/          health check, internal-secret middleware
    └── features/
        └── events/, …   controller → service → repository; the full layout is in backend/README.md
frontend/                Next.js (App Router): UI + server-side calls to the backend,
                         through a client generated from backend/openapi.json
```

Each feature should contain its own:

- Business logic.
- Validation schemas.
- Data access.
- API procedures.
- Components where appropriate.
- Tests.

Avoid tightly coupling AI logic directly to UI components.

---

## 13. Initial Database Entities

### Organization

- id
- name
- slug
- createdAt
- updatedAt

### User

- id
- name
- email
- emailVerified
- createdAt

Authentication-related tables are managed by the authentication solution.

### UserProfile

Implemented as `user_profile`: personal details, one row per user (`userId` is the key), created on the first save and deleted with the user. Kept out of Better Auth's user table, so they never travel in the session.

- userId
- phone (E.164)
- street, houseNumber, box, postalCode, city, country (ISO 3166-1 alpha-2): all set or all empty, only box optional
- birthDate
- createdAt
- updatedAt

### OrganizationMember

- id
- organizationId
- userId
- role

### Event

- id
- organizationId
- name
- eventType (market, festival, party, quiz, meal, sports, camp, trip, other)
- description
- location
- startsAt
- endsAt (may be days later: a festival weekend is one event)
- status
- previousEditionId (the earlier event this one continues; editions form one chain, in date order)
- expectedAttendance
- actualAttendance
- retrospective (lessons learned, for the next edition)
- createdAt
- updatedAt

### EventAudience (§7.11)

- id
- eventId (one per event; copied to the next edition)
- audiences (fixed list)
- description
- ageMin, ageMax
- region
- entryPriceCents (0 is free entry, empty is not filled in)
- pitch
- promotionBudgetCents

### EventMember

- id
- eventId
- userId
- role

### Task

- id
- eventId
- title
- description
- status (todo, in_progress, done)
- priority (low, medium, high)
- dueDate (a calendar day)
- assigneeUserId (an organization member) or assigneeName (someone without an account), never both
- createdByUserId
- createdAt
- updatedAt

### Label

Implemented as `label`: an event's labels, shared by its tasks and budget entries (one list per event, managed from both pages). Deleting a label takes it off everything that carries it; the app says how many tasks and budget entries that are first.

- id
- eventId
- name (unique per event, ignoring case)
- color (gray, red, orange, yellow, green, teal, blue, purple)

### TaskLabelLink

- taskId
- labelId

### BudgetEntryLabelLink

- budgetEntryId
- labelId

### TaskAssignmentRequest

- id
- taskId
- userId (the member asking)
- status (pending, approved, declined, cancelled)
- createdAt

### Team

- id
- eventId
- name
- description
- defaultMeetingPoint

### Shift

- id
- eventId
- teamId
- meetingPoint
- startsAt
- endsAt
- capacity

### Volunteer

- id
- organizationId
- name
- email (optional for people added by hand; unique per organization when set)
- phone
- createdAt

Volunteers do not need authenticated user accounts.

### VolunteerApplication

- id
- eventId
- volunteerId
- source (public link or added by hand)
- availableShiftIds (the shifts the volunteer can do)
- wholeEvent (available for the whole event)
- preferredTeamId
- notes
- consentedAt
- notifiedSchedule (the confirmed shifts last emailed, to know who changed)
- createdAt

### Assignment

- id
- applicationId
- shiftId
- status
- assignedByUserId
- createdAt

Statuses:

- Proposed.
- Confirmed.

Unassigning soft-deletes the assignment. Accepting Mila's allocation creates proposed assignments by the organizer; the activity log keeps her proposal as their source.

### PlanningRule

- id
- organizationId
- eventId (null: an organization rule about the person, for every event)
- kind (not_team, only_team, never_together, max_shifts, not_before, not_after, prefers_team, prefer_together)
- volunteerId, otherVolunteerId (pair rules)
- teamName, maxShifts, time (by kind)
- source (organizer, volunteer_note)
- copiedFromId (copied from the previous edition)
- createdByUserId
- createdAt

### Supplier

Implemented as `supplier`. Never deleted: archived instead.

- id
- organizationId
- name (unique per organization, ignoring case)
- category (fixed enum)
- contactName, email, phone, website, notes
- createdByUserId
- createdAt, updatedAt, archivedAt

### Upload

Implemented as `upload`, with what a file is attached to in one link table per owner: `event_upload`, `task_upload` and `budget_entry_upload` (`uploadId` is their primary key, so a file has one owner). See "File storage" under §11 Hosting.

- id
- organizationId
- storageKey
- name, mimeType, sizeBytes
- status (pending / ready)
- uploadedByUserId
- deletedAt, purgedAt (the object was removed from storage)

### BudgetEntry

Implemented as `budget_entry`. Labels through `budget_entry_label_link`, files through `budget_entry_upload`.

- id
- eventId
- taskId (nullable)
- supplierId (nullable)
- title
- type (income / expense)
- estimatedCents (nullable integer)
- actualCents (nullable integer; at least one of the two is set)
- notes
- createdByUserId
- createdAt, updatedAt, deletedAt

### EmailDelivery

Implemented as `email_delivery`: an append-only log, without soft delete.

- id
- organizationId (nullable: a password reset belongs to no organization)
- eventId (nullable)
- recipient
- template (text, so adding an email needs no migration)
- subject
- status (pending / sent / failed)
- idempotencyKey (unique)
- providerMessageId
- attempts
- lastError
- createdAt
- updatedAt
- sentAt

### ActivityLog

Implemented as `activity_log`; see "Activity log" in the backend README.

- id
- organizationId (nullable: changes to a user's own account belong to no organization; entityType is then `user`)
- eventId (nullable: organization-level changes)
- actorType (user / volunteer / system / ai)
- actorId
- onBehalfOfUserId (the user an AI agent acted for)
- sourceType, sourceId (where a person's change came from: `ai_suggestion` when they accepted one)
- action
- entityType
- entityId
- changes (field names; values only for non-personal fields)
- createdAt

### MilaHintDismissal

Implemented as `mila_hint_dismissal`: a Mila hint on the event overview that a user put away (§7.2). UI state, not domain data, so it is hard-deleted along with its user or event.

- userId
- eventId
- hintKey
- fingerprint (the situation it was dismissed in; a new one brings the hint back)
- dismissedAt

Every deletion is a soft delete (`deleted_at`). The only planned exception is GDPR erasure of personal data.

This is an initial conceptual model.

Relationships, indexes, constraints, privacy requirements, and normalized structures should be refined before implementation.

---

## 14. AI Architecture and Principles

### Rule 1: AI does not own business logic

AI can interpret, summarize, and suggest.

Deterministic services validate and execute operations.

### Rule 2: Structured output

All AI outputs affecting application data must follow defined schemas.

Never directly trust model-generated JSON.

### Rule 3: Human approval

AI must not independently:

- Publish volunteer schedules.
- Change confirmed assignments.
- Send consequential emails.
- Approve financial expenses.
- Modify organization permissions.

### Rule 4: Grounding

AI suggestions based on historical events must reference actual stored records.

Do not invent previous costs, suppliers, or decisions.

### Rule 5: Evaluation

Maintain a small evaluation dataset for AI features.

Measure:

- Extraction accuracy.
- Invalid outputs.
- Missing information.
- Scheduling conflicts.
- Organizer override frequency.
- Accuracy of historical suggestions.

### Rule 6: Privacy

Minimize personal data shared with AI providers.

Avoid processing unnecessary sensitive information.

Design data retention and deletion from the beginning.

**Known debt (November 2026), a pilot gate.** For now each AI feature sends what it needs, names included, to OpenAI directly, with no data processing agreement, EU residency or minimization checks. Before real volunteer data goes in (the pilot), the GDPR pass must be done:

- data processing agreements with every provider used;
- EU data residency;
- data minimization in the context builders, and in the quotes from source documents that stay with the proposals (§7.12);
- `ai_memory`, `ai_suggestion` and Mila's conversations (§7.13) in the delete-and-anonymize flow;
- Mila's chat reads volunteers in full, contact details and notes included (§7.13, decided 9 December 2026): only EU-hosted models for it.

---

## 15. Privacy and Security

VolunteerOS will process personal information.

Essential requirements:

- GDPR-aware processing.
- Clear privacy notices.
- Appropriate legal basis for processing.
- Secure authentication.
- Role-based authorization.
- Organization-level data isolation.
- Expiring volunteer access links.
- Rate limiting on public forms.
- Protection against spam and automated abuse.
- Personal data deletion workflows.
- Data retention policies. Deleted files stay 30 days in storage, then are removed (see "File storage" under §11).
- Secure storage and transmission.
- Minimal data collection.
- Audit logging for consequential actions.

Pay particular attention to youth associations where volunteers may be minors. Nobody under 13 can enter a birth date (Belgian age of digital consent); once age-restricted assignments exist, an unknown birth date counts as a minor.

Public registration forms must never expose other volunteers' information.

---

## 16. Competitor Landscape

### Twizzit

Website: https://www.twizzit.com/

Strengths:

- Association management.
- Members.
- Volunteer planning.
- Automatic matching.
- Communication.
- Financial functionality.

Potential VolunteerOS differentiation:

A simpler event-first interface without the overhead of a broad association management system.

### eventplanner.net

Website: https://www.eventplanner.net/

Strengths:

- Event task management.
- Supplier management.
- Budgets.
- Reusable event templates.
- Professional event planning.

Potential differentiation:

Volunteer-first workflows, lightweight onboarding, and AI-assisted recurring event planning for community organizations.

### Stamhoofd

Website: https://www.stamhoofd.be/

Strengths:

- Youth association management.
- Membership administration.
- Registrations.
- Organization permissions.

Potential differentiation:

Focused event operations rather than general association administration.

### Strobbo

Website: https://strobbo.com/

Strengths:

- Scheduling.
- Availability tracking.
- Volunteer and workforce planning.

Potential differentiation:

Integrating event preparation, budgets, suppliers, and volunteer coordination without professional workforce complexity.

### SignUpGenius

Website: https://www.signupgenius.com/

Strengths:

- Simple signup.
- Account-free registration.
- Shift management.
- Reminders.

Potential differentiation:

An integrated organizer workspace beyond signup forms.

### Rosterfy

Website: https://www.rosterfy.com/

Strengths:

- Large-scale volunteer management.
- Automation.
- Advanced scheduling.
- AI initiatives.

Potential differentiation:

Simplicity and affordability for small community organizations.

### Competitive Strategy

Do not try to compete with every feature offered by mature products.

Focus on:

1. Simplicity.
2. Fast onboarding.
3. Integrated event operations.
4. Account-free volunteer participation.
5. Useful AI assistance.
6. Reusable event knowledge.
7. Affordable organization-based pricing.

These differentiators are hypotheses and must be validated.

---

## 17. UX and Design Principles

### Simple by Default

The platform must be approachable for nontechnical organizers.

Avoid unnecessary configuration.

### Event-Centered Navigation

Users should quickly access:

- Overview.
- Tasks.
- Volunteers.
- Budget.
- Suppliers.
- Settings.

### Desktop and Mobile

Organizers may primarily plan on desktop.

Volunteers will often register on mobile.

The application must be responsive.

### No Forced Accounts for Volunteers

This is a non-negotiable product principle.

### Clear Statuses

Use understandable labels and visible progress.

Examples:

- 12 of 15 volunteer positions filled.
- 8 of 12 tasks completed.
- €420 spent from €600 estimated expenses.

### Visual Style ("Lagune", decided November 2026)

Friendly and community-like, deliberately not the default shadcn / Linear / Notion look. Simple, uncluttered screens.

- **Light mode only** for the MVP. Every color is a CSS variable, so dark mode can be added later.
- **Colors are defined in one place:** a single block of brand variables in `frontend/src/app/globals.css`. shadcn's semantic variables (`--primary`, `--ring`, `--sidebar`, …) only reference these brand variables, never raw hex values.

  | Token | Value | Use |
  | --- | --- | --- |
  | `--brand-primary` | `#147A90` | Button fills, active tab (white text passes AA) |
  | `--brand-primary-bright` | `#1A9DB8` (pacific cyan) | Links, focus rings, highlights |
  | `--brand-secondary` | `#43B3AE` (verdigris) | Secondary actions, progress bars, selected states |
  | `--brand-tint` | `#E3F0ED` | Light surfaces: sidebar, soft buttons, selected rows |
  | `--brand-tint-strong` | `#7FB3AA` (muted teal) | Borders of checkboxes, avatars, subtle accents |
  | `--brand-accent` | `#F28C6B` (coral), text `#4A1E10` | Sparingly: main public call to action, "new" badges |
  | `--background` | `#FAF7F2` (warm cream) | Page background; cards are white on top |
  | `--foreground` | `#1F3B3F`, muted `#5B7376` | Teal-tinted text |

- **Status colors are separate from the brand colors:** green `#2E9E5B` = done or filled, amber `#B7791F` = due soon or partly filled, red `#C2453D` = overdue or unfilled (each with a light background tint).
- **Type:** Nunito everywhere (via `next/font`), headings at weight 800.
- **Shape:** one radius for cards, panels, dialogs and the sidebar's menu items: `--card-radius` in `globals.css` (`rounded-card`), so they can all be rounded more or less in one place. Floating menus (dropdowns, popovers, tooltips), small tiles and selectable options keep their own rounding. Pill-shaped buttons, tabs and badges, soft shadows instead of hard borders, 44px buttons and inputs, generous padding. One primary action per screen. Tables only where they really pay off.
- **Modals for creating and editing (decided November 2026, revised 24 November 2026):** creating something new and looking at or editing something that exists both open a centered modal (`components/ui/dialog.tsx`); side sheets were too narrow for a task's or a budget line's details. Sizes: `default` for a short create form, `md` for an edit form (a task, a budget line, a supplier, a team, a shift, a volunteer, labels), `lg` for a whole workspace (Mila, opened from the event overview). An edit modal is one scrolling column: the form, then the files, then one row with "Opslaan" on the left and the other actions (delete, …) on the right. No inline editing and no side columns in modals: every record saves the same way. The side sheet stays only for the mobile sidebar; Mila's suggestions stand in place (§11).
- **Icons:** Lucide, placed in soft colored circles for empty states, dashboard cards and section headers. No custom illustrations in the MVP.
- **Public volunteer pages:** same tokens, lighter feel. A colored header with soft circles and the form on a rounded sheet, large touch targets, a coral submit button.
- Reference prototype: https://claude.ai/artifact/VNcfaPKRXKhxBER4zfvJ6a (variant A).

### AI Must Be Explainable

When AI suggests an action, users should understand why.

Examples:

- "This volunteer indicated availability after 18:00."
- "This supplier was used for last year's edition."
- "The suggested expense is based on last year's actual cost."

---

## 18. MVP Success Criteria

Initial pilot goals:

- At least 3 organizations test VolunteerOS.
- At least 2 pilot organizations are outside the founder's organization.
- At least 50 real volunteer registrations.
- Small event setup possible in approximately 15 minutes.
- At least 2 of 3 pilot organizers express genuine intent to reuse it.

Operational measurements:

- Time required to create an event.
- Time required to prepare volunteer schedules.
- Signup completion rate.
- Number of unfilled shifts.
- Number of manually corrected assignments.
- Number of organizer support questions.
- Email delivery success.
- Repeat use.

These numbers are validation targets, not guaranteed outcomes.

The most important question:

**Does VolunteerOS save organizers meaningful time compared with their existing workflow?**

---

## 19. Development Roadmap

### Phase 0 — Validation

Before substantial development:

- Interview at least 5 event organizers.
- Review their existing workflows.
- Study their spreadsheets and planning documents.
- Identify their biggest recurring problems.
- Confirm the highest-value MVP workflows.

### Phase 1 — Foundation

Build:

- Next.js project.
- Database schema.
- Authentication.
- Organizations.
- Organization invitations.
- Events.
- Task management.
- Event dashboard.

### Phase 2 — Volunteer Management

Build:

- Teams.
- Shifts.
- Public registration.
- Volunteer applications.
- Manual scheduling.
- Registration acknowledgements.
- Assignment publishing.
- Email confirmations.
- Secure volunteer access.

This phase should deliver the first end-to-end usable product.

### Phase 3 — Integrated Operations

Build:

- Basic budgets.
- Income and expenses.
- Supplier directory.
- Suppliers on budget entries.
- Financial dashboard.
- AI preference extraction.
- Automatic scheduling suggestions.

### Phase 4 — Pilot

- Test with real event organizers.
- Gather feedback.
- Fix usability problems.
- Improve reliability.
- Measure actual usage.
- Avoid adding unrelated features.

### Phase 5 — V1

Based on customer feedback:

- Recurring event templates.
- AI event planning.
- Event memory.
- Team coordinators.
- Shift change requests.
- Improved budgets and supplier workflows.

---

## 20. Monetization Hypothesis

A possible future pricing model:

### Community — Free

- One active event.
- Basic tasks.
- Volunteer registration.
- Basic scheduling.

### Organization — Paid

Indicative price: €9–19/month.

Potential features:

- Multiple events.
- Historical events.
- Advanced budget features.
- Suppliers.
- AI assistance.
- Templates.

### Larger Organizations

Custom pricing or event-based pricing.

These prices are hypotheses.

Do not implement subscriptions or payment infrastructure during MVP development.

Validate willingness to pay first.

Avoid per-volunteer pricing.

---

## 21. Explicit Non-Goals

Do NOT build the following during the MVP:

- Full organization ERP.
- Member subscription management.
- General accounting software.
- Payroll.
- Professional staffing contracts.
- Ticketing.
- Internal messaging/chat.
- Complex inventory management.
- Native mobile applications.
- Fully customizable permissions.
- Complete form builder.
- Advanced AI agents.
- Autonomous financial actions.
- Multi-provider AI orchestration.
- Custom infrastructure unnecessarily.
- Microservices.
- Complex billing systems.
- Professional event-company features.

Avoid premature abstraction and overengineering.

---

## 22. Development Principles

1. Build for real users, not just a portfolio.
2. Prioritize practical workflows over impressive features.
3. Keep the MVP small enough for a solo developer.
4. Prefer established libraries over custom infrastructure.
5. Use TypeScript consistently.
6. Maintain strict validation at system boundaries.
7. Keep business logic separate from AI logic.
8. Keep organization data isolated.
9. Design mobile-first volunteer experiences.
10. Write meaningful tests for critical workflows.
11. Ship functional vertical slices.
12. Collect feedback from real event organizers.
13. Don't build P1/P2 features before validating P0.
14. Avoid premature scaling optimizations.
15. Keep the product useful when AI services are unavailable.

---

## 23. Open Decisions

The following decisions are NOT final:

- Exact hosting provider.
- Whether and when emails move to a job queue (see "Background Jobs").
- A platform admin role (VolunteerOS staff, above organization owners) with admin features such as an in-app log of every sent email. Until then, the React Email preview server and the `email_delivery` table serve that purpose.
- Final authentication integration details.
- The framework for Mila's chat: the AI SDK or Mastra, decided by the spike in the chat ticket (see "AI" in section 11).
- Whether budget functionality needs simplification.
- Exact scheduling algorithm.
- Exact organization pricing.
- Event template design.
- Volunteer data retention periods.

Resolve these decisions when required by implementation or user feedback.

---

## 24. Product North Star

VolunteerOS should make it possible for a small group of volunteers to organize a successful community event without maintaining multiple spreadsheets, forms, and disconnected planning tools.

The long-term vision is a platform that becomes more useful with each event an organization organizes.

**Every event should make the next event easier.**

---

## 25. Instructions for AI Coding Assistants

The working rules are in `CLAUDE.md` and the rules a review checks in `CODING_STANDARDS.md`, both at the repository root.

### Current Development Objective

Build the smallest usable version of VolunteerOS that allows a community organization to:

1. Create an event.
2. Organize preparation tasks.
3. Define volunteer shifts.
4. Collect volunteer applications without accounts.
5. Propose and approve assignments.
6. Notify volunteers by email.
7. Track basic event costs and suppliers.

The MVP is successful when a real organization can use this workflow to coordinate an actual event.
