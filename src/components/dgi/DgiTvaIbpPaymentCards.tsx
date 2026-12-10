import React, { useEffect, useMemo, useState } from 'react';
import { AlertCircle, Save, X } from 'lucide-react';
import { Button } from '../ui';
import { TaxpayerSearch } from '../transfer/TaxpayerSearch';
import { parseFigure } from '../../utils/parseFigure';
import { todayDateString } from '../../utils/date';
import { moisLabel } from '../../services/dgiCalculImpotService';
import { DGI_MODES_PAIEMENT } from '../../services/dgiDeclarationService';
import {
  saveDgiTvaPaiement,
  unpaidDeclarations,
  type DgiTvaDeclaration,
  type DgiTvaPaiement,
} from '../../services/dgiTvaService';
import {
  DGI_IBP_MODES_PAIEMENT,
  saveDgiIbpPaiement,
  type DgiIbpDeclaration,
  type DgiIbpPaiement,
} from '../../services/dgiIbpService';
import {
  saveDgiIbpPetitePaiement,
  type DgiIbpPetiteDeclaration,
  type DgiIbpPetitePaiement,
} from '../../services/dgiIbpPetitesService';
import {
  DGI_ACOMPTE_MODES_PAIEMENT,
  saveDgiAcomptePaiement,
  type DgiAcompteDeclaration,
  type DgiAcomptePaiement,
} from '../../services/dgiAcompteService';
import {
  saveDgiSoldeIbpPetitesPaiement,
  type DgiSoldeIbpPetitesDeclaration,
  type DgiSoldeIbpPetitesPaiement,
} from '../../services/dgiSoldeIbpPetitesService';
import {
  DGI_IBP_MICRO_MODES_PAIEMENT,
  saveDgiIbpMicroPaiement,
  type DgiIbpMicroDeclaration,
  type DgiIbpMicroPaiement,
} from '../../services/dgiIbpMicroService';
import type { Business, UserRole } from '../../types';

type Actor = { uid: string; displayName: string; role: UserRole };

const inputClass =
  'w-full px-3.5 py-2 bg-surface2 border rounded-[10px] text-xs text-ink placeholder:text-muted focus:border-accent focus:outline-none transition-premium font-sans';

/** An amount of these tables: whole numbers as is, others with two decimals (1 600 000,50). */
export const figureText = (n: number) =>
  Number.isFinite(n)
    ? n.toLocaleString('fr-FR', { minimumFractionDigits: Number.isInteger(n) ? 0 : 2, maximumFractionDigits: 2 })
    : '—';

/**
 * A TVA, IBP, IBP-PE or SOLDE IBP-PE amount, in Congolese francs: "32 650,50 FC"
 * — the same "FC" as the IPR amounts.
 */
export const fcText = (n: number) => (Number.isFinite(n) ? `${figureText(n)} FC` : '—');

/** The address shown under a taxpayer — the same line as on the other cards. */
const adresseOf = (b: Business) => [b.physicalAddress, b.quartier, b.commune].filter(Boolean).join(', ');

/**
 * The taxpayer of the declaration whose row opened the card: from the
 * registry, or — if it has not loaded or no longer lists them — as the
 * declaration names them.
 */
function taxpayerOf(
  taxpayers: Business[],
  d?: { contribuableId: string; contribuableName?: string; contribuableNif?: string } | null,
): Business | null {
  if (!d) return null;
  return (
    taxpayers.find((b) => b.id === d.contribuableId) ||
    ({ id: d.contribuableId, businessName: d.contribuableName || '', nif: d.contribuableNif || '' } as Business)
  );
}

/** The same number, however it is spelled (spaces, case). */
const sameNumber = (a: string, b: string) =>
  a.trim().replace(/\s+/g, ' ').toUpperCase() === b.trim().replace(/\s+/g, ' ').toUpperCase();

/** A TVA declaration's month: "Novembre 2026". */
export const tvaPeriodeLabel = (periode?: string) =>
  periode && /^\d{4}-\d{2}$/.test(periode) ? `${moisLabel(Number(periode.slice(5)))} ${periode.slice(0, 4)}` : '—';

/** The frame shared by both cards: header, scrolling body, footer with Enregistrer. */
const CardFrame: React.FC<{
  eyebrow: string;
  saving: boolean;
  formError: string;
  onClose: () => void;
  onSave: () => void;
  children: React.ReactNode;
}> = ({ eyebrow, saving, formError, onClose, onSave, children }) => {
  // Not while saving: closing mid-save would hide the outcome.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !saving) onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose, saving]);

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-navy/60 backdrop-blur-xs"
      onMouseDown={(e) => e.target === e.currentTarget && !saving && onClose()}
    >
      <div className="bg-surface rounded-[18px] border border-line shadow-2xl w-full max-w-2xl max-h-[92vh] flex flex-col overflow-hidden animate-in fade-in zoom-in-95 duration-150">
        <div className="shrink-0 px-6 py-4.5 border-b border-line flex items-center justify-between gap-3 bg-surface">
          <div className="min-w-0">
            <span className="text-[11px] font-bold uppercase tracking-[0.14em] text-accent font-sans">{eyebrow}</span>
            <h2 className="font-display text-lg font-bold text-ink tracking-tight">Fill in declaration</h2>
          </div>
          <button
            type="button"
            onClick={onClose}
            disabled={saving}
            aria-label="Fermer"
            className="p-1.5 rounded-[8px] text-muted hover:text-ink hover:bg-surface2 transition-premium cursor-pointer shrink-0 disabled:opacity-50"
          >
            <X className="w-4 h-4" />
          </button>
        </div>
        <div className="flex-1 min-h-0 scroll-y-smooth">
          <fieldset disabled={saving} className="p-6 space-y-5 min-w-0">
            {children}
          </fieldset>
        </div>
        <div className="shrink-0 px-6 py-3.5 border-t border-line bg-surface2/40 flex items-center justify-between gap-3">
          <div className="min-w-0 text-[12px]">
            {formError ? (
              <span className="inline-flex items-center gap-1.5 text-danger font-semibold">
                <AlertCircle className="w-3.5 h-3.5 shrink-0" />
                {formError}
              </span>
            ) : null}
          </div>
          <div className="flex items-center gap-2.5 shrink-0">
            <Button variant="ghost" size="md" onClick={onClose} disabled={saving}>
              Annuler
            </Button>
            <Button variant="primary" size="md" icon={<Save className="w-4 h-4" />} onClick={onSave} disabled={saving}>
              {saving ? 'Enregistrement…' : 'Enregistrer'}
            </Button>
          </div>
        </div>
      </div>
    </div>
  );
};

const Label: React.FC<{ htmlFor: string; children: React.ReactNode }> = ({ htmlFor, children }) => (
  <label htmlFor={htmlFor} className="block text-xs font-semibold text-ink mb-1">
    {children}
  </label>
);
const FieldError: React.FC<{ text?: string }> = ({ text }) =>
  text ? <p className="mt-1 text-[11px] text-danger">{text}</p> : null;

/**
 * The declaration this payment settles: the taxpayer's declarations not paid
 * yet. The one chosen is kept — if a colleague pays it meanwhile, the card
 * says so instead of moving the payment to another period.
 */
function useDeclarationChoice<D extends { id: string; contribuableId: string; createdAt?: string }>(
  declarations: D[],
  paiements: { declarationId?: string }[],
  contribuable: Business | null,
  initialId = '',
) {
  const [declarationId, setDeclarationId] = useState(initialId);
  const mine = useMemo(
    () =>
      contribuable
        ? unpaidDeclarations(
            declarations
              .filter((d) => d.contribuableId === contribuable.id)
              .sort((a, b) => (b.createdAt || '').localeCompare(a.createdAt || '')),
            paiements,
          )
        : [],
    [declarations, paiements, contribuable],
  );
  const chosen = declarationId ? mine.find((d) => d.id === declarationId) || null : mine[0] || null;
  const gone = !!declarationId && !chosen && !!contribuable;
  const hasAny = !!contribuable && declarations.some((d) => d.contribuableId === contribuable.id);
  const missingMessage = gone
    ? 'Cette déclaration vient d’être réglée par un autre paiement. Choisissez-en une autre.'
    : hasAny
      ? 'Toutes les déclarations de ce contribuable sont déjà réglées.'
      : 'Ce contribuable n’a aucune déclaration enregistrée (onglet Declarations).';
  return { mine, chosen, gone, setDeclarationId, missingMessage };
}

/**
 * The TVA subtab's "Fill in declaration" card, in the order given: the
 * taxpayer, the TVA declaration paid (its month), the Montant payé (the
 * declaration's "TVA nette à verser"), MODE DE PAIEMENT (Espèces), N° du
 * récépissé, Date du récépissé.
 */
export const FillTvaPaiementCard: React.FC<{
  taxpayers: Business[];
  declarations: DgiTvaDeclaration[];
  paiements: DgiTvaPaiement[];
  actor: Actor;
  /** The declaration whose row button opened the card: its taxpayer and itself come pre-selected. */
  initialDeclaration?: DgiTvaDeclaration | null;
  onClose: () => void;
}> = ({ taxpayers, declarations, paiements, actor, initialDeclaration, onClose }) => {
  const [contribuable, setContribuable] = useState<Business | null>(() => taxpayerOf(taxpayers, initialDeclaration));
  const { mine, chosen, gone, setDeclarationId, missingMessage } = useDeclarationChoice(
    declarations,
    paiements,
    contribuable,
    initialDeclaration?.id,
  );
  const montant = chosen ? chosen.tvaNetteAVerser ?? 0 : null;
  const [modePaiement, setModePaiement] = useState<string>(DGI_MODES_PAIEMENT[0]);
  const [numeroRecepisse, setNumeroRecepisse] = useState('');
  const [dateRecepisse, setDateRecepisse] = useState('');
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [formError, setFormError] = useState('');
  const [saving, setSaving] = useState(false);
  const border = (k: string) => (errors[k] ? 'border-danger' : 'border-line');

  const save = async () => {
    if (saving) return;
    const e: Record<string, string> = {};
    if (!contribuable) e.contribuable = 'Choisissez le contribuable.';
    else if (!chosen) e.declaration = missingMessage;
    if (!numeroRecepisse.trim()) e.numeroRecepisse = 'Saisissez le numéro du récépissé.';
    else if (paiements.some((p) => sameNumber(p.numeroRecepisse || '', numeroRecepisse))) {
      e.numeroRecepisse = 'Ce numéro de récépissé a déjà été utilisé pour un autre paiement.';
    }
    if (!dateRecepisse) e.dateRecepisse = 'Saisissez la date du récépissé.';
    else if (dateRecepisse > todayDateString()) e.dateRecepisse = 'La date du récépissé ne peut pas être dans le futur.';
    setErrors(e);
    if (Object.keys(e).length > 0 || !contribuable || !chosen || montant === null) {
      setFormError('Corrigez les champs signalés en rouge.');
      return;
    }
    setFormError('');
    setSaving(true);
    try {
      await saveDgiTvaPaiement(
        {
          declarationId: chosen.id,
          contribuableId: contribuable.id,
          contribuableName: contribuable.businessName || chosen.contribuableName || '',
          contribuableNif: contribuable.nif || chosen.contribuableNif || '',
          contribuableAdresse: adresseOf(contribuable),
          periode: chosen.periode,
          modePaiement,
          montantPaye: montant,
          numeroRecepisse,
          dateRecepisse,
        },
        actor,
      );
      onClose();
    } catch (err) {
      setFormError(err instanceof Error ? err.message : 'L’enregistrement a échoué. Réessayez.');
      setSaving(false);
    }
  };

  return (
    <CardFrame eyebrow="Taxe sur la valeur ajoutée" saving={saving} formError={formError} onClose={onClose} onSave={save}>
      <TaxpayerSearch
        id="dgi-acct-tva-contribuable"
        label="Contribuable"
        hint="Nom, NIF ou commune"
        taxpayers={taxpayers}
        value={contribuable}
        onChange={(b) => {
          setContribuable(b);
          setDeclarationId('');
          setErrors((x) => ({ ...x, contribuable: '', declaration: '' }));
        }}
        error={errors.contribuable || undefined}
        showAllOnFocus
      />
      {/* The TVA declaration paid — its month (Declarations tab). */}
      <div>
        <Label htmlFor="dgi-acct-tva-declaration">Déclaration</Label>
        <select
          id="dgi-acct-tva-declaration"
          value={chosen?.id || (gone ? '__gone' : '')}
          onChange={(e) => setDeclarationId(e.target.value)}
          disabled={!contribuable || mine.length === 0}
          className={`${inputClass} ${border('declaration')} cursor-pointer disabled:cursor-not-allowed disabled:text-muted`}
        >
          {!contribuable ? (
            <option value="">Choisir le contribuable d’abord</option>
          ) : mine.length === 0 ? (
            <option value="">Aucune déclaration pour ce contribuable</option>
          ) : (
            <>
              {gone && (
                <option value="__gone" disabled>
                  — Choisir une déclaration —
                </option>
              )}
              {mine.map((d) => (
                <option key={d.id} value={d.id}>
                  {tvaPeriodeLabel(d.periode)}
                </option>
              ))}
            </>
          )}
        </select>
        <FieldError text={errors.declaration || (gone ? missingMessage : '')} />
      </div>
      {/* Montant payé — the declaration's TVA nette à verser, filled in. */}
      <div>
        <Label htmlFor="dgi-acct-tva-montant">Montant payé</Label>
        <input
          id="dgi-acct-tva-montant"
          type="text"
          readOnly
          tabIndex={-1}
          value={montant === null ? '' : fcText(montant)}
          placeholder="—"
          className={`${inputClass} border-line tabular-nums font-semibold bg-surface2/60 cursor-default`}
        />
        <p className="mt-1 text-[11px] text-muted">TVA nette à verser de la déclaration choisie (onglet Declarations).</p>
      </div>
      {/* MODE DE PAIEMENT — Espèces only, as on the IPR card. */}
      <div>
        <Label htmlFor="dgi-acct-tva-mode">Mode de paiement</Label>
        <select
          id="dgi-acct-tva-mode"
          value={modePaiement}
          onChange={(e) => setModePaiement(e.target.value)}
          className={`${inputClass} border-line cursor-pointer`}
        >
          {DGI_MODES_PAIEMENT.map((m) => (
            <option key={m} value={m}>
              {m}
            </option>
          ))}
        </select>
      </div>
      <div>
        <Label htmlFor="dgi-acct-tva-num-recepisse">N° du récépissé</Label>
        <input
          id="dgi-acct-tva-num-recepisse"
          type="text"
          autoComplete="off"
          value={numeroRecepisse}
          onChange={(e) => {
            setNumeroRecepisse(e.target.value);
            setErrors((x) => ({ ...x, numeroRecepisse: '' }));
          }}
          className={`${inputClass} ${border('numeroRecepisse')} font-mono tabular-nums`}
        />
        <FieldError text={errors.numeroRecepisse} />
      </div>
      <div>
        <Label htmlFor="dgi-acct-tva-date-recepisse">Date du récépissé</Label>
        <input
          id="dgi-acct-tva-date-recepisse"
          type="date"
          value={dateRecepisse}
          onChange={(e) => {
            setDateRecepisse(e.target.value);
            setErrors((x) => ({ ...x, dateRecepisse: '' }));
          }}
          className={`${inputClass} ${border('dateRecepisse')} cursor-pointer`}
        />
        <FieldError text={errors.dateRecepisse} />
      </div>
    </CardFrame>
  );
};

/**
 * The IBP subtab's "Fill in declaration" card: the taxpayer, the IBP
 * declaration paid (its year), MODE DE PAIEMENT, Montant payé (once a mode is
 * chosen; pre-filled with the declaration's SOLDE A PAYER, editable), then
 * RESERVE A L'ADMINISTRATION — N° Attestation de paiement, Date de dépôt de
 * la déclaration.
 */
export const FillIbpPaiementCard: React.FC<{
  taxpayers: Business[];
  declarations: DgiIbpDeclaration[];
  paiements: DgiIbpPaiement[];
  actor: Actor;
  /** The declaration whose row button opened the card: its taxpayer and itself come pre-selected. */
  initialDeclaration?: DgiIbpDeclaration | null;
  onClose: () => void;
}> = ({ taxpayers, declarations, paiements, actor, initialDeclaration, onClose }) => {
  const [contribuable, setContribuable] = useState<Business | null>(() => taxpayerOf(taxpayers, initialDeclaration));
  const { mine, chosen, gone, setDeclarationId, missingMessage } = useDeclarationChoice(
    declarations,
    paiements,
    contribuable,
    initialDeclaration?.id,
  );
  const [modePaiement, setModePaiement] = useState('');
  /** Montant payé, kept as typed; pre-filled with SOLDE A PAYER of the declaration chosen. */
  const [montantPaye, setMontantPaye] = useState('');
  const soldeOf = (d: DgiIbpDeclaration | null) => {
    const n = d?.figures?.soldeAPayer;
    return typeof n === 'number' ? String(n) : '';
  };
  // Each time the declaration changes, start from its SOLDE A PAYER.
  useEffect(() => {
    setMontantPaye(soldeOf(chosen));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [chosen?.id]);
  const montant = parseFigure(montantPaye);
  const montantInvalide = montantPaye.trim() !== '' && !Number.isFinite(montant);
  const [numeroAttestation, setNumeroAttestation] = useState('');
  const [dateDepot, setDateDepot] = useState('');
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [formError, setFormError] = useState('');
  const [saving, setSaving] = useState(false);
  const border = (k: string) => (errors[k] ? 'border-danger' : 'border-line');

  const save = async () => {
    if (saving) return;
    const e: Record<string, string> = {};
    if (!contribuable) e.contribuable = 'Choisissez le contribuable.';
    else if (!chosen) e.declaration = missingMessage;
    if (!modePaiement) e.modePaiement = 'Choisissez le mode de paiement.';
    else if (!montantPaye.trim()) e.montantPaye = 'Saisissez le montant payé.';
    else if (!Number.isFinite(montant) || montant < 0) e.montantPaye = 'Montant invalide.';
    if (!numeroAttestation.trim()) e.numeroAttestation = 'Saisissez le numéro de l’attestation de paiement.';
    else if (paiements.some((p) => sameNumber(p.numeroAttestation || '', numeroAttestation))) {
      e.numeroAttestation = 'Ce numéro d’attestation a déjà été utilisé pour un autre paiement.';
    }
    if (!dateDepot) e.dateDepot = 'Saisissez la date de dépôt de la déclaration.';
    else if (dateDepot > todayDateString()) e.dateDepot = 'La date de dépôt ne peut pas être dans le futur.';
    setErrors(e);
    if (Object.keys(e).length > 0 || !contribuable || !chosen) {
      setFormError('Corrigez les champs signalés en rouge.');
      return;
    }
    setFormError('');
    setSaving(true);
    try {
      await saveDgiIbpPaiement(
        {
          declarationId: chosen.id,
          contribuableId: contribuable.id,
          contribuableName: contribuable.businessName || chosen.contribuableName || '',
          contribuableNif: contribuable.nif || chosen.contribuableNif || '',
          contribuableAdresse: adresseOf(contribuable),
          annee: chosen.annee,
          modePaiement,
          montantPaye: montant,
          numeroAttestation,
          dateDepot,
        },
        actor,
      );
      onClose();
    } catch (err) {
      setFormError(err instanceof Error ? err.message : 'L’enregistrement a échoué. Réessayez.');
      setSaving(false);
    }
  };

  return (
    <CardFrame eyebrow="Impôt sur les bénéfices et profits" saving={saving} formError={formError} onClose={onClose} onSave={save}>
      <TaxpayerSearch
        id="dgi-acct-ibp-contribuable"
        label="Contribuable"
        hint="Nom, NIF ou commune"
        taxpayers={taxpayers}
        value={contribuable}
        onChange={(b) => {
          setContribuable(b);
          setDeclarationId('');
          setErrors((x) => ({ ...x, contribuable: '', declaration: '' }));
        }}
        error={errors.contribuable || undefined}
        showAllOnFocus
      />
      {/* The IBP declaration paid — its year (Declarations tab). */}
      <div>
        <Label htmlFor="dgi-acct-ibp-declaration">Déclaration</Label>
        <select
          id="dgi-acct-ibp-declaration"
          value={chosen?.id || (gone ? '__gone' : '')}
          onChange={(e) => setDeclarationId(e.target.value)}
          disabled={!contribuable || mine.length === 0}
          className={`${inputClass} ${border('declaration')} cursor-pointer disabled:cursor-not-allowed disabled:text-muted`}
        >
          {!contribuable ? (
            <option value="">Choisir le contribuable d’abord</option>
          ) : mine.length === 0 ? (
            <option value="">Aucune déclaration pour ce contribuable</option>
          ) : (
            <>
              {gone && (
                <option value="__gone" disabled>
                  — Choisir une déclaration —
                </option>
              )}
              {mine.map((d) => (
                <option key={d.id} value={d.id}>
                  Année {d.annee}
                </option>
              ))}
            </>
          )}
        </select>
        <FieldError text={errors.declaration || (gone ? missingMessage : '')} />
      </div>
      <div>
        <Label htmlFor="dgi-acct-ibp-mode">Mode de paiement</Label>
        <select
          id="dgi-acct-ibp-mode"
          value={modePaiement}
          onChange={(e) => {
            setModePaiement(e.target.value);
            setErrors((x) => ({ ...x, modePaiement: '' }));
          }}
          className={`${inputClass} ${border('modePaiement')} cursor-pointer`}
        >
          <option value="">— Sélectionner —</option>
          {DGI_IBP_MODES_PAIEMENT.map((m) => (
            <option key={m} value={m}>
              {m}
            </option>
          ))}
        </select>
        <FieldError text={errors.modePaiement} />
      </div>
      {/* Shown once a MODE DE PAIEMENT is chosen. */}
      {modePaiement !== '' && (
        <div>
          <Label htmlFor="dgi-acct-ibp-montant">Montant payé</Label>
          <div className="relative">
            <input
              id="dgi-acct-ibp-montant"
              type="text"
              inputMode="decimal"
              autoComplete="off"
              value={montantPaye}
              onChange={(e) => {
                setMontantPaye(e.target.value);
                setErrors((x) => ({ ...x, montantPaye: '' }));
              }}
              placeholder="0.00"
              aria-invalid={montantInvalide || !!errors.montantPaye}
              className={`${inputClass} ${montantInvalide || errors.montantPaye ? 'border-danger' : 'border-line'} tabular-nums pr-10`}
            />
            {/* Congolese francs, as every IBP amount. */}
            <span className="absolute right-3 top-1/2 -translate-y-1/2 text-xs text-muted pointer-events-none" data-no-i18n>
              FC
            </span>
          </div>
          <FieldError text={errors.montantPaye || (montantInvalide ? 'Montant invalide.' : '')} />
          <p className="mt-1 text-[11px] text-muted">Pré-rempli avec le SOLDE A PAYER de la déclaration choisie.</p>
        </div>
      )}
      {/* RESERVE A L’ADMINISTRATION */}
      <section className="rounded-[14px] border border-line p-4 space-y-4">
        <h3 className="text-[12px] font-bold uppercase tracking-[0.08em] text-ink">RESERVE A L’ADMINISTRATION</h3>
        <div>
          <Label htmlFor="dgi-acct-ibp-attestation">N° Attestation de paiement</Label>
          <input
            id="dgi-acct-ibp-attestation"
            type="text"
            autoComplete="off"
            value={numeroAttestation}
            onChange={(e) => {
              setNumeroAttestation(e.target.value);
              setErrors((x) => ({ ...x, numeroAttestation: '' }));
            }}
            className={`${inputClass} ${border('numeroAttestation')} font-mono tabular-nums`}
          />
          <FieldError text={errors.numeroAttestation} />
        </div>
        <div>
          <Label htmlFor="dgi-acct-ibp-date-depot">Date de dépôt de la déclaration</Label>
          <input
            id="dgi-acct-ibp-date-depot"
            type="date"
            value={dateDepot}
            onChange={(e) => {
              setDateDepot(e.target.value);
              setErrors((x) => ({ ...x, dateDepot: '' }));
            }}
            className={`${inputClass} ${border('dateDepot')} cursor-pointer`}
          />
          <FieldError text={errors.dateDepot} />
        </div>
      </section>
    </CardFrame>
  );
};

/**
 * The IBP-PE "Fill in declaration" card: the taxpayer, the IBP-PE declaration
 * paid (its year), the Montant payé (the declaration's own, the sum of its two
 * quotités), MODE DE PAIEMENT (Espèces), N° du récépissé, Date du récépissé.
 */
export const FillIbpPetitesPaiementCard: React.FC<{
  taxpayers: Business[];
  declarations: DgiIbpPetiteDeclaration[];
  paiements: DgiIbpPetitePaiement[];
  actor: Actor;
  /** The declaration whose row button opened the card: its taxpayer and itself come pre-selected. */
  initialDeclaration?: DgiIbpPetiteDeclaration | null;
  onClose: () => void;
}> = ({ taxpayers, declarations, paiements, actor, initialDeclaration, onClose }) => {
  const [contribuable, setContribuable] = useState<Business | null>(() => taxpayerOf(taxpayers, initialDeclaration));
  const { mine, chosen, gone, setDeclarationId, missingMessage } = useDeclarationChoice(
    declarations,
    paiements,
    contribuable,
    initialDeclaration?.id,
  );
  const montant = chosen ? chosen.montantPaye : null;
  const [modePaiement, setModePaiement] = useState<string>(DGI_MODES_PAIEMENT[0]);
  const [numeroRecepisse, setNumeroRecepisse] = useState('');
  const [dateRecepisse, setDateRecepisse] = useState('');
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [formError, setFormError] = useState('');
  const [saving, setSaving] = useState(false);
  const border = (k: string) => (errors[k] ? 'border-danger' : 'border-line');

  const save = async () => {
    if (saving) return;
    const e: Record<string, string> = {};
    if (!contribuable) e.contribuable = 'Choisissez le contribuable.';
    else if (!chosen) e.declaration = missingMessage;
    if (!numeroRecepisse.trim()) e.numeroRecepisse = 'Saisissez le numéro du récépissé.';
    else if (paiements.some((p) => sameNumber(p.numeroRecepisse || '', numeroRecepisse))) {
      e.numeroRecepisse = 'Ce numéro de récépissé a déjà été utilisé pour un autre paiement.';
    }
    if (!dateRecepisse) e.dateRecepisse = 'Saisissez la date du récépissé.';
    else if (dateRecepisse > todayDateString()) e.dateRecepisse = 'La date du récépissé ne peut pas être dans le futur.';
    setErrors(e);
    if (Object.keys(e).length > 0 || !contribuable || !chosen || montant === null) {
      setFormError('Corrigez les champs signalés en rouge.');
      return;
    }
    setFormError('');
    setSaving(true);
    try {
      await saveDgiIbpPetitePaiement(
        {
          declarationId: chosen.id,
          contribuableId: contribuable.id,
          contribuableName: contribuable.businessName || chosen.contribuableName || '',
          contribuableNif: contribuable.nif || chosen.contribuableNif || '',
          contribuableAdresse: adresseOf(contribuable) || chosen.contribuableAdresse || '',
          annee: chosen.annee,
          modePaiement,
          montantPaye: montant,
          numeroRecepisse,
          dateRecepisse,
        },
        actor,
      );
      onClose();
    } catch (err) {
      setFormError(err instanceof Error ? err.message : 'L’enregistrement a échoué. Réessayez.');
      setSaving(false);
    }
  };

  return (
    <CardFrame
      eyebrow="Impôt sur les bénéfices et profits — petites entreprises"
      saving={saving}
      formError={formError}
      onClose={onClose}
      onSave={save}
    >
      <TaxpayerSearch
        id="dgi-acct-ibp-petites-contribuable"
        label="Contribuable"
        hint="Nom, NIF ou commune"
        taxpayers={taxpayers}
        value={contribuable}
        onChange={(b) => {
          setContribuable(b);
          setDeclarationId('');
          setErrors((x) => ({ ...x, contribuable: '', declaration: '' }));
        }}
        error={errors.contribuable || undefined}
        showAllOnFocus
      />
      {/* The IBP-PE declaration paid — its year (Declarations tab). */}
      <div>
        <Label htmlFor="dgi-acct-ibp-petites-declaration">Déclaration</Label>
        <select
          id="dgi-acct-ibp-petites-declaration"
          value={chosen?.id || (gone ? '__gone' : '')}
          onChange={(e) => setDeclarationId(e.target.value)}
          disabled={!contribuable || mine.length === 0}
          className={`${inputClass} ${border('declaration')} cursor-pointer disabled:cursor-not-allowed disabled:text-muted`}
        >
          {!contribuable ? (
            <option value="">Choisir le contribuable d’abord</option>
          ) : mine.length === 0 ? (
            <option value="">Aucune déclaration pour ce contribuable</option>
          ) : (
            <>
              {gone && (
                <option value="__gone" disabled>
                  — Choisir une déclaration —
                </option>
              )}
              {mine.map((d) => (
                <option key={d.id} value={d.id}>
                  {d.annee !== undefined ? `Année ${d.annee}` : 'Déclaration'} — {d.natureActivite}
                </option>
              ))}
            </>
          )}
        </select>
        <FieldError text={errors.declaration || (gone ? missingMessage : '')} />
      </div>
      {/* Montant payé — the declaration's own (quotités 60 % + 40 %). */}
      <div>
        <Label htmlFor="dgi-acct-ibp-petites-montant">Montant payé</Label>
        <input
          id="dgi-acct-ibp-petites-montant"
          type="text"
          readOnly
          tabIndex={-1}
          value={montant === null ? '' : fcText(montant)}
          placeholder="—"
          className={`${inputClass} border-line tabular-nums font-semibold bg-surface2/60 cursor-default`}
        />
        <p className="mt-1 text-[11px] text-muted">Montant payé de la déclaration choisie (onglet Declarations).</p>
      </div>
      <div>
        <Label htmlFor="dgi-acct-ibp-petites-mode">Mode de paiement</Label>
        <select
          id="dgi-acct-ibp-petites-mode"
          value={modePaiement}
          onChange={(e) => setModePaiement(e.target.value)}
          className={`${inputClass} border-line cursor-pointer`}
        >
          {DGI_MODES_PAIEMENT.map((m) => (
            <option key={m} value={m}>
              {m}
            </option>
          ))}
        </select>
      </div>
      <div>
        <Label htmlFor="dgi-acct-ibp-petites-num-recepisse">N° du récépissé</Label>
        <input
          id="dgi-acct-ibp-petites-num-recepisse"
          type="text"
          autoComplete="off"
          value={numeroRecepisse}
          onChange={(e) => {
            setNumeroRecepisse(e.target.value);
            setErrors((x) => ({ ...x, numeroRecepisse: '' }));
          }}
          className={`${inputClass} ${border('numeroRecepisse')} font-mono tabular-nums`}
        />
        <FieldError text={errors.numeroRecepisse} />
      </div>
      <div>
        <Label htmlFor="dgi-acct-ibp-petites-date-recepisse">Date du récépissé</Label>
        <input
          id="dgi-acct-ibp-petites-date-recepisse"
          type="date"
          value={dateRecepisse}
          onChange={(e) => {
            setDateRecepisse(e.target.value);
            setErrors((x) => ({ ...x, dateRecepisse: '' }));
          }}
          className={`${inputClass} ${border('dateRecepisse')} cursor-pointer`}
        />
        <FieldError text={errors.dateRecepisse} />
      </div>
    </CardFrame>
  );
};

/**
 * The "Fill in declaration" card of a SOLDE IBP-PE bordereau, as for the
 * IBP-PE: the taxpayer, the bordereau paid, the Montant payé (its Solde dû),
 * Mode de paiement, N° de la quittance, Date de la quittance.
 */
export const FillSoldeIbpPetitesPaiementCard: React.FC<{
  taxpayers: Business[];
  declarations: DgiSoldeIbpPetitesDeclaration[];
  paiements: DgiSoldeIbpPetitesPaiement[];
  actor: Actor;
  /** The declaration whose row button opened the card: its taxpayer and itself come pre-selected. */
  initialDeclaration?: DgiSoldeIbpPetitesDeclaration | null;
  onClose: () => void;
}> = ({ taxpayers, declarations, paiements, actor, initialDeclaration, onClose }) => {
  const [contribuable, setContribuable] = useState<Business | null>(() => taxpayerOf(taxpayers, initialDeclaration));
  const { mine, chosen, gone, setDeclarationId, missingMessage } = useDeclarationChoice(
    declarations,
    paiements,
    contribuable,
    initialDeclaration?.id,
  );
  // Montant payé — the bordereau's Solde dû.
  const montant = chosen && Number.isFinite(chosen.soldeDu) ? chosen.soldeDu : null;
  // The bordereau records its Mode de paiement (Espèces); the card starts from it.
  const [modePaiement, setModePaiement] = useState<string>(initialDeclaration?.modePaiement || DGI_MODES_PAIEMENT[0]);
  const [numeroQuittance, setNumeroQuittance] = useState('');
  const [dateQuittance, setDateQuittance] = useState('');
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [formError, setFormError] = useState('');
  const [saving, setSaving] = useState(false);
  const border = (k: string) => (errors[k] ? 'border-danger' : 'border-line');

  const save = async () => {
    if (saving) return;
    const e: Record<string, string> = {};
    if (!contribuable) e.contribuable = 'Choisissez le contribuable.';
    else if (!chosen) e.declaration = missingMessage;
    if (!numeroQuittance.trim()) e.numeroQuittance = 'Saisissez le numéro de la quittance.';
    else if (paiements.some((p) => sameNumber(p.numeroQuittance || '', numeroQuittance))) {
      e.numeroQuittance = 'Ce numéro de quittance a déjà été utilisé pour un autre paiement.';
    }
    if (!dateQuittance) e.dateQuittance = 'Saisissez la date de la quittance.';
    else if (dateQuittance > todayDateString()) e.dateQuittance = 'La date de la quittance ne peut pas être dans le futur.';
    setErrors(e);
    if (Object.keys(e).length > 0 || !contribuable || !chosen || montant === null) {
      setFormError('Corrigez les champs signalés en rouge.');
      return;
    }
    setFormError('');
    setSaving(true);
    try {
      await saveDgiSoldeIbpPetitesPaiement(
        {
          declarationId: chosen.id,
          contribuableId: contribuable.id,
          contribuableName: contribuable.businessName || chosen.contribuableName || '',
          contribuableNif: contribuable.nif || chosen.contribuableNif || '',
          contribuableAdresse: adresseOf(contribuable) || chosen.contribuableAdresse || '',
          modePaiement,
          montantPaye: montant,
          numeroQuittance,
          dateQuittance,
        },
        actor,
      );
      onClose();
    } catch (err) {
      setFormError(err instanceof Error ? err.message : 'L’enregistrement a échoué. Réessayez.');
      setSaving(false);
    }
  };

  return (
    <CardFrame
      eyebrow="BORDEREAU DE VERSEMENT DU SOLDE DE IBP A CHARGE DES PETITES ENTREPRISES"
      saving={saving}
      formError={formError}
      onClose={onClose}
      onSave={save}
    >
      <TaxpayerSearch
        id="dgi-acct-solde-ibp-pe-contribuable"
        label="Contribuable"
        hint="Nom, NIF ou commune"
        taxpayers={taxpayers}
        value={contribuable}
        onChange={(b) => {
          setContribuable(b);
          setDeclarationId('');
          setErrors((x) => ({ ...x, contribuable: '', declaration: '' }));
        }}
        error={errors.contribuable || undefined}
        showAllOnFocus
      />
      {/* The SOLDE IBP-PE bordereau paid — its Solde dû (Declarations tab). */}
      <div>
        <Label htmlFor="dgi-acct-solde-ibp-pe-declaration">Déclaration</Label>
        <select
          id="dgi-acct-solde-ibp-pe-declaration"
          value={chosen?.id || (gone ? '__gone' : '')}
          onChange={(e) => setDeclarationId(e.target.value)}
          disabled={!contribuable || mine.length === 0}
          className={`${inputClass} ${border('declaration')} cursor-pointer disabled:cursor-not-allowed disabled:text-muted`}
        >
          {!contribuable ? (
            <option value="">Choisir le contribuable d’abord</option>
          ) : mine.length === 0 ? (
            <option value="">Aucune déclaration pour ce contribuable</option>
          ) : (
            <>
              {gone && (
                <option value="__gone" disabled>
                  — Choisir une déclaration —
                </option>
              )}
              {mine.map((d) => (
                <option key={d.id} value={d.id}>
                  {`Solde dû ${fcText(d.soldeDu)}`}
                </option>
              ))}
            </>
          )}
        </select>
        <FieldError text={errors.declaration || (gone ? missingMessage : '')} />
      </div>
      {/* Montant payé — the bordereau's Solde dû. */}
      <div>
        <Label htmlFor="dgi-acct-solde-ibp-pe-montant">Montant payé</Label>
        <input
          id="dgi-acct-solde-ibp-pe-montant"
          type="text"
          readOnly
          tabIndex={-1}
          value={montant === null ? '' : fcText(montant)}
          placeholder="—"
          className={`${inputClass} border-line tabular-nums font-semibold bg-surface2/60 cursor-default`}
        />
        <p className="mt-1 text-[11px] text-muted">Solde dû du bordereau choisi (onglet Declarations).</p>
      </div>
      <div>
        <Label htmlFor="dgi-acct-solde-ibp-pe-mode">Mode de paiement</Label>
        <select
          id="dgi-acct-solde-ibp-pe-mode"
          value={modePaiement}
          onChange={(e) => setModePaiement(e.target.value)}
          className={`${inputClass} border-line cursor-pointer`}
        >
          {DGI_MODES_PAIEMENT.map((m) => (
            <option key={m} value={m}>
              {m}
            </option>
          ))}
        </select>
      </div>
      {/* N° de la quittance, then right below it the Date de la quittance. */}
      <div>
        <Label htmlFor="dgi-acct-solde-ibp-pe-num-quittance">N° de la quittance</Label>
        <input
          id="dgi-acct-solde-ibp-pe-num-quittance"
          type="text"
          autoComplete="off"
          value={numeroQuittance}
          onChange={(e) => {
            setNumeroQuittance(e.target.value);
            setErrors((x) => ({ ...x, numeroQuittance: '' }));
          }}
          className={`${inputClass} ${border('numeroQuittance')} font-mono tabular-nums`}
        />
        <FieldError text={errors.numeroQuittance} />
      </div>
      <div>
        <Label htmlFor="dgi-acct-solde-ibp-pe-date-quittance">Date de la quittance</Label>
        <input
          id="dgi-acct-solde-ibp-pe-date-quittance"
          type="date"
          value={dateQuittance}
          onChange={(e) => {
            setDateQuittance(e.target.value);
            setErrors((x) => ({ ...x, dateQuittance: '' }));
          }}
          className={`${inputClass} ${border('dateQuittance')} cursor-pointer`}
        />
        <FieldError text={errors.dateQuittance} />
      </div>
    </CardFrame>
  );
};

/**
 * The "Fill in declaration" card of an ACOMPTE bordereau, as for the SOLDE
 * IBP-PE: the taxpayer, the bordereau paid (by its Acompte dû), the Montant
 * payé (the bordereau's), Mode de paiement (Chèque certifié, Virement,
 * Autres), N° du récépissé, Date du récépissé.
 */
export const FillAcomptePaiementCard: React.FC<{
  taxpayers: Business[];
  declarations: DgiAcompteDeclaration[];
  paiements: DgiAcomptePaiement[];
  actor: Actor;
  /** The declaration whose row button opened the card: its taxpayer and itself come pre-selected. */
  initialDeclaration?: DgiAcompteDeclaration | null;
  onClose: () => void;
}> = ({ taxpayers, declarations, paiements, actor, initialDeclaration, onClose }) => {
  const [contribuable, setContribuable] = useState<Business | null>(() => taxpayerOf(taxpayers, initialDeclaration));
  const { mine, chosen, gone, setDeclarationId, missingMessage } = useDeclarationChoice(
    declarations,
    paiements,
    contribuable,
    initialDeclaration?.id,
  );
  // Montant payé — the bordereau's own (typed on its card).
  const montant = chosen && Number.isFinite(chosen.montantPaye) ? chosen.montantPaye : null;
  // The bordereau records its Mode de paiement (Espèces); the card starts from it.
  // The bordereau records its Mode de paiement; the card starts from it.
  const [modePaiement, setModePaiement] = useState<string>(initialDeclaration?.modePaiement || '');
  // Another declaration chosen: its own Mode de paiement, never the previous one's.
  useEffect(() => {
    if (chosen) setModePaiement(chosen.modePaiement || '');
  }, [chosen?.id]);
  const [numeroRecepisse, setNumeroRecepisse] = useState('');
  const [dateRecepisse, setDateRecepisse] = useState('');
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [formError, setFormError] = useState('');
  const [saving, setSaving] = useState(false);
  const border = (k: string) => (errors[k] ? 'border-danger' : 'border-line');

  const save = async () => {
    if (saving) return;
    const e: Record<string, string> = {};
    if (!contribuable) e.contribuable = 'Choisissez le contribuable.';
    else if (!chosen) e.declaration = missingMessage;
    if (!modePaiement) e.modePaiement = 'Choisissez le mode de paiement.';
    if (!numeroRecepisse.trim()) e.numeroRecepisse = 'Saisissez le numéro du récépissé.';
    else if (paiements.some((p) => sameNumber(p.numeroRecepisse || '', numeroRecepisse))) {
      e.numeroRecepisse = 'Ce numéro de récépissé a déjà été utilisé pour un autre paiement.';
    }
    if (!dateRecepisse) e.dateRecepisse = 'Saisissez la date du récépissé.';
    else if (dateRecepisse > todayDateString()) e.dateRecepisse = 'La date du récépissé ne peut pas être dans le futur.';
    setErrors(e);
    if (Object.keys(e).length > 0 || !contribuable || !chosen || montant === null) {
      setFormError('Corrigez les champs signalés en rouge.');
      return;
    }
    setFormError('');
    setSaving(true);
    try {
      await saveDgiAcomptePaiement(
        {
          declarationId: chosen.id,
          contribuableId: contribuable.id,
          contribuableName: contribuable.businessName || chosen.contribuableName || '',
          contribuableNif: contribuable.nif || chosen.contribuableNif || '',
          contribuableAdresse: adresseOf(contribuable) || chosen.contribuableAdresse || '',
          modePaiement,
          montantPaye: montant,
          numeroRecepisse,
          dateRecepisse,
        },
        actor,
      );
      onClose();
    } catch (err) {
      setFormError(err instanceof Error ? err.message : 'L’enregistrement a échoué. Réessayez.');
      setSaving(false);
    }
  };

  return (
    <CardFrame
      eyebrow="BORDEREAU DE VERSEMENT D’ACOMPTE PROVISIONNEL"
      saving={saving}
      formError={formError}
      onClose={onClose}
      onSave={save}
    >
      <TaxpayerSearch
        id="dgi-acct-acompte-contribuable"
        label="Contribuable"
        hint="Nom, NIF ou commune"
        taxpayers={taxpayers}
        value={contribuable}
        onChange={(b) => {
          setContribuable(b);
          setDeclarationId('');
          setErrors((x) => ({ ...x, contribuable: '', declaration: '' }));
        }}
        error={errors.contribuable || undefined}
        showAllOnFocus
      />
      {/* The ACOMPTE bordereau paid — its Acompte dû (Declarations tab). */}
      <div>
        <Label htmlFor="dgi-acct-acompte-declaration">Déclaration</Label>
        <select
          id="dgi-acct-acompte-declaration"
          value={chosen?.id || (gone ? '__gone' : '')}
          onChange={(e) => setDeclarationId(e.target.value)}
          disabled={!contribuable || mine.length === 0}
          className={`${inputClass} ${border('declaration')} cursor-pointer disabled:cursor-not-allowed disabled:text-muted`}
        >
          {!contribuable ? (
            <option value="">Choisir le contribuable d’abord</option>
          ) : mine.length === 0 ? (
            <option value="">Aucune déclaration pour ce contribuable</option>
          ) : (
            <>
              {gone && (
                <option value="__gone" disabled>
                  — Choisir une déclaration —
                </option>
              )}
              {mine.map((d) => (
                <option key={d.id} value={d.id}>
                  {`Acompte dû ${fcText(d.acompteDu)}`}
                </option>
              ))}
            </>
          )}
        </select>
        <FieldError text={errors.declaration || (gone ? missingMessage : '')} />
      </div>
      {/* Montant payé — the bordereau's own. */}
      <div>
        <Label htmlFor="dgi-acct-acompte-montant">Montant payé</Label>
        <input
          id="dgi-acct-acompte-montant"
          type="text"
          readOnly
          tabIndex={-1}
          value={montant === null ? '' : fcText(montant)}
          placeholder="—"
          className={`${inputClass} border-line tabular-nums font-semibold bg-surface2/60 cursor-default`}
        />
        <p className="mt-1 text-[11px] text-muted">Montant payé du bordereau choisi (onglet Declarations).</p>
      </div>
      <div>
        <Label htmlFor="dgi-acct-acompte-mode">Mode de paiement</Label>
        <select
          id="dgi-acct-acompte-mode"
          value={modePaiement}
          onChange={(e) => {
            setModePaiement(e.target.value);
            setErrors((x) => ({ ...x, modePaiement: '' }));
          }}
          className={`${inputClass} ${border('modePaiement')} cursor-pointer`}
        >
          <option value="">— Sélectionner —</option>
          {DGI_ACOMPTE_MODES_PAIEMENT.map((m) => (
            <option key={m} value={m}>
              {m}
            </option>
          ))}
        </select>
        <FieldError text={errors.modePaiement} />
      </div>
      {/* N° du récépissé, then right below it the Date du récépissé. */}
      <div>
        <Label htmlFor="dgi-acct-acompte-num-recepisse">N° du récépissé</Label>
        <input
          id="dgi-acct-acompte-num-recepisse"
          type="text"
          autoComplete="off"
          value={numeroRecepisse}
          onChange={(e) => {
            setNumeroRecepisse(e.target.value);
            setErrors((x) => ({ ...x, numeroRecepisse: '' }));
          }}
          className={`${inputClass} ${border('numeroRecepisse')} font-mono tabular-nums`}
        />
        <FieldError text={errors.numeroRecepisse} />
      </div>
      <div>
        <Label htmlFor="dgi-acct-acompte-date-recepisse">Date du récépissé</Label>
        <input
          id="dgi-acct-acompte-date-recepisse"
          type="date"
          value={dateRecepisse}
          onChange={(e) => {
            setDateRecepisse(e.target.value);
            setErrors((x) => ({ ...x, dateRecepisse: '' }));
          }}
          className={`${inputClass} ${border('dateRecepisse')} cursor-pointer`}
        />
        <FieldError text={errors.dateRecepisse} />
      </div>
    </CardFrame>
  );
};

/**
 * The "Fill in declaration" card of an IBP-MICRO declaration, as for the
 * SOLDE IBP-PE: the taxpayer, the declaration paid (by its Impôt forfaitaire
 * annuel à payer), the Montant payé (the declaration's), Mode de paiement
 * (Espèces, Chèque certifié, Virement), N° de la quittance, then right below
 * it the Date de la quittance.
 */
export const FillIbpMicroPaiementCard: React.FC<{
  taxpayers: Business[];
  declarations: DgiIbpMicroDeclaration[];
  paiements: DgiIbpMicroPaiement[];
  actor: Actor;
  /** The declaration whose row button opened the card: its taxpayer and itself come pre-selected. */
  initialDeclaration?: DgiIbpMicroDeclaration | null;
  onClose: () => void;
}> = ({ taxpayers, declarations, paiements, actor, initialDeclaration, onClose }) => {
  const [contribuable, setContribuable] = useState<Business | null>(() => taxpayerOf(taxpayers, initialDeclaration));
  const { mine, chosen, gone, setDeclarationId, missingMessage } = useDeclarationChoice(
    declarations,
    paiements,
    contribuable,
    initialDeclaration?.id,
  );
  // Montant payé — the declaration's.
  const montant = chosen && Number.isFinite(chosen.montantPaye) ? chosen.montantPaye : null;
  // The declaration records its Mode de paiement; the card starts from it.
  const [modePaiement, setModePaiement] = useState<string>(initialDeclaration?.modePaiement || '');
  // Another declaration chosen: its own Mode de paiement, never the previous one's.
  useEffect(() => {
    if (chosen) setModePaiement(chosen.modePaiement || '');
  }, [chosen?.id]);
  const [numeroQuittance, setNumeroQuittance] = useState('');
  const [dateQuittance, setDateQuittance] = useState('');
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [formError, setFormError] = useState('');
  const [saving, setSaving] = useState(false);
  const border = (k: string) => (errors[k] ? 'border-danger' : 'border-line');

  const save = async () => {
    if (saving) return;
    const e: Record<string, string> = {};
    if (!contribuable) e.contribuable = 'Choisissez le contribuable.';
    else if (!chosen) e.declaration = missingMessage;
    if (!modePaiement) e.modePaiement = 'Choisissez le mode de paiement.';
    if (!numeroQuittance.trim()) e.numeroQuittance = 'Saisissez le numéro de la quittance.';
    else if (paiements.some((p) => sameNumber(p.numeroQuittance || '', numeroQuittance))) {
      e.numeroQuittance = 'Ce numéro de quittance a déjà été utilisé pour un autre paiement.';
    }
    if (!dateQuittance) e.dateQuittance = 'Saisissez la date de la quittance.';
    else if (dateQuittance > todayDateString()) e.dateQuittance = 'La date de la quittance ne peut pas être dans le futur.';
    setErrors(e);
    if (Object.keys(e).length > 0 || !contribuable || !chosen || montant === null) {
      setFormError('Corrigez les champs signalés en rouge.');
      return;
    }
    setFormError('');
    setSaving(true);
    try {
      await saveDgiIbpMicroPaiement(
        {
          declarationId: chosen.id,
          contribuableId: contribuable.id,
          contribuableName: contribuable.businessName || chosen.contribuableName || '',
          contribuableNif: contribuable.nif || chosen.contribuableNif || '',
          contribuableAdresse: adresseOf(contribuable) || chosen.contribuableAdresse || '',
          modePaiement,
          montantPaye: montant,
          numeroQuittance,
          dateQuittance,
        },
        actor,
      );
      onClose();
    } catch (err) {
      setFormError(err instanceof Error ? err.message : 'L’enregistrement a échoué. Réessayez.');
      setSaving(false);
    }
  };

  return (
    <CardFrame
      eyebrow="DECLARATION DE L’IMPOT FORFAITAIRE A CHARGE DES MICRO ESES EN MATIERE D’IBP"
      saving={saving}
      formError={formError}
      onClose={onClose}
      onSave={save}
    >
      <TaxpayerSearch
        id="dgi-acct-ibp-micro-contribuable"
        label="Contribuable"
        hint="Nom, NIF ou commune"
        taxpayers={taxpayers}
        value={contribuable}
        onChange={(b) => {
          setContribuable(b);
          setDeclarationId('');
          setErrors((x) => ({ ...x, contribuable: '', declaration: '' }));
        }}
        error={errors.contribuable || undefined}
        showAllOnFocus
      />
      {/* The IBP-MICRO declaration paid — by its Impôt forfaitaire annuel à payer (Declarations tab). */}
      <div>
        <Label htmlFor="dgi-acct-ibp-micro-declaration">Déclaration</Label>
        <select
          id="dgi-acct-ibp-micro-declaration"
          value={chosen?.id || (gone ? '__gone' : '')}
          onChange={(e) => setDeclarationId(e.target.value)}
          disabled={!contribuable || mine.length === 0}
          className={`${inputClass} ${border('declaration')} cursor-pointer disabled:cursor-not-allowed disabled:text-muted`}
        >
          {!contribuable ? (
            <option value="">Choisir le contribuable d’abord</option>
          ) : mine.length === 0 ? (
            <option value="">Aucune déclaration pour ce contribuable</option>
          ) : (
            <>
              {gone && (
                <option value="__gone" disabled>
                  — Choisir une déclaration —
                </option>
              )}
              {mine.map((d) => (
                <option key={d.id} value={d.id}>
                  {`Impôt forfaitaire ${fcText(d.impotForfaitaireAnnuel)}`}
                </option>
              ))}
            </>
          )}
        </select>
        <FieldError text={errors.declaration || (gone ? missingMessage : '')} />
      </div>
      {/* Montant payé — the declaration's. */}
      <div>
        <Label htmlFor="dgi-acct-ibp-micro-montant">Montant payé</Label>
        <input
          id="dgi-acct-ibp-micro-montant"
          type="text"
          readOnly
          tabIndex={-1}
          value={montant === null ? '' : fcText(montant)}
          placeholder="—"
          className={`${inputClass} border-line tabular-nums font-semibold bg-surface2/60 cursor-default`}
        />
        <p className="mt-1 text-[11px] text-muted">Montant payé de la déclaration choisie (onglet Declarations).</p>
      </div>
      <div>
        <Label htmlFor="dgi-acct-ibp-micro-mode">Mode de paiement</Label>
        <select
          id="dgi-acct-ibp-micro-mode"
          value={modePaiement}
          onChange={(e) => {
            setModePaiement(e.target.value);
            setErrors((x) => ({ ...x, modePaiement: '' }));
          }}
          className={`${inputClass} ${border('modePaiement')} cursor-pointer`}
        >
          <option value="">— Sélectionner —</option>
          {DGI_IBP_MICRO_MODES_PAIEMENT.map((m) => (
            <option key={m} value={m}>
              {m}
            </option>
          ))}
        </select>
        <FieldError text={errors.modePaiement} />
      </div>
      {/* N° de la quittance, then right below it the Date de la quittance. */}
      <div>
        <Label htmlFor="dgi-acct-ibp-micro-num-quittance">N° de la quittance</Label>
        <input
          id="dgi-acct-ibp-micro-num-quittance"
          type="text"
          autoComplete="off"
          value={numeroQuittance}
          onChange={(e) => {
            setNumeroQuittance(e.target.value);
            setErrors((x) => ({ ...x, numeroQuittance: '' }));
          }}
          className={`${inputClass} ${border('numeroQuittance')} font-mono tabular-nums`}
        />
        <FieldError text={errors.numeroQuittance} />
      </div>
      <div>
        <Label htmlFor="dgi-acct-ibp-micro-date-quittance">Date de la quittance</Label>
        <input
          id="dgi-acct-ibp-micro-date-quittance"
          type="date"
          value={dateQuittance}
          onChange={(e) => {
            setDateQuittance(e.target.value);
            setErrors((x) => ({ ...x, dateQuittance: '' }));
          }}
          className={`${inputClass} ${border('dateQuittance')} cursor-pointer`}
        />
        <FieldError text={errors.dateQuittance} />
      </div>
    </CardFrame>
  );
};
