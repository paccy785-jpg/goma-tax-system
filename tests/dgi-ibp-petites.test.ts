/**
 * IBP-PE (small enterprises) declarations of the DGI portal: one per taxpayer
 * and year. A saved declaration is final, so a second one for the same year
 * would add the tax twice to every total — while next year's must be allowed.
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { serviceHarness } from './helpers/serviceHarness.ts';

const actor = { uid: 'u1', displayName: 'Comptable', role: 'Cashier' };
const input = (annee: number | undefined) => ({
  contribuableId: 'bizC', contribuableName: 'GAMMA', contribuableNif: '', contribuableAdresse: '',
  annee, natureActivite: 'Ventes', chiffreAffaires: 100000, taux: 1, impotDu: 1000, quotite60: 600, quotite40: 400, montantPaye: 1000,
});

test('the key carries the taxpayer and the year', async () => {
  const h = await serviceHarness('src/services/dgiIbpPetitesService.ts');
  assert.equal(h.api.dgiIbpPetiteDocId('bizC', 2025), 'ibpPe_bizC_2025');
});

test('a second declaration for the same year is refused; the next year is accepted', async () => {
  const h = await serviceHarness('src/services/dgiIbpPetitesService.ts');
  await h.api.saveDgiIbpPetiteDeclaration(input(2025), actor);
  assert.equal(h.records.get('dgiIbpPetitesDeclarations/ibpPe_bizC_2025').annee, 2025);
  await assert.rejects(() => h.api.saveDgiIbpPetiteDeclaration(input(2025), actor), /existe déjà .* 2025/);
  await h.api.saveDgiIbpPetiteDeclaration(input(2026), actor);
  assert.ok(h.records.has('dgiIbpPetitesDeclarations/ibpPe_bizC_2026'));
});

test('a declaration without a year is refused', async () => {
  const h = await serviceHarness('src/services/dgiIbpPetitesService.ts');
  await assert.rejects(() => h.api.saveDgiIbpPetiteDeclaration(input(undefined), actor), /année/);
});
