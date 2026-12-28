// Sistema Auto-Fix verificado en VozAgenda.
/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import { useCallback, useEffect, useState } from 'react';
import { User } from 'firebase/auth';
import { AlertCircle, X } from 'lucide-react';
import {
  clearAccessToken,
  getAuthErrorMessage,
  googleSignIn,
  initAuth,
  logout,
} from './services/auth';
import {
  clearLocalContacts,
  loadLocalContacts,
  loadPreferredCallApp,
  mergeContacts,
  removeLocalContact,
  saveLocalContacts,
  savePreferredCallApp,
} from './services/externalContacts';
import {
  checkForServiceWorkerUpdate,
  checkGithubLatestRelease,
  GithubReleaseInfo,
  isIgnoredUnauthorizedDomainError,
  loadAppSettings,
  recordErrorLog,
  saveAppSettings,
  ScreenOrientationMode,
  ThemeMode,
} from './services/diagnostics';
import { applyScreenOrientation, isCapacitorOrLocalhost } from './utils/screenOrientation';
import { CallAppTarget, ContactItem } from './types/contacts';
import { SignedOutLanding } from './components/SignedOutLanding';
import { AuthenticatedWorkspace } from './components/AuthenticatedWorkspace';
import { ContactsSourcesModal } from './components/ContactsSourcesModal';
import { OfflineIndicator } from './components/OfflineIndicator';
import { SettingsModal } from './components/SettingsModal';

export default function App() {
  const isNativeOrLocalhost = isCapacitorOrLocalhost();
  const [isCheckingAuth, setIsCheckingAuth] = useState(!isNativeOrLocalhost);
  const [needsAuth, setNeedsAuth] = useState(true);
  const [token, setToken] = useState<string | null>(null);
  const [user, setUser] = useState<User | null>(null);
  const [isLoggingIn, setIsLoggingIn] = useState(false);
  const [authNotice, setAuthNotice] = useState<string | null>(null);

  const [useLocalMode, setUseLocalMode] = useState(isNativeOrLocalhost);
  const [localContacts, setLocalContacts] = useState<ContactItem[]>(() => loadLocalContacts());
  const [preferredCallApp, setPreferredCallApp] = useState<CallAppTarget>(() =>
    loadPreferredCallApp()
  );
  const [showLandingSourcesModal, setShowLandingSourcesModal] = useState(false);
  const [showSettingsModal, setShowSettingsModal] = useState(false);
  const [autoReportNotice, setAutoReportNotice] = useState<string | null>(null);
  const [availableRelease, setAvailableRelease] = useState<GithubReleaseInfo | null>(null);
  const [themeMode, setThemeMode] = useState<ThemeMode>(() => loadAppSettings().themeMode);
  const [screenMode, setScreenMode] = useState<ScreenOrientationMode>(
    () => loadAppSettings().screenMode
  );

  const handleToggleTheme = useCallback(() => {
    setThemeMode((prev) => {
      const next: ThemeMode = prev === 'night' ? 'day' : 'night';
      const current = loadAppSettings();
      saveAppSettings({ ...current, themeMode: next });
      return next;
    });
  }, []);

  const handleToggleScreenMode = useCallback(() => {
    setScreenMode((prev) => {
      const next: ScreenOrientationMode = prev === 'coche' ? 'auto' : 'coche';
      const current = loadAppSettings();
      saveAppSettings({ ...current, screenMode: next });
      void applyScreenOrientation(next);
      return next;
    });
  }, []);

  useEffect(() => {
    void applyScreenOrientation(screenMode);
  }, [screenMode]);

  const captureError = useCallback(
    (
      source: 'runtime' | 'promise' | 'api',
      message: string,
      stack?: string,
      context?: string
    ) => {
      if (isIgnoredUnauthorizedDomainError(message, context)) {
        return;
      }
      recordErrorLog(source, message, stack, context);
      const settings = loadAppSettings();
      if (settings.errorCollectionEnabled && settings.autoSendEnabled) {
        setAutoReportNotice(
          'Se detectó un fallo y el informe está listo para enviarse desde Ajustes.'
        );
      }
    },
    []
  );

  useEffect(() => {
    const onWindowError = (event: ErrorEvent) => {
      captureError(
        'runtime',
        event.message || 'Error inesperado de ejecución',
        event.error instanceof Error ? event.error.stack : undefined,
        event.filename ? `${event.filename}:${event.lineno}` : undefined
      );
    };

    const onUnhandledRejection = (event: PromiseRejectionEvent) => {
      const reason = event.reason;
      const message =
        reason instanceof Error ? reason.message : String(reason ?? 'Promesa rechazada');
      const stack = reason instanceof Error ? reason.stack : undefined;
      captureError('promise', message, stack, 'unhandledrejection');
    };

    window.addEventListener('error', onWindowError);
    window.addEventListener('unhandledrejection', onUnhandledRejection);

    const settings = loadAppSettings();
    if (settings.autoCheckUpdates) {
      void Promise.all([
        checkForServiceWorkerUpdate(),
        checkGithubLatestRelease(settings.githubRepo),
      ]).then(([, ghRelease]) => {
        if (ghRelease.hasUpdate) {
          setAvailableRelease(ghRelease);
        }
        const latest = loadAppSettings();
        saveAppSettings({ ...latest, lastUpdateCheckAt: Date.now() });
      });
    }

    return () => {
      window.removeEventListener('error', onWindowError);
      window.removeEventListener('unhandledrejection', onUnhandledRejection);
    };
  }, [captureError]);

  useEffect(() => {
    if (isNativeOrLocalhost) {
      setIsCheckingAuth(false);
      setUseLocalMode(true);
      return;
    }
    const unsubscribe = initAuth(
      (signedInUser, accessToken) => {
        setUser(signedInUser);
        setToken(accessToken);
        setNeedsAuth(false);
        setIsCheckingAuth(false);
      },
      () => {
        setUser(null);
        setToken(null);
        setNeedsAuth(true);
        setIsCheckingAuth(false);
      }
    );
    return unsubscribe;
  }, [isNativeOrLocalhost]);

  const handleLogin = async () => {
    setIsLoggingIn(true);
    setAuthNotice(null);
    try {
      const result = await googleSignIn();
      if (result) {
        setUser(result.user);
        setToken(result.accessToken);
        setNeedsAuth(false);
        setUseLocalMode(false);
        setShowLandingSourcesModal(false);
      }
    } catch (err) {
      const errCode =
        typeof err === 'object' && err !== null && 'code' in err
          ? String((err as { code?: unknown }).code)
          : '';
      const msg = getAuthErrorMessage(err);
      if (errCode === 'auth/unauthorized-domain' || isIgnoredUnauthorizedDomainError(msg)) {
        setUseLocalMode(true);
        setAuthNotice(null);
        return;
      }
      setAuthNotice(msg);
      captureError(
        'api',
        msg,
        err instanceof Error ? err.stack : String(err),
        'googleSignIn'
      );
    } finally {
      setIsLoggingIn(false);
    }
  };

  const handleRequireReauth = (message?: string) => {
    clearAccessToken();
    setToken(null);
    setNeedsAuth(true);
    setUseLocalMode(false);
    if (message) {
      setAuthNotice(message);
    }
  };

  const handleLogout = async () => {
    if (user) {
      await logout();
    }
    setUser(null);
    setToken(null);
    setNeedsAuth(true);
    setUseLocalMode(false);
    setAuthNotice(null);
  };

  const handleImportLocalContacts = (items: ContactItem[]) => {
    setLocalContacts((prev) => {
      const merged = mergeContacts(prev, items);
      saveLocalContacts(merged);
      return merged;
    });
    if (needsAuth) {
      setUseLocalMode(true);
    }
  };

  const handleClearLocalContacts = () => {
    clearLocalContacts();
    setLocalContacts([]);
  };

  const handleRemoveLocalContact = (resourceName: string) => {
    setLocalContacts((prev) => removeLocalContact(prev, resourceName));
  };

  const handleChangePreferredCallApp = (target: CallAppTarget) => {
    setPreferredCallApp(target);
    savePreferredCallApp(target);
  };

  if (isCheckingAuth) {
    return (
      <div className="min-h-screen safe-area-shell bg-[#F6F7F8] flex items-center justify-center px-4">
        <div className="flex flex-col items-center gap-3 text-slate-600">
          <img
            src="/pwa-192x192.png"
            alt="Llamada por voz"
            className="h-14 w-14 rounded-2xl object-cover shadow-sm"
          />
          <span className="text-sm font-medium">Comprobando sesión...</span>
        </div>
      </div>
    );
  }

  const isGoogleConnected = !needsAuth && !!user && !!token;

  const autoReportToast = autoReportNotice ? (
    <div
      role="status"
      className="fixed bottom-20 lg:bottom-5 left-4 right-4 sm:left-auto sm:right-5 sm:max-w-sm z-50 flex items-start gap-3 p-3.5 rounded-2xl bg-slate-900 text-white shadow-xl"
    >
      <AlertCircle className="h-5 w-5 text-amber-400 shrink-0 mt-0.5" />
      <div className="flex-1 min-w-0 space-y-2">
        <p className="text-xs leading-relaxed">{autoReportNotice}</p>
        <button
          type="button"
          onClick={() => {
            setAutoReportNotice(null);
            setShowSettingsModal(true);
          }}
          className="inline-flex items-center px-3 py-1.5 min-h-[36px] rounded-xl bg-emerald-600 hover:bg-emerald-700 text-xs font-semibold text-white transition-colors"
        >
          Abrir ajustes y enviar
        </button>
      </div>
      <button
        type="button"
        onClick={() => setAutoReportNotice(null)}
        aria-label="Cerrar aviso"
        className="p-1 text-slate-400 hover:text-white shrink-0"
      >
        <X className="h-4 w-4" />
      </button>
    </div>
  ) : null;

  const releaseToast = availableRelease && !autoReportNotice ? (
    <div
      role="status"
      className="fixed bottom-20 lg:bottom-5 left-4 right-4 sm:left-auto sm:right-5 sm:max-w-sm z-50 flex items-start gap-3 p-3.5 rounded-2xl bg-emerald-950 text-white border border-emerald-700 shadow-xl"
    >
      <div className="flex-1 min-w-0 space-y-2">
        <p className="text-xs font-semibold leading-relaxed">
          {availableRelease.message}
        </p>
        <div className="flex flex-wrap gap-2">
          {(availableRelease.apkUrl || availableRelease.htmlUrl) && (
            <a
              href={availableRelease.apkUrl || availableRelease.htmlUrl || '#'}
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex items-center px-3 py-1.5 min-h-[36px] rounded-xl bg-emerald-600 hover:bg-emerald-500 text-xs font-semibold text-white transition-colors"
            >
              {availableRelease.apkUrl ? 'Descargar APK' : 'Ver Release'}
            </a>
          )}
        </div>
      </div>
      <button
        type="button"
        onClick={() => setAvailableRelease(null)}
        aria-label="Cerrar aviso de actualización"
        className="p-1 text-emerald-300 hover:text-white shrink-0"
      >
        <X className="h-4 w-4" />
      </button>
    </div>
  ) : null;

  if (!isGoogleConnected && !useLocalMode) {
    return (
      <>
        <SignedOutLanding
          onSignIn={handleLogin}
          onOpenOtherAgenda={() => setShowLandingSourcesModal(true)}
          onOpenSettings={() => setShowSettingsModal(true)}
          isSigningIn={isLoggingIn}
          notice={authNotice}
          localContactsCount={localContacts.length}
          onOpenSavedLocalAgenda={() => setUseLocalMode(true)}
        />
        <ContactsSourcesModal
          isOpen={showLandingSourcesModal}
          onClose={() => setShowLandingSourcesModal(false)}
          isGoogleConnected={false}
          googleContactsCount={0}
          localContactsCount={localContacts.length}
          preferredCallApp={preferredCallApp}
          onChangePreferredCallApp={handleChangePreferredCallApp}
          onConnectGoogle={handleLogin}
          onSyncGoogle={handleLogin}
          onImportLocalContacts={handleImportLocalContacts}
          onClearLocalContacts={handleClearLocalContacts}
        />
        <SettingsModal
          isOpen={showSettingsModal}
          onClose={() => setShowSettingsModal(false)}
          onSettingsChanged={(next) => {
            setThemeMode(next.themeMode);
            setScreenMode(next.screenMode);
          }}
        />
        {autoReportToast}
        <OfflineIndicator />
      </>
    );
  }

  return (
    <>
      <AuthenticatedWorkspace
        user={user}
        accessToken={token}
        localContacts={localContacts}
        preferredCallApp={preferredCallApp}
        onChangePreferredCallApp={handleChangePreferredCallApp}
        onConnectGoogle={handleLogin}
        onImportLocalContacts={handleImportLocalContacts}
        onRemoveLocalContact={handleRemoveLocalContact}
        onClearLocalContacts={handleClearLocalContacts}
        onRequireReauth={handleRequireReauth}
        onOpenSettings={() => setShowSettingsModal(true)}
        onReportError={(msg, stack, context) => captureError('api', msg, stack, context)}
        themeMode={themeMode}
        onToggleTheme={handleToggleTheme}
        screenMode={screenMode}
        onToggleScreenMode={handleToggleScreenMode}
        onLogout={handleLogout}
      />
      <SettingsModal
        isOpen={showSettingsModal}
        onClose={() => setShowSettingsModal(false)}
        onSettingsChanged={(next) => {
          setThemeMode(next.themeMode);
          setScreenMode(next.screenMode);
        }}
      />
      {autoReportToast}
      {releaseToast}
      <OfflineIndicator />
    </>
  );
}
