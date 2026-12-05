import React, { useEffect, useState } from 'react';
import { FileText, Search, X } from 'lucide-react';
import { MetricStrip, Panel } from '../ui';
import { subscribeToDgiAcompteDeclarations, type DgiAcompteDeclaration } from '../../services/dgiAcompteService';

/**
 * The "BORDEREAU DE VERSEMENT D’ACOMPTE PROVISIONNEL" subtab of the DGI
 * Declarations tab: its "Déclarations enregistrées" card — the number of
 * bordereaux saved — and its panel, with a search by taxpayer name.
 */
export const DgiAcompteView: React.FC = () => {
  /** Saved bordereaux, newest first. */
  const [rows, setRows] = useState<DgiAcompteDeclaration[]>([]);
  const [loading, setLoading] = useState(true);
  /** Table search by taxpayer name. */
  const [nameQuery, setNameQuery] = useState('');
  useEffect(
    () =>
      subscribeToDgiAcompteDeclarations(
        (r) => {
          setRows(r);
          setLoading(false);
        },
        () => setLoading(false),
      ),
    [],
  );
  /** Keep only the bordereaux whose taxpayer name contains every word typed. */
  const fold = (x: string) => x.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();
  const nameWords = fold(nameQuery.trim()).split(/\s+/).filter(Boolean);
  const shownRows =
    nameWords.length === 0 ? rows : rows.filter((d) => nameWords.every((w) => fold(d.contribuableName || '').includes(w)));

  return (
    <div className="space-y-4">
      {/* Registered declarations — the same card as the other subtabs. */}
      <MetricStrip
        columns={1}
        className="!mt-0"
        items={[
          {
            label: 'Déclarations enregistrées',
            value: loading ? '…' : rows.length.toLocaleString('fr-FR'),
            trendType: 'muted',
            subline: 'Bordereaux de versement d’acompte provisionnel enregistrés',
            icon: <FileText className="w-4 h-4 text-accent" />,
          },
        ]}
      />
      <Panel
        title={<span className="text-[13px] tracking-[0.03em]">BORDEREAU DE VERSEMENT D’ACOMPTE PROVISIONNEL</span>}
        padding="none"
      >
        {/* Search by taxpayer name — no text inside the field, as on the other subtabs. */}
        <div className="px-6 py-4 border-b border-line">
          <label htmlFor="dgi-acompte-name-search" className="block text-xs font-semibold text-ink mb-1.5">
            Rechercher un contribuable
          </label>
          <div className="relative max-w-md">
            <Search className="w-4 h-4 absolute left-3 top-1/2 -translate-y-1/2 text-faint pointer-events-none" />
            <input
              id="dgi-acompte-name-search"
              type="text"
              value={nameQuery}
              onChange={(e) => setNameQuery(e.target.value)}
              autoComplete="off"
              className="w-full h-10 pl-9 pr-9 text-sm rounded-[10px] border border-line bg-surface text-ink focus:border-accent focus:outline-none transition-premium"
            />
            {nameQuery && (
              <button
                type="button"
                onClick={() => setNameQuery('')}
                aria-label="Effacer"
                className="absolute right-2 top-1/2 -translate-y-1/2 p-1 rounded-md text-muted hover:text-ink hover:bg-surface2 cursor-pointer"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            )}
          </div>
        </div>
        {shownRows.length === 0 && (
          <p className="px-6 py-10 text-center text-xs text-muted">
            {loading
              ? 'Chargement…'
              : nameWords.length > 0
                ? 'Aucun contribuable ne correspond à la recherche.'
                : 'Aucun bordereau enregistré.'}
          </p>
        )}
      </Panel>
    </div>
  );
};
