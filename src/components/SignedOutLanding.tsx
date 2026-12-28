import { AlertCircle, BookUser, FileUp, Mic, PhoneCall, Settings } from 'lucide-react';
import { PWAInstallButton } from './PWAInstallButton';

interface SignedOutLandingProps {
  onSignIn: () => void;
  onOpenOtherAgenda: () => void;
  onOpenSettings: () => void;
  isSigningIn: boolean;
  notice: string | null;
  localContactsCount: number;
  onOpenSavedLocalAgenda: () => void;
}

export function SignedOutLanding({
  onSignIn,
  onOpenOtherAgenda,
  onOpenSettings,
  isSigningIn,
  notice,
  localContactsCount,
  onOpenSavedLocalAgenda,
}: SignedOutLandingProps) {
  return (
    <div className="min-h-screen safe-area-shell bg-[#F6F7F8] text-slate-900 flex flex-col">
      <header className="w-full border-b border-slate-200 bg-white">
        <div className="max-w-6xl mx-auto px-4 sm:px-6 h-16 flex items-center justify-between gap-8">
          <div className="flex items-center gap-2.5 shrink-0">
            <img
              src="/pwa-192x192.png"
              alt="Llamada por voz"
              className="h-9 w-9 rounded-xl object-cover shrink-0 border border-slate-200"
            />
            <span className="text-lg font-bold tracking-tight text-slate-900 whitespace-nowrap">
              Llamada por voz
            </span>
          </div>
          <nav className="hidden md:flex items-center gap-6 text-sm font-medium text-slate-600">
            <a href="#como-funciona" className="hover:text-slate-900 transition-colors whitespace-nowrap shrink-0">
              Cómo funciona
            </a>
            <a href="#privacidad" className="hover:text-slate-900 transition-colors whitespace-nowrap shrink-0">
              Privacidad
            </a>
          </nav>
          <div className="shrink-0">
            <button
              type="button"
              onClick={onSignIn}
              disabled={isSigningIn}
              className="px-4 py-2 min-h-[44px] text-sm font-semibold text-white bg-emerald-600 rounded-xl hover:bg-emerald-700 transition-colors whitespace-nowrap shrink-0 disabled:opacity-60"
            >
              {isSigningIn ? 'Conectando...' : 'Conectar Google'}
            </button>
          </div>
        </div>
      </header>

      <main className="flex-1 flex items-center">
        <div className="max-w-6xl mx-auto w-full px-4 sm:px-6 py-10 sm:py-16 grid grid-cols-1 lg:grid-cols-12 gap-10 lg:gap-12 items-center">
          <section className="lg:col-span-7 space-y-6">
            <div className="flex flex-wrap items-center gap-2 text-sm font-medium text-emerald-700">
              <span>Google Contacts</span>
              <span aria-hidden="true">·</span>
              <span>Archivo .vcf</span>
              <span aria-hidden="true">·</span>
              <span>Teléfono / WhatsApp / SMS</span>
            </div>

            <h1 className="text-3xl sm:text-5xl font-bold tracking-tight text-slate-900 leading-[1.12] [text-wrap:balance]">
              Pulsa el icono, di el nombre y realiza la llamada al instante.
            </h1>

            <p className="text-base sm:text-lg text-slate-600 leading-relaxed max-w-2xl">
              Conecta tu agenda de Google Contacts o utiliza cualquier otra aplicación de contactos (archivo .vcf de Samsung, iCloud, Outlook o la agenda del móvil) para llamar por voz mediante Teléfono, WhatsApp o SMS.
            </p>

            {notice && (
              <div
                role="alert"
                className="flex items-start gap-3 p-4 rounded-xl bg-amber-50 border border-amber-200 text-amber-900 text-sm"
              >
                <AlertCircle className="h-5 w-5 shrink-0 text-amber-700 mt-0.5" />
                <span>{notice}</span>
              </div>
            )}

            <div className="pt-2 space-y-3">
              <div className="flex flex-col sm:flex-row sm:flex-wrap sm:items-center gap-3">
                <button
                  type="button"
                  onClick={onSignIn}
                  disabled={isSigningIn}
                  className="gsi-material-button"
                >
                  <div className="gsi-material-button-content-wrapper">
                    <div className="gsi-material-button-icon">
                      <svg
                        version="1.1"
                        xmlns="http://www.w3.org/2000/svg"
                        viewBox="0 0 48 48"
                        style={{ display: 'block' }}
                      >
                        <path
                          fill="#EA4335"
                          d="M24 9.5c3.54 0 6.71 1.22 9.21 3.6l6.85-6.85C35.9 2.38 30.47 0 24 0 14.62 0 6.51 5.38 2.56 13.22l7.98 6.19C12.43 13.72 17.74 9.5 24 9.5z"
                        />
                        <path
                          fill="#4285F4"
                          d="M46.98 24.55c0-1.57-.15-3.09-.38-4.55H24v9.02h12.94c-.58 2.96-2.26 5.48-4.78 7.18l7.73 6c4.51-4.18 7.09-10.36 7.09-17.65z"
                        />
                        <path
                          fill="#FBBC05"
                          d="M10.53 28.59c-.48-1.45-.76-2.99-.76-4.59s.27-3.14.76-4.59l-7.98-6.19C.92 16.46 0 20.12 0 24c0 3.88.92 7.54 2.56 10.78l7.97-6.19z"
                        />
                        <path
                          fill="#34A853"
                          d="M24 48c6.48 0 11.93-2.13 15.89-5.81l-7.73-6c-2.15 1.45-4.92 2.3-8.16 2.3-6.26 0-11.57-4.22-13.47-9.91l-7.98 6.19C6.51 42.62 14.62 48 24 48z"
                        />
                        <path fill="none" d="M0 0h48v48H0z" />
                      </svg>
                    </div>
                    <span className="gsi-material-button-contents">
                      {isSigningIn ? 'Iniciando sesión...' : 'Sign in with Google'}
                    </span>
                  </div>
                </button>

                <button
                  type="button"
                  onClick={onOpenOtherAgenda}
                  className="inline-flex items-center justify-center gap-2 min-h-[48px] px-5 py-2.5 rounded-xl bg-white border border-slate-300 text-slate-900 text-sm font-semibold hover:bg-slate-50 transition-colors whitespace-nowrap shrink-0"
                >
                  <FileUp className="h-4 w-4 text-emerald-600" />
                  <span>Otra agenda (.vcf / móvil)</span>
                </button>

                <PWAInstallButton variant="primary" />

                <button
                  type="button"
                  onClick={onOpenSettings}
                  className="inline-flex items-center justify-center gap-2 min-h-[48px] px-4 py-2.5 rounded-xl bg-white border border-slate-200 text-slate-700 text-sm font-semibold hover:bg-slate-50 transition-colors whitespace-nowrap shrink-0"
                >
                  <Settings className="h-4 w-4 text-slate-600" />
                  <span>Ajustes</span>
                </button>
              </div>

              <div className="flex flex-wrap items-center gap-3 text-xs text-slate-500">
                <span>Permiso de solo lectura sobre tus contactos de Google o importación local.</span>
                {localContactsCount > 0 && (
                  <button
                    type="button"
                    onClick={onOpenSavedLocalAgenda}
                    className="font-semibold text-emerald-700 hover:underline whitespace-nowrap"
                  >
                    Abrir agenda guardada ({localContactsCount})
                  </button>
                )}
              </div>
            </div>
          </section>

          <section
            id="como-funciona"
            className="lg:col-span-5 bg-white border border-slate-200 rounded-2xl p-6 sm:p-8 space-y-6"
          >
            <h2 className="text-lg font-semibold text-slate-900">
              Cómo funciona en tres pasos
            </h2>

            <div className="space-y-5">
              <div className="flex items-start gap-4">
                <div className="h-11 w-11 shrink-0 rounded-xl bg-slate-100 border border-slate-200 flex items-center justify-center text-slate-700">
                  <BookUser className="h-5 w-5" />
                </div>
                <div>
                  <h3 className="text-sm font-semibold text-slate-900">
                    01. Conecta tu agenda favorita
                  </h3>
                  <p className="text-sm text-slate-600 mt-1 leading-relaxed">
                    Usa Google Contacts, importa un archivo .vcf de cualquier app (Samsung, iCloud, Outlook), selecciona contactos del móvil o añádelos manualmente.
                  </p>
                </div>
              </div>

              <div className="border-t border-slate-100 pt-5 flex items-start gap-4">
                <div className="h-11 w-11 shrink-0 rounded-xl bg-emerald-50 border border-emerald-200 flex items-center justify-center text-emerald-700">
                  <Mic className="h-5 w-5" />
                </div>
                <div>
                  <h3 className="text-sm font-semibold text-slate-900">
                    02. Pulsa el icono y nombra a la persona
                  </h3>
                  <p className="text-sm text-slate-600 mt-1 leading-relaxed">
                    Di directamente un nombre como «María García» o una orden como «Llamar a Carlos».
                  </p>
                </div>
              </div>

              <div className="border-t border-slate-100 pt-5 flex items-start gap-4">
                <div className="h-11 w-11 shrink-0 rounded-xl bg-slate-100 border border-slate-200 flex items-center justify-center text-slate-700">
                  <PhoneCall className="h-5 w-5" />
                </div>
                <div>
                  <h3 className="text-sm font-semibold text-slate-900">
                    03. Llama con la app que prefieras
                  </h3>
                  <p className="text-sm text-slate-600 mt-1 leading-relaxed">
                    Elige si quieres lanzar la acción en Teléfono, WhatsApp o SMS en cuanto se reconozca el contacto.
                  </p>
                </div>
              </div>
            </div>

            <div id="privacidad" className="border-t border-slate-200 pt-4 text-xs text-slate-500 leading-relaxed">
              Tus contactos nunca se envían a servidores externos ni se modifican. Los contactos importados se guardan únicamente en tu dispositivo.
            </div>
          </section>
        </div>
      </main>
    </div>
  );
}
