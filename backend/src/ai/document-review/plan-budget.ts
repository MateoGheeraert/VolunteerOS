import { MAX_BUDGET_CENTS } from '../../db/schema/index.js';
import { createSupplierSchema } from '../../features/suppliers/suppliers.schemas.js';
import type { DocumentProposalPayload } from '../ai.types.js';
import { normalizeText } from '../shared/text.js';
import { amountsIn } from './document-amounts.js';
import type { SourceRef } from './document-review.context.js';
import type { BudgetAreaOutput } from './document-review.output-schema.js';
import {
  cleanBlock,
  cleanLine,
  groundOf,
  mergeCitations,
  type Ground,
  type NotTaken,
  type PlannedProposal,
  type PlanState,
} from './plan-shared.js';

type SupplierPayload = Extract<DocumentProposalPayload, { type: 'supplier' }>;
type LinePayload = Extract<DocumentProposalPayload, { type: 'budget_line' }>;

/** Budget lines (estimates only) and the suppliers they need. */
export function planBudgetArea(
  output: BudgetAreaOutput,
  refs: ReadonlyMap<string, SourceRef>,
  state: PlanState,
): { proposals: PlannedProposal[]; notTaken: NotTaken[]; dropped: string[] } {
  const notTaken: NotTaken[] = [];
  const dropped: string[] = [];
  const lines = new Map<string, PlannedProposal & { payload: LinePayload; rank: number }>();
  const suppliers = new Map<string, PlannedProposal & { payload: SupplierPayload; rank: number }>();
  const known = new Map(
    state.suppliers.map((supplier) => [normalizeText(supplier.name), supplier]),
  );
  const existing = new Set(state.budgetLines.map(({ type, title }) => lineKey(type, title)));

  const addSupplier = (item: Omit<SupplierPayload, 'type'>, ground: Ground) => {
    const key = normalizeText(item.name);
    if (known.has(key)) return;
    const proposal = {
      kind: 'document_proposal' as const,
      dedupKey: `document:supplier:${key}`,
      title: item.name,
      explanation: '',
      payload: { type: 'supplier' as const, ...item },
      citations: ground.citations,
      rank: ground.rank,
    };
    const found = suppliers.get(key);
    if (!found) {
      suppliers.set(key, proposal);
      return;
    }
    const [first, second] = proposal.rank < found.rank ? [proposal, found] : [found, proposal];
    suppliers.set(key, {
      ...first,
      // One source knows the phone number, the other the email address.
      payload: {
        ...first.payload,
        category:
          first.payload.category === 'other' ? second.payload.category : first.payload.category,
        contactName: first.payload.contactName ?? second.payload.contactName,
        email: first.payload.email ?? second.payload.email,
        phone: first.payload.phone ?? second.payload.phone,
        website: first.payload.website ?? second.payload.website,
      },
      citations: mergeCitations(first.citations, second.citations),
    });
  };

  for (const item of output.suppliers) {
    const name = cleanLine(item.name, 120);
    const ground = groundOf(item.cites, refs);
    if (!name || !ground) {
      dropped.push(`supplier: ${item.name}`);
      continue;
    }
    addSupplier({ name, category: item.category, ...contactOf(item) }, ground);
  }

  for (const item of output.lines) {
    const title = cleanLine(item.title, 200);
    const ground = groundOf(item.cites, refs);
    if (!title || !ground) {
      dropped.push(`line: ${item.title}`);
      continue;
    }
    if (existing.has(lineKey(item.type, title))) {
      notTaken.push({ title, reason: 'already_there', citations: ground.citations });
      continue;
    }
    const cents = item.amount === null ? 0 : Math.round(item.amount * 100);
    if (cents <= 0 || cents > MAX_BUDGET_CENTS || !amountsIn(ground.text).has(cents)) {
      notTaken.push({ title, reason: 'no_amount', citations: ground.citations });
      continue;
    }
    const supplierName = cleanLine(item.supplier, 120);
    const supplier = supplierName ? known.get(normalizeText(supplierName)) : undefined;
    if (supplierName && !supplier) {
      addSupplier(
        {
          name: supplierName,
          category: 'other',
          contactName: null,
          email: null,
          phone: null,
          website: null,
        },
        ground,
      );
    }
    const proposal = {
      kind: 'document_proposal' as const,
      dedupKey: '',
      title,
      explanation: '',
      payload: {
        type: 'budget_line' as const,
        entryType: item.type,
        title,
        estimatedCents: cents,
        notes: cleanBlock(item.notes, 2000),
        supplier: supplierName
          ? {
              id: supplier?.id ?? null,
              name: supplier?.name ?? supplierName,
              archived: supplier?.archived ?? false,
            }
          : null,
      },
      citations: ground.citations,
      rank: ground.rank,
    };
    const key = lineKey(item.type, title);
    const found = lines.get(key);
    if (!found) {
      lines.set(key, { ...proposal, dedupKey: `document:line:${key}` });
    } else if (found.rank !== proposal.rank || found.payload.estimatedCents === cents) {
      // The same line in another document: the source that goes first decides.
      const [first, second] = proposal.rank < found.rank ? [proposal, found] : [found, proposal];
      lines.set(key, {
        ...first,
        dedupKey: found.dedupKey,
        citations: mergeCitations(first.citations, second.citations),
      });
    } else {
      // Two amounts under one name in the same kind of source: two lines.
      const own = `${key}:${cents}`;
      lines.set(own, { ...proposal, dedupKey: `document:line:${own}` });
    }
  }

  return {
    proposals: [...lines.values(), ...suppliers.values()].map(
      ({ rank: _rank, ...proposal }) => proposal,
    ),
    notTaken,
    dropped,
  };
}

const lineKey = (type: 'income' | 'expense', title: string) => `${type}:${normalizeText(title)}`;

/** The contact details that would be accepted in the supplier form; the others are left out. */
function contactOf(item: BudgetAreaOutput['suppliers'][number]) {
  const valid = <Key extends 'email' | 'website'>(key: Key) => {
    const value = cleanLine(item[key], 320);
    const parsed = createSupplierSchema.shape[key].safeParse(value);
    return parsed.success ? (parsed.data ?? null) : null;
  };
  return {
    contactName: cleanLine(item.contactName, 120),
    email: valid('email'),
    phone: cleanLine(item.phone, 40),
    website: valid('website'),
  };
}
