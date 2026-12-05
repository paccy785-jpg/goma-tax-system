import { useEffect, useState } from 'react';
import { BRAND, monogramSize } from '../branding';
import { useLanguage } from '../i18n/LanguageContext';
import './SkyClock.css';

/**
 * Header clock: the portal's logo spinning in 3D beside odometer digits, the
 * date, and a countdown to Goma's next sunrise or sunset (the day's actual
 * times, with the moon phase in the tooltip).
 */

const GOMA = { lat: -1.6792, lon: 29.2228 };
const DAY_MS = 86_400_000;
const MIN_MS = 60_000;
const rad = (deg: number) => (deg * Math.PI) / 180;

/** Sunrise and sunset in Goma for the local calendar day of `day` (NOAA approximation). */
function sunTimes(day: Date) {
  const y = day.getFullYear();
  const dayOfYear = Math.round((new Date(y, day.getMonth(), day.getDate()).getTime() - new Date(y, 0, 0).getTime()) / DAY_MS);
  const g = ((2 * Math.PI) / 365) * (dayOfYear - 1);
  const eqTime = 229.18 * (0.000075 + 0.001868 * Math.cos(g) - 0.032077 * Math.sin(g) - 0.014615 * Math.cos(2 * g) - 0.040849 * Math.sin(2 * g));
  const decl = 0.006918 - 0.399912 * Math.cos(g) + 0.070257 * Math.sin(g) - 0.006758 * Math.cos(2 * g) + 0.000907 * Math.sin(2 * g) - 0.002697 * Math.cos(3 * g) + 0.00148 * Math.sin(3 * g);
  const lat = rad(GOMA.lat);
  const hourAngle = (Math.acos(Math.cos(rad(90.833)) / (Math.cos(lat) * Math.cos(decl)) - Math.tan(lat) * Math.tan(decl)) * 180) / Math.PI;
  const utcMidnight = Date.UTC(y, day.getMonth(), day.getDate());
  return {
    rise: new Date(utcMidnight + (720 - 4 * (GOMA.lon + hourAngle) - eqTime) * MIN_MS),
    set: new Date(utcMidnight + (720 - 4 * (GOMA.lon - hourAngle) - eqTime) * MIN_MS),
  };
}

/** Moon age as a fraction of the synodic month (0 = new, 0.5 = full). */
function moonPhase(now: Date) {
  const synodic = 29.530588853;
  const knownNewMoon = Date.UTC(2000, 0, 6, 18, 14);
  const age = ((now.getTime() - knownNewMoon) / DAY_MS) % synodic;
  return (age < 0 ? age + synodic : age) / synodic;
}

const MOON_NAMES = {
  en: ['New moon', 'Waxing crescent', 'First quarter', 'Waxing gibbous', 'Full moon', 'Waning gibbous', 'Last quarter', 'Waning crescent'],
  fr: ['Nouvelle lune', 'Premier croissant', 'Premier quartier', 'Lune gibbeuse croissante', 'Pleine lune', 'Lune gibbeuse décroissante', 'Dernier quartier', 'Dernier croissant'],
};

const dateFormats = {
  en: new Intl.DateTimeFormat('en-US', { weekday: 'short', month: 'short', day: 'numeric', year: 'numeric' }),
  fr: new Intl.DateTimeFormat('fr-FR', { weekday: 'short', day: 'numeric', month: 'short', year: 'numeric' }),
};
const pad = (value: number) => String(value).padStart(2, '0');
const hhmm = (d: Date) => pad(d.getHours()) + ':' + pad(d.getMinutes());

function countdown(ms: number, lang: 'en' | 'fr') {
  const total = Math.max(0, Math.ceil(ms / MIN_MS));
  const h = Math.floor(total / 60);
  const m = total % 60;
  if (lang === 'fr') return h > 0 ? `${h} h ${pad(m)}` : `${m} min`;
  return h > 0 ? `${h}h ${pad(m)}m` : `${m}m`;
}

const DIGITS = '0123456789'.split('');

/** One odometer wheel: the strip of digits slides to the current value. */
function Wheel({ digit }: { digit: number }) {
  return (
    <span className="sky-clock__wheel">
      <span className="sky-clock__strip" style={{ transform: `translateY(${-digit * 10}%)` }}>
        {DIGITS.map((n) => <span key={n}>{n}</span>)}
      </span>
    </span>
  );
}

/** Depth slices that give the spinning logo its solid edge. */
const LOGO_SLICES = [-3, -2, -1, 0, 1, 2, 3];

/** The portal's monogram as a solid tile turning in 3D, over a glowing well. */
function SpinningLogo({ monogram }: { monogram: string }) {
  const fontSize = monogramSize(38, 6, 0.616, monogram.length);
  return (
    <span className="sky-clock__stage" aria-hidden="true">
      <span className="sky-clock__glow" />
      <span className="sky-clock__floor" />
      <span className="sky-clock__scene">
        <span className="sky-clock__orbit-ring">
          <i className="sky-clock__spark" />
        </span>
        <span className="sky-clock__logo">
          {LOGO_SLICES.map((z) => (
            <i key={z} className="sky-clock__slice" style={{ transform: `translateZ(${z}px)` }} />
          ))}
          <span className="sky-clock__face sky-clock__face--front" style={{ fontSize }}>{monogram}</span>
          <span className="sky-clock__face sky-clock__face--back" style={{ fontSize }}>{monogram}</span>
        </span>
      </span>
    </span>
  );
}

export function SkyClock({ monogram = BRAND.monogram }: { monogram?: string }) {
  const { lang } = useLanguage();
  const [now, setNow] = useState(() => new Date());

  useEffect(() => {
    let timer: number;
    const tick = () => {
      const current = new Date();
      setNow(current);
      timer = window.setTimeout(tick, 1000 - current.getMilliseconds());
    };
    tick();
    return () => window.clearTimeout(timer);
  }, []);

  // ── Next sunrise or sunset in Goma ───────────────────────────────────────
  const t = now.getTime();
  const today = sunTimes(now);
  const next: { kind: 'rise' | 'set'; at: Date } =
    t < today.rise.getTime() ? { kind: 'rise', at: today.rise }
    : t < today.set.getTime() ? { kind: 'set', at: today.set }
    : { kind: 'rise', at: sunTimes(new Date(t + DAY_MS)).rise };

  const phase = moonPhase(now);
  const moonName = MOON_NAMES[lang][Math.round(phase * 8) % 8];

  // ── Readout ──────────────────────────────────────────────────────────────
  const hours = now.getHours();
  const shownHours = lang === 'fr' ? hours : hours % 12 || 12;
  const minutes = now.getMinutes();
  const seconds = now.getSeconds();
  const period = lang === 'en' ? (hours < 12 ? 'AM' : 'PM') : '';
  const date = dateFormats[lang].format(now);
  const left = countdown(next.at.getTime() - t, lang);
  const status = lang === 'fr'
    ? (next.kind === 'set' ? `Coucher du soleil dans ${left}` : `Lever du soleil dans ${left}`)
    : (next.kind === 'set' ? `Sunset in ${left}` : `Sunrise in ${left}`);
  const tooltip = lang === 'fr'
    ? `Goma · Lever ${hhmm(today.rise)} · Coucher ${hhmm(today.set)} · ${moonName}`
    : `Goma · Sunrise ${hhmm(today.rise)} · Sunset ${hhmm(today.set)} · ${moonName}`;
  const spoken = `${date}, ${pad(shownHours)}:${pad(minutes)}:${pad(seconds)} ${period}`.trim();

  return (
    <div className="sky-clock" data-no-i18n title={tooltip} role="timer" aria-live="off" aria-label={spoken}>
      <div className="sky-clock__case">
        <SpinningLogo monogram={monogram} />

        <div className="sky-clock__readout">
          <div className="sky-clock__time">
            <Wheel digit={Math.floor(shownHours / 10)} />
            <Wheel digit={shownHours % 10} />
            <span className="sky-clock__colon">:</span>
            <Wheel digit={Math.floor(minutes / 10)} />
            <Wheel digit={minutes % 10} />
            <span className="sky-clock__seconds">
              <Wheel digit={Math.floor(seconds / 10)} />
              <Wheel digit={seconds % 10} />
            </span>
            {period && <small>{period}</small>}
          </div>
          <div className="sky-clock__date">{date}</div>
          <div className="sky-clock__status">
            <i className={`sky-clock__dot sky-clock__dot--${next.kind}`} aria-hidden="true" />
            {status}
          </div>
        </div>
      </div>
    </div>
  );
}
