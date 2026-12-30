// Prices people type in crore, kept as whole lakh (never a fraction): "13.5" is 1350.

/** Null when it is not a price: at most two decimals, as a crore is 100 lakh. */
export function lakhFromCrore(text: string): number | null {
  const m = /^(\d{1,4})(?:[.,](\d{0,2}))?$/.exec(text.trim());
  if (!m) return null;
  return Number(m[1]) * 100 + Number((m[2] ?? '').padEnd(2, '0'));
}

/** 1350 is "13.5". */
export function croreText(lakh: number): string {
  const rest = String(lakh % 100).padStart(2, '0');
  return `${Math.floor(lakh / 100)}${rest === '00' ? '' : `.${rest.replace(/0$/, '')}`}`;
}
