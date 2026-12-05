import type { TaxCalculation } from '../services/taxCalculationService';
import type { FoncierCalculation } from '../services/foncierCalculationService';

/**
 * Declaration standing on the Declarations page, one per subtab — each built
 * only from that subtab's saved Calculs d'impôts, so the "Declared" and
 * "Not declared" cards always match the table the user is looking at.
 *
 * A contributor has declared once at least one calculation is saved in their
 * name; several calculations for one person still count once.
 *   - declared: distinct contributors with a saved calculation of that kind.
 *   - notDeclared: taxpayers on the roll with no calculation of that kind.
 *   - rate: share of the roll that has declared, in whole percent.
 */
export interface DeclarationStanding {
  declared: number;
  /** Rental only: locataires counted in `declared` (they are not on the roll). */
  locataires: number;
  notDeclared: number;
  rate: number;
}

function standingFrom(declared: number, locataires: number, declaredRollIds: Set<string>, rollIds: Set<string>): DeclarationStanding {
  const declaredOnRoll = [...declaredRollIds].filter((id) => rollIds.has(id)).length;
  const total = rollIds.size;
  return {
    declared,
    locataires,
    notDeclared: Math.max(0, total - declaredOnRoll),
    rate: total > 0 ? Math.round((declaredOnRoll / total) * 100) : 0,
  };
}

/**
 * Impôts locatifs. A bailleur is matched to the roll by taxpayer id; a
 * locataire is not a taxpayer on the roll, so they count as declared but never
 * as missing.
 */
export function rentalStanding(calculations: TaxCalculation[], rollIds: Set<string>): DeclarationStanding {
  const declaredKeys = new Set<string>();
  const declaredRollIds = new Set<string>();
  let locataires = 0;
  calculations.forEach((c) => {
    if (!c.contribuableName) return;
    const key =
      c.contribuableType === 'bailleur'
        ? `bailleur:${c.contribuableRefId}`
        : `locataire:${c.contribuableRefId}:${c.contribuableName.trim().toLowerCase()}`;
    if (declaredKeys.has(key)) return;
    declaredKeys.add(key);
    if (c.contribuableType === 'bailleur') declaredRollIds.add(c.contribuableRefId);
    else locataires += 1;
  });
  return standingFrom(declaredKeys.size, locataires, declaredRollIds, rollIds);
}

/**
 * Impôts fonciers. The bailleur owes the tax and is matched to the roll by
 * taxpayer id; a slip saved before the bailleur was asked is keyed by the
 * filed name, so it counts as declared but cannot clear anyone on the roll.
 */
export function foncierStanding(calculations: FoncierCalculation[], rollIds: Set<string>): DeclarationStanding {
  const declaredKeys = new Set<string>();
  const declaredRollIds = new Set<string>();
  calculations.forEach((c) => {
    const name = (c.bailleurName || '').trim().toLowerCase();
    const key = c.bailleurId ? `id:${c.bailleurId}` : name ? `name:${name}` : '';
    if (!key || declaredKeys.has(key)) return;
    declaredKeys.add(key);
    if (c.bailleurId) declaredRollIds.add(c.bailleurId);
  });
  return standingFrom(declaredKeys.size, 0, declaredRollIds, rollIds);
}
