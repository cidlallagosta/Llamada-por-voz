import { useEffect, useState } from 'react';
import {
  Bug,
  Check,
  Copy,
  Download,
  ExternalLink,
  MessageSquarePlus,
  Monitor,
  RefreshCw,
  RotateCw,
  Send,
  Trash2,
  X,
} from 'lucide-react';
import {
  APP_VERSION,
  AppSettings,
  buildDiagnosticReportMarkdown,
  buildFeedbackReport,
  buildGithubIssueUrl,
  checkForServiceWorkerUpdate,
  checkGithubLatestRelease,
  clearErrorLogs,
  DEFAULT_GITHUB_REPO,
  DiagnosticErrorLog,
  downloadDiagnosticsJson,
  FeedbackReportPackage,
  getDeviceModelSummary,
  GithubReleaseInfo,
  loadAppSettings,
  loadErrorLogs,
  markLogsAsSent,
  normalizeGithubRepo,
  recordErrorLog,
  saveAppSettings,
  ScreenOrientationMode,
  sendAutoFixReportToServer,
} from '../services/diagnostics';
import { applyScreenOrientation } from '../utils/screenOrientation';

interface SettingsModalProps {
  isOpen: boolean;
  onClose: () => void;
  onSettingsChanged?: (settings: AppSettings) => void;
}

export function SettingsModal({
  isOpen,
  onClose,
  onSettingsChanged,
}: SettingsModalProps) {
  const [settings, setSettings] = useState<AppSettings>(() => loadAppSettings());
  const [logs, setLogs] = useState<DiagnosticErrorLog[]>(() => loadErrorLogs());
  const [repoDraft, setRepoDraft] = useState(settings.githubRepo);
  const [repoError, setRepoError] = useState<string | null>(null);

  const [isCheckingUpdate, setIsCheckingUpdate] = useState(false);
  const [updateNotice, setUpdateNotice] = useState<{
    status: 'updated' | 'up-to-date' | 'unsupported' | 'error';
    message: string;
  } | null>(null);
  const [releaseInfo, setReleaseInfo] = useState<GithubReleaseInfo | null>(null);
  const [copiedReport, setCopiedReport] = useState(false);

  const [showFeedbackDialog, setShowFeedbackDialog] = useState(false);
  const [feedbackText, setFeedbackText] = useState('');
  const [generatedReport, setGeneratedReport] = useState<FeedbackReportPackage | null>(null);
  const [isSendingAutoFix, setIsSendingAutoFix] = useState(false);
  const [autoFixNotice, setAutoFixNotice] = useState<{ ok: boolean; message: string; issueUrl?: string | null } | null>(null);
  const [copiedAiPrompt, setCopiedAiPrompt] = useState(false);

  useEffect(() => {
    if (isOpen) {
      const current = loadAppSettings();
      setSettings(current);
      setRepoDraft(current.githubRepo);
      setLogs(loadErrorLogs());
      setRepoError(null);
    } else {
      setShowFeedbackDialog(false);
      setGeneratedReport(null);
      setFeedbackText('');
      setCopiedAiPrompt(false);
    }
  }, [isOpen]);

  if (!isOpen) return null;

  const updateSetting = <K extends keyof AppSettings>(key: K, value: AppSettings[K]) => {
    const next = { ...settings, [key]: value };
    setSettings(next);
    saveAppSettings(next);
    onSettingsChanged?.(next);
  };

  const handleSaveRepo = () => {
    const trimmed = repoDraft.trim();
    if (!trimmed) {
      setRepoError(null);
      updateSetting('githubRepo', '');
      return;
    }
    const normalized = normalizeGithubRepo(trimmed);
    if (!normalized) {
      setRepoError('Formato no válido. Usa usuario/repositorio (ej. miusuario/llamada-por-voz).');
      return;
    }
    setRepoError(null);
    setRepoDraft(normalized);
    updateSetting('githubRepo', normalized);
  };

  const handleCheckUpdates = async () => {
    setIsCheckingUpdate(true);
    setUpdateNotice(null);
    setReleaseInfo(null);
    const [swResult, ghRelease] = await Promise.all([
      checkForServiceWorkerUpdate(),
      checkGithubLatestRelease(repoDraft || settings.githubRepo || DEFAULT_GITHUB_REPO),
    ]);
    setUpdateNotice(swResult);
    setReleaseInfo(ghRelease);
    updateSetting('lastUpdateCheckAt', Date.now());
    setLogs(loadErrorLogs());
    setIsCheckingUpdate(false);
  };

  const handleCopyReport = async () => {
    const markdown = buildDiagnosticReportMarkdown(logs);
    try {
      await navigator.clipboard.writeText(markdown);
      setCopiedReport(true);
      window.setTimeout(() => setCopiedReport(false), 2500);
    } catch {
      // Ignore clipboard failure
    }
  };

  const handleOpenFeedbackDialog = () => {
    setLogs(loadErrorLogs());
    setFeedbackText('');
    setGeneratedReport(null);
    setAutoFixNotice(null);
    setCopiedAiPrompt(false);
    setShowFeedbackDialog(true);
  };

  const handleSubmitFeedback = async () => {
    const currentLogs = loadErrorLogs();
    const cleanedText = feedbackText.trim();
    const report = buildFeedbackReport(
      cleanedText,
      currentLogs,
      repoDraft || settings.githubRepo || DEFAULT_GITHUB_REPO
    );
    if (cleanedText) {
      const updated = recordErrorLog(
        'manual',
        cleanedText,
        undefined,
        `Dispositivo: ${report.deviceModel}`
      );
      setLogs(updated);
    }
    setGeneratedReport(report);
    setCopiedAiPrompt(false);
    setAutoFixNotice(null);

    if (settings.autoSendEnabled) {
      setIsSendingAutoFix(true);
      const serverResult = await sendAutoFixReportToServer(report.title, report.bodyMarkdown);
      setIsSendingAutoFix(false);
      setAutoFixNotice({
        ok: serverResult.ok,
        message: serverResult.message,
        issueUrl: serverResult.issueUrl,
      });
      if (serverResult.ok) {
        setLogs(markLogsAsSent());
      }
    }
  };

  const handleCopyAiPrompt = async () => {
    if (!generatedReport) return;
    try {
      await navigator.clipboard.writeText(generatedReport.aiPromptText);
      setCopiedAiPrompt(true);
      window.setTimeout(() => setCopiedAiPrompt(false), 2500);
    } catch {
      // Ignore clipboard failure
    }
  };

  const githubIssueUrl = buildGithubIssueUrl(settings.githubRepo, logs);
  const unsentCount = logs.filter((l) => !l.sentToGitHub).length;

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="settings-modal-title"
      className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-slate-900/50 backdrop-blur-sm p-4"
    >
      <div className="w-full max-w-lg max-h-[92vh] overflow-y-auto rounded-3xl bg-white border border-slate-200 p-6 shadow-xl space-y-6 text-left">
        {/* Header with new App Icon */}
        <div className="flex items-start justify-between gap-4">
          <div className="flex items-center gap-3">
            <img
              src="/pwa-192x192.png"
              alt="Icono de Llamada por voz"
              className="h-12 w-12 rounded-2xl shrink-0 border border-slate-200 object-cover"
            />
            <div>
              <h2 id="settings-modal-title" className="text-lg font-bold text-slate-900">
                Ajustes
              </h2>
              <p className="text-xs text-slate-500 tabular-nums">
                Llamada por voz · Versión {APP_VERSION}
              </p>
            </div>
          </div>

          <button
            type="button"
            onClick={onClose}
            aria-label="Cerrar ajustes"
            className="min-h-[44px] min-w-[44px] -mr-2 -mt-2 flex items-center justify-center rounded-xl text-slate-400 hover:text-slate-700 hover:bg-slate-100"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        {/* Quick Action: Report Bug or Improvement */}
        <section className="space-y-2">
          <button
            type="button"
            onClick={handleOpenFeedbackDialog}
            className="w-full inline-flex items-center justify-center gap-2 min-h-[48px] px-4 py-2.5 rounded-2xl bg-slate-900 text-white text-sm font-semibold hover:bg-slate-800 transition-colors"
          >
            <MessageSquarePlus className="h-4 w-4 text-emerald-400" />
            <span>Reportar fallo o mejora</span>
          </button>
          <p className="text-[11px] text-slate-500 text-center">
            Recopila automáticamente versión, modelo de dispositivo y últimos errores internos (sin servidores externos).
          </p>
        </section>

        {/* Screen Orientation Mode Section */}
        <section className="space-y-3 border-t border-slate-100 pt-5">
          <div>
            <h3 className="text-sm font-semibold text-slate-900">
              Modo de pantalla y orientación
            </h3>
            <p className="text-xs text-slate-500 mt-0.5">
              Elige horizontal fijo para la pantalla del coche o rotación automática para móvil.
            </p>
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
            {(
              [
                {
                  id: 'coche' as ScreenOrientationMode,
                  label: 'Coche',
                  desc: 'Horizontal fijo (1280×720)',
                  Icon: Monitor,
                },
                {
                  id: 'auto' as ScreenOrientationMode,
                  label: 'Auto',
                  desc: 'Rotación automática móvil',
                  Icon: RotateCw,
                },
              ]
            ).map(({ id, label, desc, Icon }) => {
              const active = settings.screenMode === id;
              return (
                <button
                  key={id}
                  type="button"
                  aria-pressed={active}
                  onClick={() => {
                    updateSetting('screenMode', id);
                    void applyScreenOrientation(id);
                  }}
                  className={`flex items-center gap-3 p-3.5 rounded-2xl border text-left transition-colors min-h-[56px] ${
                    active
                      ? 'bg-emerald-50 border-emerald-500 text-emerald-950'
                      : 'bg-slate-50 border-slate-200 text-slate-800 hover:bg-slate-100'
                  }`}
                >
                  <span
                    className={`h-9 w-9 rounded-xl flex items-center justify-center shrink-0 ${
                      active ? 'bg-emerald-600 text-white' : 'bg-white border border-slate-200 text-slate-600'
                    }`}
                  >
                    <Icon className="h-4 w-4" />
                  </span>
                  <div className="min-w-0">
                    <p className="text-sm font-bold leading-tight">{label}</p>
                    <p className="text-[11px] text-slate-500 leading-tight mt-0.5">{desc}</p>
                  </div>
                </button>
              );
            })}
          </div>
        </section>

        {/* Updates Section */}
        <section className="space-y-3 border-t border-slate-100 pt-5">
          <h3 className="text-sm font-semibold text-slate-900">Actualizaciones</h3>

          <label className="flex items-center justify-between gap-4 p-3.5 rounded-2xl bg-slate-50 border border-slate-200 cursor-pointer">
            <div className="min-w-0">
              <p className="text-sm font-medium text-slate-900">
                Recibir actualizaciones automáticas
              </p>
              <p className="text-xs text-slate-500 mt-0.5">
                Comprueba y aplica nuevas versiones al abrir la aplicación
              </p>
            </div>
            <input
              type="checkbox"
              checked={settings.autoCheckUpdates}
              onChange={(e) => updateSetting('autoCheckUpdates', e.target.checked)}
              className="h-5 w-5 rounded border-slate-300 text-emerald-600 focus:ring-emerald-600 shrink-0"
            />
          </label>

          <div className="flex flex-wrap items-center justify-between gap-3">
            <button
              type="button"
              onClick={handleCheckUpdates}
              disabled={isCheckingUpdate}
              className="inline-flex items-center gap-2 min-h-[44px] px-4 py-2 rounded-xl bg-emerald-600 text-white text-xs font-semibold hover:bg-emerald-700 transition-colors disabled:opacity-60"
            >
              <RefreshCw className={`h-4 w-4 ${isCheckingUpdate ? 'animate-spin' : ''}`} />
              <span>
                {isCheckingUpdate ? 'Comprobando...' : 'Buscar actualizaciones ahora'}
              </span>
            </button>

            {settings.lastUpdateCheckAt && (
              <span className="text-xs text-slate-500 tabular-nums">
                Última comprobación:{' '}
                {new Intl.DateTimeFormat('es-ES', {
                  hour: '2-digit',
                  minute: '2-digit',
                  day: '2-digit',
                  month: 'short',
                }).format(new Date(settings.lastUpdateCheckAt))}
              </span>
            )}
          </div>

          {updateNotice && (
            <p
              role="status"
              className={`px-3.5 py-2.5 rounded-xl text-xs font-medium ${
                updateNotice.status === 'error'
                  ? 'bg-red-50 border border-red-200 text-red-900'
                  : 'bg-emerald-50 border border-emerald-200 text-emerald-900'
              }`}
            >
              {updateNotice.message}
            </p>
          )}

          {releaseInfo && (
            <div className="px-3.5 py-3 rounded-xl bg-slate-50 border border-slate-200 text-xs text-slate-800 space-y-2">
              <p className="font-medium">{releaseInfo.message}</p>
              <div className="flex flex-wrap gap-2">
                {releaseInfo.apkUrl && (
                  <a
                    href={releaseInfo.apkUrl}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="inline-flex items-center gap-1.5 min-h-[38px] px-3 py-1.5 rounded-lg bg-emerald-600 text-white font-semibold hover:bg-emerald-700"
                  >
                    <Download className="h-3.5 w-3.5" />
                    <span>Descargar APK ({releaseInfo.tagName})</span>
                  </a>
                )}
                {releaseInfo.htmlUrl && (
                  <a
                    href={releaseInfo.htmlUrl}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="inline-flex items-center gap-1.5 min-h-[38px] px-3 py-1.5 rounded-lg bg-white border border-slate-200 text-slate-700 font-semibold hover:bg-slate-100"
                  >
                    <ExternalLink className="h-3.5 w-3.5" />
                    <span>Ver Release en GitHub</span>
                  </a>
                )}
              </div>
            </div>
          )}
        </section>

        {/* Diagnostics & GitHub Reporting Section */}
        <section className="space-y-3 border-t border-slate-100 pt-5">
          <div className="flex items-center justify-between gap-2">
            <h3 className="text-sm font-semibold text-slate-900">
              Recopilación de fallos y errores
            </h3>
            <span className="text-xs text-slate-500 tabular-nums">
              {logs.length} {logs.length === 1 ? 'registro' : 'registros'}
              {unsentCount > 0 ? ` · ${unsentCount} sin enviar` : ''}
            </span>
          </div>

          <label className="flex items-center justify-between gap-4 p-3.5 rounded-2xl bg-slate-50 border border-slate-200 cursor-pointer">
            <div className="min-w-0">
              <p className="text-sm font-medium text-slate-900">
                Recopilar errores automáticamente
              </p>
              <p className="text-xs text-slate-500 mt-0.5">
                Guarda fallos técnicos en este dispositivo para poder corregirlos
              </p>
            </div>
            <input
              type="checkbox"
              checked={settings.errorCollectionEnabled}
              onChange={(e) => updateSetting('errorCollectionEnabled', e.target.checked)}
              className="h-5 w-5 rounded border-slate-300 text-emerald-600 focus:ring-emerald-600 shrink-0"
            />
          </label>

          <label className="flex items-center justify-between gap-4 p-3.5 rounded-2xl bg-slate-50 border border-slate-200 cursor-pointer">
            <div className="min-w-0">
              <p className="text-sm font-medium text-slate-900">
                Preparar envío automático al detectar un fallo
              </p>
              <p className="text-xs text-slate-500 mt-0.5">
                Muestra un aviso rápido para enviar el informe a GitHub o copiarlo aquí
              </p>
            </div>
            <input
              type="checkbox"
              checked={settings.autoSendEnabled}
              onChange={(e) => updateSetting('autoSendEnabled', e.target.checked)}
              className="h-5 w-5 rounded border-slate-300 text-emerald-600 focus:ring-emerald-600 shrink-0"
            />
          </label>

          {/* Linked GitHub Repo (no secrets/tokens) */}
          <div className="space-y-2 pt-1">
            <label
              htmlFor="github-repo-input"
              className="block text-xs font-semibold text-slate-700"
            >
              Cuenta / repositorio de GitHub vinculado
            </label>
            <div className="flex gap-2">
              <input
                id="github-repo-input"
                type="text"
                value={repoDraft}
                onChange={(e) => setRepoDraft(e.target.value)}
                onBlur={handleSaveRepo}
                placeholder="usuario/repositorio"
                className="flex-1 h-11 px-3.5 rounded-xl bg-slate-50 border border-slate-200 text-sm font-mono text-slate-900 placeholder:font-sans placeholder:text-slate-400 focus:bg-white focus:border-emerald-600 focus:outline-none"
              />
              <button
                type="button"
                onClick={handleSaveRepo}
                className="min-h-[44px] px-4 rounded-xl bg-slate-900 text-white text-xs font-semibold hover:bg-slate-800 transition-colors whitespace-nowrap"
              >
                Guardar
              </button>
            </div>
            {repoError && <p className="text-xs text-red-600">{repoError}</p>}
            <p className="text-[11px] text-slate-500 leading-relaxed">
              Por seguridad, el navegador no puede enviar datos en segundo plano a este chat ni a GitHub privado sin confirmación: usa los botones de abajo para abrir el informe en tu repositorio o copiarlo para pegarlo aquí.
            </p>
          </div>

          {/* Action Buttons */}
          <div className="flex flex-wrap gap-2 pt-1">
            {githubIssueUrl ? (
              <a
                href={githubIssueUrl}
                target="_blank"
                rel="noopener noreferrer"
                onClick={() => setLogs(markLogsAsSent())}
                className="inline-flex items-center gap-1.5 min-h-[44px] px-3.5 py-2 rounded-xl bg-slate-900 text-white text-xs font-semibold hover:bg-slate-800 transition-colors"
              >
                <ExternalLink className="h-3.5 w-3.5" />
                <span>Enviar a GitHub</span>
              </a>
            ) : (
              <span className="inline-flex items-center gap-1.5 min-h-[44px] px-3.5 py-2 rounded-xl bg-slate-100 text-slate-400 text-xs font-semibold">
                <Bug className="h-3.5 w-3.5" />
                <span>Vincula GitHub para enviar</span>
              </span>
            )}

            <button
              type="button"
              onClick={handleCopyReport}
              className="inline-flex items-center gap-1.5 min-h-[44px] px-3.5 py-2 rounded-xl bg-white border border-slate-200 text-slate-800 text-xs font-semibold hover:bg-slate-50 transition-colors"
            >
              {copiedReport ? (
                <>
                  <Check className="h-3.5 w-3.5 text-emerald-600" />
                  <span>Informe copiado</span>
                </>
              ) : (
                <>
                  <Copy className="h-3.5 w-3.5 text-emerald-600" />
                  <span>Copiar informe</span>
                </>
              )}
            </button>

            <button
              type="button"
              disabled={logs.length === 0}
              onClick={() => downloadDiagnosticsJson(logs)}
              className="inline-flex items-center gap-1.5 min-h-[44px] px-3.5 py-2 rounded-xl bg-white border border-slate-200 text-slate-700 text-xs font-semibold hover:bg-slate-50 transition-colors disabled:opacity-45"
            >
              <Download className="h-3.5 w-3.5" />
              <span>Exportar .json</span>
            </button>

            {logs.length > 0 && (
              <button
                type="button"
                onClick={() => {
                  clearErrorLogs();
                  setLogs([]);
                }}
                className="inline-flex items-center gap-1.5 min-h-[44px] px-3 py-2 rounded-xl text-red-600 hover:bg-red-50 text-xs font-semibold transition-colors"
              >
                <Trash2 className="h-3.5 w-3.5" />
                <span>Borrar</span>
              </button>
            )}
          </div>

          {/* Captured Logs List */}
          <div className="border border-slate-200 rounded-2xl overflow-hidden bg-slate-50">
            {logs.length === 0 ? (
              <p className="p-4 text-xs text-slate-500 text-center">
                No se han detectado fallos ni errores recientes.
              </p>
            ) : (
              <ul className="divide-y divide-slate-200 max-h-40 overflow-y-auto">
                {logs.slice(0, 6).map((log) => (
                  <li key={log.id} className="p-3 text-xs space-y-0.5 bg-white">
                    <div className="flex items-center justify-between gap-2 text-slate-500">
                      <span className="font-semibold text-slate-700">{log.source}</span>
                      <span className="tabular-nums">
                        {new Intl.DateTimeFormat('es-ES', {
                          hour: '2-digit',
                          minute: '2-digit',
                          day: '2-digit',
                          month: 'short',
                        }).format(new Date(log.timestamp))}
                        {log.sentToGitHub ? ' · Enviado' : ''}
                      </span>
                    </div>
                    <p className="text-slate-800 break-words">{log.message}</p>
                  </li>
                ))}
              </ul>
            )}
          </div>
        </section>

        <button
          type="button"
          onClick={onClose}
          className="w-full min-h-[44px] rounded-xl bg-slate-900 text-white text-sm font-semibold hover:bg-slate-800 transition-colors"
        >
          Listo
        </button>
      </div>

      {/* Reportar fallo o mejora Dialog */}
      {showFeedbackDialog && (
        <div
          role="dialog"
          aria-modal="true"
          aria-labelledby="feedback-dialog-title"
          className="fixed inset-0 z-[60] flex items-end sm:items-center justify-center bg-slate-950/60 backdrop-blur-sm p-4"
        >
          <div className="w-full max-w-md max-h-[90vh] overflow-y-auto rounded-3xl bg-white border border-slate-200 p-6 shadow-2xl space-y-5 text-left">
            <div className="flex items-start justify-between gap-3">
              <div>
                <h3 id="feedback-dialog-title" className="text-lg font-bold text-slate-900">
                  Reportar fallo o mejora
                </h3>
                <p className="text-xs text-slate-500 mt-0.5 tabular-nums">
                  v{APP_VERSION} · {logs.length} {logs.length === 1 ? 'log' : 'logs'} registrados
                </p>
              </div>
              <button
                type="button"
                onClick={() => {
                  setShowFeedbackDialog(false);
                  setGeneratedReport(null);
                }}
                aria-label="Cerrar reporte"
                className="min-h-[44px] min-w-[44px] -mr-2 -mt-2 flex items-center justify-center rounded-xl text-slate-400 hover:text-slate-700 hover:bg-slate-100"
              >
                <X className="h-5 w-5" />
              </button>
            </div>

            {!generatedReport ? (
              <div className="space-y-4">
                <div className="space-y-1.5">
                  <label
                    htmlFor="feedback-description-input"
                    className="block text-sm font-medium text-slate-800"
                  >
                    ¿Qué ha pasado o qué mejorarías?
                  </label>
                  <textarea
                    id="feedback-description-input"
                    rows={4}
                    value={feedbackText}
                    onChange={(e) => setFeedbackText(e.target.value)}
                    placeholder="Ejemplo: Al pulsar el icono de voz no encuentra el contacto «Mamá»..."
                    className="w-full p-3.5 rounded-2xl bg-slate-50 border border-slate-200 text-sm text-slate-900 placeholder:text-slate-400 focus:bg-white focus:border-emerald-600 focus:outline-none resize-none"
                  />
                </div>

                <div className="p-3 rounded-2xl bg-slate-50 border border-slate-200 text-xs text-slate-600 space-y-1">
                  <p className="font-semibold text-slate-800">Se incluirá automáticamente:</p>
                  <p className="tabular-nums">· Versión actual: {APP_VERSION}</p>
                  <p className="break-words">· Dispositivo: {getDeviceModelSummary()}</p>
                  <p className="tabular-nums">
                    · Últimos errores internos (logs): {Math.min(logs.length, 8)}
                  </p>
                </div>

                <div className="flex items-center gap-2.5">
                  <button
                    type="button"
                    onClick={() => setShowFeedbackDialog(false)}
                    className="flex-1 min-h-[44px] px-4 rounded-xl bg-white border border-slate-200 text-sm font-semibold text-slate-700 hover:bg-slate-50 transition-colors"
                  >
                    Cancelar
                  </button>
                  <button
                    type="button"
                    onClick={handleSubmitFeedback}
                    className="flex-1 inline-flex items-center justify-center gap-2 min-h-[44px] px-4 rounded-xl bg-emerald-600 text-white text-sm font-semibold hover:bg-emerald-700 transition-colors"
                  >
                    <Send className="h-4 w-4" />
                    <span>Enviar</span>
                  </button>
                </div>
              </div>
            ) : (
              <div className="space-y-4">
                <div className="p-3.5 rounded-2xl bg-emerald-50 border border-emerald-200 text-xs text-emerald-950 space-y-1">
                  <p className="font-semibold text-emerald-900">
                    Informe técnico listo para enviar
                  </p>
                  <p>
                    Versión {generatedReport.appVersion} · {generatedReport.logsIncludedCount}{' '}
                    {generatedReport.logsIncludedCount === 1 ? 'log incluido' : 'logs incluidos'}
                  </p>
                  {isSendingAutoFix && (
                    <p className="text-emerald-800 pt-1">
                      Enviando automáticamente con etiqueta auto-fix...
                    </p>
                  )}
                  {autoFixNotice && (
                    <p
                      className={`pt-1 font-medium ${
                        autoFixNotice.ok ? 'text-emerald-800' : 'text-amber-900'
                      }`}
                    >
                      {autoFixNotice.message}
                    </p>
                  )}
                  {autoFixNotice?.issueUrl && (
                    <a
                      href={autoFixNotice.issueUrl}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="inline-flex items-center gap-1 font-semibold text-emerald-700 hover:underline pt-0.5"
                    >
                      <ExternalLink className="h-3 w-3" />
                      <span>Ver issue creado en GitHub</span>
                    </a>
                  )}
                </div>

                <pre className="p-3.5 rounded-2xl bg-slate-50 border border-slate-200 text-[11px] font-mono text-slate-700 whitespace-pre-wrap break-words max-h-40 overflow-y-auto">
                  {generatedReport.aiPromptText}
                </pre>

                <div className="space-y-2.5">
                  <a
                    href={generatedReport.githubUrl}
                    target="_blank"
                    rel="noopener noreferrer"
                    onClick={() => setLogs(markLogsAsSent())}
                    className="w-full inline-flex items-center justify-center gap-2 min-h-[48px] px-4 rounded-xl bg-slate-900 text-white text-sm font-semibold hover:bg-slate-800 transition-colors"
                  >
                    <ExternalLink className="h-4 w-4" />
                    <span>Enviar a GitHub</span>
                  </a>

                  <button
                    type="button"
                    onClick={handleCopyAiPrompt}
                    className="w-full inline-flex items-center justify-center gap-2 min-h-[48px] px-4 rounded-xl bg-emerald-600 text-white text-sm font-semibold hover:bg-emerald-700 transition-colors"
                  >
                    {copiedAiPrompt ? (
                      <>
                        <Check className="h-4 w-4" />
                        <span>Informe copiado</span>
                      </>
                    ) : (
                      <>
                        <Copy className="h-4 w-4" />
                        <span>Copiar informe para AI Studio</span>
                      </>
                    )}
                  </button>
                </div>

                {!generatedReport.hasLinkedRepo && (
                  <p className="text-[11px] text-slate-500 leading-relaxed">
                    Si aún no has puesto tu repositorio (usuario/repositorio) en Ajustes, el botón abrirá GitHub con los parámetros title y body en la URL.
                  </p>
                )}

                <button
                  type="button"
                  onClick={() => {
                    setShowFeedbackDialog(false);
                    setGeneratedReport(null);
                  }}
                  className="w-full min-h-[44px] rounded-xl bg-white border border-slate-200 text-sm font-semibold text-slate-700 hover:bg-slate-50 transition-colors"
                >
                  Cerrar
                </button>
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
