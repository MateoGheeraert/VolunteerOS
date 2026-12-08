/**
 * Mila, the AI assistant, as building blocks. Use these wherever the AI shows up, so she looks and
 * speaks the same on every page (her colors are the `mila-*` tokens and the `bg-mila-gradient`
 * utilities in globals.css, her buttons the `mila` and `mila-soft` Button variants, her words the
 * `mila.common` messages):
 * - MilaPanel: her section on a page, with her face, name and an action.
 * - MilaBar: her in one line above a page's content, with a live status. MilaHint: the same,
 *   folded into a chip, where it isn't her page.
 * - MilaAskDialog: asking her for something, with an optional instruction.
 * - MilaInput: one line to tell or answer her.
 * - MilaProposal: the dashed surface of something she proposes, where it would go.
 * - MilaHiddenProposals: how many of those a filtered list leaves out.
 * - MilaDecisionButtons: add / take over, edit first, or "Niet nodig" on one proposal. MilaAddAll: all of them.
 * - MilaBubble: her asking or telling something.
 * - MilaThinking: while she works. MilaBadge: "Voorstel van Mila", or another label.
 * - MilaAvatar: her face alone.
 *
 * Her chat is built from AI Elements in `./elements` (Vercel's chat components on shadcn/ui,
 * copied in and changed like our own): Conversation, Message, PromptInput and Suggestion.
 */
export { MILA_INSTRUCTION_MAX, MILA_QUESTION_MAX } from './limits';
export { MilaAddAll } from './mila-add-all';
export { MilaAskDialog } from './mila-ask-dialog';
export { MILA_NAME, MilaAvatar } from './mila-avatar';
export { MilaBar, type MilaStatus } from './mila-bar';
export { MilaBubble } from './mila-bubble';
export { MilaDecisionButtons } from './mila-decision-buttons';
export { MilaFailure, type MilaFailureReason } from './mila-failure';
export { MilaHiddenProposals } from './mila-hidden-proposals';
export { MilaHint } from './mila-hint';
export { MilaInput } from './mila-input';
export { MilaPanel } from './mila-panel';
export { MILA_PROPOSAL_ATTRIBUTE, MILA_PROPOSALS_QUERY, MilaProposal } from './mila-proposal';
export { MilaBadge, MilaThinking } from './mila-status';
