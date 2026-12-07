import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { LanguageProvider } from '../i18n/LanguageContext';
import { ToastProvider } from '../contexts/ToastContext';
import { AuthProvider } from '../contexts/AuthContext';
import { ErrorBoundary } from '../components/ErrorBoundary';
import { installDoubleSubmitGuard } from '../utils/doubleSubmitGuard';
import { installNativeShell } from './nativeShell';
import { FieldLookupApp } from './FieldLookupApp';
import './fieldApp.css';

/**
 * Entry of the DPRNK Taxpayer Lookup app (built by
 * field-lookup-app/web/vite.config.ts into the Android app).
 */

const rootEl = document.getElementById('root');
if (!rootEl) throw new Error('Root element #root not found.');

// The web app's colours need a recent Android System WebView. On an old one
// the screens would be unreadable — say what to update instead.
const modernEnough = (() => {
  try {
    return CSS.supports('color', 'oklch(50% 0.1 30)');
  } catch {
    return false;
  }
})();

if (!modernEnough) {
  rootEl.innerHTML =
    '<div style="font-family:serif;padding:32px 24px;text-align:center;color:#1b2130">' +
    '<h1 style="font-size:20px;margin:0 0 12px">Mise à jour nécessaire</h1>' +
    '<p style="font-size:15px;line-height:1.5;margin:0">Mettez à jour « Android System WebView » (et Chrome) depuis le Play Store, puis rouvrez l’application.</p>' +
    '<p style="font-size:13px;line-height:1.5;color:#5b6475;margin:16px 0 0">Update “Android System WebView” (and Chrome) from the Play Store, then open the app again.</p>' +
    '</div>';
} else {
  installDoubleSubmitGuard();
  installNativeShell();
  createRoot(rootEl).render(
    <StrictMode>
      <ErrorBoundary>
        <LanguageProvider>
          <ToastProvider>
            <AuthProvider>
              <FieldLookupApp />
            </AuthProvider>
          </ToastProvider>
        </LanguageProvider>
      </ErrorBoundary>
    </StrictMode>
  );
}
