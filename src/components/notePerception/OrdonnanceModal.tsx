import React, { useEffect, useMemo, useState } from 'react';
import { Stamp, X, Loader2, Lock, RotateCcw, UserRound } from 'lucide-react';
import { useAuth } from '../../contexts/AuthContext';
import { useToast } from '../../contexts/ToastContext';
import {
  addOrdonnance,
  dateTaxationOf,
  montantEnLettres,
  NotePerception,
} from '../../services/notePerceptionService';
import { parseAmount } from '../../utils/taxCalc';
import { formatMoney } from '../../utils/money';
import { todayDateString } from '../../utils/date';
import { Button } from '../ui';

const fieldClass =
  'w-full h-11 px-3.5 text-[13px] rounded-[12px] border bg-surface text-ink placeholder:text-faint shadow-[inset_0_1px_2px_rgb(23_37_57/0.05)] hover:border-muted/40 focus:border-accent focus:ring-4 focus:ring-accent/10 focus:outline-none transition-premium font-sans';

/** YYYY-MM-DD → DD/MM/YYYY, read as a calendar date. */
const frDay = (d: string) => (d ? d.split('-').reverse().join('/') : '—');

/** A numbered field, laid out like the other cards. */
const Row: React.FC<{
  n: number;
  label: string;
  htmlFor?: string;
  hint?: string;
  error?: string;
  children: React.ReactNode;
}> = ({ n, label, htmlFor, hint, error, children }) => (
  <div className="grid grid-cols-[28px_1fr] gap-3 items-start">
    <span className="mt-0.5 w-7 h-7 rounded-[9px] bg-accent-soft text-accent text-[12px] font-bold flex items-center justify-center font-mono shadow-[inset_0_1px_0_rgb(255_255_255/0.6)]">
      {n}
    </span>
    <div className="space-y-1.5 min-w-0">
      <div className="flex items-baseline justify-between gap-2">
        <label htmlFor={htmlFor} className="text-[11px] font-bold uppercase tracking-[0.08em] text-muted">
          {label}
        </label>
        {hint && <span className="text-[11px] font-mono text-faint shrink-0">{hint}</span>}
      </div>
      {children}
      {error && <p className="text-[12px] text-danger">{error}</p>}
    </div>
  </div>
);

/**
 * A date input that also reports when it holds a date the browser cannot read
 * (e.g. 31/04): the field keeps showing it while its value silently becomes "".
 */
const DateField: React.FC<
  Omit<React.InputHTMLAttributes<HTMLInputElement>, 'type' | 'onChange' | 'value'> & {
    value: string;
    onDateChange: (value: string, bad: boolean) => void;
  }
> = ({ value, onDateChange, ...rest }) => {
  const report = (el: HTMLInputElement) => onDateChange(el.value, el.validity.badInput);
  return (
    <input
      {...rest}
      type="date"
      value={value}
      onChange={(e) => report(e.currentTarget)}
      onInput={(e) => report(e.currentTarget)}
      onKeyUp={(e) => report(e.currentTarget)}
      onBlur={(e) => report(e.currentTarget)}
    />
  );
};

const BAD_DATE = "Date invalide — ce jour n'existe pas dans le calendrier (ex. 31/04).";

/** The redevable a note was issued to, as the taxateur recorded it. */
const redevableOf = (n: NotePerception) => (n.taxateur?.contribuableName || '').trim() || 'Contribuable non renseigné';

/** One line of the Contribuable dropdown: who, which note, how much, when taxed. */
const noteLabel = (n: NotePerception) =>
  `${redevableOf(n)} — ${n.taxateur.numeroFacture} — ${formatMoney(n.taxateur.montantUSD)} — taxée le ${frDay(dateTaxationOf(n))}`;

export const OrdonnanceModal: React.FC<{
  isOpen: boolean;
  onClose: () => void;
  /** Every note de perception; only those not yet ordonnancées can be picked. */
  notes: NotePerception[];
}> = ({ isOpen, onClose, notes }) => {
  const { userProfile } = useAuth();
  const { showToast } = useToast();
  const today = todayDateString();

  const awaiting = useMemo(() => notes.filter((n) => !n.ordonnateur), [notes]);

  const [noteId, setNoteId] = useState('');
  const [avis, setAvis] = useState('');
  const [montant, setMontant] = useState('');
  const [auPlusTard, setAuPlusTard] = useState('');
  const [auPlusTardBad, setAuPlusTardBad] = useState(false);
  const [dateOrd, setDateOrd] = useState(today);
  const [dateOrdBad, setDateOrdBad] = useState(false);
  const [nom, setNom] = useState('');
  const [showErrors, setShowErrors] = useState(false);
  const [saving, setSaving] = useState(false);

  // A note that was ordonnancée meanwhile (by someone else) drops out of the pick.
  useEffect(() => {
    if (noteId && !awaiting.some((n) => n.id === noteId)) setNoteId('');
  }, [awaiting, noteId]);

  useEffect(() => {
    if (!isOpen) return;
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && !saving && onClose();
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [isOpen, onClose, saving]);

  const note = awaiting.find((n) => n.id === noteId) || null;
  const dateTaxation = note ? dateTaxationOf(note) : '';

  const montantUSD = useMemo(() => {
    const v = parseAmount(montant);
    return Number.isFinite(v) ? v : NaN;
  }, [montant]);
  const lettres = Number.isFinite(montantUSD) && montantUSD > 0 ? montantEnLettres(montantUSD) : '';

  const errors = useMemo(
    () => ({
      note: !note ? 'Sélectionnez le contribuable et sa note de perception.' : '',
      avis: !avis.trim() ? "Saisissez l'avis de l'ordonnateur." : '',
      montant: !montant.trim()
        ? 'Saisissez le montant ordonné.'
        : !Number.isFinite(montantUSD)
          ? 'Montant invalide.'
          : montantUSD <= 0
            ? 'Le montant ordonné doit être supérieur à zéro.'
            : '',
      auPlusTard: auPlusTardBad
        ? BAD_DATE
        : !auPlusTard
          ? 'Saisissez la date limite de paiement.'
          : dateOrd && auPlusTard < dateOrd
            ? "La date limite de paiement ne peut pas précéder la date d'ordonnancement."
            : '',
      dateOrd: dateOrdBad
        ? BAD_DATE
        : !dateOrd
          ? "Saisissez la date d'ordonnancement."
          : dateOrd > today
            ? "La date d'ordonnancement ne peut pas être dans le futur."
            : dateTaxation && dateOrd < dateTaxation
              ? "La date d'ordonnancement ne peut pas précéder la date de taxation."
              : '',
      nom: !nom.trim() ? "Saisissez le nom de l'ordonnateur." : '',
    }),
    [note, avis, montant, montantUSD, auPlusTard, auPlusTardBad, dateOrd, dateOrdBad, today, dateTaxation, nom]
  );
  const valid = Object.values(errors).every((e) => !e);
  const err = (k: keyof typeof errors) => (showErrors ? errors[k] : '');
  const border = (k: keyof typeof errors) => (err(k) ? 'border-danger' : 'border-line');

  if (!isOpen) return null;

  const reset = () => {
    setNoteId('');
    setAvis('');
    setMontant('');
    setAuPlusTard('');
    setAuPlusTardBad(false);
    setDateOrd(todayDateString());
    setDateOrdBad(false);
    setNom('');
    setShowErrors(false);
  };

  const save = async () => {
    setShowErrors(true);
    if (!valid || !note) return;
    if (!userProfile) {
      showToast("Connectez-vous avant d'enregistrer une ordonnance.", 'error', 'Non connecté');
      return;
    }
    setSaving(true);
    try {
      await addOrdonnance(
        note,
        {
          // The taxpayer the taxateur issued the note to.
          contribuableId: note.taxateur.contribuableId || '',
          contribuableName: note.taxateur.contribuableName || '',
          contribuableNif: note.taxateur.contribuableNif || '',
          avis,
          montantOrdonneUSD: montantUSD,
          paiementAuPlusTardLe: auPlusTard,
          dateOrdonnancement: dateOrd,
          nomOrdonnateur: nom,
        },
        { uid: userProfile.uid, displayName: userProfile.displayName, role: userProfile.role }
      );
      showToast(
        `Ordonnance enregistrée pour la note de perception ${note.taxateur.numeroFacture}.`,
        'success',
        'Ordonnance enregistrée'
      );
      reset();
      onClose();
    } catch (e) {
      showToast(e instanceof Error ? e.message : "Impossible d'enregistrer l'ordonnance.", 'error', 'Échec');
    } finally {
      setSaving(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-navy/60 backdrop-blur-sm"
      onMouseDown={(e) => e.target === e.currentTarget && !saving && onClose()}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby="ord-title"
        // Premium card, as Enroll a New Taxpayer and Add Property: a navy
        // header band, the fields on a white card over a warm cream body, a
        // pinned footer — and every grey text in black (the muted and faint
        // colours are re-pointed to the ink colour for this card only).
        className="bg-paper rounded-[22px] border border-white/40 shadow-[0_30px_80px_-20px_rgb(15_23_42/0.55),0_0_0_1px_rgb(23_37_57/0.06)] w-full max-w-lg max-h-[92vh] flex flex-col overflow-hidden animate-in fade-in zoom-in-95 duration-150"
        style={{ '--color-muted': 'var(--color-ink)', '--color-faint': 'var(--color-ink)' } as React.CSSProperties}
      >
        {/* Header */}
        <div
          className="relative px-7 py-5 text-white flex items-center justify-between gap-3 shrink-0 overflow-hidden"
          style={{
            background:
              'radial-gradient(ellipse at 100% 0%, oklch(68% 0.14 42 / 0.32), transparent 60%), linear-gradient(150deg, oklch(34% 0.058 258) 0%, oklch(26.5% 0.045 260) 100%)',
          }}
        >
          <div className="flex items-center gap-4 min-w-0">
            <span className="w-11 h-11 rounded-[14px] flex items-center justify-center shrink-0 border border-white/15 bg-white/10 shadow-[inset_0_1px_0_rgb(255_255_255/0.18),0_6px_14px_-6px_rgb(0_0_0/0.5)]">
              <Stamp className="w-5 h-5" style={{ color: 'oklch(78% 0.12 45)' }} />
            </span>
            <div className="min-w-0">
              <span className="block text-[11px] font-bold uppercase tracking-[0.18em] font-sans" style={{ color: 'oklch(78% 0.12 45)' }}>
                Ordonnateur
              </span>
              <h3 id="ord-title" className="font-display text-[22px] leading-tight font-bold text-white tracking-tight">
                Enregistrer l'ordonnance
              </h3>
              <p className="text-[12px] text-white/70 mt-0.5">Montants exprimés en dollars américains (USD)</p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            disabled={saving}
            aria-label="Fermer"
            className="p-2 rounded-[10px] text-white/70 hover:text-white hover:bg-white/10 border border-transparent hover:border-white/15 transition-premium cursor-pointer disabled:opacity-50 shrink-0"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Body */}
        <div className="p-6 overflow-y-auto scrollbar-thin">
          <div className="rounded-[16px] border border-line bg-surface p-5 space-y-5 shadow-[0_1px_2px_rgb(23_37_57/0.04),0_8px_24px_-16px_rgb(23_37_57/0.18)]">
          {/* ---- Contribuable: the notes de perception the taxateur has filled
               in and that are not yet ordonnancées ---- */}
          <div className="grid grid-cols-[28px_1fr] gap-3 items-start">
            <span className="mt-0.5 w-7 h-7 rounded-[8px] bg-accent-soft text-accent flex items-center justify-center">
              <UserRound className="w-3.5 h-3.5" />
            </span>
            <div className="space-y-1.5 min-w-0">
              <label htmlFor="ord-note" className="text-xs font-semibold text-ink">
                Contribuable
              </label>
              {awaiting.length === 0 ? (
                <p className="p-3 rounded-[10px] bg-warn/10 border border-warn/25 text-[12px] text-ink leading-relaxed">
                  Aucune note de perception n'attend d'ordonnancement. Ajoutez d'abord une note dans l'onglet
                  Note de Perception.
                </p>
              ) : (
                <select
                  id="ord-note"
                  value={noteId}
                  onChange={(e) => setNoteId(e.target.value)}
                  disabled={saving}
                  autoFocus
                  className={`${fieldClass} ${border('note')} cursor-pointer`}
                >
                  <option value="">— Sélectionner —</option>
                  {awaiting.map((n) => (
                    <option key={n.id} value={n.id}>
                      {noteLabel(n)}
                    </option>
                  ))}
                </select>
              )}
              {err('note') && awaiting.length > 0 && <p className="text-[12px] text-danger">{err('note')}</p>}
              {note && (
                <div className="rounded-[10px] bg-surface2/60 border border-line px-3 py-2 grid grid-cols-2 gap-x-4 gap-y-1 text-[12px]">
                  <span className="text-muted">Note de perception</span>
                  <span className="text-ink font-mono text-right truncate">{note.taxateur.numeroFacture}</span>
                  <span className="text-muted">Article budgétaire</span>
                  <span className="text-ink font-mono text-right truncate">{note.taxateur.articleBudgetaire}</span>
                  <span className="text-muted">Arrêté numéro</span>
                  <span className="text-ink font-mono text-right truncate">{note.taxateur.arreteNumero}</span>
                  <span className="text-muted">Montant taxé</span>
                  <span className="text-ink font-bold text-right tabular-nums">{formatMoney(note.taxateur.montantUSD)}</span>
                  <span className="text-muted">Date de taxation</span>
                  <span className="text-ink font-mono text-right tabular-nums">{frDay(dateTaxation)}</span>
                </div>
              )}
            </div>
          </div>

          <Row n={1} label="Avis de l'ordonnateur" htmlFor="ord-avis" error={err('avis')}>
            <textarea
              id="ord-avis"
              value={avis}
              onChange={(e) => setAvis(e.target.value)}
              disabled={saving}
              rows={3}
              className={`${fieldClass} ${border('avis')} resize-y min-h-[76px]`}
            />
          </Row>

          <Row n={2} label="Montant ordonné en chiffres" htmlFor="ord-montant" hint="USD" error={err('montant')}>
            <input
              id="ord-montant"
              type="text"
              inputMode="decimal"
              value={montant}
              onChange={(e) => setMontant(e.target.value)}
              disabled={saving}
              autoComplete="off"
              placeholder="0,00"
              className={`${fieldClass} ${border('montant')} tabular-nums`}
            />
            {note && (
              <button
                type="button"
                onClick={() => setMontant(String(note.taxateur.montantUSD))}
                disabled={saving}
                className="text-[12px] text-accent hover:underline cursor-pointer disabled:opacity-50"
              >
                Reprendre le montant taxé : {formatMoney(note.taxateur.montantUSD)}
              </button>
            )}
          </Row>

          <Row n={3} label="Montant ordonné en lettres" hint="(2) en toutes lettres">
            <div
              aria-readonly="true"
              className="px-3.5 py-2.5 rounded-[12px] bg-surface2 border border-line text-[13px] text-ink italic min-h-[44px] flex items-center"
            >
              {lettres || '—'}
            </div>
          </Row>

          <Row n={4} label="Le paiement doit intervenir au plus tard le" htmlFor="ord-auplustard" error={err('auPlusTard')}>
            <DateField
              id="ord-auplustard"
              value={auPlusTard}
              min={dateOrd || undefined}
              onDateChange={(v, bad) => {
                setAuPlusTard(v);
                setAuPlusTardBad(bad);
              }}
              disabled={saving}
              className={`${fieldClass} ${border('auPlusTard')} tabular-nums`}
            />
          </Row>

          <Row n={5} label="Date d'ordonnancement" htmlFor="ord-date" error={err('dateOrd')}>
            <DateField
              id="ord-date"
              value={dateOrd}
              min={dateTaxation || undefined}
              max={today}
              onDateChange={(v, bad) => {
                setDateOrd(v);
                setDateOrdBad(bad);
              }}
              disabled={saving}
              className={`${fieldClass} ${border('dateOrd')} tabular-nums`}
            />
          </Row>

          <Row n={6} label="Nom de l'ordonnateur" htmlFor="ord-nom">
            <input
              id="ord-nom"
              type="text"
              value={nom}
              onChange={(e) => setNom(e.target.value)}
              disabled={saving}
              autoComplete="off"
              placeholder="Nom de l'ordonnateur"
              className={`${fieldClass} ${border('nom')}`}
            />
            {err('nom') && <p className="text-[12px] text-danger">{err('nom')}</p>}
          </Row>

          <p className="text-[11px] text-muted flex items-start gap-1.5 leading-relaxed">
            <Lock className="w-3 h-3 shrink-0 mt-px" />
            Une fois enregistrée, l'ordonnance est verrouillée et ne peut plus être modifiée.
          </p>
          </div>
        </div>

        {/* Footer */}
        <div className="px-7 py-4 border-t border-line bg-surface flex items-center justify-between gap-2 shrink-0 shadow-[0_-8px_20px_-16px_rgb(23_37_57/0.25)]">
          <Button
            variant="ghost"
            size="sm"
            icon={<RotateCcw className="w-3.5 h-3.5" />}
            onClick={reset}
            disabled={saving}
          >
            Réinitialiser
          </Button>
          <div className="flex items-center gap-2">
            <Button variant="secondary" size="sm" onClick={onClose} disabled={saving}>
              Fermer
            </Button>
            <Button
              variant="primary"
              size="sm"
              onClick={save}
              disabled={saving || awaiting.length === 0}
              icon={saving ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Lock className="w-3.5 h-3.5" />}
            >
              {saving ? 'Enregistrement…' : 'Enregistrer'}
            </Button>
          </div>
        </div>
      </div>
    </div>
  );
};
