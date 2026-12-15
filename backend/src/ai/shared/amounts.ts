/**
 * The amounts of money a piece of text can be read as, in cents: "1.234,50", "1234.5", "€ 350,-".
 * The model names an amount; it only counts when it stands in the text it cites: a document
 * (docs/info.md §7.12) or the organizer's request (§7.9). A number that can be read in two ways ("1.234") counts as both. Pure.
 */
export function amountsIn(text: string): ReadonlySet<number> {
  const amounts = new Set<number>();
  // Digits with single dots, commas or (no-break) spaces between them.
  for (const [number] of text.matchAll(/\d+(?:[.,   ]\d+)*/g)) {
    for (const part of [number, ...number.split(/[   ]/)]) {
      for (const cents of readings(part)) amounts.add(cents);
    }
  }
  return amounts;
}

function readings(number: string): number[] {
  const compact = number.replace(/[   ]/g, '');
  const found: number[] = [];
  // Every mark separates thousands.
  if (/^\d{1,3}(?:[.,]\d{3})+$/.test(compact) || /^\d+$/.test(compact)) {
    found.push(Number(compact.replace(/[.,]/g, '')) * 100);
  }
  // The last mark is the decimal one; the others separate thousands.
  const decimal = /^(\d+|\d{1,3}(?:[.,]\d{3})+)[.,](\d+)$/.exec(compact);
  if (decimal) {
    const whole = decimal[1]!.replace(/[.,]/g, '');
    found.push(Math.round(Number(`${whole}.${decimal[2]}`) * 100));
  }
  return found;
}
