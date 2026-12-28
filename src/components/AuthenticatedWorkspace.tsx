import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { User } from 'firebase/auth';
import {
  AlertCircle,
  BookUser,
  Clock,
  Layers,
  MessageCircle,
  MessageSquare,
  MicOff,
  Monitor,
  Moon,
  Phone,
  PhoneOutgoing,
  RefreshCw,
  RotateCw,
  Search,
  Settings,
  Star,
  Sun,
  Trash2,
  Volume2,
  VolumeX,
  X,
} from 'lucide-react';
import {
  CallAppTarget,
  CallHistoryEntry,
  ContactItem,
  ContactMatch,
  PhoneEntry,
  VoicePhase,
} from '../types/contacts';
import {
  fetchGoogleContacts,
  sanitizeDialNumber,
  UnauthorizedContactsError,
} from '../services/contactsApi';
import {
  getCallActionLabel,
  getCallActionUrl,
  getCallVerb,
  getContactSourceLabel,
  mergeContacts,
} from '../services/externalContacts';
import {
  clearCallHistory,
  extractSpokenContactQuery,
  extractSpokenPhoneNumber,
  filterContactsByText,
  loadCallHistory,
  loadFavoriteIds,
  matchContactsByVoice,
  saveCallHistoryEntry,
  shouldAutoDial,
  toggleFavoriteId,
} from '../utils/voiceMatch';
import { ScreenOrientationMode, ThemeMode } from '../services/diagnostics';
import { isCapacitorOrLocalhost, useIsPortrait } from '../utils/screenOrientation';
import { speakSpanish, useVoiceDialer } from '../hooks/useVoiceDialer';
import { ContactAvatar } from './ContactAvatar';
import { ContactsSourcesModal } from './ContactsSourcesModal';
import { PWAInstallButton } from './PWAInstallButton';
import { VoiceIconButton } from './VoiceIconButton';

interface AuthenticatedWorkspaceProps {
  user: User | null;
  accessToken: string | null;
  localContacts: ContactItem[];
  preferredCallApp: CallAppTarget;
  onChangePreferredCallApp: (target: CallAppTarget) => void;
  onConnectGoogle: () => void;
  onImportLocalContacts: (items: ContactItem[], label: string) => void;
  onRemoveLocalContact: (resourceName: string) => void;
  onClearLocalContacts: () => void;
  onRequireReauth: (message?: string) => void;
  onOpenSettings: () => void;
  onReportError: (message: string, stack?: string, context?: string) => void;
  themeMode: ThemeMode;
  onToggleTheme: () => void;
  screenMode: ScreenOrientationMode;
  onToggleScreenMode: () => void;
  onLogout: () => void;
}

type MobileTab = 'dialer' | 'agenda' | 'recents';
type AgendaFilter = 'all' | 'favorites';

interface PendingDialTarget {
  contact: ContactItem;
  phone: PhoneEntry;
  spokenQuery: string;
}

export function AuthenticatedWorkspace({
  user,
  accessToken,
  localContacts,
  preferredCallApp,
  onChangePreferredCallApp,
  onConnectGoogle,
  onImportLocalContacts,
  onRemoveLocalContact,
  onClearLocalContacts,
  onRequireReauth,
  onOpenSettings,
  onReportError,
  themeMode,
  onToggleTheme,
  screenMode,
  onToggleScreenMode,
  onLogout,
}: AuthenticatedWorkspaceProps) {
  const isNight = themeMode === 'night';
  const isPortrait = useIsPortrait();
  const isNativeOrLocalhost = isCapacitorOrLocalhost();
  const [googleContacts, setGoogleContacts] = useState<ContactItem[]>([]);
  const [isLoadingContacts, setIsLoadingContacts] = useState<boolean>(!!accessToken);
  const [contactsError, setContactsError] = useState<string | null>(null);
  const [isAuthError, setIsAuthError] = useState(false);

  const [mobileTab, setMobileTab] = useState<MobileTab>('dialer');
  const [agendaFilter, setAgendaFilter] = useState<AgendaFilter>('all');
  const [searchQuery, setSearchQuery] = useState('');
  const [expandedContactId, setExpandedContactId] = useState<string | null>(null);
  const [showSourcesModal, setShowSourcesModal] = useState(false);

  const [favorites, setFavorites] = useState<string[]>(() => loadFavoriteIds());
  const [callHistory, setCallHistory] = useState<CallHistoryEntry[]>(() => loadCallHistory());

  const [voicePhase, setVoicePhase] = useState<VoicePhase>('idle');
  const [lastTranscript, setLastTranscript] = useState('');
  const [matches, setMatches] = useState<ContactMatch[]>([]);
  const [pendingDial, setPendingDial] = useState<PendingDialTarget | null>(null);
  const [countdownSeconds, setCountdownSeconds] = useState<number>(0);
  const [voiceFeedbackEnabled, setVoiceFeedbackEnabled] = useState(true);
  const [lastDialedMessage, setLastDialedMessage] = useState<string | null>(null);

  const dialLinkRef = useRef<HTMLAnchorElement | null>(null);
  const externalLinkRef = useRef<HTMLAnchorElement | null>(null);
  const autoListenAttemptedRef = useRef(false);
  const countdownTimerRef = useRef<number | null>(null);

  const contacts = useMemo(
    () => mergeContacts(googleContacts, localContacts),
    [googleContacts, localContacts]
  );

  const cancelPendingCountdown = useCallback(() => {
    if (countdownTimerRef.current !== null) {
      window.clearInterval(countdownTimerRef.current);
      countdownTimerRef.current = null;
    }
  }, []);

  const recordCallAndReset = useCallback(
    (
      contact: ContactItem,
      phone: PhoneEntry,
      viaVoice: boolean,
      targetOverride?: CallAppTarget,
      deferUiReset = false
    ) => {
      cancelPendingCountdown();
      const target = targetOverride ?? preferredCallApp;
      const telNumber = phone.canonicalValue || sanitizeDialNumber(phone.value);
      if (!telNumber) return null;

      const actionUrl = getCallActionUrl(telNumber, target);

      const entry: CallHistoryEntry = {
        id: `${contact.resourceName}-${telNumber}-${Date.now()}`,
        resourceName: contact.resourceName,
        displayName: contact.displayName,
        phoneNumber: phone.value,
        phoneLabel: `${phone.label} · ${getCallActionLabel(target)}`,
        photoUrl: contact.photoUrl,
        calledAt: Date.now(),
        viaVoice,
      };
      setCallHistory(saveCallHistoryEntry(entry));
      setLastDialedMessage(`${getCallVerb(target)} ${contact.displayName} (${phone.value})`);
      if (deferUiReset) {
        window.setTimeout(() => {
          setPendingDial(null);
          setVoicePhase('idle');
        }, 120);
      } else {
        setPendingDial(null);
        setVoicePhase('idle');
      }
      return { actionUrl, target };
    },
    [cancelPendingCountdown, preferredCallApp]
  );

  const executePhoneCall = useCallback(
    (
      contact: ContactItem,
      phone: PhoneEntry,
      viaVoice: boolean,
      targetOverride?: CallAppTarget
    ) => {
      const result = recordCallAndReset(contact, phone, viaVoice, targetOverride);
      if (!result) return;
      const { actionUrl, target } = result;

      if (target === 'whatsapp') {
        if (externalLinkRef.current) {
          externalLinkRef.current.href = actionUrl;
          externalLinkRef.current.click();
        }
        return;
      }

      if (dialLinkRef.current) {
        dialLinkRef.current.href = actionUrl;
        dialLinkRef.current.click();
      } else {
        window.location.href = actionUrl;
      }
    },
    [recordCallAndReset]
  );

  const startConfirmCountdown = useCallback(
    (target: PendingDialTarget) => {
      cancelPendingCountdown();
      setPendingDial(target);
      setVoicePhase('confirming');
      setCountdownSeconds(2);
      speakSpanish(
        `${getCallVerb(preferredCallApp)} ${target.contact.displayName}`,
        voiceFeedbackEnabled
      );

      let remaining = 2;
      countdownTimerRef.current = window.setInterval(() => {
        remaining -= 1;
        if (remaining <= 0) {
          cancelPendingCountdown();
          executePhoneCall(target.contact, target.phone, true);
        } else {
          setCountdownSeconds(remaining);
        }
      }, 900);
    },
    [cancelPendingCountdown, executePhoneCall, preferredCallApp, voiceFeedbackEnabled]
  );

  const handleSpokenTranscript = useCallback(
    (transcript: string) => {
      setLastTranscript(transcript);
      setLastDialedMessage(null);

      // Direct spoken phone number support (e.g., "llamar al 600 123 456")
      const spokenDigits = extractSpokenPhoneNumber(transcript);
      if (spokenDigits) {
        const directContact: ContactItem = {
          resourceName: `dial-${spokenDigits}`,
          displayName: spokenDigits,
          givenName: spokenDigits,
          familyName: '',
          nickname: '',
          organization: 'Número dictado',
          photoUrl: null,
          phones: [{ value: spokenDigits, canonicalValue: spokenDigits, label: 'Teléfono' }],
        };
        startConfirmCountdown({
          contact: directContact,
          phone: directContact.phones[0],
          spokenQuery: spokenDigits,
        });
        return;
      }

      if (contacts.length === 0) {
        setVoicePhase('not_found');
        return;
      }

      const queryClean = extractSpokenContactQuery(transcript);
      const found = matchContactsByVoice(transcript, contacts);

      if (found.length === 0) {
        setMatches([]);
        setVoicePhase('not_found');
        speakSpanish(
          `No encontré a ${queryClean || transcript} en tu agenda`,
          voiceFeedbackEnabled
        );
        return;
      }

      if (shouldAutoDial(found)) {
        const best = found[0].contact;
        if (best.phones.length === 1) {
          startConfirmCountdown({
            contact: best,
            phone: best.phones[0],
            spokenQuery: queryClean || transcript,
          });
          return;
        }
        setMatches([found[0]]);
        setVoicePhase('disambiguating');
        speakSpanish(
          `${best.displayName} tiene varios números. Elige cuál marcar.`,
          voiceFeedbackEnabled
        );
        return;
      }

      setMatches(found);
      setVoicePhase('disambiguating');
      speakSpanish(
        `He encontrado ${found.length} contactos. Elige a quién llamar.`,
        voiceFeedbackEnabled
      );
    },
    [contacts, startConfirmCountdown, voiceFeedbackEnabled]
  );

  const {
    isSupported,
    isListening,
    isSpeechActive,
    interimTranscript,
    errorCode,
    startListening,
    stopListening,
    clearError,
  } = useVoiceDialer({
    onFinalTranscript: handleSpokenTranscript,
  });

  useEffect(() => {
    if (!isSupported) {
      setVoicePhase('unsupported');
    } else if (errorCode === 'not-allowed') {
      setVoicePhase('permission_denied');
    } else if (isListening) {
      setVoicePhase('listening');
    }
  }, [errorCode, isListening, isSupported]);

  const loadContacts = useCallback(async () => {
    if (!accessToken) {
      setIsLoadingContacts(false);
      setGoogleContacts([]);
      return;
    }

    setIsLoadingContacts(true);
    setContactsError(null);
    setIsAuthError(false);
    try {
      const list = await fetchGoogleContacts(accessToken);
      setGoogleContacts(list);
    } catch (err) {
      const msg =
        err instanceof Error ? err.message : 'No se pudo cargar tu agenda de Google Contacts.';
      onReportError(msg, err instanceof Error ? err.stack : String(err), 'fetchGoogleContacts');
      if (err instanceof UnauthorizedContactsError) {
        setIsAuthError(true);
        setContactsError(err.message);
      } else {
        setContactsError(msg);
      }
    } finally {
      setIsLoadingContacts(false);
    }
  }, [accessToken, onReportError]);

  useEffect(() => {
    loadContacts();
  }, [loadContacts]);

  // Automatically start listening once contacts are ready if the browser allows it
  useEffect(() => {
    if (
      !isLoadingContacts &&
      contacts.length > 0 &&
      isSupported &&
      !autoListenAttemptedRef.current
    ) {
      autoListenAttemptedRef.current = true;
      const started = startListening();
      if (started) {
        setVoicePhase('listening');
      }
    }
  }, [contacts.length, isLoadingContacts, isSupported, startListening]);

  useEffect(() => {
    return () => {
      cancelPendingCountdown();
    };
  }, [cancelPendingCountdown]);

  const handleToggleVoice = () => {
    setLastDialedMessage(null);
    cancelPendingCountdown();
    setPendingDial(null);
    clearError();

    if (isListening) {
      stopListening();
      setVoicePhase('idle');
      return;
    }

    setMatches([]);
    const started = startListening();
    if (started) {
      setVoicePhase('listening');
    }
  };

  const handleCancelConfirmation = () => {
    cancelPendingCountdown();
    setPendingDial(null);
    setVoicePhase('idle');
    if (typeof window !== 'undefined' && 'speechSynthesis' in window) {
      try {
        window.speechSynthesis.cancel();
      } catch {
        // Ignore
      }
    }
  };

  const handleToggleFavorite = (resourceName: string) => {
    setFavorites(toggleFavoriteId(resourceName));
  };

  const filteredContacts = useMemo(() => {
    const base =
      agendaFilter === 'favorites'
        ? contacts.filter((c) => favorites.includes(c.resourceName))
        : contacts;
    return filterContactsByText(searchQuery, base);
  }, [agendaFilter, contacts, favorites, searchQuery]);

  const formatCallTime = (ts: number) => {
    return new Intl.DateTimeFormat('es-ES', {
      hour: '2-digit',
      minute: '2-digit',
      day: '2-digit',
      month: 'short',
    }).format(new Date(ts));
  };

  const CallAppIcon =
    preferredCallApp === 'whatsapp'
      ? MessageCircle
      : preferredCallApp === 'sms'
      ? MessageSquare
      : Phone;

  const accountSummary = user
    ? user.displayName || user.email || 'Google Contacts'
    : 'Agenda local / importada';

  return (
    <div
      className={`min-h-screen safe-area-shell flex flex-col ${isPortrait ? 'pb-24' : 'pb-6'} transition-colors ${
        isNight ? 'bg-slate-950 text-slate-100' : 'bg-[#F6F7F8] text-slate-900'
      }`}
    >
      {/* Hidden tel:/sms: and external WhatsApp anchors triggered programmatically */}
      <a ref={dialLinkRef} href="tel:" className="sr-only" aria-hidden="true">
        Llamar
      </a>
      <a
        ref={externalLinkRef}
        href="https://wa.me/"
        target="_blank"
        rel="noopener noreferrer"
        className="sr-only"
        aria-hidden="true"
      >
        WhatsApp
      </a>

      {/* Top Bar Contract: flex-wrap compact layout on portrait so title never truncates */}
      <header
        className={`w-full border-b transition-colors ${
          isNight ? 'bg-slate-900 border-slate-800' : 'bg-white border-slate-200'
        }`}
      >
        <div
          className={`max-w-7xl mx-auto px-3 sm:px-6 flex items-center justify-between ${
            isPortrait
              ? 'flex-wrap gap-2 py-2.5'
              : 'h-14 sm:h-16 gap-8'
          }`}
        >
          <div className="flex items-center gap-2 shrink-0">
            <img
              src="/pwa-192x192.png"
              alt="Llamada por voz"
              className={`${isPortrait ? 'h-8 w-8' : 'h-9 w-9'} rounded-xl object-cover shrink-0 border border-slate-200`}
            />
            <span
              className={`${isPortrait ? 'text-base' : 'text-lg'} font-bold tracking-tight whitespace-nowrap ${
                isNight ? 'text-white' : 'text-slate-900'
              }`}
            >
              Llamada por voz
            </span>
          </div>

          <nav
            className={`hidden md:flex items-center gap-6 text-sm font-medium ${
              isNight ? 'text-slate-300' : 'text-slate-600'
            }`}
          >
            <a
              href="#marcador"
              className={`transition-colors whitespace-nowrap shrink-0 ${
                isNight ? 'hover:text-white' : 'hover:text-slate-900'
              }`}
            >
              Marcador
            </a>
            <a
              href="#agenda"
              className={`transition-colors whitespace-nowrap shrink-0 ${
                isNight ? 'hover:text-white' : 'hover:text-slate-900'
              }`}
            >
              Agenda
            </a>
            <a
              href="#recientes"
              className={`transition-colors whitespace-nowrap shrink-0 ${
                isNight ? 'hover:text-white' : 'hover:text-slate-900'
              }`}
            >
              Recientes
            </a>
          </nav>

          <div className="shrink-0">
            <button
              type="button"
              onClick={() => {
                if (isNativeOrLocalhost && !user) {
                  setShowSourcesModal(true);
                } else {
                  onLogout();
                }
              }}
              className={`${
                isPortrait ? 'px-2.5 py-1.5 min-h-[38px] text-xs' : 'px-3.5 py-2 min-h-[44px] text-sm'
              } font-medium rounded-xl transition-colors whitespace-nowrap shrink-0 ${
                isNight
                  ? 'text-slate-200 hover:text-white hover:bg-slate-800'
                  : 'text-slate-700 hover:text-slate-900 hover:bg-slate-100'
              }`}
            >
              {user ? 'Cerrar sesión' : 'Cambiar agenda'}
            </button>
          </div>
        </div>
      </header>

      {/* Main Content */}
      <main
        className={`flex-1 max-w-7xl mx-auto w-full overflow-y-auto ${
          isPortrait ? 'px-3 pt-3 pb-4' : 'px-4 sm:px-6 pt-4 sm:pt-6'
        }`}
      >
        {/* Account & Agenda Sub-toolbar */}
        <div className={`flex flex-wrap items-center justify-between ${isPortrait ? 'gap-2 mb-3' : 'gap-3 mb-5'}`}>
          <div
            className={`flex flex-wrap items-center gap-1.5 sm:gap-2 text-xs sm:text-sm min-w-0 ${
              isNight ? 'text-slate-300' : 'text-slate-600'
            }`}
          >
            <span
              className={`font-medium ${isPortrait ? 'max-w-[160px] truncate' : 'truncate max-w-xs'} ${
                isNight ? 'text-white' : 'text-slate-900'
              }`}
            >
              {accountSummary}
            </span>
            <span aria-hidden="true">·</span>
            <span className="tabular-nums whitespace-nowrap">
              {isLoadingContacts ? 'Cargando...' : `${contacts.length} contactos`}
            </span>
            <span aria-hidden="true">·</span>
            <span className="whitespace-nowrap">
              App:{' '}
              <strong className={`font-semibold ${isNight ? 'text-white' : 'text-slate-900'}`}>
                {getCallActionLabel(preferredCallApp)}
              </strong>
            </span>
          </div>

          <div className="flex flex-wrap items-center gap-1.5 sm:gap-2">
            <button
              type="button"
              onClick={() => setShowSourcesModal(true)}
              className={`inline-flex items-center gap-1.5 ${
                isPortrait ? 'px-2.5 py-1.5 min-h-[40px]' : 'px-3 py-2 min-h-[44px]'
              } rounded-xl text-xs font-semibold text-emerald-800 bg-emerald-50 border border-emerald-200 hover:bg-emerald-100 transition-colors whitespace-nowrap shrink-0`}
            >
              <Layers className="h-4 w-4 text-emerald-700" />
              <span>{isPortrait ? 'App BT' : 'Agendas y app'}</span>
            </button>

            <PWAInstallButton variant="secondary" />

            <button
              type="button"
              onClick={onToggleScreenMode}
              aria-pressed={screenMode === 'auto'}
              title={
                screenMode === 'coche'
                  ? 'Modo Coche (horizontal fijo) — pulsa para rotación automática móvil'
                  : 'Modo Auto (rotación móvil) — pulsa para bloquear horizontal coche'
              }
              className={`inline-flex items-center gap-1.5 ${
                isPortrait ? 'px-2.5 py-1.5 min-h-[40px]' : 'px-3 py-2 min-h-[44px]'
              } rounded-xl text-xs font-semibold border transition-colors whitespace-nowrap shrink-0 ${
                screenMode === 'coche'
                  ? isNight
                    ? 'bg-orange-500/20 text-orange-300 border-orange-400/50 hover:bg-orange-500/30'
                    : 'bg-orange-50 text-orange-800 border-orange-300 hover:bg-orange-100'
                  : isNight
                  ? 'bg-sky-500/20 text-sky-300 border-sky-400/50 hover:bg-sky-500/30'
                  : 'bg-sky-50 text-sky-800 border-sky-300 hover:bg-sky-100'
              }`}
            >
              {screenMode === 'coche' ? (
                <Monitor className="h-4 w-4" />
              ) : (
                <RotateCw className="h-4 w-4" />
              )}
              <span>{screenMode === 'coche' ? 'Coche' : 'Auto'}</span>
            </button>

            <button
              type="button"
              onClick={onToggleTheme}
              aria-pressed={isNight}
              className={`inline-flex items-center gap-1.5 ${
                isPortrait ? 'px-2.5 py-1.5 min-h-[40px]' : 'px-3 py-2 min-h-[44px]'
              } rounded-xl text-xs font-semibold border transition-colors whitespace-nowrap shrink-0 ${
                isNight
                  ? 'bg-amber-400 text-slate-950 border-amber-300 hover:bg-amber-300'
                  : 'bg-slate-900 text-white border-slate-900 hover:bg-slate-800'
              }`}
            >
              {isNight ? <Sun className="h-4 w-4" /> : <Moon className="h-4 w-4" />}
              <span>{isNight ? 'Día' : 'Noche'}</span>
            </button>

            <button
              type="button"
              onClick={() => {
                setMobileTab('agenda');
                window.setTimeout(() => {
                  document.getElementById('agenda')?.scrollIntoView({ behavior: 'smooth', block: 'start' });
                }, 30);
              }}
              className={`inline-flex items-center gap-1.5 ${
                isPortrait ? 'px-2.5 py-1.5 min-h-[40px]' : 'px-3 py-2 min-h-[44px]'
              } rounded-xl text-xs font-medium text-slate-700 bg-white border border-slate-200 hover:bg-slate-50 transition-colors whitespace-nowrap shrink-0`}
            >
              <BookUser className="h-4 w-4 text-slate-600" />
              <span>Agenda</span>
            </button>

            <button
              type="button"
              onClick={onOpenSettings}
              className={`inline-flex items-center gap-1.5 ${
                isPortrait ? 'px-2.5 py-1.5 min-h-[40px]' : 'px-3 py-2 min-h-[44px]'
              } rounded-xl text-xs font-medium text-slate-700 bg-white border border-slate-200 hover:bg-slate-50 transition-colors whitespace-nowrap shrink-0`}
            >
              <Settings className="h-4 w-4 text-slate-600" />
              <span>Ajustes</span>
            </button>

            <button
              type="button"
              onClick={() => setVoiceFeedbackEnabled((v) => !v)}
              aria-pressed={voiceFeedbackEnabled}
              className="inline-flex items-center gap-1.5 px-3 py-2 min-h-[44px] rounded-xl text-xs font-medium text-slate-700 bg-white border border-slate-200 hover:bg-slate-50 transition-colors whitespace-nowrap shrink-0"
            >
              {voiceFeedbackEnabled ? (
                <Volume2 className="h-4 w-4 text-emerald-600" />
              ) : (
                <VolumeX className="h-4 w-4 text-slate-400" />
              )}
              <span>Voz {voiceFeedbackEnabled ? 'activa' : 'silenciada'}</span>
            </button>

            {accessToken && (
              <button
                type="button"
                onClick={loadContacts}
                disabled={isLoadingContacts}
                className="inline-flex items-center gap-1.5 px-3 py-2 min-h-[44px] rounded-xl text-xs font-medium text-slate-700 bg-white border border-slate-200 hover:bg-slate-50 transition-colors whitespace-nowrap shrink-0 disabled:opacity-50"
              >
                <RefreshCw className={`h-4 w-4 ${isLoadingContacts ? 'animate-spin' : ''}`} />
                <span>Actualizar</span>
              </button>
            )}
          </div>
        </div>

        {/* Auth or API Error Banner */}
        {contactsError && (
          <div
            role="alert"
            className="mb-6 p-4 rounded-2xl bg-red-50 border border-red-200 text-red-900 flex flex-col sm:flex-row sm:items-center justify-between gap-4"
          >
            <div className="flex items-start gap-3">
              <AlertCircle className="h-5 w-5 text-red-600 shrink-0 mt-0.5" />
              <div className="text-sm">
                <p className="font-semibold">No se pudo acceder a tus contactos de Google</p>
                <p className="text-red-800 mt-0.5">{contactsError}</p>
              </div>
            </div>
            <div className="flex items-center gap-2 shrink-0">
              <button
                type="button"
                onClick={() => setShowSourcesModal(true)}
                className="px-4 py-2 min-h-[44px] text-sm font-semibold text-slate-800 bg-white border border-slate-200 hover:bg-slate-50 rounded-xl transition-colors whitespace-nowrap"
              >
                Usar otra agenda
              </button>
              {isAuthError ? (
                <button
                  type="button"
                  onClick={() => onRequireReauth(contactsError)}
                  className="px-4 py-2 min-h-[44px] text-sm font-semibold text-white bg-red-600 hover:bg-red-700 rounded-xl transition-colors whitespace-nowrap"
                >
                  Volver a conectar
                </button>
              ) : (
                <button
                  type="button"
                  onClick={loadContacts}
                  className="px-4 py-2 min-h-[44px] text-sm font-semibold text-red-900 bg-white border border-red-200 hover:bg-red-100 rounded-xl transition-colors whitespace-nowrap"
                >
                  Reintentar
                </button>
              )}
            </div>
          </div>
        )}

        {/* Responsive layout: single vertical column on portrait, panoramic 2-column grid on landscape */}
        <div
          className={
            isPortrait
              ? 'flex flex-col gap-4'
              : 'grid grid-cols-12 gap-6 items-start'
          }
        >
          {/* LEFT COLUMN: Voice Dialer Console */}
          <section
            id="marcador"
            className={`${isPortrait ? 'w-full space-y-3' : 'col-span-5 space-y-6'} ${
              isPortrait && mobileTab === 'recents' ? 'hidden' : 'block'
            }`}
          >
            <div
              className={`border rounded-3xl ${
                isPortrait ? 'p-3.5' : 'p-6 sm:p-8'
              } flex flex-col items-center text-center transition-colors ${
                isNight
                  ? 'bg-slate-900 border-slate-700 text-white'
                  : 'bg-white border-slate-200 text-slate-900'
              }`}
            >
              {!isPortrait && (
                <img
                  src="/pwa-192x192.png"
                  alt="Llamada por voz"
                  className="h-14 w-14 rounded-2xl object-cover border border-slate-200 shadow-sm mb-3"
                />
              )}
              <h1
                className={`${
                  isPortrait ? 'text-lg' : 'text-2xl sm:text-3xl'
                } font-extrabold tracking-tight [text-wrap:balance] ${
                  isNight ? 'text-white' : 'text-slate-900'
                }`}
              >
                {voicePhase === 'listening'
                  ? 'Te escucho...'
                  : voicePhase === 'confirming'
                  ? `Preparando ${getCallActionLabel(preferredCallApp)}`
                  : voicePhase === 'disambiguating'
                  ? 'Elige el contacto'
                  : 'Llamada por voz'}
              </h1>

              <p
                className={`${isPortrait ? 'text-xs mt-0.5' : 'text-sm sm:text-base mt-1.5'} max-w-xs ${
                  isNight ? 'text-slate-300' : 'text-slate-600'
                }`}
              >
                {voicePhase === 'listening'
                  ? 'Di el nombre de la persona o el número'
                  : voicePhase === 'confirming'
                  ? 'Pulsa cancelar si no es la persona correcta'
                  : voicePhase === 'unsupported'
                  ? 'Este navegador no admite dictado por voz. Usa el buscador de la agenda.'
                  : voicePhase === 'permission_denied'
                  ? 'Activa el permiso del micrófono en tu navegador para dictar nombres.'
                  : contacts.length === 0
                  ? 'Conecta Google Contacts o importa un archivo .vcf para empezar.'
                  : `Pulsa el botón y di el nombre para usar ${getCallActionLabel(preferredCallApp)}`}
              </p>

              {/* Central Giant Tactile Icon Trigger (w-36 h-36 portrait / w-56 h-56 landscape) */}
              <div className={isPortrait ? 'my-2.5' : 'my-7'}>
                {voicePhase === 'unsupported' || voicePhase === 'permission_denied' ? (
                  <div
                    className={`${
                      isPortrait ? 'h-36 w-36' : 'h-56 w-56'
                    } rounded-full bg-slate-100 border border-slate-200 flex flex-col items-center justify-center text-slate-500`}
                  >
                    <MicOff className="h-10 w-10 mb-1" />
                    <span className="text-sm font-semibold">Sin micrófono</span>
                  </div>
                ) : (
                  <VoiceIconButton
                    isListening={isListening}
                    isSpeechActive={isSpeechActive}
                    isNight={isNight}
                    isPortrait={isPortrait}
                    disabled={isLoadingContacts || contacts.length === 0}
                    onPress={handleToggleVoice}
                  />
                )}
              </div>

              {contacts.length === 0 && !isLoadingContacts && (
                <button
                  type="button"
                  onClick={() => setShowSourcesModal(true)}
                  className="mb-2 inline-flex items-center gap-2 min-h-[44px] px-4 py-2 rounded-xl bg-emerald-600 text-white text-xs font-semibold hover:bg-emerald-700 transition-colors"
                >
                  <Layers className="h-4 w-4" />
                  <span>Conectar o importar contactos</span>
                </button>
              )}

              {/* Live Transcript Readout */}
              {(isListening || interimTranscript) && (
                <div
                  className={`w-full px-4 py-3 rounded-2xl border text-base min-h-[52px] flex items-center justify-center ${
                    isNight
                      ? 'bg-slate-800 border-slate-600 text-white'
                      : 'bg-slate-50 border-slate-200 text-slate-900'
                  }`}
                >
                  {interimTranscript ? (
                    <span className="font-semibold">«{interimTranscript}»</span>
                  ) : (
                    <span className={isNight ? 'text-slate-400' : 'text-slate-500'}>
                      Esperando voz... (ej. «Llama a Laura»)
                    </span>
                  )}
                </div>
              )}

              {/* Automatic Call Launch Confirmation Card */}
              {voicePhase === 'confirming' && pendingDial && (
                <div
                  className={`w-full mt-4 p-5 rounded-2xl border text-left space-y-4 ${
                    isNight
                      ? 'bg-emerald-950/70 border-emerald-500/60'
                      : 'bg-emerald-50 border-emerald-200'
                  }`}
                >
                  <div className="flex items-center gap-3.5">
                    <ContactAvatar
                      name={pendingDial.contact.displayName}
                      photoUrl={pendingDial.contact.photoUrl}
                      size="lg"
                    />
                    <div className="min-w-0 flex-1">
                      <p
                        className={`text-xs sm:text-sm font-semibold ${
                          isNight ? 'text-emerald-300' : 'text-emerald-800'
                        }`}
                      >
                        Iniciando en {countdownSeconds} s · {getCallActionLabel(preferredCallApp)}
                      </p>
                      <h2
                        className={`text-xl font-extrabold truncate ${
                          isNight ? 'text-white' : 'text-slate-900'
                        }`}
                      >
                        {pendingDial.contact.displayName}
                      </h2>
                      <p
                        className={`text-sm font-mono tabular-nums ${
                          isNight ? 'text-slate-200' : 'text-slate-700'
                        }`}
                      >
                        {pendingDial.phone.label} · {pendingDial.phone.value}
                      </p>
                    </div>
                  </div>

                  <div className="grid grid-cols-2 gap-3">
                    <button
                      type="button"
                      onClick={handleCancelConfirmation}
                      className="min-h-[52px] px-4 py-2.5 rounded-xl bg-red-600 text-white text-sm font-bold hover:bg-red-700 transition-colors"
                    >
                      Cancelar
                    </button>
                    <a
                      href={getCallActionUrl(
                        pendingDial.phone.canonicalValue || pendingDial.phone.value,
                        preferredCallApp
                      )}
                      target={preferredCallApp === 'whatsapp' ? '_blank' : undefined}
                      rel={preferredCallApp === 'whatsapp' ? 'noopener noreferrer' : undefined}
                      onClick={() =>
                        recordCallAndReset(
                          pendingDial.contact,
                          pendingDial.phone,
                          true,
                          undefined,
                          true
                        )
                      }
                      className="min-h-[52px] px-4 py-2.5 rounded-xl bg-emerald-600 text-white text-sm font-bold hover:bg-emerald-700 transition-colors flex items-center justify-center gap-2"
                    >
                      <PhoneOutgoing className="h-4 w-4" />
                      <span>Llamar ahora</span>
                    </a>
                  </div>
                </div>
              )}

              {/* Disambiguation List */}
              {voicePhase === 'disambiguating' && matches.length > 0 && (
                <div className="w-full mt-4 space-y-2 text-left">
                  <div
                    className={`flex items-center justify-between text-xs px-1 ${
                      isNight ? 'text-slate-300' : 'text-slate-500'
                    }`}
                  >
                    <span>Resultados para «{lastTranscript}»</span>
                    <button
                      type="button"
                      onClick={() => {
                        setMatches([]);
                        setVoicePhase('idle');
                      }}
                      className={`font-semibold ${
                        isNight
                          ? 'text-white hover:text-emerald-300'
                          : 'text-slate-700 hover:text-slate-900'
                      }`}
                    >
                      Limpiar
                    </button>
                  </div>

                  <div
                    className={`divide-y border rounded-2xl overflow-hidden ${
                      isNight
                        ? 'divide-slate-700 border-slate-700 bg-slate-800'
                        : 'divide-slate-100 border-slate-200 bg-white'
                    }`}
                  >
                    {matches.map(({ contact }) => (
                      <div key={contact.resourceName} className="p-3.5 space-y-2.5">
                        <div className="flex items-center gap-3">
                          <ContactAvatar
                            name={contact.displayName}
                            photoUrl={contact.photoUrl}
                            size="sm"
                          />
                          <div className="min-w-0 flex-1">
                            <p
                              className={`text-sm font-bold truncate ${
                                isNight ? 'text-white' : 'text-slate-900'
                              }`}
                            >
                              {contact.displayName}
                            </p>
                            {contact.organization && (
                              <p
                                className={`text-xs truncate ${
                                  isNight ? 'text-slate-300' : 'text-slate-500'
                                }`}
                              >
                                {contact.organization}
                              </p>
                            )}
                          </div>
                        </div>

                        <div className="flex flex-wrap gap-2 pl-13">
                          {contact.phones.map((phone) => (
                            <button
                              key={phone.canonicalValue}
                              type="button"
                              onClick={() => executePhoneCall(contact, phone, true)}
                              className="inline-flex items-center gap-2 min-h-[44px] px-3.5 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-semibold transition-colors"
                            >
                              <CallAppIcon className="h-3.5 w-3.5" />
                              <span>{phone.label}</span>
                              <span className="font-mono tabular-nums">{phone.value}</span>
                            </button>
                          ))}
                        </div>
                      </div>
                    ))}
                  </div>
                </div>
              )}

              {/* No Match State */}
              {voicePhase === 'not_found' && (
                <div
                  className={`w-full mt-4 p-4 rounded-2xl border text-left space-y-3 ${
                    isNight
                      ? 'bg-slate-800 border-slate-700'
                      : 'bg-slate-50 border-slate-200'
                  }`}
                >
                  <p
                    className={`text-sm font-semibold ${
                      isNight ? 'text-white' : 'text-slate-900'
                    }`}
                  >
                    No encontré ningún contacto para «{lastTranscript}».
                  </p>
                  <div className="flex flex-wrap gap-2">
                    <button
                      type="button"
                      onClick={handleToggleVoice}
                      className="min-h-[44px] px-4 py-2 rounded-xl bg-emerald-600 text-white text-xs font-semibold hover:bg-emerald-700 transition-colors"
                    >
                      Volver a nombrar
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        setSearchQuery(extractSpokenContactQuery(lastTranscript));
                        setMobileTab('agenda');
                      }}
                      className="min-h-[44px] px-4 py-2 rounded-xl bg-white border border-slate-200 text-slate-700 text-xs font-semibold hover:bg-slate-100 transition-colors"
                    >
                      Buscar en la agenda
                    </button>
                  </div>
                </div>
              )}

              {/* No-speech Notice */}
              {errorCode === 'no-speech' && voicePhase !== 'listening' && (
                <p className="mt-3 text-xs text-slate-500">
                  No se detectó voz. Pulsa el icono e inténtalo de nuevo.
                </p>
              )}

              {/* Confirmation Toast after Dial */}
              {lastDialedMessage && voicePhase === 'idle' && (
                <div className="w-full mt-4 px-4 py-3 rounded-2xl bg-emerald-50 border border-emerald-200 text-emerald-900 text-xs sm:text-sm font-medium flex items-center justify-between gap-3">
                  <span className="truncate">{lastDialedMessage}</span>
                  <button
                    type="button"
                    onClick={() => setLastDialedMessage(null)}
                    aria-label="Cerrar aviso"
                    className="p-1 text-emerald-700 hover:text-emerald-900"
                  >
                    <X className="h-4 w-4" />
                  </button>
                </div>
              )}
            </div>

            {/* Recent Voice/Manual Calls Card */}
            <div
              id="recientes"
              className={`border rounded-3xl p-5 sm:p-6 space-y-4 transition-colors ${
                isNight ? 'bg-slate-900 border-slate-700' : 'bg-white border-slate-200'
              }`}
            >
              <div className="flex items-center justify-between">
                <h2 className={`text-base font-semibold ${isNight ? 'text-white' : 'text-slate-900'}`}>
                  Llamadas recientes
                </h2>
                {callHistory.length > 0 && (
                  <button
                    type="button"
                    onClick={() => {
                      clearCallHistory();
                      setCallHistory([]);
                    }}
                    className={`text-xs font-medium min-h-[44px] px-2 ${
                      isNight
                        ? 'text-slate-300 hover:text-white'
                        : 'text-slate-500 hover:text-slate-900'
                    }`}
                  >
                    Borrar
                  </button>
                )}
              </div>

              {callHistory.length === 0 ? (
                <p className={`text-sm py-2 ${isNight ? 'text-slate-300' : 'text-slate-500'}`}>
                  Todavía no has realizado llamadas desde Llamada por voz.
                </p>
              ) : (
                <ul className={`divide-y ${isNight ? 'divide-slate-800' : 'divide-slate-100'}`}>
                  {callHistory.slice(0, 5).map((entry) => (
                    <li key={entry.id}>
                      <button
                        type="button"
                        onClick={() => {
                          const matchedContact = contacts.find(
                            (c) => c.resourceName === entry.resourceName
                          ) ?? {
                            resourceName: entry.resourceName,
                            displayName: entry.displayName,
                            givenName: '',
                            familyName: '',
                            nickname: '',
                            organization: '',
                            photoUrl: entry.photoUrl,
                            phones: [
                              {
                                value: entry.phoneNumber,
                                canonicalValue: sanitizeDialNumber(entry.phoneNumber),
                                label: entry.phoneLabel,
                              },
                            ],
                          };
                          executePhoneCall(
                            matchedContact,
                            {
                              value: entry.phoneNumber,
                              canonicalValue: sanitizeDialNumber(entry.phoneNumber),
                              label: entry.phoneLabel,
                            },
                            false
                          );
                        }}
                        className={`w-full text-left flex items-center justify-between gap-3 py-3 min-h-[56px] -mx-2 px-2 rounded-xl transition-colors ${
                          isNight ? 'hover:bg-slate-800' : 'hover:bg-slate-50'
                        }`}
                      >
                        <div className="flex items-center gap-3 min-w-0">
                          <ContactAvatar
                            name={entry.displayName}
                            photoUrl={entry.photoUrl}
                            size="sm"
                          />
                          <div className="min-w-0">
                            <p
                              className={`text-sm font-semibold truncate ${
                                isNight ? 'text-white' : 'text-slate-900'
                              }`}
                            >
                              {entry.displayName}
                            </p>
                            <p
                              className={`text-xs truncate tabular-nums ${
                                isNight ? 'text-slate-300' : 'text-slate-500'
                              }`}
                            >
                              <span className="font-mono">{entry.phoneNumber}</span>
                              <span aria-hidden="true"> · </span>
                              <span>{formatCallTime(entry.calledAt)}</span>
                            </p>
                          </div>
                        </div>
                        <span
                          className={`h-10 w-10 shrink-0 rounded-full flex items-center justify-center ${
                            isNight
                              ? 'bg-emerald-500/20 text-emerald-300'
                              : 'bg-emerald-50 text-emerald-700'
                          }`}
                        >
                          <CallAppIcon className="h-4 w-4" />
                        </span>
                      </button>
                    </li>
                  ))}
                </ul>
              )}
            </div>
          </section>

          {/* MOBILE-ONLY RECENTS TAB */}
          {isPortrait && mobileTab === 'recents' && (
            <section className="bg-white border border-slate-200 rounded-3xl p-4 space-y-4">
              <div className="flex items-center justify-between">
                <h2 className="text-lg font-bold text-slate-900">Llamadas recientes</h2>
                {callHistory.length > 0 && (
                  <button
                    type="button"
                    onClick={() => {
                      clearCallHistory();
                      setCallHistory([]);
                    }}
                    className="text-xs font-medium text-slate-500 hover:text-slate-900 min-h-[44px] px-2"
                  >
                    Borrar historial
                  </button>
                )}
              </div>

              {callHistory.length === 0 ? (
                <div className="py-10 text-center text-sm text-slate-500">
                  Aún no hay llamadas registradas.
                </div>
              ) : (
                <ul className="divide-y divide-slate-100">
                  {callHistory.map((entry) => (
                    <li key={entry.id}>
                      <button
                        type="button"
                        onClick={() => {
                          const matchedContact: ContactItem = contacts.find(
                            (c) => c.resourceName === entry.resourceName
                          ) ?? {
                            resourceName: entry.resourceName,
                            displayName: entry.displayName,
                            givenName: '',
                            familyName: '',
                            nickname: '',
                            organization: '',
                            photoUrl: entry.photoUrl,
                            phones: [
                              {
                                value: entry.phoneNumber,
                                canonicalValue: sanitizeDialNumber(entry.phoneNumber),
                                label: entry.phoneLabel,
                              },
                            ],
                          };
                          executePhoneCall(
                            matchedContact,
                            {
                              value: entry.phoneNumber,
                              canonicalValue: sanitizeDialNumber(entry.phoneNumber),
                              label: entry.phoneLabel,
                            },
                            false
                          );
                        }}
                        className="w-full text-left flex items-center justify-between gap-3 py-3 min-h-[60px]"
                      >
                        <div className="flex items-center gap-3 min-w-0">
                          <ContactAvatar
                            name={entry.displayName}
                            photoUrl={entry.photoUrl}
                            size="md"
                          />
                          <div className="min-w-0">
                            <p className="text-sm font-semibold text-slate-900 truncate">
                              {entry.displayName}
                            </p>
                            <p className="text-xs text-slate-500 truncate tabular-nums">
                              <span className="font-mono">{entry.phoneNumber}</span>
                              <span aria-hidden="true"> · </span>
                              <span>{formatCallTime(entry.calledAt)}</span>
                            </p>
                          </div>
                        </div>
                        <span className="h-11 w-11 shrink-0 rounded-full bg-emerald-600 text-white flex items-center justify-center">
                          <CallAppIcon className="h-4 w-4" />
                        </span>
                      </button>
                    </li>
                  ))}
                </ul>
              )}
            </section>
          )}

          {/* RIGHT COLUMN: Unified Agenda */}
          <section
            id="agenda"
            className={`${isPortrait ? 'w-full p-4 space-y-4' : 'col-span-7 p-5 sm:p-6 space-y-5'} border rounded-3xl transition-colors ${
              isNight ? 'bg-slate-900 border-slate-700' : 'bg-white border-slate-200'
            } ${isPortrait && mobileTab === 'recents' ? 'hidden' : 'block'}`}
          >
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
              <div>
                <h2 className={`text-lg font-bold ${isNight ? 'text-white' : 'text-slate-900'}`}>
                  Agenda de contactos
                </h2>
                <p
                  className={`text-xs mt-0.5 tabular-nums ${
                    isNight ? 'text-slate-300' : 'text-slate-500'
                  }`}
                >
                  {isLoadingContacts
                    ? 'Sincronizando con Google Contacts...'
                    : `${filteredContacts.length} de ${contacts.length} contactos · Google: ${googleContacts.length} · Otros: ${localContacts.length}`}
                </p>
              </div>

              <div className="inline-flex items-center gap-1 p-1 bg-slate-100 rounded-xl self-start sm:self-auto">
                <button
                  type="button"
                  onClick={() => setAgendaFilter('all')}
                  className={`px-3.5 py-2 min-h-[36px] text-xs font-semibold rounded-lg transition-colors whitespace-nowrap ${
                    agendaFilter === 'all'
                      ? 'bg-white text-slate-900 shadow-sm'
                      : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  Todos
                </button>
                <button
                  type="button"
                  onClick={() => setAgendaFilter('favorites')}
                  className={`px-3.5 py-2 min-h-[36px] text-xs font-semibold rounded-lg transition-colors whitespace-nowrap ${
                    agendaFilter === 'favorites'
                      ? 'bg-white text-slate-900 shadow-sm'
                      : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  Favoritos ({favorites.length})
                </button>
              </div>
            </div>

            {/* Search Input */}
            <div className="relative">
              <Search className="h-4 w-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
              <input
                type="search"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="Buscar por nombre, apodo, empresa o número..."
                aria-label="Buscar contacto"
                className={`w-full h-12 pl-10 pr-10 rounded-xl border text-sm sm:text-base focus:border-emerald-500 focus:outline-none transition-colors ${
                  isNight
                    ? 'bg-slate-800 border-slate-700 text-white placeholder:text-slate-400 focus:bg-slate-800'
                    : 'bg-slate-50 border-slate-200 text-slate-900 placeholder:text-slate-400 focus:bg-white'
                }`}
              />
              {searchQuery && (
                <button
                  type="button"
                  onClick={() => setSearchQuery('')}
                  aria-label="Limpiar búsqueda"
                  className="absolute right-1.5 top-1/2 -translate-y-1/2 h-9 w-9 flex items-center justify-center text-slate-400 hover:text-slate-700"
                >
                  <X className="h-4 w-4" />
                </button>
              )}
            </div>

            {/* Loading Skeletons */}
            {isLoadingContacts ? (
              <div className="divide-y divide-slate-100" aria-busy="true">
                {Array.from({ length: 6 }).map((_, idx) => (
                  <div
                    key={idx}
                    className="py-3.5 flex items-center justify-between gap-4 animate-pulse"
                  >
                    <div className="flex items-center gap-3 flex-1">
                      <div className="h-11 w-11 rounded-full bg-slate-200 shrink-0" />
                      <div className="space-y-2 flex-1 max-w-xs">
                        <div className="h-3.5 bg-slate-200 rounded w-2/3" />
                        <div className="h-3 bg-slate-100 rounded w-1/2" />
                      </div>
                    </div>
                    <div className="h-10 w-10 rounded-full bg-slate-100" />
                  </div>
                ))}
              </div>
            ) : filteredContacts.length === 0 ? (
              <div className="py-12 text-center space-y-3">
                <p className="text-sm font-medium text-slate-900">
                  {contacts.length === 0
                    ? 'Aún no hay contactos cargados en tu agenda.'
                    : agendaFilter === 'favorites' && favorites.length === 0
                    ? 'No has marcado ningún contacto como favorito.'
                    : `No hay coincidencias para «${searchQuery}».`}
                </p>
                {contacts.length === 0 ? (
                  <button
                    type="button"
                    onClick={() => setShowSourcesModal(true)}
                    className="inline-flex items-center gap-2 min-h-[44px] px-4 py-2 rounded-xl bg-emerald-600 text-white text-xs font-semibold hover:bg-emerald-700 transition-colors"
                  >
                    <Layers className="h-4 w-4" />
                    <span>Conectar Google o importar .vcf</span>
                  </button>
                ) : searchQuery ? (
                  <button
                    type="button"
                    onClick={() => setSearchQuery('')}
                    className="text-xs font-semibold text-emerald-700 hover:underline min-h-[44px] px-3"
                  >
                    Mostrar todos los contactos
                  </button>
                ) : null}
              </div>
            ) : (
              <ul
                className={`divide-y max-h-[620px] overflow-y-auto pr-1 ${
                  isNight ? 'divide-slate-800' : 'divide-slate-100'
                }`}
              >
                {filteredContacts.map((contact) => {
                  const isFav = favorites.includes(contact.resourceName);
                  const isExpanded = expandedContactId === contact.resourceName;
                  const isLocal = contact.source && contact.source !== 'google';
                  const primaryPhone = contact.phones[0];

                  return (
                    <li key={contact.resourceName} className="py-2.5">
                      <div className="flex items-center justify-between gap-3 min-h-[56px]">
                        <button
                          type="button"
                          onClick={() => setExpandedContactId(isExpanded ? null : contact.resourceName)}
                          className={`flex items-center gap-3.5 min-w-0 flex-1 text-left rounded-xl p-1 -ml-1 transition-colors ${
                            isNight ? 'hover:bg-slate-800' : 'hover:bg-slate-50'
                          }`}
                        >
                          <ContactAvatar
                            name={contact.displayName}
                            photoUrl={contact.photoUrl}
                            size="md"
                          />
                          <div className="min-w-0 flex-1">
                            <p
                              className={`text-sm sm:text-base font-semibold truncate ${
                                isNight ? 'text-white' : 'text-slate-900'
                              }`}
                            >
                              {contact.displayName}
                            </p>
                            <p
                              className={`text-xs truncate mt-0.5 tabular-nums ${
                                isNight ? 'text-slate-300' : 'text-slate-500'
                              }`}
                            >
                              <span>{primaryPhone.label}</span>
                              <span aria-hidden="true"> · </span>
                              <span className="font-mono">{primaryPhone.value}</span>
                              <span aria-hidden="true"> · </span>
                              <span>{getContactSourceLabel(contact.source)}</span>
                              {contact.phones.length > 1 && (
                                <>
                                  <span aria-hidden="true"> · </span>
                                  <span
                                    className={`font-medium ${
                                      isNight ? 'text-emerald-400' : 'text-emerald-700'
                                    }`}
                                  >
                                    +{contact.phones.length - 1} más
                                  </span>
                                </>
                              )}
                            </p>
                          </div>
                        </button>

                        <div className="flex items-center gap-1 shrink-0">
                          <button
                            type="button"
                            onClick={() => handleToggleFavorite(contact.resourceName)}
                            aria-label={
                              isFav
                                ? `Quitar a ${contact.displayName} de favoritos`
                                : `Añadir a ${contact.displayName} a favoritos`
                            }
                            aria-pressed={isFav}
                            className="min-h-[44px] min-w-[44px] flex items-center justify-center rounded-xl text-slate-400 hover:text-amber-500 hover:bg-slate-50 transition-colors"
                          >
                            <Star
                              className={`h-4 w-4 ${
                                isFav ? 'fill-amber-400 text-amber-400' : ''
                              }`}
                            />
                          </button>

                          <button
                            type="button"
                            onClick={() => executePhoneCall(contact, primaryPhone, false)}
                            aria-label={`${getCallActionLabel(preferredCallApp)} a ${contact.displayName}`}
                            className="min-h-[44px] min-w-[44px] flex items-center justify-center rounded-xl bg-emerald-50 text-emerald-700 hover:bg-emerald-600 hover:text-white transition-colors"
                          >
                            <CallAppIcon className="h-4 w-4" />
                          </button>
                        </div>
                      </div>

                      {isExpanded && (
                        <div className="mt-2 ml-14 space-y-2 pb-1">
                          {contact.phones.map((phone) => (
                            <div
                              key={phone.canonicalValue}
                              className="flex flex-wrap items-center gap-2"
                            >
                              <button
                                type="button"
                                onClick={() => executePhoneCall(contact, phone, false, 'phone')}
                                className="inline-flex items-center gap-1.5 min-h-[40px] px-3 py-1.5 rounded-xl bg-emerald-50 hover:bg-emerald-600 hover:text-white text-emerald-800 text-xs font-medium transition-colors"
                              >
                                <Phone className="h-3.5 w-3.5" />
                                <span>{phone.label}</span>
                                <span className="font-mono tabular-nums">{phone.value}</span>
                              </button>
                              <button
                                type="button"
                                onClick={() => executePhoneCall(contact, phone, false, 'whatsapp')}
                                className="inline-flex items-center gap-1.5 min-h-[40px] px-3 py-1.5 rounded-xl bg-slate-100 hover:bg-slate-900 hover:text-white text-slate-700 text-xs font-medium transition-colors"
                              >
                                <MessageCircle className="h-3.5 w-3.5" />
                                <span>WhatsApp</span>
                              </button>
                              <button
                                type="button"
                                onClick={() => executePhoneCall(contact, phone, false, 'sms')}
                                className="inline-flex items-center gap-1.5 min-h-[40px] px-3 py-1.5 rounded-xl bg-slate-100 hover:bg-slate-900 hover:text-white text-slate-700 text-xs font-medium transition-colors"
                              >
                                <MessageSquare className="h-3.5 w-3.5" />
                                <span>SMS</span>
                              </button>
                            </div>
                          ))}

                          {isLocal && (
                            <button
                              type="button"
                              onClick={() => onRemoveLocalContact(contact.resourceName)}
                              className="inline-flex items-center gap-1 text-xs font-medium text-red-600 hover:text-red-700 min-h-[36px]"
                            >
                              <Trash2 className="h-3.5 w-3.5" />
                              <span>Quitar de este dispositivo</span>
                            </button>
                          )}
                        </div>
                      )}
                    </li>
                  );
                })}
              </ul>
            )}
          </section>
        </div>
      </main>

      {/* Mobile Bottom Tab Bar (solo en vertical móvil) */}
      <nav
        aria-label="Navegación principal"
        className={`${isPortrait ? 'block' : 'hidden'} safe-area-bottom-nav fixed bottom-0 left-0 right-0 z-40 backdrop-blur-md border-t transition-colors ${
          isNight
            ? 'bg-slate-900/95 border-slate-700'
            : 'bg-white/95 border-slate-200'
        }`}
      >
        <div className="grid grid-cols-3 h-16">
          <button
            type="button"
            onClick={() => {
              setMobileTab('dialer');
              window.setTimeout(() => {
                document.getElementById('marcador')?.scrollIntoView({ behavior: 'smooth', block: 'start' });
              }, 30);
            }}
            className={`flex flex-col items-center justify-center gap-1 text-[11px] font-medium transition-colors ${
              mobileTab === 'dialer'
                ? isNight
                  ? 'text-emerald-400'
                  : 'text-emerald-700'
                : isNight
                ? 'text-slate-400'
                : 'text-slate-500'
            }`}
          >
            <Phone className="h-5 w-5" />
            <span>Voz</span>
          </button>
          <button
            type="button"
            onClick={() => {
              setMobileTab('agenda');
              window.setTimeout(() => {
                document.getElementById('agenda')?.scrollIntoView({ behavior: 'smooth', block: 'start' });
              }, 30);
            }}
            className={`flex flex-col items-center justify-center gap-1 text-[11px] font-medium transition-colors ${
              mobileTab === 'agenda'
                ? isNight
                  ? 'text-emerald-400'
                  : 'text-emerald-700'
                : isNight
                ? 'text-slate-400'
                : 'text-slate-500'
            }`}
          >
            <BookUser className="h-5 w-5" />
            <span>Agenda</span>
          </button>
          <button
            type="button"
            onClick={() => setMobileTab('recents')}
            className={`flex flex-col items-center justify-center gap-1 text-[11px] font-medium transition-colors ${
              mobileTab === 'recents'
                ? isNight
                  ? 'text-emerald-400'
                  : 'text-emerald-700'
                : isNight
                ? 'text-slate-400'
                : 'text-slate-500'
            }`}
          >
            <Clock className="h-5 w-5" />
            <span>Recientes</span>
          </button>
        </div>
      </nav>

      <ContactsSourcesModal
        isOpen={showSourcesModal}
        onClose={() => setShowSourcesModal(false)}
        isGoogleConnected={!!accessToken}
        googleContactsCount={googleContacts.length}
        localContactsCount={localContacts.length}
        preferredCallApp={preferredCallApp}
        onChangePreferredCallApp={onChangePreferredCallApp}
        onConnectGoogle={() => {
          setShowSourcesModal(false);
          onConnectGoogle();
        }}
        onSyncGoogle={() => {
          setShowSourcesModal(false);
          loadContacts();
        }}
        onImportLocalContacts={onImportLocalContacts}
        onClearLocalContacts={onClearLocalContacts}
      />
    </div>
  );
}
