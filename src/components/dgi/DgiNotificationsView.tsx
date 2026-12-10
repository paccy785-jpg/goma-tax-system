import React, { useMemo, useState } from 'react';
import { Bell, Search, X } from 'lucide-react';
import { when } from '../../hooks/useNotificationsFeed';
import { EmptyState, Panel } from '../ui';
import { DGI_KIND_META, DgiNotificationKind, useDgiNotificationsFeed } from './useDgiNotificationsFeed';

/**
 * Notifications of the DGI portal — the same tab as on the DPRNK portal, on
 * the DGI database only: every declaration saved (IPR, TVA, IBP, IBP-PE,
 * ACOMPTE, SOLDE IBP-PE, IBP-MICRO) and every payment confirmed. The feed
 * itself lives in `useDgiNotificationsFeed`, shared with the DGI bell menu in
 * the top bar.
 */

type Filter = 'all' | DgiNotificationKind;

const FILTERS: { id: Filter; label: string }[] = [
  { id: 'all', label: 'Toutes' },
  { id: 'ipr', label: 'Déclarations IPR' },
  { id: 'tva', label: 'Déclarations TVA' },
  { id: 'ibp', label: 'Déclarations IBP' },
  { id: 'ibpPetites', label: 'Déclarations IBP-PE' },
  { id: 'acompte', label: 'Bordereaux ACOMPTE' },
  { id: 'soldeIbpPetites', label: 'Bordereaux SOLDE IBP-PE' },
  { id: 'ibpMicro', label: 'Déclarations IBP-MICRO' },
  { id: 'paiement', label: 'Paiements' },
];

export const DgiNotificationsView: React.FC = () => {
  const notices = useDgiNotificationsFeed();
  const [filter, setFilter] = useState<Filter>('all');
  const [q, setQ] = useState('');

  const shown = useMemo(() => {
    const base = filter === 'all' ? notices : notices.filter((n) => n.kind === filter);
    const query = q.trim().toLowerCase();
    if (!query) return base;
    const tokens = query.split(/\s+/);
    return base.filter((n) => tokens.every((t) => `${n.title} ${n.detail}`.toLowerCase().includes(t)));
  }, [notices, filter, q]);

  const count = (f: Filter) => (f === 'all' ? notices.length : notices.filter((n) => n.kind === f).length);

  return (
    <>
      <div className="mb-4 max-w-xl relative">
        <Search className="w-4 h-4 absolute left-3.5 top-1/2 -translate-y-1/2 text-faint pointer-events-none" />
        <input
          type="search"
          value={q}
          onChange={(e) => setQ(e.target.value)}
          onKeyDown={(e) => e.key === 'Escape' && setQ('')}
          aria-label="Rechercher dans les notifications"
          className="w-full h-11 pl-10 pr-10 rounded-[12px] border border-line bg-surface text-sm text-ink placeholder:text-faint focus:border-accent focus:outline-none transition-premium shadow-xs"
        />
        {q && (
          <button
            type="button"
            onClick={() => setQ('')}
            aria-label="Effacer la recherche"
            className="absolute right-2.5 top-1/2 -translate-y-1/2 p-1 rounded-md text-muted hover:text-ink hover:bg-surface2 cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        )}
      </div>

      <Panel
        title="Notifications"
        subtitle={`${shown.length} notification${shown.length === 1 ? '' : 's'}`}
        padding="none"
      >
        <div className="px-6 py-3.5 border-b border-line flex items-center gap-2 flex-wrap">
          {FILTERS.map((f) => {
            const on = filter === f.id;
            return (
              <button
                key={f.id}
                type="button"
                onClick={() => setFilter(f.id)}
                className={`inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-[8px] text-[12px] font-medium transition-premium cursor-pointer ${
                  on ? 'bg-accent text-white font-semibold' : 'bg-surface2 text-muted hover:bg-line hover:text-ink'
                }`}
              >
                {f.label}
                <span className={`text-[11px] font-bold tabular-nums ${on ? 'text-white/80' : 'text-faint'}`}>
                  {count(f.id)}
                </span>
              </button>
            );
          })}
        </div>

        {shown.length === 0 ? (
          <div className="p-6">
            <EmptyState
              icon={<Bell className="w-5 h-5" />}
              title={q.trim() ? 'Aucun résultat' : 'Aucune notification'}
              description={
                q.trim()
                  ? `Aucune notification ne correspond à « ${q.trim()} ».`
                  : 'Les déclarations enregistrées et les paiements confirmés apparaîtront ici.'
              }
              actionLabel={q.trim() ? 'Effacer la recherche' : undefined}
              onAction={q.trim() ? () => setQ('') : undefined}
            />
          </div>
        ) : (
          <ul className="divide-y divide-line">
            {shown.map((n) => {
              const meta = DGI_KIND_META[n.kind];
              return (
                <li key={n.id} className="px-6 py-3.5 flex items-start gap-3.5 hover:bg-surface2/30 transition-premium">
                  <span className={`mt-0.5 w-8 h-8 rounded-[10px] flex items-center justify-center shrink-0 ${meta.tint}`}>
                    {meta.icon}
                  </span>
                  <div className="min-w-0 flex-1">
                    <div className="flex items-baseline justify-between gap-3">
                      <span className="text-xs font-semibold text-ink truncate" title={n.title}>
                        {n.title}
                      </span>
                      <span className="text-[11px] text-faint shrink-0 tabular-nums">{when(n.at)}</span>
                    </div>
                    <div className="flex items-baseline justify-between gap-3 mt-0.5">
                      <span className="text-[12px] text-muted truncate" title={n.detail}>
                        <span className="font-semibold">{meta.label}</span>
                        {n.parts.map((part, i) => (
                          <React.Fragment key={i}>
                            {' • '}
                            <span>{part}</span>
                          </React.Fragment>
                        ))}
                      </span>
                      {n.amount && (
                        <span className="text-xs font-bold text-ink tabular-nums shrink-0" data-no-i18n>
                          {n.amount}
                        </span>
                      )}
                    </div>
                  </div>
                </li>
              );
            })}
          </ul>
        )}
      </Panel>
    </>
  );
};
