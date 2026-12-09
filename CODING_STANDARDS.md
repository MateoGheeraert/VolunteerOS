# Coding standards

What a review checks beyond the tooling. Formatting, types, import rules, migrations and `openapi.json` are enforced by `pnpm check`.

## Backend

The structure and its rules are in [backend/README.md](backend/README.md). A review checks these in every change:

- **Tenant isolation**: every repository method takes the `organizationId` (or an already-authorized event id). An integration test shows another organization gets a 404.
- **Authorization on the server**: the rule lives in `src/authz/policies.ts` or the service. Client-side checks are only for the user's convenience.
- **Personal data of volunteers** is protected: it stays out of logs, URLs and public responses, and only people who need it can read it.
- **The agreed stack** (section 11 of [docs/info.md](docs/info.md)) is used; a new library or service needs a reason in the change.
- **Soft deletes**: every read filters with `notDeleted(table)`, joins included.
- **Activity log**: every write calls `recordActivity` in its own transaction, with no personal data in `values`.
- **Schemas come from the tables** through drizzle-zod, not typed twice.
- **Business rules are pure functions** in their own file with a `.spec.ts`; the service applies them.
- **Jobs and emails** are safe to run twice.
- **Columns get the constraints the domain needs.** There is no production data yet, so `NOT NULL` needs no default or backfill for existing rows. Remove this rule at launch.
- **Seed data**: a feature adds realistic Dutch (Belgian) data to `backend/src/db/seed.ts`, covering its interesting states, and updates that file's header comment.

## AI (Mila)

How it works: "AI" in section 11 of [docs/info.md](docs/info.md), and the principles in section 14.

- **Mila proposes, the organizer accepts.** Accepting runs the normal service as the organizer.
- **Grounded**: every suggestion cites a record that was sent to the model; the planner drops the rest.
- **One shape per feature**: thin controller and service; pure context, prompt, output-schema and plan files, which the coming chat can call as tools.
- **Models in code**: each feature's model per provider is in `src/ai/model-catalog.ts` (`FEATURE_MODELS`, `MODEL_PRICES`). Environment variables never choose a model, only the provider (`AI_PROVIDER`: OpenAI or Anthropic). Ask before adding a third provider.
- **Prompt changes** bump the prompt version and add or update an eval case in `src/ai/evals`.

## Frontend

The structure is in [frontend/README.md](frontend/README.md); the visual style is section 17 of [docs/info.md](docs/info.md).

- **Records open in a Dialog**, for creating and for editing: one column of form, files, then one row with "Opslaan" left and the other actions right.
- **Lists people add many lines to** (budget lines) use an inline row instead: Enter adds the line and refocuses the first field. Details go in the line's dialog.
- **Meaning is shown in the content**: colored signed amounts, badges, text. Rows and cards have no colored side border (`border-l-*` accents).
- **Colors come from the variables** in `globals.css`, text from `src/messages/nl.json` (Dutch, informal "je").
- **Mila's UI** uses the building blocks in `src/components/mila`. Her chat also uses AI Elements (`src/components/mila/elements`, copied in from Vercel's shadcn registry): change those files like our own, and keep them in Mila's style.

## Tests

- Tests go through a public interface: pure rules in unit tests, HTTP behavior in `backend/test/*.int.test.ts`.
- Expected values are written out, not recomputed the way the code does it.
