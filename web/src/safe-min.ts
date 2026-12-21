// The thinnest line that holds together, shared by the makers and the page (no clipper here, so the page
// can use it without loading clipper-lib).

/** The thinnest line that holds together for a material this thick, mm: 2 mm or the thickness. */
export function safeMinMm(thicknessMm: number | undefined): number {
  const t = Number.isFinite(thicknessMm) ? (thicknessMm as number) : 3;
  return Math.round(Math.max(2, t) * 10) / 10;
}
