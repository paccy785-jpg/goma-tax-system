import { test } from 'node:test';
import assert from 'node:assert/strict';
import { countParcelOwners } from '../src/services/propertyService';
import type { PropertyParcel } from '../src/types';

const p = (o: Partial<PropertyParcel>) => o as PropertyParcel;

test('counts each property owner once, however many properties they hold', () => {
  assert.equal(countParcelOwners([]), 0);
  assert.equal(
    countParcelOwners([
      p({ ownerTaxpayerId: 'A', ownerName: 'MOUSTAPHA' }),
      p({ ownerTaxpayerId: 'A', ownerName: 'MOUSTAPHA M.' }), // same linked owner, renamed
      p({ ownerTaxpayerId: 'B', ownerName: 'ALFRED' }),
      p({ ownerName: 'Elodie Nshokano' }),
      p({ ownerName: '  ELODIE NSHOKANO ' }), // same filed name
      p({}), // no owner recorded — not an owner
      p({ ownerName: '   ' }),
    ]),
    3 // A, B and Elodie Nshokano
  );
});
