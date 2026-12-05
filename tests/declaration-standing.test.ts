import { test } from 'node:test';
import assert from 'node:assert/strict';
import { foncierStanding, rentalStanding } from '../src/utils/declarationStanding';
import type { TaxCalculation } from '../src/services/taxCalculationService';
import type { FoncierCalculation } from '../src/services/foncierCalculationService';

// A roll of five taxpayers, as on the live register: MOUSTAPHA (M), alfred (A) and three more.
const roll = new Set(['M', 'A', 'X', 'Y', 'Z']);
const loc = (o: Partial<TaxCalculation>) => o as TaxCalculation;
const fon = (o: Partial<FoncierCalculation>) => ({ lines: [], ...o }) as FoncierCalculation;

test('rental cards count only rental calculations', () => {
  // One rental calculation, by MOUSTAPHA as bailleur.
  const r = rentalStanding([loc({ contribuableType: 'bailleur', contribuableRefId: 'M', contribuableName: 'MOUSTAPHA' })], roll);
  assert.deepEqual(r, { declared: 1, locataires: 0, notDeclared: 4, rate: 20 });
});

test('property cards count only property calculations, each bailleur once', () => {
  // MOUSTAPHA: one property slip; alfred: two property slips.
  const f = foncierStanding(
    [fon({ bailleurId: 'M', bailleurName: 'MOUSTAPHA' }), fon({ bailleurId: 'A', bailleurName: 'alfred' }), fon({ bailleurId: 'A', bailleurName: 'alfred' })],
    roll
  );
  assert.deepEqual(f, { declared: 2, locataires: 0, notDeclared: 3, rate: 40 });
});

test('the two subtabs never borrow each other’s figures', () => {
  assert.deepEqual(foncierStanding([], roll), { declared: 0, locataires: 0, notDeclared: 5, rate: 0 });
  assert.deepEqual(rentalStanding([], roll), { declared: 0, locataires: 0, notDeclared: 5, rate: 0 });
});

test('edge cases: locataires, old slips with no bailleur id, empty roll', () => {
  const r = rentalStanding(
    [
      loc({ contribuableType: 'locataire', contribuableRefId: 'L1', contribuableName: 'Jean' }),
      loc({ contribuableType: 'locataire', contribuableRefId: 'L1', contribuableName: ' JEAN ' }),
      loc({ contribuableType: 'bailleur', contribuableRefId: 'X', contribuableName: 'X' }),
    ],
    roll
  );
  assert.deepEqual(r, { declared: 2, locataires: 1, notDeclared: 4, rate: 20 });
  const f = foncierStanding([fon({ bailleurName: 'Ancien' }), fon({ bailleurName: ' ancien ' }), fon({})], roll);
  assert.deepEqual(f, { declared: 1, locataires: 0, notDeclared: 5, rate: 0 });
  assert.deepEqual(foncierStanding([fon({ bailleurId: 'M' })], new Set()), { declared: 1, locataires: 0, notDeclared: 0, rate: 0 });
});
