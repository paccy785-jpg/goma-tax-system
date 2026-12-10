import React, { useEffect, useState } from 'react';
import { AlertCircle, Landmark, Lock, LogOut, Search, Wifi, WifiOff } from 'lucide-react';
import { useAuth } from '../contexts/AuthContext';
import { useLanguage } from '../i18n/LanguageContext';
import { ACTIVE_PORTAL } from '../firebase/config';
import { DGI_BRAND as BRAND, monogramSize } from '../branding';
import { RolePermissionsMap, normalizeUserStatus } from '../types';
import { DEFAULT_ROLE_PERMISSIONS, subscribeToRolePermissions } from '../services/userService';
import { DgiFieldTaxpayerLookup } from '../components/fieldAgents/DgiFieldTaxpayerLookup';

/**
 * DGI Taxpayer Lookup — the DGI portal's Field Agents → Taxpayer lookup
 * subtab, on its own, for field agents' phones (Android app:
 * dgi-field-lookup-app). The DGI counterpart of the DPRNK Taxpayer Lookup
 * (src/fieldApp), built the same way.
 *
 * It is the web app's own code, not a copy: the same sign-in and account
 * checks (AuthContext), the DGI portal's role permissions
 * (settings/rolePermissions in the DGI database), and the same
 * DgiFieldTaxpayerLookup screen reading the DGI declarations and payments
 * through live listeners. Whatever is registered, declared, filled in or
 * confirmed in the DGI portal appears here as it happens, and a change to the
 * subtab is a change to this app at its next build.
 *
 * DGI only: the app always loads the page with `?portal=dgi`, so `db` is the
 * DGI database; the check below refuses anything else.
 */

const SCREEN = 'min-h-[100dvh] bg-paper text-ink font-sans flex flex-col items-center justify-center p-6 text-center';

const BrandMark: React.FC<{ size?: number; pulse?: boolean }> = ({ size = 48, pulse }) => (
  <div
    className={`rounded-[14px] brand-mark-vivid text-white flex items-center justify-center font-display font-bold tracking-tight ${pulse ? 'animate-pulse' : ''}`}
    style={{ width: size, height: size, fontSize: monogramSize(size, 6, 0.616, BRAND.monogram.length) }}
    aria-hidden="true"
  >
    {BRAND.monogram}
  </div>
);

const SignOutButton: React.FC<{ dark?: boolean }> = ({ dark }) => {
  const { logout } = useAuth();
  return (
    <button
      type="button"
      onClick={() => void logout()}
      className={
        dark
          ? 'mt-6 inline-flex items-center gap-2 px-5 py-2.5 rounded-[10px] bg-navy hover:bg-navy2 text-white font-medium text-xs transition-premium cursor-pointer'
          : 'mt-5 inline-flex items-center gap-2 px-4 py-2 text-xs font-semibold text-ink bg-surface border border-line rounded-xl hover:bg-surface2 transition-premium cursor-pointer'
      }
    >
      <LogOut className="w-4 h-4" />
      Sign out
    </button>
  );
};

/** A full-screen message: why the lookup is not shown, and the way out. */
const Notice: React.FC<{ icon?: React.ReactNode; title: string; children?: React.ReactNode; signOut?: boolean }> = ({
  icon,
  title,
  children,
  signOut = true,
}) => (
  <div className={SCREEN}>
    {icon || <BrandMark />}
    <h1 className="font-display text-xl font-bold tracking-tight mt-4">{title}</h1>
    {children && <p className="text-sm text-muted max-w-sm mt-2 leading-relaxed">{children}</p>}
    {signOut && <SignOutButton dark />}
  </div>
);

const LanguageToggle: React.FC<{ onDark?: boolean }> = ({ onDark }) => {
  const { lang, setLang } = useLanguage();
  return (
    <div
      role="group"
      aria-label="Switch language"
      data-no-i18n
      className={`inline-flex items-center p-0.5 rounded-[10px] text-[12px] font-bold tracking-wide ${
        onDark ? 'bg-white/10 border border-white/15' : 'bg-surface2 border border-line'
      }`}
    >
      {(['en', 'fr'] as const).map((code) => (
        <button
          key={code}
          type="button"
          onClick={() => setLang(code)}
          aria-pressed={lang === code}
          title={code === 'en' ? 'English' : 'Français'}
          className={`px-2.5 py-1 rounded-[8px] transition-premium cursor-pointer ${
            onDark
              ? lang === code
                ? 'bg-white/20 text-white'
                : 'text-white/55'
              : lang === code
                ? 'bg-surface text-ink shadow-2xs'
                : 'text-muted'
          }`}
        >
          {code.toUpperCase()}
        </button>
      ))}
    </div>
  );
};

/** Sign-in with a DGI officer account — the web app's sign-in, without the portal switch. */
const FieldSignIn: React.FC = () => {
  const { signInWithEmail, loading, isOfflineMode } = useAuth();
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg(null);
    try {
      await signInWithEmail(email.trim(), password);
    } catch (err: unknown) {
      console.error('[Auth Error]', err);
      const code = (err as { code?: string })?.code;
      if (code === 'auth/invalid-credential' || code === 'auth/user-not-found' || code === 'auth/wrong-password') {
        setErrorMsg('Invalid email or password. Please try again.');
      } else if (code === 'auth/network-request-failed') {
        setErrorMsg('No internet connection. Connect to sign in the first time.');
      } else if (code === 'auth/too-many-requests') {
        setErrorMsg('Too many attempts. Wait a few minutes, then try again.');
      } else {
        setErrorMsg('Authentication error. Please try again.');
      }
    }
  };

  return (
    <div className="relative min-h-[100dvh] overflow-hidden bg-navy font-sans text-white flex items-center justify-center px-5 py-10">
      <div className="absolute inset-0 login-grid-bg" aria-hidden="true" />
      <div className="login-orb w-[420px] h-[420px] left-[-160px] top-[-160px] bg-accent/30" aria-hidden="true" />
      <div className="absolute top-4 right-4 z-10">
        <LanguageToggle onDark />
      </div>

      <div className="relative w-full max-w-sm text-center">
        <div className="flex items-center justify-center gap-2 text-[11px] font-bold uppercase tracking-[0.2em] text-white/50">
          <Landmark className="w-3.5 h-3.5 text-accent-soft" />
          {BRAND.loginEyebrow}
        </div>
        <h1 className="dprnk-3d mt-3 text-center" style={{ fontSize: 'clamp(3rem, 16vw, 5rem)' }} data-text={BRAND.shortName}>
          {BRAND.shortName}
        </h1>
        {/* On its own line under the short DGI title (DPRNK's longer title pushes it there by itself). */}
        <div className="mt-1 flex items-center justify-center gap-2 text-xs font-display font-bold uppercase tracking-[0.24em] text-white/85">
          <Search className="w-3.5 h-3.5" />
          Taxpayer lookup
        </div>

        <form
          onSubmit={submit}
          className="mt-7 rounded-[20px] border border-white/15 bg-white/10 backdrop-blur-md p-6 text-center shadow-[0_24px_60px_-20px_rgb(0_0_0/0.6)]"
        >
          {errorMsg && (
            <div
              role="alert"
              className="mb-4 p-3 rounded-[10px] bg-danger/15 border border-danger/40 text-xs text-red-200 flex items-center justify-center gap-2 text-center"
            >
              <AlertCircle className="w-4 h-4 shrink-0" />
              <span>{errorMsg}</span>
            </div>
          )}
          <label className="block">
            <span className="mb-1.5 block text-[12px] font-bold uppercase tracking-[0.12em] text-white/60">Official email</span>
            <input
              type="email"
              required
              autoComplete="username"
              inputMode="email"
              placeholder="officer@tax.gouv.cd"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              className="w-full h-12 px-3 rounded-[12px] bg-white/10 border border-white/15 text-base text-white text-center placeholder:text-white/35 focus:outline-none focus:border-accent focus:bg-white/15 transition-premium"
            />
          </label>
          <label className="mt-4 block">
            <span className="mb-1.5 block text-[12px] font-bold uppercase tracking-[0.12em] text-white/60">Password</span>
            <input
              type="password"
              required
              autoComplete="current-password"
              placeholder="••••••••"
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              className="w-full h-12 px-3 rounded-[12px] bg-white/10 border border-white/15 text-base text-white text-center placeholder:text-white/35 focus:outline-none focus:border-accent focus:bg-white/15 transition-premium"
            />
          </label>
          <button
            type="submit"
            disabled={loading}
            className="brand-mark-vivid mt-5 h-12 w-full rounded-[12px] text-sm font-bold text-white transition-premium cursor-pointer active:scale-[0.99] disabled:opacity-60 disabled:cursor-not-allowed"
          >
            {loading ? 'Authenticating…' : 'Sign in'}
          </button>
          {isOfflineMode && (
            <p className="mt-3 flex items-center justify-center gap-1.5 text-[12px] font-semibold text-amber-200/90">
              <WifiOff className="w-3.5 h-3.5" />
              Offline — connect to the internet to sign in.
            </p>
          )}
        </form>
        <p className="mt-5 text-[11px] uppercase tracking-[0.18em] text-white/35">{BRAND.systemLine}</p>
      </div>
    </div>
  );
};

/** The lookup itself, under a compact header made for a phone. */
const LookupScreen: React.FC = () => {
  const { userProfile, isOfflineMode, logout } = useAuth();
  const name = userProfile?.displayName || userProfile?.email || '';

  return (
    <div className="min-h-[100dvh] bg-paper text-ink font-sans">
      <header className="sticky top-0 z-30 bg-surface/95 backdrop-blur border-b border-line">
        <div className="max-w-5xl mx-auto px-4 py-3 flex items-center gap-3">
          <BrandMark size={38} />
          <div className="min-w-0 flex-1">
            <div className="font-display font-bold text-[17px] leading-tight tracking-tight brand-title-vivid">
              {BRAND.shortName}
            </div>
            <div className="text-[13px] font-semibold text-muted leading-tight">Taxpayer lookup</div>
          </div>
          <LanguageToggle />
          <button
            type="button"
            onClick={() => void logout()}
            title="Sign out"
            aria-label="Sign out"
            className="w-9 h-9 shrink-0 rounded-[10px] bg-surface2 border border-line text-muted hover:text-ink flex items-center justify-center transition-premium cursor-pointer"
          >
            <LogOut className="w-4 h-4" />
          </button>
        </div>
        <div className="max-w-5xl mx-auto px-4 pb-2.5 -mt-0.5 flex items-center gap-2 text-[12px]">
          <span
            className={`inline-flex items-center gap-1.5 px-2 py-0.5 rounded-full border font-semibold ${
              isOfflineMode ? 'bg-warn/10 border-warn/40 text-warn' : 'bg-sage/10 border-sage/30 text-sage'
            }`}
          >
            {isOfflineMode ? <WifiOff className="w-3.5 h-3.5" /> : <Wifi className="w-3.5 h-3.5" />}
            {isOfflineMode ? 'Offline — showing saved data' : 'Live'}
          </span>
          <span className="text-muted truncate" data-no-i18n>
            {name}
          </span>
        </div>
      </header>

      <main className="max-w-5xl mx-auto px-3 sm:px-6 py-5 pb-[calc(1.5rem+env(safe-area-inset-bottom))]">
        <DgiFieldTaxpayerLookup />
      </main>
    </div>
  );
};

export const DgiFieldLookupApp: React.FC = () => {
  const { currentUser, userProfile, userRole, initializing, portalAccess } = useAuth();
  // null until the DGI portal's saved role permissions arrive: the lookup
  // stays closed until then, never opened on the defaults in the meantime.
  const [rolePermissions, setRolePermissions] = useState<RolePermissionsMap | null>(null);

  // The same role permissions as the web app (Settings → role permissions).
  useEffect(() => {
    if (!userProfile) return;
    return subscribeToRolePermissions(setRolePermissions);
  }, [userProfile?.uid]);

  useEffect(() => {
    document.title = 'DGI — Taxpayer lookup';
  }, []);

  if (ACTIVE_PORTAL !== 'dgi') {
    return (
      <Notice title="DGI portal only" signOut={false}>
        This app reads the DGI database only.
      </Notice>
    );
  }

  if (initializing) {
    return (
      <div className={SCREEN}>
        <BrandMark pulse />
        <div className="text-xs text-muted mt-4">Connecting to the DGI register…</div>
      </div>
    );
  }

  if (currentUser && !userProfile && portalAccess === 'checking') {
    return (
      <div className={SCREEN}>
        <BrandMark pulse />
        <div className="text-xs text-muted mt-4">Checking access to this portal…</div>
        <SignOutButton />
      </div>
    );
  }
  if (currentUser && !userProfile && portalAccess === 'none') {
    return (
      <Notice title="No access to the DGI portal">
        This account is not a DGI account. Sign in with a DGI officer account.
      </Notice>
    );
  }

  if (!userProfile) return <FieldSignIn />;

  if (userProfile.accessRequested && normalizeUserStatus(userProfile) === 'Suspended') {
    return (
      <Notice title="Access requested">
        Your request to use the DGI portal is waiting for an administrator.
      </Notice>
    );
  }
  if (normalizeUserStatus(userProfile) === 'Suspended') {
    return (
      <Notice
        icon={
          <div className="w-16 h-16 rounded-[18px] bg-danger/10 text-danger flex items-center justify-center border border-danger/30">
            <Lock className="w-8 h-8" />
          </div>
        }
        title="Account Suspended • Access Revoked"
      >
        This account has been suspended. Contact an administrator.
      </Notice>
    );
  }

  if (!rolePermissions) {
    return (
      <div className={SCREEN}>
        <BrandMark pulse />
        <div className="text-xs text-muted mt-4">Checking access to this portal…</div>
      </div>
    );
  }

  const allowed = rolePermissions[userRole] || DEFAULT_ROLE_PERMISSIONS[userRole] || [];
  if (!allowed.includes('field-agents')) {
    return (
      <Notice title="Field Agents is not open to your role">
        Ask an administrator to give your role access to Field Agents.
      </Notice>
    );
  }

  return <LookupScreen />;
};
