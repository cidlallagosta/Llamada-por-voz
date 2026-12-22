import { useState } from 'react';
import {
  Check,
  Copy,
  Download,
  ExternalLink,
  FolderArchive,
  Share,
  Smartphone,
  X,
} from 'lucide-react';
import { usePWAInstall } from '../hooks/usePWAInstall';
import { downloadAndroidProjectZip } from '../utils/androidProjectZip';

interface PWAInstallButtonProps {
  variant?: 'primary' | 'secondary';
}

export function PWAInstallButton({ variant = 'secondary' }: PWAInstallButtonProps) {
  const { isInstallable, isInstalled, isIOS, isInIframe, install } = usePWAInstall();
  const [showGuide, setShowGuide] = useState(false);
  const [copied, setCopied] = useState(false);

  if (isInstalled) {
    return null;
  }

  const handlePress = async () => {
    if (isInstallable) {
      const accepted = await install();
      if (accepted) return;
    }
    setShowGuide(true);
  };

  const handleCopyUrl = async () => {
    try {
      await navigator.clipboard.writeText(window.location.origin);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 2000);
    } catch {
      // Ignore clipboard failure
    }
  };

  const buttonClasses =
    variant === 'primary'
      ? 'inline-flex items-center justify-center gap-2 min-h-[48px] px-5 py-2.5 rounded-xl bg-slate-900 text-white text-sm font-semibold hover:bg-slate-800 transition-colors whitespace-nowrap shrink-0'
      : 'inline-flex items-center justify-center gap-1.5 min-h-[44px] px-3 py-2 rounded-xl bg-white border border-slate-200 text-slate-700 text-xs font-medium hover:bg-slate-50 transition-colors whitespace-nowrap shrink-0';

  return (
    <>
      <button type="button" onClick={handlePress} className={buttonClasses}>
        <Download className="h-4 w-4 text-emerald-600" />
        <span>Instalar / Android</span>
      </button>

      {showGuide && (
        <div
          role="dialog"
          aria-modal="true"
          aria-labelledby="pwa-install-title"
          className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-slate-900/50 backdrop-blur-sm p-4"
        >
          <div className="w-full max-w-md max-h-[90vh] overflow-y-auto rounded-3xl bg-white border border-slate-200 p-6 shadow-xl space-y-5 text-left">
            <div className="flex items-start justify-between gap-4">
              <div className="flex items-center gap-3">
                <img
                  src="/pwa-192x192.png"
                  alt="Icono de Llamada por voz"
                  className="h-12 w-12 rounded-2xl shrink-0 border border-slate-200"
                />
                <div>
                  <h3 id="pwa-install-title" className="text-lg font-bold text-slate-900">
                    Usar en tu móvil Android
                  </h3>
                  <p className="text-xs text-slate-500">
                    Acceso directo web o proyecto nativo Kotlin
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setShowGuide(false)}
                aria-label="Cerrar ventana"
                className="min-h-[44px] min-w-[44px] -mr-2 -mt-2 flex items-center justify-center rounded-xl text-slate-400 hover:text-slate-700 hover:bg-slate-100"
              >
                <X className="h-5 w-5" />
              </button>
            </div>

            <div className="p-4 rounded-2xl bg-emerald-50 border border-emerald-200 space-y-2.5 text-xs text-emerald-950">
              <p className="font-semibold text-sm text-emerald-900">
                Opción 1: Proyecto nativo Android (para generar APK)
              </p>
              <p className="text-emerald-900 leading-relaxed">
                Descarga el código fuente completo en Kotlin con acceso a todas las agendas del móvil (Google, Samsung, etc.), reconocimiento de voz al abrir y selector de app de llamada o contactos. Ábrelo en <strong>Android Studio</strong> y pulsa <strong>Build → Generate APKs</strong>.
              </p>
              <button
                type="button"
                onClick={() => {
                  void downloadAndroidProjectZip();
                }}
                className="inline-flex items-center gap-2 min-h-[44px] px-4 py-2 rounded-xl bg-emerald-600 text-white text-xs font-semibold hover:bg-emerald-700 transition-colors"
              >
                <FolderArchive className="h-4 w-4" />
                <span>Descargar proyecto Android (.zip)</span>
              </button>
            </div>

            <div className="p-3.5 rounded-2xl bg-slate-50 border border-slate-200 space-y-2.5 text-xs text-slate-700">
              <p className="font-semibold text-slate-900">
                Opción 2: Usar la versión web en el móvil
              </p>
              <p>
                {isInIframe
                  ? 'Abre Llamada por voz fuera de la vista previa y añade el acceso directo en Chrome o Safari:'
                  : 'Copia o abre este enlace en Chrome (Android) o Safari (iPhone):'}
              </p>
              <div className="flex flex-wrap gap-2">
                {isInIframe && (
                  <a
                    href={window.location.origin}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="inline-flex items-center gap-1.5 min-h-[40px] px-3.5 py-2 rounded-xl bg-slate-900 text-white font-semibold hover:bg-slate-800 transition-colors"
                  >
                    <ExternalLink className="h-3.5 w-3.5" />
                    <span>Abrir en pestaña nueva</span>
                  </a>
                )}
                <button
                  type="button"
                  onClick={handleCopyUrl}
                  className="inline-flex items-center gap-1.5 min-h-[40px] px-3.5 py-2 rounded-xl bg-white border border-slate-200 text-slate-700 font-semibold hover:bg-slate-100 transition-colors"
                >
                  {copied ? (
                    <>
                      <Check className="h-3.5 w-3.5 text-emerald-600" />
                      <span>Enlace copiado</span>
                    </>
                  ) : (
                    <>
                      <Copy className="h-3.5 w-3.5" />
                      <span>Copiar enlace</span>
                    </>
                  )}
                </button>
              </div>
            </div>

            {isIOS ? (
              <p className="text-xs text-slate-600 leading-relaxed">
                En Safari pulsa <strong className="inline-flex items-center gap-1 text-slate-900"><Share className="h-3.5 w-3.5" /> Compartir</strong> y luego <strong className="text-slate-900">Añadir a pantalla de inicio</strong>.
              </p>
            ) : (
              <p className="text-xs text-slate-600 leading-relaxed">
                En Chrome Android abre el enlace fuera de AI Studio y pulsa el menú <Smartphone className="inline h-3.5 w-3.5 text-slate-500" /> → <strong className="text-slate-900">Añadir a pantalla de inicio</strong>.
              </p>
            )}

            <button
              type="button"
              onClick={() => setShowGuide(false)}
              className="w-full min-h-[44px] rounded-xl bg-slate-900 text-white text-sm font-semibold hover:bg-slate-800 transition-colors"
            >
              Entendido
            </button>
          </div>
        </div>
      )}
    </>
  );
}
