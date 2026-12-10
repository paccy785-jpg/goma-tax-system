import React from 'react';

export interface DgiTaxSubTab<T extends string> {
  id: T;
  /** The short code of the tax (IPR, TVA, IBP), shown as a badge. */
  code: string;
  /** The official title, kept in French in both languages. */
  label: string;
  hint: string;
}

/**
 * The tax subtabs of the DGI Declarations and Comptable tabs: one tile per
 * tax, side by side in equal columns, each with its short code above its full
 * official title. The long titles wrap inside their tile instead of
 * stretching a single bar across the page.
 *
 * Five tiles or more (Declarations) stack the code above the title, so the
 * tiles are narrow enough to stay in one row instead of leaving the last one
 * alone on a second row.
 */
export function DgiTaxSubTabs<T extends string>({
  tabs,
  active,
  onChange,
  ariaLabel,
  codeOnly = false,
}: {
  tabs: DgiTaxSubTab<T>[];
  active: T;
  onChange: (id: T) => void;
  ariaLabel: string;
  /** Show only the short code on each tile, without the official title. */
  codeOnly?: boolean;
}) {
  const stacked = tabs.length >= 5;
  return (
    <div
      role="tablist"
      aria-label={ariaLabel}
      className={`grid gap-3 ${
        stacked
          ? codeOnly
            ? // Code-only tiles (Declarations: seven taxes) narrow enough to keep
              // every tile on one line on a laptop screen, from 1280px wide.
              '[grid-template-columns:repeat(auto-fit,minmax(118px,1fr))]'
            : '[grid-template-columns:repeat(auto-fit,minmax(170px,1fr))]'
          : '[grid-template-columns:repeat(auto-fit,minmax(240px,1fr))]'
      }`}
    >
      {tabs.map((tab) => {
        const isActive = tab.id === active;
        return (
          <button
            key={tab.id}
            type="button"
            role="tab"
            aria-selected={isActive}
            title={tab.hint}
            aria-label={codeOnly ? tab.label : undefined}
            onClick={() => onChange(tab.id)}
            className={`group flex ${
              stacked ? 'flex-col items-start justify-start gap-2' : 'items-center gap-3'
            } text-left ${codeOnly ? 'px-3' : 'px-4'} py-3.5 rounded-[14px] border transition-premium cursor-pointer min-w-0 ${
              isActive
                ? 'bg-surface border-accent/40 shadow-[0_4px_14px_oklch(20%_0.03_260/0.08)]'
                : 'bg-surface2/60 border-line hover:bg-surface hover:border-line'
            }`}
          >
            <span
              data-no-i18n
              className={`shrink-0 inline-flex items-center justify-center min-w-[44px] h-7 px-2 rounded-[8px] text-[11px] font-bold whitespace-nowrap ${
                codeOnly ? 'tracking-[0.05em]' : 'tracking-[0.08em]'
              } ${
                isActive ? 'bg-accent text-white' : 'bg-surface text-muted border border-line group-hover:text-ink'
              }`}
            >
              {tab.code}
            </span>
            {!codeOnly && (
              <span
                className={`min-w-0 text-[11px] font-semibold uppercase tracking-[0.04em] leading-[1.45] ${
                  isActive ? 'text-accent' : 'text-muted group-hover:text-ink'
                }`}
              >
                {tab.label}
              </span>
            )}
          </button>
        );
      })}
    </div>
  );
}
