/** Text helpers Mila's features share. Pure. */

/** A title as it is compared: case and spacing don't make a new one. */
export const normalizeText = (text: string): string =>
  text.trim().toLowerCase().replace(/\s+/g, ' ');

const euro = new Intl.NumberFormat('nl-BE', { style: 'currency', currency: 'EUR' });

/** "€ 782,30", "€ -420,00", with a plain space: as organizers write it. */
export const formatEuro = (cents: number): string => euro.format(cents / 100).replace(/\s/g, ' ');

/**
 * "€80", "€165.80": the short form the promotion-plan prompt uses. Kept apart from `formatEuro`:
 * a prompt only changes together with its version and an eval run.
 */
export const shortEuro = (cents: number): string =>
  `€${(cents / 100).toFixed(cents % 100 === 0 ? 0 : 2)}`;
