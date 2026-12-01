# VolunteerOS

Event management for community organizations, with Mila (the AI agent) at its core. `backend/` is a private NestJS API; `frontend/` is the Next.js app, the only thing browsers reach.

## Where to look

- **Backend work** (an endpoint, table, migration, email, permission): `backend/README.md`. Its "Adding a feature" section is the recipe.
- **Frontend work**: `frontend/README.md`, and `frontend/AGENTS.md` before using a Next.js API.
- **Any UI, schema or AI change**: `CODING_STANDARDS.md`, the rules a review checks.
- **What a feature must do, and why**: the matching section of `docs/info.md`. Find it by heading; the file is long.

## Working rules

- **Scope**: build what was asked, within the card's priority (P0 before P1 before P2). When requirements conflict (a card, `docs/info.md`, an earlier decision), ask for a product decision.
- **Decisions**: when a product decision changes, update its section in `docs/info.md` in the same change.
- **Done** means `pnpm check` passes (no Docker needed). For backend behavior, `pnpm --filter @volunteeros/backend test:int` too (needs Docker).
- **Branches**: work on a feature branch from `main`, in the user's own checkout. Use a worktree only when the user asks for one; `/implement-spec` needs worktrees, so ask before running it.
- **Commits**: leave work uncommitted for the user to review. The exception is `/implement` on a feature branch, which may commit locally, so `/code-review` has a diff to compare. Put the card number in the message (`Card 108`).
- **Push, PR, merge**: only when the user asks for that step.

## Agent skills

### Issue tracker

Work is tracked as cards on the VolunteerOS Trello board, through the Trello connector. See `docs/agents/issue-tracker.md`.

### Triage labels

The five default triage labels, as Trello labels next to the area labels. See `docs/agents/triage-labels.md`.

### Domain docs

Single-context: `GLOSSARY.md` and `docs/adr/` at the repo root, with `docs/info.md` as product context. See `docs/agents/domain.md`.
