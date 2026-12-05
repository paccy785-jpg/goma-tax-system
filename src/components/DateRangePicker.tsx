import React, {
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from 'react';
import { createPortal } from 'react-dom';
import { CalendarDays, ChevronLeft, ChevronRight, RotateCcw } from 'lucide-react';
import { toLocalDateString, shiftDateString, todayDateString } from '../utils/date';

/**
 * An inclusive date range, both ends as local calendar days (YYYY-MM-DD).
 * YYYY-MM-DD strings compare lexicographically, so range checks are plain
 * `>` / `<` on the strings — no Date round-trips, no UTC drift.
 */
export interface DateRange {
  from: string;
  to: string;
}

interface DateRangePickerProps {
  /** The active range, or null when the whole history is shown. */
  value: DateRange | null;
  onChange: (range: DateRange | null) => void;
  /** Label on the trigger when no range is set. */
  placeholder?: string;
}

const pad2 = (n: number) => String(n).padStart(2, '0');
const WEEKDAYS = ['Su', 'Mo', 'Tu', 'We', 'Th', 'Fr', 'Sa'];

/** Preferred popover width, and the gap kept between it and the viewport edge. */
const POPOVER_WIDTH = 560;
const VIEWPORT_MARGIN = 12;
const TRIGGER_GAP = 8;
/** Below this width the two calendars stack into one; below it they would squash. */
const TWO_MONTH_MIN_WIDTH = 520;

interface PopoverPlacement {
  top: number;
  left: number;
  width: number;
  maxHeight: number;
  ready: boolean;
}

/** Format a YYYY-MM-DD local day as "Nov 15, 2026" for the UI. */
function fmtShort(s: string): string {
  if (!s) return '';
  const [y, m, d] = s.split('-').map(Number);
  const dt = new Date(y, m - 1, d);
  if (isNaN(dt.getTime())) return s;
  return dt.toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' });
}

function lastDayOfMonth(ds: string): string {
  const [y, m] = ds.split('-').map(Number);
  return toLocalDateString(new Date(y, m, 0));
}

/** A flat, rectangular grid of a month: nulls pad the leading/trailing days. */
function buildMonthCells(year: number, month: number): (string | null)[] {
  const startWeekday = new Date(year, month, 1).getDay();
  const daysInMonth = new Date(year, month + 1, 0).getDate();
  const cells: (string | null)[] = [];
  for (let i = 0; i < startWeekday; i++) cells.push(null);
  for (let d = 1; d <= daysInMonth; d++) cells.push(`${year}-${pad2(month + 1)}-${pad2(d)}`);
  while (cells.length % 7 !== 0) cells.push(null);
  return cells;
}

export const DateRangePicker: React.FC<DateRangePickerProps> = ({
  value,
  onChange,
  placeholder = 'All dates',
}) => {
  const [open, setOpen] = useState(false);
  /** The left calendar month the popover is showing. */
  const [anchor, setAnchor] = useState(() => {
    const t = new Date();
    return { y: t.getFullYear(), m: t.getMonth() };
  });
  /** A work-in-progress selection; `to` is null until the user picks a second day. */
  const [sel, setSel] = useState<{ from: string | null; to: string | null }>({ from: null, to: null });
  const [hover, setHover] = useState<string | null>(null);
  const rootRef = useRef<HTMLDivElement>(null);
  const popoverRef = useRef<HTMLDivElement>(null);
  /**
   * Where the portal popover sits in viewport coordinates. It is measured and
   * placed after mount (before paint), so it never lands off-screen or inside
   * an `overflow-hidden` ancestor such as `Panel`.
   */
  const [placement, setPlacement] = useState<PopoverPlacement>({
    top: 0,
    left: 0,
    width: POPOVER_WIDTH,
    maxHeight: 0,
    ready: false,
  });

  const today = todayDateString();

  /**
   * Place the popover against the trigger, inside the visual viewport:
   *  - open upward when there is more room above than below,
   *  - align the right edges, then clamp horizontally,
   *  - cap the height to the available space (with internal scrolling).
   */
  const positionPopover = useCallback(() => {
    const triggerEl = rootRef.current;
    const popoverEl = popoverRef.current;
    if (!triggerEl || !popoverEl) return;

    const trigger = triggerEl.getBoundingClientRect();
    const vw = window.visualViewport?.width ?? window.innerWidth;
    const vh = window.visualViewport?.height ?? window.innerHeight;

    const width = Math.min(POPOVER_WIDTH, vw - VIEWPORT_MARGIN * 2);

    // Measure the natural height at the width it will actually render at.
    // `scrollHeight` reports the full content height even when a max-height
    // is already capping the box, so no style needs to be touched here.
    popoverEl.style.width = `${width}px`;
    const naturalHeight = popoverEl.scrollHeight;

    const spaceBelow = vh - trigger.bottom - TRIGGER_GAP - VIEWPORT_MARGIN;
    const spaceAbove = trigger.top - TRIGGER_GAP - VIEWPORT_MARGIN;
    const openUp = naturalHeight > spaceBelow && spaceAbove > spaceBelow;
    const room = Math.max(0, openUp ? spaceAbove : spaceBelow);
    const maxHeight = Math.min(naturalHeight, room);

    const top = openUp
      ? trigger.top - TRIGGER_GAP - maxHeight
      : trigger.bottom + TRIGGER_GAP;
    // Prefer aligning the left edges with the trigger (natural dropdown
    // placement); fall back to the right edges when that would overflow.
    const fitsLeftAligned = trigger.left + width <= vw - VIEWPORT_MARGIN;
    const preferredLeft = fitsLeftAligned ? trigger.left : trigger.right - width;
    const left = Math.min(
      Math.max(VIEWPORT_MARGIN, preferredLeft),
      Math.max(VIEWPORT_MARGIN, vw - VIEWPORT_MARGIN - width),
    );

    setPlacement((prev) =>
      prev.top === top &&
      prev.left === left &&
      prev.width === width &&
      prev.maxHeight === maxHeight &&
      prev.ready
        ? prev
        : { top, left, width, maxHeight, ready: true },
    );
  }, []);

  // Re-place before paint on open, on resize, on scroll, and when the popover's
  // own height changes (month rows). The width dependency settles the narrow
  // single-month layout in one extra synchronous pass.
  useLayoutEffect(() => {
    if (open) positionPopover();
  }, [open, positionPopover, placement.width, anchor.y, anchor.m]);

  useEffect(() => {
    if (!open) return;
    const onReflow = () => positionPopover();
    const onScroll = (e: Event) => {
      // Scrolling the calendar itself must not trigger a re-measure.
      if (popoverRef.current?.contains(e.target as Node)) return;
      const triggerEl = rootRef.current;
      const vh = window.visualViewport?.height ?? window.innerHeight;
      if (triggerEl) {
        const rect = triggerEl.getBoundingClientRect();
        if (rect.bottom < 0 || rect.top > vh) {
          setOpen(false);
          return;
        }
      }
      positionPopover();
    };
    window.addEventListener('resize', onReflow);
    // Capture so nested scroll containers (the ledger table) keep the popover attached.
    window.addEventListener('scroll', onScroll, true);
    window.visualViewport?.addEventListener('resize', onReflow);
    window.visualViewport?.addEventListener('scroll', onScroll);
    return () => {
      window.removeEventListener('resize', onReflow);
      window.removeEventListener('scroll', onScroll, true);
      window.visualViewport?.removeEventListener('resize', onReflow);
      window.visualViewport?.removeEventListener('scroll', onScroll);
    };
  }, [open, positionPopover]);

  const openPicker = () => {
    if (value) {
      setSel({ from: value.from, to: value.to });
      const [y, m] = value.from.split('-').map(Number);
      setAnchor({ y, m: m - 1 });
    } else {
      setSel({ from: null, to: null });
      const t = new Date();
      setAnchor({ y: t.getFullYear(), m: t.getMonth() });
    }
    setOpen(true);
  };

  // Close on outside click or Escape while the popover is open. The popover
  // itself lives in a portal, so it is not a DOM descendant of the trigger.
  useEffect(() => {
    if (!open) return;
    const onDown = (e: MouseEvent) => {
      const target = e.target as Node;
      if (rootRef.current?.contains(target)) return;
      if (popoverRef.current?.contains(target)) return;
      setOpen(false);
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setOpen(false);
    };
    document.addEventListener('mousedown', onDown);
    document.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('mousedown', onDown);
      document.removeEventListener('keydown', onKey);
    };
  }, [open]);

  const shiftMonth = (delta: number) => {
    setAnchor((a) => {
      const d = new Date(a.y, a.m + delta, 1);
      return { y: d.getFullYear(), m: d.getMonth() };
    });
  };

  const pickDay = (dateStr: string) => {
    setSel((prev) => {
      // No start yet (or a complete range) → this day starts a fresh range.
      if (!prev.from || (prev.from && prev.to)) return { from: dateStr, to: null };
      // A start exists with no end: an earlier day restarts, a later day closes it.
      if (dateStr < prev.from) return { from: dateStr, to: null };
      return { from: prev.from, to: dateStr };
    });
  };

  const quickRanges: { label: string; range: DateRange | null }[] = useMemo(() => {
    const [ty, tm] = today.split('-').map(Number);
    const monthStart = `${ty}-${pad2(tm)}-01`;
    const prev = new Date(ty, tm - 2, 1);
    const prevFirst = toLocalDateString(prev);
    const prevLast = toLocalDateString(new Date(ty, tm - 1, 0));
    return [
      { label: 'Today', range: { from: today, to: today } },
      { label: 'Yesterday', range: { from: shiftDateString(today, -1), to: shiftDateString(today, -1) } },
      { label: 'Last 7 days', range: { from: shiftDateString(today, -6), to: today } },
      { label: 'This month', range: { from: monthStart, to: lastDayOfMonth(today) } },
      { label: 'Last month', range: { from: prevFirst, to: prevLast } },
      { label: 'This year', range: { from: `${ty}-01-01`, to: `${ty}-12-31` } },
      { label: 'All dates', range: null },
    ];
  }, [today]);

  const applyPreset = (range: DateRange | null) => {
    onChange(range);
    if (range) {
      const [y, m] = range.from.split('-').map(Number);
      setAnchor({ y, m: m - 1 });
    }
    setOpen(false);
  };

  const applySelection = () => {
    if (!sel.from) {
      onChange(null);
    } else {
      const from = sel.from;
      const to = sel.to && sel.to > from ? sel.to : from;
      onChange({ from, to });
    }
    setOpen(false);
  };

  const reset = () => {
    setSel({ from: null, to: null });
    setHover(null);
    onChange(null);
    setOpen(false);
  };

  // Normalise the in-progress span (with a live hover preview) so the grid can
  // shade everything between the two ends in one pass.
  const span = useMemo(() => {
    let f = sel.from;
    let t = sel.to;
    if (f && !t && hover) {
      if (hover > f) t = hover;
      else {
        f = hover;
        t = sel.from;
      }
    }
    return { f, t };
  }, [sel, hover]);

  const cellState = (s: string) => {
    const { f, t } = span;
    if (!f) return { active: false, edge: false, today: s === today };
    const active = s >= f && s <= (t ?? f);
    const edge = s === f || (t && s === t) || (f === t && s === f);
    return { active, edge, today: s === today };
  };

  const months = useMemo(() => {
    const first = { y: anchor.y, m: anchor.m };
    if (placement.width < TWO_MONTH_MIN_WIDTH) return [first];
    const next = new Date(anchor.y, anchor.m + 1, 1);
    return [first, { y: next.getFullYear(), m: next.getMonth() }];
  }, [anchor, placement.width]);

  const label = value
    ? `${fmtShort(value.from)} – ${fmtShort(value.to)}`
    : placeholder;

  return (
    <div ref={rootRef} className="relative inline-flex">
      <button
        type="button"
        onClick={() => (open ? setOpen(false) : openPicker())}
        aria-haspopup="dialog"
        aria-expanded={open}
        className={`inline-flex items-center gap-2 px-3 py-2 text-xs font-medium rounded-[10px] border transition-premium cursor-pointer font-sans whitespace-nowrap ${
          open
            ? 'border-accent bg-surface text-ink'
            : value
              ? 'border-accent/40 bg-accent/5 text-accent-dark hover:border-accent'
              : 'border-line bg-surface text-ink hover:border-accent'
        }`}
      >
        <CalendarDays className="w-4 h-4 text-accent" />
        <span className="tabular-nums">{label}</span>
      </button>

      {open &&
        createPortal(
          <div
            ref={popoverRef}
            role="dialog"
            aria-label="Date range"
            className="fixed z-50 overflow-y-auto overscroll-contain rounded-[16px] border border-line bg-surface shadow-[0_24px_60px_oklch(20%_0.03_260/0.22)]"
            style={{
              top: placement.top,
              left: placement.left,
              width: placement.width,
              maxHeight: placement.maxHeight || undefined,
              visibility: placement.ready ? 'visible' : 'hidden',
            }}
          >
            {/* Quick presets */}
            <div className="px-4 pt-4 flex flex-wrap gap-1.5">
              {quickRanges.map((p) => {
                const isOn =
                  p.range === null
                    ? value === null
                    : value !== null && value.from === p.range.from && value.to === p.range.to;
                return (
                  <button
                    key={p.label}
                    type="button"
                    onClick={() => applyPreset(p.range)}
                    className={`px-2.5 py-1 rounded-full text-[11px] font-semibold transition-premium cursor-pointer border ${
                      isOn
                        ? 'bg-accent text-white border-accent'
                        : 'bg-surface2 text-muted hover:text-ink hover:bg-line border-transparent'
                    }`}
                  >
                    {p.label}
                  </button>
                );
              })}
            </div>

            {/* Two adjacent months on desktop, a single month on narrow screens */}
            <div
              className={`px-4 py-4 grid gap-4 ${
                months.length > 1 ? 'grid-cols-2' : 'grid-cols-1'
              }`}
            >
              {months.map(({ y, m }, mi) => (
                <div key={mi} className="select-none">
                  <div className="flex items-center justify-between mb-2">
                    {mi === 0 ? (
                      <button
                        type="button"
                        onClick={() => shiftMonth(-1)}
                        aria-label="Previous month"
                        className="p-1.5 rounded-[8px] text-muted hover:text-ink hover:bg-surface2 cursor-pointer"
                      >
                        <ChevronLeft className="w-4 h-4" />
                      </button>
                    ) : (
                      <span className="w-[30px]" />
                    )}
                    <div className="text-xs font-bold text-ink">
                      {new Date(y, m, 1).toLocaleDateString('en-US', { month: 'long', year: 'numeric' })}
                    </div>
                    {mi === months.length - 1 ? (
                      <button
                        type="button"
                        onClick={() => shiftMonth(1)}
                        aria-label="Next month"
                        className="p-1.5 rounded-[8px] text-muted hover:text-ink hover:bg-surface2 cursor-pointer"
                      >
                        <ChevronRight className="w-4 h-4" />
                      </button>
                    ) : (
                      <span className="w-[30px]" />
                    )}
                  </div>

                  <div className="grid grid-cols-7 text-center">
                    {WEEKDAYS.map((w) => (
                      <div key={w} className="py-1 text-[10px] font-bold uppercase tracking-wide text-faint">
                        {w}
                      </div>
                    ))}
                    {buildMonthCells(y, m).map((s, i) => {
                      if (s === null) return <div key={`b${i}`} className="h-8" />;
                      const { active, edge, today: isToday } = cellState(s);
                      return (
                        <button
                          key={s}
                          type="button"
                          onClick={() => pickDay(s)}
                          onMouseEnter={() => setHover(s)}
                          onMouseLeave={() => setHover(null)}
                          className={`h-8 mx-0.5 my-0.5 rounded-[8px] text-[11px] tabular-nums transition-premium cursor-pointer ${
                            edge
                              ? 'bg-accent text-white font-bold'
                              : active
                                ? 'bg-accent/15 text-accent-dark font-semibold'
                                : isToday
                                  ? 'text-accent font-bold ring-1 ring-accent/40 hover:bg-accent/10'
                                  : 'text-ink hover:bg-surface2'
                          }`}
                        >
                          {Number(s.slice(8))}
                        </button>
                      );
                    })}
                  </div>
                </div>
              ))}
            </div>

            {/* Footer: live range + apply / reset */}
            <div className="px-4 py-3 border-t border-line bg-surface2/40 flex items-center justify-between gap-3">
              <div className="text-[11px] text-muted truncate">
                {span.f ? (
                  <>
                    <span className="text-faint">From </span>
                    <span className="text-ink font-semibold tabular-nums">{fmtShort(span.f)}</span>
                    <span className="text-faint mx-1.5">→</span>
                    <span className="text-faint">To </span>
                    <span className="text-ink font-semibold tabular-nums">{fmtShort(span.t ?? span.f)}</span>
                  </>
                ) : (
                  'Select a start date'
                )}
              </div>
              <div className="flex items-center gap-2 shrink-0">
                <button
                  type="button"
                  onClick={reset}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 text-[11px] font-semibold rounded-[8px] text-muted hover:text-ink hover:bg-surface2 transition-premium cursor-pointer"
                >
                  <RotateCcw className="w-3 h-3" />
                  Reset
                </button>
                <button
                  type="button"
                  onClick={applySelection}
                  disabled={!sel.from}
                  className="px-3.5 py-1.5 text-[11px] font-bold rounded-[8px] bg-accent text-white hover:bg-accent-dark transition-premium cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed"
                >
                  Apply
                </button>
              </div>
            </div>
          </div>,
          document.body,
        )}
    </div>
  );
};
