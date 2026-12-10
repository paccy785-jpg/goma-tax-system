import React, { useEffect, useMemo, useState } from 'react';
import { Bell, ChevronRight, Inbox } from 'lucide-react';
import { NavigationItem } from '../../types';
import { when } from '../../hooks/useNotificationsFeed';
import { DGI_KIND_META, useDgiNotificationsFeed } from './useDgiNotificationsFeed';

/**
 * Bell menu in the DGI portal's top bar — the same menu as on the DPRNK
 * portal: the newest entries of the same feed the DGI Notifications tab shows
 * (DGI declarations and confirmed payments only). "Voir tout" opens the full
 * tab.
 *
 * The unread dot is driven by the last time the menu was opened, kept in
 * localStorage under the DGI portal's own key, so the two portals never share
 * a read state.
 */

const STORAGE_KEY = 'dgi.notifications.lastSeenAt';
const PREVIEW_LIMIT = 8;

function readLastSeen(): string {
  try {
    return localStorage.getItem(STORAGE_KEY) || '';
  } catch {
    return '';
  }
}

interface NotificationsMenuProps {
  /** Opens the full Notifications tab. Omitted by a portal without that tab. */
  onNavigate?: (view: NavigationItem) => void;
}

export const DgiNotificationsMenu: React.FC<NotificationsMenuProps> = ({ onNavigate }) => {
  const notices = useDgiNotificationsFeed();
  const [open, setOpen] = useState(false);
  const [lastSeenAt, setLastSeenAt] = useState<string>(readLastSeen);

  const unseen = useMemo(
    () => notices.filter((n) => (n.at || '') > lastSeenAt).length,
    [notices, lastSeenAt]
  );
  const preview = notices.slice(0, PREVIEW_LIMIT);

  // Escape closes the menu, as any other popover in the top bar.
  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setOpen(false);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open]);

  const markSeen = () => {
    const now = new Date().toISOString();
    setLastSeenAt(now);
    try {
      localStorage.setItem(STORAGE_KEY, now);
    } catch {
      // Private mode / storage disabled: the dot simply keeps showing.
    }
  };

  const toggle = () => {
    setOpen((wasOpen) => {
      if (!wasOpen) markSeen();
      return !wasOpen;
    });
  };

  const openFullList = () => {
    setOpen(false);
    onNavigate?.('notifications');
  };

  return (
    <div className="relative">
      <button
        type="button"
        onClick={toggle}
        title="Notifications"
        aria-label="Notifications"
        aria-haspopup="dialog"
        aria-expanded={open}
        className={`w-9 h-9 rounded-[10px] flex items-center justify-center transition-premium cursor-pointer relative ${
          open ? 'bg-line text-ink' : 'bg-surface2 hover:bg-line text-muted hover:text-ink'
        }`}
      >
        <Bell className="w-4 h-4" />
        {unseen > 0 && (
          <span className="absolute -top-1 -right-1 min-w-[16px] h-4 px-1 rounded-full bg-accent text-white text-[10px] font-bold leading-4 text-center tabular-nums shadow-2xs">
            {unseen > 9 ? '9+' : unseen}
          </span>
        )}
      </button>

      {open && (
        <>
          <div className="fixed inset-0 z-40" onClick={() => setOpen(false)} />
          <div
            role="dialog"
            aria-label="Notifications"
            className="absolute right-0 mt-2 z-50 w-[min(380px,calc(100vw-2rem))] bg-surface rounded-[18px] shadow-[0_10px_30px_oklch(20%_0.03_260/0.16)] border border-line overflow-hidden animate-in fade-in zoom-in-95 duration-100"
          >
            <div className="px-4 py-3 border-b border-line flex items-center justify-between gap-3">
              <span className="font-display text-sm font-semibold text-ink tracking-tight">Notifications</span>
              <span className="min-w-[20px] h-5 px-1.5 rounded-full bg-surface2 border border-line text-[11px] font-bold text-muted tabular-nums inline-flex items-center justify-center">
                {notices.length}
              </span>
            </div>

            {preview.length === 0 ? (
              <div className="px-4 py-8 flex flex-col items-center text-center gap-2">
                <span className="w-9 h-9 rounded-full bg-surface2 text-faint flex items-center justify-center">
                  <Inbox className="w-4 h-4" />
                </span>
                <span className="text-xs font-semibold text-ink">Aucune notification</span>
                <span className="text-[11px] text-muted leading-relaxed max-w-[260px]">
                  Les déclarations enregistrées et les paiements confirmés apparaîtront ici.
                </span>
              </div>
            ) : (
              <ul className="max-h-[380px] overflow-y-auto divide-y divide-line">
                {preview.map((n) => {
                  const meta = DGI_KIND_META[n.kind];
                  const isNew = (n.at || '') > lastSeenAt;
                  return (
                    <li key={n.id} className="px-4 py-2.5 flex items-start gap-2.5 hover:bg-surface2/40 transition-premium">
                      <span className={`mt-0.5 w-7 h-7 rounded-[9px] flex items-center justify-center shrink-0 ${meta.tint}`}>
                        {meta.icon}
                      </span>
                      <div className="min-w-0 flex-1">
                        <div className="flex items-baseline justify-between gap-2">
                          <span className="flex items-center gap-1.5 min-w-0">
                            {isNew && <span className="w-1.5 h-1.5 rounded-full bg-accent shrink-0" aria-label="Nouveau" />}
                            <span className="text-[12px] font-semibold text-ink truncate" title={n.title}>
                              {n.title}
                            </span>
                          </span>
                          <span className="text-[10px] text-faint shrink-0 tabular-nums">{when(n.at)}</span>
                        </div>
                        <div className="flex items-baseline justify-between gap-2 mt-0.5">
                          <span className="text-[11px] text-muted truncate" title={n.detail}>
                            {meta.label}
                            {n.parts.map((part, i) => (
                          <React.Fragment key={i}>
                            {' • '}
                            <span>{part}</span>
                          </React.Fragment>
                        ))}
                          </span>
                          {n.amount && (
                            <span className="text-[11px] font-bold text-ink tabular-nums shrink-0" data-no-i18n>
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

            {onNavigate && (
              <div className="border-t border-line bg-surface/60">
                <button
                  type="button"
                  onClick={openFullList}
                  className="w-full px-4 py-2.5 flex items-center justify-center gap-1.5 text-[12px] font-semibold text-accent hover:bg-accent-soft/40 transition-premium cursor-pointer"
                >
                  Voir toutes les notifications
                  <ChevronRight className="w-3.5 h-3.5" />
                </button>
              </div>
            )}
          </div>
        </>
      )}
    </div>
  );
};
