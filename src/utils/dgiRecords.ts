/**
 * The keys of the DGI portal's final records.
 *
 * A Calcul d'impôt and the payment that settles it are both final once
 * written — the Firestore rules allow create and read only. The document id
 * is therefore part of the control: a record filed under a derived id cannot
 * be created twice, because a second write would be an update, and the rules
 * refuse those. The id is derived from the thing that must be unique (the
 * taxpayer and the period; the calculation being settled), so the uniqueness
 * is enforced by the database rather than by a check that can be raced.
 */

/** The document a Calcul d'impôt is filed under: one per taxpayer and period. */
export function dgiCalculDocId(contribuableId: string, periode: string): string {
  return `calc_${contribuableId}_${periode}`;
}

/** The document a payment against a Calcul d'impôt is filed under. */
export function dgiDeclarationDocId(calculId: string): string {
  return `paid_${calculId}`;
}

/** The period a calculation covers: yyyy-mm, from its month and year. */
export function dgiPeriode(annee: number, salairesMois: number): string {
  return `${annee}-${String(salairesMois).padStart(2, '0')}`;
}

/** The parts of a calculation needed to spot a duplicate. */
export interface DgiCalculPeriodLike {
  contribuableId?: string;
  periode?: string;
}

/** True when a calculation already exists for that taxpayer and period. */
export function hasCalculForPeriod(
  calculs: DgiCalculPeriodLike[],
  contribuableId: string,
  periode: string
): boolean {
  return calculs.some((c) => c.contribuableId === contribuableId && c.periode === periode);
}

/** The parts of a payment needed to spot a duplicate. */
export interface DgiDeclarationLinkLike {
  calculId?: string;
}

/** True when a payment has already been filed against that calculation. */
export function hasPaymentForCalcul(
  declarations: DgiDeclarationLinkLike[],
  calculId: string
): boolean {
  return declarations.some((d) => !!d.calculId && d.calculId === calculId);
}

/** The parts of a calculation needed to match it with its payments. */
export interface DgiCalculMatchLike {
  id: string;
  contribuableId?: string;
  createdAt?: string;
}

/** The parts of a payment needed to match it with its calculation. */
export interface DgiPaymentMatchLike extends DgiDeclarationLinkLike {
  contribuableId?: string;
}

/** A taxpayer's most recent calculation (by createdAt), or undefined. */
export function latestCalculOf<T extends DgiCalculMatchLike>(calculs: T[], contribuableId?: string): T | undefined {
  let latest: T | undefined;
  for (const c of calculs) {
    if (c.contribuableId !== contribuableId) continue;
    if (!latest || (c.createdAt || '').localeCompare(latest.createdAt || '') > 0) latest = c;
  }
  return latest;
}

/**
 * The calculations settled by payments saved before payments were linked to
 * their calculation (no calculId). Such a payment stands for its taxpayer's
 * most recent calculation — the same rule its Montant payé follows — so that
 * calculation is settled too, and must not be offered for payment again.
 */
export function legacySettledCalculIds(
  calculs: DgiCalculMatchLike[],
  declarations: DgiPaymentMatchLike[]
): Set<string> {
  const ids = new Set<string>();
  for (const d of declarations) {
    if (d.calculId) continue;
    const latest = latestCalculOf(calculs, d.contribuableId);
    if (latest) ids.add(latest.id);
  }
  return ids;
}

/**
 * The calculations that no payment has settled yet.
 *
 * A calculation is settled by one payment: the payment always stands for the
 * whole "Impôt total dû", so settling the same one twice would collect the
 * tax twice and count it twice in every total. A payment without a calculId
 * (saved before the link existed) settles its taxpayer's latest calculation.
 */
export function unsettledCalculs<T extends DgiCalculMatchLike>(
  calculs: T[],
  declarations: DgiPaymentMatchLike[]
): T[] {
  const settled = new Set(
    declarations.map((d) => d.calculId).filter((id): id is string => !!id)
  );
  const legacy = legacySettledCalculIds(calculs, declarations);
  return calculs.filter((c) => !settled.has(c.id) && !legacy.has(c.id));
}

/**
 * The payments that settle one calculation: those linked to it, and — when it
 * is its taxpayer's latest calculation — the payments saved before the link
 * existed. A document about one period shows only that period's payments.
 */
export function paymentsForCalcul<T extends DgiPaymentMatchLike>(
  calcul: DgiCalculMatchLike,
  calculs: DgiCalculMatchLike[],
  declarations: T[]
): T[] {
  const isLatest = latestCalculOf(calculs, calcul.contribuableId)?.id === calcul.id;
  return declarations.filter(
    (d) => d.calculId === calcul.id || (!d.calculId && isLatest && d.contribuableId === calcul.contribuableId)
  );
}
