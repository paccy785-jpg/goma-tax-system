/**
 * TVA and IBP (large and medium enterprises) of the DGI portal: declarations
 * filed once per taxpayer and period, and paid once each. Both are final once
 * saved, so a second one would count the tax twice in every total.
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { serviceHarness } from './helpers/serviceHarness.ts';

const actor = { uid: 'u1', displayName: 'Comptable', role: 'Cashier' };
const who = { contribuableId: 'bizA', contribuableName: 'ALPHA', contribuableNif: 'A1', contribuableAdresse: '' };
const ligne = (index: number, e: number | null, f: number | null) => ({ index, libelle: `item ${index}`, importation: e, local: f, total: (e ?? 0) + (f ?? 0) });
const tva = (mois: number, annee: number) => ({
  ...who, mois, annee, operationIndex: 0, operation: 'Livraison de biens', chiffreAffaires: 1000, tauxTva: 16, tvaCollectee: 999,
  prestationNonEtabli: null, deductions: [ligne(0, 10, 5)], regularisations: [], calculImpot: [ligne(0, 100, 50.5), ligne(1, 7, null)], tvaNetteAVerser: null,
});

test('TVA: one declaration per taxpayer and month; b and the TVA nette are worked out', async () => {
  const h = await serviceHarness('src/services/dgiTvaService.ts');
  const d = await h.api.saveDgiTvaDeclaration(tva(11, 2026), actor);
  assert.equal(d.id, 'tva_bizA_2026-11');
  assert.equal(d.tvaCollectee, 160); // 1000 × 16 %, not the 999 the card sent
  assert.equal(d.tvaNetteAVerser, 150.5); // total (g) of "TVA nette à verser"
  await assert.rejects(() => h.api.saveDgiTvaDeclaration(tva(11, 2026), actor), /existe déjà .* 11\/2026/);
  await h.api.saveDgiTvaDeclaration(tva(12, 2026), actor);
  assert.ok(h.records.has('dgiTvaDeclarations/tva_bizA_2026-12'));
});

test('TVA: a declaration is paid once, for its TVA nette à verser', async () => {
  const h = await serviceHarness('src/services/dgiTvaService.ts');
  const d = await h.api.saveDgiTvaDeclaration(tva(11, 2026), actor);
  const pay = { ...who, declarationId: d.id, periode: d.periode, modePaiement: 'Espèces', montantPaye: d.tvaNetteAVerser, numeroRecepisse: 'R-1', dateRecepisse: '2026-12-01' };
  const p = await h.api.saveDgiTvaPaiement(pay, actor);
  assert.equal(p.id, 'paid_tva_bizA_2026-11');
  assert.equal(h.records.get('dgiTvaPaiements/paid_tva_bizA_2026-11').montantPaye, 150.5);
  await assert.rejects(() => h.api.saveDgiTvaPaiement({ ...pay, numeroRecepisse: 'R-2' }, actor), /déjà été réglée/);
  assert.deepEqual([...h.api.unpaidDeclarations([{ id: d.id }, { id: 'other' }], [p])].map((x) => x.id), ['other']);
});

test('TVA: a rate above 100 % or a missing month is refused', async () => {
  const h = await serviceHarness('src/services/dgiTvaService.ts');
  await assert.rejects(() => h.api.saveDgiTvaDeclaration({ ...tva(11, 2026), tauxTva: 160 }, actor), /taux/);
  await assert.rejects(() => h.api.saveDgiTvaDeclaration({ ...tva(0, 2026) }, actor), /mois/);
});

const figures = (over: Record<string, number | null> = {}) => ({
  chiffreAffaires: 500000, beneficeImposable: 100000, perteFiscale: null, impotDroitCommun: 30000, impotRegimeMinier: null,
  impotMinimum: null, impotAutres: null, acompte1: 5000, acompte2: 5000, acompte3: null, acomptesSousTotal: 1, soldeAPayer: 20000, tropPercu: null, ...over,
});

test('IBP: one declaration per taxpayer and year; the sous-total is worked out', async () => {
  const h = await serviceHarness('src/services/dgiIbpService.ts');
  const d = await h.api.saveDgiIbpDeclaration({ ...who, annee: 2025, figures: figures() }, actor);
  assert.equal(d.id, 'ibp_bizA_2025');
  assert.equal(d.figures.acomptesSousTotal, 10000); // (a)+(b)+(c), not the 1 the card sent
  await assert.rejects(() => h.api.saveDgiIbpDeclaration({ ...who, annee: 2025, figures: figures() }, actor), /existe déjà .* 2025/);
  await h.api.saveDgiIbpDeclaration({ ...who, annee: 2026, figures: figures() }, actor);
  await assert.rejects(() => h.api.saveDgiIbpDeclaration({ ...who, annee: 2027, figures: figures({ chiffreAffaires: null }) }, actor), /chiffre d’affaires/);
});

test('IBP: a declaration is paid once', async () => {
  const h = await serviceHarness('src/services/dgiIbpService.ts');
  const d = await h.api.saveDgiIbpDeclaration({ ...who, annee: 2025, figures: figures() }, actor);
  const pay = { ...who, declarationId: d.id, annee: 2025, modePaiement: 'Virement', montantPaye: 20000, numeroAttestation: 'AT-1', dateDepot: '2026-11-30' };
  await h.api.saveDgiIbpPaiement(pay, actor);
  assert.equal(h.records.get('dgiIbpPaiements/paid_ibp_bizA_2025').modePaiement, 'Virement');
  await assert.rejects(() => h.api.saveDgiIbpPaiement({ ...pay, numeroAttestation: 'AT-2' }, actor), /déjà été réglée/);
  await assert.rejects(() => h.api.saveDgiIbpPaiement({ ...pay, declarationId: 'x', modePaiement: 'Bitcoin' }, actor), /mode de paiement/);
});

test('the DGI rules make TVA and IBP records final, filed in the caller’s own name', () => {
  const rules = fs.readFileSync(path.join(process.cwd(), 'firestore.dgi.rules'), 'utf8');
  for (const c of ['dgiTvaDeclarations', 'dgiTvaPaiements', 'dgiIbpDeclarations', 'dgiIbpPaiements']) {
    const start = rules.indexOf(`match /${c}/`);
    assert.ok(start >= 0, `${c} is missing from the DGI rules`);
    const block = rules.slice(start, rules.indexOf('\n    }', start));
    assert.match(block, /allow update, delete: if false;/);
    assert.match(block, /request\.resource\.data\.createdByUid == request\.auth\.uid/);
  }
});
