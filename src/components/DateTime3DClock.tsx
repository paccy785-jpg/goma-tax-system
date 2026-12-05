import { useEffect, useState } from 'react';
import { useLanguage } from '../i18n/LanguageContext';
import './DateTime3DClock.css';

const formats = {
  en: new Intl.DateTimeFormat('en-US', { weekday: 'short', month: 'short', day: 'numeric', year: 'numeric' }),
  fr: new Intl.DateTimeFormat('fr-FR', { weekday: 'short', month: 'short', day: 'numeric', year: 'numeric' }),
};
const pad = (value: number) => String(value).padStart(2, '0');

export function DateTime3DClock() {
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

  const hours = now.getHours();
  const minutes = now.getMinutes();
  const seconds = now.getSeconds();
  const time = pad(lang === 'fr' ? hours : hours % 12 || 12) + ':' + pad(minutes);
  const period = lang === 'en' ? (hours < 12 ? 'AM' : 'PM') : '';
  const date = formats[lang].format(now);

  return (
    <div className="header-clock" data-no-i18n role="timer" aria-live="off"
      aria-label={date + ', ' + time + ':' + pad(seconds) + ' ' + period}>
      <div className="header-clock__case" aria-hidden="true">
        <div className="header-clock__bezel">
          <div className="header-clock__dial">
            <i className="header-clock__hand hour" style={{ rotate: (hours % 12 * 30 + minutes / 2) + 'deg' }} />
            <i className="header-clock__hand minute" style={{ rotate: (minutes * 6 + seconds / 10) + 'deg' }} />
            <i className="header-clock__hand second" style={{ rotate: seconds * 6 + 'deg' }} />
          </div>
        </div>
        <div className="header-clock__readout">
          <div className="header-clock__time">
            <span>{time}</span><span className="header-clock__seconds">:{pad(seconds)}</span>
            {period && <small>{period}</small>}
          </div>
          <div className="header-clock__date">{date}</div>
        </div>
      </div>
    </div>
  );
}
