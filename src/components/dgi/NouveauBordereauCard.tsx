import React, { useEffect } from 'react';
import { X } from 'lucide-react';
import { Button } from '../ui';

/**
 * The "Nouvelle déclaration" card of the ACOMPTE and SOLDE IBP-PE subtabs —
 * the same frame as the other subtabs' cards (header, body, footer). The
 * bordereau's own fields are not defined yet, so the body says so; nothing
 * is saved from it.
 */
export const NouveauBordereauCard: React.FC<{ title: string; onClose: () => void }> = ({ title, onClose }) => {
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-navy/60 backdrop-blur-xs"
      onMouseDown={(e) => e.target === e.currentTarget && onClose()}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-label="Nouvelle déclaration"
        className="bg-surface rounded-[18px] border border-line shadow-2xl w-full max-w-2xl max-h-[92vh] flex flex-col overflow-hidden animate-in fade-in zoom-in-95 duration-150"
      >
        {/* Header */}
        <div className="shrink-0 px-6 py-4.5 border-b border-line flex items-center justify-between gap-3 bg-surface">
          <div className="min-w-0">
            <span className="text-[11px] font-bold uppercase tracking-[0.14em] text-accent font-sans">{title}</span>
            <h2 className="font-display text-lg font-bold text-ink tracking-tight">Nouvelle déclaration</h2>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Fermer"
            className="p-1.5 rounded-[8px] text-muted hover:text-ink hover:bg-surface2 transition-premium cursor-pointer shrink-0"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Body */}
        <div className="flex-1 min-h-0 p-6">
          <p className="text-sm text-muted">Les champs de ce bordereau ne sont pas encore définis.</p>
        </div>

        {/* Footer */}
        <div className="shrink-0 px-6 py-4 border-t border-line flex justify-end gap-3 bg-surface">
          <Button variant="ghost" size="md" onClick={onClose}>
            Fermer
          </Button>
        </div>
      </div>
    </div>
  );
};
