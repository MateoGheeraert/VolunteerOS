import type { HTMLAttributes, ReactNode } from 'react';
import { cn } from '@/lib/utils';

/** Marks every proposal, so "Bekijk voorstellen" (`?mila=voorstellen`) can scroll to the first. */
export const MILA_PROPOSAL_ATTRIBUTE = 'data-mila-proposal';

/** Links to a page's proposals ("Bekijk voorstellen") end in this query. */
export const MILA_PROPOSALS_PARAM = 'mila';
export const MILA_PROPOSALS_VALUE = 'voorstellen';
export const MILA_PROPOSALS_QUERY = `${MILA_PROPOSALS_PARAM}=${MILA_PROPOSALS_VALUE}`;

/**
 * Something Mila proposes, standing where it would go (a row in the budget, a lane or shift in
 * the schedule, an action on the timeline): dashed and lavender means "proposed", solid means
 * "yours". Spacing and layout come from `className`; the look is the same everywhere.
 */
export function MilaProposal({
  as: Root = 'div',
  className,
  children,
  ...rest
}: {
  as?: 'div' | 'li' | 'section' | 'article' | 'span';
  className?: string;
  children: ReactNode;
} & Omit<HTMLAttributes<HTMLElement>, 'className' | 'children'>) {
  return (
    <Root
      {...rest}
      {...{ [MILA_PROPOSAL_ATTRIBUTE]: '' }}
      className={cn(
        'rounded-card border-2 border-dashed border-mila-tint-strong bg-mila-tint/40',
        className,
      )}
    >
      {children}
    </Root>
  );
}
