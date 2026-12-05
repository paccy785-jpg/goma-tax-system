import React, { useMemo, useState } from 'react';
import { Landmark, Search, X } from 'lucide-react';
import { NotePerception } from '../../services/notePerceptionService';
import { EmptyState, Panel } from '../ui';
import { ComptableSectionTable } from './NpSectionTables';

/**
 * The bureau comptable's part of each note de perception — the payment.
 *
 * A note appears here once that part has been recorded; the taxateur's part
 * stays on the Note de Perception tab.
 */
export const ComptableTable: React.FC<{
  notes: NotePerception[];
  loading: boolean;
  /** Opens the payment card — absent for read-only roles. */
  onAdd?: () => void;
  /** Opens the payment card on one note awaiting payment. */
  onFill?: (n: NotePerception) => void;
  /** Opens "Confirmer le paiement" on a note the comptable has filled in. */
  onConfirm?: (n: NotePerception) => void;
  /** The table header's action — "Remplir la note de perception". */
  action?: React.ReactNode;
}> = ({ notes, loading, onAdd, onFill, onConfirm, action }) => {
  const count = notes.filter((n) => !!n.comptable).length;
  const awaiting = notes.filter((n) => !!n.taxateur && !!n.ordonnateur && !n.comptable).length;

  /** Search by taxpayer name or NIF — every word typed must match, accents ignored. */
  const [q, setQ] = useState('');
  const fold = (x: string) => x.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();
  const words = fold(q.trim()).split(/\s+/).filter(Boolean);
  const shown = useMemo(() => {
    if (words.length === 0) return notes;
    return notes.filter((n) => {
      const hay = fold(
        [
          n.ordonnateur?.contribuableName,
          n.taxateur?.contribuableName,
          n.ordonnateur?.contribuableNif,
          n.taxateur?.contribuableNif,
        ]
          .filter(Boolean)
          .join(' ')
      );
      return words.every((w) => hay.includes(w));
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [notes, q]);

  return (
    <Panel
      title="Liste des notes de perception"
      subtitle={
        loading
          ? 'Chargement…'
          : `${awaiting} en attente de paiement • ${count} paiement${count === 1 ? '' : 's'} enregistré${count === 1 ? '' : 's'}`
      }
      actions={action}
      padding="none"
    >
      {/* Search by taxpayer name — inside the table, as on the other tabs. */}
      <div className="p-4 sm:p-5 border-b border-line bg-surface2/30">
        <div className="relative max-w-md">
          <Search className="w-4 h-4 text-muted absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
          <input
            type="search"
            value={q}
            onChange={(e) => setQ(e.target.value)}
            onKeyDown={(e) => e.key === 'Escape' && setQ('')}
            aria-label="Rechercher un contribuable par nom ou NIF"
            className="w-full pl-9 pr-9 py-2 bg-surface border border-line rounded-[10px] text-xs text-ink placeholder:text-muted focus:border-accent focus:outline-none transition-premium font-sans"
          />
          {q && (
            <button
              type="button"
              onClick={() => setQ('')}
              aria-label="Effacer la recherche"
              className="absolute right-2.5 top-1/2 -translate-y-1/2 p-1 rounded-md text-muted hover:text-ink hover:bg-surface2 cursor-pointer"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          )}
        </div>
      </div>
      <ComptableSectionTable
        notes={loading ? [] : shown}
        onFill={onFill}
        onConfirm={onConfirm}
        placeholder={
          loading ? (
            <div className="px-6 py-10 text-center text-xs text-muted">Chargement…</div>
          ) : words.length > 0 && notes.length > 0 ? (
            <div className="p-6">
              <EmptyState
                icon={<Search className="w-5 h-5" />}
                title="Aucun contribuable ne correspond"
                description={`Aucune note de perception pour un contribuable correspondant à « ${q.trim()} ».`}
                actionLabel="Effacer la recherche"
                onAction={() => setQ('')}
              />
            </div>
          ) : (
            <div className="p-6">
              <EmptyState
                icon={<Landmark className="w-5 h-5" />}
                title="Aucune note de perception à payer"
                description="Une note de perception apparaît ici dès que le taxateur et l'ordonnateur ont rempli leurs parties."
                actionLabel={onAdd ? 'Remplir la note de perception' : undefined}
                onAction={onAdd}
              />
            </div>
          )
        }
      />
    </Panel>
  );
};
