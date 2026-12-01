# Issue tracker: Trello

Issues and specs for this repo live as cards on the **VolunteerOS** Trello board. Use the Trello connector tools (`trelloReadCard`, `trelloWriteCard`, ...) for all operations. GitHub Issues are not used; GitHub is only for code and pull requests.

If the Trello connector is not available, say so and stop. Don't fall back to GitHub Issues or local files.

## Finding the board

Find the board by name with `trelloSearch` (`search_boards`, "VolunteerOS"). Look up list and label ids from there (`trelloReadList` `list_by_board`, `trelloReadBoard` `list_labels`). Don't commit ids or board and card URLs: this repo is public.

## Lists

- **Backlog**: default place for new cards.
- **ToDo**: chosen to be worked on next. Cards move here only when the user says so.
- **In progress**: being worked on.
- **Done**: finished.

## Card format

- **Title**: `[P0] Short title`, with the priority (`P0`, `P1`, `P2`) as prefix. Ask when the priority isn't clear.
- **Description**: `**Epic:**`, `**User story:**` and `**Acceptance criteria:**` (a bullet list), then optional sections such as `**Why:**`, `**Depends on:**` and `**Open:**`. Write in English.
- **Labels**: one area label from the board, plus triage labels (see `triage-labels.md`).

## Conventions

- **Create a card**: `trelloWriteCard` `create` on the Backlog list, then `attach_label` for each label.
- **Read a card**: `trelloReadCard` `get` (card URL or id). It returns at most 25 comments; use `list_comments` for the rest.
- **List cards**: `trelloReadCard` `list_by_list`, max 50 per page, following the cursor. Filter on labels from the result.
- **Search**: `trelloSearch` `search_cards`, scoped with `boardIds`.
- **Edit a card**: `trelloWriteCard` `update`. It replaces the whole description, so read the card first.
- **Comment**: `trelloWriteCard` `add_comment`.
- **Apply / remove labels**: `attach_label` / `detach_label`. The connector can't create labels; if one is missing, ask the user to add it on the board.
- **Finish**: move to Done and `mark_done`, only after the user says the work is finished.
- **Close without doing it** (`wontfix`): comment with the reason, attach `wontfix`, then `archive`.
- **Sub-tickets**: put `Part of: <parent card URL>` at the top of the child description, and add each child's URL to a `Tickets` checklist on the parent (`trelloWriteChecklist`).
- **Blocking**: a `**Blocked by:**` line with card URLs in the description. A card is unblocked when every card it lists is in Done or archived.

## Linking code to a card

The number in a card's URL slug (`.../108-p0-...`) identifies it. Put it in the branch name (`feat/108-task-suggestions`) and in commit messages (`Card 108`). A review finds its spec this way: take the card number from the commits or the branch, then list the cards (In progress first, then ToDo, Done and Backlog) and match the number in their URLs. If there is none, ask.

## Category roles

The board has no `bug` / `enhancement` labels. Record the category as a `**Category:** bug` or `**Category:** enhancement` line in the description.

## Pull requests as a triage surface

**PRs as a request surface: no.**

## When a skill says "publish to the issue tracker"

Create a card in Backlog in the card format above. A spec is a card too, with its tickets as sub-tickets.

## When a skill says "fetch the relevant ticket"

Read the card as in **Read a card** above. A user may give a card URL, a title or a number (see **Linking code to a card**). For a title, search the board.

## Wayfinding operations

Used by `/wayfinder`. The **map** is one card with **child** cards as tickets. No wayfinder labels are used; the title prefix and a `Type:` line take their place.

- **Map**: a card titled `[map] ...` holding the Notes / Decisions-so-far / Fog body.
- **Child ticket**: a sub-ticket of the map (see **Sub-tickets**), with a `Type:` line (`research`/`prototype`/`grilling`/`task`).
- **Blocking**: the `**Blocked by:**` line above.
- **Frontier query**: go through the map's `Tickets` checklist in order; drop children that are done, archived, blocked or In progress. First one wins.
- **Claim**: move the card to In progress, the session's first write.
- **Resolve**: comment the answer, move to Done and `mark_done`, tick the checklist item on the map, then append a context pointer (gist + link) to the map's Decisions-so-far. These moves need no separate go-ahead.
