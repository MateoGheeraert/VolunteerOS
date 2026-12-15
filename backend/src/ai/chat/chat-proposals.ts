import type {
  AiFeature,
  AiRunStatus,
  AiSuggestionKind,
  AiSuggestionStatus,
} from '../../db/schema/index.js';
import type { QueuedFeature } from '../runs/feature-runner.js';
import type { ProposalTool } from './chat.types.js';

/**
 * Mila acting from the chat (docs/info.md §7.13 "Acting: proposals"): her proposal tools start
 * the same run as the feature's button, and what the run proposes shows in the conversation as a
 * proposal block. Pure rules; MilaChatTools and MilaChatService apply them.
 */

/** The feature each proposal tool starts. */
export const PROPOSAL_FEATURES = {
  propose_tasks: 'task_suggestions',
  propose_teams_and_shifts: 'shift_suggestions',
  review_budget: 'budget_review',
  propose_promotion: 'promotion_plan',
} as const satisfies Record<ProposalTool, QueuedFeature>;

/** What a proposal tool's run is about, in her words. */
const FEATURE_NAMES: Partial<Record<AiFeature, string>> = {
  task_suggestions: 'taken',
  shift_suggestions: 'teams en shiften',
  budget_review: 'de begroting',
  promotion_plan: 'de promotie',
  // The changes she proposed herself in one answer (card 152).
  mila_chat: 'wijzigingen',
};
const featureName = (feature: AiFeature) => FEATURE_NAMES[feature] ?? feature;

/** How asking for a run went. */
export type StartOutcome = 'started' | 'busy' | 'cap_reached' | 'unavailable' | 'failed';

/**
 * What a proposal tool tells Mila. A started run doesn't hold the turn: she says what she
 * started and stops, as its proposals appear under her answer by themselves.
 */
export function startOutcomeText(outcome: StartOutcome, feature: AiFeature): string {
  const what = featureName(feature);
  switch (outcome) {
    case 'started':
      return `Gestart: voorstellen voor ${what}. Ze verschijnen vanzelf onder je antwoord zodra ze klaar zijn, met knoppen om ze toe te voegen; ook op de pagina zelf. Wacht er niet op: zeg in één zin wat je gestart hebt, en rond af.`;
    case 'busy':
      return `Niet gestart: je bent al bezig met een andere vraag over ${what} voor dit event. Zeg dat, en dat de organisator het opnieuw kan vragen als die klaar is.`;
    case 'cap_reached':
      return 'Niet gestart: het AI-budget van deze maand is op. Zeg dat aan de organisator; een beheerder kan het budget bekijken.';
    case 'unavailable':
      return 'Niet gestart: je kunt nu geen voorstellen maken. Zeg dat, en dat het later opnieuw kan.';
    case 'failed':
      return 'Niet gestart: er ging iets mis. Zeg dat, en dat het later opnieuw kan.';
  }
}

/** Proposals that are information only, with nothing to accept. */
const INFORMATION_ONLY: readonly AiSuggestionKind[] = ['budget_insight'];

export interface ProposalBlockSummary {
  feature: AiFeature;
  status: AiRunStatus;
  proposals: readonly { kind: AiSuggestionKind; status: AiSuggestionStatus }[];
  /** What the run left out, and why; [] when nothing. */
  dropped?: readonly { title: string; reason: string }[];
}

/**
 * Why a run left something out, in the words the organizer sees in the chat (the frontend has the
 * same texts in `mila.chat.proposals.dropReason`). Unknown reasons read as "kon ik niet voorstellen".
 */
export const DROP_REASON_WORDS: Record<string, string> = {
  exists: 'bestaat al',
  duplicate: 'dubbel',
  unbacked: 'kon ik niet onderbouwen',
  too_many: 'te veel in één keer',
  amount_unbacked: 'bedrag niet onderbouwd',
  field_filled: 'is al ingevuld',
  invalid_value: 'ongeldige waarde',
  invalid: 'ongeldige tijden of aantallen',
  no_change: 'verandert niets',
  empty: 'zonder titel',
  decided: 'al eerder beslist',
  over_budget: 'past niet in het promotiebudget',
  outside_hours: 'valt buiten de uren van het event',
  too_many_shifts: 'meer dan 8 shiften voor één team',
};
const dropWords = (reason: string) => DROP_REASON_WORDS[reason] ?? 'kon ik niet voorstellen';

/** At most this many left-out items are named in the history line. */
const DROPPED_NAMED = 5;

const STATUS_WORDS: Record<AiSuggestionStatus, string> = {
  accepted: 'aanvaard',
  rejected: 'niet nodig',
  dismissed_stale: 'vervangen',
  pending: 'open',
};

/**
 * A proposal block as one line in the history the model sees, so she knows what became of her
 * proposals: "(Voorstellen voor taken: 5: 3 aanvaard, 1 niet nodig, 1 open)".
 */
export function proposalBlockLine({
  feature,
  status,
  proposals,
  dropped = [],
}: ProposalBlockSummary): string {
  const prefix = `Voorstellen voor ${featureName(feature)}`;
  if (status === 'queued' || status === 'running') return `(${prefix}: nog bezig)`;
  if (status === 'failed') return `(${prefix}: mislukt)`;
  const decidable = proposals.filter((proposal) => !INFORMATION_ONLY.includes(proposal.kind));
  // A change is closed when its item moved on, not replaced by a later run.
  const words: Record<AiSuggestionStatus, string> =
    feature === 'mila_chat' ? { ...STATUS_WORDS, dismissed_stale: 'verouderd' } : STATUS_WORDS;
  const counts = (Object.keys(words) as AiSuggestionStatus[])
    .map((key) => [key, decidable.filter((proposal) => proposal.status === key).length] as const)
    .filter(([, n]) => n > 0)
    .map(([key, n]) => `${n} ${words[key]}`);
  const made = decidable.length === 0 ? 'geen nieuwe' : `${decidable.length}: ${counts.join(', ')}`;
  if (dropped.length === 0) return `(${prefix}: ${made})`;
  const named = dropped
    .slice(0, DROPPED_NAMED)
    .map((item) => `${item.title} (${dropWords(item.reason)})`);
  const more = dropped.length > DROPPED_NAMED ? `, en ${dropped.length - DROPPED_NAMED} meer` : '';
  return `(${prefix}: ${made}; niet voorgesteld: ${named.join(', ')}${more})`;
}
